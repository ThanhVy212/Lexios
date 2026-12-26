import streakCounts from "@/data/streak-count.json";
import streakDigits from "@/data/streak-digits.json";
import type { StudyLog } from "@/lib/types";

/**
 * Streak artwork lives in `public/assets/streak-badge`, named
 * `fire-streak-badge-<rendition>-<tier>` and `ice-streak-badge-<rendition>`. The
 * fire badges come in five intensity tiers that grow with the streak; the ice
 * badge replaces them once the streak has gone cold, so the plate always
 * reflects the real state.
 *
 * `small` is the compact navbar pill (200x80) and `full` is the wide sidebar
 * card (400x200); both already carry the flame and the word STREAK, so nothing
 * else is layered onto them. Higher tiers author a taller canvas (up to 217x102
 * and 425x223) to fit the bigger flame. `icon` is the square glyph (100x100)
 * used on its own elsewhere, e.g. the streak stat on the progress screen.
 *
 * The tier numeral baked into a plate is hidden by
 * `npm run badges` (`scripts/build-streak-badges.mjs`), which also records where
 * its ink sat; `streakBadgeCount` hands that geometry to the badge so the live
 * count lands exactly where the artwork's digit used to be.
 *
 * The count itself is lettered with the artwork's own numerals: the sheet
 * `streak-count.svg` supplies all ten digits, the same script extracts their
 * outlines into `src/data/streak-digits.json`, and `streakNumber` composes any
 * streak out of them — no UI font is mixed into the badge.
 */
export type StreakBadgeSize = "small" | "full";

export type StreakCountPlacement = {
  /** Centre of the numeral, as a percentage of the plate's width and height. */
  left: number;
  top: number;
  /** Height of the numeral's ink as a percentage of the plate width. */
  ink: number;
  /** The plate's own numeral colour, so fire and ice keep their ink. */
  color: string;
};

const FIRE_TIERS: Array<{ min: number; level: number }> = [
  { min: 30, level: 5 },
  { min: 14, level: 4 },
  { min: 7, level: 3 },
  { min: 3, level: 2 },
  { min: 1, level: 1 },
];

/** One square glyph per milestone tier, kept in `public/assets/streak-badge`. */
const FIRE_ICONS: Record<number, string> = {
  1: "fire-streak-badge-icon-1.svg",
  2: "fire-streak-badge-icon-2.svg",
  3: "fire-streak-badge-icon-3.svg",
  4: "fire-streak-badge-icon-4.svg",
  5: "fire-streak-badge-icon-5.svg",
};

function fireTier(streak: number) {
  return FIRE_TIERS.find((item) => streak >= item.min) ?? FIRE_TIERS[FIRE_TIERS.length - 1];
}

/** Only used if a plate is missing from the generated map: roughly centred. */
const FALLBACK_COUNT: StreakCountPlacement = { left: 60, top: 40, ink: 13, color: "#FFF4CF" };

export function streakBadge(streak: number, size: StreakBadgeSize) {
  if (streak <= 0) return `/assets/streak-badge/ice-streak-badge-${size}.svg`;
  return `/assets/streak-badge/fire-streak-badge-${size}-${fireTier(streak).level}.svg`;
}

/** Where the live count belongs on the plate that `streakBadge` returns. */
export function streakBadgeCount(streak: number, size: StreakBadgeSize): StreakCountPlacement {
  const key = streak <= 0 ? `${size}-ice` : `${size}-${fireTier(streak).level}`;
  return (streakCounts as Record<string, StreakCountPlacement>)[key] ?? FALLBACK_COUNT;
}

/** Square milestone glyph, used in place of the generic flame icons. */
export function streakBadgeIcon(streak: number) {
  if (streak <= 0) return "/assets/streak-badge/ice-streak-badge-icon.svg";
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

/** One glyph of the stylised digit sheet, in the sheet's own coordinates. */
type StreakDigit = {
  /** Outline, still positioned where the sheet drew it. */
  d: string;
  /** Shift that moves the glyph's ink box to the origin. */
  dx: number;
  dy: number;
  /** Ink width, used as the advance so digits sit at their real widths. */
  w: number;
};

const DIGITS = streakDigits as { height: number; gap: number; digits: Record<string, StreakDigit> };

export type StreakNumber = {
  /** Run size in glyph units; scale the height, the width follows. */
  width: number;
  height: number;
  paths: Array<{ d: string; transform: string }>;
};

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Composes a streak out of the artwork's stylised numerals, laid left to right
 * on their measured ink boxes. Digits keep the sheet's own vertical placement,
 * so a "7" or "9" still dips the way the artwork drew it.
 */
export function streakNumber(value: number): StreakNumber {
  let cursor = 0;
  const paths: StreakNumber["paths"] = [];

  for (const char of String(Math.max(0, Math.round(value)))) {
    const glyph = DIGITS.digits[char];
    if (!glyph) continue;
    paths.push({ d: glyph.d, transform: `translate(${round(cursor + glyph.dx)} ${glyph.dy})` });
    cursor += glyph.w + DIGITS.gap;
  }

  return {
    width: round(Math.max(cursor - DIGITS.gap, 1)),
    height: DIGITS.height,
    paths,
  };
}

/** A day key counted from the epoch, so adjacent days differ by exactly one. */
export function dayNumber(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

export function isStreakDayActive(log: StudyLog | undefined): boolean {
  return Boolean(log && ((log.newWords ?? 0) + (log.reviews ?? 0) > 0 || log.recovered));
}

export interface StreakRecoveryInfo {
  /** Whether yesterday was missed and can still be recovered today. */
  eligible: boolean;
  /** The streak length before yesterday was missed. */
  lostStreak: number;
  /** YYYY-MM-DD key of the missed yesterday. */
  missedDateKey: string;
  /** End-of-day deadline timestamp (ms) for completing the recovery. */
  deadlineMs: number;
}

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Detects if the learner missed *only* yesterday (breaking a streak of >= 1
 * consecutive days ending two days ago) and has not yet recovered it.
 * Recovery is available until 23:59:59 local time today.
 */
export function getStreakRecoveryInfo(
  logs: Record<string, StudyLog>,
  now = new Date()
): StreakRecoveryInfo {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = localDateKey(yesterday);
  const yesterdayLog = logs[yesterdayKey];

  const deadline = new Date(today);
  deadline.setHours(23, 59, 59, 999);

  if (isStreakDayActive(yesterdayLog)) {
    return { eligible: false, lostStreak: 0, missedDateKey: yesterdayKey, deadlineMs: deadline.getTime() };
  }

  const cursor = new Date(yesterday);
  cursor.setDate(cursor.getDate() - 1);

  let lostStreak = 0;
  while (isStreakDayActive(logs[localDateKey(cursor)])) {
    lostStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    eligible: lostStreak > 0,
    lostStreak,
    missedDateKey: yesterdayKey,
    deadlineMs: deadline.getTime(),
  };
}

/**
 * The longest run of consecutive study days ever recorded. A streak is never
 * written down on its own: it is the shape of the activity calendar, which is
 * stored per account, so the record survives reloads for free and resets only
 * when the progress itself is reset. Days with no new words and no reviews
 * break the run unless marked recovered.
 */
export function longestStreak(logs: Record<string, StudyLog>) {
  const days = Object.values(logs)
    .filter((log) => isStreakDayActive(log))
    .map((log) => dayNumber(log.date))
    .filter((day) => Number.isFinite(day))
    .sort((a, b) => a - b);

  let best = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const day of days) {
    run = day === previous + 1 ? run + 1 : 1;
    previous = day;
    if (run > best) best = run;
  }
  return best;
}
