import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const authMocks = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  getAdminUser: vi.fn(),
  unauthorized: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
}));

const wordMocks = vi.hoisted(() => ({
  seedWordsToMongo: vi.fn(),
  countWords: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => authMocks);
vi.mock("@/lib/server-words", () => wordMocks);
vi.mock("@/lib/db", () => ({ isDbConfigured: () => true }));

import { POST as uploadPOST } from "@/app/api/upload/route";
import { POST as seedPOST } from "@/app/api/seed/route";

const user = {
  id: "user-1",
  email: "learner@example.com",
  name: "Learner",
  role: "user" as const,
};

function uploadRequest(file: File) {
  const form = new FormData();
  form.set("file", file);
  return new Request("http://localhost/api/upload", { method: "POST", body: form });
}

function seedRequest(secret?: string) {
  const request = new Request("http://localhost/api/seed", {
    method: "POST",
    headers: secret ? { "x-seed-secret": secret } : undefined,
  }) as unknown as NextRequest;
  Object.defineProperty(request, "nextUrl", {
    value: new URL("http://localhost/api/seed"),
  });
  return request;
}

beforeEach(() => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test-cloud");
  vi.stubEnv("CLOUDINARY_API_KEY", "test-key");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test-secret");
  vi.stubEnv("SEED_SECRET", "");

  authMocks.getAuthUser.mockReset();
  authMocks.getAdminUser.mockReset();
  wordMocks.seedWordsToMongo.mockReset();
  wordMocks.countWords.mockReset();
  wordMocks.seedWordsToMongo.mockResolvedValue(42);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/upload", () => {
  it("rejects anonymous uploads", async () => {
    authMocks.getAuthUser.mockResolvedValue(null);

    const response = await uploadPOST(uploadRequest(new File(["x"], "photo.png")));

    expect(response.status).toBe(401);
  });

  it("rejects a file whose bytes are not an allowed image", async () => {
    authMocks.getAuthUser.mockResolvedValue(user);

    const response = await uploadPOST(
      uploadRequest(new File(["<svg onload=alert(1)>"], "payload.svg", { type: "image/svg+xml" }))
    );

    expect(response.status).toBe(415);
  });
});

describe("POST /api/seed", () => {
  it("fails closed when no secret and no admin session are available", async () => {
    authMocks.getAdminUser.mockResolvedValue(null);

    const response = await seedPOST(seedRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "seed_not_configured" });
    expect(wordMocks.seedWordsToMongo).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret", async () => {
    authMocks.getAdminUser.mockResolvedValue(null);
    vi.stubEnv("SEED_SECRET", "a".repeat(24));

    const response = await seedPOST(seedRequest("b".repeat(24)));

    expect(response.status).toBe(401);
    expect(wordMocks.seedWordsToMongo).not.toHaveBeenCalled();
  });

  it("does not accept the secret from the query string", async () => {
    authMocks.getAdminUser.mockResolvedValue(null);
    const secret = "d".repeat(24);
    vi.stubEnv("SEED_SECRET", secret);

    const request = new Request(`http://localhost/api/seed?secret=${secret}`, {
      method: "POST",
    }) as unknown as NextRequest;
    const response = await seedPOST(request);

    expect(response.status).toBe(401);
    expect(wordMocks.seedWordsToMongo).not.toHaveBeenCalled();
  });

  it("allows a configured secret", async () => {
    authMocks.getAdminUser.mockResolvedValue(null);
    vi.stubEnv("SEED_SECRET", "c".repeat(24));

    const response = await seedPOST(seedRequest("c".repeat(24)));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, seeded: 42 });
    expect(wordMocks.seedWordsToMongo).toHaveBeenCalledOnce();
  });

  it("allows an admin session without a secret", async () => {
    authMocks.getAdminUser.mockResolvedValue({ ...user, role: "admin" });

    const response = await seedPOST(seedRequest());

    expect(response.status).toBe(200);
    expect(wordMocks.seedWordsToMongo).toHaveBeenCalledOnce();
  });
});
