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
  Keyboard,
  Layers,
  RotateCcw,
  Target,
  X,
} from "lucide-react";
import { useProgress, useSettings } from "@/components/providers";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  CharInput,
  LevelBadge,
  ProgressBar,
  Spinner,
  SpeakButton,
  TopicBadge,
  WordImage,
} from "@/components/ui";
import {
  LEARNING_PATH_STAGES,
  TOPIC_KEYS,
  stageTitle,
  topicDescription,
  topicInfo,
  topicName,
} from "@/data/topics";
import { fetchWords } from "@/lib/api";
import { pronounceWord } from "@/lib/audio";
import { DEFAULT_SESSION, sessionHref } from "@/lib/session";
import type { Word } from "@/lib/types";
import { useLocalizedMeanings } from "@/lib/use-meanings";
import { cn, isAnswerCorrect, posLabel } from "@/lib/utils";
import { useWordStats } from "@/lib/use-words";

type Phase = "path" | "study" | "done";
type Stage = "front" | "back" | "retype";

interface Misspelled {
  word: Word;
  answer: string;
}

function LearnInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t, language, settings } = useSettings();
  const { progress, learnWord, logSpelling } = useProgress();
  const { stats: wordStats, loading: statsLoading } = useWordStats();

  const [phase, setPhase] = useState<Phase>("path");

  const [session, setSession] = useState<Word[]>([]);
  const [index, setIndex] = useState(0);
  const [stage, setStage] = useState<Stage>("front");
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<{ correct: boolean; answer: string } | null>(null);
  const [misspelled, setMisspelled] = useState<Misspelled[]>([]);
  const [sessionScore, setSessionScore] = useState({ correct: 0, wrong: 0 });
  const [practiceStats, setPracticeStats] = useState({ correct: 0, wrong: 0 });
  const [isPractice, setIsPractice] = useState(false);
  /** Words still wrong in the current review round — they repeat until clean. */
  const [reviewMissed, setReviewMissed] = useState<Word[]>([]);
  const [reviewRound, setReviewRound] = useState(0);
  const [reviewDone, setReviewDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");

  const enterRef = useRef<() => void>(() => {});
  const startedKey = useRef("");

  // Deep links: /learn?topic=food&count=16
  const requestedTopic = searchParams.get("topic") ?? "";
  const linkTopic =
    requestedTopic === "all" || TOPIC_KEYS.includes(requestedTopic) ? requestedTopic : null;
  const linkCount = Number(searchParams.get("count") ?? 0);
  const linkKey = searchParams.toString();

  const counts = wordStats?.byTopic ?? {};
  const current = session[index];
  const learnedCount = Object.keys(progress.wordProgress).length;
  const { meaningOf, ready } = useLocalizedMeanings(session, language);

  const resetCard = useCallback((nextStage: Stage) => {
    setTyped("");
    setResult(null);
    setStage(nextStage);
  }, []);

  const startSession = useCallback(
    async (topic: string, requested: number) => {
      setLoading(true);
      setNotice("");
      setPhase("path");
      try {
        const response = await fetchWords({
          topic,
          collection: settings.studyCollection,
          // Easiest levels first so every topic ramps up gradually.
          sort: "level",
          count: Math.min(200, Math.max(requested * 6, 80)),
          limit: 200,
        });
        const fresh = response.words
          .filter((word) => !progress.wordProgress[word.id])
          .slice(0, requested);
        if (!fresh.length) {
          setNotice(t("learn.noWords"));
          setLoading(false);
          return;
        }
        setSession(fresh);
        setIndex(0);
        setIsPractice(false);
        setMisspelled([]);
        setSessionScore({ correct: 0, wrong: 0 });
        setPracticeStats({ correct: 0, wrong: 0 });
        setReviewMissed([]);
        setReviewRound(0);
        setReviewDone(false);
        resetCard("front");
        setPhase("study");
      } catch {
        setNotice(t("error.network"));
      }
      setLoading(false);
    },
    [progress.wordProgress, resetCard, settings.studyCollection, t]
  );

  // Auto-start whenever a configured session arrives through the URL.
  useEffect(() => {
    if (!linkTopic) return;
    if (startedKey.current === linkKey) return;
    startedKey.current = linkKey;
    void startSession(linkTopic, linkCount > 0 ? Math.min(200, linkCount) : DEFAULT_SESSION);
  }, [linkCount, linkKey, linkTopic, startSession]);

  /**
   * Error review: only the misspelled words, repeated round after round until
   * every one is spelled correctly. Its results live in `practiceStats`, so the
   * original session score stays untouched.
   */
  const startReview = useCallback(
    (words: Word[], resetStats = false) => {
      if (!words.length) return;
      setSession(words);
      setIndex(0);
      setIsPractice(true);
      setReviewMissed([]);
      setReviewRound((value) => value + 1);
      if (resetStats) setPracticeStats({ correct: 0, wrong: 0 });
      resetCard("retype");
      setPhase("study");
    },
    [resetCard]
  );

  const goNext = useCallback(() => {
    if (index + 1 < session.length) {
      setIndex(index + 1);
      resetCard(isPractice ? "retype" : "front");
      return;
    }
    if (!isPractice) {
      // A finished session always continues into its error review.
      if (misspelled.length) startReview(misspelled.map((entry) => entry.word), true);
      else setPhase("done");
      return;
    }
    if (reviewMissed.length) startReview(reviewMissed);
    else {
      setReviewDone(true);
      setIsPractice(false);
      setPhase("done");
    }
  }, [index, isPractice, misspelled, resetCard, reviewMissed, session.length, startReview]);

  const submitTyped = useCallback(() => {
    if (!current || !typed.trim() || result) return;
    const answer = typed.trim();
    const correct = isAnswerCorrect(answer, current.word);
    setResult({ correct, answer });

    if (isPractice) {
      setPracticeStats((value) => ({
        correct: value.correct + (correct ? 1 : 0),
        wrong: value.wrong + (correct ? 0 : 1),
      }));
      if (!correct) setReviewMissed((list) => [...list, current]);
    } else {
      logSpelling(correct);
      setSessionScore((value) => ({
        correct: value.correct + (correct ? 1 : 0),
        wrong: value.wrong + (correct ? 0 : 1),
      }));
      learnWord(current.id, { level: current.level, topic: current.topic, word: current.word });
      if (!correct) setMisspelled((list) => [...list, { word: current, answer }]);
    }

    if (correct) {
      pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
    }
  }, [current, isPractice, learnWord, logSpelling, result, typed]);

  // Keep the latest handlers reachable from the global Enter listener.
  useEffect(() => {
    enterRef.current = () => {
      if (phase !== "study" || !current) return;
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
  }, [current, goNext, phase, resetCard, result, stage, submitTyped]);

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

  const backToPath = useCallback(() => {
    setPhase("path");
    setSession([]);
    setIsPractice(false);
    setIndex(0);
    resetCard("front");
    startedKey.current = "";
    if (typeof window !== "undefined" && window.location.search) {
      router.replace("/learn");
    }
  }, [resetCard, router]);

  /** Every topic starts right away with an auto-sized session. */
  const pickTopic = (key: string) => router.push(sessionHref(key));

  // Say the word out loud as soon as a new card appears, so nobody has to hunt
  // for the speaker button before hearing the pronunciation.
  useEffect(() => {
    if (phase !== "study" || !current || isPractice || stage !== "front") return;
    const timeout = window.setTimeout(() => {
      pronounceWord(current.word, {
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        settings: { accent: settings.accent, rate: settings.rate },
      });
    }, 320);
    return () => window.clearTimeout(timeout);
  }, [current, isPractice, phase, settings.accent, settings.rate, stage]);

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

  if (phase === "path") {
    return (
      <div className="space-y-6">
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
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/topics">
              <Button variant="outline" size="lg">
                <Layers size={16} /> {t("nav.topics")}
              </Button>
            </Link>
          </div>
          {notice && (
            <div className="mt-4 rounded-2xl bg-sun-soft px-4 py-3 text-sm font-bold leading-relaxed text-[#8a6200]">
              {notice}
            </div>
          )}
        </header>

        {statsLoading ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : (
          <div className="space-y-7">
            {LEARNING_PATH_STAGES.map((stageGroup, stageIndex) => (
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
                      {t("learn.stepProgress", { current: stageIndex + 1, total: LEARNING_PATH_STAGES.length })} ·{" "}
                      {t("learn.stageTopics", { count: stageGroup.keys.length, size: DEFAULT_SESSION })}
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  {stageGroup.keys.map((key) => {
                    const info = topicInfo(key);
                    const total = counts[key] ?? 0;
                    const learned = learnedInTopic[key] ?? 0;
                    const pct = total ? Math.min(100, Math.round((learned / total) * 100)) : 0;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => pickTopic(key)}
                        className="card-surface group flex w-full items-center gap-3.5 rounded-[22px] px-3.5 py-3.5 text-left transition-transform duration-300 hover:scale-[1.01] motion-reduce:hover:scale-100"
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
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-display text-sm font-extrabold text-ink">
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
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (phase === "done") {
    const total = sessionScore.correct + sessionScore.wrong;
    const accuracy = total ? Math.round((sessionScore.correct / total) * 100) : 100;
    const reviewTotal = practiceStats.correct + practiceStats.wrong;
    const reviewAccuracy = reviewTotal ? Math.round((practiceStats.correct / reviewTotal) * 100) : 100;
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-6">
        <Card className="overflow-hidden p-0 text-center">
          <div className="mesh-hero px-6 py-9 text-white">
            <div className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-[28px] bg-white/15 text-5xl backdrop-blur">
              {accuracy >= 90 ? "🏆" : accuracy >= 60 ? "⭐" : "💪"}
            </div>
            <h1 className="font-display text-3xl font-extrabold">{t("learn.sessionDone")}</h1>
            <p className="mx-auto mt-2 max-w-md text-sm font-medium text-white/80">
              {t("learn.sessionDoneDesc", { count: total })}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 p-5">
            <div className="rounded-2xl bg-mint-soft p-3">
              <p className="font-display text-2xl font-extrabold text-[#178f86]">{sessionScore.correct}</p>
              <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("learn.spelledRight")}</p>
            </div>
            <div className="rounded-2xl bg-coral-soft p-3">
              <p className="font-display text-2xl font-extrabold text-[#d95736]">{sessionScore.wrong}</p>
              <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("learn.spelledWrong")}</p>
            </div>
            <div className="rounded-2xl bg-primary-soft p-3">
              <p className="font-display text-2xl font-extrabold text-primary">{accuracy}%</p>
              <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("learn.spellingAccuracy")}</p>
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-2 px-5 pb-6">
            <Button onClick={backToPath}>
              <RotateCcw size={16} /> {t("learn.newSession")}
            </Button>
            <Link href="/review">
              <Button variant="outline">
                <CheckCircle2 size={16} /> {t("nav.review")}
              </Button>
            </Link>
            <Link href="/">
              <Button variant="outline">{t("nav.home")}</Button>
            </Link>
          </div>
        </Card>

        {reviewDone && (
          <Card className="p-5">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-mint-soft text-[#178f86]">
                <Keyboard size={17} />
              </span>
              <div>
                <h2 className="font-display text-base font-extrabold text-ink">{t("learn.reviewDone")}</h2>
                <p className="text-xs font-medium text-muted">{t("learn.reviewSeparate")}</p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-mint-soft/70 px-3 py-2">
                <p className="font-display text-lg font-extrabold text-[#178f86]">{practiceStats.correct}</p>
                <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("learn.spelledRight")}</p>
              </div>
              <div className="rounded-xl bg-coral-soft/70 px-3 py-2">
                <p className="font-display text-lg font-extrabold text-[#d95736]">{practiceStats.wrong}</p>
                <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("learn.spelledWrong")}</p>
              </div>
              <div className="rounded-xl bg-primary-soft/70 px-3 py-2">
                <p className="font-display text-lg font-extrabold text-primary">{reviewAccuracy}%</p>
                <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("learn.reviewScore")}</p>
              </div>
            </div>
          </Card>
        )}

        {!reviewDone && misspelled.length === 0 && (
          <p className="text-center text-xs font-bold text-[#178f86]">{t("learn.noMisspelled")}</p>
        )}
      </div>
    );
  }

  if (!current) return null;

  const flipped = stage !== "front";

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={backToPath}
          className="inline-flex items-center gap-1.5 rounded-xl bg-paper px-3 py-2 text-xs font-extrabold text-muted shadow-sm transition-colors hover:text-ink"
        >
          <ArrowLeft size={15} /> {t("common.back")}
        </button>
        <div className="flex items-center gap-2 text-xs font-extrabold">
          <span className="rounded-full bg-mint-soft px-2.5 py-1 text-[#178f86]">
            <Check size={11} className="mr-1 inline" />
            {(isPractice ? practiceStats : sessionScore).correct}
          </span>
          <span className="rounded-full bg-coral-soft px-2.5 py-1 text-[#d95736]">
            <X size={11} className="mr-1 inline" />
            {(isPractice ? practiceStats : sessionScore).wrong}
          </span>
          <span className="text-muted">
            {t("learn.cardOf", { current: index + 1, total: session.length })}
          </span>
        </div>
      </div>

      <ProgressBar value={progressPct} total={100} barClassName="from-mint to-primary" />

      {isPractice || stage === "retype" ? (
        <Card className="p-5 sm:p-6">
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
                  {isPractice ? t("learn.reviewActive", { round: reviewRound }) : t("learn.stepRetype")}
                </p>
                <p className="mt-1 text-sm font-medium leading-relaxed text-muted">
                  {isPractice ? t("learn.reviewIntro", { count: session.length }) : t("learn.retypeSubtitle")}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <LevelBadge level={current.level} />
                <TopicBadge topic={current.topic} />
              </div>
            </div>

            <div className="mt-4 rounded-2xl bg-primary-soft/60 p-4">
              <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">{t("common.meaning")}</p>
              <p className="mt-1 text-lg font-extrabold leading-snug text-ink">{meaningOf(current)}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <AudioButton word={current} label={t("learn.listenBeforeTyping")} />
                <AudioButton word={current} slow label={t("common.slow")} />
                <span className="text-xs font-extrabold text-muted">
                  {t("learn.charCount", { count: current.word.length })}
                </span>
              </div>
            </div>

            <div className="mt-5">
              <CharInput
                value={typed}
                onChange={(next) => {
                  setTyped(next);
                  if (result) setResult(null);
                }}
                length={current.word.length}
                disabled={Boolean(result)}
                state={result ? (result.correct ? "correct" : "wrong") : "idle"}
                autoFocus
                onSubmit={() => {
                  if (result) goNext();
                  else submitTyped();
                }}
                label={t("learn.retypePlaceholder")}
              />
              <p className="mt-2 flex items-center gap-1.5 text-2xs font-semibold text-muted">
                <Keyboard size={13} className="shrink-0" /> {t("common.spacesNote")}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={!typed.trim() && !result} size="lg">
                  {result ? <ArrowRight size={16} /> : <Check size={16} />}
                  {result ? t("learn.continueNext") : t("learn.submit")}
                </Button>
                <span className="text-xs font-bold text-muted">{t("common.pressEnter")}</span>
              </div>
            </div>

            {result?.correct && (
              <p className="mt-3 flex items-center gap-1.5 rounded-2xl bg-mint-soft/60 px-3 py-2 text-sm font-extrabold text-[#178f86]">
                <CheckCircle2 size={15} /> {isPractice ? t("learn.practiceDone") : t("learn.retypeCorrect")}
              </p>
            )}
            {result && !result.correct && (
              <div className="mt-3 rounded-2xl bg-coral-soft/60 px-3 py-2.5 text-sm font-bold leading-relaxed text-[#a63a22]">
                <p className="flex items-center gap-1.5 font-extrabold">
                  <X size={15} /> {t("learn.spelledWrong")}
                </p>
                <p className="mt-1">{t("learn.retypeWrong", { answer: result.answer, word: current.word })}</p>
                <SpeakButton text={current.word} label={t("games.replay")} className="mt-2" />
              </div>
            )}
          </form>
        </Card>
      ) : (
        <div className="perspective-1000">
          <div className={cn("flip-inner relative min-h-[440px]", flipped && "flipped")}>
            {/* Front — clicking the card flips it; Enter is handled globally. */}
            <div
              onClick={() => setStage("back")}
              className="flip-face card-surface cursor-pointer rounded-[26px] p-5 transition-shadow duration-200 hover:shadow-soft sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <LevelBadge level={current.level} />
                  <TopicBadge topic={current.topic} />
                </div>
                <Badge tone="primary">{t("learn.stepCard")}</Badge>
              </div>

              <div className="mt-6 flex flex-col items-center text-center">
                <WordImage word={current} className="h-32 w-32 rounded-3xl" />
                <h1 className="mt-5 font-display text-4xl font-extrabold leading-tight text-ink sm:text-5xl">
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
              </div>
            </div>

            {/* Back */}
            <div className="flip-face flip-back absolute inset-0 overflow-y-auto rounded-[26px] border border-line bg-paper p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-display text-2xl font-extrabold text-ink">{current.word}</p>
                  <p className="font-mono text-xs font-bold text-muted">
                    {current.phoneticUs || current.phoneticUk}
                  </p>
                </div>
                <AudioButton word={current} label={t("common.replay")} />
              </div>

              <div className="mt-4">
                <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">{t("common.meaning")}</p>
                <p className="mt-0.5 text-xl font-extrabold leading-snug text-ink">
                  {ready(current.id) ? (
                    meaningOf(current)
                  ) : (
                    <span className="inline-block h-5 w-48 animate-pulse rounded-lg bg-cream align-middle" />
                  )}
                </p>
                {current.definition && (
                  <p className="mt-1 text-sm font-medium italic leading-relaxed text-muted">{current.definition}</p>
                )}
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

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button onClick={() => resetCard("retype")}>
                  <Keyboard size={16} /> {t("learn.stepRetype")}
                  <ArrowRight size={16} />
                </Button>
                <Button variant="outline" onClick={goNext}>
                  {t("learn.nextWord")}
                  <ArrowRight size={16} />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <p className="text-center text-xs font-semibold text-muted">
        {t("common.pressEnter")} ·{" "}
        <kbd className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-2xs shadow-sm">Enter</kbd>
      </p>

      {loading && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#1d1530]/30 backdrop-blur-sm">
          <div className="rounded-3xl bg-paper px-8 py-6 shadow-soft">
            <Spinner />
          </div>
        </div>
      )}
    </div>
  );
}

export default function LearnPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      }
    >
      <LearnInner />
    </Suspense>
  );
}
