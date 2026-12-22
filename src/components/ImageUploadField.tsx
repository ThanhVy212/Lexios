"use client";

import { useRef, useState } from "react";
import { ImagePlus, Link2, Loader2, Upload, X } from "lucide-react";
import { useSettings } from "@/components/providers";
import { uploadImage } from "@/lib/api";
import { uploadErrorText } from "@/lib/upload-error";
import { cn } from "@/lib/utils";

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i;

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return !file.type && IMAGE_EXT_RE.test(file.name);
}

function extractDroppedUrl(dataTransfer: DataTransfer): string {
  const uriList = dataTransfer.getData("text/uri-list").trim();
  const plain = dataTransfer.getData("text/plain").trim();
  const candidate = uriList
    .split(/\r?\n/)
    .find((line) => line && !line.startsWith("#"))
    ?.trim() || plain;
  if (/^https?:\/\/\S+$/i.test(candidate)) return candidate;
  return "";
}

export interface ImageUploadFieldProps {
  value: string;
  onChange: (url: string) => void;
  onUploaded?: (url: string) => void;
  externalError?: string;
  onClearExternalError?: () => void;
  extraActions?: React.ReactNode;
  showPreview?: boolean;
  inputClassName?: string;
  hint?: string;
}

/**
 * Shared image input supporting drag-and-drop, file browse, clipboard paste,
 * and direct image URL entry.
 */
export default function ImageUploadField({
  value,
  onChange,
  onUploaded,
  externalError,
  onClearExternalError,
  extraActions,
  showPreview = true,
  inputClassName,
  hint,
}: ImageUploadFieldProps) {
  const { t } = useSettings();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const displayError = uploadError || externalError || "";

  const clearErrors = () => {
    setUploadError("");
    onClearExternalError?.();
  };

  const handleUpload = async (file: File) => {
    if (!isImageFile(file)) {
      setUploadError(t("add.imageInvalidFile"));
      return;
    }
    setUploading(true);
    clearErrors();
    try {
      const url = await uploadImage(file);
      onChange(url);
      onUploaded?.(url);
    } catch (cause) {
      setUploadError(uploadErrorText(cause, t));
    } finally {
      setUploading(false);
    }
  };

  const handleDragEnter = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current += 1;
    if (!uploading) setIsDragging(true);
  };

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    if (!isDragging && !uploading) setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (uploading) return;

    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      void handleUpload(droppedFile);
      return;
    }

    const droppedUrl = extractDroppedUrl(event.dataTransfer);
    if (droppedUrl) {
      clearErrors();
      onChange(droppedUrl);
    }
  };

  const handlePaste = (event: React.ClipboardEvent) => {
    const pastedFile = Array.from(event.clipboardData?.files ?? []).find(isImageFile);
    if (!pastedFile) return;
    event.preventDefault();
    if (!uploading) void handleUpload(pastedFile);
  };

  return (
    <div className="space-y-2" onPaste={handlePaste}>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleUpload(file);
          event.target.value = "";
        }}
      />

      <div
        role="button"
        tabIndex={0}
        aria-label={t("add.imageDragDrop")}
        onClick={() => {
          if (!uploading) fileRef.current?.click();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!uploading) fileRef.current?.click();
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-3 py-4 text-center transition-all outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/10",
          isDragging
            ? "border-primary bg-primary/8 text-primary"
            : "border-line bg-cream/60 text-muted hover:border-primary/40 hover:bg-cream",
          uploading && "pointer-events-none opacity-75"
        )}
      >
        <div
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-xl transition-colors",
            isDragging ? "bg-primary/15 text-primary" : "bg-cream-dark text-primary"
          )}
        >
          {uploading ? (
            <Loader2 size={18} className="animate-spin" />
          ) : isDragging ? (
            <Upload size={18} />
          ) : (
            <ImagePlus size={18} />
          )}
        </div>
        <p className="text-xs font-bold text-ink">
          {uploading
            ? t("add.imageUploading")
            : isDragging
              ? t("add.imageDropActive")
              : t("add.imageDragDrop")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Link2
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            value={value}
            onChange={(event) => {
              clearErrors();
              onChange(event.target.value);
            }}
            placeholder={t("add.imageOrUrl") + " (https://...)"}
            className={cn(
              "h-10 w-full rounded-xl border border-line bg-cream pr-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/50 focus:border-primary/40 focus:ring-4 focus:ring-primary/10",
              inputClassName,
              "pl-8"
            )}
          />
        </div>
        {extraActions}
      </div>

      {displayError && (
        <p className="text-2xs font-semibold text-[#b4442a]">{displayError}</p>
      )}

      {showPreview && value && (
        <div className="flex items-center gap-2 rounded-xl border border-line bg-cream p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={value}
            alt="Preview"
            className="h-10 w-10 shrink-0 rounded-lg object-cover"
            onError={(event) => {
              (event.currentTarget as HTMLElement).style.display = "none";
            }}
          />
          <span className="flex-1 truncate text-2xs font-medium text-muted">
            {value}
          </span>
          <button
            type="button"
            onClick={() => {
              clearErrors();
              onChange("");
            }}
            className="rounded-lg p-1 text-muted hover:bg-cream-dark hover:text-ink"
            title={t("add.imageRemove")}
            aria-label={t("add.imageRemove")}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {hint && (
        <p className="text-2xs font-medium leading-relaxed text-muted">{hint}</p>
      )}
    </div>
  );
}
