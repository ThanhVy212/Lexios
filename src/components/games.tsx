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
  SpellCheck,
  Timer,
  Volume2,
  X,
} from "lucide-react";
import { useAchievements } from "@/components/achievements";
import { useProgress, useSettings } from "@/components/providers";
import { Badge, Button, Card, CharInput, ConfirmDialog, LoadingScreen, ProgressBar, SpeakButton, WordImage } from "@/components/ui";
import type { Word } from "@/lib/types";
import type { GameMode } from "@/lib/achievements";
import { playSfx, pronounceWord } from "@/lib/audio";
import {
  cn,
  isAnswerCorrect,
  normalizeAnswer,
  posLabel,
  sanitizeSpellingInput,
  shuffle,
} from "@/lib/utils";
import CompletionScreen from "@/components/CompletionScreen";
import type { GameQuestionReviewItem } from "@/components/ResultReviewView";

export interface GameProps {
  words: Word[];
  /**
   * The whole word bank the round was drawn from. Multiple-choice games pull
   * their wrong options from here — not only from the 20 round words — so a
   * replay cannot be solved by remembering which options were already shown.
   */
  distractorWords?: Word[];
  onExit: () => void;
  /** Asks the launcher to draw a brand-new set of words for the next round. */
  onReplay?: () => void;
  /** True when "play again" launched this round, so timed games can start at once. */
  autoStart?: boolean;
  /** Which of the nine games is playing — the key of its achievement record. */
  mode: GameMode;
  /** SVG thumbnail for the completion screen hero banner. */
  thumbSvg?: string;
  /** Dark gradient start colour for the completion hero banner. */
  gradientFrom?: string;
  /** Dark gradient end colour for the completion hero banner. */
  gradientTo?: string;
}

function shuffleTokens(tokens: string[]) {
  return shuffle(tokens.map((token, index) => ({ id: `${index}-${token}`, token })));
}

/**
 * Builds the four options of a multiple-choice question. Up to two of the
 * answer's synonyms lead the distractor list, and the remaining slots are drawn
 * from the whole word bank instead of this round's 20 questions. Replaying a
 * game therefore never shows the exact same answer set to eliminate from.
 */
function makeChoices(
  answer: string,
  bank: string[],
  synonyms: string[] = [],
  count = 4
) {
  const seen = new Set<string>([answer]);
  const distractors: string[] = [];
  const limit = Math.max(0, count - 1);

  // Close synonyms make the question harder without turning every wrong option
  // into a second correct answer.
  for (const synonym of shuffle(synonyms)) {
    if (distractors.length >= Math.min(2, limit)) break;
    const value = synonym.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    distractors.push(value);
  }

  for (const candidate of shuffle(bank)) {
    if (distractors.length >= limit) break;
    const value = candidate.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    distractors.push(value);
  }

  return shuffle([answer, ...distractors]);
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
      // A confirmation dialog owns the keyboard while it is open.
      if (
        document.querySelector(
          '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'
        )
      )
        return;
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
      if (correct) {
        tally.current.correct += 1;
        playSfx("correct");
      } else {
        tally.current.wrong += 1;
        playSfx("incorrect");
      }
      logPractice(correct);
    },
    [logPractice]
  );

  /**
   * Reports the round. `completed` says the game reached its own summary
   * screen: only a finished round may count as a perfect run or a played
   * round, so leaving halfway can never earn a 100% plate.
   */
  const finish = useCallback(
    (completed = false, overrideScore?: { correct: number; wrong: number }) => {
      if (reported.current) return;
      const finalScore = overrideScore ?? tally.current;
      const { correct, wrong } = finalScore;
      if (correct + wrong <= 0) return;
      reported.current = true;
      latest.current.reportGameSession(latest.current.mode, correct, wrong, completed);
    },
    []
  );

  const restart = useCallback(() => {
    tally.current = { correct: 0, wrong: 0 };
    reported.current = false;
  }, []);

  // Leaving mid-round still reports the answers that were actually played.
  useEffect(() => () => finish(false), [finish]);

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
  const { t } = useSettings();
  /** The header owns the exit confirmation, so every game gets it for free. */
  const [exitConfirm, setExitConfirm] = useState(false);
  return (
    <>
      <div className="sticky top-0 z-30 -mx-3 mb-4 flex items-center justify-between gap-3 rounded-b-2xl bg-cream/90 px-3 py-2 backdrop-blur-md sm:static sm:mx-0 sm:mb-4 sm:rounded-none sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setExitConfirm(true)}
            aria-label={t("common.back")}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper text-muted shadow-sm transition-colors hover:text-ink active:scale-95"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <p className="flex items-center gap-1.5 text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">
              {icon} {title}
            </p>
          </div>
        </div>
        {right}
      </div>

      <ConfirmDialog
        open={exitConfirm}
        title={t("games.exitTitle")}
        description={t("games.exitDesc")}
        primaryAction={{ label: t("common.continue"), onClick: () => setExitConfirm(false) }}
        secondaryAction={{
          label: t("common.exit"),
          onClick: () => {
            setExitConfirm(false);
            onExit();
          },
        }}
        onDismiss={() => setExitConfirm(false)}
      />
    </>
  );
}

function ScorePill({
  correct,
  wrong,
  current,
  total,
}: {
  correct: number;
  wrong: number;
  /** 1-based question number; the header reads "Câu x/y" beside the tally. */
  current?: number;
  total?: number;
}) {
  const { t } = useSettings();
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs font-extrabold">
      <span className="rounded-full bg-mint-soft px-2.5 py-1 text-[#178f86]">
        <Check size={11} className="mr-1 inline" /> {correct}
      </span>
      <span className="rounded-full bg-coral-soft px-2.5 py-1 text-[#d95736]">
        <X size={11} className="mr-1 inline" /> {wrong}
      </span>
      {typeof current === "number" && (
        <span className="rounded-full bg-cream px-2.5 py-1 text-muted">
          {t("games.question", { current, total: total ?? current })}
        </span>
      )}
    </div>
  );
}

