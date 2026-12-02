import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const model = vi.hoisted(() => ({
  updateOne: vi.fn(),
  findOneAndUpdate: vi.fn(),
  findOne: vi.fn(),
}));

vi.mock("@/lib/models/UserUsage", () => ({ UserUsageModel: model }));

import { releaseUpload, reserveUpload, uploadLimits } from "@/lib/upload-quota";

const limits = { maxImages: 50, maxBytes: 100 * 1024 * 1024 };

function lean(value: unknown) {
  return { lean: async () => value };
}

beforeEach(() => {
  model.updateOne.mockReset().mockResolvedValue({});
  model.findOneAndUpdate.mockReset();
  model.findOne.mockReset();
  vi.stubEnv("UPLOAD_MAX_PER_USER", "50");
  vi.stubEnv("UPLOAD_MAX_BYTES_PER_USER", String(limits.maxBytes));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("uploadLimits", () => {
  it("reads the configured caps", () => {
    vi.stubEnv("UPLOAD_MAX_PER_USER", "7");
    vi.stubEnv("UPLOAD_MAX_BYTES_PER_USER", "1234");

    expect(uploadLimits()).toEqual({ maxImages: 7, maxBytes: 1234 });
  });

  it("falls back to the safe defaults", () => {
    vi.stubEnv("UPLOAD_MAX_PER_USER", "0");
    vi.stubEnv("UPLOAD_MAX_BYTES_PER_USER", "nope");

    expect(uploadLimits()).toEqual(limits);
  });
});

describe("reserveUpload", () => {
  it("returns the updated quota when the reservation succeeds", async () => {
    model.findOneAndUpdate.mockReturnValue(lean({ images: 3, bytes: 900 }));

    const result = await reserveUpload("user-1", 300);

    expect(result.allowed).toBe(true);
    expect(result.quota).toEqual({ ...limits, images: 3, bytes: 900 });
    expect(model.updateOne).toHaveBeenCalled();
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      {
        userId: "user-1",
        images: { $lt: limits.maxImages },
        bytes: { $lte: limits.maxBytes - 300 },
      },
      { $inc: { images: 1, bytes: 300 } },
      { new: true }
    );
  });

  it("reports the current usage when either cap is reached", async () => {
    model.findOneAndUpdate.mockReturnValue(lean(null));
    model.findOne.mockReturnValue(lean({ images: 50, bytes: 40 }));

    const result = await reserveUpload("user-1", 300);

    expect(result.allowed).toBe(false);
    expect(result.quota).toEqual({ ...limits, images: 50, bytes: 40 });
  });

  it("tolerates the first-upload unique-index race", async () => {
    model.updateOne.mockRejectedValue({ code: 11000 });
    model.findOneAndUpdate.mockReturnValue(lean({ images: 1, bytes: 10 }));

    await expect(reserveUpload("user-1", 10)).resolves.toMatchObject({ allowed: true });
  });
});

describe("releaseUpload", () => {
  it("gives the reservation back", async () => {
    await releaseUpload("user-1", 300);

    expect(model.updateOne).toHaveBeenCalledWith(
      { userId: "user-1", images: { $gte: 1 }, bytes: { $gte: 300 } },
      { $inc: { images: -1, bytes: -300 } }
    );
  });
});
