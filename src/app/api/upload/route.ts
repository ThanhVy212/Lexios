import { v2 as cloudinary } from "cloudinary";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { rememberUploadedAsset } from "@/lib/uploaded-assets";
import { positiveIntFromEnv } from "@/lib/usage-limit";
import {
  releaseUpload,
  reserveUpload,
  type UploadQuota,
} from "@/lib/upload-quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The browser's `file.type` can lie, so the first bytes decide whether this is
 * a real raster image. SVG is deliberately excluded: it can carry scripts and
 * Cloudinary serves the original URL directly.
 */
function detectImageType(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (buffer.length >= 6) {
    const head = buffer.subarray(0, 6).toString("ascii");
    if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return null;
}

function perFileLimit() {
  return positiveIntFromEnv("UPLOAD_MAX_BYTES", 8 * 1024 * 1024);
}

function quotaRejected(quota: UploadQuota) {
  return Response.json(
    {
      error: "upload_quota_exceeded",
      code: "upload_quota_exceeded",
      quota,
    },
    { status: 429, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    return Response.json(
      {
        error:
          "Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET to .env.local, or paste an image URL instead.",
        code: "cloudinary_not_configured",
      },
      { status: 400 }
    );
  }

  let reservedBytes = 0;
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return Response.json(
        { error: "file is required", code: "file_required" },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return Response.json({ error: "file is empty", code: "file_empty" }, { status: 400 });
    }

    const maxBytes = perFileLimit();
    if (file.size > maxBytes) {
      return Response.json(
        {
          error: "The image is too large",
          code: "file_too_large",
          maxBytes,
        },
        { status: 413 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!detectImageType(buffer)) {
      return Response.json(
        {
          error: "Only JPEG, PNG, GIF, WebP, or AVIF images are accepted",
          code: "unsupported_type",
        },
        { status: 415 }
      );
    }

    // Admins manage the shared dictionary, so their uploads do not spend the
    // per-account quota. The per-file size limit still applies to everyone.
    const quotaApplies = user.role !== "admin";
    let reservation: { allowed: boolean; quota: UploadQuota } | null = null;

    // Reserve before the paid upload, and release again if Cloudinary fails.
    if (quotaApplies) {
      reservation = await reserveUpload(user.id, file.size);
      if (!reservation.allowed) return quotaRejected(reservation.quota);
      reservedBytes = file.size;
    }

    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });

    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: "lexio/vocabulary",
          resource_type: "image",
          transformation: [{ width: 900, height: 700, crop: "limit", quality: "auto" }],
        },
        (error, uploaded) => {
          if (error || !uploaded) reject(error ?? new Error("Upload failed"));
          else resolve({ secure_url: uploaded.secure_url, public_id: uploaded.public_id });
        }
      );
      stream.end(buffer);
    });

    // Record the server-side mapping used to clean up the image later. Failing
    // to remember it must not fail the upload or roll back a valid reservation.
    try {
      await rememberUploadedAsset(user.id, result.public_id, result.secure_url, file.size);
    } catch (error) {
      console.error("[lexio] could not record uploaded asset:", error);
    }

    return Response.json({
      url: result.secure_url,
      publicId: result.public_id,
      ...(reservation ? { quota: reservation.quota } : {}),
    });
  } catch (error) {
    if (reservedBytes > 0) {
      await releaseUpload(user.id, reservedBytes).catch((releaseError) => {
        console.error("[lexio] could not release upload quota:", releaseError);
      });
    }
    console.error("[lexio] image upload failed:", error);
    return Response.json({ error: "Upload failed", code: "upload_failed" }, { status: 500 });
  }
}
