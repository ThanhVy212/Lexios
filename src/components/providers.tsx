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
import { useRouter } from "next/navigation";
import {
  fetchProgress,
  fetchSession,
  learnWordOnServer,
  logPracticeOnServer,
  logSpellingOnServer,
  recoverStreakOnServer,
  resetProgressOnServer,
  reviewWordOnServer,
  saveAccount,
  setOfflineUser,
  signOut as signOutRequest,
} from "@/lib/api";
import {
  OFFLINE_GUEST,
  clearMutations,
  clearOfflineUser,
  pendingMutationCount,
  readCache,
  writeCache,
} from "@/lib/offline-db";
import { translate, type Language } from "@/lib/i18n";
import { isDue, isOnTimeReview, newWordProgress, reviewWordProgress, type WordMeta } from "@/lib/schedule";
import { isStreakDayActive, longestStreak } from "@/lib/streak";
import { configureAudio, preloadSfx } from "@/lib/audio";
import {
  DEFAULT_SETTINGS,
  EMPTY_PROGRESS,
  type AppSettings,
  type AuthUser,
  type ProgressState,
  type StudyLog,
  type Word,
  type WordProgress,
} from "@/lib/types";
import { dateKey } from "@/lib/utils";

/* ------------------------------------------------------------------ account */

/** Fired when the account's progress (and its achievement record) is wiped. */
export const PROGRESS_RESET_EVENT = "lexio:progress-reset";

interface AuthContextValue {
  user: AuthUser | null;
  /** False until the first session probe resolved (avoids a sign-in flash). */
  ready: boolean;
  setUser: (user: AuthUser | null) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  const applySession = useCallback((session: AuthUser | null) => {
    // The cache scope has to change before the state, so the first render of a
    // restored offline session already reads the right account's data.
    setOfflineUser(session?.id ?? null);
    void writeCache(OFFLINE_GUEST, "session", session);
    setUser(session);
    setReady(true);
  }, []);

