import type { WordProgress } from "@/lib/types";
import { addDays, addMinutes } from "@/lib/utils";

export type Translator = (key: string, vars?: Record<string, string | number>) => string;

export interface GoldenStep {
  step: number;
  delayMinutes: number;
  color: string;
  /** Growth artwork for this round, taken from `public/assets/icons`. */
  icon: string;
}

/**
 * The five scientifically supported review rounds:
 * 15–20 minutes, 1 day, 3–4 days, 1 week, 1 month.
 * Labels live in the i18n dictionary under review.round{n}.*
 */
export const GOLDEN_STEPS: GoldenStep[] = [
  { step: 1, delayMinutes: 20, color: "#22c55e", icon: "/assets/icons/round1.svg" },
  { step: 2, delayMinutes: 60 * 24, color: "#0ea5e9", icon: "/assets/icons/round2.svg" },
  { step: 3, delayMinutes: 60 * 24 * 3.5, color: "#8b5cf6", icon: "/assets/icons/round3.svg" },
  { step: 4, delayMinutes: 60 * 24 * 7, color: "#f59e0b", icon: "/assets/icons/round4.svg" },
  { step: 5, delayMinutes: 60 * 24 * 30, color: "#ef4444", icon: "/assets/icons/round5.svg" },
];

export function stepInfo(step: number): GoldenStep {
  return GOLDEN_STEPS.find((item) => item.step === step) ?? GOLDEN_STEPS[0];
}

export function stepTitle(step: number, t: Translator) {
  return t(`review.round${stepInfo(step).step}.title`);
}

export function stepDelayLabel(step: number, t: Translator) {
  return t(`review.round${stepInfo(step).step}.short`);
}

export function stepDescription(step: number, t: Translator) {
  return t(`review.round${stepInfo(step).step}.desc`);
}

export function nextReviewForStep(step: number, from = new Date()) {
  const info = stepInfo(step);
  if (info.delayMinutes < 60 * 24) return addMinutes(from, info.delayMinutes).toISOString();
  return addDays(from, info.delayMinutes / (60 * 24)).toISOString();
}

/** A demoted word is retried after 20 minutes, at the level it fell to. */
const DEMOTED_RETRY_MINUTES = 20;
/** Passing the demoted level restores the old level, checked again after 1 hour. */
const RESTORE_RETRY_MINUTES = 60;

export interface WordMeta {
  level?: WordProgress["level"];
  topic?: string;
  word?: string;
}

export function newWordProgress(wordId: string, now = new Date(), meta: WordMeta = {}): WordProgress {
  return {
    wordId,
    step: 1,
    mastered: false,
    learnedAt: now.toISOString(),
    lastReviewedAt: now.toISOString(),
    nextReviewAt: nextReviewForStep(1, now),
    timesCorrect: 0,
    timesWrong: 0,
    lastResult: "correct",
    ...meta,
  };
}

/**
 * Applies one answer to the schedule.
 *
 * A correct answer advances normally, except when the word is climbing back
 * from a mistake: passing the demoted level restores the level it fell from and
 * schedules a short 1-hour confirmation instead of the full interval (a round-5
 * word would otherwise wait a month again).
 *
 * A wrong answer only drops one level, never all the way to round 1, and the
 * demoted level comes back after 20 minutes.
 */
export function reviewWordProgress(
  progress: WordProgress,
  correct: boolean,
  now = new Date(),
  meta: WordMeta = {}
): WordProgress {
  if (correct) {
    const restore = progress.recoveryStep;

    if (restore && restore > progress.step) {
      return {
        ...progress,
        ...meta,
        step: Math.min(5, restore),
        mastered: false,
        lastReviewedAt: now.toISOString(),
        nextReviewAt: addMinutes(now, RESTORE_RETRY_MINUTES).toISOString(),
        timesCorrect: progress.timesCorrect + 1,
        lastResult: "correct",
        recoveryStep: undefined,
      };
    }

    const isFinal = progress.step >= 5;
    return {
      ...progress,
      ...meta,
      step: isFinal ? 5 : progress.step + 1,
      mastered: isFinal,
      lastReviewedAt: now.toISOString(),
      nextReviewAt: isFinal ? "" : nextReviewForStep(progress.step + 1, now),
      timesCorrect: progress.timesCorrect + 1,
      lastResult: "correct",
      recoveryStep: undefined,
    };
  }

  const dropped = progress.step > 1;
  return {
    ...progress,
    ...meta,
    step: dropped ? progress.step - 1 : 1,
    mastered: false,
    lastReviewedAt: now.toISOString(),
    nextReviewAt: addMinutes(now, DEMOTED_RETRY_MINUTES).toISOString(),
    timesWrong: progress.timesWrong + 1,
    lastResult: "wrong",
    // Remember the level the word fell from so the next correct answer can
    // restore it with the short confirmation. At round 1 there is nowhere to
    // fall, so any previous recovery target is kept.
    recoveryStep: dropped ? progress.step : progress.recoveryStep,
  };
}

export function isDue(progress: WordProgress | undefined, now = new Date()) {
  if (!progress) return false;
  if (progress.mastered) return false;
  if (!progress.nextReviewAt) return false;
  return new Date(progress.nextReviewAt).getTime() <= now.getTime();
}

export function dueCountdown(progress: WordProgress | undefined) {
  if (!progress || !progress.nextReviewAt) return "";
  return progress.nextReviewAt;
}

