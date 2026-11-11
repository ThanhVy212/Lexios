"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  X,
  XCircle,
} from "lucide-react";
import { useProgress, useSettings } from "@/components/providers";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  EmptyState,
  LevelBadge,
  ProgressBar,
  Spinner,
  TopicBadge,
} from "@/components/ui";
import {
  GOLDEN_STEPS,
  sortForReview,
  stepDelayLabel,
  stepDescription,
  stepInfo,
  stepTitle,
} from "@/lib/schedule";
import { fetchWords, fetchWordsByIds } from "@/lib/api";
import { streakBadgeIcon, streakIconMotion } from "@/lib/streak";
import type { Word } from "@/lib/types";
import { pronounceWord } from "@/lib/audio";
import { useLocalizedWords } from "@/lib/use-meanings";
import { cn, posLabel, relativeTime, sample, shuffle, uniqueBy } from "@/lib/utils";

type Direction = "word-meaning" | "meaning-word" | "listen";

interface Question {
  word: Word;
  direction: Direction;
  answer: string;
  options: string[];
  step: number;
}

function buildQuestions(words: Word[], pool: Word[], progressMap: Record<string, { step: number }>): Question[] {
  return words.map((word) => {
    const step = progressMap[word.id]?.step ?? 1;
    const direction: Direction = step <= 2 ? (Math.random() < 0.55 ? "word-meaning" : "meaning-word") : step === 3 ? "meaning-word" : Math.random() < 0.45 ? "listen" : "word-meaning";
    const answer = direction === "word-meaning" ? word.meaning : word.word;
    const candidates = uniqueBy(
      pool
        .filter((item) => item.id !== word.id)
        .map((item) => (direction === "word-meaning" ? item.meaning : item.word))
        .filter((value) => value && value !== answer),
      (value) => value
    );
    const options = shuffle([answer, ...sample(candidates, 3)]);
    return { word, direction, answer, options, step };
  });
}

