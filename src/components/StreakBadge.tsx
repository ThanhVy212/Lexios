import { streakBadge, streakBadgeCount, streakNumber, type StreakBadgeSize } from "@/lib/streak";
import { cn } from "@/lib/utils";

/**
 * One badge plate with the account's streak drawn where the artwork's own
 * numeral used to be. The plate already contains the flame, the rim and the
 * "STREAK" word — this component adds nothing on top of them except the count,
 * which is lettered with the artwork's stylised digits rather than a UI font.
 *
 * `className` is where the width comes from (`w-28`, `w-full`, …). The plate's
 * height follows its own aspect ratio, and the run is sized in `cqw` off the
 * width container, so it scales with the plate at every size.
 */
export default function StreakBadge({
  streak,
  size,
  label,
  className,
}: {
  streak: number;
  size: StreakBadgeSize;
  /** Read out instead of the bare number, e.g. "17 days". */
  label: string;
  className?: string;
}) {
  const count = streakBadgeCount(streak, size);
  const number = streakNumber(streak);
  // `ink` is the numeral's ink height as a share of the plate width, so the run
  // takes exactly that height and the width follows the glyphs' aspect.
  const height = count.ink;
  const width = Math.round(((height * number.width) / number.height) * 100) / 100;

  return (
    <span
      role="img"
      aria-label={label}
      className={cn("relative block select-none [container-type:inline-size]", className)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={streakBadge(streak, size)}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="block h-auto w-full"
      />
      {/* Centred on the hidden numeral's ink box, in the plate's own ink, so a
          two- or three-digit streak grows evenly around the same spot. */}
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${number.width} ${number.height}`}
        fill={count.color}
        className="absolute block -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${count.left}%`, top: `${count.top}%`, width: `${width}cqw`, height: `${height}cqw` }}
      >
        {number.paths.map((path) => (
          <path key={path.transform} d={path.d} transform={path.transform} />
        ))}
      </svg>
    </span>
  );
}
