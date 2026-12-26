"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Clock, Flame, ShieldAlert, Sparkles } from "lucide-react";
import { useAuth, useProgress, useSettings } from "@/components/providers";
import { RecentWordGridSkeleton, Skeleton } from "@/components/skeletons";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  EmptyState,
  LevelBadge,
  ProgressBar,
  WordImage,
} from "@/components/ui";
import { LEVELS, LEVEL_ORDER, TOPICS, topicInfo, topicName } from "@/data/topics";
import { fetchWordsByIds } from "@/lib/api";
import { playSfx } from "@/lib/audio";
import { GOLDEN_STEPS, isDue, stepDelayLabel, stepTitle } from "@/lib/schedule";
import { getStreakRecoveryInfo } from "@/lib/streak";
import type { Word } from "@/lib/types";
import { useWordStats } from "@/lib/use-words";
import { percent } from "@/lib/utils";

const HOME_TOPICS = [
  "staying-healthy",
  "environment",
  "business",
  "technology",
  "travel",
  "education",
  "culture",
  "personal-life",
];

function levelGroup(level: keyof typeof LEVELS) {
  const index = LEVEL_ORDER.indexOf(level);
  if (index < 2) return "level.foundation";
  if (index < 4) return "level.core";
  return "level.advanced";
}

