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

export function reviewWordProgress(
  progress: WordProgress,
  correct: boolean,
  now = new Date(),
  meta: WordMeta = {}
): WordProgress {
  if (correct) {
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
    };
  }

  return {
    ...progress,
    ...meta,
    step: 1,
    mastered: false,
    lastReviewedAt: now.toISOString(),
    nextReviewAt: nextReviewForStep(1, now),
    timesWrong: progress.timesWrong + 1,
    lastResult: "wrong",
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
