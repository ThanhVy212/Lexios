"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  BookOpenText,
  Brain,
  CheckCircle2,
  Clock,
  Gamepad2,
  PlusCircle,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  Zap,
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
  ProgressRing,
  Spinner,
  WordImage,
} from "@/components/ui";
import { LEVELS, LEVEL_ORDER, TOPICS, topicInfo, topicName } from "@/data/topics";
import { fetchWordsByIds } from "@/lib/api";
import { GOLDEN_STEPS, isDue, stepDelayLabel, stepTitle } from "@/lib/schedule";
import { streakBadgeIcon, streakIconMotion } from "@/lib/streak";
import type { Word } from "@/lib/types";
import { useWordStats } from "@/lib/use-words";
import { cn, percent } from "@/lib/utils";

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
  const { progress, streak, today } = useProgress();
  const { stats, loading: statsLoading } = useWordStats();
  const [greeting, setGreeting] = useState("home.greeting.morning");
  const [recentMap, setRecentMap] = useState<Record<string, Word>>({});
  const [recentLoadedKey, setRecentLoadedKey] = useState("");

  useEffect(() => {
    const hour = new Date().getHours();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGreeting(hour < 12 ? "home.greeting.morning" : hour < 18 ? "home.greeting.afternoon" : "home.greeting.evening");
  }, []);

  const records = useMemo(() => Object.values(progress.wordProgress), [progress.wordProgress]);
  const learnedCount = records.length;
  const masteredCount = records.filter((record) => record.mastered).length;
  const dueCount = records.filter((record) => isDue(record)).length;
  const doneToday = today.newWords + today.reviews;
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

  return (
    <div className="space-y-7">
      {/* Hero */}
      <section className="mesh-hero relative overflow-hidden rounded-[32px] px-5 py-7 text-white shadow-soft sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute -right-10 -top-14 h-52 w-52 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-48 w-48 rounded-full bg-sun/20 blur-3xl" />
        <div className="relative grid gap-7 lg:grid-cols-[1.35fr_0.65fr] lg:items-center">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-extrabold uppercase tracking-[0.14em] backdrop-blur">
                <Sparkles size={13} /> Lexio
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sun/20 py-1 pl-1 pr-3 text-xs font-extrabold text-sun backdrop-blur">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={streakBadgeIcon(streak)}
                  alt=""
                  aria-hidden="true"
                  className={cn("h-5 w-5 rounded-md object-cover", streakIconMotion(streak))}
                />
                {streak} {t("common.days")}
              </span>
            </div>
            <h1 className="font-display text-3xl font-extrabold leading-tight text-balance sm:text-[46px]">
              {t(greeting)}! <span className="inline-block animate-float">👋</span>
            </h1>
            <p className="mt-2 max-w-xl text-sm font-medium leading-relaxed text-white/80 sm:text-base">
              {t("home.subtitle")}
            </p>

            <div className="mt-6 flex flex-wrap gap-2.5">
              <button
                onClick={() => router.push("/learn")}
                className="inline-flex h-12 items-center gap-2 rounded-2xl bg-white px-5 text-sm font-extrabold text-primary-deep shadow-lg transition-all hover:scale-[1.03] active:scale-95"
              >
                <BookOpenText size={17} /> {t("learn.start")}
                <ArrowRight size={16} />
              </button>
              <button
                onClick={() => router.push("/review")}
                className="inline-flex h-12 items-center gap-2 rounded-2xl bg-white/15 px-5 text-sm font-extrabold text-white backdrop-blur transition-all hover:bg-white/25"
              >
                <RotateCcw size={16} /> {t("home.reviewWords")}
                {dueCount > 0 && (
                  <span className="rounded-full bg-coral px-2 py-0.5 text-xs font-extrabold text-white">{dueCount}</span>
                )}
              </button>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-bold text-white/75">
              <span className="inline-flex items-center gap-1.5">
                <BookOpen size={14} /> {statsLoading ? "…" : (stats?.total ?? 0).toLocaleString()} {t("common.words")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} /> {learnedCount} {t("common.learned")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Trophy size={14} /> {masteredCount} {t("common.mastered")}
              </span>
            </div>
          </div>

          <div className="rounded-[26px] border border-white/20 bg-white/10 p-4 backdrop-blur-md">
            <div className="flex items-center gap-4">
              <ProgressRing value={goalPct} size={92} stroke={9} color="#ffd166" track="rgba(255,255,255,0.22)">
                <div className="text-center">
                  <p className="font-display text-xl font-extrabold leading-none">{doneToday}</p>
                  <p className="text-3xs font-bold uppercase tracking-wider text-white/60">{t("home.goal")}</p>
                </div>
              </ProgressRing>
              <div className="min-w-0 flex-1">
                <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-white/60">{t("home.todayPlan")}</p>
                <p className="mt-0.5 font-display text-lg font-extrabold">
                  {remainingNew > 0 ? `${remainingNew} ${t("home.newWords").toLowerCase()}` : t("common.finish") + " 🎉"}
                </p>
                <p className="text-xs font-semibold text-white/70">
                  {dueCount > 0 ? `${dueCount} ${t("common.due").toLowerCase()}` : t("review.nothingDue")}
                </p>
              </div>
            </div>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sun to-coral transition-all duration-700"
                style={{ width: `${goalPct}%` }}
              />
            </div>
            <p className="mt-2 text-center text-2xs font-bold text-white/55">
              {doneToday}/{settings.dailyGoal} · {goalPct}%
            </p>
          </div>
        </div>
      </section>

      {/* Today's goal — sits directly under the hero */}
      <section className="relative overflow-hidden rounded-[28px] bg-ink px-5 py-5 text-white shadow-soft sm:px-7 sm:py-6">
        <div className="pointer-events-none absolute -right-8 -top-12 h-36 w-36 rounded-full bg-primary/45 blur-2xl" />
        <div className="relative flex flex-wrap items-center gap-4 sm:gap-5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10">
            <Target size={22} className="text-sun" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-extrabold leading-tight">
              {t("home.todayGoal")}: {settings.dailyGoal} {t("common.words")}
            </p>
            <p className="mt-0.5 text-xs font-semibold text-white/65">
              {doneToday >= settings.dailyGoal
                ? t("home.goalDone")
                : t("home.goalRemaining", { count: settings.dailyGoal - doneToday, streak })}
            </p>
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sun to-coral transition-all duration-700"
                style={{ width: `${goalPct}%` }}
              />
            </div>
            <p className="mt-1.5 text-2xs font-bold text-white/50">
              {doneToday}/{settings.dailyGoal} · {goalPct}%
            </p>
          </div>
          <button
            onClick={() => router.push(dueCount > 0 ? "/review" : "/learn")}
            className="inline-flex h-11 items-center gap-2 rounded-2xl bg-sun px-5 text-sm font-extrabold text-ink transition-all hover:scale-[1.03]"
          >
            <Zap size={16} /> {dueCount > 0 ? t("review.start") : t("learn.start")}
          </button>
        </div>
      </section>

      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card-surface flex items-center gap-3 rounded-[22px] p-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <BookOpen size={19} />
          </span>
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("common.total")}</p>
            <p className="font-display text-xl font-extrabold text-ink">{statsLoading ? "…" : (stats?.total ?? 0).toLocaleString()}</p>
          </div>
        </div>
        <div className="card-surface flex items-center gap-3 rounded-[22px] p-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-mint-soft text-[#178f86]">
            <CheckCircle2 size={19} />
          </span>
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("common.learned")}</p>
            <p className="font-display text-xl font-extrabold text-ink">{learnedCount}</p>
          </div>
        </div>
        <div className="card-surface flex items-center gap-3 rounded-[22px] p-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-coral-soft text-[#d95736]">
            <Clock size={19} />
          </span>
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("common.due")}</p>
            <p className="font-display text-xl font-extrabold text-ink">{dueCount}</p>
          </div>
        </div>
        <div className="card-surface flex items-center gap-3 rounded-[22px] p-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sun-soft text-[#a67800]">
            <Trophy size={19} />
          </span>
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("common.mastered")}</p>
            <p className="font-display text-xl font-extrabold text-ink">{masteredCount}</p>
          </div>
        </div>
      </section>

      {/* Quick actions */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold text-ink">{t("home.quickActions")}</h2>
          <Link href="/games" className="inline-flex items-center gap-1 text-xs font-extrabold text-primary hover:underline">
            {t("nav.games")} <ArrowRight size={13} />
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { href: "/learn", icon: BookOpenText, title: t("nav.learn"), desc: t("learn.subtitle"), tone: "bg-primary-soft text-primary" },
            { href: "/review", icon: RotateCcw, title: t("nav.review"), desc: `${dueCount} ${t("common.due").toLowerCase()}`, tone: "bg-coral-soft text-[#d95736]" },
            { href: "/games", icon: Gamepad2, title: t("nav.games"), desc: t("games.subtitle"), tone: "bg-mint-soft text-[#178f86]" },
            { href: "/add", icon: PlusCircle, title: t("nav.add"), desc: t("add.subtitle"), tone: "bg-sun-soft text-[#a67800]" },
          ].map(({ href, icon: Icon, title, desc, tone }) => (
            <Link
              key={href}
              href={href}
              className="card-surface group flex flex-col gap-3 rounded-[24px] p-4 transition-all hover:-translate-y-1 hover:shadow-soft"
            >
              <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${tone}`}>
                <Icon size={19} />
              </span>
              <div>
                <p className="font-display text-base font-extrabold text-ink">{title}</p>
                <p className="mt-1 line-clamp-2 text-xs font-medium leading-relaxed text-muted">{desc}</p>
              </div>
              <span className="mt-auto inline-flex items-center gap-1 text-xs font-extrabold text-primary">
                {t("common.start")} <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Golden schedule */}
      <section className="card-surface rounded-[28px] p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-extrabold text-ink">{t("home.goldenSchedule")}</h2>
            <p className="mt-1 text-xs font-medium text-muted">{t("review.subtitle")}</p>
          </div>
          <Badge tone="primary">
            <Brain size={12} /> 5 {t("common.review").toLowerCase()}
          </Badge>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-5">
          {GOLDEN_STEPS.map((step) => (
            <div
              key={step.step}
              className="relative overflow-hidden rounded-2xl border border-line bg-cream/70 p-3.5"
            >
              <div className="mb-2 flex items-center justify-between">
                {/* Round artwork from `public/assets/icons`. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={step.icon} alt="" loading="lazy" className="h-10 w-10 rounded-xl object-cover" />
                <span className="rounded-full bg-paper px-2 py-0.5 text-2xs font-extrabold text-muted">
                  {stepCounts[step.step] ?? 0}
                </span>
              </div>
              <p className="text-xs font-extrabold text-ink">{stepDelayLabel(step.step, t)}</p>
              <p className="mt-0.5 text-2xs font-medium leading-snug text-muted">{stepTitle(step.step, t)}</p>
              <span className="absolute inset-x-0 bottom-0 h-1" style={{ background: step.color }} />
            </div>
          ))}
        </div>
      </section>

      {/* Levels + topics */}
      <div className="grid gap-5 lg:grid-cols-[1fr_1.25fr]">
        <section className="card-surface rounded-[28px] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-extrabold text-ink">{t("common.level")}</h2>
            <Link href="/vocabulary" className="text-xs font-extrabold text-primary hover:underline">
              {t("nav.dictionary")}
            </Link>
          </div>
          <div className="space-y-3">
            {LEVEL_ORDER.map((level) => {
              const total = levelCounts[level] ?? 0;
              const learned = records.filter((record) => record.level === level).length;
              return (
                <Link key={level} href={`/vocabulary?level=${level}`} className="block rounded-2xl p-2 transition-colors hover:bg-cream">
                  <div className="mb-1.5 flex items-center justify-between text-xs">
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

        <section className="card-surface rounded-[28px] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-extrabold text-ink">{t("home.topics")}</h2>
              <p className="text-xs font-medium text-muted">{t("home.topicsDesc")}</p>
            </div>
            <Link href="/topics" className="text-xs font-extrabold text-primary hover:underline">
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
                        <img src={info.icon} alt="" loading="lazy" className="h-10 w-10 object-contain" />
                      </span>
                    )}
                  </div>
                  <div className="p-2.5">
                    <p className="text-xs font-extrabold leading-tight text-ink">{topicName(key, language)}</p>
                    <p className="text-3xs font-bold text-muted">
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
                  href={`/topics?topic=${key}`}
                  className="inline-flex items-center gap-1 rounded-full bg-cream px-2.5 py-1 text-2xs font-bold text-muted transition-colors hover:bg-primary-soft hover:text-primary"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={topicInfo(key).icon} alt="" loading="lazy" className="h-3.5 w-3.5 shrink-0 rounded-[4px] object-cover" />
                  {topicName(key, language)}
                </Link>
              ))}
          </div>
        </section>
      </div>

      {/* Recent */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold text-ink">{t("home.recent")}</h2>
          <Link href="/progress" className="inline-flex items-center gap-1 text-xs font-extrabold text-primary hover:underline">
            {t("nav.progress")} <ArrowRight size={13} />
          </Link>
        </div>
        {recentLoading ? (
          <div className="flex justify-center rounded-[26px] border border-dashed border-line bg-paper/60 py-10">
            <Spinner />
          </div>
        ) : recent.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((word) => (
              <Card key={word.id} className="overflow-hidden p-0">
                <div className="flex gap-3 p-3">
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
                    <p className="line-clamp-1 text-xs font-semibold text-muted">{word.meaning}</p>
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
