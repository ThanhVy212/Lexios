"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Brain,
  Check,
  Ear,
  Folder,
  Gamepad2,
  HelpCircle,
  Keyboard,
  ListChecks,
  PenTool,
  Quote,
  Shuffle,
  SpellCheck,
  Timer,
  Trophy,
} from "lucide-react";
import { useAuth, useSettings } from "@/components/providers";
import { Badge, Button, Card, Segmented, Select, Spinner } from "@/components/ui";
import { GameGridSkeleton } from "@/components/skeletons";
import {
  ChoiceGame,
  ContextGame,
  FillGame,
  GameLoading,
  ListeningGame,
  MemoryGame,
  ScrambleGame,
  SentenceGame,
  SpeedGame,
  SpellingGame,
  type GameProps,
} from "@/components/games";
import { LEVEL_ORDER, TOPIC_KEYS, topicInfo, topicName } from "@/data/topics";
import { fetchDecks, fetchWords } from "@/lib/api";
import type { CollectionScope, Level, UserDeck, Word } from "@/lib/types";
import { useFocusMode } from "@/lib/use-focus-mode";
import { cn } from "@/lib/utils";
import { wordsInLanguage } from "@/lib/word-meaning";

/** Every round is a fresh draw of 20 words from the learner's collection. */
const ROUND_SIZE = 20;
/**
 * A wide random pool: the round is drawn from it, and multiple-choice games
 * pull their distractors from the same pool, so choices are not limited to the
 * 20 questions. It is re-fetched for every new round.
 */
const RANDOM_POOL = 200;

/**
 * The exact level mix of a random 20-question round: 2×A1, 2×A2, 4×B1,
 * 6×B2, 4×C1 and 2×C2. The quotas add up to `ROUND_SIZE`.
 */
const RANDOM_LEVEL_QUOTAS: ReadonlyArray<readonly [Level, number]> = [
  ["A1", 2],
  ["A2", 2],
  ["B1", 4],
  ["B2", 6],
  ["C1", 4],
  ["C2", 2],
];

