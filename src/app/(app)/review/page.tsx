"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Flame,
  Folder,
  Volume2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { useAuth, useProgress, useSettings } from "@/components/providers";
import { WordRowGridSkeleton } from "@/components/skeletons";
import { playSfx } from "@/lib/audio";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  CharInput,
  ConfirmDialog,
  LevelBadge,
  ProgressBar,
  Spinner,
  TopicBadge,
  WordImage,
} from "@/components/ui";
import {
  GOLDEN_STEPS,
  filterReviewStep,
  getReviewTiming,
  isTypingDirection,
  reviewDirection,
  reviewRounds,
  reviewStep,
  stepDelayLabel,
  stepDescription,
  stepInfo,
  stepTitle,
  type ReviewDirection,
} from "@/lib/schedule";
import { fetchDecks, fetchWords, fetchWordsByIds } from "@/lib/api";
import type { UserDeck, Word } from "@/lib/types";
import { pronounceWord, pronounceWordAsync } from "@/lib/audio";
import { useFocusMode } from "@/lib/use-focus-mode";
import { wordsInLanguage } from "@/lib/word-meaning";
import {
  cn,
  formatSpellingAnswer,
  isAnswerCorrect,
  posLabel,
  relativeTime,
  sample,
  sanitizeSpellingInput,
  shuffle,
  spellingLength,
  uniqueBy,
} from "@/lib/utils";
import CompletionScreen from "@/components/CompletionScreen";
import type { GameQuestionReviewItem } from "@/components/ResultReviewView";
import WordNote from "@/components/WordNote";
import { useWordNotes } from "@/lib/word-notes";

type Direction = ReviewDirection | "context-word";
type DirectionMode = "auto" | "word-meaning" | "meaning-word" | "context-word";

interface Question {
  word: Word;
  direction: Direction;
  answer: string;
  options: string[];
  step: number;
  promptText?: string;
}

function blankWordInExample(example: string, word: string): string | null {
  if (!example || !word) return null;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(escaped, "i");
  if (!regex.test(example)) return null;
  return example.replace(regex, "_____");
}

function buildQuestions(
  words: Word[],
  pool: Word[],
  progressMap: Record<string, { step: number }>,
  directionMode: DirectionMode = "auto"
): Question[] {
  return words.map((word) => {
    const step = reviewStep({ step: progressMap[word.id]?.step ?? 1 });
    let direction: Direction = directionMode === "auto" ? reviewDirection(step) : directionMode;
    let promptText: string | undefined;

    if (direction === "context-word") {
      const blanked = blankWordInExample(word.example, word.word);
      if (blanked) {
        promptText = blanked;
      } else {
        direction = "meaning-word";
      }
    }

    const asksForMeaning = direction === "word-meaning";
    const answer = asksForMeaning ? word.meaning : word.word;
    const candidates = uniqueBy(
      pool
        .filter((item) => item.id !== word.id)
        .map((item) => (asksForMeaning ? item.meaning : item.word))
        .filter((value) => value && value !== answer),
      (value) => value
    );
    const options = shuffle([answer, ...sample(candidates, 3)]);
    return { word, direction, answer, options, step, promptText };
  });
}

