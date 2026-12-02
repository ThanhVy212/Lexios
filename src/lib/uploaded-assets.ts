import { v2 as cloudinary } from "cloudinary";
import { UploadedAssetModel } from "@/lib/models/UploadedAsset";
import { isValidUserId } from "@/lib/user-words";

/**
 * Remembers which Cloudinary asset belongs to which account.
 *
 * The client only ever sees the URL, so a later delete can look the asset up
 * server-side instead of trusting a `public_id` sent in a word payload. Images
 * uploaded before this record existed simply have no row and stay untouched.
 */
export async function rememberUploadedAsset(
  userId: string,
  publicId: string,
  url: string,
  bytes: number
) {
  if (!isValidUserId(userId) || !publicId || !url) return;

  await UploadedAssetModel.updateOne(
    { userId, publicId },
    {
      $set: {
        userId,
        publicId,
        url,
        bytes: Math.max(0, Math.floor(bytes)),
      },
    },
    { upsert: true }
  );
}

function cloudinarySettings() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret };
}

async function destroyAsset(publicId: string) {
  const settings = cloudinarySettings();
  // Without credentials there is nothing we can delete; drop the stale row
  // anyway so a moved deployment does not keep orphaned mappings forever.
  if (!settings) return;

  cloudinary.config(settings);
  await cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
    invalidate: true,
  });
}

/**
 * Deletes the Cloudinary asset behind a word image and forgets its mapping.
 *
 * `userId` is passed for personal words. Dictionary rows have no owner, so the
 * mapping is matched by URL; only admins can delete those. A missing mapping
 * (an older word) or a Cloudinary failure is logged and never breaks the word
 * delete itself.
 */
export async function forgetUploadedAsset(userId: string | undefined, imageUrl: string | undefined) {
  if (!imageUrl) return;

  const ownerId = userId && isValidUserId(userId) ? userId : undefined;
  const filter: Record<string, string> = { url: imageUrl };
  if (ownerId) filter.userId = ownerId;

  try {
    const asset = await UploadedAssetModel.findOne(filter, { publicId: 1 }).lean();
    if (!asset) return;

    try {
      await destroyAsset(asset.publicId);
    } catch (error) {
      console.error("[lexio] could not delete Cloudinary asset:", error);
    }

    await UploadedAssetModel.deleteOne({ _id: asset._id });
  } catch (error) {
    console.error("[lexio] could not look up uploaded asset:", error);
  }
}

/** Same cleanup for a bulk delete, in small batches to spare Cloudinary. */
export async function forgetUploadedAssets(
  entries: Array<{ userId?: string; imageUrl?: string }>
) {
  const pending = entries.filter((entry) => entry.imageUrl);
  const batchSize = 4;

  for (let index = 0; index < pending.length; index += batchSize) {
    const batch = pending.slice(index, index + batchSize);
    await Promise.all(
      batch.map((entry) => forgetUploadedAsset(entry.userId, entry.imageUrl))
    );
  }
}
