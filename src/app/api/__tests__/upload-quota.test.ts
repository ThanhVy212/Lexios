import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  unauthorized: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
}));

const quota = vi.hoisted(() => ({
  reserveUpload: vi.fn(),
  releaseUpload: vi.fn(),
}));

const cloud = vi.hoisted(() => ({
  config: vi.fn(),
  uploader: { upload_stream: vi.fn() },
}));

const assets = vi.hoisted(() => ({
  rememberUploadedAsset: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/upload-quota", () => quota);
vi.mock("@/lib/uploaded-assets", () => assets);
vi.mock("cloudinary", () => ({ v2: cloud }));

import { POST } from "@/app/api/upload/route";

const user = {
  id: "507f1f77bcf86cd799439011",
  email: "learner@example.com",
  name: "Learner",
  role: "user" as const,
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

const limits = { maxImages: 50, maxBytes: 100 * 1024 * 1024 };

function request(file: File) {
  const form = new FormData();
  form.set("file", file);
  return new Request("http://localhost/api/upload", { method: "POST", body: form });
}

function imageFile(name = "photo.png", bytes = PNG) {
  return new File([bytes], name, { type: "image/png" });
}

beforeEach(() => {
  auth.getAuthUser.mockReset().mockResolvedValue(user);
  quota.reserveUpload.mockReset();
  quota.releaseUpload.mockReset().mockResolvedValue(undefined);
  cloud.config.mockReset();
  cloud.uploader.upload_stream.mockReset();
  assets.rememberUploadedAsset.mockReset().mockResolvedValue(undefined);

  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test-cloud");
  vi.stubEnv("CLOUDINARY_API_KEY", "test-key");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test-secret");
  vi.stubEnv("UPLOAD_MAX_BYTES", "8388608");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/upload quota", () => {
  it("rejects with a quota body before calling Cloudinary", async () => {
    quota.reserveUpload.mockResolvedValue({
      allowed: false,
      quota: { ...limits, images: 50, bytes: 900 },
    });

    const response = await POST(request(imageFile()));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({
      code: "upload_quota_exceeded",
      quota: { maxImages: 50, maxBytes: limits.maxBytes },
    });
    expect(cloud.uploader.upload_stream).not.toHaveBeenCalled();
  });

  it("rejects a file over the per-file limit", async () => {
    vi.stubEnv("UPLOAD_MAX_BYTES", "4");

    const response = await POST(request(imageFile("photo.png", PNG)));

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toMatchObject({
      code: "file_too_large",
      maxBytes: 4,
    });
    expect(quota.reserveUpload).not.toHaveBeenCalled();
  });

  it("returns the updated quota after a successful upload", async () => {
    quota.reserveUpload.mockResolvedValue({
      allowed: true,
      quota: { ...limits, images: 1, bytes: PNG.length },
    });
    cloud.uploader.upload_stream.mockImplementation((_options, callback) => {
      callback(null, { secure_url: "https://cdn.test/photo.png", public_id: "lexio/photo" });
      return { end: vi.fn() };
    });

    const response = await POST(request(imageFile()));
    const body = (await response.json()) as {
      url?: string;
      quota?: { images: number };
    };

    expect(response.status).toBe(200);
    expect(body.url).toBe("https://cdn.test/photo.png");
    expect(body.quota?.images).toBe(1);
    expect(quota.releaseUpload).not.toHaveBeenCalled();
    expect(assets.rememberUploadedAsset).toHaveBeenCalledWith(
      user.id,
      "lexio/photo",
      "https://cdn.test/photo.png",
      PNG.length
    );
  });

  it("lets an admin upload without spending the per-account quota", async () => {
    auth.getAuthUser.mockResolvedValue({ ...user, role: "admin" });
    cloud.uploader.upload_stream.mockImplementation((_options, callback) => {
      callback(null, { secure_url: "https://cdn.test/admin.png", public_id: "lexio/admin" });
      return { end: vi.fn() };
    });

    const response = await POST(request(imageFile()));
    const body = (await response.json()) as { url?: string; quota?: unknown };

    expect(response.status).toBe(200);
    expect(body.url).toBe("https://cdn.test/admin.png");
    expect(body.quota).toBeUndefined();
    expect(quota.reserveUpload).not.toHaveBeenCalled();
    expect(quota.releaseUpload).not.toHaveBeenCalled();
    expect(assets.rememberUploadedAsset).toHaveBeenCalledWith(
      user.id,
      "lexio/admin",
      "https://cdn.test/admin.png",
      PNG.length
    );
  });

  it("keeps the upload when the asset mapping cannot be stored", async () => {
    quota.reserveUpload.mockResolvedValue({
      allowed: true,
      quota: { ...limits, images: 1, bytes: PNG.length },
    });
    assets.rememberUploadedAsset.mockRejectedValue(new Error("db down"));
    cloud.uploader.upload_stream.mockImplementation((_options, callback) => {
      callback(null, { secure_url: "https://cdn.test/photo.png", public_id: "lexio/photo" });
      return { end: vi.fn() };
    });

    const response = await POST(request(imageFile()));

    expect(response.status).toBe(200);
    expect(quota.releaseUpload).not.toHaveBeenCalled();
  });

  it("releases the reservation when Cloudinary fails", async () => {
    quota.reserveUpload.mockResolvedValue({
      allowed: true,
      quota: { ...limits, images: 1, bytes: PNG.length },
    });
    cloud.uploader.upload_stream.mockImplementation((_options, callback) => {
      callback(new Error("cloudinary down"), null);
      return { end: vi.fn() };
    });

    const response = await POST(request(imageFile()));

    expect(response.status).toBe(500);
    expect(quota.releaseUpload).toHaveBeenCalledWith(user.id, PNG.length);
  });
});
