import { UserUsageModel } from "@/lib/models/UserUsage";
import { positiveIntFromEnv } from "@/lib/usage-limit";

export interface UploadLimits {
  maxImages: number;
  maxBytes: number;
}

export interface UploadQuota extends UploadLimits {
  images: number;
  bytes: number;
}

export interface UploadReservation {
  allowed: boolean;
  quota: UploadQuota;
}

export function uploadLimits(): UploadLimits {
  return {
    maxImages: positiveIntFromEnv("UPLOAD_MAX_PER_USER", 50),
    maxBytes: positiveIntFromEnv("UPLOAD_MAX_BYTES_PER_USER", 100 * 1024 * 1024),
  };
}

function isDuplicateKey(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: number }).code === 11000;
}

/**
 * Older accounts predate the counters. Creating the row lazily keeps the
 * route simple; the unique index makes the first-upload race harmless.
 */
async function ensureUsage(userId: string) {
  try {
    await UserUsageModel.updateOne(
      { userId },
      { $setOnInsert: { userId, images: 0, bytes: 0 } },
      { upsert: true }
    );
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
}

function snapshot(
  limits: UploadLimits,
  usage: { images?: number; bytes?: number } | null
): UploadQuota {
  return {
    ...limits,
    images: usage?.images ?? 0,
    bytes: usage?.bytes ?? 0,
  };
}

/**
 * Atomically reserves one image and its byte size. The filter performs both
 * checks in MongoDB, so parallel uploads cannot slip past the limits.
 */
export async function reserveUpload(
  userId: string,
  size: number
): Promise<UploadReservation> {
  const limits = uploadLimits();
  const bytes = Math.max(0, Math.floor(size));
  await ensureUsage(userId);

  const updated = (await UserUsageModel.findOneAndUpdate(
    {
      userId,
      images: { $lt: limits.maxImages },
      bytes: { $lte: limits.maxBytes - bytes },
    },
    { $inc: { images: 1, bytes } },
    { new: true }
  ).lean()) as { images?: number; bytes?: number } | null;

  if (updated) return { allowed: true, quota: snapshot(limits, updated) };

  const current = (await UserUsageModel.findOne({ userId }).lean()) as
    | { images?: number; bytes?: number }
    | null;
  return { allowed: false, quota: snapshot(limits, current) };
}

/** Gives a reservation back when Cloudinary rejects the upload. */
export async function releaseUpload(userId: string, size: number) {
  const bytes = Math.max(0, Math.floor(size));
  await UserUsageModel.updateOne(
    { userId, images: { $gte: 1 }, bytes: { $gte: bytes } },
    { $inc: { images: -1, bytes: -bytes } }
  );
}