function ReviewInner() {
  const { t, language, settings } = useSettings();
  const { progress, reviewWord } = useProgress();
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const { noteFor, saveNote } = useWordNotes(user?.id ?? "");
  const [noteEditing, setNoteEditing] = useState(false);

  const linkDeck = searchParams.get("deck");
  const [selectedDeckId, setSelectedDeckId] = useState<string>(linkDeck || "all");
  const [userDecks, setUserDecks] = useState<UserDeck[]>([]);

  const [nowTick, setNowTick] = useState(0);
  const [fetchedDueWords, setFetchedDueWords] = useState<Word[]>([]);
  const [loadedDueKey, setLoadedDueKey] = useState("");
  const [mode, setMode] = useState<"overview" | "quiz" | "done">("overview");
  /** "all" reviews the whole due queue; 1–5 narrow it to one milestone. */
  const [stepFilter, setStepFilter] = useState<number | "all">("all");
  const [directionMode, setDirectionMode] = useState<DirectionMode>("auto");
  /** Time spent in the active quiz, frozen when the quiz finishes. */
  const [sessionDurationMs, setSessionDurationMs] = useState(0);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState("");
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<"correct" | "wrong" | "">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewHistory, setReviewHistory] = useState<GameQuestionReviewItem[]>([]);
  const [starting, setStarting] = useState(false);
  /** The back button asks before leaving a live quiz. */
  const [exitConfirm, setExitConfirm] = useState(false);
  const currentRef = useRef<Question | undefined>(undefined);
  const resultRef = useRef<"" | "correct" | "wrong">("");
  const sessionStartRef = useRef(0);

  // The quiz owns the phone screen; the schedule below keeps the app chrome.
  useFocusMode(mode === "quiz");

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

  // Keep the deck selector in sync with URL-driven navigation. Adjusting state
  // during render (instead of in an effect) avoids a second render pass.
  const [lastLinkDeck, setLastLinkDeck] = useState(linkDeck);
  if (linkDeck !== lastLinkDeck) {
    setLastLinkDeck(linkDeck);
    if (linkDeck) {
      setSelectedDeckId(linkDeck);
      setStepFilter("all");
    }
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick((value) => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const allRecords = useMemo(() => Object.values(progress.wordProgress), [progress.wordProgress]);

  const records = useMemo(() => {
    if (selectedDeckId === "all") return allRecords;
    const matchedDeck = userDecks.find((d) => d.id === selectedDeckId);
    if (!matchedDeck || !matchedDeck.wordIds?.length) return [];
    const deckSet = new Set(matchedDeck.wordIds);
    return allRecords.filter((r) => deckSet.has(r.wordId));
  }, [allRecords, selectedDeckId, userDecks]);

  const now = useMemo(() => {
    void nowTick;
    return new Date();
  }, [nowTick]);

  // Hardest, most-forgotten words are reviewed first. The learner can narrow
  // the queue to one milestone so a big backlog does not become one huge round.
  const { due: scheduledDueRecords } = useMemo(() => reviewRounds(records, now), [records, now]);
  // Fetch the whole due queue once; the milestone filter only narrows the
  // in-memory list, so switching rounds does not spend another request.
  const dueIds = useMemo(
    () => scheduledDueRecords.map((record) => record.wordId),
    [scheduledDueRecords]
  );

  const dueKey = dueIds.join(",");

  useEffect(() => {
    let alive = true;
    if (!dueKey) return;
    fetchWordsByIds(dueKey.split(","))
      .then((words) => {
        if (!alive) return;
        const map = new Map(words.map((word) => [word.id, word]));
        setFetchedDueWords(dueIds.map((id) => map.get(id)).filter((word): word is Word => Boolean(word)));
        setLoadedDueKey(dueKey);
      })
      .catch(() => {
        if (!alive) return;
        // Do not let the previous queue reappear under the new step filter.
        setFetchedDueWords([]);
        setLoadedDueKey(dueKey);
      });
    return () => {
      alive = false;
    };
  }, [dueKey, dueIds]);

  const dueWords = useMemo(
    () => (loadedDueKey === dueKey ? fetchedDueWords : []),
    [dueKey, fetchedDueWords, loadedDueKey]
  );
  const loading = Boolean(dueKey) && loadedDueKey !== dueKey;

  // A schedule row can outlive its word (for example a personal word that was
  // deleted later). Such a row can never become a quiz question, so it must not
  // inflate the "due" counts while the list below can only render loaded words.
  const dueWordsLoaded = Boolean(dueKey) && loadedDueKey === dueKey;
  const availableDueIds = useMemo(() => new Set(dueWords.map((word) => word.id)), [dueWords]);
  const allDueRecords = useMemo(
    () =>
      dueWordsLoaded
        ? scheduledDueRecords.filter((record) => availableDueIds.has(record.wordId))
        : scheduledDueRecords,
    [availableDueIds, dueWordsLoaded, scheduledDueRecords]
  );
  const stepCounts = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const record of allDueRecords) counts[reviewStep(record)] += 1;
    return counts;
  }, [allDueRecords]);
  const dueRecords = useMemo(
    () => filterReviewStep(allDueRecords, stepFilter),
    [allDueRecords, stepFilter]
  );
  const dueCount = dueRecords.length;

  // Quiz prompts, options and list labels come from the language fields stored
  // on the word record; no translation request is made when the app language
  // changes.
  const localizedAllDue = useMemo(() => wordsInLanguage(dueWords, language), [dueWords, language]);
  const localizedDue = useMemo(() => {
    if (stepFilter === "all") return localizedAllDue;
    const ids = new Set(dueRecords.map((record) => record.wordId));
    return localizedAllDue.filter((word) => ids.has(word.id));
  }, [localizedAllDue, dueRecords, stepFilter]);

  const nextDue = useMemo(() => {
    const upcoming = records
      .filter((record) => !record.mastered && record.nextReviewAt)
      .map((record) => record.nextReviewAt)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];
    return upcoming ?? "";
  }, [records]);

  const weakRecords = useMemo(
    () =>
      records
        .filter((record) => (record.timesWrong ?? 0) > 0)
        .sort(
          (a, b) =>
            (b.timesWrong ?? 0) - (a.timesWrong ?? 0) ||
            (b.lastResult === "wrong" ? 1 : 0) - (a.lastResult === "wrong" ? 1 : 0)
        ),
    [records]
  );

  const current = questions[index];

  const launchQuizWithWords = async (targetWords: Word[]) => {
    if (!targetWords.length || starting) return;
    setStarting(true);
    let pool = targetWords;
    try {
      const extra = await fetchWords({ random: true, count: 40 });
      pool = uniqueBy([...targetWords, ...wordsInLanguage(extra.words, language)], (word) => word.id);
    } catch {
      // Offline is fine: the selected words alone still make a quiz.
    }
    setQuestions(buildQuestions(targetWords, pool, progress.wordProgress, directionMode));
    setIndex(0);
    setSelected("");
    setTyped("");
    setResult("");
    setScore({ correct: 0, wrong: 0 });
    setReviewHistory([]);
    sessionStartRef.current = Date.now();
    setMode("quiz");
    setStarting(false);
  };

  const startQuiz = () => launchQuizWithWords(localizedDue);

  const startQuickReview = async () => {
    if (starting) return;
    if (localizedDue.length > 0) {
      await launchQuizWithWords(localizedDue.slice(0, 5));
      return;
    }
    const fallbackIds = (weakRecords.length ? weakRecords : records).slice(0, 5).map((r) => r.wordId);
    if (!fallbackIds.length) return;
    setStarting(true);
    try {
      const fetched = await fetchWordsByIds(fallbackIds);
      const localized = wordsInLanguage(fetched, language);
      setStarting(false);
      await launchQuizWithWords(localized);
    } catch {
      setStarting(false);
    }
  };

  const startWeakWordsReview = async () => {
    if (starting || !weakRecords.length) return;
    const ids = weakRecords.slice(0, 20).map((r) => r.wordId);
    setStarting(true);
    try {
      const fetched = await fetchWordsByIds(ids);
      const map = new Map(wordsInLanguage(fetched, language).map((w) => [w.id, w]));
      const ordered = ids.map((id) => map.get(id)).filter((w): w is Word => Boolean(w));
      setStarting(false);
      await launchQuizWithWords(ordered);
    } catch {
      setStarting(false);
    }
  };

  const nextQuestion = useCallback(() => {
    if (index + 1 >= questions.length) {
      setSessionDurationMs(Math.max(1000, Date.now() - sessionStartRef.current));
      setMode("done");
    } else setIndex(index + 1);
    setSelected("");
    setTyped("");
    setResult("");
  }, [index, questions.length]);

  const answer = useCallback(
    (option: string) => {
      const active = currentRef.current;
      if (!active || resultRef.current) return;
      const correct = option === active.answer;
      setSelected(option);
      setResult(correct ? "correct" : "wrong");
      resultRef.current = correct ? "correct" : "wrong";
      playSfx(correct ? "correct" : "incorrect");
      setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
      setReviewHistory((prev) => [
        ...prev,
        {
          id: `${active.word.id}-${Date.now()}`,
          promptType: active.direction === "listen" ? "audio" : "text",
          promptText:
            active.direction === "listen"
              ? undefined
              : active.direction === "context-word"
              ? active.promptText
              : active.direction === "word-meaning"
              ? active.word.word
              : active.word.meaning,
          audioWord: active.word.word,
          audioUs: active.word.audioUs,
          audioUk: active.word.audioUk,
          userAnswer: option,
          correctAnswer: active.answer,
          isCorrect: correct,
          meaning: active.word.meaning,
          // A "meaning → choose word" prompt already shows the meaning, so the
          // review must not print it a second time. Listening, context and
          // word → meaning questions get the explanation underneath.
          showMeaning:
            active.direction === "listen" ||
            active.direction === "word-meaning" ||
            active.direction === "context-word",
        },
      ]);
      reviewWord(active.word.id, correct, {
        level: active.word.level,
        topic: active.word.topic,
        word: active.word.word,
      });
    },
    [reviewWord]
  );

  const submitRetype = useCallback(() => {
    const active = currentRef.current;
    if (!active || resultRef.current) return;
    const answerText = typed.trim();
    if (!answerText) return;
    const correct = isAnswerCorrect(answerText, active.word.word);
    // Show the answer with the separators the grid placed for the learner.
    const displayAnswer = formatSpellingAnswer(answerText, active.word.word);
    setSelected(displayAnswer);
    setResult(correct ? "correct" : "wrong");
    resultRef.current = correct ? "correct" : "wrong";
    setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
    setReviewHistory((prev) => [
      ...prev,
      {
        id: `${active.word.id}-${Date.now()}`,
        promptType: active.direction === "meaning-retype" ? "text" : "audio",
        promptText: active.word.meaning,
        audioWord: active.word.word,
        audioUs: active.word.audioUs,
        audioUk: active.word.audioUk,
        userAnswer: displayAnswer,
        correctAnswer: active.word.word,
        isCorrect: correct,
        meaning: active.word.meaning,
        // The meaning was the prompt, so the result view should not repeat it.
        showMeaning: false,
      },
    ]);
    reviewWord(active.word.id, correct, {
      level: active.word.level,
      topic: active.word.topic,
      word: active.word.word,
    });
    if (correct) {
      playSfx("correct");
    } else {
      playSfx("incorrect");
    }
  }, [typed, reviewWord]);

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  // New cards speak the word automatically, matching the Learn flow. The
  // meaning-first rounds (choose the word, and the round-5 spelling test) stay
  // silent until answered so the audio does not give the answer away.
  useEffect(() => {
    if (mode !== "quiz" || !current) return;
    if (current.direction === "meaning-word" || current.direction === "meaning-retype") return;
    pronounceWord(current.word.word, {
      audioUs: current.word.audioUs,
      audioUk: current.word.audioUk,
      settings: { accent: settings.accent, rate: settings.rate },
    });
  }, [mode, current, settings.accent, settings.rate]);

  // After answering, pronounce the word:
  // - If correct: wait until pronunciation finishes (plus a buffer) before auto-advancing.
  // - If wrong: pronounce the word so the user hears it, but keep the card open for review.
  useEffect(() => {
    // Pause the auto-advance while the leave confirmation is on screen, so the
    // quiz cannot move to another question behind the dialog.
    if (mode !== "quiz" || !current || result !== "correct" || exitConfirm || noteEditing) return;

    let cancelled = false;

    void pronounceWordAsync(current.word.word, {
      audioUs: current.word.audioUs,
      audioUk: current.word.audioUk,
      settings: { accent: settings.accent, rate: settings.rate },
      postDelayMs: (current.direction === "listen" || current.direction === "word-meaning") ? 1500 : 500,
      maxTimeoutMs: 4000,
    }).then(() => {
      if (!cancelled) {
        nextQuestion();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [exitConfirm, mode, current, noteEditing, result, settings.accent, settings.rate, nextQuestion]);

  useEffect(() => {
    if (mode !== "quiz" || !current || result !== "wrong") return;
    void pronounceWord(current.word.word, {
      audioUs: current.word.audioUs,
      audioUk: current.word.audioUk,
      settings: { accent: settings.accent, rate: settings.rate },
    });
  }, [mode, current, result, settings.accent, settings.rate]);

  // Every new question starts at the top of the card, even on a long page.
  useEffect(() => {
    if (mode !== "quiz") return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [index, mode]);

  // Keyboard: 1-4 pick an answer, Enter continues after the feedback.
  useEffect(() => {
    if (mode !== "quiz") return;
    const onKeyDown = (event: KeyboardEvent) => {
      // The confirmation dialog owns the keyboard until it is answered.
      if (exitConfirm) return;
      const tag = (event.target as HTMLElement | null)?.tagName ?? "";
      if (event.key === "Enter" && resultRef.current) {
        // CharInput submits its own Enter; letting the window handler run too
        // would skip the next question whenever the field is still focused.
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        event.preventDefault();
        nextQuestion();
        return;
      }
      if (currentRef.current && currentRef.current.direction !== "context-word" && isTypingDirection(currentRef.current.direction)) return;
      const position = Number(event.key);
      if (position >= 1 && position <= 4) {
        const option = currentRef.current?.options[position - 1];
        if (option) answer(option);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [answer, exitConfirm, mode, nextQuestion]);

  const accuracy = score.correct + score.wrong ? Math.round((score.correct / (score.correct + score.wrong)) * 100) : 0;

  if (mode === "quiz" && current) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 sm:space-y-4">
        <div className="sticky top-0 z-30 -mx-1 flex items-center justify-between gap-3 rounded-b-2xl bg-cream/90 px-1 py-2 backdrop-blur-md sm:static sm:mx-0 sm:rounded-none sm:bg-transparent sm:py-0 sm:backdrop-blur-none">
          <button onClick={() => setExitConfirm(true)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-paper px-3 text-xs font-extrabold text-muted shadow-sm hover:text-ink">
            <ArrowRight size={14} className="rotate-180" /> {t("common.back")}
          </button>
          <div className="flex items-center gap-1.5 text-xs font-extrabold sm:gap-2">
            <span className="rounded-full bg-mint-soft px-2.5 py-1 text-[#178f86]">
              <Check size={11} className="mr-1 inline" /> {score.correct}
            </span>
            <span className="rounded-full bg-coral-soft px-2.5 py-1 text-[#d95736]">
              <X size={11} className="mr-1 inline" /> {score.wrong}
            </span>
            <span className="text-muted">{index + 1}/{questions.length}</span>
          </div>
        </div>
        <ProgressBar value={index + (result ? 1 : 0)} total={questions.length} barClassName="from-mint to-primary" />

        <Card className="animate-fade-up overflow-hidden p-0" key={index}>
          <div className="border-b border-line bg-cream/60 px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="primary">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={stepInfo(current.step).icon}
                  alt=""
                  loading="lazy"
                  className="h-4 w-4 shrink-0 rounded-full object-cover"
                />
                {stepDelayLabel(current.step, t)}
              </Badge>
              <div className="flex items-center gap-1.5">
                <Badge tone="neutral">{t("review.roundOf", { step: Math.min(5, current.step) })}</Badge>
                <LevelBadge level={current.word.level} />
                <TopicBadge topic={current.word.topic} />
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-7">
            {current.direction === "word-meaning" && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("review.question")}</p>
                <h1 className="mt-2 break-words font-display text-3xl font-extrabold leading-tight text-ink sm:text-5xl">{current.word.word}</h1>
                <p className="mt-1 font-mono text-sm font-bold text-muted">{current.word.phoneticUs || current.word.phoneticUk}</p>
                <div className="mt-3 flex justify-center">
                  <AudioButton word={current.word} />
                </div>
              </div>
            )}

            {current.direction === "meaning-word" && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("review.whichWord")}</p>
                <h1 className="mt-2 font-display text-xl font-extrabold leading-snug text-ink sm:text-3xl">{current.word.meaning}</h1>
                <p className="mt-2 text-xs font-semibold text-muted">{posLabel(current.word, t, language)}</p>
                <WordImage
                  word={current.word}
                  onlyWordImage
                  className="mx-auto mt-3 h-32 w-48 max-w-full rounded-2xl shadow-sm sm:h-40 sm:w-60"
                />
              </div>
            )}

            {current.direction === "context-word" && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-primary">{t("review.dirContext")}</p>
                <h1 className="mt-2 font-display text-xl font-extrabold leading-relaxed text-ink sm:text-2xl">
                  “{current.promptText}”
                </h1>
                {language === "vi" && current.word.exampleTranslation && (
                  <p className="mt-1.5 text-sm font-medium text-muted">{current.word.exampleTranslation}</p>
                )}
                <p className="mt-2 text-xs font-semibold text-muted">{posLabel(current.word, t, language)}</p>
              </div>
            )}

            {current.direction === "listen" && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("review.listenChoose")}</p>
                <button
                  onClick={() =>
                    pronounceWord(current.word.word, {
                      audioUs: current.word.audioUs,
                      audioUk: current.word.audioUk,
                      settings: { accent: settings.accent, rate: settings.rate },
                    })
                  }
                  className="mx-auto mt-4 flex h-20 w-20 items-center justify-center rounded-[28px] bg-primary text-white shadow-[0_18px_36px_-18px_rgba(108,76,241,0.9)] transition-transform hover:scale-105 active:scale-95 sm:h-24 sm:w-24 sm:rounded-[32px]"
                >
                  <Volume2 size={30} className="sm:hidden" />
                  <Volume2 size={34} className="hidden sm:block" />
                </button>
                <p className="mt-3 text-xs font-semibold text-muted">{t("review.tapToHear")}</p>
              </div>
            )}

            {current.direction !== "context-word" && isTypingDirection(current.direction) && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-primary">
                  {current.direction === "meaning-retype" ? t("review.writeWord") : t("learn.stepRetype")}
                </p>
                <h1 className="mt-2 font-display text-2xl font-extrabold leading-snug text-ink sm:text-3xl">
                  {current.word.meaning}
                </h1>
                <p className="mt-1.5 text-xs font-semibold text-muted">{posLabel(current.word, t, language)}</p>
                <WordImage
                  word={current.word}
                  onlyWordImage
                  className="mx-auto mt-3 h-32 w-48 max-w-full rounded-2xl shadow-sm sm:h-40 sm:w-60"
                />
                {/* Round 5 stays a pure meaning prompt like the meaning quiz:
                    no audio and no length hint before the learner answers. */}
                {current.direction === "retype" && (
                  <div className="mt-3 flex flex-wrap justify-center items-center gap-2">
                    <AudioButton word={current.word} label={t("learn.listenBeforeTyping")} />
                    <AudioButton word={current.word} slow label={t("common.slow")} />
                    <span className="text-xs font-extrabold text-muted">
                      {t("learn.charCount", { count: spellingLength(current.word.word) })}
                    </span>
                  </div>
                )}
                <div className="mt-5">
                  <CharInput
                    value={typed}
                    onChange={(next) => {
                      setTyped(sanitizeSpellingInput(next));
                      if (result) setResult("");
                    }}
                    pattern={current.word.word}
                    length={spellingLength(current.word.word)}
                    disabled={Boolean(result)}
                    state={result ? (result === "correct" ? "correct" : "wrong") : "idle"}
                    autoFocus
                    onSubmit={() => {
                      if (result) nextQuestion();
                      else submitRetype();
                    }}
                    label={t("learn.retypePlaceholder")}
                  />
                  <div className="mt-4 flex flex-col items-center justify-center gap-2 sm:flex-row">
                    {/* The single action for a retype card: check, then continue.
                        The sticky feedback below stays text-only for this mode. */}
                    <Button
                      type="button"
                      disabled={!typed.trim() && !result}
                      size="lg"
                      onClick={() => {
                        if (result) nextQuestion();
                        else submitRetype();
                      }}
                      className="w-full sm:w-auto"
                    >
                      {result ? <ArrowRight size={16} /> : <Check size={16} />}
                      {result ? t("learn.continueNext") : t("learn.submit")}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {!(current.direction !== "context-word" && isTypingDirection(current.direction)) && (
              <div className="mt-5 grid gap-2 sm:mt-6 sm:grid-cols-2">
                {current.options.map((option, position) => {
                  const isSelected = selected === option;
                  const isAnswer = option === current.answer;
                  const showCorrect = result && isAnswer;
                  const showWrong = result === "wrong" && isSelected && !isAnswer;
                  return (
                    <button
                      key={option}
                      onClick={() => answer(option)}
                      disabled={Boolean(result)}
                      className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl border-2 px-4 py-3 text-left text-sm font-bold transition-all active:scale-[0.99] sm:min-h-14 ${
                        showCorrect
                          ? "border-mint bg-mint-soft text-[#0f766e]"
                          : showWrong
                            ? "animate-shake border-coral bg-coral-soft text-[#b4442a]"
                            : isSelected
                              ? "border-primary bg-primary-soft text-primary"
                              : "border-line bg-paper text-ink hover:border-primary/40 hover:bg-primary-soft/40"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-black/5 text-2xs font-extrabold">
                          {position + 1}
                        </span>
                        <span className="break-words">{option}</span>
                      </span>
                      {showCorrect && <CheckCircle2 size={18} className="shrink-0" />}
                      {showWrong && <XCircle size={18} className="shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {result && (current.direction === "listen" || current.direction === "word-meaning") && (
              <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-primary/15 bg-primary-soft/30 px-4 py-3 text-left sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-primary">
                    {t("review.meaningOfWord")}
                  </p>
                  <p className="mt-1 text-sm font-bold leading-relaxed text-ink">
                    {current.word.word} — {current.word.meaning}
                  </p>
                  {current.word.example && (
                    <p className="mt-1 text-xs font-medium italic text-muted">“{current.word.example}”</p>
                  )}
                </div>
                <WordImage
                  word={current.word}
                  onlyWordImage
                  className="h-24 w-36 shrink-0 rounded-xl shadow-sm"
                />
              </div>
            )}

            {result && (
              <WordNote
                key={current.word.id}
                note={noteFor(current.word.id)}
                onSave={(value) => saveNote(current.word.id, value)}
                onEditingChange={setNoteEditing}
                showEmpty={result === "wrong"}
                className="mt-4"
              />
            )}
          </div>
        </Card>

        {/* The answer feedback owns the bottom of a phone screen until continued. */}
        {result && (
          <div
            className={`sticky bottom-2 z-30 flex flex-col gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold shadow-soft sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 ${result === "correct" ? "bg-mint-soft text-[#0f766e]" : "bg-coral-soft text-[#b4442a]"}`}
          >
            <span className="leading-relaxed">
              {result === "correct"
                ? current.step >= 5
                  ? t("review.answerMastered")
                  : t("review.answerCorrect", { step: Math.min(5, current.step + 1) })
                : current.direction !== "context-word" && isTypingDirection(current.direction)
                  ? t("learn.retypeWrong", { answer: selected || typed, word: current.word.word })
                  : t("review.answerWrong", { answer: current.answer })}
            </span>
            {/* Retype cards already have their own Continue button under the
                input, so the feedback panel stays informational there. */}
            {!(current.direction !== "context-word" && isTypingDirection(current.direction)) && (
              <Button size="sm" className="w-full sm:w-auto" onClick={nextQuestion}>
                {t("learn.continueNext")} <ArrowRight size={14} />
              </Button>
            )}
          </div>
        )}

        <ConfirmDialog
          open={exitConfirm}
          title={t("review.exitTitle")}
          description={t("review.exitDesc")}
          primaryAction={{ label: t("common.continue"), onClick: () => setExitConfirm(false) }}
          secondaryAction={{
            label: t("common.exit"),
            onClick: () => {
              setExitConfirm(false);
              setMode("overview");
            },
          }}
          onDismiss={() => setExitConfirm(false)}
        />
      </div>
    );
  }

  if (mode === "done") {
    const matchedDeck = userDecks.find((d) => d.id === selectedDeckId);
    const elapsedMs = sessionDurationMs;
    const elapsedSec = Math.round(elapsedMs / 1000);
    const elapsedMinutes = Math.floor(elapsedSec / 60);
    const remainSec = elapsedSec % 60;
    const durationLabel =
      elapsedSec < 60
        ? t("common.seconds", { count: elapsedSec })
        : remainSec > 0
        ? t("common.minutesSeconds", { minutes: elapsedMinutes, seconds: remainSec })
        : t("common.minutesCount", { count: elapsedMinutes });

    return (
      <CompletionScreen
        type="review"
        categoryLabel={
          matchedDeck
            ? t("review.categoryDeck", { name: matchedDeck.name.toUpperCase() })
            : t("review.categoryDue")
        }
        breadcrumbText={matchedDeck?.name || t("nav.review")}
        score={score.correct}
        total={score.correct + score.wrong}
        accuracy={accuracy}
        durationLabel={durationLabel}
        durationMinutes={Math.max(1, Math.round(elapsedSec / 60))}
        gameReviewItems={reviewHistory}
        onPrimaryAction={() => {
          playSfx("button");
          setMode("overview");
        }}
        primaryActionLabel={t("review.continueReview")}
        onSecondaryAction={
          dueCount > 0
            ? () => {
                playSfx("button");
                void startQuiz();
              }
            : undefined
        }
        secondaryActionLabel={dueCount > 0 ? t("review.reviewRemaining") : undefined}
        onExit={() => {
          playSfx("button");
          setMode("overview");
        }}
        exitLabel={t("review.backToSchedule")}
      />
    );
  }

  return (
    <div className="space-y-8 sm:space-y-9">
      <header className="px-1">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("review.eyebrow")}</p>
            <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight text-ink text-balance sm:text-[2.125rem]">
              {t("review.pageTitle")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("review.pageSubtitle")}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sun-soft px-4 py-2 text-xs font-extrabold text-[#a67800]">
            <Flame size={13} /> {t("review.smartPill")}
          </span>
        </div>
      </header>

      {/* Deck Selector Filter */}
      {userDecks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs font-bold text-muted">
            <Folder size={14} className="text-primary" />
            <span>{t("review.reviewSource")}</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedDeckId("all");
                setStepFilter("all");
              }}
              className={cn(
                "rounded-xl px-3 py-1.5 text-xs font-extrabold transition",
                selectedDeckId === "all"
                  ? "bg-primary text-white shadow-sm"
                  : "bg-paper text-muted border border-line hover:text-ink hover:bg-cream"
              )}
            >
              {t("review.allLearned", { count: allRecords.length })}
            </button>
            {userDecks.map((d) => {
              const active = selectedDeckId === d.id;
              const inDeckLearned = allRecords.filter((r) => (d.wordIds || []).includes(r.wordId)).length;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setSelectedDeckId(d.id);
                    setStepFilter("all");
                  }}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition",
                    active
                      ? "bg-primary text-white shadow-sm"
                      : "bg-paper text-muted border border-line hover:text-ink hover:bg-cream"
                  )}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: d.color || "#6C4CF1" }} />
                  <span>{d.name}</span>
                  <span className={cn("text-2xs rounded-full px-1.5 py-0.2", active ? "bg-white/20 text-white" : "bg-cream text-muted")}>
                    {inDeckLearned}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Today's checkpoint: one line, one action */}
      <section id="review-checkpoint" className="card-surface rounded-[24px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4 sm:gap-5">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center">
            {/* Round artwork owns its tinted tile, so it is not wrapped in another chip. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={stepInfo(stepFilter === "all" ? 1 : stepFilter).icon}
              alt=""
              loading="lazy"
              className="h-14 w-14"
            />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-xl font-extrabold leading-tight text-ink sm:text-2xl">
              {dueCount > 0
                ? stepFilter === "all"
                  ? t("review.ctaDueTitle", { count: dueCount })
                  : t("review.stepDueTitle", { round: stepTitle(stepFilter, t), count: dueCount })
                : t("review.ctaNothingTitle")}
            </p>
            <p className="mt-1.5 max-w-2xl text-sm font-semibold leading-relaxed text-muted">
              {dueCount > 0
                ? stepFilter === "all"
                  ? t("review.ctaDueDesc")
                  : t("review.stepDueDesc")
                : t("review.ctaNothingDesc")}
            </p>
            <p className="mt-3 text-xs font-extrabold uppercase tracking-[0.14em] text-muted">
              {t("review.dueCountLabel", { count: dueCount })}
              {nextDue ? ` · ${t("review.nextSlot", { time: relativeTime(nextDue, language) })}` : ""}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            {dueCount > 0 ? (
              <Button
                onClick={startQuiz}
                disabled={loading || starting || !localizedDue.length}
                size="lg"
                className="w-full sm:w-auto"
              >
                {starting ? (
                  <Spinner className="text-white" />
                ) : stepFilter === "all" ? (
                  t("review.start")
                ) : (
                  t("review.startStep")
                )}
                <ArrowRight size={16} />
              </Button>
            ) : stepFilter !== "all" ? (
              <Button
                variant="outline"
                size="lg"
                className="w-full sm:w-auto"
                onClick={() => setStepFilter("all")}
              >
                {t("review.allRounds")} <ArrowRight size={16} />
              </Button>
            ) : (
              <Link href="/learn" className="block w-full sm:w-auto">
                <Button size="lg" className="w-full sm:w-auto">
                  {t("learn.start")} <ArrowRight size={16} />
                </Button>
              </Link>
            )}
            {records.length > 0 && (
              <Button
                variant="outline"
                size="lg"
                disabled={loading || starting}
                onClick={() => void startQuickReview()}
                className="w-full sm:w-auto"
              >
                <Zap size={16} className="text-[#f59e0b]" /> {t("review.quickReview")}
              </Button>
            )}
          </div>
        </div>

        {/* Reverse mode / direction selector */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <span className="text-xs font-extrabold text-muted">{t("review.directionLabel")}:</span>
          {(
            [
              { id: "auto", label: t("review.dirAuto") },
              { id: "word-meaning", label: t("review.dirEnVi") },
              { id: "meaning-word", label: t("review.dirViEn") },
              { id: "context-word", label: t("review.dirContext") },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setDirectionMode(item.id)}
              className={cn(
                "rounded-xl px-3 py-1.5 text-xs font-extrabold transition",
                directionMode === item.id
                  ? "bg-primary text-white shadow-sm"
                  : "border border-line bg-paper text-muted hover:bg-cream hover:text-ink"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {/* Weak words section */}
      {weakRecords.length > 0 && (
        <section className="card-surface rounded-[24px] border border-[#f59e0b]/25 bg-[#fffbeb]/50 p-5 dark:bg-[#2a2114]/30 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#fef3c7] text-[#d97706] dark:bg-[#78350f]/50 dark:text-[#fbbf24]">
                  <AlertTriangle size={16} />
                </span>
                <h2 className="font-display text-lg font-extrabold text-ink">
                  {t("review.weakTitle", { count: weakRecords.length })}
                </h2>
              </div>
              <p className="mt-1.5 text-sm font-medium text-muted">{t("review.weakDesc")}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {weakRecords.slice(0, 6).map((item) => (
                  <span
                    key={item.wordId}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#f59e0b]/25 bg-paper px-2.5 py-1 text-xs font-bold text-ink"
                  >
                    <span>{item.word || item.wordId}</span>
                    <span className="text-2xs font-extrabold text-[#d97706]">×{item.timesWrong}</span>
                  </span>
                ))}
              </div>
            </div>
            <Button
              variant="outline"
              size="lg"
              disabled={starting}
              onClick={() => void startWeakWordsReview()}
              className="w-full shrink-0 sm:w-auto"
            >
              {t("review.weakCta")} <ArrowRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* Words that are due right now */}
      {(loading || dueCount > 0) && (
        <section className="card-surface rounded-[24px] p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl font-extrabold text-ink">{t("review.dueListTitle")}</h2>
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-muted">
              {t("review.dueCountLabel", { count: dueCount })}
            </span>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {loading ? (
              <WordRowGridSkeleton count={6} className="col-span-full" />
            ) : (
              localizedDue.slice(0, 12).map((word) => {
                const record = progress.wordProgress[word.id];
                // Same round artwork as the journey cards below, so every step
                // marker in the review flow reads as one icon set.
                const stepIcon = stepInfo(record?.step ?? 1).icon;
                return (
                  <div key={word.id} className="flex items-center gap-3 rounded-2xl border border-line/80 bg-cream/50 p-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-paper">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={stepIcon} alt="" loading="lazy" className="h-9 w-9" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-extrabold text-ink">{word.word}</p>
                        {getReviewTiming(record, now) === "overdue" && (
                          <span className="rounded-md bg-coral-soft px-1.5 py-0.5 text-2xs font-extrabold text-[#b4442a]">
                            {t("review.overdue")}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs font-semibold text-muted">{word.meaning}</p>
                    </div>
                    <AudioButton word={word} />
                  </div>
                );
              })
            )}
          </div>
          {dueCount > 12 && (
            <p className="mt-4 text-center text-xs font-bold text-muted">
              {t("review.moreWaiting", { count: dueCount - 12 })}
            </p>
          )}
        </section>
      )}

      {/* The five rounds, drawn as a journey from new to known */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-extrabold text-ink">{t("review.journeyTitle")}</h2>
            <p className="mt-1.5 text-sm font-medium leading-relaxed text-muted">{t("review.journeySubtitle")}</p>
            <p className="mt-1 text-xs font-bold text-primary">{t("review.pickRoundHint")}</p>
          </div>
          {stepFilter !== "all" && (
            <button
              type="button"
              onClick={() => setStepFilter("all")}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-xs font-extrabold text-muted transition hover:bg-cream hover:text-ink"
            >
              <X size={13} /> {t("review.allRounds")}
            </button>
          )}
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {GOLDEN_STEPS.map((step) => {
            const count = stepCounts[step.step] ?? 0;
            const active = stepFilter === step.step;
            return (
              <button
                key={step.step}
                type="button"
                aria-pressed={active}
                disabled={count === 0}
                onClick={() => {
                  const next = active ? "all" : step.step;
                  setStepFilter(next);
                  // The start action lives above the journey, so bring it back
                  // into view instead of leaving the learner at the bottom.
                  if (next !== "all") {
                    document
                      .getElementById("review-checkpoint")
                      ?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }
                }}
                className={cn(
                  "flex flex-col rounded-[20px] border bg-paper p-4 text-left transition-all",
                  active
                    ? "border-primary ring-2 ring-primary/25 shadow-soft"
                    : "border-line/80 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-cream/60 hover:shadow-sm",
                  count === 0 &&
                    "cursor-not-allowed opacity-55 hover:translate-y-0 hover:border-line/80 hover:bg-paper hover:shadow-none"
                )}
              >
                <span className="flex items-start justify-between gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={step.icon} alt="" loading="lazy" className="h-12 w-12 shrink-0" />
                  <span
                    className={cn(
                      "rounded-lg px-2 py-1 text-2xs font-extrabold",
                      active ? "bg-primary text-white" : "bg-primary-soft text-primary"
                    )}
                  >
                    {String(step.step).padStart(2, "0")}
                  </span>
                </span>
                <span className="mt-3 block text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">
                  {stepTitle(step.step, t)}
                </span>
                <span className="mt-1 block font-display text-lg font-extrabold leading-tight text-ink">
                  {stepDelayLabel(step.step, t)}
                </span>
                <span className="mt-1 block text-xs font-bold text-muted">{t(`review.round${step.step}.tag`)}</span>
                <span className="mt-2.5 block flex-1 text-xs font-medium leading-relaxed text-muted">
                  {stepDescription(step.step, t)}
                </span>
                <span className="mt-4 flex items-center gap-1.5 border-t border-line/70 pt-3 text-xs font-bold text-muted">
                  {active && (
                    <>
                      <CheckCircle2 size={13} className="shrink-0 text-primary" />
                      <span className="text-primary">{t("review.selectedRound")} ·</span>
                    </>
                  )}
                  {t("review.wordsWaiting", { count })}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Why five rounds */}
      <section className="rounded-[22px] bg-primary-soft/60 px-5 py-5 sm:px-7 sm:py-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-10">
          <p className="font-display text-lg font-extrabold leading-snug text-ink lg:w-52 lg:shrink-0">
            {t("review.whyTitle")}
          </p>
          <div className="flex-1 lg:border-l lg:border-primary/15 lg:pl-10">
            <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-primary/70">{t("review.whyEyebrow")}</p>
            <p className="mt-2 max-w-3xl text-sm font-semibold leading-relaxed text-muted">{t("review.whyDesc")}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function ReviewPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20">
          <Spinner className="h-8 w-8" />
        </div>
      }
    >
      <ReviewInner />
    </Suspense>
  );
}
