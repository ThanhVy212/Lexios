import { UploadError } from "@/lib/api";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

function megabytes(bytes: number) {
  return Math.max(1, Math.round(bytes / (1024 * 1024)));
}

/**
 * Turns an upload failure into a learner-facing message. Quota and size errors
 * come back as codes, so the text follows the active language instead of the
 * server's English fallback.
 */
export function uploadErrorText(error: unknown, t: Translate): string {
  if (error instanceof UploadError) {
    if (error.code === "upload_quota_exceeded" && error.quota) {
      return t("add.uploadQuota", {
        maxImages: error.quota.maxImages,
        maxMb: megabytes(error.quota.maxBytes),
      });
    }
    if (error.code === "file_too_large") {
      const maxBytes = error.maxBytes ?? error.quota?.maxBytes ?? 0;
      return t("add.uploadTooLarge", { maxMb: megabytes(maxBytes) });
    }
  }

  return error instanceof Error ? error.message : t("add.uploadFailed");
}