type WordSource = "random" | "learned" | "due" | "deck";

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
  /** SVG illustration from `public/assets/game-thumb`. */
  svgThumb: string;
  /** Fallback photo from `public/assets/images`. */
  thumb: string;
  /** Tailwind classes for the accent chip (icon bg + text). */
  soft: string;
  /** Dark gradient stop colours for the card banner (from SVG palette). */
  gradientFrom: string;
  gradientTo: string;
  /** Accent highlight colour matching the SVG illustration palette. */
  accentColor: string;
  categoryNumber: string;
  tagKey: string;
  component: (props: GameProps) => React.JSX.Element;
}> = [
  {
    id: "spelling",
    titleKey: "games.spelling",
    descKey: "games.spellingDesc",
    icon: SpellCheck,
    svgThumb: "/assets/game-thumb/spelling-challenge-thumb.svg",
    thumb: "/assets/images/spelling-challenge-thumb.jpg",
    soft: "bg-primary-soft text-primary",
    gradientFrom: "#11131F",
    gradientTo: "#2d1a6e",
    accentColor: "#B6A4F5",
    categoryNumber: "01",
    tagKey: "games.tagSpelling",
    component: SpellingGame,
  },
  {
    id: "memory",
    titleKey: "games.memory",
    descKey: "games.memoryDesc",
    icon: Brain,
    svgThumb: "/assets/game-thumb/matching-pair-thumb.svg",
    thumb: "/assets/images/matching-pair-thumb.avif",
    soft: "bg-primary-soft text-primary",
    gradientFrom: "#11131F",
    gradientTo: "#2d1a6e",
    accentColor: "#B6A4F5",
    categoryNumber: "02",
    tagKey: "games.tagMemory",
    component: MemoryGame,
  },
  {
    id: "choice",
    titleKey: "games.choice",
    descKey: "games.choiceDesc",
    icon: HelpCircle,
    svgThumb: "/assets/game-thumb/meaning-quiz-thumb.svg",
    thumb: "/assets/images/meaning-quiz-thumb.jpg",
    soft: "bg-coral-soft text-[#d95736]",
    gradientFrom: "#11131F",
    gradientTo: "#3d2600",
    accentColor: "#F4C64D",
    categoryNumber: "03",
    tagKey: "games.tagChoice",
    component: ChoiceGame,
  },
  {
    id: "context",
    titleKey: "games.context",
    descKey: "games.contextDesc",
    icon: Quote,
    svgThumb: "/assets/game-thumb/context-choice-thumb.svg",
    thumb: "/assets/images/context-choice-thumb.png",
    soft: "bg-sky-50 text-sky-600",
    gradientFrom: "#11131F",
    gradientTo: "#0d2d4a",
    accentColor: "#8BCFFF",
    categoryNumber: "04",
    tagKey: "games.tagContext",
    component: ContextGame,
  },
  {
    id: "scramble",
    titleKey: "games.scramble",
    descKey: "games.scrambleDesc",
    icon: Keyboard,
    svgThumb: "/assets/game-thumb/word-scamble-thumb.svg",
    thumb: "/assets/images/word-scramble-thumb.webp",
    soft: "bg-sun-soft text-[#a67800]",
    gradientFrom: "#11131F",
    gradientTo: "#3d1500",
    accentColor: "#F38F7D",
    categoryNumber: "05",
    tagKey: "games.tagScramble",
    component: ScrambleGame,
  },
  {
    id: "sentence",
    titleKey: "games.sentence",
    descKey: "games.sentenceDesc",
    icon: ListChecks,
    svgThumb: "/assets/game-thumb/sentence-builder-thumb.svg",
    thumb: "/assets/images/sentence-builder-thumb.png",
    soft: "bg-mint-soft text-[#178f86]",
    gradientFrom: "#11131F",
    gradientTo: "#1a1d3d",
    accentColor: "#A5ABFF",
    categoryNumber: "06",
    tagKey: "games.tagSentence",
    component: SentenceGame,
  },
  {
    id: "listening",
    titleKey: "games.listening",
    descKey: "games.listeningDesc",
    icon: Ear,
    svgThumb: "/assets/game-thumb/listen&choose-thumb.svg",
    thumb: "/assets/images/listen-choose-thumb.jpg",
    soft: "bg-sky-50 text-sky-600",
    gradientFrom: "#11131F",
    gradientTo: "#1a3022",
    accentColor: "#BEF46B",
    categoryNumber: "07",
    tagKey: "games.tagListening",
    component: ListeningGame,
  },
  {
    id: "fill",
    titleKey: "games.fill",
    descKey: "games.fillDesc",
    icon: PenTool,
    svgThumb: "/assets/game-thumb/fill-in-blank-thumb.svg",
    thumb: "/assets/images/fill-in-the-blank-thumb.png",
    soft: "bg-coral-soft text-[#d95736]",
    gradientFrom: "#11131F",
    gradientTo: "#2d1020",
    accentColor: "#ED91AD",
    categoryNumber: "08",
    tagKey: "games.tagFill",
    component: FillGame,
  },
  {
    id: "speed",
    titleKey: "games.speed",
    descKey: "games.speedDesc",
    icon: Timer,
    svgThumb: "/assets/game-thumb/speed-quiz-thumb.svg",
    thumb: "/assets/images/speed-quiz-thumb.webp",
    soft: "bg-[#f3e8ff] text-[#9333ea]",
    gradientFrom: "#11131F",
    gradientTo: "#2d1800",
    accentColor: "#FFAC32",
    categoryNumber: "09",
    tagKey: "games.tagSpeed",
    component: SpeedGame,
  },
];

/**
 * Deterministic shuffle: the same seed always yields the same order, so a
 * re-render can never swap the words of a round in progress.
 */
function seededShuffle<T>(items: T[], seed: number) {
  const pool = [...items];
  let state = (seed * 2_654_435_761) % 2_147_483_647 || 1;
  for (let index = pool.length - 1; index > 0; index -= 1) {
    state = (state * 48_271) % 2_147_483_647;
    const swap = state % (index + 1);
    [pool[index], pool[swap]] = [pool[swap], pool[index]];
  }
  return pool;
}

/**
 * Deterministic draw for one round: a small LCG shuffles a copy of the pool and
 * the first `size` words become the game's set. The same seed always yields the
 * same words (so re-renders are harmless), while a new seed redraws the round.
 */
