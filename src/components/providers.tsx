"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { translate, type Language } from "@/lib/i18n";
import { isDue, newWordProgress, reviewWordProgress, type WordMeta } from "@/lib/schedule";
import type { AppSettings, ProgressState, StudyLog, Word, WordProgress } from "@/lib/types";
import { dateKey } from "@/lib/utils";

const SETTINGS_KEY = "lexio.settings.v1";
const PROGRESS_KEY = "lexio.progress.v1";

const DEFAULT_SETTINGS: AppSettings = {
  language: "vi",
  accent: "us",
  rate: 0.9,
  dailyGoal: 50,
  theme: "light",
};

const EMPTY_PROGRESS: ProgressState = { wordProgress: {}, logs: {} };

interface SettingsContextValue {
  settings: AppSettings;
  hydrated: boolean;
  updateSettings: (patch: Partial<AppSettings>) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  language: Language;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      // Hydration-safe restore of the device-local settings.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
    } catch {
      // ignore malformed storage
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    document.documentElement.lang = settings.language;
  }, [settings, hydrated]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(settings.language, key, vars),
    [settings.language]
  );

  const value = useMemo(
    () => ({ settings, hydrated, updateSettings, t, language: settings.language }),
    [settings, hydrated, updateSettings, t]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) throw new Error("useSettings must be used inside SettingsProvider");
  return context;
}

export function useI18n() {
  const { t, language, settings, updateSettings } = useSettings();
  return { t, language, settings, updateSettings };
}

function zeroLog(date: string): StudyLog {
  return { date, newWords: 0, reviews: 0, correct: 0, wrong: 0, spellingCorrect: 0, spellingWrong: 0 };
}

function touchLog(state: ProgressState, patch: Partial<Omit<StudyLog, "date">>): ProgressState {
  const key = dateKey();
  const current = state.logs[key] ?? zeroLog(key);
  return {
    ...state,
    logs: {
      ...state.logs,
      [key]: {
        ...current,
        newWords: current.newWords + (patch.newWords ?? 0),
        reviews: current.reviews + (patch.reviews ?? 0),
        correct: current.correct + (patch.correct ?? 0),
        wrong: current.wrong + (patch.wrong ?? 0),
        spellingCorrect: (current.spellingCorrect ?? 0) + (patch.spellingCorrect ?? 0),
        spellingWrong: (current.spellingWrong ?? 0) + (patch.spellingWrong ?? 0),
      },
    },
  };
}

export interface SpellingStats {
  attempts: number;
  correct: number;
  accuracy: number;
}


interface ProgressContextValue {
  progress: ProgressState;
  hydrated: boolean;
  learnWord: (wordId: string, meta?: WordMeta) => void;
  reviewWord: (wordId: string, correct: boolean, meta?: WordMeta) => void;
  logPractice: (correct: boolean, count?: number) => void;
  logSpelling: (correct: boolean) => void;
  spelling: SpellingStats;
  resetProgress: () => void;
  getWordProgress: (wordId: string) => WordProgress | undefined;
  dueWords: (words: Word[]) => Word[];
  newWords: (words: Word[], limit?: number) => Word[];
  stats: (words: Word[]) => ProgressStats;
  streak: number;
  today: StudyLog;
}

export interface ProgressStats {
  total: number;
  learned: number;
  mastered: number;
  due: number;
  streak: number;
  today: StudyLog;
  levelCounts: Record<string, { total: number; learned: number; mastered: number }>;
  stepCounts: Record<number, number>;
  recent: Word[];
}

