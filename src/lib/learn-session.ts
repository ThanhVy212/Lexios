import type { Word } from "@/lib/types";

/** How far into a study card the learner was when they left. */
export type SavedLearnStage = "front" | "back" | "retype";

export interface SavedMisspelling {
  word: Word;
  answer: string;
}

/**
 * A restorable snapshot of an active learn session. The whole word objects are
 * stored (not just ids) so a resumed card looks exactly like the one the
 * learner left, even before the first network request comes back.
 */
export interface SavedLearnSession {
  updatedAt: number;
  words: Word[];
  originalWords: Word[];
  index: number;
  stage: SavedLearnStage;
  reviewRound: number;
  score: { correct: number; wrong: number };
  userAnswers: Record<string, { answer: string; isCorrect: boolean }>;
  misspelled: SavedMisspelling[];
  activeDeckTitle: string;
  /** Time already spent in the session, so the summary stays honest. */
  elapsedMs: number;
}

const PREFIX = "lexio:learn-session:v1:";
/** Abandoned sessions older than this are discarded without prompting. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function storageKey(userId: string) {
  return `${PREFIX}${userId || "guest"}`;
}

export function loadLearnSession(userId: string): SavedLearnSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const data = JSON.parse(raw) as SavedLearnSession;
    if (!data || !Array.isArray(data.words) || data.words.length === 0) return null;
    if (!Number.isFinite(data.updatedAt) || Date.now() - data.updatedAt > MAX_AGE_MS) {
      window.localStorage.removeItem(storageKey(userId));
      return null;
    }
    const index = Math.max(0, Math.min(data.index ?? 0, data.words.length - 1));
    return {
      ...data,
      index,
      originalWords: Array.isArray(data.originalWords) && data.originalWords.length
        ? data.originalWords
        : data.words,
      stage: data.stage === "back" || data.stage === "retype" ? data.stage : "front",
      reviewRound: Math.max(0, data.reviewRound ?? 0),
      score: {
        correct: Math.max(0, data.score?.correct ?? 0),
        wrong: Math.max(0, data.score?.wrong ?? 0),
      },
      userAnswers: data.userAnswers ?? {},
      misspelled: Array.isArray(data.misspelled) ? data.misspelled : [],
      activeDeckTitle: data.activeDeckTitle ?? "",
      elapsedMs: Math.max(0, data.elapsedMs ?? 0),
    };
  } catch {
    return null;
  }
}

export function saveLearnSession(userId: string, session: Omit<SavedLearnSession, "updatedAt">) {
  if (typeof window === "undefined") return;
  try {
    const payload: SavedLearnSession = { ...session, updatedAt: Date.now() };
    window.localStorage.setItem(storageKey(userId), JSON.stringify(payload));
  } catch {
    // Storage can be full or blocked (private mode); the session still works.
  }
}

export function clearLearnSession(userId: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storageKey(userId));
  } catch {
    // Nothing to clean up if storage is unavailable.
  }
}