function pickRound<T>(items: T[], size: number, seed: number) {
  if (items.length <= size) return items;
  return seededShuffle(items, seed).slice(0, size);
}

/**
 * Draws one round from a per-level pool with the fixed level mix. A level that
 * cannot fill its quota (for example a dictionary with only a few C2 words) is
 * padded from the other levels, so the round still holds 20 questions.
 */
function buildDistributedRound(
  pools: Partial<Record<Level, Word[]>>,
  size: number,
  seed: number
) {
  const picked: Word[] = [];
  const used = new Set<string>();

  RANDOM_LEVEL_QUOTAS.forEach(([level, quota], index) => {
    const levelPool = pools[level] ?? [];
    for (const word of pickRound(levelPool, quota, seed + index * 17 + 1)) {
      if (used.has(word.id)) continue;
      used.add(word.id);
      picked.push(word);
    }
  });

  if (picked.length < size) {
    for (const word of seededShuffle(Object.values(pools).flat(), seed + 991)) {
      if (picked.length >= size) break;
      if (used.has(word.id)) continue;
      used.add(word.id);
      picked.push(word);
    }
  }

  return seededShuffle(picked, seed + 1_999).slice(0, size);
}

function GamesInner() {
  const { t, language, settings } = useSettings();
  const { user } = useAuth();
  const searchParams = useSearchParams();

  const [userDecks, setUserDecks] = useState<UserDeck[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>(searchParams.get("deck") || "");

  const [level, setLevel] = useState<Level | "all">("all");
  const [topic, setTopic] = useState("all");
  const [source, setSource] = useState<WordSource>(searchParams.get("deck") ? "deck" : "random");
  const [active, setActive] = useState<GameId | null>(null);
  // Bumped on every game start, so each round draws a different 20 words.
  const [roundSeed, setRoundSeed] = useState(1);

  const [sourceWords, setSourceWords] = useState<Word[]>([]);
  const [levelPools, setLevelPools] = useState<Partial<Record<Level, Word[]>> | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  /** True when the current round came from "play again" (timed games auto-start). */
  const [autoStartRound, setAutoStartRound] = useState(false);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetchDecks()
      .then((res) => {
        if (!alive) return;
        setUserDecks(res);
        const urlDeck = searchParams.get("deck");
        if (urlDeck) {
          const found = res.find((d) => d.id === urlDeck);
          if (found) {
            setSelectedDeckId(urlDeck);
            setSource("deck");
          }
        } else if (res.length > 0 && !selectedDeckId) {
          setSelectedDeckId(res[0].id);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user, searchParams, selectedDeckId]);

  /**
   * `learned` and `due` are progress collections: the server turns them into
   * word ids before sampling, so a source can never silently lose words that
   * the client only sees after a random page was already cut to 200 rows.
   */
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);

    if (source === "deck" && selectedDeckId) {
      setLevelPools(null);
      fetchWords({
        deck: selectedDeckId,
        level: level !== "all" ? level : undefined,
        limit: 200,
        random: true,
        count: RANDOM_POOL,
      })
        .then((result) => {
          if (!alive) return;
          setSourceWords(result.words);
          setTotal(result.total);
          setLoading(false);
        })
        .catch(() => {
          if (alive) setLoading(false);
        });
      return () => {
        alive = false;
      };
    }

    const collection: CollectionScope =
      source === "random" ? settings.studyCollection : source === "deck" ? "all" : source;
    const base = { topic, collection, limit: 200 };

    if (source === "random" && level === "all") {
      // Fetch one pool per level so the fixed 20-question mix is guaranteed,
      // and make each pool wide enough to supply the distractors too.
      setLevelPools(null);
      Promise.all(
        RANDOM_LEVEL_QUOTAS.map(([lvl, quota]) =>
          fetchWords({
            ...base,
            level: lvl,
            random: true,
            count: Math.max(quota * 10, 40),
          })
        )
      )
        .then((results) => {
          if (!alive) return;
          const pools: Partial<Record<Level, Word[]>> = {};
          let sum = 0;
          results.forEach((result, index) => {
            pools[RANDOM_LEVEL_QUOTAS[index][0]] = result.words;
            sum += result.total;
          });
          setLevelPools(pools);
          setSourceWords([]);
          setTotal(sum);
          setLoading(false);
        })
        .catch(() => {
          if (alive) setLoading(false);
        });
    } else {
      setLevelPools(null);
      fetchWords({
        ...base,
        level,
        random: true,
        count: RANDOM_POOL,
      })
        .then((result) => {
          if (!alive) return;
          setSourceWords(result.words);
          setTotal(result.total);
          setLoading(false);
        })
        .catch(() => {
          if (alive) setLoading(false);
        });
    }

    return () => {
      alive = false;
    };
  }, [level, topic, source, settings.studyCollection, roundSeed, selectedDeckId]);

  const rawWords = useMemo(
    () => (levelPools ? Object.values(levelPools).flat() : sourceWords),
    [levelPools, sourceWords]
  );
  // Quiz prompts and options read the language fields already stored on each
  // word record. Nothing is translated or fetched from an outside dictionary.
  const localized = useMemo(() => wordsInLanguage(rawWords, language), [rawWords, language]);
  const localizedById = useMemo(
    () => new Map(localized.map((word) => [word.id, word])),
    [localized]
  );

  // Seeded so React can re-render freely: the same seed always yields the same
  // 20 words, and a new game start (or replay) bumps it for a fresh draw.
  const words = useMemo(() => {
    if (source === "random" && level === "all" && levelPools) {
      const localizedPools: Partial<Record<Level, Word[]>> = {};
      for (const [lvl, list] of Object.entries(levelPools) as Array<[Level, Word[]]>) {
        localizedPools[lvl] = list.map((word) => localizedById.get(word.id) ?? word);
      }
      return buildDistributedRound(localizedPools, ROUND_SIZE, roundSeed);
    }
    return pickRound(localized, ROUND_SIZE, roundSeed);
  }, [level, levelPools, localized, localizedById, roundSeed, source]);

  /**
   * Both starting a game and replaying it fetch a brand-new random pool, so
   * the next round is a completely fresh set rather than a reshuffle of the
   * 20 words the player just finished.
   */
  const startGame = (id: GameId) => {
    setAutoStartRound(false);
    setLoading(true);
    setRoundSeed((value) => value + 1);
    setActive(id);
  };

  const replayRound = () => {
    setAutoStartRound(true);
    setLoading(true);
    setRoundSeed((value) => value + 1);
  };

  const sourceOptions = useMemo(
    () => [
      { value: "random" as const, label: t("games.sourceRandom") },
      { value: "learned" as const, label: t("games.sourceLearned") },
      { value: "due" as const, label: t("games.sourceDue") },
      ...(userDecks.length > 0
        ? [{ value: "deck" as const, label: t("nav.decks") }]
        : []),
    ],
    [t, userDecks.length]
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
        {/* Dark-themed banner with SVG illustration + game title overlay.
            On phones the chrome disappears and the game owns the viewport. */}
        <section className="overflow-hidden rounded-[30px] border border-line/70 bg-paper/70 shadow-card max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
          <div
            className="relative flex h-40 w-full items-end overflow-hidden p-5 sm:h-48 sm:p-6 max-sm:hidden"
            style={{ background: "#11131F" }}
          >
            {/* SVG Background illustration */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeGame.svgThumb}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full object-cover object-right"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#11131F]/95 via-[#11131F]/50 to-transparent" />

            {/* Left text */}
            <div className="relative z-10 max-w-[55%]">
              <p className="mb-1 text-xs font-black uppercase tracking-[0.18em] text-[#B6A4F5] drop-shadow-sm">
                {t("games.tagCategory", { number: activeGame.categoryNumber })}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-black leading-tight text-white drop-shadow-md">
                {t(activeGame.titleKey)}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm font-semibold leading-relaxed text-white/85 drop-shadow-sm">
                {t(activeGame.descKey)}
              </p>
            </div>

            {/* Action tag at top right */}
            <span className="absolute right-5 top-5 z-10 rounded-full border border-[#B6A4F5]/30 bg-[#B6A4F5]/15 px-3 py-1 text-2xs font-black uppercase tracking-wider text-[#B6A4F5] backdrop-blur-md">
              {t(activeGame.tagKey)}
            </span>
          </div>
          <div className="px-3 pb-4 pt-2 sm:px-5 sm:pb-5">
            {loading ? (
              <GameLoading />
            ) : (
              <GameComponent
                key={`${activeGame.id}-${roundSeed}`}
                words={words}
                distractorWords={localized}
                autoStart={autoStartRound}
                mode={activeGame.id}
                thumbSvg={activeGame.svgThumb}
                gradientFrom={activeGame.gradientFrom}
                gradientTo={activeGame.gradientTo}
                onReplay={replayRound}
                onExit={() => setActive(null)}
              />
            )}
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

          {source === "deck" && userDecks.length > 0 && (
            <div className="mt-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Folder size={15} className="text-primary" />
                <span>{t("decks.selectDeck") || "Chọn bộ sưu tập"}:</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {userDecks.map((d) => {
                  const active = selectedDeckId === d.id;
                  const count = d.wordIds?.length ?? 0;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDeckId(d.id)}
                      className={cn(
                        "group relative flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all active:scale-[0.99]",
                        active
                          ? "border-primary bg-primary-soft shadow-sm ring-2 ring-primary/20"
                          : "border-line bg-paper hover:border-line-hard hover:bg-cream"
                      )}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full shrink-0 shadow-sm transition-transform group-hover:scale-110"
                        style={{ backgroundColor: d.color || "#6C4CF1" }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className={cn("truncate text-xs font-extrabold", active ? "text-primary" : "text-ink")}>
                          {d.name}
                        </p>
                        <p className="text-2xs font-semibold text-muted">
                          {count} {t("common.words") || "từ"}
                        </p>
                      </div>
                      {active && <Check size={14} className="text-primary shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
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
        <div className="space-y-3">
          <p role="status" className="flex items-center justify-center gap-2 text-sm font-bold text-muted">
            <Spinner className="h-4 w-4" /> {t("games.loadingPool")}
          </p>
          <GameGridSkeleton count={6} />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {GAMES.map((game) => {
            return (
              <button
                key={game.id}
                onClick={() => startGame(game.id)}
                className="group relative flex min-h-[200px] sm:min-h-[220px] aspect-[16/10] sm:aspect-[16/9] w-full flex-col justify-between overflow-hidden rounded-[26px] border border-white/10 bg-[#11131F] p-5 sm:p-6 text-left shadow-card transition-all duration-300 hover:-translate-y-1.5 hover:shadow-[0_16px_36px_-12px_rgba(108,76,241,0.35)] hover:border-[#B6A4F5]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                {/* SVG Artwork filling the whole 16:9 banner */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={game.svgThumb}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover object-right transition-transform duration-500 group-hover:scale-105"
                />

                {/* Dark gradient overlay from left so text is crisp and readable */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#11131F] via-[#11131F]/60 to-transparent" />

                {/* Top: Category Number + Word count badge */}
                <div className="relative z-10 flex items-center justify-between">
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-[#B6A4F5] drop-shadow-sm">
                    {t("games.tagCategory", { number: game.categoryNumber })}
                  </p>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-3xs font-bold text-white/70 backdrop-blur-sm">
                    {t("games.wordsAvailable", { count: words.length })}
                  </span>
                </div>

                {/* Middle: Title + Description */}
                <div className="relative z-10 max-w-[62%]">
                  <h2 className="font-display text-xl sm:text-2xl font-black leading-tight text-white drop-shadow-md">
                    {t(game.titleKey)}
                  </h2>
                  <p className="mt-1.5 line-clamp-2 text-xs sm:text-sm font-semibold leading-relaxed text-white/85 drop-shadow-sm">
                    {t(game.descKey)}
                  </p>
                </div>

                {/* Bottom: Action Tag (e.g. NGHE -> VIET) in purple */}
                <div className="relative z-10 flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#B6A4F5] transition-colors group-hover:text-[#D5C8FF]">
                  <span>{t(game.tagKey)}</span>
                  <ArrowRight size={13} className="text-[#B6A4F5] transition-transform group-hover:translate-x-1" />
                </div>
              </button>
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

export default function GamesPage() {
  return (
    <Suspense fallback={<GameGridSkeleton count={6} />}>
      <GamesInner />
    </Suspense>
  );
}