/** Frequency-of-mistakes weight used to prioritise tricky words. */
export function difficultyScore(progress: WordProgress) {
  const attempts = progress.timesCorrect + progress.timesWrong;
  const errorRate = attempts ? progress.timesWrong / attempts : 0;
  const leeches = progress.timesWrong >= 3 ? 2 : 0;
  return errorRate * 3 + leeches - progress.step * 0.1;
}

/** Due words first, hardest words before easier ones. */
export function sortForReview(records: WordProgress[], now = new Date()) {
  return [...records]
    .filter((record) => isDue(record, now))
    .sort((a, b) => {
      const dueDiff = new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime();
      if (Math.abs(dueDiff) > 60 * 60 * 1000) return dueDiff;
      return difficultyScore(b) - difficultyScore(a);
    });
}

export type ReviewStepFilter = number | "all";

/** All five rounds share the same buckets, even for unexpected stored steps. */
export function reviewStep(record: Pick<WordProgress, "step">) {
  return Math.max(1, Math.min(5, record.step));
}

/**
 * Exercise format used by the review quiz.
 *
 * `retype` is listen → copy the word. `meaning-retype` is the harder final
 * check: the prompt is only the meaning, so the learner has to produce the
 * spelling from memory instead of echoing what the audio just said.
 */
export type ReviewDirection =
  | "word-meaning"
  | "meaning-word"
  | "listen"
  | "retype"
  | "meaning-retype";

/** Typing directions render the spelling grid instead of multiple choice. */
export function isTypingDirection(direction: ReviewDirection) {
  return direction === "retype" || direction === "meaning-retype";
}

/**
 * Each milestone has a fixed exercise format:
 * - Round 1: hear the word and choose it.
 * - Rounds 2–3: recall either word → meaning or meaning → word.
 * - Round 4: listen and retype the word.
 * - Round 5: read the meaning and retype the word without hearing it first.
 *
 * The random source is injectable so the mapping stays easy to test.
 */
export function reviewDirection(step: number, random: () => number = Math.random): ReviewDirection {
  const bucket = reviewStep({ step });
  if (bucket === 1) return "listen";
  if (bucket <= 3) return random() < 0.5 ? "word-meaning" : "meaning-word";
  return bucket === 4 ? "retype" : "meaning-retype";
}

export interface ReviewRounds {
  /** Due records, hardest and most overdue first. */
  due: WordProgress[];
  /** How many due words sit at each round. */
  counts: Record<number, number>;
}

/**
 * One pass over the schedule for the review overview: the sorted due queue and
 * the number of words waiting at each milestone.
 */
export function reviewRounds(records: WordProgress[], now = new Date()): ReviewRounds {
  const due = sortForReview(records, now);
  const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const record of due) counts[reviewStep(record)] += 1;
  return { due, counts };
}

/**
 * Narrows an already-sorted due queue to one milestone. The caller passes the
 * output of `reviewRounds`/`sortForReview`, so this stays a pure list filter.
 */
export function filterReviewStep(due: WordProgress[], step: ReviewStepFilter) {
  if (step === "all") return due;
  return due.filter((record) => reviewStep(record) === step);
}

/**
 * Grace period (in milliseconds) after `nextReviewAt` during which
 * a review is considered "on time" (đúng hạn).
 * Beyond this window, the review is considered "overdue" (quá hạn).
 *
 * - Vòng 1 (20 phút): Đúng hạn trong vòng 24 giờ kể từ lúc đến hạn (do người dùng thường ôn tập theo ngày). Ngoài 24 giờ là quá hạn.
 * - Vòng 2 (1 ngày): Đúng hạn trong vòng 24 giờ tiếp theo kể từ lúc đến hạn. Ngoài 24 giờ là quá hạn.
 * - Vòng 3 (3.5 ngày): Đúng hạn trong vòng 48 giờ (2 ngày) kể từ lúc đến hạn. Ngoài 48 giờ là quá hạn.
 * - Vòng 4 (7 ngày): Đúng hạn trong vòng 96 giờ (4 ngày) kể từ lúc đến hạn. Ngoài 96 giờ là quá hạn.
 * - Vòng 5 (30 ngày): Đúng hạn trong vòng 7 ngày (168 giờ) kể từ lúc đến hạn. Ngoài 7 ngày là quá hạn.
 */
export function reviewGracePeriodMs(step: number): number {
  switch (step) {
    case 1:
      return 24 * 60 * 60 * 1000;
    case 2:
      return 24 * 60 * 60 * 1000;
    case 3:
      return 48 * 60 * 60 * 1000;
    case 4:
      return 96 * 60 * 60 * 1000;
    case 5:
      return 7 * 24 * 60 * 60 * 1000;
    default:
      return 24 * 60 * 60 * 1000;
  }
}

export type ReviewTiming = "early" | "on-time" | "overdue" | "unknown";

export function getReviewTiming(
  progress: WordProgress | { nextReviewAt?: string; step?: number } | undefined,
  now = new Date()
): ReviewTiming {
  if (!progress || !progress.nextReviewAt) return "unknown";
  const dueAt = new Date(progress.nextReviewAt).getTime();
  if (!Number.isFinite(dueAt)) return "unknown";
  const nowMs = now.getTime();
  if (nowMs < dueAt) return "early";
  const step = progress.step ?? 1;
  const grace = reviewGracePeriodMs(step);
  if (nowMs <= dueAt + grace) return "on-time";
  return "overdue";
}

export function isOnTimeReview(
  progress: WordProgress | { nextReviewAt?: string; step?: number } | undefined,
  now = new Date()
): boolean {
  return getReviewTiming(progress, now) === "on-time";
}
