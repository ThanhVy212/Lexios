"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Ear,
  HelpCircle,
  Keyboard,
  Lightbulb,
  ListChecks,
  MousePointerClick,
  Play,
  Quote,
  RotateCcw,
  Shuffle,
  SpellCheck,
  Timer,
  Volume2,
  X,
} from "lucide-react";
import { useAchievements } from "@/components/achievements";
import { useProgress, useSettings } from "@/components/providers";
import { Badge, Button, Card, CharInput, ProgressBar, SpeakButton, Spinner } from "@/components/ui";
import type { Word } from "@/lib/types";
import type { GameMode } from "@/lib/achievements";
import { pronounceWord } from "@/lib/audio";
import { cn, normalizeAnswer, posLabel, sample, shuffle } from "@/lib/utils";

export interface GameProps {
  words: Word[];
  onExit: () => void;
  /** Which of the nine games is playing — the key of its achievement record. */
  mode: GameMode;
}

function shuffleTokens(tokens: string[]) {
  return shuffle(tokens.map((token, index) => ({ id: `${index}-${token}`, token })));
}

function makeOptions(answer: string, values: string[], count = 4) {
  const pool = Array.from(new Set(values.filter((value) => value && value !== answer)));
  return shuffle([answer, ...sample(pool, Math.max(0, count - 1))]);
}

function useQuestionPool(words: Word[]) {
  return useMemo(() => words.filter((word) => word.meaning && word.word), [words]);
}

/** Enter moves on to the next question once the current one is answered. */
function useNextOnEnter(active: boolean, onNext: () => void) {
  const latest = useRef(onNext);

  useEffect(() => {
    latest.current = onNext;
  });

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.repeat) return;
      const tag = (event.target as HTMLElement | null)?.tagName ?? "";
      // Inputs submit themselves and focused buttons already fire on Enter.
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);
}

/**
 * Counts the answers of one playthrough and reports it once: on the summary
 * screen, or on the way out when the game loops forever. Replaying starts a
 * fresh round, so every round of every game lands in the achievement record.
 */
function useGameSession(mode: GameMode) {
  const { logPractice } = useProgress();
  const { reportGameSession } = useAchievements();
  const latest = useRef({ reportGameSession, mode });
  const tally = useRef({ correct: 0, wrong: 0 });
  const reported = useRef(false);

  useEffect(() => {
    latest.current = { reportGameSession, mode };
  }, [reportGameSession, mode]);

  /** One answer: feeds the study log and the tally of the round. */
  const record = useCallback(
    (correct: boolean) => {
      if (correct) tally.current.correct += 1;
      else tally.current.wrong += 1;
      logPractice(correct);
    },
    [logPractice]
  );

  const finish = useCallback(() => {
    if (reported.current) return;
    const { correct, wrong } = tally.current;
    if (correct + wrong <= 0) return;
    reported.current = true;
    latest.current.reportGameSession(latest.current.mode, correct, wrong);
  }, []);

  const restart = useCallback(() => {
    tally.current = { correct: 0, wrong: 0 };
    reported.current = false;
  }, []);

  // Leaving mid-round still reports the answers that were actually played.
  useEffect(() => finish, [finish]);

  return { record, finish, restart };
}

function GameHeader({
  title,
  icon,
  onExit,
  right,
}: {
  title: string;
  icon: React.ReactNode;
  onExit: () => void;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <button onClick={onExit} className="rounded-xl bg-paper p-2.5 text-muted shadow-sm transition-colors hover:text-ink">
          <ArrowLeft size={17} />
        </button>
        <div>
          <p className="flex items-center gap-1.5 text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">
            {icon} {title}
          </p>
        </div>
      </div>
      {right}
    </div>
  );
}

function ScorePill({ correct, wrong }: { correct: number; wrong: number }) {
  return (
    <div className="flex items-center gap-1.5 text-xs font-extrabold">
      <span className="rounded-full bg-mint-soft px-2.5 py-1 text-[#178f86]">
        <Check size={11} className="mr-1 inline" /> {correct}
      </span>
      <span className="rounded-full bg-coral-soft px-2.5 py-1 text-[#d95736]">
        <X size={11} className="mr-1 inline" /> {wrong}
      </span>
    </div>
  );
}