function GameComplete({
  title,
  score,
  total,
  onReplay,
  onExit,
  subtitle,
  gameCategory,
  missedWords = [],
  gameReviewItems,
}: {
  title: string;
  score: number;
  total: number;
  onReplay: () => void;
  onExit: () => void;
  emoji?: string;
  thumbSvg?: string;
  gradientFrom?: string;
  gradientTo?: string;
  rankBadge?: {
    label: string;
    tone?: "gold" | "mint" | "sky" | "coral";
  };
  subtitle?: string;
  movesStats?: {
    moves: number;
    rankLabel: string;
    tone?: "gold" | "mint" | "sky" | "coral";
    targetHint?: string;
  };
  gameCategory?: string;
  missedWords?: Array<Word | string>;
  gameReviewItems?: GameQuestionReviewItem[];
}) {
  const pct = total ? Math.round((score / total) * 100) : 100;
  const isGood = pct >= 70;

  const displayCategory = gameCategory || (title ? title.toUpperCase() : "GHÉP TỪ 02");

  return (
    <CompletionScreen
      type="game"
      categoryLabel={displayCategory}
      breadcrumbText={title || "Trò chơi"}
      score={score}
      total={total || 10}
      accuracy={pct}
      targetPct={80}
      missedWords={missedWords}
      gameReviewItems={gameReviewItems}
      subtitle={subtitle}
      onPrimaryAction={() => {
        playSfx("button");
        onReplay();
      }}
      primaryActionLabel={
        isGood
          ? "Chơi vòng tiếp theo"
          : missedWords.length > 0
          ? `Ôn lại ${missedWords.length} từ chưa nhớ`
          : "Thử lại trò chơi"
      }
      onSecondaryAction={() => {
        playSfx("button");
        onExit();
      }}
      secondaryActionLabel={isGood || (gameReviewItems && gameReviewItems.length > 0) ? "Xem lại kết quả" : undefined}
      onExit={() => {
        playSfx("button");
        onExit();
      }}
      exitLabel="Về danh sách trò chơi"
    />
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

export function MemoryGame({ words, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t, settings } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [cards, setCards] = useState<MemoryCard[]>(() => buildMemoryCards(pool));
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [moves, setMoves] = useState(0);
  const [, setMisses] = useState(0);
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

  // The launcher redraws the words on replay; fall back to the local reset when
  // the game is rendered on its own.
  const replay = onReplay ?? reset;

  const complete = cards.length > 0 && matched.length === cards.length / 2;

  const rankInfo = useMemo(() => {
    // 6 cặp từ:
    // Tốt: <= 12 lượt (100% ở thành tựu)
    // Khá: 13 - 18 lượt (90%)
    // Đạt: 19 - 24 lượt (80% ở thành tựu)
    // Không đạt: > 24 lượt
    if (moves <= 12) {
      return {
        rank: "excellent" as const,
        label: t("games.rankExcellent"),
        tone: "gold" as const,
        score: 10,
        total: 10,
        pct: 100,
        overrideScore: { correct: 10, wrong: 0 },
      };
    }
    if (moves <= 18) {
      return {
        rank: "good" as const,
        label: t("games.rankGood"),
        tone: "mint" as const,
        score: 9,
        total: 10,
        pct: 90,
        overrideScore: { correct: 9, wrong: 1 },
      };
    }
    if (moves <= 24) {
      return {
        rank: "fair" as const,
        label: t("games.rankFair"),
        tone: "sky" as const,
        score: 8,
        total: 10,
        pct: 80,
        overrideScore: { correct: 8, wrong: 2 },
      };
    }
    return {
      rank: "poor" as const,
      label: t("games.rankPoor"),
      tone: "coral" as const,
      score: 5,
      total: 10,
      pct: 50,
      overrideScore: { correct: 5, wrong: 5 },
    };
  }, [moves, t]);

  useEffect(() => {
    if (complete) finish(true, rankInfo.overrideScore);
  }, [complete, finish, rankInfo]);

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
    const gameReviewItems: GameQuestionReviewItem[] = pool.map((w) => ({
      id: w.id,
      promptType: "text",
      promptText: w.word,
      audioWord: w.word,
      audioUs: w.audioUs,
      audioUk: w.audioUk,
      userAnswer: w.meaning,
      correctAnswer: w.meaning,
      isCorrect: true,
      meaning: w.meaning,
    }));

    return (
      <GameComplete
        title={t("games.memoryDone")}
        score={rankInfo.score}
        total={rankInfo.total}
        subtitle={`${t("games.memoryMovesNote", { moves })} · ${rankInfo.label}`}
        rankBadge={{ label: rankInfo.label, tone: rankInfo.tone }}
        movesStats={{
          moves,
          rankLabel: rankInfo.label,
          tone: rankInfo.tone,
          targetHint: t("games.memoryTargetHint"),
        }}
        onReplay={replay}
        onExit={onExit}
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={gameReviewItems}
      />
    );
  }

  return (
    <div>
      <GameHeader
        title={t("games.memory")}
        icon={<MousePointerClick size={13} />}
        onExit={onExit}
        right={
          <span className="flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1 font-mono text-xs font-black text-ink shadow-sm">
            {t("games.movesCount", { count: moves })}
          </span>
        }
      />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-1 text-xs font-bold text-muted">
        <span className="text-2xs font-extrabold text-primary">{t("games.memoryTargetHint")}</span>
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
                "flex min-h-24 items-center justify-center rounded-2xl border-2 p-2 text-center text-sm font-extrabold transition-all duration-300",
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

export function ScrambleGame({ words, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useMemo(
    () => words.filter((word) => /^[a-zA-Z-]+$/.test(word.word) && word.word.length >= 3 && word.word.length <= 14),
    [words]
  );
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [status, setStatus] = useState<"idle" | "correct" | "wrong">("idle");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [removing, setRemoving] = useState<number | null>(null);
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);

  const current = pool.length ? pool[round] ?? null : null;
  const letters = useMemo(
    () => (current ? shuffle(current.word.split("").map((char, index) => ({ id: `${index}-${char}`, char }))) : []),
    [current]
  );

  const next = () => {
    setPicked([]);
    setStatus("idle");
    setRemoving(null);
    if (round + 1 >= pool.length) setDone(true);
    else setRound((value) => value + 1);
  };

  const restartRound = () => {
    beginRound();
    setRound(0);
    setDone(false);
    setPicked([]);
    setStatus("idle");
    setScore({ correct: 0, wrong: 0 });
    setReviewItems([]);
    setRemoving(null);
  };

  const replay = onReplay ?? restartRound;

  const check = useCallback(
    (selection: number[]) => {
      if (!current) return;
      const attempt = selection.map((index) => letters[index].char).join("");
      const correct = normalizeAnswer(attempt) === normalizeAnswer(current.word);
      setStatus(correct ? "correct" : "wrong");
      setScore((value) => ({
        correct: value.correct + (correct ? 1 : 0),
        wrong: value.wrong + (correct ? 0 : 1),
      }));
      setReviewItems((prev) => [
        ...prev,
        {
          id: `${current.id}-${round}`,
          promptType: "text",
          promptText: `Ghép chữ cái (${current.meaning})`,
          audioWord: current.word,
          audioUs: current.audioUs,
          audioUk: current.audioUk,
          userAnswer: attempt,
          correctAnswer: current.word,
          isCorrect: correct,
          meaning: current.meaning,
          // The prompt is already the meaning, so do not repeat it in review.
          showMeaning: false,
        },
      ]);
      record(correct);
      // The answer reveal always says the word — right or wrong.
      pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk, preferTts: true });
    },
    [current, letters, record, round]
  );

  const pick = (index: number) => {
    if (status !== "idle" || picked.includes(index) || removing !== null) return;
    const nextPicked = [...picked, index];
    setPicked(nextPicked);
    if (current && nextPicked.length === current.word.length) check(nextPicked);
  };

  // Tapping a filled slot lifts the letter back out with a short animation.
  const removeAt = (position: number) => {
    if (status !== "idle" || removing !== null) return;
    setRemoving(position);
    window.setTimeout(() => {
      setPicked((value) => value.filter((_, index) => index !== position));
      setRemoving(null);
    }, 160);
  };

  useNextOnEnter(status !== "idle", next);

  useEffect(() => {
    if (done) finish(true);
  }, [done, finish]);

  if (done) {
    return (
      <GameComplete
        title={t("games.sessionComplete")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="🧩"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
      />
    );
  }

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.scramble")}
        icon={<Keyboard size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} current={round + 1} total={pool.length} />}
      />
      <Card className="p-5 text-center sm:p-7">
        <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("games.definition")}</p>
        <p className="mt-1.5 text-xl font-extrabold leading-snug text-ink sm:text-2xl">{current.meaning}</p>
        <WordImage
          word={current}
          onlyWordImage
          className="mx-auto mt-3 h-32 w-48 max-w-full rounded-2xl shadow-sm sm:h-36 sm:w-56"
        />
        <p className="mt-2 text-xs font-semibold text-muted">{t("games.pickLetters")}</p>
        <div className="mt-3 flex min-h-14 flex-wrap items-center justify-center gap-1.5">
          {Array.from({ length: current.word.length }).map((_, index) => {
            const letter = picked[index] !== undefined ? letters[picked[index]] : null;
            return letter ? (
              <button
                key={`${letter.id}-${index}`}
                type="button"
                onClick={() => removeAt(index)}
                disabled={status !== "idle"}
                className={cn(
                  "flex h-11 w-9 items-center justify-center rounded-xl border-2 border-primary bg-primary-soft font-display text-xl font-extrabold uppercase text-primary transition-colors",
                  removing === index ? "animate-letter-out" : "animate-letter-in"
                )}
              >
                {letter.char}
              </button>
            ) : (
              <span
                key={index}
                className="flex h-11 w-9 items-center justify-center rounded-xl border-2 border-dashed border-line bg-cream text-transparent"
              >
                •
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

        {/* Before answering there is no "next": the round only moves on once the
            word is complete, so every question is counted exactly once. */}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
          {status === "idle" && picked.length > 0 && (
            <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => setPicked([])}>
              <RotateCcw size={14} /> {t("games.clear")}
            </Button>
          )}
          {status !== "idle" && (
            <Button size="sm" className="w-full sm:w-auto" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          )}
        </div>

        {status === "correct" && (
          <p className="mt-3 text-base font-extrabold text-[#178f86]">
            <CheckCircle2 size={15} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {status === "wrong" && (
          <div className="mt-3 space-y-1">
            <p className="text-lg font-extrabold text-[#d95736]">{t("games.correctWord", { word: current.word })}</p>
            <p className="text-sm font-semibold text-muted">{current.meaning}</p>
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

export function SentenceGame({ words, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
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
  const [done, setDone] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [status, setStatus] = useState<"idle" | "correct" | "wrong">("idle");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [removing, setRemoving] = useState<number | null>(null);
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);

  const current = queue[index] ?? null;
  const tokens = useMemo(() => (current ? shuffleTokens(current.example.trim().split(/\s+/)) : []), [current]);
  const answer = current ? current.example.trim().split(/\s+/).join(" ") : "";

  const clear = () => {
    setPicked([]);
    setStatus("idle");
    setRemoving(null);
  };

  const restart = () => {
    beginRound();
    setQueue(pool);
    setIndex(0);
    setDone(false);
    setScore({ correct: 0, wrong: 0 });
    setReviewItems([]);
    clear();
  };

  const replay = onReplay ?? restart;

  const next = () => {
    clear();
    if (index + 1 < queue.length) setIndex(index + 1);
    else setDone(true);
  };

  useNextOnEnter(status !== "idle", next);

  const check = (selection: number[]) => {
    const attempt = selection.map((position) => tokens[position].token).join(" ");
    const correct = normalizeAnswer(attempt) === normalizeAnswer(answer);
    setStatus(correct ? "correct" : "wrong");
    setScore((value) => ({
      correct: value.correct + (correct ? 1 : 0),
      wrong: value.wrong + (correct ? 0 : 1),
    }));
    if (current) {
      setReviewItems((prev) => [
        ...prev,
        {
          id: `${current.id}-${index}`,
          promptType: "text",
          promptText: `Sắp xếp câu chứa từ: "${current.word}"`,
          audioWord: current.word,
          audioUs: current.audioUs,
          audioUk: current.audioUk,
          userAnswer: attempt,
          correctAnswer: answer,
          isCorrect: correct,
          meaning: current.meaning,
        },
      ]);
    }
    // One answer, one count: a wrong sentence is never replayed in this round.
    record(correct);
    if (current) {
      pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk, preferTts: true });
    }
  };

  const pick = (position: number) => {
    if (status !== "idle" || picked.includes(position) || removing !== null) return;
    const nextPicked = [...picked, position];
    setPicked(nextPicked);
    if (nextPicked.length === tokens.length) check(nextPicked);
  };

  // Tapping a placed word lifts it back to the tray with a short animation.
  const removeAt = (position: number) => {
    if (status !== "idle" || removing !== null) return;
    setRemoving(position);
    window.setTimeout(() => {
      setPicked((value) => value.filter((_, item) => item !== position));
      setRemoving(null);
    }, 160);
  };

  useEffect(() => {
    if (done) finish(true);
  }, [done, finish]);

  if (done) {
    return (
      <GameComplete
        title={t("games.sessionComplete")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="🧱"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
      />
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
        right={<ScorePill correct={score.correct} wrong={score.wrong} current={index + 1} total={queue.length} />}
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="primary">{current.word}</Badge>
          <span className="text-xs font-bold text-muted">{t("games.wordsAvailable", { count: tokens.length })}</span>
        </div>

        {/* The Vietnamese meaning is the prompt: read it first, then build. */}
        {language === "vi" && current.exampleTranslation && (
          <p className="mt-4 rounded-2xl bg-primary-soft/60 px-4 py-3 text-base font-bold leading-relaxed text-ink sm:text-lg">
            {current.exampleTranslation}
          </p>
        )}
        <WordImage
          word={current}
          onlyWordImage
          className="mx-auto mt-3 h-28 w-44 max-w-full rounded-2xl shadow-sm sm:h-32 sm:w-52"
        />

        <div
          className={cn(
            "mt-4 min-h-20 rounded-2xl border-2 border-dashed border-line bg-cream/60 p-3",
            status === "wrong" && "animate-shake border-coral"
          )}
        >
          {picked.length ? (
            <div className="flex flex-wrap gap-1.5">
              {picked.map((position, order) => (
                <button
                  key={`${tokens[position].id}-${order}`}
                  type="button"
                  onClick={() => removeAt(order)}
                  disabled={status !== "idle"}
                  className={cn(
                    "rounded-xl border border-primary/20 bg-primary-soft px-2.5 py-1.5 text-sm font-bold text-primary transition-colors",
                    removing === order ? "animate-letter-out" : "animate-letter-in"
                  )}
                >
                  {tokens[position].token}
                </button>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs font-semibold text-muted">{t("games.tapInOrder")}</p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {tokens.map((token, position) => {
            const used = picked.includes(position);
            return (
              <button
                key={token.id}
                onClick={() => pick(position)}
                disabled={used || status !== "idle"}
                className={cn(
                  "rounded-xl border px-2.5 py-2 text-sm font-bold transition-all",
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

        {/* No "next" before the sentence is answered. */}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          {status === "idle" && picked.length > 0 && (
            <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={clear}>
              <RotateCcw size={14} /> {t("games.clear")}
            </Button>
          )}
          {status !== "idle" && (
            <Button size="sm" className="w-full sm:w-auto" onClick={next}>
              {t("games.nextSentence")} <ArrowRight size={14} />
            </Button>
          )}
        </div>

        {status === "correct" && (
          <p className="mt-3 text-base font-extrabold text-[#178f86]">
            <CheckCircle2 size={16} className="mr-1 inline" /> {t("games.correctExclaim")} “{answer}”
          </p>
        )}
        {status === "wrong" && (
          <div className="mt-3 rounded-2xl bg-coral-soft/60 px-3 py-2.5">
            <p className="text-base font-extrabold text-[#d95736]">{t("games.wrongOrder")}</p>
            <p className="mt-1 text-lg font-semibold italic text-ink">“{answer}”</p>
            <SpeakButton text={answer} label={t("games.replaySentence")} className="mt-2" />
          </div>
        )}
      </Card>
    </div>
  );
}

/* -------------------------------- Listening -------------------------------- */

export function ListeningGame({ words, distractorWords, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);

  const current = pool.length ? pool[round] ?? null : null;
  const bank = useMemo(
    () => (distractorWords ?? words).map((word) => word.word),
    [distractorWords, words]
  );
  const options = useMemo(
    () => (current ? makeChoices(current.word, bank, current.synonyms) : []),
    [current, bank]
  );

  // Read the word the moment the round appears — no waiting on the audio file.
  useEffect(() => {
    if (!current) return;
    pronounceWord(current.word, {
      audioUs: current.audioUs,
      audioUk: current.audioUk,
      preferTts: true,
    });
  }, [current]);

  const next = () => {
    setSelected("");
    setResult("");
    if (round + 1 >= pool.length) setDone(true);
    else setRound((value) => value + 1);
  };

  const restartRound = () => {
    beginRound();
    setRound(0);
    setDone(false);
    setSelected("");
    setResult("");
    setScore({ correct: 0, wrong: 0 });
    setReviewItems([]);
  };

  const replay = onReplay ?? restartRound;

  const choose = (option: string) => {
    if (!current || result) return;
    const correct = option === current.word;
    setSelected(option);
    setResult(correct ? "correct" : "wrong");
    setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
    setReviewItems((prev) => [
      ...prev,
      {
        id: `${current.id}-${round}`,
        promptType: "audio",
        audioWord: current.word,
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        userAnswer: option,
        correctAnswer: current.word,
        isCorrect: correct,
        meaning: current.meaning,
      },
    ]);
    record(correct);
    pronounceWord(current.word, {
      audioUs: current.audioUs,
      audioUk: current.audioUk,
      preferTts: true,
    });
  };

  useNextOnEnter(Boolean(result), next);

  useEffect(() => {
    if (done) finish(true);
  }, [done, finish]);

  if (done) {
    return (
      <GameComplete
        title={t("games.sessionComplete")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="🎧"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
      />
    );
  }

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.listening")}
        icon={<Ear size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} current={round + 1} total={pool.length} />}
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
                  "flex min-h-12 items-center justify-center rounded-2xl border-2 px-3 text-base font-extrabold transition-all",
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

        {result && (
          <div className="mt-4 rounded-2xl bg-cream/80 px-3 py-2.5">
            <p className={cn("text-lg font-extrabold", result === "correct" ? "text-[#178f86]" : "text-[#d95736]")}>
              {current.word}
            </p>
            <p className="mt-0.5 text-base font-semibold text-ink">{current.meaning}</p>
            <WordImage
              word={current}
              onlyWordImage
              className="mx-auto mt-2.5 h-28 w-44 max-w-full rounded-xl shadow-sm sm:h-32 sm:w-48"
            />
          </div>
        )}
        {result && (
          <div className="mt-4 flex justify-center">
            <Button size="sm" className="w-full sm:w-auto" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- Fill ----------------------------------- */

export function FillGame({ words, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t, language } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useMemo(
    () => words.filter((word) => word.example && new RegExp(escapeRegExp(word.word), "i").test(word.example)),
    [words]
  );
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);
  const [value, setValue] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const current = pool.length ? pool[round] ?? null : null;
  const blanked = useMemo(() => {
    if (!current) return "";
    return current.example.replace(new RegExp(escapeRegExp(current.word), "i"), "_____");
  }, [current]);

  useEffect(() => {
    if (!done && !result && current) {
      inputRef.current?.focus();
    }
  }, [round, done, result, current]);

  const next = () => {
    setValue("");
    setResult("");
    if (round + 1 >= pool.length) setDone(true);
    else setRound((prev) => prev + 1);
  };

  const restartRound = () => {
    beginRound();
    setRound(0);
    setDone(false);
    setValue("");
    setResult("");
    setScore({ correct: 0, wrong: 0 });
    setReviewItems([]);
  };

  const replay = onReplay ?? restartRound;

  const submit = () => {
    if (!current || result) return;
    const attempt = value.trim();
    if (!attempt) return;
    const correct = isAnswerCorrect(attempt, current.word);
    setResult(correct ? "correct" : "wrong");
    setScore((prev) => ({ correct: prev.correct + (correct ? 1 : 0), wrong: prev.wrong + (correct ? 0 : 1) }));
    setReviewItems((prev) => [
      ...prev,
      {
        id: `${current.id}-${round}`,
        promptType: "text",
        promptText: blanked,
        audioWord: current.word,
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        userAnswer: attempt,
        correctAnswer: current.word,
        isCorrect: correct,
        meaning: current.meaning,
      },
    ]);
    record(correct);
    // Audio feedback for the completed sentence.
    pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk });
  };

  useNextOnEnter(Boolean(result), next);

  useEffect(() => {
    if (done) finish(true);
  }, [done, finish]);

  if (done) {
    return (
      <GameComplete
        title={t("games.sessionComplete")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="✏️"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
      />
    );
  }

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreSentences")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.fill")}
        icon={<Keyboard size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} current={round + 1} total={pool.length} />}
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="primary">{posLabel(current, t, language)}</Badge>
            </div>
            <p className="mt-3 text-lg font-extrabold leading-snug text-ink sm:text-xl">{current.meaning}</p>
            <p className="mt-3 text-lg font-bold leading-relaxed text-ink sm:text-xl">“{blanked}”</p>
            {language === "vi" && current.exampleTranslation && (
              <p className="mt-1 text-sm font-medium text-muted">{current.exampleTranslation}</p>
            )}
          </div>
          <WordImage
            word={current}
            onlyWordImage
            className="h-28 w-44 shrink-0 rounded-2xl shadow-sm sm:h-32 sm:w-48"
          />
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={Boolean(result)}
            placeholder={t("games.fillPlaceholder")}
            aria-label={t("games.fillPlaceholder")}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className={cn(
              "h-12 w-full flex-1 rounded-2xl border-2 px-4 text-base font-extrabold outline-none transition-all",
              result === "correct"
                ? "border-mint bg-mint-soft text-[#0f766e]"
                : result === "wrong"
                  ? "animate-shake border-coral bg-coral-soft text-[#b4442a]"
                  : "border-line bg-paper text-ink placeholder:font-semibold placeholder:text-muted/60 focus:border-primary/50 focus:ring-4 focus:ring-primary/10"
            )}
          />
          {!result && (
            <Button type="submit" size="lg" className="w-full shrink-0 sm:w-auto" disabled={!value.trim()}>
              <Check size={16} /> {t("games.check")}
            </Button>
          )}
        </form>

        {result === "correct" && (
          <p className="mt-3 text-base font-extrabold text-[#178f86]">
            <CheckCircle2 size={15} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <p className="mt-3 text-lg font-extrabold text-[#d95736]">
            {t("games.correctAnswer", { answer: current.word })}
          </p>
        )}
        {result && (
          <div className="mt-3 flex flex-col items-center gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
            <SpeakButton text={current.example} label={t("games.replaySentence")} />
            <Button size="sm" className="w-full sm:w-auto" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------- Speed ---------------------------------- */

export function SpeedGame({ words, distractorWords, onExit, onReplay, autoStart, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [flash, setFlash] = useState<"" | "correct" | "wrong">("");
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);

  const current = pool.length ? pool[round % pool.length] : null;
  const bank = useMemo(
    () => (distractorWords ?? words).map((word) => word.meaning),
    [distractorWords, words]
  );
  const options = useMemo(
    () => (current ? makeChoices(current.meaning, bank) : []),
    [current, bank]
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

  const start = useCallback(() => {
    beginRound();
    setRunning(true);
    setTimeLeft(60);
    setScore({ correct: 0, wrong: 0 });
    setRound(0);
    setFlash("");
    setReviewItems([]);
  }, [beginRound]);

  const replay = onReplay ?? start;

  // "Play again" already fetched a fresh set, so a timed game can jump straight
  // into the new round instead of showing the intro card once more.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || !pool.length) return;
    autoStarted.current = true;
    start();
  }, [autoStart, pool.length, start]);

  const choose = (option: string) => {
    if (!running || !current) return;
    const correct = option === current.meaning;
    setScore((value) => ({ correct: value.correct + (correct ? 1 : 0), wrong: value.wrong + (correct ? 0 : 1) }));
    setReviewItems((prev) => [
      ...prev,
      {
        id: `${current.id}-${round}`,
        promptType: "text",
        promptText: current.word,
        audioWord: current.word,
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        userAnswer: option,
        correctAnswer: current.meaning,
        isCorrect: correct,
        meaning: current.meaning,
      },
    ]);
    setFlash(correct ? "correct" : "wrong");
    record(correct);
    setRound((value) => value + 1);
    window.setTimeout(() => setFlash(""), 220);
  };

  const ended = !running && (timeLeft === 0 || score.correct + score.wrong > 0);

  useEffect(() => {
    if (ended) finish(true);
  }, [ended, finish]);

  if (ended) {
    return (
      <GameComplete
        title={t("games.timeUp")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="⚡"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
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
          <Button onClick={start} size="lg" className="mt-5 w-full sm:w-auto">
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
                className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-line bg-paper px-3 py-2 text-center text-base font-bold text-ink transition-all hover:border-primary hover:bg-primary-soft/50 active:scale-[0.98]"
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

export function SpellingGame({ words, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t, language } = useSettings();
  const { logSpelling } = useProgress();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  /** `queue` holds the words of the round that is being played right now. */
  const [queue, setQueue] = useState<Word[]>(pool);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(false);
  const [value, setValue] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);
  const [revealed, setRevealed] = useState<Record<number, string>>({});
  const [hintsUsed, setHintsUsed] = useState(0);

  const current = queue[index] ?? null;
  /** One hint per four characters, never fewer than one. */
  const maxHints = current ? Math.max(1, Math.floor(current.word.length / 4)) : 0;

  // Auto-read the word as soon as it appears, using the browser voice so it
  // starts immediately instead of waiting for the audio file to download.
  useEffect(() => {
    if (!current) return;
    pronounceWord(current.word, {
      audioUs: current.audioUs,
      audioUk: current.audioUk,
      preferTts: true,
    });
  }, [current]);

  const clearCard = () => {
    setValue("");
    setResult("");
    setRevealed({});
    setHintsUsed(0);
  };

  const restart = () => {
    beginRound();
    setQueue(pool);
    setIndex(0);
    setDone(false);
    setScore({ correct: 0, wrong: 0 });
    setReviewItems([]);
    clearCard();
  };

  const replay = onReplay ?? restart;

  const next = () => {
    clearCard();
    if (index + 1 < queue.length) setIndex(index + 1);
    else setDone(true);
  };

  // Enter only moves on after the answer is on screen; it never skips a word.
  useNextOnEnter(Boolean(result), next);

  const submit = () => {
    if (!current || result) return;
    const attempt = value.trim();
    if (!attempt) return;
    const correct = isAnswerCorrect(attempt, current.word);
    setResult(correct ? "correct" : "wrong");
    setScore((previous) => ({
      correct: previous.correct + (correct ? 1 : 0),
      wrong: previous.wrong + (correct ? 0 : 1),
    }));
    setReviewItems((prev) => [
      ...prev,
      {
        id: `${current.id}-${index}`,
        promptType: "audio",
        promptText: current.meaning,
        audioWord: current.word,
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        userAnswer: attempt,
        correctAnswer: current.word,
        isCorrect: correct,
        meaning: current.meaning,
        // The prompt is already the meaning, so do not repeat it in review.
        showMeaning: false,
      },
    ]);
    record(correct);
    logSpelling(correct);
  };

  const targetLetters = useMemo(
    () => (current ? sanitizeSpellingInput(current.word) : ""),
    [current]
  );

  const revealHint = () => {
    if (!current || result || hintsUsed >= maxHints) return;
    // Reveal a random hidden position, so repeated hints open different
    // letters instead of always starting at the front of the word.
    const open = Array.from({ length: targetLetters.length }, (_, index) => index).filter(
      (index) => !revealed[index]
    );
    if (!open.length) return;
    const pick = open[Math.floor(Math.random() * open.length)];
    setRevealed((previous) => ({ ...previous, [pick]: targetLetters[pick] }));
    setHintsUsed((previous) => previous + 1);
  };

  useEffect(() => {
    if (done) finish(true);
  }, [done, finish]);

  if (done) {
    return (
      <GameComplete
        title={t("games.sessionComplete")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="✍️"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
      />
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
        right={<ScorePill correct={score.correct} wrong={score.wrong} current={index + 1} total={queue.length} />}
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk, preferTts: true })}
            // Keep the caret in the spelling boxes while the clip plays.
            onMouseDown={(event) => event.preventDefault()}
            aria-label={t("games.tapToHear")}
            className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-white shadow-[0_14px_28px_-16px_rgba(108,76,241,0.9)] transition-transform hover:scale-105 active:scale-95"
          >
            <Volume2 size={26} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("games.listenSpell")}</p>
            <p className="mt-1 font-display text-xl font-extrabold text-ink">
              {t("games.spellCharCount", { count: targetLetters.length })}
            </p>
            <p className="text-xs font-bold text-muted">{t("games.tapToHear")}</p>
          </div>
          <Badge tone="neutral">{posLabel(current, t, language)}</Badge>
        </div>

        <div className="mt-6">
          <CharInput
            value={value}
            onChange={(next) => setValue(sanitizeSpellingInput(next))}
            pattern={current.word}
            length={targetLetters.length}
            disabled={Boolean(result)}
            state={result || "idle"}
            revealed={revealed}
            autoFocus
            focusKey={`${index}-${current.word}`}
            label={t("learn.typeHere")}
            onSubmit={() => {
              if (result) next();
              else submit();
            }}
          />
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center">
          {!result && (
            <>
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                onClick={revealHint}
                onMouseDown={(event) => event.preventDefault()}
                disabled={hintsUsed >= maxHints}
              >
                <Lightbulb size={16} /> {t("games.hint")}
              </Button>
              <span className="rounded-xl bg-cream px-3 py-2 text-center text-xs font-extrabold text-muted">
                {t("games.hintsLeft", { count: Math.max(0, maxHints - hintsUsed) })}
              </span>
            </>
          )}
          {!result ? (
            <Button className="w-full sm:w-auto" onClick={submit} disabled={!value.trim()}>
              <Check size={16} /> {t("games.check")}
            </Button>
          ) : (
            <Button onClick={next} size="lg" className="w-full sm:w-auto">
              {t("games.nextWord")} <ArrowRight size={16} />
            </Button>
          )}
        </div>

        {result === "correct" && (
          <p className="mt-4 text-center text-lg font-extrabold text-[#178f86]">
            <CheckCircle2 size={18} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <div className="mt-4 space-y-1 rounded-2xl bg-coral-soft/60 px-4 py-3 text-center">
            <p className="text-sm font-bold text-[#d95736]">
              {t("games.yourAnswer", { answer: value || "—" })}
            </p>
            <p className="font-display text-2xl font-extrabold text-ink">
              {t("games.correctWord", { word: current.word })}
            </p>
            <p className="text-base font-semibold text-muted">{current.meaning}</p>
            <WordImage
              word={current}
              onlyWordImage
              className="mx-auto mt-2.5 h-28 w-44 max-w-full rounded-xl shadow-sm sm:h-32 sm:w-48"
            />
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => pronounceWord(current.word, { audioUs: current.audioUs, audioUk: current.audioUk, preferTts: true })}
                onMouseDown={(event) => event.preventDefault()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-2 text-sm font-extrabold text-sky-600 hover:bg-sky-100"
              >
                <Volume2 size={16} /> {t("games.replayWord")}
              </button>
            </div>
          </div>
        )}
        {result === "correct" && (
          <>
            {current.meaning && (
              <p className="mt-3 text-center text-base font-semibold text-muted">{current.meaning}</p>
            )}
            <WordImage
              word={current}
              onlyWordImage
              className="mx-auto mt-3 h-28 w-44 max-w-full rounded-xl shadow-sm sm:h-32 sm:w-48"
            />
          </>
        )}
      </Card>
    </div>
  );
}

/* --------------------------------- Choice ---------------------------------- */

export function ChoiceGame({ words, distractorWords, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useQuestionPool(words);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);

  const current = pool.length ? pool[round] ?? null : null;
  const bank = useMemo(
    () => (distractorWords ?? words).map((word) => word.meaning),
    [distractorWords, words]
  );
  const options = useMemo(
    () => (current ? makeChoices(current.meaning, bank) : []),
    [current, bank]
  );

  // Read the word as soon as the game/round opens.
  useEffect(() => {
    if (!current) return;
    pronounceWord(current.word, {
      audioUs: current.audioUs,
      audioUk: current.audioUk,
      preferTts: true,
    });
  }, [current]);

  const next = () => {
    setSelected("");
    setResult("");
    if (round + 1 >= pool.length) setDone(true);
    else setRound((previous) => previous + 1);
  };

  const restartRound = () => {
    beginRound();
    setRound(0);
    setDone(false);
    setSelected("");
    setResult("");
    setScore({ correct: 0, wrong: 0 });
    setReviewItems([]);
  };

  const replay = onReplay ?? restartRound;

  const choose = (option: string) => {
    if (!current || result) return;
    const correct = option === current.meaning;
    setSelected(option);
    setResult(correct ? "correct" : "wrong");
    setScore((previous) => ({
      correct: previous.correct + (correct ? 1 : 0),
      wrong: previous.wrong + (correct ? 0 : 1),
    }));
    setReviewItems((prev) => [
      ...prev,
      {
        id: `${current.id}-${round}`,
        promptType: "text",
        promptText: current.word,
        audioWord: current.word,
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        userAnswer: option,
        correctAnswer: current.meaning,
        isCorrect: correct,
        meaning: current.meaning,
      },
    ]);
    record(correct);
    pronounceWord(current.word, {
      audioUs: current.audioUs,
      audioUk: current.audioUk,
      preferTts: true,
    });
  };

  useNextOnEnter(Boolean(result), next);

  useEffect(() => {
    if (done) finish(true);
  }, [done, finish]);

  if (done) {
    return (
      <GameComplete
        title={t("games.sessionComplete")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="🧠"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
      />
    );
  }

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreWords")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.choice")}
        icon={<HelpCircle size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} current={round + 1} total={pool.length} />}
      />
      <Card className="p-5 sm:p-7">
        <p className="text-center text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("games.whichMeaning")}</p>
        <h2 className="mt-3 text-center font-display text-4xl font-extrabold text-ink">{current.word}</h2>
        <p className="mt-1 text-center font-mono text-sm font-bold text-muted">{current.phoneticUs || current.phoneticUk}</p>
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
                  "flex min-h-12 items-center justify-center rounded-2xl border-2 px-3 py-2 text-base font-extrabold transition-all",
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
          <p className="mt-3 text-center text-base font-extrabold text-[#178f86]">
            <CheckCircle2 size={15} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <p className="mt-3 text-center text-lg font-extrabold text-[#d95736]">
            {t("games.correctAnswer", { answer: current.meaning })}
          </p>
        )}
        {result && (
          <WordImage
            word={current}
            onlyWordImage
            className="mx-auto mt-3 h-28 w-44 max-w-full rounded-xl shadow-sm sm:h-32 sm:w-48"
          />
        )}
        {result && (
          <div className="mt-3 flex flex-col items-center gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
            <SpeakButton text={current.word} label={t("games.replayWord")} />
            <Button size="sm" className="w-full sm:w-auto" onClick={next}>
              {t("games.nextWord")} <ArrowRight size={14} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* --------------------------------- Context --------------------------------- */

export function ContextGame({ words, distractorWords, onExit, onReplay, mode, thumbSvg, gradientFrom, gradientTo }: GameProps) {
  const { t, language } = useSettings();
  const { record, finish, restart: beginRound } = useGameSession(mode);
  const pool = useMemo(
    () => words.filter((word) => word.example && new RegExp(escapeRegExp(word.word), "i").test(word.example)),
    [words]
  );
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<"" | "correct" | "wrong">("");
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [reviewItems, setReviewItems] = useState<GameQuestionReviewItem[]>([]);

  const current = pool.length ? pool[round] ?? null : null;
  const blanked = useMemo(() => {
    if (!current) return "";
    return current.example.replace(new RegExp(escapeRegExp(current.word), "i"), "_____");
  }, [current]);
  const bank = useMemo(() => {
    if (!current) return [];
    const source = distractorWords ?? words;
    // Same part of speech first, so the choices read like the gap they fill.
    const sameKind = source
      .filter((word) => word.partOfSpeech === current.partOfSpeech)
      .map((word) => word.word);
    return sameKind.length >= 4 ? sameKind : source.map((word) => word.word);
  }, [current, distractorWords, words]);
  const options = useMemo(
    () => (current ? makeChoices(current.word, bank, current.synonyms) : []),
    [current, bank]
  );

  const next = () => {
    setSelected("");
    setResult("");
    if (round + 1 >= pool.length) setDone(true);
    else setRound((previous) => previous + 1);
  };

  const restartRound = () => {
    beginRound();
    setRound(0);
    setDone(false);
    setSelected("");
    setResult("");
    setScore({ correct: 0, wrong: 0 });
    setReviewItems([]);
  };

  const replay = onReplay ?? restartRound;

  const choose = (option: string) => {
    if (!current || result) return;
    const correct = option === current.word;
    setSelected(option);
    setResult(correct ? "correct" : "wrong");
    setScore((previous) => ({
      correct: previous.correct + (correct ? 1 : 0),
      wrong: previous.wrong + (correct ? 0 : 1),
    }));
    setReviewItems((prev) => [
      ...prev,
      {
        id: `${current.id}-${round}`,
        promptType: "text",
        promptText: blanked,
        audioWord: current.word,
        audioUs: current.audioUs,
        audioUk: current.audioUk,
        userAnswer: option,
        correctAnswer: current.word,
        isCorrect: correct,
        meaning: current.meaning,
      },
    ]);
    record(correct);
    // Read the full example sentence out loud after the answer.
    pronounceWord(current.example, { preferTts: true });
  };

  useNextOnEnter(Boolean(result), next);

  useEffect(() => {
    if (done) finish(true);
  }, [done, finish]);

  if (done) {
    return (
      <GameComplete
        title={t("games.sessionComplete")}
        score={score.correct}
        total={score.correct + score.wrong}
        onReplay={replay}
        onExit={onExit}
        emoji="📖"
        thumbSvg={thumbSvg}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        gameReviewItems={reviewItems}
      />
    );
  }

  if (!current) {
    return <Card className="p-8 text-center text-sm font-bold text-muted">{t("games.needMoreSentences")}</Card>;
  }

  return (
    <div>
      <GameHeader
        title={t("games.context")}
        icon={<Quote size={13} />}
        onExit={onExit}
        right={<ScorePill correct={score.correct} wrong={score.wrong} current={round + 1} total={pool.length} />}
      />
      <Card className="p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="sky">{t("games.whichWordFits")}</Badge>
          <Badge tone="neutral">{posLabel(current, t, language)}</Badge>
        </div>
        <p className="mt-4 text-lg font-bold leading-relaxed text-ink sm:text-xl">“{blanked}”</p>
        {language === "vi" && current.exampleTranslation && (
          <p className="mt-1 text-sm font-medium text-muted">{current.exampleTranslation}</p>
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
                  "flex min-h-12 items-center justify-center rounded-2xl border-2 px-3 text-base font-extrabold transition-all",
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
          <p className="mt-3 text-base font-extrabold text-[#178f86]">
            <CheckCircle2 size={15} className="mr-1 inline" /> {t("games.correctExclaim")}
          </p>
        )}
        {result === "wrong" && (
          <p className="mt-3 text-lg font-extrabold text-[#d95736]">
            {t("games.correctAnswer", { answer: current.word })} · {current.meaning}
          </p>
        )}
        {result && (
          <WordImage
            word={current}
            onlyWordImage
            className="mx-auto mt-3 h-28 w-44 max-w-full rounded-xl shadow-sm sm:h-32 sm:w-48"
          />
        )}
        {result && (
          <div className="mt-3 flex flex-col items-center gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
            <SpeakButton text={current.example} label={t("games.replaySentence")} />
            <Button size="sm" className="w-full sm:w-auto" onClick={next}>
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
  const { t } = useSettings();
  return (
    <LoadingScreen
      title={t("games.loadingQuestions")}
      description={t("games.loadingQuestionsDesc")}
    />
  );
}
