import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/translate/route";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/translate", () => {
  it("rejects a missing text", async () => {
    const response = await GET(new NextRequest("http://localhost/api/translate"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "text_required" });
  });

  it("rejects text longer than the public limit", async () => {
    const text = "a".repeat(501);
    const response = await GET(
      new NextRequest(`http://localhost/api/translate?text=${text}`)
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "text_too_long",
      maxLength: 500,
    });
  });
});

describe("POST /api/translate", () => {
  it("rejects an invalid JSON body", async () => {
    const response = await POST(
      new Request("http://localhost/api/translate", { method: "POST", body: "not json" })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_json" });
  });

  it("rejects text longer than the public limit", async () => {
    const response = await POST(
      new Request("http://localhost/api/translate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "a".repeat(501) }),
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "text_too_long" });
  });

  it("does not expose upstream error details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("upstream secret detail");
      })
    );

    const response = await POST(
      new Request("http://localhost/api/translate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "upstream failure probe", target: "en" }),
      })
    );

    expect(response.status).toBe(502);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("translation_failed");
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});