function GameComplete({
  title,
  score,
  total,
  onReplay,
  onExit,
  emoji = "🏆",
}: {
  title: string;
  score: number;
  total: number;
  onReplay: () => void;
  onExit: () => void;
  emoji?: string;
}) {
  const { t } = useSettings();
  const pct = total ? Math.round((score / total) * 100) : 0;
  return (
    <Card className="mx-auto max-w-lg overflow-hidden p-0 text-center">
      <div className="mesh-hero px-6 py-8 text-white">
        <div className="mx-auto mb-2 text-5xl">{emoji}</div>
        <h2 className="font-display text-2xl font-extrabold">{title}</h2>
        <p className="mt-1 text-sm font-semibold text-white/75">
          {t("games.scoreLine", { score, total, pct })}
        </p>
      </div>
      <div className="p-5">
        <ProgressBar value={score} total={total || 1} barClassName="from-mint to-primary" />
        <div className="mt-4 flex justify-center gap-2">
          <Button onClick={onReplay}>
            <RotateCcw size={16} /> {t("games.replay")}
          </Button>
          <Button variant="outline" onClick={onExit}>
            <ArrowLeft size={16} /> {t("games.chooseOther")}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/* ---------------------------------- Memory --------------------------------- */

interface MemoryCard {
  key: string;
  wordId: string;
  text: string;
  kind: "word" | "meaning";
}

function buildMemoryCards(words: Word[]): MemoryCard[] {
  return shuffle(
    words.slice(0, 6).flatMap((word) => [
      { key: `${word.id}-word`, wordId: word.id, text: word.word, kind: "word" as const },
      { key: `${word.id}-meaning`, wordId: word.id, text: word.meaning, kind: "meaning" as const },
    ])
  );
}

export function MemoryGame({ words, onExit, mode }: GameProps) {
  const { t, settings } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [cards, setCards] = useState<MemoryCard[]>(() => buildMemoryCards(pool));
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [moves, setMoves] = useState(0);
  const [misses, setMisses] = useState(0);
  const [lock, setLock] = useState(false);

  const reset = useCallback(() => {
    beginRound();
    setCards(buildMemoryCards(pool));
    setFlipped([]);
    setMatched([]);
    setMoves(0);
    setMisses(0);
    setLock(false);
  }, [pool, beginRound]);

  const complete = cards.length > 0 && matched.length === cards.length / 2;

  useEffect(() => {
    if (complete) finish();
  }, [complete, finish]);

  const flip = (index: number) => {
    if (lock || complete) return;
    const card = cards[index];
    if (!card || flipped.includes(index) || matched.includes(card.wordId)) return;
    const next = [...flipped, index];
    setFlipped(next);
    if (next.length < 2) return;

    setMoves((value) => value + 1);
    const [first, second] = next.map((position) => cards[position]);
    if (first.wordId === second.wordId && first.kind !== second.kind) {
      // Say the word as the pair locks in, so the flip teaches the sound too.
      const pair = pool.find((word) => word.id === first.wordId);
      if (pair) {
        pronounceWord(pair.word, {
          audioUs: pair.audioUs,
          audioUk: pair.audioUk,
          settings: { accent: settings.accent, rate: settings.rate },
        });
      }
      window.setTimeout(() => {
        setMatched((value) => [...value, first.wordId]);
        setFlipped([]);
        record(true);
      }, 320);
    } else {
      setLock(true);
      setMisses((value) => value + 1);
      record(false);
      window.setTimeout(() => {
        setFlipped([]);
        setLock(false);
      }, 850);
    }
  };

  if (complete) {
    return (
      <GameComplete
        title={t("games.memoryDone")}
        score={Math.max(1, cards.length / 2 - misses)}
        total={cards.length / 2}
        onReplay={reset}
        onExit={onExit}
        emoji="🧠"
      />
    );
  }

  return (
    <div>
      <GameHeader
        title={t("games.memory")}
        icon={<MousePointerClick size={13} />}
        onExit={onExit}
        right={<ScorePill correct={matched.length} wrong={misses} />}
      />
      <div className="mb-3 flex items-center justify-between text-xs font-bold text-muted">
        <span>{t("games.moves", { count: moves })}</span>
        <span>{t("games.pairs", { matched: matched.length, total: cards.length / 2 })}</span>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {cards.map((card, index) => {
          const isOpen = flipped.includes(index) || matched.includes(card.wordId);
          const isMatched = matched.includes(card.wordId);
          return (
            <button
              key={card.key}
              onClick={() => flip(index)}
              className={cn(
                "flex min-h-24 items-center justify-center rounded-2xl border-2 p-2 text-center text-xs font-extrabold transition-all duration-300",
                isMatched
                  ? "border-mint bg-mint-soft text-[#0f766e]"
                  : isOpen
                    ? card.kind === "word"
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-sun bg-sun-soft text-[#8a6200]"
                    : "border-line bg-gradient-to-br from-[#efe8ff] to-[#e3dbff] text-primary/40 hover:-translate-y-0.5 hover:shadow-md"
              )}
            >
              {isOpen ? <span className="line-clamp-3 leading-snug">{card.text}</span> : <span className="text-2xl">✦</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------- Scramble -------------------------------- */

export function ScrambleGame({ words, onExit, mode }: GameProps) {
  const { t } = useSettings();
  const { record } = useGameSession(mode);
  const pool = useMemo(
    () => words.filter((word) => /^[a-zA-Z-]+$/.test(word.word) && word.word.length >= 3 && word.word.length <= 14),
    [words]
  );
  const [round, setRound] = useState(0);
  const [picked, setPicked] = useState<number[]>([]);
  const [status, setStatus] = useState<"idle" | "correct" | "wrong">("idle");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });

  const current = pool.length ? pool[round % pool.length] : null;
  const letters = useMemo(
    () => (current ? shuffle(current.word.split("").map((char, index) => ({ id: `${index}-${char}`, char }))) : []),
    [current]
  );

  const next = () => {
    setPicked([]);
    setStatus("idle");
    setRound((value) => value + 1);
  };

  const check = useCallback(
    (selection: number[]) => {
      if (!current) return;
      const attempt = selection.map((index) => letters[index].char).join("");
      if (normalizeAnswer(attempt) === normalizeAnswer(current.word)) {
        setStatus("correct");
        setScore((value) => ({ ...value, correct: value.correct + 1 }));
        record(true);
        pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
      } else {
        setStatus("wrong");
        setScore((value) => ({ ...value, wrong: value.wrong + 1 }));
        record(false);
      }
    },
    [current, letters, record]
  );

  const pick = (index: number) => {
    if (status !== "idle" || picked.includes(index)) return;
    const nextPicked = [...picked, index];
    setPicked(nextPicked);
    if (current && nextPicked.length === current.word.length) check(nextPicked);
  };

  useNextOnEnter(status !== "idle", next);

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.scramble")}
        icon={<Keyboard size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} />}
      />
      <Card className="p-5 text-center sm:p-7">
        <Badge tone="primary">{current.meaning}</Badge>
        <p className="mt-2 text-xs font-semibold text-muted">{t("games.pickLetters")}</p>
        <div className="mt-3 flex min-h-14 flex-wrap items-center justify-center gap-1.5">
          {Array.from({ length: current.word.length }).map((_, index) => {
            const letter = picked[index] !== undefined ? letters[picked[index]] : null;
            return (
              <span
                key={index}
                className={cn(
                  "flex h-11 w-9 items-center justify-center rounded-xl border-2 font-display text-xl font-extrabold uppercase",
                  letter ? "border-primary bg-primary-soft text-primary" : "border-dashed border-line bg-cream text-transparent"
                )}
              >
                {letter?.char ?? "•"}
              </span>
            );
          })}
        </div>

        <div className={cn("mt-5 flex flex-wrap justify-center gap-2", status === "wrong" && "animate-shake")}>
          {letters.map((letter, index) => {
            const used = picked.includes(index);
            return (
              <button
                key={letter.id}
                onClick={() => pick(index)}
                disabled={used || status !== "idle"}
                className={cn(
                  "flex h-11 w-11 items-center justify-center rounded-xl border-2 font-display text-lg font-extrabold uppercase transition-all",
                  used
                    ? "border-line bg-cream text-muted/30"
                    : "border-line bg-paper text-ink hover:-translate-y-0.5 hover:border-primary hover:text-primary"
                )}
              >
                {letter.char}
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {status === "idle" ? (
            <>
              {picked.length > 0 && (
                <Button variant="outline" size="sm" onClick={() => setPicked([])}>
                  <RotateCcw size={14} /> {t("games.clear")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={next}>
                {t("games.nextWord")} <ArrowRight size={14} />
              </Button>
            </>
          ) : (
            <>
              {status === "wrong" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPicked([]);
                    setStatus("idle");
                  }}
                >
                  <RotateCcw size={14} /> {t("games.retry")}
                </Button>
              )}
              <Button size="sm" onClick={next}>
                {t("games.nextWord")} <ArrowRight size={14} />
              </Button>
            </>
          )}
        </div>

        {status === "correct" && (
          <p className="mt-3 text-sm font-extrabold text-[#178f86]">
            <CheckCircle2 size={15} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {status === "wrong" && (
          <div className="mt-3 space-y-1">
            <p className="text-sm font-extrabold text-[#d95736]">{t("games.correctWord", { word: current.word })}</p>
            <p className="text-xs font-semibold text-muted">{current.meaning}</p>
          </div>
        )}
      </Card>
    </div>
  );
}

/* --------------------------------- Sentence -------------------------------- */

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function SentenceGame({ words, onExit, mode }: GameProps) {
  const { t, language } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useMemo(
    () =>
      words.filter(
        (word) =>
          word.example &&
          word.example.trim().split(/\s+/).length >= 4 &&
          new RegExp(`\\b${escapeRegExp(word.word)}\\b`, "i").test(word.example)
      ),
    [words]
  );
  /** `queue` holds the sentences of the round that is being played right now. */
  const [queue, setQueue] = useState<Word[]>(pool);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"session" | "review" | "done">("session");
  const [picked, setPicked] = useState<number[]>([]);
  const [status, setStatus] = useState<"idle" | "correct" | "wrong">("idle");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewScore, setReviewScore] = useState({ correct: 0, wrong: 0 });
  const [missed, setMissed] = useState<Word[]>([]);
  const [reviewMissed, setReviewMissed] = useState<Word[]>([]);
  const [reviewRound, setReviewRound] = useState(0);

  const current = queue[index] ?? null;
  const tokens = useMemo(() => (current ? shuffleTokens(current.example.trim().split(/\s+/)) : []), [current]);
  const answer = current ? current.example.trim().split(/\s+/).join(" ") : "";

  const clear = () => {
    setPicked([]);
    setStatus("idle");
  };

  /**
   * Wrong sentences come back as an extra round. That round keeps its own score
   * so the totals of the first pass stay untouched.
   */
  const startReview = (list: Word[]) => {
    setQueue(list);
    setIndex(0);
    setPhase("review");
    setReviewMissed([]);
    setReviewRound((previous) => previous + 1);
    clear();
  };

  const restart = () => {
    beginRound();
    setQueue(pool);
    setIndex(0);
    setPhase("session");
    setScore({ correct: 0, wrong: 0 });
    setReviewScore({ correct: 0, wrong: 0 });
    setMissed([]);
    setReviewMissed([]);
    setReviewRound(0);
    clear();
  };

  const next = () => {
    clear();
    if (index + 1 < queue.length) {
      setIndex(index + 1);
      return;
    }
    if (phase === "session") {
      if (missed.length) startReview(missed);
      else setPhase("done");
      return;
    }
    if (reviewMissed.length) startReview(reviewMissed);
    else setPhase("done");
  };

  useNextOnEnter(status !== "idle", next);

  const check = (selection: number[]) => {
    const attempt = selection.map((position) => tokens[position].token).join(" ");
    const correct = normalizeAnswer(attempt) === normalizeAnswer(answer);
    setStatus(correct ? "correct" : "wrong");
    if (phase === "review") {
      setReviewScore((value) => ({
        correct: value.correct + (correct ? 1 : 0),
        wrong: value.wrong + (correct ? 0 : 1),
      }));
      if (!correct && current) setReviewMissed((list) => [...list, current]);
    } else {
      setScore((value) => ({
        correct: value.correct + (correct ? 1 : 0),
        wrong: value.wrong + (correct ? 0 : 1),
      }));
      record(correct);
      if (!correct && current) setMissed((list) => [...list, current]);
    }
    pronounceWord(answer, { preferTts: true });
  };

  const pick = (position: number) => {
    if (status !== "idle" || picked.includes(position)) return;
    const nextPicked = [...picked, position];
    setPicked(nextPicked);
    if (nextPicked.length === tokens.length) check(nextPicked);
  };

  useEffect(() => {
    if (phase === "done") finish();
  }, [phase, finish]);

  if (phase === "done") {
    const total = score.correct + score.wrong;
    const pct = total ? Math.round((score.correct / total) * 100) : 0;
    const reviewTotal = reviewScore.correct + reviewScore.wrong;
    const reviewPct = reviewTotal ? Math.round((reviewScore.correct / reviewTotal) * 100) : 0;
    return (
      <div>
        <GameHeader title={t("games.sentence")} icon={<ListChecks size={13} />} onExit={onExit} />
        <Card className="mx-auto max-w-lg overflow-hidden p-0 text-center">
          <div className="mesh-hero px-6 py-8 text-white">
            <div className="mx-auto mb-2 text-5xl">{pct >= 90 ? "🏆" : pct >= 60 ? "⭐" : "💪"}</div>
            <h2 className="font-display text-2xl font-extrabold">{t("games.sessionComplete")}</h2>
            <p className="mt-1 text-sm font-semibold text-white/75">
              {t("games.scoreLine", { score: score.correct, total, pct })}
            </p>
          </div>
          <div className="space-y-3 p-5">
            {reviewTotal > 0 && (
              <div className="rounded-2xl bg-cream p-3">
                <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">{t("games.reviewScore")}</p>
                <p className="mt-1 font-display text-lg font-extrabold text-ink">
                  {t("games.scoreLine", { score: reviewScore.correct, total: reviewTotal, pct: reviewPct })}
                </p>
                <p className="mt-1 text-2xs font-semibold text-muted">{t("learn.reviewSeparate")}</p>
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={restart}>
                <RotateCcw size={16} /> {t("games.replay")}
              </Button>
              <Button variant="outline" onClick={onExit}>
                <ArrowLeft size={16} /> {t("games.chooseOther")}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreSentences")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.sentence")}
        icon={<ListChecks size={13} />}
        onExit={onExit}
        right={
          <ScorePill
            correct={phase === "review" ? reviewScore.correct : score.correct}
            wrong={phase === "review" ? reviewScore.wrong : score.wrong}
          />
        }
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="primary">{current.word}</Badge>
          <div className="flex items-center gap-2">
            {phase === "review" && <Badge tone="coral">{t("learn.reviewActive", { round: reviewRound })}</Badge>}
            <span className="text-xs font-bold text-muted">{t("games.wordsAvailable", { count: tokens.length })}</span>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <ProgressBar
            value={index + (status === "idle" ? 0 : 1)}
            total={queue.length}
            className="flex-1"
            barClassName="from-primary to-coral"
          />
          <span className="shrink-0 text-2xs font-extrabold text-muted">
            {t("games.roundProgress", { current: index + 1, total: queue.length })}
          </span>
        </div>
        {language === "vi" && current.exampleTranslation && (
          <p className="mt-2 text-xs font-semibold text-muted">{current.exampleTranslation}</p>
        )}

        <div
          className={cn(
            "mt-4 min-h-20 rounded-2xl border-2 border-dashed border-line bg-cream/60 p-3",
            status === "wrong" && "animate-shake border-coral"
          )}
        >
          {picked.length ? (
            <div className="flex flex-wrap gap-1.5">
              {picked.map((index, position) => (
                <button
                  key={`${tokens[index].id}-${position}`}
                  onClick={() => {
                    if (status !== "idle") return;
                    setPicked((value) => value.filter((_, item) => item !== position));
                  }}
                  className="rounded-xl border border-primary/20 bg-primary-soft px-2.5 py-1.5 text-xs font-bold text-primary"
                >
                  {tokens[index].token}
                </button>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs font-semibold text-muted">{t("games.tapInOrder")}</p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {tokens.map((token, index) => {
            const used = picked.includes(index);
            return (
              <button
                key={token.id}
                onClick={() => pick(index)}
                disabled={used || status !== "idle"}
                className={cn(
                  "rounded-xl border px-2.5 py-2 text-xs font-bold transition-all",
                  used
                    ? "border-line bg-cream text-muted/30"
                    : "border-line bg-paper text-ink hover:-translate-y-0.5 hover:border-primary hover:text-primary"
                )}
              >
                {token.token}
              </button>
            );
          })}
        </div>

        {/* Wrong sentences are never retried here: they come back in the review round. */}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {status === "idle" && picked.length > 0 && (
            <Button variant="outline" size="sm" onClick={clear}>
              <RotateCcw size={14} /> {t("games.clear")}
            </Button>
          )}
          <Button size="sm" onClick={next}>
            {t("games.nextSentence")} <ArrowRight size={14} />
          </Button>
        </div>

        {status === "correct" && (
          <p className="mt-3 text-sm font-extrabold text-[#178f86]">
            <CheckCircle2 size={15} className="mr-1 inline" /> {t("games.correctExclaim")} “{answer}”
          </p>
        )}
        {status === "wrong" && (
          <div className="mt-3 rounded-2xl bg-coral-soft/60 px-3 py-2.5">
            <p className="text-sm font-extrabold text-[#d95736]">{t("games.wrongOrder")}</p>
            <p className="mt-1 text-sm font-semibold italic text-ink">“{answer}”</p>
            <SpeakButton text={answer} label={t("games.replaySentence")} className="mt-2" />
          </div>
        )}
      </Card>
    </div>
  );
}

/* -------------------------------- Listening -------------------------------- */

export function ListeningGame({ words, onExit, mode }: GameProps) {
  const { t } = useSettings();
  const { record } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [round, setRound] = useState(0);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });

  const current = pool.length ? pool[round % pool.length] : null;
  const options = useMemo(
    () => (current ? makeOptions(current.word, pool.map((word) => word.word)) : []),
    [current, pool]
  );

  useEffect(() => {
    if (current) {
      const timeout = window.setTimeout(() => {
        pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
      }, 250);
      return () => window.clearTimeout(timeout);
    }
  }, [current]);

  const next = () => {
    setSelected("");
    setResult("");
    setRound((value) => value + 1);
  };

  const choose = (option: string) => {
    if (!current || result) return;
    const correct = option === current.word;
    setSelected(option);
    setResult(correct ? "correct" : "wrong");
    setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
    record(correct);
  };

  useNextOnEnter(Boolean(result), next);

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.listening")}
        icon={<Ear size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} />}
      />
      <Card className="p-5 text-center sm:p-7">
        <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("games.listenPrompt")}</p>
        <button
          onClick={() => pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk, preferTts: true })}
          className="mx-auto mt-4 flex h-24 w-24 items-center justify-center rounded-[32px] bg-primary text-white shadow-[0_18px_36px_-18px_rgba(108,76,241,0.9)] transition-transform hover:scale-105 active:scale-95"
        >
          <Volume2 size={34} />
        </button>
        <p className="mt-3 text-xs font-semibold text-muted">{t("games.tapToHear")}</p>

        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          {options.map((option) => {
            const isAnswer = option === current.word;
            const isSelected = selected === option;
            return (
              <button
                key={option}
                onClick={() => choose(option)}
                disabled={Boolean(result)}
                className={cn(
                  "flex min-h-12 items-center justify-center rounded-2xl border-2 px-3 text-sm font-extrabold transition-all",
                  result && isAnswer
                    ? "border-mint bg-mint-soft text-[#0f766e]"
                    : result === "wrong" && isSelected
                      ? "animate-shake border-coral bg-coral-soft text-[#b4442a]"
                      : "border-line bg-paper text-ink hover:border-primary/40 hover:bg-primary-soft/40"
                )}
              >
                {option}
              </button>
            );
          })}
        </div>

        {result === "wrong" && (
          <p className="mt-3 text-xs font-bold text-[#d95736]">
            {t("games.answerIs", { answer: "" })} <strong>{current.word}</strong> · {current.meaning}
          </p>
        )}
        {result && (
          <div className="mt-4 flex justify-center">
            <Button size="sm" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- Fill ----------------------------------- */

export function FillGame({ words, onExit, mode }: GameProps) {
  const { t, language } = useSettings();
  const { record } = useGameSession(mode);
  const pool = useMemo(
    () => words.filter((word) => word.example && new RegExp(escapeRegExp(word.word), "i").test(word.example)),
    [words]
  );
  const [round, setRound] = useState(0);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });

  const current = pool.length ? pool[round % pool.length] : null;
  const blanked = useMemo(() => {
    if (!current) return "";
    return current.example.replace(new RegExp(escapeRegExp(current.word), "i"), "_____");
  }, [current]);
  const options = useMemo(
    () => (current ? makeOptions(current.word, pool.map((word) => word.word)) : []),
    [current, pool]
  );

  const next = () => {
    setSelected("");
    setResult("");
    setRound((value) => value + 1);
  };

  const choose = (option: string) => {
    if (!current || result) return;
    const correct = option === current.word;
    setSelected(option);
    setResult(correct ? "correct" : "wrong");
    setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
    record(correct);
    // Audio feedback for the completed sentence.
    pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
  };

  useNextOnEnter(Boolean(result), next);

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreSentences")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.fill")}
        icon={<Keyboard size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} />}
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="primary">{current.meaning}</Badge>
          <Badge tone="neutral">{posLabel(current, t, language)}</Badge>
        </div>
        <p className="mt-4 text-lg font-bold leading-relaxed text-ink sm:text-xl">“{blanked}”</p>
        {language === "vi" && current.exampleTranslation && (
          <p className="mt-1 text-xs font-medium text-muted">{current.exampleTranslation}</p>
        )}

        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {options.map((option) => {
            const isAnswer = option === current.word;
            const isSelected = selected === option;
            return (
              <button
                key={option}
                onClick={() => choose(option)}
                disabled={Boolean(result)}
                className={cn(
                  "flex min-h-12 items-center justify-center rounded-2xl border-2 px-3 text-sm font-extrabold transition-all",
                  result && isAnswer
                    ? "border-mint bg-mint-soft text-[#0f766e]"
                    : result === "wrong" && isSelected
                      ? "animate-shake border-coral bg-coral-soft text-[#b4442a]"
                      : "border-line bg-paper text-ink hover:border-primary/40 hover:bg-primary-soft/40"
                )}
              >
                {option}
              </button>
            );
          })}
        </div>

        {result === "correct" && (
          <p className="mt-3 text-xs font-extrabold text-[#178f86]">
            <CheckCircle2 size={13} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <p className="mt-3 text-xs font-bold text-[#d95736]">
            {t("games.correctAnswer", { answer: "" })} <strong>{current.word}</strong>
          </p>
        )}
        {result && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <SpeakButton text={current.example} label={t("games.replaySentence")} />
            <Button size="sm" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- Speed ---------------------------------- */

export function SpeedGame({ words, onExit, mode }: GameProps) {
  const { t } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [flash, setFlash] = useState<"" | "correct" | "wrong">("");

  const current = pool.length ? pool[round % pool.length] : null;
  const options = useMemo(
    () => (current ? makeOptions(current.meaning, pool.map((word) => word.meaning)) : []),
    [current, pool]
  );

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setTimeLeft((value) => {
        if (value <= 1) {
          setRunning(false);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const start = () => {
    beginRound();
    setRunning(true);
    setTimeLeft(60);
    setScore({ correct: 0, wrong: 0 });
    setRound(0);
    setFlash("");
  };

  const choose = (option: string) => {
    if (!running || !current) return;
    const correct = option === current.meaning;
    setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
    setFlash(correct ? "correct" : "wrong");
    record(correct);
    setRound((value) => value + 1);
    window.setTimeout(() => setFlash(""), 220);
  };

  const ended = !running && (timeLeft === 0 || score.correct + score.wrong > 0);

  useEffect(() => {
    if (ended) finish();
  }, [ended, finish]);

  if (ended) {
    return (
      <GameComplete
        title={t("games.timeUp")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={start}
        onExit={onExit}
        emoji="⚡"
      />
    );
  }

  return (
    <div>
      <GameHeader
        title={t("games.speed")}
        icon={<Timer size={13} />}
        onExit={onExit}
        right={
          <div className="flex items-center gap-1.5 text-xs font-extrabold">
            <span className="rounded-full bg-sun-soft px-2.5 py-1 text-[#8a6200]">
              <Clock size={11} className="mr-1 inline" /> {timeLeft}s
            </span>
            <ScorePill correct={score.correct} wrong={score.wrong} />
          </div>
        }
      />

      {!running ? (
        <Card className="p-8 text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-3xl bg-primary-soft text-primary">
            <Timer size={28} />
          </div>
          <h2 className="font-display text-2xl font-extrabold text-ink">{t("games.speedIntroTitle")}</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm font-medium text-muted">
            {t("games.speedIntroDesc")}
          </p>
          <Button onClick={start} size="lg" className="mt-5">
            <Play size={17} /> {t("games.start")}
          </Button>
        </Card>
      ) : current ? (
        <Card className={cn("p-5 transition-colors sm:p-7", flash === "correct" && "bg-mint-soft/40", flash === "wrong" && "bg-coral-soft/40")}>
          <div className="mb-2 flex items-center justify-between text-xs font-bold text-muted">
            <span>{t("games.questionN", { n: score.correct + score.wrong + 1 })}</span>
            <span>{current.level}</span>
          </div>
          <ProgressBar value={timeLeft} total={60} barClassName="from-sun to-coral" />
          <h2 className="mt-5 text-center font-display text-4xl font-extrabold text-ink">{current.word}</h2>
          <p className="mt-1 text-center font-mono text-xs font-bold text-muted">{current.phoneticUs || current.phoneticUk}</p>
          <div className="mt-2.5 flex justify-center">
            <SpeakButton text={current.word} />
          </div>

          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {options.map((option) => (
              <button
                key={option}
                onClick={() => choose(option)}
                className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-line bg-paper px-3 py-2 text-center text-xs font-bold text-ink transition-all hover:border-primary hover:bg-primary-soft/50 active:scale-[0.98]"
              >
                {option}
              </button>
            ))}
          </div>
        </Card>
      ) : (
        <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>
      )}
    </div>
  );
}

/* -------------------------------- Spelling --------------------------------- */

export function SpellingGame({ words, onExit, mode }: GameProps) {
  const { t, language } = useSettings();
  const { logSpelling } = useProgress();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  /** `queue` holds the words of the round that is being played right now. */
  const [queue, setQueue] = useState<Word[]>(pool);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"session" | "review" | "done">("session");
  const [value, setValue] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewScore, setReviewScore] = useState({ correct: 0, wrong: 0 });
  const [missed, setMissed] = useState<Word[]>([]);
  const [reviewMissed, setReviewMissed] = useState<Word[]>([]);
  const [reviewRound, setReviewRound] = useState(0);
  const [revealed, setRevealed] = useState<Record<number, string>>({});
  const [hintsUsed, setHintsUsed] = useState(0);

  const current = queue[index] ?? null;
  /** One hint per four characters, never fewer than one. */
  const maxHints = current ? Math.max(1, Math.floor(current.word.length / 4)) : 0;

  useEffect(() => {
    if (!current) return;
    const timeout = window.setTimeout(() => {
      pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [current]);

  const clearCard = () => {
    setValue("");
    setResult("");
    setRevealed({});
    setHintsUsed(0);
  };

  /**
   * Error review: only the words that were spelled wrong, repeated round after
   * round until the round is clean. Its score is kept apart from the main one.
   */
  const startReview = (list: Word[]) => {
    setQueue(list);
    setIndex(0);
    setPhase("review");
    setReviewMissed([]);
    setReviewRound((previous) => previous + 1);
    clearCard();
  };

  const restart = () => {
    beginRound();
    setQueue(pool);
    setIndex(0);
    setPhase("session");
    setScore({ correct: 0, wrong: 0 });
    setReviewScore({ correct: 0, wrong: 0 });
    setMissed([]);
    setReviewMissed([]);
    setReviewRound(0);
    clearCard();
  };

  const next = () => {
    clearCard();
    if (index + 1 < queue.length) {
      setIndex(index + 1);
      return;
    }
    if (phase === "session") {
      if (missed.length) startReview(missed);
      else setPhase("done");
      return;
    }
    if (reviewMissed.length) startReview(reviewMissed);
    else setPhase("done");
  };

  const submit = () => {
    if (!current || result) return;
    const attempt = value.trim();
    if (!attempt) return;
    const correct = normalizeAnswer(attempt) === normalizeAnswer(current.word);
    setResult(correct ? "correct" : "wrong");

    if (phase === "review") {
      setReviewScore((previous) => ({
        correct: previous.correct + (correct ? 1 : 0),
        wrong: previous.wrong + (correct ? 0 : 1),
      }));
      if (!correct) setReviewMissed((list) => [...list, current]);
    } else {
      setScore((previous) => ({
        correct: previous.correct + (correct ? 1 : 0),
        wrong: previous.wrong + (correct ? 0 : 1),
      }));
      record(correct);
      logSpelling(correct);
      if (!correct) setMissed((list) => [...list, current]);
    }
    // Audio feedback: hear the right answer straight after submitting.
    pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
  };

  const revealHint = () => {
    if (!current || result || hintsUsed >= maxHints) return;
    const open = Array.from({ length: current.word.length }, (_, index) => index).filter(
      (index) => !revealed[index] && current.word[index] !== " "
    );
    if (!open.length) return;
    const pick = open[Math.floor(Math.random() * open.length)];
    setRevealed((previous) => ({ ...previous, [pick]: current.word[pick] }));
    setHintsUsed((previous) => previous + 1);
  };

  useEffect(() => {
    if (phase === "done") finish();
  }, [phase, finish]);

  if (phase === "done") {
    const total = score.correct + score.wrong;
    const pct = total ? Math.round((score.correct / total) * 100) : 0;
    const reviewTotal = reviewScore.correct + reviewScore.wrong;
    const reviewPct = reviewTotal ? Math.round((reviewScore.correct / reviewTotal) * 100) : 0;
    return (
      <div>
        <GameHeader title={t("games.spelling")} icon={<SpellCheck size={13} />} onExit={onExit} />
        <Card className="mx-auto max-w-lg overflow-hidden p-0 text-center">
          <div className="mesh-hero px-6 py-8 text-white">
            <div className="mx-auto mb-2 text-5xl">{pct >= 90 ? "🏆" : pct >= 60 ? "⭐" : "💪"}</div>
            <h2 className="font-display text-2xl font-extrabold">{t("games.sessionComplete")}</h2>
            <p className="mt-1 text-sm font-semibold text-white/75">
              {t("games.scoreLine", { score: score.correct, total, pct })}
            </p>
          </div>
          <div className="space-y-3 p-5">
            {reviewTotal > 0 && (
              <div className="rounded-2xl bg-cream p-3">
                <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">{t("games.reviewScore")}</p>
                <p className="mt-1 font-display text-lg font-extrabold text-ink">
                  {t("games.scoreLine", { score: reviewScore.correct, total: reviewTotal, pct: reviewPct })}
                </p>
                <p className="mt-1 text-2xs font-semibold text-muted">{t("learn.reviewSeparate")}</p>
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={restart}>
                <RotateCcw size={16} /> {t("games.replay")}
              </Button>
              <Button variant="outline" onClick={onExit}>
                <ArrowLeft size={16} /> {t("games.chooseOther")}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.spelling")}
        icon={<SpellCheck size={13} />}
        onExit={onExit}
        right={<ScorePill correct={phase === "review" ? reviewScore.correct : score.correct} wrong={phase === "review" ? reviewScore.wrong : score.wrong} />}
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk, preferTts: true })}
            aria-label={t("games.tapToHear")}
            className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-white shadow-[0_14px_28px_-16px_rgba(108,76,241,0.9)] transition-transform hover:scale-105 active:scale-95"
          >
            <Volume2 size={26} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("games.listenSpell")}</p>
            <p className="mt-1 font-display text-xl font-extrabold text-ink">
              {t("games.spellCharCount", { count: current.word.length })}
            </p>
            <p className="text-xs font-bold text-muted">{t("games.tapToHear")}</p>
          </div>
          <Badge tone="neutral">{posLabel(current, t, language)}</Badge>
          {phase === "review" && <Badge tone="coral">{t("learn.reviewActive", { round: reviewRound })}</Badge>}
        </div>

        <div className="mt-4 flex items-center gap-2">
          <ProgressBar
            value={index + (result ? 1 : 0)}
            total={queue.length}
            className="flex-1"
            barClassName="from-primary to-coral"
          />
          <span className="shrink-0 text-2xs font-extrabold text-muted">
            {t("games.roundProgress", { current: index + 1, total: queue.length })}
          </span>
        </div>

        <div className="mt-6">
          <CharInput
            value={value}
            onChange={setValue}
            length={current.word.length}
            disabled={Boolean(result)}
            state={result || "idle"}
            revealed={revealed}
            autoFocus
            label={t("learn.typeHere")}
            onSubmit={() => {
              if (result) next();
              else submit();
            }}
          />
          <p className="mt-2 flex items-center justify-center gap-1.5 text-2xs font-semibold text-muted">
            <Keyboard size={13} className="shrink-0" /> {t("common.spacesNote")}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {!result && (
            <>
              <Button variant="outline" onClick={revealHint} disabled={hintsUsed >= maxHints}>
                <Lightbulb size={16} /> {t("games.hint")}
              </Button>
              <span className="rounded-xl bg-cream px-3 py-2 text-xs font-extrabold text-muted">
                {t("games.hintsLeft", { count: Math.max(0, maxHints - hintsUsed) })}
              </span>
            </>
          )}
          {!result ? (
            <>
              <Button onClick={submit} disabled={!value.trim()}>
                <Check size={16} /> {t("games.check")}
              </Button>
              {phase === "session" && (
                <Button variant="outline" onClick={next}>
                  {t("games.skip")} <Shuffle size={14} />
                </Button>
              )}
            </>
          ) : (
            <Button onClick={next} size="lg">
              {t("games.nextWord")} <ArrowRight size={16} />
            </Button>
          )}
        </div>

        {result === "correct" && (
          <p className="mt-4 text-center text-base font-extrabold text-[#178f86]">
            <CheckCircle2 size={17} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <div className="mt-4 space-y-1 rounded-2xl bg-coral-soft/60 px-4 py-3 text-center">
            <p className="text-sm font-bold text-[#d95736]">
              {t("games.yourAnswer", { answer: value || "—" })}
            </p>
            <p className="font-display text-xl font-extrabold text-ink">
              {t("games.correctWord", { word: current.word })}
            </p>
            <p className="text-sm font-semibold text-muted">{current.meaning}</p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk, preferTts: true })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-2 text-xs font-extrabold text-sky-600 hover:bg-sky-100"
              >
                <Volume2 size={15} /> {t("games.replayWord")}
              </button>
              {current.example && (
                <SpeakButton text={current.example} label={t("games.replaySentence")} />
              )}
            </div>
          </div>
        )}
        {result === "correct" && (current.example || current.meaning) && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span className="text-sm font-semibold text-muted">{current.meaning}</span>
            {current.example && <SpeakButton text={current.example} label={t("games.replaySentence")} />}
          </div>
        )}
      </Card>
    </div>
  );
}

/* --------------------------------- Choice ---------------------------------- */

export function ChoiceGame({ words, onExit, mode }: GameProps) {
  const { t } = useSettings();
  const { record } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [round, setRound] = useState(0);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });

  const current = pool.length ? pool[round % pool.length] : null;
  const options = useMemo(
    () => (current ? makeOptions(current.meaning, pool.map((word) => word.meaning)) : []),
    [current, pool]
  );

  const next = () => {
    setSelected("");
    setResult("");
    setRound((previous) => previous + 1);
  };

  const choose = (option: string) => {
    if (!current || result) return;
    const correct = option === current.meaning;
    setSelected(option);
    setResult(correct ? "correct" : "wrong");
    setScore((previous) => ({
      correct: previous.correct + (correct ? 1 : 0),
      wrong: previous.wrong + (correct ? 0 : 1),
    }));
    record(correct);
    // Audio feedback so learners hear the word they just answered.
    pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
  };

  useNextOnEnter(Boolean(result), next);

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.choice")}
        icon={<HelpCircle size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} />}
      />
      <Card className="p-5 sm:p-7">
        <p className="text-center text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("games.whichMeaning")}</p>
        <h2 className="mt-3 text-center font-display text-4xl font-extrabold text-ink">{current.word}</h2>
        <p className="mt-1 text-center font-mono text-xs font-bold text-muted">{current.phoneticUs || current.phoneticUk}</p>
        <div className="mt-3 flex justify-center">
          <SpeakButton text={current.word} />
        </div>

        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {options.map((option) => {
            const isAnswer = option === current.meaning;
            const isSelected = selected === option;
            return (
              <button
                key={option}
                onClick={() => choose(option)}
                disabled={Boolean(result)}
                className={cn(
                  "flex min-h-12 items-center justify-center rounded-2xl border-2 px-3 py-2 text-xs font-extrabold transition-all",
                  result && isAnswer
                    ? "border-mint bg-mint-soft text-[#0f766e]"
                    : result === "wrong" && isSelected
                      ? "animate-shake border-coral bg-coral-soft text-[#b4442a]"
                      : "border-line bg-paper text-ink hover:border-primary/40 hover:bg-primary-soft/40"
                )}
              >
                {option}
              </button>
            );
          })}
        </div>

        {result === "correct" && (
          <p className="mt-3 text-center text-xs font-extrabold text-[#178f86]">
            <CheckCircle2 size={13} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <p className="mt-3 text-center text-xs font-bold text-[#d95736]">
            {t("games.correctAnswer", { answer: current.meaning })}
          </p>
        )}
        {result && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <SpeakButton text={current.word} label={t("games.replayWord")} />
            {current.example && <SpeakButton text={current.example} label={t("games.replaySentence")} />}
            <Button size="sm" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* --------------------------------- Context --------------------------------- */

export function ContextGame({ words, onExit, mode }: GameProps) {
  const { t, language } = useSettings();
  const { record } = useGameSession(mode);
  const pool = useMemo(
    () => words.filter((word) => word.example && new RegExp(escapeRegExp(word.word), "i").test(word.example)),
    [words]
  );
  const [round, setRound] = useState(0);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });

  const current = pool.length ? pool[round % pool.length] : null;
  const blanked = useMemo(() => {
    if (!current) return "";
    return current.example.replace(new RegExp(escapeRegExp(current.word), "i"), "_____");
  }, [current]);
  const options = useMemo(() => {
    if (!current) return [];
    const sameKind = pool.filter((word) => word.partOfSpeech === current.partOfSpeech).map((word) => word.word);
    return makeOptions(current.word, sameKind.length >= 4 ? sameKind : pool.map((word) => word.word));
  }, [current, pool]);

  const next = () => {
    setSelected("");
    setResult("");
    setRound((previous) => previous + 1);
  };

  const choose = (option: string) => {
    if (!current || result) return;
    const correct = option === current.word;
    setSelected(option);
    setResult(correct ? "correct" : "wrong");
    setScore((previous) => ({
      correct: previous.correct + (correct ? 1 : 0),
      wrong: previous.wrong + (correct ? 0 : 1),
    }));
    record(correct);
    // Read the full example sentence out loud after the answer.
    pronounceWord(current.example, { preferTts: true });
  };

  useNextOnEnter(Boolean(result), next);

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreSentences")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.context")}
        icon={<Quote size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} />}
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="sky">{t("games.whichWordFits")}</Badge>
          <Badge tone="neutral">{posLabel(current, t, language)}</Badge>
        </div>
        <p className="mt-4 text-lg font-bold leading-relaxed text-ink sm:text-xl">“{blanked}”</p>
        {language === "vi" && current.exampleTranslation && (
          <p className="mt-1 text-xs font-medium text-muted">{current.exampleTranslation}</p>
        )}
        <p className="mt-2 text-xs font-semibold text-muted">{t("games.contextHint")}</p>

        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {options.map((option) => {
            const isAnswer = option === current.word;
            const isSelected = selected === option;
            return (
              <button
                key={option}
                onClick={() => choose(option)}
                disabled={Boolean(result)}
                className={cn(
                  "flex min-h-12 items-center justify-center rounded-2xl border-2 px-3 text-sm font-extrabold transition-all",
                  result && isAnswer
                    ? "border-mint bg-mint-soft text-[#0f766e]"
                    : result === "wrong" && isSelected
                      ? "animate-shake border-coral bg-coral-soft text-[#b4442a]"
                      : "border-line bg-paper text-ink hover:border-primary/40 hover:bg-primary-soft/40"
                )}
              >
                {option}
              </button>
            );
          })}
        </div>

        {result === "correct" && (
          <p className="mt-3 text-xs font-extrabold text-[#178f86]">
            <CheckCircle2 size={13} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <p className="mt-3 text-xs font-bold text-[#d95736]">
            {t("games.correctAnswer", { answer: current.word })} · {current.meaning}
          </p>
        )}
        {result && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <SpeakButton text={current.example} label={t("games.replaySentence")} />
            <Button size="sm" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* --------------------------------- Helpers --------------------------------- */

export function GameLoading() {
  return (
    <div className="flex justify-center py-16">
      <Spinner />
    </div>
  );
}