export default function ReviewPage() {
  const { t, language } = useSettings();
  const { progress, reviewWord, streak } = useProgress();

  const [nowTick, setNowTick] = useState(0);
  const [fetchedDueWords, setFetchedDueWords] = useState<Word[]>([]);
  const [loadedDueKey, setLoadedDueKey] = useState("");
  const [mode, setMode] = useState<"overview" | "quiz" | "done">("overview");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"correct" | "wrong" | "">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [starting, setStarting] = useState(false);
  const currentRef = useRef<Question | undefined>(undefined);
  const resultRef = useRef<"" | "correct" | "wrong">("");

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick((value) => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const records = useMemo(() => Object.values(progress.wordProgress), [progress.wordProgress]);
  const now = useMemo(() => {
    void nowTick;
    return new Date();
  }, [nowTick]);

  // Hardest, most-forgotten words are reviewed first.
  const dueIds = useMemo(
    () => sortForReview(records, now).map((record) => record.wordId),
    [records, now]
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
        if (alive) setLoadedDueKey(dueKey);
      });
    return () => {
      alive = false;
    };
  }, [dueKey, dueIds]);

  const dueWords = loadedDueKey === dueKey ? fetchedDueWords : [];
  // Keep quiz prompts, options and list labels in the selected app language.
  const localizedDue = useLocalizedWords(dueWords, language);
  const loading = Boolean(dueKey) && loadedDueKey !== dueKey;

  const stepCounts = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const record of records) {
      const step = Math.max(1, Math.min(5, record.step));
      counts[step] = (counts[step] ?? 0) + 1;
    }
    return counts;
  }, [records]);

  const nextDue = useMemo(() => {
    const upcoming = records
      .filter((record) => !record.mastered && record.nextReviewAt)
      .map((record) => record.nextReviewAt)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];
    return upcoming ?? "";
  }, [records]);

  const current = questions[index];

  const startQuiz = async () => {
    if (!localizedDue.length) return;
    let pool = localizedDue;
    if (language === "vi") {
      try {
        const extra = await fetchWords({ random: true, count: 40 });
        pool = uniqueBy([...localizedDue, ...extra.words], (word) => word.id);
      } catch {
        // Offline is fine: the due words alone still make a quiz.
      }
    }
    setQuestions(buildQuestions(localizedDue, pool, progress.wordProgress));
    setIndex(0);
    setSelected("");
    setResult("");
    setScore({ correct: 0, wrong: 0 });
    setMode("quiz");
    setStarting(false);
  };

  const nextQuestion = useCallback(() => {
    if (index + 1 >= questions.length) setMode("done");
    else setIndex(index + 1);
    setSelected("");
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
      setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
      reviewWord(active.word.id, correct, {
        level: active.word.level,
        topic: active.word.topic,
        word: active.word.word,
      });
    },
    [reviewWord]
  );

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  useEffect(() => {
    if (mode !== "quiz" || !current || current.direction !== "listen") return;
    pronounceWord(current.word.word, {
      audioUs: current.word.audioUs,
      audioUk: current.word.audioUk,
    });
  }, [mode, current]);

  // Keyboard: 1-4 pick an answer, Enter continues after the feedback.
  useEffect(() => {
    if (mode !== "quiz") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter" && resultRef.current) {
        event.preventDefault();
        nextQuestion();
        return;
      }
      const position = Number(event.key);
      if (position >= 1 && position <= 4) {
        const option = currentRef.current?.options[position - 1];
        if (option) answer(option);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [answer, mode, nextQuestion]);

  const accuracy = score.correct + score.wrong ? Math.round((score.correct / (score.correct + score.wrong)) * 100) : 0;

  if (mode === "quiz" && current) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between">
          <button onClick={() => setMode("overview")} className="inline-flex items-center gap-1.5 rounded-xl bg-paper px-3 py-2 text-xs font-extrabold text-muted shadow-sm hover:text-ink">
            <ArrowRight size={14} className="rotate-180" /> {t("common.back")}
          </button>
          <div className="flex items-center gap-2 text-xs font-extrabold">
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

        <Card className="overflow-hidden p-0">
          <div className="border-b border-line bg-cream/60 px-5 py-3">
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

          <div className="p-5 sm:p-7">
            {current.direction === "word-meaning" && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("review.question")}</p>
                <h1 className="mt-2 font-display text-4xl font-extrabold text-ink sm:text-5xl">{current.word.word}</h1>
                <p className="mt-1 font-mono text-sm font-bold text-muted">{current.word.phoneticUs || current.word.phoneticUk}</p>
                <div className="mt-3 flex justify-center">
                  <AudioButton word={current.word} />
                </div>
              </div>
            )}

            {current.direction === "meaning-word" && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("review.whichWord")}</p>
                <h1 className="mt-2 font-display text-2xl font-extrabold leading-snug text-ink sm:text-3xl">{current.word.meaning}</h1>
                <p className="mt-2 text-xs font-semibold text-muted">{posLabel(current.word, t, language)}</p>
              </div>
            )}

            {current.direction === "listen" && (
              <div className="text-center">
                <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("review.typeWord")}</p>
                <button
                  onClick={() => pronounceWord(current.word.word, { audioUs: current.word.audioUs, audioUk: current.word.audioUk, preferTts: true })}
                  className="mx-auto mt-4 flex h-24 w-24 items-center justify-center rounded-[32px] bg-primary text-white shadow-[0_18px_36px_-18px_rgba(108,76,241,0.9)] transition-transform hover:scale-105 active:scale-95"
                >
                  <Play size={34} className="ml-1" />
                </button>
                <p className="mt-3 text-xs font-semibold text-muted">{t("review.tapToHear")}</p>
              </div>
            )}

            <div className="mt-6 grid gap-2 sm:grid-cols-2">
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
                    className={`flex min-h-14 items-center justify-between gap-3 rounded-2xl border-2 px-4 py-3 text-left text-sm font-bold transition-all ${
                      showCorrect
                        ? "border-mint bg-mint-soft text-[#0f766e]"
                        : showWrong
                          ? "animate-shake border-coral bg-coral-soft text-[#b4442a]"
                          : isSelected
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-line bg-paper text-ink hover:border-primary/40 hover:bg-primary-soft/40"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-black/5 text-2xs font-extrabold">
                        {position + 1}
                      </span>
                      {option}
                    </span>
                    {showCorrect && <CheckCircle2 size={18} className="shrink-0" />}
                    {showWrong && <XCircle size={18} className="shrink-0" />}
                  </button>
                );
              })}
            </div>

            {result && (
              <div
                className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs font-extrabold ${result === "correct" ? "bg-mint-soft text-[#0f766e]" : "bg-coral-soft text-[#b4442a]"}`}
              >
                <span>
                  {result === "correct"
                    ? t("review.answerCorrect", { step: Math.min(5, current.step + 1) })
                    : t("review.answerWrong", { answer: current.answer })}
                </span>
                <Button size="sm" onClick={nextQuestion}>
                  {t("learn.continueNext")} <ArrowRight size={14} />
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>
    );
  }

  if (mode === "done") {
    return (
      <div className="mx-auto max-w-2xl py-6">
        <Card className="overflow-hidden p-0 text-center">
          <div className="mesh-hero px-6 py-9 text-white">
            <div className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-[28px] bg-white/15 text-5xl backdrop-blur">
              {accuracy >= 85 ? "🏆" : accuracy >= 60 ? "⭐" : "💪"}
            </div>
            <h1 className="font-display text-3xl font-extrabold">{t("review.summary")}</h1>
            <p className="mx-auto mt-2 max-w-md text-sm font-medium text-white/80">
              {t("review.doneDesc", { count: score.correct + score.wrong })}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 p-5">
            <div className="rounded-2xl bg-mint-soft p-3">
              <p className="font-display text-2xl font-extrabold text-[#178f86]">{score.correct}</p>
              <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("common.correct")}</p>
            </div>
            <div className="rounded-2xl bg-coral-soft p-3">
              <p className="font-display text-2xl font-extrabold text-[#d95736]">{score.wrong}</p>
              <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("common.wrong")}</p>
            </div>
            <div className="rounded-2xl bg-primary-soft p-3">
              <p className="font-display text-2xl font-extrabold text-primary">{accuracy}%</p>
              <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("review.accuracy")}</p>
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-2 px-5 pb-6">
            <Button onClick={() => setMode("overview")}>
              <RotateCcw size={16} /> {t("review.backToSchedule")}
            </Button>
            <Link href="/learn">
              <Button variant="outline">
                <Sparkles size={16} /> {t("nav.learn")}
              </Button>
            </Link>
            <Link href="/">
              <Button variant="outline">{t("nav.home")}</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="coral">
            <RotateCcw size={12} /> {t("nav.review")}
          </Badge>
          <Badge tone="sun">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={streakBadgeIcon(streak)}
              alt=""
              aria-hidden="true"
              className={cn("h-4 w-4 rounded-[5px] object-cover", streakIconMotion(streak))}
            />
            {streak} {t("common.days")}
          </Badge>
        </div>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("review.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("review.subtitle")}</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-coral-soft text-[#d95736]">
                <Clock size={22} />
              </span>
              <div>
                <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("review.dueNow")}</p>
                <p className="font-display text-2xl font-extrabold text-ink">
                  {loading ? "…" : dueWords.length} <span className="text-sm font-bold text-muted">{t("common.words")}</span>
                </p>
              </div>
            </div>
            <Button onClick={startQuiz} disabled={!dueWords.length || loading || starting} size="lg">
              {starting ? <Spinner className="text-white" /> : <Target size={18} />}
              {t("review.start")}
              <ArrowRight size={16} />
            </Button>
          </div>

          {dueWords.length === 0 && !loading ? (
            <div className="mt-5">
              <EmptyState
                emoji="🎉"
                title={t("review.nothingDue")}
                description={
                  nextDue
                    ? t("review.nextUp", { time: relativeTime(nextDue, language) })
                    : t("review.learnToStart")
                }
                action={
                  <Link href="/learn">
                    <Button>
                      <Sparkles size={16} /> {t("learn.start")}
                    </Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {loading ? (
                <div className="col-span-full flex justify-center py-8">
                  <Spinner />
                </div>
              ) : (
                localizedDue.slice(0, 12).map((word) => {
                  const record = progress.wordProgress[word.id];
                  // Same round artwork as the schedule cards below, so every step
                  // marker in the review flow reads as one icon set.
                  const stepIcon = stepInfo(record?.step ?? 1).icon;
                  return (
                    <div key={word.id} className="flex items-center gap-2.5 rounded-2xl border border-line bg-cream/60 p-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-paper">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={stepIcon} alt="" loading="lazy" className="h-full w-full object-cover" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-extrabold text-ink">{word.word}</p>
                        <p className="truncate text-xs font-semibold text-muted">{word.meaning}</p>
                      </div>
                      <AudioButton word={word} />
                    </div>
                  );
                })
              )}
              {dueWords.length > 12 && (
                <p className="col-span-full text-center text-xs font-bold text-muted">
                  {t("review.moreWaiting", { count: dueWords.length - 12 })}
                </p>
              )}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2">
            <Brain size={18} className="text-primary" />
            <h2 className="font-display text-base font-extrabold text-ink">{t("review.memoryStrength")}</h2>
          </div>
          <div className="mt-4 space-y-3">
            {GOLDEN_STEPS.map((step) => {
              const count = stepCounts[step.step] ?? 0;
              return (
                <div key={step.step}>
                  <div className="mb-1 flex items-center justify-between text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 text-ink">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={step.icon} alt="" loading="lazy" className="h-5 w-5 rounded-md object-cover" />
                      {stepDelayLabel(step.step, t)}
                    </span>
                    <span className="text-muted">{t("review.wordsInStep", { count })}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#eee8de]">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${Math.min(100, (count / Math.max(1, records.length)) * 100)}%`, background: step.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          {nextDue && (
            <div className="mt-4 rounded-2xl bg-sun-soft p-3 text-xs font-bold leading-relaxed text-[#8a6200]">
              <Clock size={13} className="mr-1 inline" /> {t("review.nextSlot", { time: relativeTime(nextDue, language) })}
            </div>
          )}
        </Card>
      </div>

      <Card className="p-5 sm:p-6">
        <h2 className="font-display text-lg font-extrabold text-ink">{t("review.schedule")}</h2>
        <p className="mt-1 text-xs font-medium text-muted">{t("review.subtitle")}</p>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-5">
          {GOLDEN_STEPS.map((step) => (
            <div key={step.step} className="relative overflow-hidden rounded-2xl border border-line bg-cream/60 p-3.5">
              <div className="flex items-center justify-between">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={step.icon} alt="" loading="lazy" className="h-10 w-10 rounded-xl object-cover" />
                <span className="rounded-full bg-paper px-2 py-0.5 text-2xs font-extrabold text-muted">{stepCounts[step.step] ?? 0}</span>
              </div>
              <p className="mt-2 text-xs font-extrabold text-ink">{stepTitle(step.step, t)}</p>
              <p className="text-2xs font-extrabold text-primary">{stepDelayLabel(step.step, t)}</p>
              <p className="mt-1 text-2xs font-medium leading-snug text-muted">{stepDescription(step.step, t)}</p>
              <span className="absolute inset-x-0 bottom-0 h-1" style={{ background: step.color }} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
