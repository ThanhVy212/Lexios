"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  Brain,
  Ear,
  Gamepad2,
  HelpCircle,
  Keyboard,
  ListChecks,
  Quote,
  Shuffle,
  Sparkles,
  SpellCheck,
  Timer,
  Trophy,
} from "lucide-react";
import { useProgress, useSettings } from "@/components/providers";
import { Badge, Button, Card, Segmented, Select } from "@/components/ui";
import { GameGridSkeleton } from "@/components/skeletons";
import {
  ChoiceGame,
  ContextGame,
  FillGame,
  ListeningGame,
  MemoryGame,
  ScrambleGame,
  SentenceGame,
  SpeedGame,
  SpellingGame,
  type GameProps,
} from "@/components/games";
import { LEVEL_ORDER, TOPIC_KEYS, topicInfo, topicName } from "@/data/topics";
import { isDue } from "@/lib/schedule";
import type { Level } from "@/lib/types";
import { useFocusMode } from "@/lib/use-focus-mode";
import { useLocalizedWords } from "@/lib/use-meanings";
import { useWords } from "@/lib/use-words";

/** Every round is a fresh draw of 20 words from the learner's collection. */
const ROUND_SIZE = 20;
/** A wider random pool, so consecutive rounds do not repeat the same words. */
const RANDOM_POOL = 60;

type WordSource = "random" | "learned" | "due";

type GameId =
  | "memory"
  | "scramble"
  | "sentence"
  | "listening"
  | "fill"
  | "speed"
  | "spelling"
  | "choice"
  | "context";

const GAMES: Array<{
  id: GameId;
  titleKey: string;
  descKey: string;
  icon: typeof Brain;
  /** Preview artwork from `public/assets/images`. */
  thumb: string;
  soft: string;
  component: (props: GameProps) => React.JSX.Element;
}> = [
  {
    id: "spelling",
    titleKey: "games.spelling",
    descKey: "games.spellingDesc",
    icon: SpellCheck,
    thumb: "/assets/images/spelling-challenge-thumb.jpg",
    soft: "bg-primary-soft text-primary",
    component: SpellingGame,
  },
  {
    id: "memory",
    titleKey: "games.memory",
    descKey: "games.memoryDesc",
    icon: Brain,
    thumb: "/assets/images/matching-pair-thumb.avif",
    soft: "bg-primary-soft text-primary",
    component: MemoryGame,
  },
  {
    id: "choice",
    titleKey: "games.choice",
    descKey: "games.choiceDesc",
    icon: HelpCircle,
    thumb: "/assets/images/meaning-quiz-thumb.jpg",
    soft: "bg-coral-soft text-[#d95736]",
    component: ChoiceGame,
  },
  {
    id: "context",
    titleKey: "games.context",
    descKey: "games.contextDesc",
    icon: Quote,
    thumb: "/assets/images/context-choice-thumb.png",
    soft: "bg-sky-50 text-sky-600",
    component: ContextGame,
  },
  {
    id: "scramble",
    titleKey: "games.scramble",
    descKey: "games.scrambleDesc",
    icon: Keyboard,
    thumb: "/assets/images/word-scramble-thumb.webp",
    soft: "bg-sun-soft text-[#a67800]",
    component: ScrambleGame,
  },
  {
    id: "sentence",
    titleKey: "games.sentence",
    descKey: "games.sentenceDesc",
    icon: ListChecks,
    thumb: "/assets/images/sentence-builder-thumb.png",
    soft: "bg-mint-soft text-[#178f86]",
    component: SentenceGame,
  },
  {
    id: "listening",
    titleKey: "games.listening",
    descKey: "games.listeningDesc",
    icon: Ear,
    thumb: "/assets/images/listen-choose-thumb.jpg",
    soft: "bg-sky-50 text-sky-600",
    component: ListeningGame,
  },
  {
    id: "fill",
    titleKey: "games.fill",
    descKey: "games.fillDesc",
    icon: Sparkles,
    thumb: "/assets/images/fill-in-the-blank-thumb.png",
    soft: "bg-coral-soft text-[#d95736]",
    component: FillGame,
  },
  {
    id: "speed",
    titleKey: "games.speed",
    descKey: "games.speedDesc",
    icon: Timer,
    thumb: "/assets/images/speed-quiz-thumb.webp",
    soft: "bg-[#f3e8ff] text-[#9333ea]",
    component: SpeedGame,
  },
];