const ProgressContext = createContext<ProgressContextValue | null>(null);

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [progress, setProgress] = useState<ProgressState>(EMPTY_PROGRESS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ProgressState;
        // Hydration-safe restore of the device-local learning progress.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setProgress({
          wordProgress: parsed.wordProgress ?? {},
          logs: parsed.logs ?? {},
        });
      }
    } catch {
      // ignore malformed storage
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  }, [progress, hydrated]);

  const learnWord = useCallback((wordId: string, meta?: WordMeta) => {
    setProgress((current) => {
      if (current.wordProgress[wordId]) return current;
      const record = newWordProgress(wordId, new Date(), meta);
      return touchLog(
        { ...current, wordProgress: { ...current.wordProgress, [wordId]: record } },
        { newWords: 1, correct: 1 }
      );
    });
  }, []);

  const reviewWord = useCallback((wordId: string, correct: boolean, meta?: WordMeta) => {
    setProgress((current) => {
      const existing = current.wordProgress[wordId];
      if (!existing) {
        const record = newWordProgress(wordId, new Date(), meta);
        return touchLog(
          { ...current, wordProgress: { ...current.wordProgress, [wordId]: record } },
          { newWords: 1, correct: correct ? 1 : 0, wrong: correct ? 0 : 1 }
        );
      }
      const updated = reviewWordProgress(existing, correct, new Date(), meta);
      return touchLog(
        { ...current, wordProgress: { ...current.wordProgress, [wordId]: updated } },
        { reviews: 1, correct: correct ? 1 : 0, wrong: correct ? 0 : 1 }
      );
    });
  }, []);

  const logPractice = useCallback((correct: boolean, count = 1) => {
    setProgress((current) =>
      touchLog(current, {
        reviews: count,
        correct: correct ? count : 0,
        wrong: correct ? 0 : count,
      })
    );
  }, []);

  const logSpelling = useCallback((correct: boolean) => {
    setProgress((current) =>
      touchLog(current, { spellingCorrect: correct ? 1 : 0, spellingWrong: correct ? 0 : 1 })
    );
  }, []);

  const resetProgress = useCallback(() => {
    setProgress(EMPTY_PROGRESS);
  }, []);

  const getWordProgress = useCallback(
    (wordId: string) => progress.wordProgress[wordId],
    [progress.wordProgress]
  );

  const dueWords = useCallback(
    (words: Word[]) => words.filter((word) => isDue(progress.wordProgress[word.id])),
    [progress.wordProgress]
  );

  const newWords = useCallback(
    (words: Word[], limit?: number) => {
      const list = words.filter((word) => !progress.wordProgress[word.id]);
      return typeof limit === "number" ? list.slice(0, limit) : list;
    },
    [progress.wordProgress]
  );

  const streak = useMemo(() => computeStreak(progress.logs), [progress.logs]);
  const today = progress.logs[dateKey()] ?? zeroLog(dateKey());

  const spelling = useMemo<SpellingStats>(() => {
    let attempts = 0;
    let correct = 0;
    for (const log of Object.values(progress.logs)) {
      attempts += (log.spellingCorrect ?? 0) + (log.spellingWrong ?? 0);
      correct += log.spellingCorrect ?? 0;
    }
    return { attempts, correct, accuracy: attempts ? Math.round((correct / attempts) * 100) : 0 };
  }, [progress.logs]);

  const stats = useCallback(
    (words: Word[]): ProgressStats => {
      const levelCounts: Record<string, { total: number; learned: number; mastered: number }> = {};
      const stepCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      let learned = 0;
      let mastered = 0;
      let due = 0;

      for (const word of words) {
        if (!levelCounts[word.level]) {
          levelCounts[word.level] = { total: 0, learned: 0, mastered: 0 };
        }
        levelCounts[word.level].total += 1;
        const record = progress.wordProgress[word.id];
        if (record) {
          learned += 1;
          levelCounts[word.level].learned += 1;
          if (record.mastered) {
            mastered += 1;
            levelCounts[word.level].mastered += 1;
          } else if (isDue(record)) {
            due += 1;
          }
          const step = Math.max(1, Math.min(5, record.step));
          stepCounts[step] = (stepCounts[step] ?? 0) + 1;
        }
      }

      const recent = Object.values(progress.wordProgress)
        .sort((a, b) => new Date(b.learnedAt).getTime() - new Date(a.learnedAt).getTime())
        .map((record) => words.find((word) => word.id === record.wordId))
        .filter((word): word is Word => Boolean(word))
        .slice(0, 8);

      return {
        total: words.length,
        learned,
        mastered,
        due,
        streak,
        today,
        levelCounts,
        stepCounts,
        recent,
      };
    },
    [progress.wordProgress, streak, today]
  );

  const value = useMemo(
    () => ({
      progress,
      hydrated,
      learnWord,
      reviewWord,
      logPractice,
      logSpelling,
      spelling,
      resetProgress,
      getWordProgress,
      dueWords,
      newWords,
      stats,
      streak,
      today,
    }),
    [
      progress,
      hydrated,
      learnWord,
      reviewWord,
      logPractice,
      logSpelling,
      spelling,
      resetProgress,
      getWordProgress,
      dueWords,
      newWords,
      stats,
      streak,
      today,
    ]
  );

  return <ProgressContext.Provider value={value}>{children}</ProgressContext.Provider>;
}

export function useProgress() {
  const context = useContext(ProgressContext);
  if (!context) throw new Error("useProgress must be used inside ProgressProvider");
  return context;
}

export function computeStreak(logs: Record<string, StudyLog>) {
  let streak = 0;
  const cursor = new Date();
  const todayKey = dateKey(cursor);
  const todayLog = logs[todayKey];
  const todayActive = todayLog && todayLog.newWords + todayLog.reviews > 0;

  if (!todayActive) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (true) {
    const key = dateKey(cursor);
    const log = logs[key];
    if (!log || log.newWords + log.reviews <= 0) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SettingsProvider>
      <ProgressProvider>{children}</ProgressProvider>
    </SettingsProvider>
  );
}
