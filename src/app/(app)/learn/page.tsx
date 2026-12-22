"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookOpenText,
  Check,
  CheckCircle2,
  Folder,
  Keyboard,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Search,
  Target,
  X,
} from "lucide-react";
import { useAuth, useProgress, useSettings } from "@/components/providers";
import { LearnPathSkeleton, Skeleton } from "@/components/skeletons";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  CharInput,
  ConfirmDialog,
  EmptyState,
  LevelBadge,
  LoadingScreen,
  Modal,
  ProgressBar,
  SpeakButton,
  TopicBadge,
  WordImage,
} from "@/components/ui";
import {
  LEVELS,
  LEVEL_ORDER,
  TOPIC_GROUPS,
  TOPIC_KEYS,
  stageTitle,
  topicDescription,
  topicInfo,
  topicName,
} from "@/data/topics";
import CompletionScreen from "@/components/CompletionScreen";
import type { LearnedWordReviewItem } from "@/components/ResultReviewView";
import WordNote from "@/components/WordNote";
import { fetchDecks, fetchWords, fetchWordsByIds } from "@/lib/api";
import { playSfx, prefetchTTS, pronounceWord } from "@/lib/audio";
import {
  clearLearnSession,
  loadLearnSession,
  saveLearnSession,
  type SavedLearnSession,
} from "@/lib/learn-session";
import { isDue } from "@/lib/schedule";
import { DEFAULT_SESSION } from "@/lib/session";
import type { Level, UserDeck, Word } from "@/lib/types";
import { useFocusMode } from "@/lib/use-focus-mode";
import { useLocalizedMeanings } from "@/lib/use-meanings";
import { cn, formatSpellingAnswer, isAnswerCorrect, posLabel, sanitizeSpellingInput, spellingLength } from "@/lib/utils";
import { useWordNotes } from "@/lib/word-notes";
import { useWordStats } from "@/lib/use-words";

type Phase = "path" | "study" | "done";
type Stage = "front" | "back" | "retype";

interface Misspelled {
  word: Word;
  answer: string;
}

type WordQuery = NonNullable<Parameters<typeof fetchWords>[0]>;

/** The API pages at 200 rows; a topic is often larger than that. */
const WORDS_PAGE_SIZE = 200;
const MAX_WORD_PAGES = 100;

/**
 * Reads every page of a word query. Level badges and "learned it all" checks
 * must count the whole topic — a single 200-row page silently hides the rest
 * and makes untouched levels look finished.
 */
async function fetchEveryWord(query: WordQuery): Promise<Word[]> {
  const words: Word[] = [];
  for (let page = 1; page <= MAX_WORD_PAGES; page += 1) {
    const response = await fetchWords({ ...query, page, limit: WORDS_PAGE_SIZE });
    words.push(...response.words);
    if (!response.hasMore || response.words.length === 0) break;
  }
  return words;
}

/** Collects unseen words page by page until the requested session is full. */
async function fetchUnlearnedWords(
  query: WordQuery,
  requested: number,
  learned: Record<string, unknown>
): Promise<Word[]> {
  const fresh: Word[] = [];
  const seen = new Set<string>();
  const add = (words: Word[]) => {
    for (const word of words) {
      if (seen.has(word.id)) continue;
      seen.add(word.id);
      if (!learned[word.id]) fresh.push(word);
    }
  };

  // A multi-level package is sampled first so the session mixes its levels
  // instead of filling up from the easiest one.
  if ((query.levels?.length ?? 0) > 1) {
    const sample = await fetchWords({
      ...query,
      random: true,
      count: WORDS_PAGE_SIZE,
      limit: WORDS_PAGE_SIZE,
    });
    add(sample.words);
  }

  for (let page = 1; fresh.length < requested && page <= MAX_WORD_PAGES; page += 1) {
    const response = await fetchWords({
      ...query,
      sort: query.sort ?? "level",
      page,
      limit: WORDS_PAGE_SIZE,
    });
    add(response.words);
    if (!response.hasMore || response.words.length === 0) break;
  }

  return fresh.slice(0, requested);
}

function LearnInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, ready: authReady } = useAuth();
  const userId = user?.id ?? "";
  const { t, language, settings } = useSettings();
  const { progress, learnWord, logSpelling } = useProgress();
  const { stats: wordStats, loading: statsLoading } = useWordStats();
  const { noteFor, saveNote } = useWordNotes(userId);

  const [phase, setPhase] = useState<Phase>("path");
  /** A session saved when the learner left mid-card, offered on re-entry. */
  const [resumeCandidate, setResumeCandidate] = useState<SavedLearnSession | null>(null);
  const [resumeChecked, setResumeChecked] = useState(false);

  const [userDecks, setUserDecks] = useState<UserDeck[]>([]);
  const [activeDeckTitle, setActiveDeckTitle] = useState("");
  const [session, setSession] = useState<Word[]>([]);
  const [originalSessionWords, setOriginalSessionWords] = useState<Word[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<string, { answer: string; isCorrect: boolean }>>({});
  const [index, setIndex] = useState(0);
  const [stage, setStage] = useState<Stage>("front");
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<{ correct: boolean; answer: string } | null>(null);
  const [misspelled, setMisspelled] = useState<Misspelled[]>([]);
  /** 0 is the main pass; every later number is a retry pass of missed words. */
  const [reviewRound, setReviewRound] = useState(0);
  const [sessionScore, setSessionScore] = useState({ correct: 0, wrong: 0 });
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  /** The back button asks before abandoning an active card. */
  const [exitConfirm, setExitConfirm] = useState(false);
  const [selectedTopicForLevel, setSelectedTopicForLevel] = useState<string | null>(null);
  /** Levels ticked in the level picker, so a session can span a custom package. */
  const [selectedLevels, setSelectedLevels] = useState<Level[]>([]);
  const [topicLevelCounts, setTopicLevelCounts] = useState<Record<string, number> | null>(null);
  const [topicLevelStats, setTopicLevelStats] = useState<Record<string, { total: number; learned: number; completed: boolean }> | null>(null);
  const [loadingLevels, setLoadingLevels] = useState(false);
  const [query, setQuery] = useState("");
  /** Time spent in the active session, frozen when the session finishes. */
  const [sessionDurationMs, setSessionDurationMs] = useState(0);
  const sessionStartRef = useRef(0);

  // An active card owns the phone screen; the topic picker keeps the app chrome.
  useFocusMode(phase === "study");

  const enterRef = useRef<() => void>(() => {});
  const startedKey = useRef("");

  // Deep links: /learn?topic=food&count=16&level=A1
  const requestedTopic = searchParams.get("topic") ?? "";
  const linkTopic =
    requestedTopic === "all" || TOPIC_KEYS.includes(requestedTopic) ? requestedTopic : null;
  const requestedLevel = searchParams.get("level") ?? "";
  const linkLevel =
    requestedLevel === "all" || LEVEL_ORDER.includes(requestedLevel as Level)
      ? (requestedLevel as Level | "all")
      : null;
  const linkCount = Number(searchParams.get("count") ?? 0);
  const linkDeck = searchParams.get("deck");
  const linkDaily = searchParams.get("daily") === "1";
  const linkPracticeIds = (searchParams.get("practice") ?? "").split(",").filter(Boolean);
  const linkPracticeKey = linkPracticeIds.join(",");
  const linkKey = searchParams.toString();

  const counts = wordStats?.byTopic ?? {};
  const allLevelsSelected = selectedLevels.length === LEVEL_ORDER.length;
  const selectedWordCount = selectedLevels.reduce(
    (sum, level) => sum + (topicLevelCounts?.[level] ?? 0),
    0
  );
  const current = session[index];
  const learnedCount = Object.keys(progress.wordProgress).length;
  const { meaningOf, ready } = useLocalizedMeanings(session, language);

  const resetCard = useCallback((nextStage: Stage) => {
    setTyped("");
    setResult(null);
    setStage(nextStage);
  }, []);

  /** Puts a freshly fetched word list on screen as a new study session. */
  const beginSession = useCallback(
    (words: Word[], title = "") => {
      setActiveDeckTitle(title);
      setSession(words);
      setOriginalSessionWords(words);
      setUserAnswers({});
      setIndex(0);
      setMisspelled([]);
      setReviewRound(0);
      setSessionScore({ correct: 0, wrong: 0 });
      resetCard("front");
      sessionStartRef.current = Date.now();
      setResumeCandidate(null);
      setPhase("study");
    },
    [resetCard]
  );

  const startSession = useCallback(
    async (topic: string, requested: number, levels?: Level[]) => {
      setLoading(true);
      setNotice("");
      setPhase("path");
      try {
        const selected = levels?.filter(Boolean) ?? [];
        // Topic learning always reads the whole topic (dictionary + personal
        // words). The "study source" setting narrows games and reviews, and
        // applying it here made a topic show only the handful of personal
        // words while its card still counted the full dictionary.
        // Read past the first page: a level can hold more than 200 words, and
        // the unseen ones are not always at the top of the alphabetical list.
        const fresh = await fetchUnlearnedWords(
          {
            topic,
            levels: selected.length ? selected : undefined,
          },
          requested,
          progress.wordProgress
        );
        if (!fresh.length) {
          setNotice(t("learn.noWords"));
          setLoading(false);
          return;
        }
        clearLearnSession(userId);
        beginSession(fresh);
      } catch {
        setNotice(t("error.network"));
      }
      setLoading(false);
    },
    [beginSession, progress.wordProgress, t, userId]
  );

  const startDeckSession = useCallback(
    async (deckId: string, deckName?: string, requested = DEFAULT_SESSION) => {
      setLoading(true);
      setNotice("");
      setPhase("path");
      try {
        const words = await fetchEveryWord({ deck: deckId });
        if (!words.length) {
          setNotice(t("learn.noWords"));
          setLoading(false);
          return;
        }
        const unlearned = words.filter((w) => !progress.wordProgress[w.id]);
        if (unlearned.length === 0) {
          setNotice("Tất cả các từ trong bộ từ này đều đã được học! Bạn có thể chuyển sang phần Ôn tập.");
          setLoading(false);
          return;
        }
        const fresh = unlearned.slice(0, requested);

        clearLearnSession(userId);
        beginSession(fresh, deckName || t("nav.decks"));
      } catch {
        setNotice(t("error.network"));
      }
      setLoading(false);
    },
    [beginSession, progress.wordProgress, t, userId]
  );

  /** Fetches a specific set of word ids (most-missed practice, deep links). */
  const startPracticeSession = useCallback(
    async (ids: string[]) => {
      setLoading(true);
      setNotice("");
      setPhase("path");
      try {
        const words = await fetchWordsByIds(ids);
        if (!words.length) {
          setNotice(t("learn.practiceEmpty"));
          setLoading(false);
          return;
        }
        clearLearnSession(userId);
        beginSession(words, t("learn.practiceTitle"));
      } catch {
        setNotice(t("error.network"));
      }
      setLoading(false);
    },
    [beginSession, t, userId]
  );

  /**
   * "Học hôm nay": a balanced round that mixes the words waiting for review
   * with fresh dictionary words, so one tap covers both habits.
   */
  const startDailySession = useCallback(async () => {
    setLoading(true);
    setNotice("");
    setPhase("path");
    try {
      const dueIds = Object.values(progress.wordProgress)
        .filter((record) => isDue(record))
        .map((record) => record.wordId);
      const dueQuota = Math.ceil(DEFAULT_SESSION / 2);
      const dueWords = dueIds.length ? await fetchWordsByIds(dueIds.slice(0, dueQuota)) : [];
      const fresh = await fetchUnlearnedWords(
        {},
        Math.max(0, DEFAULT_SESSION - dueWords.length),
        progress.wordProgress
      );

      const seen = new Set<string>();
      const words: Word[] = [];
      for (const word of [...dueWords, ...fresh]) {
        if (seen.has(word.id)) continue;
        seen.add(word.id);
        words.push(word);
        if (words.length >= DEFAULT_SESSION) break;
      }
      if (!words.length) {
        setNotice(t("learn.dailyEmpty"));
        setLoading(false);
        return;
      }
      clearLearnSession(userId);
      beginSession(words, t("learn.dailyTitle"));
    } catch {
      setNotice(t("error.network"));
    }
    setLoading(false);
  }, [beginSession, progress.wordProgress, t, userId]);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetchDecks()
      .then((res) => {
        if (!alive) return;
        setUserDecks(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user]);

  // Restore the unfinished session once the account is known. Auth resolves a
  // moment after mount, so loading earlier would read the guest slot.
  useEffect(() => {
    if (!authReady) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResumeCandidate(loadLearnSession(userId));
    setResumeChecked(true);
  }, [authReady, userId]);

  // Keep the active card on this device so leaving and returning is seamless.
  useEffect(() => {
    if (phase !== "study" || !session.length) return;
    saveLearnSession(userId, {
      words: session,
      originalWords: originalSessionWords,
      index,
      stage,
      reviewRound,
      score: sessionScore,
      userAnswers,
      misspelled,
      activeDeckTitle,
      elapsedMs: Math.max(0, Date.now() - sessionStartRef.current),
    });
  }, [
    activeDeckTitle,
    index,
    misspelled,
    originalSessionWords,
    phase,
    reviewRound,
    session,
    sessionScore,
    stage,
    userId,
    userAnswers,
  ]);

  // A finished session should never be offered for resume.
  useEffect(() => {
    if (phase === "done") clearLearnSession(userId);
  }, [phase, userId]);

  const resumeSavedSession = useCallback(() => {
    const saved = resumeCandidate;
    if (!saved) return;
    setActiveDeckTitle(saved.activeDeckTitle);
    setSession(saved.words);
    setOriginalSessionWords(saved.originalWords);
    setUserAnswers(saved.userAnswers);
    setIndex(Math.max(0, Math.min(saved.index, saved.words.length - 1)));
    setMisspelled(saved.misspelled);
    setReviewRound(saved.reviewRound);
    setSessionScore(saved.score);
    resetCard(saved.stage);
    sessionStartRef.current = Date.now() - saved.elapsedMs;
    // The deep link that opened this screen is spent; finishing the resumed
    // session must not silently launch a second one.
    startedKey.current = linkKey;
    setResumeCandidate(null);
    setPhase("study");
  }, [linkKey, resetCard, resumeCandidate]);

  const discardSavedSession = useCallback(() => {
    clearLearnSession(userId);
    setResumeCandidate(null);
  }, [userId]);

  // A query string that has already started (or left the screen) must not start
  // again until the URL actually changes back to a link.
  useEffect(() => {
    if (startedKey.current && startedKey.current !== linkKey) startedKey.current = "";
  }, [linkKey]);

  useEffect(() => {
    if (!linkDeck || phase !== "path") return;
    // A saved session takes priority; the learner chooses before we fetch.
    if (!resumeChecked || resumeCandidate) return;
    if (startedKey.current === linkKey) return;
    startedKey.current = linkKey;
    const matched = userDecks.find((d) => d.id === linkDeck);
    void startDeckSession(linkDeck, matched?.name);
  }, [linkDeck, linkKey, phase, resumeCandidate, resumeChecked, startDeckSession, userDecks]);

  // Auto-start or open level selection whenever a topic arrives through the URL.
  useEffect(() => {
    if (!linkTopic || phase !== "path") return;
    if (!resumeChecked || resumeCandidate) return;
    if (startedKey.current === linkKey) return;
    startedKey.current = linkKey;
    if (linkLevel) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void startSession(
        linkTopic,
        linkCount > 0 ? Math.min(200, linkCount) : DEFAULT_SESSION,
        linkLevel && linkLevel !== "all" ? [linkLevel] : undefined
      );
    } else {
      setSelectedLevels([]);
      setSelectedTopicForLevel(linkTopic);
    }
  }, [linkCount, linkKey, linkLevel, linkTopic, phase, resumeCandidate, resumeChecked, startSession]);

  // "Học hôm nay" deep link: mix due words with fresh ones.
  useEffect(() => {
    if (!linkDaily || phase !== "path") return;
    if (!resumeChecked || resumeCandidate) return;
    if (startedKey.current === linkKey) return;
    startedKey.current = linkKey;
    void startDailySession();
  }, [linkDaily, linkKey, phase, resumeCandidate, resumeChecked, startDailySession]);

  // Most-missed practice arrives as a comma-separated list of word ids.
  useEffect(() => {
    if (!linkPracticeKey || phase !== "path") return;
    if (!resumeChecked || resumeCandidate) return;
    if (startedKey.current === linkKey) return;
    startedKey.current = linkKey;
    void startPracticeSession(linkPracticeKey.split(",").filter(Boolean));
  }, [linkKey, linkPracticeKey, phase, resumeCandidate, resumeChecked, startPracticeSession]);

  // Load exact word counts and learned status per level when a topic's level modal is open.
  useEffect(() => {
    if (!selectedTopicForLevel) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTopicLevelCounts(null);
      setTopicLevelStats(null);
      return;
    }
    let alive = true;
    setLoadingLevels(true);
    fetchEveryWord({
      topic: selectedTopicForLevel,
    })
      .then((words) => {
        if (!alive) return;
        const stats: Record<string, { total: number; learned: number; completed: boolean }> = {};
        for (const lvl of LEVEL_ORDER) {
          const lvlWords = words.filter((w) => w.level === lvl);
          const learned = lvlWords.filter((w) => Boolean(progress.wordProgress[w.id])).length;
          stats[lvl] = {
            total: lvlWords.length,
            learned,
            completed: lvlWords.length === 0 || learned >= lvlWords.length,
          };
        }
        setTopicLevelCounts(
          Object.fromEntries(LEVEL_ORDER.map((lvl) => [lvl, stats[lvl]?.total ?? 0]))
        );
        setTopicLevelStats(stats);
        setLoadingLevels(false);
      })
      .catch(() => {
        if (alive) setLoadingLevels(false);
      });
    return () => {
      alive = false;
    };
  }, [progress.wordProgress, selectedTopicForLevel]);

  /**
   * Finishes the current pass. If any word was misspelled, the words from that
   * pass are queued again as a retry pass; the session only ends once a whole
   * pass finishes without a single misspelling.
   *
   * The main pass keeps the normal card → meaning → spelling flow. Retry
   * passes jump straight to spelling so every queued word must be typed again.
   */
  const goNext = useCallback(() => {
    const cur = session[index];
    if (cur && !progress.wordProgress[cur.id]) {
      learnWord(cur.id, { level: cur.level, topic: cur.topic, word: cur.word });
    }
    if (index + 1 < session.length) {
      setIndex(index + 1);
      resetCard(reviewRound > 0 ? "retype" : "front");
      return;
    }
    if (misspelled.length > 0) {
      setSession(misspelled.map((entry) => entry.word));
      setIndex(0);
      setMisspelled([]);
      setReviewRound((round) => round + 1);
      resetCard("retype");
      return;
    }
    setSessionDurationMs(Math.max(1000, Date.now() - sessionStartRef.current));
    setPhase("done");
  }, [index, learnWord, misspelled, progress.wordProgress, resetCard, reviewRound, session]);

  const submitTyped = useCallback(() => {
    if (!current || !typed.trim() || result) return;
    const rawAnswer = typed.trim();
    const correct = isAnswerCorrect(rawAnswer, current.word);
    // The grid strips separators; put the expected spaces back for feedback
    // and for the end-of-session review list.
    const answer = formatSpellingAnswer(rawAnswer, current.word);
    setResult({ correct, answer });

    setUserAnswers((prev) => {
      if (prev[current.id] && !prev[current.id].isCorrect) {
        return prev;
      }
      return { ...prev, [current.id]: { answer, isCorrect: correct } };
    });

    logSpelling(correct);
    setSessionScore((value) => ({
      correct: value.correct + (correct ? 1 : 0),
      wrong: value.wrong + (correct ? 0 : 1),
    }));
    learnWord(current.id, { level: current.level, topic: current.topic, word: current.word });
    if (!correct) setMisspelled((list) => [...list, { word: current, answer }]);

    if (correct) {
      pronounceWord(current.word, {
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        settings: { accent: settings.accent, rate: settings.rate },
      });
    }
  }, [current, learnWord, logSpelling, result, settings.accent, settings.rate, typed]);

  // Keep the latest handlers reachable from the global Enter listener.
  useEffect(() => {
    enterRef.current = () => {
      if (phase !== "study" || !current || exitConfirm) return;
      if (stage === "front") {
        setStage("back");
        return;
      }
      if (stage === "back") {
        resetCard("retype");
        return;
      }
      if (result) goNext();
      else submitTyped();
    };
  }, [current, exitConfirm, goNext, phase, resetCard, result, stage, submitTyped]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter") return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "A" || tag === "SELECT") return;
      event.preventDefault();
      enterRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const backToPath = useCallback(
    (keepSaved = false) => {
      if (keepSaved) {
        // Exit without losing the card: the snapshot stays and is offered back.
        setResumeCandidate(loadLearnSession(userId));
      } else {
        setResumeCandidate(null);
      }
      setPhase("path");
      setActiveDeckTitle("");
      setSession([]);
      setOriginalSessionWords([]);
      setUserAnswers({});
      setIndex(0);
      setMisspelled([]);
      setReviewRound(0);
      resetCard("front");
      if (typeof window !== "undefined" && window.location.search) {
        router.replace("/learn");
      }
    },
    [resetCard, router, userId]
  );

  /** Leaving an active card needs a confirmation; the path itself does not. */
  const requestExit = useCallback(() => {
    if (phase === "study") {
      setExitConfirm(true);
      return;
    }
    backToPath();
  }, [backToPath, phase]);

  const confirmExit = useCallback(() => {
    setExitConfirm(false);
    backToPath(true);
  }, [backToPath]);

  /** Tapping a topic opens the level picker with a clean package selection. */
  const pickTopic = (key: string) => {
    setSelectedLevels([]);
    setSelectedTopicForLevel(key);
  };

  const toggleLevel = (level: Level) => {
    setSelectedLevels((current) =>
      current.includes(level) ? current.filter((item) => item !== level) : [...current, level]
    );
  };

  /** Starts the session with the ticked levels; none ticked means the topic picker. */
  const startSelectedLevels = () => {
    const targetTopic = selectedTopicForLevel;
    if (!targetTopic || !selectedLevels.length) return;
    // Only enforce the "already finished" guard once the per-level counts are
    // known; before that let the session fetch decide.
    if (topicLevelStats) {
      const hasUnlearned = selectedLevels.some(
        (lvl) => (topicLevelStats[lvl]?.total ?? 0) > 0 && !topicLevelStats[lvl]?.completed
      );
      if (!hasUnlearned) {
        setNotice("Tất cả các cấp độ bạn chọn đều đã học hết! Vui lòng chọn thêm cấp độ khác chưa học.");
        return;
      }
    }
    const levels = [...selectedLevels];
    setSelectedTopicForLevel(null);
    void startSession(targetTopic, DEFAULT_SESSION, levels);
  };

  // Pronounce the word the moment a new card appears, synchronized with
  // the exact same voice and audio settings used after typing/replaying.
  useEffect(() => {
    if (phase !== "study" || !current || stage !== "front") return;
    pronounceWord(current.word, {
      audioUs: current.audioUs,
      audioUk: current.audioUk,
      settings: { accent: settings.accent, rate: settings.rate },
    });
  }, [current, phase, settings.accent, settings.rate, stage]);

  // Warm the next card's audio while the learner reads the current one, so the
  // next pronunciation starts from memory instead of waiting for ElevenLabs.
  useEffect(() => {
    const next = session[index + 1];
    if (!next) return;
    void prefetchTTS(next.word, { accent: settings.accent, voice: settings.voice });
  }, [index, session, settings.accent, settings.voice]);

  const progressPct = session.length
    ? Math.round(((index + (result ? 1 : 0)) / session.length) * 100)
    : 0;

  const learnedInTopic = useMemo(() => {
    const map: Record<string, number> = {};
    for (const record of Object.values(progress.wordProgress)) {
      if (record.topic) map[record.topic] = (map[record.topic] ?? 0) + 1;
    }
    return map;
  }, [progress.wordProgress]);

  const term = query.trim().toLowerCase();

  // Searching looks at every topic — including `general`, which the learning
  // path leaves out — because this screen is now the topic browser too.
  const topicMatches = useMemo(() => {
    if (!term) return [];
    return TOPIC_KEYS.filter((key) => {
      const info = topicInfo(key);
      return [key, info.vi, info.en, info.zh, info.descVi, info.descEn, info.descZh]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [term]);

  const renderTopicCard = (key: string) => {
    const info = topicInfo(key);
    const total = counts[key] ?? 0;
    const learned = learnedInTopic[key] ?? 0;
    const pct = total ? Math.min(100, Math.round((learned / total) * 100)) : 0;
    return (
      <button
        key={key}
        type="button"
        onClick={() => pickTopic(key)}
        className="card-surface group flex w-full max-w-full items-center gap-3.5 rounded-[22px] px-3.5 py-3.5 text-left transition-transform duration-300 hover:scale-[1.01] motion-reduce:hover:scale-100 overflow-hidden"
      >
        <span className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[22px] bg-cream sm:h-24 sm:w-24">
          {info.image ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={info.image}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={info.icon}
              alt=""
              loading="lazy"
              className="h-full w-full object-contain p-3"
            />
          )}
        </span>
        <span className="min-w-0 flex-1 overflow-hidden">
          <span className="flex items-center gap-2 min-w-0">
            <span className="truncate min-w-0 font-display text-sm font-extrabold text-ink">
              {topicName(key, language)}
            </span>
            <span className="shrink-0 rounded-full bg-cream px-2 py-0.5 text-2xs font-extrabold text-muted">
              {t("learn.sessionSize", { count: Math.min(DEFAULT_SESSION, total) })}
            </span>
            {learned > 0 && (
              <span className="hidden shrink-0 rounded-full bg-mint-soft px-2 py-0.5 text-2xs font-extrabold text-[#178f86] sm:inline">
                {learned} {t("common.learned").toLowerCase()}
              </span>
            )}
          </span>
          <span className="mt-1 line-clamp-3 block text-xs font-medium leading-snug text-muted">
            {topicDescription(key, language)}
          </span>
          <span className="mt-2 flex items-center gap-2">
            <ProgressBar value={pct} total={100} className="max-w-56 flex-1" />
            <span className="text-2xs font-extrabold text-muted">{pct}%</span>
          </span>
        </span>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cream text-muted transition-colors group-hover:bg-primary-soft group-hover:text-primary">
          <ArrowRight size={17} />
        </span>
      </button>
    );
  };

  // Choosing a level closes the picker and starts fetching immediately. Keep a
  // clear loading screen on top of the path so the choice visibly took effect.
  if (loading) {
    return (
      <LoadingScreen
        className="mx-auto w-full max-w-3xl"
        title={t("learn.loadingWords")}
        description={t("learn.loadingWordsDesc")}
      />
    );
  }

  if (phase === "path") {
    return (
      <div className="space-y-6 w-full max-w-full overflow-x-hidden">
        <header>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              <BookOpenText size={12} /> {t("nav.learn")}
            </Badge>
            <Badge tone="mint">
              <BookOpen size={12} /> {learnedCount} {t("common.learned").toLowerCase()}
            </Badge>
            <Badge tone="sun">
              <Target size={12} /> {t("progress.goalProgress", { done: 0, goal: settings.dailyGoal })}
            </Badge>
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">
            {t("learn.pathTitle")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">
            {t("learn.pathSubtitle")}
          </p>
          {notice && (
            <div className="mt-4 rounded-2xl bg-sun-soft px-4 py-3 text-sm font-bold leading-relaxed text-[#8a6200]">
              {notice}
            </div>
          )}
        </header>

        {resumeCandidate && (
          <Card className="border border-primary/25 bg-primary-soft/40 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-display text-base font-extrabold text-ink">
                  <RotateCcw size={16} className="text-primary" /> {t("learn.resumeTitle")}
                </p>
                <p className="mt-1 text-xs font-semibold leading-relaxed text-muted">
                  {t("learn.resumeDesc", {
                    current: Math.min(resumeCandidate.index + 1, resumeCandidate.words.length),
                    total: resumeCandidate.words.length,
                  })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={resumeSavedSession}>
                  <Play size={14} /> {t("learn.resumeContinue")}
                </Button>
                <Button size="sm" variant="outline" onClick={discardSavedSession}>
                  {t("learn.resumeNew")}
                </Button>
              </div>
            </div>
          </Card>
        )}

        <Card className="p-4">
          <div className="relative">
            <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("topics.searchPlaceholder")}
              aria-label={t("topics.searchLabel")}
              className="h-12 w-full rounded-2xl border border-line bg-cream pl-11 pr-10 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg bg-paper p-1 text-muted hover:text-ink"
                aria-label={t("common.close")}
              >
                <X size={15} />
              </button>
            )}
          </div>
        </Card>

        {statsLoading ? (
          <LearnPathSkeleton />
        ) : term ? (
          topicMatches.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {topicMatches.map((key) => renderTopicCard(key))}
            </div>
          ) : (
            <EmptyState emoji="🔎" title={t("topics.noResults")} description={t("topics.pageSubtitle")} />
          )
        ) : (
          <div className="space-y-7">
            {userDecks.length > 0 && (
              <section className="rounded-3xl border border-line bg-paper p-5 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Folder size={18} className="text-primary" />
                    <div>
                      <h2 className="font-display text-base font-extrabold text-ink">
                        {t("decks.title")}
                      </h2>
                      <p className="text-2xs font-semibold text-muted">
                        Học từ vựng theo các bộ sưu tập riêng của bạn
                      </p>
                    </div>
                  </div>
                  <Link href="/decks" className="text-2xs font-bold text-primary hover:underline">
                    {t("common.all")} ({userDecks.length}) →
                  </Link>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {userDecks.map((deck) => (
                    <button
                      key={deck.id}
                      type="button"
                      onClick={() => void startDeckSession(deck.id, deck.name)}
                      className="group flex items-center justify-between gap-3 rounded-2xl border border-line bg-cream/40 p-3 text-left transition hover:border-primary/50 hover:bg-cream"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-3.5 w-3.5 shrink-0 rounded-full"
                          style={{ backgroundColor: deck.color || "#6C4CF1" }}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-extrabold text-ink group-hover:text-primary">
                            {deck.name}
                          </p>
                          <p className="text-2xs font-semibold text-muted">
                            {t("decks.wordsCount", { count: deck.wordIds?.length ?? 0 })}
                          </p>
                        </div>
                      </div>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-paper text-primary shadow-xs transition-colors group-hover:bg-primary group-hover:text-white">
                        <Play size={13} />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {TOPIC_GROUPS.map((stageGroup, stageIndex) => {
              const keys = stageGroup.keys.filter((key) => TOPIC_KEYS.includes(key));
              if (!keys.length) return null;
              return (
                <section key={stageGroup.title.en}>
                  <div className="mb-3 flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-primary-soft font-display text-sm font-extrabold text-primary">
                      {stageIndex + 1}
                    </span>
                    <div>
                      <h2 className="font-display text-lg font-extrabold text-ink">
                        {stageTitle(stageGroup.title, language)}
                      </h2>
                      <p className="text-xs font-bold text-muted">
                        {t("learn.stepProgress", { current: stageIndex + 1, total: TOPIC_GROUPS.length })} ·{" "}
                        {t("learn.stageTopics", { count: keys.length, size: DEFAULT_SESSION })}
                      </p>
                    </div>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {keys.map((key) => renderTopicCard(key))}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {selectedTopicForLevel && (
          <Modal
            open={Boolean(selectedTopicForLevel)}
            onClose={() => setSelectedTopicForLevel(null)}
            title={
              <div className="flex items-center gap-2">
                <TopicBadge topic={selectedTopicForLevel} />
                <span className="font-display font-extrabold">{topicName(selectedTopicForLevel, language)}</span>
              </div>
            }
          >
            <div className="space-y-4 pt-2">
              <div>
                <h3 className="font-display text-lg font-extrabold text-ink">
                  {t("learn.pickLevel")}
                </h3>
                <p className="mt-1 text-xs font-semibold text-muted">
                  {t("learn.pickLevelsHint")}
                </p>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {LEVEL_ORDER.map((lvl) => {
                  const levelInfo = LEVELS[lvl];
                  const stat = topicLevelStats?.[lvl];
                  const wordCount = stat ? stat.total : (topicLevelCounts ? topicLevelCounts[lvl] ?? 0 : null);
                  const isCompleted = stat?.completed ?? false;
                  const learnedCount = stat?.learned ?? 0;
                  const label = language === "en" ? levelInfo.en : language === "zh" ? levelInfo.zh : levelInfo.vi;
                  const active = selectedLevels.includes(lvl);
                  return (
                    <button
                      key={lvl}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (isCompleted) {
                          if (wordCount === 0) {
                            setNotice(`Cấp độ ${lvl} (${label}) không có từ vựng nào trong chủ đề này!`);
                          } else {
                            setNotice(`Cấp độ ${lvl} (${label}) đã học hết toàn bộ ${stat?.total} từ!`);
                          }
                          return;
                        }
                        toggleLevel(lvl);
                      }}
                      className={cn(
                        "card-surface group flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-all active:scale-[0.99]",
                        isCompleted
                          ? "border-mint/50 bg-mint-soft/30 hover:bg-mint-soft/50"
                          : active
                          ? "border-primary bg-primary-soft/60 shadow-sm"
                          : "border-line hover:border-primary/40 hover:bg-primary-soft/30"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <LevelBadge level={lvl} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-display text-sm font-extrabold text-ink truncate">
                              {lvl} · {label}
                            </p>
                            {isCompleted && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-mint-soft border border-mint/40 px-2 py-0.5 text-3xs font-extrabold text-[#178f86]">
                                <Check size={10} strokeWidth={3} /> Đã học hết
                              </span>
                            )}
                          </div>
                          <p className={cn("text-xs font-semibold", isCompleted ? "text-[#178f86]" : "text-muted")}>
                            {loadingLevels
                              ? t("common.loading")
                              : wordCount !== null
                                ? isCompleted
                                  ? wordCount === 0
                                    ? "Đã học hết (0 từ có sẵn)"
                                    : `Đã học hết ${learnedCount}/${wordCount} từ`
                                  : learnedCount > 0
                                  ? `${wordCount} từ (đã học ${learnedCount})`
                                  : t("learn.wordsAvailable", { count: wordCount })
                                : ""}
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                          isCompleted
                            ? "border-[#178f86] bg-mint-soft text-[#178f86]"
                            : active
                            ? "border-primary bg-primary text-white"
                            : "border-line text-muted group-hover:border-primary/40"
                        )}
                      >
                        {isCompleted ? <Check size={13} strokeWidth={3} /> : active ? <Check size={13} /> : <Plus size={13} />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {(() => {
                const allWordsTotal = topicLevelStats
                  ? Object.values(topicLevelStats).reduce((sum, s) => sum + s.total, 0)
                  : (counts[selectedTopicForLevel] ?? 0);
                const allWordsLearned = topicLevelStats
                  ? Object.values(topicLevelStats).reduce((sum, s) => sum + s.learned, 0)
                  : 0;
                const isAllCompleted = allWordsTotal > 0 && allWordsLearned >= allWordsTotal;
                return (
                  <button
                    type="button"
                    aria-pressed={allLevelsSelected}
                    onClick={() => {
                      if (isAllCompleted) {
                        setNotice("Chủ đề này bạn đã học hết toàn bộ từ vựng!");
                        return;
                      }
                      const incompleteLevels = LEVEL_ORDER.filter(
                        (lvl) => !topicLevelStats?.[lvl]?.completed
                      );
                      setSelectedLevels(allLevelsSelected ? [] : incompleteLevels.length > 0 ? incompleteLevels : [...LEVEL_ORDER]);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-all active:scale-[0.99]",
                      isAllCompleted
                        ? "border-mint/50 bg-mint-soft/30 hover:bg-mint-soft/50"
                        : allLevelsSelected
                        ? "border-primary bg-primary-soft/60"
                        : "border-line bg-cream/70 hover:border-primary/40 hover:bg-primary-soft/40"
                    )}
                  >
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-display text-sm font-extrabold text-ink">{t("common.allLevels")}</p>
                        {isAllCompleted && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-mint-soft border border-mint/40 px-2 py-0.5 text-3xs font-extrabold text-[#178f86]">
                            <Check size={10} strokeWidth={3} /> Đã học hết
                          </span>
                        )}
                      </div>
                      <p className={cn("text-xs font-semibold", isAllCompleted ? "text-[#178f86]" : "text-muted")}>
                        {allWordsTotal
                          ? isAllCompleted
                            ? `Đã học hết ${allWordsLearned}/${allWordsTotal} từ`
                            : allWordsLearned > 0
                            ? `${allWordsTotal} từ (đã học ${allWordsLearned})`
                            : t("learn.wordsAvailable", { count: allWordsTotal })
                          : t("learn.stageTopics", { count: 1, size: DEFAULT_SESSION })}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
                        isAllCompleted
                          ? "border-[#178f86] bg-mint-soft text-[#178f86]"
                          : allLevelsSelected
                          ? "border-primary bg-primary text-white"
                          : "border-line text-muted"
                      )}
                    >
                      {isAllCompleted ? <Check size={13} strokeWidth={3} /> : allLevelsSelected ? <Check size={13} /> : <Plus size={13} />}
                    </span>
                  </button>
                );
              })()}

              <div className="rounded-2xl bg-cream/70 px-3.5 py-3">
                {selectedLevels.length > 0 && (
                  <p className="mb-2 text-xs font-bold text-muted">
                    {loadingLevels
                      ? t("common.loading")
                      : t("learn.selectedLevels", {
                          count: selectedLevels.length,
                          words: selectedWordCount,
                        })}
                  </p>
                )}
                <Button
                  className="w-full"
                  disabled={!selectedLevels.length || loadingLevels}
                  onClick={startSelectedLevels}
                >
                  <ArrowRight size={16} /> {t("learn.startSelected")}
                </Button>
              </div>

              <Link
                href={`/vocabulary?topic=${selectedTopicForLevel}`}
                className="flex items-center justify-center gap-2 rounded-2xl border border-line px-4 py-2.5 text-xs font-extrabold text-muted transition-colors hover:border-primary/40 hover:text-primary"
              >
                <BookOpen size={15} /> {t("nav.dictionary")}
              </Link>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  if (phase === "done") {
    const total = sessionScore.correct + sessionScore.wrong;
    const accuracy = total ? Math.round((sessionScore.correct / total) * 100) : 100;
    const elapsedMs = sessionDurationMs;
    const elapsedSec = Math.round(elapsedMs / 1000);
    const elapsedMinutes = Math.floor(elapsedSec / 60);
    const remainSec = elapsedSec % 60;
    const durationLabel =
      elapsedSec < 60
        ? `${elapsedSec} giây`
        : remainSec > 0
        ? `${elapsedMinutes}p ${remainSec}s`
        : `${elapsedMinutes} phút`;

    const effectiveWords = originalSessionWords.length > 0 ? originalSessionWords : session;
    const learnedReviewItems: LearnedWordReviewItem[] = effectiveWords.map((w) => {
      const typedInfo = userAnswers[w.id];
      return {
        id: w.id,
        word: w,
        hasTyped: Boolean(typedInfo),
        userTyped: typedInfo?.answer,
        isCorrect: typedInfo ? typedInfo.isCorrect : true,
      };
    });

    return (
      <CompletionScreen
        type="study"
        categoryLabel={activeDeckTitle ? `BỘ TỪ: ${activeDeckTitle.toUpperCase()}` : "PHIÊN HỌC 01"}
        breadcrumbText={activeDeckTitle || "Phiên học 01"}
        wordsLearned={effectiveWords}
        learnedReviewItems={learnedReviewItems}
        score={sessionScore.correct}
        total={total}
        accuracy={accuracy}
        durationLabel={durationLabel}
        durationMinutes={Math.max(1, Math.round(elapsedSec / 60))}
        onPrimaryAction={() => {
          playSfx("button");
          backToPath();
        }}
        primaryActionLabel="Tiếp tục hành trình"
        onSecondaryAction={
          linkDeck || activeDeckTitle
            ? () => {
                playSfx("button");
                router.push("/decks");
              }
            : undefined
        }
        secondaryActionLabel={linkDeck || activeDeckTitle ? "Quay lại bộ từ" : undefined}
        onExit={() => {
          playSfx("button");
          router.push("/");
        }}
        exitHref="/"
      />
    );
  }

  if (!current) return null;

  const flipped = stage !== "front";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 sm:space-y-4">
      <div className="sticky top-0 z-30 -mx-1 flex items-center justify-between gap-3 rounded-b-2xl bg-cream/90 px-1 py-2 backdrop-blur-md sm:static sm:mx-0 sm:rounded-none sm:bg-transparent sm:py-0 sm:backdrop-blur-none">
        <button
          type="button"
          onClick={requestExit}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-paper px-3 text-xs font-extrabold text-muted shadow-sm transition-colors hover:text-ink"
        >
          <ArrowLeft size={15} /> {t("common.back")}
        </button>
        <div className="flex items-center gap-1.5 text-xs font-extrabold sm:gap-2">
          <span className="rounded-full bg-mint-soft px-2.5 py-1 text-[#178f86]">
            <Check size={11} className="mr-1 inline" />
            {sessionScore.correct}
          </span>
          <span className="rounded-full bg-coral-soft px-2.5 py-1 text-[#d95736]">
            <X size={11} className="mr-1 inline" />
            {sessionScore.wrong}
          </span>
          <span className="text-muted">
            {t("learn.cardOf", { current: index + 1, total: session.length })}
          </span>
        </div>
      </div>

      {reviewRound > 0 && (
        <p className="flex items-center justify-center gap-1.5 text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">
          <RotateCcw size={12} /> {t("learn.reviewActive", { round: reviewRound })}
        </p>
      )}

      <ProgressBar value={progressPct} total={100} barClassName="from-mint to-primary" />

      {stage === "retype" ? (
        <Card key={`${current.id}-retype`} className="animate-fade-up p-4 sm:p-6">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (result) goNext();
              else submitTyped();
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-primary">
                  {t("learn.stepRetype")}
                </p>
                <p className="mt-1 text-sm font-medium leading-relaxed text-muted">
                  {t("learn.retypeSubtitle")}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <LevelBadge level={current.level} />
                {activeDeckTitle ? (
                  <Badge tone="primary">
                    <Folder size={11} className="mr-1 inline" /> {activeDeckTitle}
                  </Badge>
                ) : (
                  <TopicBadge topic={current.topic} />
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-primary-soft/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">{t("common.meaning")}</p>
                <p className="mt-1 text-lg font-extrabold leading-snug text-ink">{meaningOf(current)}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <AudioButton word={current} label={t("learn.listenBeforeTyping")} />
                  <AudioButton word={current} slow label={t("common.slow")} />
                  <span className="text-xs font-extrabold text-muted">
                    {t("learn.charCount", { count: spellingLength(current.word) })}
                  </span>
                </div>
              </div>
              <WordImage
                word={current}
                onlyWordImage
                className="h-32 w-full shrink-0 rounded-2xl shadow-sm sm:h-28 sm:w-44"
              />
            </div>

            <div className="mt-5">
              <CharInput
                value={typed}
                onChange={(next) => {
                  setTyped(sanitizeSpellingInput(next));
                  if (result) setResult(null);
                }}
                pattern={current.word}
                length={spellingLength(current.word)}
                disabled={Boolean(result)}
                state={result ? (result.correct ? "correct" : "wrong") : "idle"}
                autoFocus
                onSubmit={() => {
                  if (result) goNext();
                  else submitTyped();
                }}
                label={t("learn.retypePlaceholder")}
              />
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <Button
                  type="submit"
                  disabled={!typed.trim() && !result}
                  size="lg"
                  className="w-full sm:w-auto"
                >
                  {result ? <ArrowRight size={16} /> : <Check size={16} />}
                  {result ? t("learn.continueNext") : t("learn.submit")}
                </Button>
                <span className="hidden text-xs font-bold text-muted sm:inline">
                  {t("common.pressEnter")}
                </span>
              </div>
            </div>

            {result?.correct && (
              <p className="mt-3 flex items-center gap-1.5 rounded-2xl bg-mint-soft/60 px-3 py-2 text-sm font-extrabold text-[#178f86]">
                <CheckCircle2 size={15} /> {t("learn.retypeCorrect")}
              </p>
            )}
            {result && !result.correct && (
              <div className="mt-3 rounded-2xl bg-coral-soft/60 px-3 py-2.5 text-sm font-bold leading-relaxed text-[#a63a22]">
                <p className="flex items-center gap-1.5 font-extrabold">
                  <X size={15} /> {t("learn.spelledWrong")}
                </p>
                <p className="mt-1">{t("learn.retypeWrong", { answer: result.answer, word: current.word })}</p>
                <AudioButton word={current} label={t("games.replay")} className="mt-2" />
              </div>
            )}
          </form>
        </Card>
      ) : (
        <div className="perspective-1000">
          <div className={cn("flip-inner relative min-h-[440px] w-full", flipped && "flipped")}>
            {/* Front — clicking the card flips it; Enter is handled globally. */}
            <div
              onClick={() => setStage("back")}
              className={cn(
                "flip-face card-surface cursor-pointer rounded-[26px] p-5 transition-shadow duration-200 hover:shadow-soft sm:p-6",
                flipped ? "absolute inset-0 pointer-events-none overflow-hidden" : "relative min-h-[440px]"
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <LevelBadge level={current.level} />
                  {activeDeckTitle ? (
                    <Badge tone="primary">
                      <Folder size={11} className="mr-1 inline" /> {activeDeckTitle}
                    </Badge>
                  ) : (
                    <TopicBadge topic={current.topic} />
                  )}
                </div>
                <Badge tone="primary">{t("learn.stepCard")}</Badge>
              </div>

              <div className="mt-6 flex flex-col items-center text-center">
                <WordImage
                  word={current}
                  className="rounded-3xl"
                  iconClassName="h-24 w-24 sm:h-28 sm:w-28"
                  photoClassName="h-44 w-64 max-w-full shadow-sm sm:h-52 sm:w-80"
                />
                <h1 className="mt-4 break-words font-display text-3xl font-extrabold leading-tight text-ink sm:mt-5 sm:text-5xl">
                  {current.word}
                </h1>
                <p className="mt-1.5 font-mono text-sm font-bold text-muted">
                  {current.phoneticUs || current.phoneticUk}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <AudioButton word={current} label={t("common.listen")} />
                  <AudioButton word={current} slow label={t("common.slow")} />
                </div>
                <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                  <Badge tone="neutral">{posLabel(current, t, language)}</Badge>
                  {current.source === "manual" && <Badge tone="sun">{t("add.saved")}</Badge>}
                </div>
                <p className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-cream px-3 py-1.5 text-2xs font-extrabold text-muted sm:hidden">
                  <Layers size={12} /> {t("learn.tapToFlip")}
                </p>
              </div>
            </div>

            {/* Back */}
            <div
              className={cn(
                "flip-face flip-back rounded-[26px] border border-line bg-paper p-5 pb-7 shadow-sm sm:p-6 sm:pb-8",
                flipped ? "relative min-h-[440px]" : "absolute inset-0 overflow-hidden"
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-display text-2xl font-extrabold text-ink">{current.word}</p>
                  <p className="font-mono text-xs font-bold text-muted">
                    {current.phoneticUs || current.phoneticUk}
                  </p>
                </div>
                <AudioButton word={current} label={t("common.replay")} />
              </div>

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">{t("common.meaning")}</p>
                  <p className="mt-0.5 text-xl font-extrabold leading-snug text-ink">
                    {ready(current.id) ? (
                      meaningOf(current)
                    ) : (
                      <Skeleton className="h-5 w-48" />
                    )}
                  </p>
                  {current.definition && (
                    <p className="mt-1 text-sm font-medium italic leading-relaxed text-muted">{current.definition}</p>
                  )}
                </div>
                <WordImage
                  word={current}
                  onlyWordImage
                  className="h-32 w-full shrink-0 rounded-2xl shadow-sm sm:h-28 sm:w-44"
                />
              </div>

              {current.example && (
                <div className="mt-3 rounded-2xl bg-primary-soft/60 p-3.5">
                  <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">{t("common.example")}</p>
                  <p className="mt-1 text-sm font-semibold italic leading-relaxed text-ink">“{current.example}”</p>
                  {language === "vi" && current.exampleTranslation && (
                    <p className="mt-1 text-xs font-medium leading-relaxed text-muted">{current.exampleTranslation}</p>
                  )}
                  <SpeakButton text={current.example} label={t("vocabulary.listenExample")} className="mt-2 px-2.5 py-1" />
                </div>
              )}

              <WordNote
                key={current.id}
                note={noteFor(current.id)}
                onSave={(value) => saveNote(current.id, value)}
                className="mt-3"
              />

              {(current.synonyms.length > 0 || current.collocations.length > 0) && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {current.synonyms.map((synonym) => (
                    <Badge key={synonym} tone="mint">
                      ≈ {synonym}
                    </Badge>
                  ))}
                  {current.collocations.map((collocation) => (
                    <Badge key={collocation} tone="sun">
                      {collocation}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <Button className="w-full sm:w-auto" onClick={() => resetCard("retype")}>
                  <Keyboard size={16} /> {t("learn.stepRetype")}
                  <ArrowRight size={16} />
                </Button>
                <Button variant="outline" className="w-full sm:w-auto" onClick={goNext}>
                  {t("learn.nextWord")}
                  <ArrowRight size={16} />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <p className="hidden text-center text-xs font-semibold text-muted sm:block">
        {t("common.pressEnter")} ·{" "}
        <kbd className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-2xs shadow-sm">Enter</kbd>
      </p>

      <ConfirmDialog
        open={exitConfirm}
        title={t("vocabulary.exitTitle")}
        description={t("vocabulary.exitDesc")}
        primaryAction={{ label: t("common.continue"), onClick: () => setExitConfirm(false) }}
        secondaryAction={{ label: t("common.exit"), onClick: confirmExit }}
        onDismiss={() => setExitConfirm(false)}
      />
    </div>
  );
}

export default function LearnPage() {
  return (
    <Suspense fallback={<LearnPathSkeleton />}>
      <LearnInner />
    </Suspense>
  );
}