/**
 * Deterministic draw for one round: a small LCG shuffles a copy of the pool and
 * the first `size` words become the game's set. The same seed always yields the
 * same words (so re-renders are harmless), while a new seed redraws the round.
 */
function pickRound<T>(items: T[], size: number, seed: number) {
  if (items.length <= size) return items;
  const pool = [...items];
  let state = (seed * 2_654_435_761) % 2_147_483_647 || 1;
  for (let index = pool.length - 1; index > 0; index -= 1) {
    state = (state * 48_271) % 2_147_483_647;
    const swap = state % (index + 1);
    [pool[index], pool[swap]] = [pool[swap], pool[index]];
  }
  return pool.slice(0, size);
}

export default function GamesPage() {
  const { t, language, settings } = useSettings();
  const { progress } = useProgress();
  const [level, setLevel] = useState<Level | "all">("all");
  const [topic, setTopic] = useState("all");
  const [source, setSource] = useState<WordSource>("random");
  const [active, setActive] = useState<GameId | null>(null);
  // Bumped on every game start, so each round draws a different 20 words.
  const [roundSeed, setRoundSeed] = useState(1);

  const { words: fetched, loading, total } = useWords({
    level,
    topic,
    collection: settings.studyCollection,
    random: true,
    count: source === "random" ? RANDOM_POOL : 200,
    limit: 200,
  });

  const localized = useLocalizedWords(fetched, language);

  /** The words the source allows; the draw below cuts it down to one round. */
  const pool = useMemo(() => {
    if (source === "random") return localized;
    if (source === "learned") {
      return localized.filter((word) => progress.wordProgress[word.id]);
    }
    return localized.filter((word) => isDue(progress.wordProgress[word.id]));
  }, [localized, source, progress.wordProgress]);

  // Seeded so React can re-render freely: the same seed always yields the same
  // 20 words, and a new game start bumps it for a fresh, non-fixed set.
  const words = useMemo(() => pickRound(pool, ROUND_SIZE, roundSeed), [pool, roundSeed]);

  const startGame = (id: GameId) => {
    setRoundSeed((value) => value + 1);
    setActive(id);
  };

  const sourceOptions = useMemo(
    () => [
      { value: "random" as const, label: t("games.sourceRandom") },
      { value: "learned" as const, label: t("games.sourceLearned") },
      { value: "due" as const, label: t("games.sourceDue") },
    ],
    [t]
  );

  const topicOptions = useMemo(
    () => [
      { value: "all", label: `${t("common.topic")}: ${t("common.all")}` },
      ...TOPIC_KEYS.map((key) => ({
        value: key,
        label: topicName(key, language),
        icon: topicInfo(key).icon,
      })),
    ],
    [language, t]
  );

  const activeGame = GAMES.find((game) => game.id === active);

  // Playing a game takes over the phone screen; the launcher keeps the chrome.
  useFocusMode(Boolean(activeGame));

  if (activeGame) {
    const GameComponent = activeGame.component;
    return (
      <div className="mx-auto w-full max-w-3xl">
        {/* The artwork banner and the play panel share one rounded surface, so the
            thumbnail reads as the game's header instead of a floating extra card.
            On phones the chrome disappears and the game owns the viewport. */}
        <section className="overflow-hidden rounded-[30px] border border-line/70 bg-paper/70 shadow-card max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
          <div className="relative flex h-32 items-center justify-center overflow-hidden bg-cream p-3 sm:h-40 max-sm:hidden">
            {/* Blurred copy of the same art fills the frame, so no banner is
                letterboxed and the crisp artwork keeps its real proportions. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeGame.thumb}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl saturate-150"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeGame.thumb}
              alt={t(activeGame.titleKey)}
              className="relative max-h-full w-auto max-w-full rounded-2xl object-contain ring-1 ring-white/70 drop-shadow-[0_16px_28px_rgba(29,21,48,0.28)]"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-paper via-paper/55 to-transparent" />
          </div>
          <div className="px-3 pb-4 pt-2 sm:px-5 sm:pb-5">
            <GameComponent
              key={`${activeGame.id}-${words.length}-${words[0]?.id ?? ""}`}
              words={words}
              mode={activeGame.id}
              onExit={() => setActive(null)}
            />
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="primary">
            <Gamepad2 size={12} /> {t("nav.games")}
          </Badge>
          <Badge tone="mint">
            <Trophy size={12} /> {total.toLocaleString()} {t("common.words")}
          </Badge>
        </div>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("games.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("games.subtitle")}</p>
      </header>

      {/* `relative z-20` keeps the filter dropdown above the game cards. */}
      <Card className="relative z-20 space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
            <button
              onClick={() => setLevel("all")}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-2xs font-extrabold transition-colors ${level === "all" ? "bg-primary text-white" : "bg-cream text-muted hover:text-ink"}`}
            >
              {t("common.all")}
            </button>
            {LEVEL_ORDER.map((item) => (
              <button
                key={item}
                onClick={() => setLevel(item)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-2xs font-extrabold transition-colors ${level === item ? "bg-primary text-white" : "bg-cream text-muted hover:text-ink"}`}
              >
                {item}
              </button>
            ))}
          </div>
          <Select
            value={topic}
            options={topicOptions}
            onChange={setTopic}
            ariaLabel={t("common.topic")}
            size="sm"
            searchable
            searchPlaceholder={t("common.searchTopic")}
            emptyLabel={t("common.noResults")}
            className="w-full sm:w-60"
          />
        </div>

        <div className="border-t border-line/70 pt-4">
          <p className="mb-2 text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">
            {t("games.source")}
          </p>
          <Segmented options={sourceOptions} value={source} onChange={setSource} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream/70 px-3.5 py-2.5">
          <span className="text-xs font-extrabold text-muted">
            {t("games.poolSize", { count: words.length })}
          </span>
          <span className="text-xs font-bold text-muted">{t("games.roundNote", { count: ROUND_SIZE })}</span>
        </div>

        {!loading && words.length === 0 && (
          <div className="rounded-2xl bg-sun-soft px-4 py-3 text-sm font-bold leading-relaxed text-[#8a6200]">
            {t("games.sourceEmpty")}
          </div>
        )}
      </Card>

      {loading ? (
        <GameGridSkeleton count={6} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {GAMES.map((game) => {
            const Icon = game.icon;
            return (
              <Card key={game.id} className="group overflow-hidden p-0">
                {/* Phones get a compact row: thumb, text and a tap target. */}
                <div className="flex items-stretch sm:block">
                  <div className="relative h-auto w-24 shrink-0 overflow-hidden bg-cream sm:h-36 sm:w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={game.thumb}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <span className="absolute right-3 top-3 hidden rounded-full bg-[#1d1530]/55 px-2 py-0.5 text-2xs font-extrabold text-white backdrop-blur sm:block">
                      {t("games.wordsAvailable", { count: words.length })}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 p-3 sm:p-4">
                    <div className="flex items-center gap-2">
                      <span className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:flex ${game.soft}`}>
                        <Icon size={16} />
                      </span>
                      <h2 className="min-w-0 truncate font-display text-sm font-extrabold text-ink sm:text-base">{t(game.titleKey)}</h2>
                      <span className="ml-auto shrink-0 rounded-full bg-cream px-2 py-0.5 text-2xs font-extrabold text-muted sm:hidden">
                        {t("games.wordsAvailable", { count: words.length })}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs font-medium leading-relaxed text-muted sm:mt-2 sm:min-h-9">{t(game.descKey)}</p>
                    <Button onClick={() => startGame(game.id)} size="sm" className="mt-2 w-full sm:mt-3">
                      {t("games.play")} <ArrowRight size={14} />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Card className="flex flex-wrap items-center gap-3 bg-gradient-to-r from-primary-soft/60 to-sun-soft/60 p-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-paper text-primary">
          <Shuffle size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold text-ink">{t("games.tipTitle")}</p>
          <p className="text-xs font-medium text-muted">{t("games.tipDesc")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => startGame("speed")}>
          <Timer size={14} /> {t("games.sixty")}
        </Button>
      </Card>
    </div>
  );
}
