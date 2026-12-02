import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const model = vi.hoisted(() => ({
  updateOne: vi.fn(),
  findOne: vi.fn(),
  deleteOne: vi.fn(),
}));

const cloud = vi.hoisted(() => ({
  config: vi.fn(),
  uploader: { destroy: vi.fn() },
}));

vi.mock("@/lib/models/UploadedAsset", () => ({ UploadedAssetModel: model }));
vi.mock("cloudinary", () => ({ v2: cloud }));

import {
  forgetUploadedAsset,
  forgetUploadedAssets,
  rememberUploadedAsset,
} from "@/lib/uploaded-assets";

const userId = "507f1f77bcf86cd799439011";

function lean(value: unknown) {
  return { lean: async () => value };
}

beforeEach(() => {
  model.updateOne.mockReset().mockResolvedValue({});
  model.findOne.mockReset();
  model.deleteOne.mockReset().mockResolvedValue({ deletedCount: 1 });
  cloud.config.mockReset();
  cloud.uploader.destroy.mockReset().mockResolvedValue({ result: "ok" });

  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test-cloud");
  vi.stubEnv("CLOUDINARY_API_KEY", "test-key");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("rememberUploadedAsset", () => {
  it("upserts the owner and public id with the image metadata", async () => {
    await rememberUploadedAsset(userId, "lexio/photo", "https://cdn.test/photo.png", 123);

    expect(model.updateOne).toHaveBeenCalledWith(
      { userId, publicId: "lexio/photo" },
      {
        $set: {
          userId,
          publicId: "lexio/photo",
          url: "https://cdn.test/photo.png",
          bytes: 123,
        },
      },
      { upsert: true }
    );
  });

  it("ignores an invalid owner or empty identifiers", async () => {
    await rememberUploadedAsset("not valid!", "lexio/photo", "https://cdn.test/photo.png", 1);
    await rememberUploadedAsset(userId, "", "https://cdn.test/photo.png", 1);
    await rememberUploadedAsset(userId, "lexio/photo", "", 1);

    expect(model.updateOne).not.toHaveBeenCalled();
  });
});

describe("forgetUploadedAsset", () => {
  it("destroys the asset and removes the mapping", async () => {
    model.findOne.mockReturnValue(lean({ _id: "asset-1", publicId: "lexio/photo" }));

    await forgetUploadedAsset(userId, "https://cdn.test/photo.png");

    expect(model.findOne).toHaveBeenCalledWith(
      { url: "https://cdn.test/photo.png", userId },
      { publicId: 1 }
    );
    expect(cloud.config).toHaveBeenCalled();
    expect(cloud.uploader.destroy).toHaveBeenCalledWith("lexio/photo", {
      resource_type: "image",
      invalidate: true,
    });
    expect(model.deleteOne).toHaveBeenCalledWith({ _id: "asset-1" });
  });

  it("matches dictionary rows by URL only", async () => {
    model.findOne.mockReturnValue(lean({ _id: "asset-2", publicId: "lexio/shared" }));

    await forgetUploadedAsset(undefined, "https://cdn.test/shared.png");

    expect(model.findOne).toHaveBeenCalledWith(
      { url: "https://cdn.test/shared.png" },
      { publicId: 1 }
    );
    expect(cloud.uploader.destroy).toHaveBeenCalledWith("lexio/shared", {
      resource_type: "image",
      invalidate: true,
    });
  });

  it("does nothing when the image has no mapping", async () => {
    model.findOne.mockReturnValue(lean(null));

    await forgetUploadedAsset(userId, "https://cdn.test/old.png");

    expect(cloud.uploader.destroy).not.toHaveBeenCalled();
    expect(model.deleteOne).not.toHaveBeenCalled();
  });

  it("does nothing without an image URL", async () => {
    await forgetUploadedAsset(userId, undefined);

    expect(model.findOne).not.toHaveBeenCalled();
  });

  it("still forgets the mapping when Cloudinary fails", async () => {
    model.findOne.mockReturnValue(lean({ _id: "asset-3", publicId: "lexio/photo" }));
    cloud.uploader.destroy.mockRejectedValue(new Error("cloudinary down"));

    await expect(
      forgetUploadedAsset(userId, "https://cdn.test/photo.png")
    ).resolves.toBeUndefined();

    expect(model.deleteOne).toHaveBeenCalledWith({ _id: "asset-3" });
  });

  it("skips Cloudinary but clears the row when it is not configured", async () => {
    vi.stubEnv("CLOUDINARY_API_SECRET", "");
    model.findOne.mockReturnValue(lean({ _id: "asset-4", publicId: "lexio/photo" }));

    await forgetUploadedAsset(userId, "https://cdn.test/photo.png");

    expect(cloud.uploader.destroy).not.toHaveBeenCalled();
    expect(model.deleteOne).toHaveBeenCalledWith({ _id: "asset-4" });
  });
});

describe("forgetUploadedAssets", () => {
  it("cleans up every entry in a bulk delete", async () => {
    model.findOne.mockImplementation((filter: Record<string, string>) =>
      lean({ _id: `asset-${filter.url}`, publicId: `lexio/${filter.url}` })
    );

    await forgetUploadedAssets(
      Array.from({ length: 6 }, (_, index) => ({
        userId,
        imageUrl: `https://cdn.test/${index}.png`,
      }))
    );

    expect(cloud.uploader.destroy).toHaveBeenCalledTimes(6);
    expect(model.deleteOne).toHaveBeenCalledTimes(6);
  });
});