export default function HomePage() {
  const router = useRouter();
  const { t, language, settings } = useSettings();
  const { user } = useAuth();
  const { progress, today, recoverStreak } = useProgress();
  const { stats, loading: statsLoading } = useWordStats();
  const [greeting, setGreeting] = useState("home.greeting.morning");
  const [recentMap, setRecentMap] = useState<Record<string, Word>>({});
  const [recentLoadedKey, setRecentLoadedKey] = useState("");
  const [recoveryTier, setRecoveryTier] = useState<"standard" | "hard" | "extreme">("standard");
  const [countdownText, setCountdownText] = useState("");

  const streakRecovery = useMemo(() => getStreakRecoveryInfo(progress.logs), [progress.logs]);

  useEffect(() => {
    if (!streakRecovery.eligible) return;
    const updateCountdown = () => {
      const diff = Math.max(0, streakRecovery.deadlineMs - Date.now());
      const hours = Math.floor(diff / 3_600_000);
      const mins = Math.floor((diff % 3_600_000) / 60_000);
      const secs = Math.floor((diff % 60_000) / 1000);
      setCountdownText(
        `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
      );
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [streakRecovery.eligible, streakRecovery.deadlineMs]);

  useEffect(() => {
    const hour = new Date().getHours();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGreeting(hour < 12 ? "home.greeting.morning" : hour < 18 ? "home.greeting.afternoon" : "home.greeting.evening");
  }, []);

  const records = useMemo(() => Object.values(progress.wordProgress), [progress.wordProgress]);
  const learnedCount = records.length;
  const masteredCount = records.filter((record) => record.mastered).length;
  const dueCount = records.filter((record) => isDue(record)).length;
  // The daily goal is a new-word goal: reviews and game rounds have their own
  // counters and must not push the ring forward.
  const doneToday = today.newWords;
  // The goal ring/bar tops out at 100%: extra activity is a win, not longer bar.
  const goalPct = Math.min(100, percent(doneToday, settings.dailyGoal));
  const remainingNew = Math.max(0, settings.dailyGoal - today.newWords);

  const stepCounts = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const record of records) {
      const step = Math.max(1, Math.min(5, record.step));
      counts[step] = (counts[step] ?? 0) + 1;
    }
    return counts;
  }, [records]);

  const recentIds = useMemo(
    () =>
      records
        .slice()
        .sort((a, b) => new Date(b.learnedAt).getTime() - new Date(a.learnedAt).getTime())
        .slice(0, 6)
        .map((record) => record.wordId),
    [records]
  );

  const recentKey = recentIds.join(",");
  const recent = recentKey && recentLoadedKey === recentKey
    ? recentIds.map((id) => recentMap[id]).filter((word): word is Word => Boolean(word))
    : [];
  const recentLoading = Boolean(recentKey) && recentLoadedKey !== recentKey;

  useEffect(() => {
    let alive = true;
    if (!recentKey) return;
    fetchWordsByIds(recentKey.split(","))
      .then((words) => {
        if (!alive) return;
        const map: Record<string, Word> = {};
        for (const word of words) map[word.id] = word;
        setRecentMap(map);
        setRecentLoadedKey(recentKey);
      })
      .catch(() => {
        if (alive) setRecentLoadedKey(recentKey);
      });
    return () => {
      alive = false;
    };
  }, [recentKey]);

  const levelCounts = stats?.byLevel ?? {};

  const todayPlan = [
    // Skeleton reads as a number being counted up, not as a placeholder glyph.
    { label: t("common.total"), value: statsLoading ? <Skeleton className="h-7 w-16" /> : (stats?.total ?? 0).toLocaleString(), accent: "#6c4cf1" },
    { label: t("common.learned"), value: learnedCount, accent: "#22c55e" },
    { label: t("common.due"), value: dueCount, accent: "#f59e0b" },
    { label: t("common.mastered"), value: masteredCount, accent: "#8b5cf6" },
  ];

  // The mockup's three entry points: learn, review, play. Each card carries its
  // own closing action so the destination is obvious before hovering.
  const ways = [
    { href: "/learn", title: t("home.wayLearn"), desc: t("home.wayLearnDesc"), cta: t("home.planCta") },
    { href: "/review", title: t("home.wayReview"), desc: t("home.wayReviewDesc"), cta: t("home.wayReviewCta") },
    { href: "/games", title: t("home.wayGames"), desc: t("home.wayGamesDesc"), cta: t("nav.explore") },
  ];

  // A rough reading of the daily goal in minutes (50 words ≈ 15 minutes).
  const planMinutes = Math.max(5, Math.round(settings.dailyGoal * 0.3));
  const goalHint = remainingNew > 0 ? t("home.goalHint", { count: remainingNew }) : t("home.goalHintDone");

  const recoveryTierGoals = {
    standard: { reviews: 15, games: 2 },
    hard: { reviews: 25, games: 3 },
    extreme: { reviews: 35, games: 5 },
  }[recoveryTier];
  const recoveryTargetReviews = learnedCount > 0 ? recoveryTierGoals.reviews : 0;
  const recoveryTargetGames = recoveryTierGoals.games;
  const todayGames = today.games ?? 0;
  const recoveryReviewDone = today.reviews >= recoveryTargetReviews;
  const recoveryGamesDone = todayGames >= recoveryTargetGames;
  const recoveryReady = streakRecovery.eligible && recoveryReviewDone && recoveryGamesDone;

  return (
    <div className="space-y-8 sm:space-y-9">
      <header className="flex flex-wrap items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">{t("home.eyebrow")}</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight text-ink text-balance sm:text-[2.25rem]">
            {t(greeting)}
            {user?.name ? t("home.nameGreeting", { name: user.name }) : t("home.h1Suffix")}{" "}
            <span className="inline-block animate-float">👋</span>
          </h1>
          <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("home.lede")}</p>
        </div>
        {/* The iOS install entry point lives in Settings, next to the language. */}
      </header>

      {streakRecovery.eligible && (
        <section className="relative overflow-hidden rounded-[26px] border-2 border-[#fb923c]/40 bg-gradient-to-br from-[#3b1d12] via-[#2b1725] to-[#23193f] px-5 py-6 text-white shadow-soft sm:px-8 sm:py-7">
          <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-[#f97316]/25 blur-3xl" />
          <div className="relative grid gap-6 lg:grid-cols-[1.25fr_0.75fr] lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fb923c]/20 px-3 py-1 text-2xs font-extrabold uppercase tracking-[0.14em] text-[#fdba74]">
                  <ShieldAlert size={13} /> {t("streak.recoveryBadge")}
                </span>
                {countdownText && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 font-mono text-xs font-extrabold text-[#fde68a]">
                    <Clock size={12} /> {t("streak.recoveryDeadline", { time: countdownText })}
                  </span>
                )}
              </div>
              <h2 className="mt-3 font-display text-2xl font-extrabold leading-tight text-balance sm:text-[1.75rem]">
                {t("streak.recoveryTitle", { count: streakRecovery.lostStreak })}
              </h2>
              <p className="mt-2 max-w-xl text-sm font-semibold leading-relaxed text-white/75">
                {t("streak.recoveryDesc")}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold text-white/65">{t("streak.recoveryMultiplierLabel")}:</span>
                {(
                  [
                    { id: "standard", label: t("streak.tierStandard") },
                    { id: "hard", label: t("streak.tierHard") },
                    { id: "extreme", label: t("streak.tierExtreme") },
                  ] as const
                ).map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setRecoveryTier(tier.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-extrabold transition-all ${
                      recoveryTier === tier.id
                        ? "bg-[#fb923c] text-[#1f130d] shadow-sm"
                        : "bg-white/10 text-white/80 hover:bg-white/20"
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                {recoveryReady ? (
                  <button
                    type="button"
                    onClick={() => {
                      playSfx("correct");
                      recoverStreak(streakRecovery.missedDateKey, recoveryTargetReviews, recoveryTargetGames);
                    }}
                    className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#fb923c] to-[#facc15] px-5 text-sm font-extrabold text-[#1f130d] shadow-lg transition-transform hover:scale-[1.02] active:scale-95"
                  >
                    <Flame size={17} /> {t("streak.recoveryClaim", { count: streakRecovery.lostStreak })}
                  </button>
                ) : (
                  <>
                    {recoveryTargetReviews > 0 && !recoveryReviewDone && (
                      <button
                        type="button"
                        onClick={() => router.push("/review")}
                        className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#fb923c] px-5 text-sm font-extrabold text-[#1f130d] transition-transform hover:scale-[1.02] active:scale-95"
                      >
                        {t("streak.recoveryReviewCta")} <ArrowRight size={16} />
                      </button>
                    )}
                    {!recoveryGamesDone && (
                      <button
                        type="button"
                        onClick={() => router.push("/games")}
                        className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-extrabold text-white transition-all hover:bg-white/15 active:scale-95"
                      >
                        {t("streak.recoveryGameCta")} <ArrowRight size={16} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-[0.12em] text-white/60">
                <span>{t("streak.recoveryProgressTitle")}</span>
                <Sparkles size={14} className="text-[#fdba74]" />
              </div>
              {recoveryTargetReviews > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
                    <span className="text-white/85">{t("streak.recoveryReviews")}</span>
                    <span className={recoveryReviewDone ? "text-[#4ade80]" : "text-[#fdba74]"}>
                      {today.reviews}/{recoveryTargetReviews}
                    </span>
                  </div>
                  <ProgressBar
                    value={Math.min(today.reviews, recoveryTargetReviews)}
                    total={recoveryTargetReviews}
                    barClassName={recoveryReviewDone ? "from-[#4ade80] to-[#22c55e]" : "from-[#fb923c] to-[#facc15]"}
                  />
                </div>
              )}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
                  <span className="text-white/85">{t("streak.recoveryGames")}</span>
                  <span className={recoveryGamesDone ? "text-[#4ade80]" : "text-[#fdba74]"}>
                    {todayGames}/{recoveryTargetGames}
                  </span>
                </div>
                <ProgressBar
                  value={Math.min(todayGames, recoveryTargetGames)}
                  total={recoveryTargetGames}
                  barClassName={recoveryGamesDone ? "from-[#4ade80] to-[#22c55e]" : "from-[#fb923c] to-[#facc15]"}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Today's plan — dark card with the goal split on the right */}
      <section className="relative overflow-hidden rounded-[26px] bg-[#31224F] px-5 py-6 text-white shadow-soft sm:px-8 sm:py-7">
        <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-primary/35 blur-3xl" />
        <div className="relative grid gap-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center lg:gap-12">
          <div>
            <p className="text-3xs font-extrabold uppercase tracking-[0.18em] text-white/45">{t("home.todayPlan")}</p>
            <h2 className="mt-2 font-display text-2xl font-extrabold leading-tight text-balance sm:text-[1.75rem]">
              {remainingNew > 0
                ? t("home.planTitle", { count: remainingNew })
                : t("home.planTitleDone", { count: settings.dailyGoal })}
            </h2>
            <p className="mt-3 max-w-lg text-sm font-semibold leading-relaxed text-white/60">{t("home.planDesc")}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3.5">
              <button
                onClick={() => router.push("/learn?daily=1")}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#FFD66F] px-5 text-sm font-extrabold text-ink transition-all hover:scale-[1.02] active:scale-95"
              >
                {t("home.dailySession")} <ArrowRight size={17} />
              </button>
              <button
                onClick={() => router.push(dueCount > 0 ? "/review" : "/learn")}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-extrabold text-white transition-all hover:bg-white/15 active:scale-95"
              >
                {dueCount > 0 ? t("home.planReviewCta") : t("home.planCta")} <ArrowRight size={16} />
              </button>
              <span className="text-xs font-bold text-white/45">{t("home.planDuration", { count: planMinutes })}</span>
            </div>
            <p className="mt-2 text-xs font-semibold text-white/40">{t("home.dailySessionDesc")}</p>
          </div>

          <div className="lg:border-l lg:border-white/10 lg:pl-12">
            <p className="text-3xs font-extrabold uppercase tracking-[0.18em] text-white/45">{t("common.dailyGoal")}</p>
            <p className="mt-2 font-display text-[1.625rem] font-extrabold leading-none">
              {doneToday}{" "}
              <span className="text-base font-bold text-white/45">/ {settings.dailyGoal} {t("common.words")}</span>
            </p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sun to-coral transition-all duration-700"
                style={{ width: `${goalPct}%` }}
              />
            </div>
            <p className="mt-2.5 text-xs font-bold text-white/45">{goalHint}</p>
          </div>
        </div>
      </section>

      {/* Numbers, each with a thin colour marker like the mockup */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {todayPlan.map((item) => (
          <div key={item.label} className="card-surface flex items-center gap-3.5 rounded-[18px] px-5 py-5">
            <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: item.accent }} />
            <div className="min-w-0">
              <p className="font-display text-[1.5rem] font-extrabold leading-tight text-ink">{item.value}</p>
              <p className="mt-1 text-xs font-extrabold uppercase tracking-[0.14em] text-muted">{item.label}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Golden schedule — the five rounds sit flush with the cards above */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-ink">{t("home.goldenSchedule")}</h2>
            <p className="mt-1.5 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("review.subtitle")}</p>
          </div>
          <Link href="/review" className="inline-flex items-center gap-1.5 text-sm font-extrabold text-primary hover:underline">
            {t("home.scheduleLink")} <ArrowRight size={15} />
          </Link>
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {GOLDEN_STEPS.map((step) => (
            <div key={step.step} className="rounded-[18px] border border-line/80 bg-paper p-4">
              <div className="flex items-start justify-between gap-2">
                {/* Round artwork from `public/assets/icons`; the SVG carries its own tile. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={step.icon} alt="" loading="lazy" className="h-12 w-12 shrink-0" />
                <span className="pt-1 text-xs font-extrabold text-muted">
                  {stepCounts[step.step] ?? 0} {t("common.words")}
                </span>
              </div>
              <p className="mt-3 text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">
                {stepTitle(step.step, t)}
              </p>
              <p className="mt-1 font-display text-lg font-extrabold text-ink">{stepDelayLabel(step.step, t)}</p>
              <p className="mt-1 text-xs font-semibold text-muted">{t(`review.round${step.step}.tag`)}</p>
              <span className="mt-3.5 block h-1 rounded-full" style={{ background: step.color }} />
            </div>
          ))}
        </div>
      </section>

      {/* Learn your way */}
      <section>
        <h2 className="font-display text-xl font-extrabold text-ink">{t("home.wayTitle")}</h2>
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          {ways.map(({ href, title, desc, cta }, position) => (
            <Link
              key={href}
              href={href}
              className="card-surface group flex flex-col rounded-[20px] p-5 transition-all hover:-translate-y-0.5 hover:shadow-soft"
            >
              <div className="flex items-center justify-between">
                <span className="text-2xs font-extrabold uppercase tracking-[0.18em] text-muted">
                  {String(position + 1).padStart(2, "0")}
                </span>
                <ArrowRight
                  size={17}
                  className="text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                />
              </div>
              <p className="mt-3 font-display text-base font-extrabold text-ink">{title}</p>
              <p className="mt-1.5 text-sm font-medium leading-relaxed text-muted">{desc}</p>
              <span className="mt-3.5 text-sm font-extrabold text-primary">{cta}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Levels + topics */}
      <div className="grid gap-5 lg:grid-cols-[1fr_1.25fr]">
        <section className="card-surface rounded-[24px] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-xl font-extrabold text-ink">{t("common.level")}</h2>
            <Link href="/vocabulary" className="text-xs font-extrabold text-primary hover:underline">
              {t("nav.dictionary")}
            </Link>
          </div>
          <div className="space-y-3">
            {LEVEL_ORDER.map((level) => {
              const total = levelCounts[level] ?? 0;
              const learned = records.filter((record) => record.level === level).length;
              return (
                <Link key={level} href={`/vocabulary?level=${level}`} className="block rounded-2xl p-2.5 transition-colors hover:bg-cream">
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="inline-flex items-center gap-2 font-extrabold text-ink">
                      <LevelBadge level={level} /> {t(levelGroup(level))}
                    </span>
                    <span className="font-bold text-muted">{total.toLocaleString()}</span>
                  </div>
                  <ProgressBar value={total ? Math.min(learned, total) : 0} total={total || 1} />
                </Link>
              );
            })}
          </div>
        </section>

        <section className="card-surface rounded-[24px] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-xl font-extrabold text-ink">{t("home.topics")}</h2>
              <p className="text-xs font-medium text-muted">{t("home.topicsDesc")}</p>
            </div>
            <Link href="/learn" className="text-xs font-extrabold text-primary hover:underline">
              {t("topics.exploreAll")}
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {HOME_TOPICS.map((key) => {
              const info = topicInfo(key);
              return (
                <Link
                  key={key}
                  href={`/learn?topic=${key}`}
                  className="group relative overflow-hidden rounded-2xl bg-cream transition-all hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <div className="relative h-20 w-full overflow-hidden bg-[#efe9df]">
                    {info.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={info.image}
                        alt={topicName(key, language)}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                      />
                    ) : (
                      <span className="flex h-full items-center justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={info.icon} alt="" loading="lazy" className="h-12 w-12 object-contain" />
                      </span>
                    )}
                  </div>
                  <div className="p-3">
                    <p className="text-sm font-extrabold leading-tight text-ink">{topicName(key, language)}</p>
                    <p className="text-2xs font-bold text-muted">
                      {(stats?.byTopic[key] ?? 0).toLocaleString()} {t("common.words")}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {Object.keys(TOPICS)
              .filter((key) => !HOME_TOPICS.includes(key))
              .slice(0, 10)
              .map((key) => (
                <Link
                  key={key}
                  href={`/learn?topic=${key}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-cream px-3 py-1.5 text-xs font-bold text-muted transition-colors hover:bg-primary-soft hover:text-primary"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={topicInfo(key).icon} alt="" loading="lazy" className="h-4 w-4 shrink-0 rounded-[5px] object-cover" />
                  {topicName(key, language)}
                </Link>
              ))}
          </div>
        </section>
      </div>

      {/* Recent */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold text-ink">{t("home.recent")}</h2>
          <Link href="/progress" className="inline-flex items-center gap-1 text-xs font-extrabold text-primary hover:underline">
            {t("nav.progress")} <ArrowRight size={13} />
          </Link>
        </div>
        {recentLoading ? (
          <RecentWordGridSkeleton count={6} />
        ) : recent.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((word) => (
              <Card key={word.id} className="overflow-hidden p-0">
                <div className="flex gap-3 p-3.5">
                  <WordImage word={word} className="h-20 w-20 shrink-0 rounded-2xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <LevelBadge level={word.level} />
                      <Badge tone="neutral" className="max-w-full">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={topicInfo(word.topic).icon}
                          alt=""
                          loading="lazy"
                          className="h-3.5 w-3.5 shrink-0 rounded-[4px] object-cover"
                        />
                        <span className="truncate">{topicName(word.topic, language)}</span>
                      </Badge>
                    </div>
                    <p className="mt-1 truncate font-display text-base font-extrabold text-ink">{word.word}</p>
                    <p className="line-clamp-1 text-sm font-semibold text-muted">{word.meaning}</p>
                    <div className="mt-1.5">
                      <AudioButton word={word} />
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState
            emoji="🌱"
            title={t("home.emptyRecent")}
            action={<Button onClick={() => router.push("/learn")}>{t("learn.start")}</Button>}
          />
        )}
      </section>

    </div>
  );
}
