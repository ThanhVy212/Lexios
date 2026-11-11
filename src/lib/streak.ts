/**
 * Streak artwork lives in `public/assets/streak-badge`. The fire badges come in
 * five intensity tiers that grow with the streak; the ice badge replaces them
 * once the streak has gone cold, so the icon always reflects the real state.
 *
 * `small` is the compact navbar pill artwork (200x80), `full` is the wide
 * sidebar card artwork (400x200) and `icon` is the square glyph (200x200) that
 * replaces the flame glyphs inside the badges and next to streak counters.
 */
export type StreakBadgeSize = "small" | "full";

const FIRE_TIERS: Array<{ min: number; level: number }> = [
  { min: 30, level: 5 },
  { min: 14, level: 4 },
  { min: 7, level: 3 },
  { min: 3, level: 2 },
  { min: 1, level: 1 },
];

/** One square glyph per milestone tier, kept in `public/assets/streak-badge`. */
const FIRE_ICONS: Record<number, string> = {
  1: "fire-badge-icon-1.svg",
  2: "fire-badge-icon-2.svg",
  3: "fire-badge-icon-3.svg",
  4: "fire-badge-icon-4.svg",
  5: "fire-badge-icon-5.svg",
};

function fireTier(streak: number) {
  return FIRE_TIERS.find((item) => streak >= item.min) ?? FIRE_TIERS[FIRE_TIERS.length - 1];
}

export function streakBadge(streak: number, size: StreakBadgeSize) {
  if (streak <= 0) return `/assets/streak-badge/ice-badge-${size}.svg`;
  return `/assets/streak-badge/fire-badge-${size}-${fireTier(streak).level}.svg`;
}

/** Square milestone glyph, used in place of the generic flame icons. */
export function streakBadgeIcon(streak: number) {
  if (streak <= 0) return "/assets/streak-badge/ice-badge-icon.svg";
  return `/assets/streak-badge/${FIRE_ICONS[fireTier(streak).level]}`;
}

/**
 * The glyph artwork is authored on a 100x100 canvas, so its inner motion (a 30px
 * spark rise, a 5% flame flicker) shrinks to sub-pixel noise inside a 20-32px
 * badge. This class adds a scale/glow pulse on the <img> itself so the badge
 * visibly breathes at badge size.
 */
export function streakIconMotion(streak: number) {
  return streak <= 0 ? "animate-streak-icon-ice" : "animate-streak-icon-fire";
}

/**
 * Both streak badges (navbar pill and sidebar card) share one surface per state,
 * so they read as the same badge at two sizes instead of two different chips.
 */
export function streakBadgeTone(streak: number) {
  const frozen = streak <= 0;
  return {
    surface: frozen
      ? "bg-gradient-to-br from-[#0f2c42] to-[#1a648f]"
      : "bg-gradient-to-br from-[#211a36] to-[#3b2a6b]",
    text: "text-white",
    caption: "text-white/75",
    track: "bg-white/15",
    // The goal bar follows the state too, so a frozen badge stays fully cool.
    fill: frozen ? "bg-gradient-to-r from-[#7dd3fc] to-[#38bdf8]" : "bg-gradient-to-r from-sun to-coral",
  };
}
