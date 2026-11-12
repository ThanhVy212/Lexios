"use client";

import type { ReactNode } from "react";
import { useSettings } from "@/components/providers";
import { cn } from "@/lib/utils";

/**
 * Loading placeholders for the screens whose words and counts arrive after the
 * shell paints. Each block copies the boxes of its loaded layout — image tile,
 * title line, supporting lines — so the real content lands without shifting
 * anything, and the shared `.skeleton` sweep keeps a whole page in step.
 */

export function Skeleton({ className }: { className?: string }) {
  // A `<span>` is valid inside paragraphs; `.skeleton` makes it a block box, so
  // width/height utilities behave the same as they would on a div.
  return <span aria-hidden="true" className={cn("skeleton block", className)} />;
}

function times(count: number) {
  return Array.from({ length: count }, (_, index) => index);
}

/** One announcement per region, instead of one per grey box. */
function LoadingRegion({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useSettings();
  return (
    <div role="status" aria-label={t("common.loading")} className={className}>
      {children}
    </div>
  );
}

/** Dictionary cards: 96px artwork, badge row, word line, two meaning lines. */
export function WordGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {times(count).map((index) => (
        <div key={index} className="card-surface rounded-[24px] p-3">
          <div className="flex gap-3">
            <Skeleton className="h-24 w-24 shrink-0 rounded-2xl" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex gap-1">
                <Skeleton className="h-4 w-9 rounded-full" />
                <Skeleton className="h-4 w-20 rounded-full" />
              </div>
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Home / progress "recent" cards: smaller artwork, no example footer. */
export function RecentWordGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {times(count).map((index) => (
        <div key={index} className="card-surface rounded-[26px] p-0">
          <div className="flex gap-3 p-3.5">
            <Skeleton className="h-20 w-20 shrink-0 rounded-2xl" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-24 rounded-full" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-8 w-20 rounded-xl" />
            </div>
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Compact rows used by the review queue and the progress history. */
export function WordRowGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {times(count).map((index) => (
        <div key={index} className="flex items-center gap-3 rounded-2xl border border-line/80 bg-cream/50 p-3">
          <Skeleton className="h-10 w-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-full" />
          </div>
          <Skeleton className="h-8 w-8 shrink-0 rounded-xl" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Topic cards: 80px thumb, three text lines, trailing arrow. */
export function TopicGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("grid gap-3 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {times(count).map((index) => (
        <div key={index} className="card-surface flex items-center gap-4 rounded-[26px] p-3.5">
          <Skeleton className="h-20 w-20 shrink-0 rounded-[22px]" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-full" />
          </div>
          <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Mini-game cards: cover image, title row, two-line blurb, full-width CTA. */
export function GameGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {times(count).map((index) => (
        <div key={index} className="card-surface overflow-hidden rounded-[26px] p-0">
          <Skeleton className="h-36 rounded-none" />
          <div className="p-4">
            <div className="flex items-center gap-2">
              <Skeleton className="h-8 w-8 rounded-xl" />
              <Skeleton className="h-4 w-1/2" />
            </div>
            <div className="mt-2.5 space-y-1.5">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-3/4" />
            </div>
            <Skeleton className="mt-3 h-9 w-full rounded-xl" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Per-level progress tiles: level pill, count, bar, caption. */
export function LevelStatGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {times(count).map((index) => (
        <div key={index} className="rounded-2xl border border-line bg-cream/50 p-3.5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-3.5 w-12" />
          </div>
          <Skeleton className="mt-2.5 h-2.5 w-full rounded-full" />
          <Skeleton className="mt-1.5 h-3 w-2/3" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Learning-path stages: stage heading plus its topic rows. */
export function LearnPathSkeleton({ groups = 2, rows = 3 }: { groups?: number; rows?: number }) {
  return (
    <LoadingRegion className="space-y-7">
      {times(groups).map((group) => (
        <div key={group}>
          <div className="mb-3 flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-2xl" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
          <div className="space-y-2">
            {times(rows).map((row) => (
              <div key={row} className="card-surface flex items-center gap-3.5 rounded-[22px] px-3.5 py-3.5">
                <Skeleton className="h-20 w-20 shrink-0 rounded-[22px] sm:h-24 sm:w-24" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-4/5" />
                  <Skeleton className="mt-2 h-2.5 w-40 rounded-full" />
                </div>
                <Skeleton className="h-10 w-10 shrink-0 rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Photo-picker results in the add-word modal. */
export function ImageGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <LoadingRegion className={cn("mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3", className)}>
      {times(count).map((index) => (
        <div key={index} className="overflow-hidden rounded-2xl border-2 border-line bg-cream">
          <Skeleton className="h-28 w-full rounded-none" />
          <Skeleton className="m-2 h-3 w-2/3" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/** The add-word form, for the moment between sign-in and a usable form. */
export function FormSkeleton() {
  return (
    <LoadingRegion className="space-y-5">
      <div className="space-y-3">
        <Skeleton className="h-5 w-24 rounded-full" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-3.5 w-80 max-w-full" />
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="card-surface space-y-4 rounded-[26px] p-5 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            {times(2).map((index) => (
              <div key={index} className="space-y-1">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-11 w-full rounded-xl" />
              </div>
            ))}
          </div>
          {times(3).map((index) => (
            <div key={index} className="space-y-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-11 w-full rounded-xl" />
            </div>
          ))}
          <div className="grid gap-3 sm:grid-cols-3">
            {times(3).map((index) => (
              <div key={index} className="space-y-1">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-11 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-5">
          <Skeleton className="h-48 rounded-[26px]" />
          <Skeleton className="h-36 rounded-[26px]" />
        </div>
      </div>
    </LoadingRegion>
  );
}