  // The server answers with the account and silently rotates an expired
  // access token into a fresh one, so a reload never signs the user out. The
  // last account is painted from the device cache first, then reconciled, so
  // the shell does not stay blank while the probe is in flight.
  useEffect(() => {
    let alive = true;
    // Start the probe and the device read together: the cached account can
    // paint while the request is still in flight.
    const probe = fetchSession()
      .then((session) => ({ ok: true as const, session }))
      .catch((error: unknown) => ({ ok: false as const, error }));
    void (async () => {
      const cached = await readCache<AuthUser | null>(OFFLINE_GUEST, "session");
      if (!alive) return;
      if (cached) applySession(cached);

      const result = await probe;
      if (!alive) return;
      if (result.ok) {
        applySession(result.session);
      } else if (!cached) {
        // The connection is gone (or the API is unreachable). An installed app
        // still opens with the account it last used; the API calls below fall
        // back to the same account's cached deck.
        setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [applySession]);

  // A tab can stay open past the access token's lifetime, and a tab restored
  // from the back/forward cache never re-runs the effect above. Probe again
  // when it becomes active so the header reflects the account without a reload.
  useEffect(() => {
    let alive = true;
    let lastProbe = Date.now();
    const revalidate = () => {
      if (!alive || document.visibilityState !== "visible") return;
      if (Date.now() - lastProbe < 30_000) return;
      lastProbe = Date.now();
      fetchSession()
        .then((session) => {
          if (alive) applySession(session);
        })
        .catch(() => {
          // Keep the last known account; the next foreground event retries.
        });
    };
    window.addEventListener("focus", revalidate);
    window.addEventListener("pageshow", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      alive = false;
      window.removeEventListener("focus", revalidate);
      window.removeEventListener("pageshow", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [applySession]);

  const signOut = useCallback(async () => {
    // A failed request (offline, expired token) must not trap the user in the
    // account: the local session is cleared either way.
    await signOutRequest().catch(() => {});
    // Signing out is also the shared-device boundary: remove the account's
    // offline deck, queued answers and the cached profile.
    const previousId = user?.id;
    setOfflineUser(null);
    void writeCache(OFFLINE_GUEST, "session", null);
    if (previousId) void clearOfflineUser(previousId);
    setUser(null);
    router.replace("/signin");
    // The shell still holds the previous route's trees; refresh drops them.
    router.refresh();
  }, [router, user?.id]);

  const value = useMemo(() => ({ user, ready, setUser, signOut }), [user, ready, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}

/* ----------------------------------------------------------------- settings */

interface SettingsContextValue {
  settings: AppSettings;
  hydrated: boolean;
  updateSettings: (patch: Partial<AppSettings>) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  language: Language;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { user, setUser } = useAuth();
  // Spread the defaults so an account cached before a new preference existed
  // still gets a defined value instead of `undefined`.
  const [settings, setSettings] = useState<AppSettings>({
    ...DEFAULT_SETTINGS,
    ...user?.settings,
  });

  // Preferences live on the account, which arrives one request after mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user) setSettings({ ...DEFAULT_SETTINGS, ...user.settings });
  }, [user]);

  useEffect(() => {
    document.documentElement.lang = settings.language;
  }, [settings.language]);

  // Sound effects are decoded after the initial data fetches settle so they
  // do not compete with session, progress, and achievement requests on boot.
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => preloadSfx(), { timeout: 2000 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => preloadSfx(), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    configureAudio({
      masterVolume: settings.masterVolume,
      voiceVolume: settings.voiceVolume,
      sfxVolume: settings.sfxVolume,
      voice: settings.voice,
    });
  }, [settings.masterVolume, settings.sfxVolume, settings.voice, settings.voiceVolume]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((current) => ({ ...current, ...patch }));
      if (!user) return;
      saveAccount({ settings: patch })
        .then((updated) => {
          if (updated) setUser(updated);
        })
        .catch(() => {
          // Keep the optimistic value; the next successful save persists it.
        });
    },
    [user, setUser]
  );

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(settings.language, key, vars),
    [settings.language]
  );

  const value = useMemo(
    () => ({ settings, hydrated: true, updateSettings, t, language: settings.language }),
    [settings, updateSettings, t]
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

/* ----------------------------------------------------------------- progress */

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
        games: (current.games ?? 0) + (patch.games ?? 0),
        reviewAnswers: (current.reviewAnswers ?? 0) + (patch.reviewAnswers ?? 0),
        onTime: (current.onTime ?? 0) + (patch.onTime ?? 0),
        early: (current.early ?? 0) + (patch.early ?? 0),
        late: (current.late ?? 0) + (patch.late ?? 0),
      },
    },
  };
}

/**
 * The early-bird/night-owl windows, read from the device clock. The API gets the
 * same hour so the server copy of the day agrees with this one.
 */
function hourPatch(): Partial<StudyLog> {
  const hour = new Date().getHours();
  if (hour >= 4 && hour < 7) return { early: 1 };
  if (hour >= 22 || hour < 4) return { late: 1 };
  return {};
}

/** Word metadata travels to the API so dashboards can render without a join. */
function metaBody(meta?: WordMeta): Record<string, string> {
  if (!meta) return {};
  const body: Record<string, string> = {};
  if (meta.level) body.level = meta.level;
  if (meta.topic) body.topic = meta.topic;
  if (meta.word) body.word = meta.word;
  return body;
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
  /** Bumps today's finished-round counter (the session API records the rest). */
  logGameRound: () => void;
  recoverStreak: (missedDateKey: string, targetReviews: number, targetGames: number) => void;
  spelling: SpellingStats;
  resetProgress: () => void;
  getWordProgress: (wordId: string) => WordProgress | undefined;
  dueWords: (words: Word[]) => Word[];
  newWords: (words: Word[], limit?: number) => Word[];
  stats: (words: Word[]) => ProgressStats;
  streak: number;
  /** Longest run of consecutive study days this account has ever reached. */
  bestStreak: number;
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

/**
 * Signed-in accounts read and write their schedule on the server. Guests keep
 * a session-only copy: learning and games work, but nothing survives a reload
 * and no streak is recorded for them.
 */
export function ProgressProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [progress, setProgress] = useState<ProgressState>(EMPTY_PROGRESS);
  const [hydrated, setHydrated] = useState(false);

  // Every accepted answer (including one waiting for sync) is mirrored to
  // IndexedDB, so a cold start with no connection shows the same schedule.
  useEffect(() => {
    if (!userId || !hydrated) return;
    void writeCache(userId, "progress", progress);
  }, [userId, hydrated, progress]);

  useEffect(() => {
    let alive = true;
    if (!userId) {
      /* eslint-disable react-hooks/set-state-in-effect */
      setProgress(EMPTY_PROGRESS);
      setHydrated(true);
      /* eslint-enable react-hooks/set-state-in-effect */
      return () => {
        alive = false;
      };
    }

    // Show the schedule cached on this device straight away, then reconcile
    // with the server. A cold start no longer waits for the API before the
    // dashboard can paint its streak and counts.
    void (async () => {
      const cached = await readCache<ProgressState>(userId, "progress");
      if (!alive) return;
      if (cached) {
        setProgress(cached);
        setHydrated(true);
      }

      // Answers queued while offline are only on this device; applying the
      // server snapshot would hide them until the next full reload.
      const pending = await pendingMutationCount(userId).catch(() => 0);
      const state = await fetchProgress();
      if (!alive) return;
      if (pending === 0) setProgress(state);
      setHydrated(true);
    })();

    return () => {
      alive = false;
    };
  }, [userId]);

  const learnWord = useCallback(
    (wordId: string, meta?: WordMeta) => {
      setProgress((current) => {
        if (current.wordProgress[wordId]) return current;
        const record = newWordProgress(wordId, new Date(), meta);
        return touchLog(
          { ...current, wordProgress: { ...current.wordProgress, [wordId]: record } },
          { newWords: 1, correct: 1, ...hourPatch() }
        );
      });
      if (userId) learnWordOnServer(wordId, metaBody(meta)).catch(() => {});
    },
    [userId]
  );

  const reviewWord = useCallback(
    (wordId: string, correct: boolean, meta?: WordMeta) => {
      setProgress((current) => {
        const existing = current.wordProgress[wordId];
        if (!existing) {
          const record = newWordProgress(wordId, new Date(), meta);
          return touchLog(
            { ...current, wordProgress: { ...current.wordProgress, [wordId]: record } },
            { newWords: 1, correct: correct ? 1 : 0, wrong: correct ? 0 : 1, ...hourPatch() }
          );
        }
        // Mirrors the server: only an answer given while the word is due
        // and within its on-time grace window counts toward on-time achievements.
        const onTime = isOnTimeReview(existing);
        const updated = reviewWordProgress(existing, correct, new Date(), meta);
        return touchLog(
          { ...current, wordProgress: { ...current.wordProgress, [wordId]: updated } },
          {
            reviews: 1,
            reviewAnswers: 1,
            onTime: onTime ? 1 : 0,
            correct: correct ? 1 : 0,
            wrong: correct ? 0 : 1,
            ...hourPatch(),
          }
        );
      });
      if (userId) reviewWordOnServer(wordId, correct, metaBody(meta)).catch(() => {});
    },
    [userId]
  );

  const logPractice = useCallback(
    (correct: boolean, count = 1) => {
      setProgress((current) =>
        touchLog(current, {
          reviews: count,
          correct: correct ? count : 0,
          wrong: correct ? 0 : count,
          ...hourPatch(),
        })
      );
      if (userId) logPracticeOnServer(correct, count).catch(() => {});
    },
    [userId]
  );

  const logSpelling = useCallback(
    (correct: boolean) => {
      setProgress((current) =>
        touchLog(current, {
          spellingCorrect: correct ? 1 : 0,
          spellingWrong: correct ? 0 : 1,
          ...hourPatch(),
        })
      );
      if (userId) logSpellingOnServer(correct).catch(() => {});
    },
    [userId]
  );

  /**
   * Local half of a finished game round. The session endpoint adds the rest
   * (per-mode record and the cross-round streaks), but the daily counters are
   * touched here too so the marathon plates move without a reload.
   */
  const logGameRound = useCallback(() => {
    setProgress((current) => touchLog(current, { games: 1, ...hourPatch() }));
  }, []);

  const resetProgress = useCallback(() => {
    setProgress(EMPTY_PROGRESS);
    if (!userId) return;
    // A queued answer from before the reset must not repopulate the server
    // schedule after this point.
    void clearMutations(userId).then(() => {
      window.dispatchEvent(new Event("lexio:progress-queued"));
    });
    resetProgressOnServer().catch(() => {});
    // The server wipes the collection with the progress, so the achievements
    // provider is told to refetch instead of showing stale claims.
    window.dispatchEvent(new Event(PROGRESS_RESET_EVENT));
  }, [userId]);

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
  const bestStreak = useMemo(() => longestStreak(progress.logs), [progress.logs]);
  const today = progress.logs[dateKey()] ?? zeroLog(dateKey());

  const recoverStreak = useCallback(
    (missedDateKey: string, targetReviews: number, targetGames: number) => {
      const todayDateKey = dateKey();
      setProgress((prev) => {
        const missed = prev.logs[missedDateKey] ?? zeroLog(missedDateKey);
        return {
          ...prev,
          logs: {
            ...prev.logs,
            [missedDateKey]: { ...missed, recovered: true },
          },
        };
      });
      if (userId !== OFFLINE_GUEST) {
        void recoverStreakOnServer({
          missedDateKey,
          todayDateKey,
          targetReviews,
          targetGames,
        });
      }
    },
    [userId]
  );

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
      logGameRound,
      recoverStreak,
      spelling,
      resetProgress,
      getWordProgress,
      dueWords,
      newWords,
      stats,
      streak,
      bestStreak,
      today,
    }),
    [
      progress,
      hydrated,
      learnWord,
      reviewWord,
      logPractice,
      logSpelling,
      logGameRound,
      recoverStreak,
      spelling,
      resetProgress,
      getWordProgress,
      dueWords,
      newWords,
      stats,
      streak,
      bestStreak,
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

/**
 * Current streak: the run of active days that reaches today, or yesterday
 * while today is still in progress. A day with no new words and no reviews
 * breaks the run, so skipping one full day resets the streak to 0.
 */
export function computeStreak(logs: Record<string, StudyLog>, now = new Date()) {
  const active = (log: StudyLog | undefined) => isStreakDayActive(log);

  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayActive = active(logs[dateKey(cursor)]);

  // Today's absence is not a missed day yet; allow the run to end yesterday.
  // From there every consecutive active day extends the streak, and the first
  // empty day stops it. If yesterday was empty too, the streak is already 0.
  if (!todayActive) cursor.setDate(cursor.getDate() - 1);

  let streak = 0;
  while (active(logs[dateKey(cursor)])) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <SettingsProvider>
        <ProgressProvider>{children}</ProgressProvider>
      </SettingsProvider>
    </AuthProvider>
  );
}
