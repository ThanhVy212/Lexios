import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Mascot mark cropped from `public/lexios-logo.webp`: the platypus only (the
 * wordmark is dropped), squared up and saved as alpha WebP so it drops onto any
 * surface without a white box behind it.
 */
const MARK_SRC = "/assets/brand/lexio-mark.webp";

export function LogoMark({ size = 40, withRing = false }: { size?: number; withRing?: boolean }) {
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        withRing && "rounded-[30%] bg-[#f4efff]"
      )}
      style={{ width: size, height: size }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={MARK_SRC}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        draggable={false}
        className="h-full w-full select-none object-contain"
      />
    </span>
  );
}

export default function Logo({
  href = "/",
  compact = false,
  markSize,
}: {
  href?: string;
  compact?: boolean;
  markSize?: number;
}) {
  const size = markSize ?? (compact ? 30 : 36);

  return (
    <Link
      href={href}
      className="group flex shrink-0 items-center gap-2 overflow-visible whitespace-nowrap"
      aria-label="Lexio — learn, play, remember"
    >
      {/* The mark is block-level so the inline baseline gap cannot push it
          out of its box and clip it inside the fixed-height header. */}
      <span className="flex shrink-0 items-center [&>span>img]:block transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
        <LogoMark size={size} />
      </span>
      {!compact && (
        <span className="flex shrink-0 flex-col justify-center py-[1px]">
          <span className="font-display text-[20px] font-extrabold leading-none tracking-[-0.01em] text-ink">
            Lex<span className="gradient-text">io</span>
          </span>
          <span className="mt-[3px] text-[8px] font-extrabold uppercase leading-none tracking-[0.2em] text-muted">
            learn · play · remember
          </span>
        </span>
      )}
    </Link>
  );
}
