"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  BookOpenText,
  CalendarDays,
  CheckCircle2,
  Clock,
  RotateCcw,
  Target,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { useProgress, useSettings } from "@/components/providers";
import { LevelStatGridSkeleton, WordRowGridSkeleton } from "@/components/skeletons";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LevelBadge,
  ProgressBar,
  ProgressRing,
} from "@/components/ui";
import { LEVEL_ORDER, topicName } from "@/data/topics";
import { fetchWordsByIds } from "@/lib/api";
import { GOLDEN_STEPS, isDue, stepDelayLabel, stepInfo } from "@/lib/schedule";
import { streakBadgeIcon, streakIconMotion } from "@/lib/streak";
import type { Word, WordProgress } from "@/lib/types";
import { useWordStats } from "@/lib/use-words";
import { addDays, cn, dateKey, percent, startOfDay } from "@/lib/utils";

function activityTone(count: number) {
  if (count <= 0) return "bg-[#eee8de]";
  if (count < 5) return "bg-[#c7f0ea]";
  if (count < 10) return "bg-[#7ddbd1]";
  if (count < 20) return "bg-[#37b8ae]";
  return "bg-[#178f86]";
}

export default function ProgressPage() {
  const { t, settings, language } = useSettings();
  const { progress, streak, today, spelling } = useProgress();
  const { stats } = useWordStats();
  const [fetchedWords, setFetchedWords] = useState<Word[]>([]);
  const [loadedKey, setLoadedKey] = useState("");

  const weekdayLabels = useMemo(() => {
    const locale = language === "zh" ? "zh-CN" : language === "en" ? "en-US" : "vi-VN";
    const formatter = new Intl.DateTimeFormat(locale, { weekday: "short" });
    const monday = new Date(2024, 0, 1);
    return Array.from({ length: 7 }, (_, index) => formatter.format(addDays(monday, index)));
  }, [language]);

  const records = useMemo(() => Object.values(progress.wordProgress), [progress.wordProgress]);
  const learnedIds = useMemo(
    () =>
      records
        .slice()
        .sort((a, b) => new Date(b.learnedAt).getTime() - new Date(a.learnedAt).getTime())
        .map((record) => record.wordId),
    [records]
  );
  const learnedKey = learnedIds.join(",");

  useEffect(() => {
    let alive = true;
    if (!learnedKey) return;
    fetchWordsByIds(learnedKey.split(","))
      .then((words) => {
        if (!alive) return;
        setFetchedWords(words);
        setLoadedKey(learnedKey);
      })
      .catch(() => {
        if (alive) setLoadedKey(learnedKey);
      });
    return () => {
      alive = false;
    };
  }, [learnedKey]);

  const learnedWords = useMemo(
    () => (loadedKey === learnedKey ? fetchedWords : []),
    [loadedKey, learnedKey, fetchedWords]
  );
  const loading = Boolean(learnedKey) && loadedKey !== learnedKey;

  // Hardest words first: most wrong answers, then the highest error rate.
  const mostMissed = useMemo(() => {
    const byId = new Map(learnedWords.map((word) => [word.id, word]));
    return records
      .filter((record) => record.timesWrong > 0)
      .sort((a, b) => {
        if (b.timesWrong !== a.timesWrong) return b.timesWrong - a.timesWrong;
        const aRate = a.timesWrong / Math.max(1, a.timesWrong + a.timesCorrect);
        const bRate = b.timesWrong / Math.max(1, b.timesWrong + b.timesCorrect);
        return bRate - aRate;
      })
      .slice(0, 8)
      .map((record) => ({ record, word: byId.get(record.wordId) }))
      .filter((entry): entry is { record: WordProgress; word: Word } => Boolean(entry.word));
  }, [learnedWords, records]);
  const practiceIds = mostMissed.map((entry) => entry.word.id).join(",");

  const dueCount = records.filter((record) => isDue(record)).length;
  const masteredCount = records.filter((record) => record.mastered).length;
  const totalAnswers = records.reduce((sum, record) => sum + record.timesCorrect + record.timesWrong, 0);
  const correctAnswers = records.reduce((sum, record) => sum + record.timesCorrect, 0);
  const accuracy = totalAnswers ? Math.round((correctAnswers / totalAnswers) * 100) : 0;
  // Only newly learned words fill the goal; review and game counters stay
  // visible on their own tiles.
  const doneToday = today.newWords;
  // Capped at 100% so an overachieving day cannot draw past a full ring.
  const goalPct = Math.min(100, percent(doneToday, settings.dailyGoal));

  const stepCounts = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const record of records) {
      const step = Math.max(1, Math.min(5, record.step));
      counts[step] = (counts[step] ?? 0) + 1;
    }
    return counts;
  }, [records]);

  const levelStats = useMemo(
    () =>
      LEVEL_ORDER.map((level) => {
        const total = stats?.byLevel[level] ?? 0;
        const learned = learnedWords.filter((word) => word.level === level).length;
        const mastered = learnedWords.filter((word) => {
          const record = progress.wordProgress[word.id];
          return word.level === level && record?.mastered;
        }).length;
        return { level, total, learned, mastered };
      }),
    [learnedWords, progress.wordProgress, stats]
  );

  const calendar = useMemo(() => {
    const end = startOfDay();
    const roughStart = addDays(end, -83);
    const start = addDays(roughStart, -((roughStart.getDay() + 6) % 7));
    const dayCount = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
    const cells = Array.from({ length: dayCount }, (_, index) => {
      const date = addDays(start, index);
      const key = dateKey(date);
      const log = progress.logs[key];
      const count = log ? log.newWords + log.reviews : 0;
      return { key, date, count, log };
    });
    const weeks: typeof cells[] = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }, [progress.logs]);

  const weekly = useMemo(() => {
    const end = startOfDay();
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(end, index - 6);
      const key = dateKey(date);
      const log = progress.logs[key];
      return {
        key,
        date,
        label: weekdayLabels[(date.getDay() + 6) % 7],
        newWords: log?.newWords ?? 0,
        reviews: log?.reviews ?? 0,
      };
    });
  }, [progress.logs, weekdayLabels]);

  const maxWeekly = Math.max(1, ...weekly.map((day) => day.newWords + day.reviews));
  const recent = learnedWords.slice(0, 6);

  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="primary">
            <BarChart3 size={12} /> {t("nav.progress")}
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
        <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("progress.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("progress.subtitle")}</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="flex items-center gap-3 p-4">
          {/* The streak tile shows the same milestone glyph as the badges. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={streakBadgeIcon(streak)}
            alt=""
            aria-hidden="true"
            className={cn("h-11 w-11 shrink-0 rounded-2xl object-cover", streakIconMotion(streak))}
          />
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("progress.streak")}</p>
            <p className="font-display text-2xl font-extrabold text-ink">{streak} <span className="text-xs font-bold text-muted">{t("common.days")}</span></p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <BookOpen size={20} />
          </span>
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("common.learned")}</p>
            <p className="font-display text-2xl font-extrabold text-ink">{records.length}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-mint-soft text-[#178f86]">
            <Trophy size={20} />
          </span>
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("common.mastered")}</p>
            <p className="font-display text-2xl font-extrabold text-ink">{masteredCount}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-coral-soft text-[#d95736]">
            <Clock size={20} />
          </span>
          <div>
            <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{t("common.due")}</p>
            <p className="font-display text-2xl font-extrabold text-ink">{dueCount}</p>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <Card className="p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays size={18} className="text-primary" />
              <h2 className="font-display text-lg font-extrabold text-ink">{t("progress.calendar")}</h2>
            </div>
            <div className="flex items-center gap-1 text-2xs font-bold text-muted">
              {t("progress.less")}
              {["bg-[#eee8de]", "bg-[#c7f0ea]", "bg-[#7ddbd1]", "bg-[#37b8ae]", "bg-[#178f86]"].map((tone) => (
                <span key={tone} className={`h-2.5 w-2.5 rounded-[3px] ${tone}`} />
              ))}
              {t("progress.more")}
            </div>
          </div>
          {/* Calendar grid shrinks to the card width on phones and stops growing
              past a comfortable heatmap size on wide screens. */}
          <div
            className="mx-auto grid w-full max-w-[24rem] gap-1"
            style={{ gridTemplateColumns: `auto repeat(${calendar.length}, minmax(0, 1fr))` }}
          >
            {weekdayLabels.map((label, dayIndex) => (
              <Fragment key={`${label}-${dayIndex}`}>
                <span className="flex items-center justify-end pr-1 text-3xs font-bold leading-none text-muted">
                  {label}
                </span>
                {calendar.map((week, weekIndex) => {
                  const cell = week[dayIndex];
                  return cell ? (
                    <span
                      key={cell.key}
                      title={t("progress.activityCount", { count: cell.count })}
                      className={`aspect-square w-full rounded-[3px] ${activityTone(cell.count)} transition-transform hover:scale-110`}
                    />
                  ) : (
                    <span key={`empty-${weekIndex}-${dayIndex}`} className="aspect-square w-full" />
                  );
                })}
              </Fragment>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-line pt-3 text-xs font-bold text-muted">
            <span><span className="text-ink">{today.newWords}</span> {t("progress.todayNew")}</span>
            <span><span className="text-ink">{today.reviews}</span> {t("progress.todayReviews")}</span>
            <span><span className="text-ink">{accuracy}%</span> {t("progress.accuracy")}</span>
          </div>
        </Card>

        <Card className="p-4 sm:p-6">
          <div className="flex items-center gap-2">
            <Target size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("progress.todayGoal")}</h2>
          </div>
          {/* Stack the ring above the numbers on phones so the stats never get
              squeezed; from `sm` the two sit side by side again. */}
          <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
            <ProgressRing value={goalPct} size={100} stroke={10} color="#6c4cf1">
              <div className="text-center">
                <p className="font-display text-2xl font-extrabold leading-none text-ink">{goalPct}%</p>
                <p className="text-3xs font-bold tracking-wider text-muted">{t("progress.completed")}</p>
              </div>
            </ProgressRing>
            <div className="min-w-0 space-y-1.5 text-center text-xs font-bold text-muted sm:space-y-2 sm:text-left">
              <p className="break-words">{t("progress.activities", { done: doneToday, goal: settings.dailyGoal })}</p>
              <p className="flex items-center justify-center gap-1 text-[#178f86] sm:justify-start"><CheckCircle2 size={13} /> {t("progress.correctCount", { count: today.correct })}</p>
              <p className="flex items-center justify-center gap-1 text-[#d95736] sm:justify-start"><RotateCcw size={13} /> {t("progress.wrongCount", { count: today.wrong })}</p>
            </div>
          </div>
          <div className="mt-4 rounded-2xl bg-cream/60 p-3">
            <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-muted">
              <span className="min-w-0">{t("progress.spellingAccuracy")}</span>
              <span className="shrink-0 text-ink">{spelling.accuracy}%</span>
            </div>
            <ProgressBar value={spelling.correct} total={spelling.attempts || 1} className="mt-2" />
            <p className="mt-1 text-2xs font-bold text-muted">
              {t("progress.attempts", { count: spelling.attempts })} · {t("progress.correctCount", { count: spelling.correct })}
            </p>
          </div>
          <div className="mt-4 grid gap-2 min-[380px]:grid-cols-2">
            <Link href="/review" className="min-w-0">
              <Button size="sm" className="w-full">
                <RotateCcw size={14} /> {t("nav.review")} {dueCount > 0 && `(${dueCount})`}
              </Button>
            </Link>
            <Link href="/learn" className="min-w-0">
              <Button variant="outline" size="sm" className="w-full">
                <BookOpenText size={14} /> {t("nav.learn")}
              </Button>
            </Link>
          </div>
        </Card>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-coral-soft text-[#d95736]">
              <AlertTriangle size={17} />
            </span>
            <div>
              <h2 className="font-display text-lg font-extrabold text-ink">{t("progress.mostWrong")}</h2>
              <p className="mt-0.5 max-w-xl text-xs font-semibold leading-relaxed text-muted">
                {t("progress.mostWrongDesc")}
              </p>
            </div>
          </div>
          {mostMissed.length > 0 && (
            <Link href={`/learn?practice=${encodeURIComponent(practiceIds)}`}>
              <Button size="sm">
                <Target size={14} /> {t("progress.practiceWrong")}
              </Button>
            </Link>
          )}
        </div>
        {loading && records.some((record) => record.timesWrong > 0) ? (
          <WordRowGridSkeleton count={4} />
        ) : mostMissed.length ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {mostMissed.map(({ record, word }) => (
              <Link
                key={word.id}
                href={`/vocabulary?q=${encodeURIComponent(word.word)}`}
                title={t("progress.wrongTimes", { count: record.timesWrong })}
                className="flex items-center gap-2.5 rounded-2xl border border-line bg-cream/50 p-2.5 transition-colors hover:border-primary/30 hover:bg-primary-soft/30"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-coral-soft text-xs font-extrabold text-[#d95736]">
                  {record.timesWrong}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-ink">{word.word}</p>
                  <p className="truncate text-xs font-semibold text-muted">{word.meaning}</p>
                </div>
                <LevelBadge level={word.level} />
              </Link>
            ))}
          </div>
        ) : (
          <p className="rounded-2xl bg-mint-soft/60 px-3 py-2 text-xs font-bold text-[#178f86]">
            {t("progress.noWrong")}
          </p>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("progress.last7")}</h2>
          </div>
          <div className="flex h-40 items-end justify-between gap-2">
            {weekly.map((day) => {
              const total = day.newWords + day.reviews;
              return (
                <div key={day.key} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-3xs font-extrabold text-muted">{total || ""}</span>
                  <div className="flex h-28 w-full flex-col justify-end gap-0.5">
                    <div
                      className="w-full rounded-t-lg bg-gradient-to-t from-primary to-[#a855f7] transition-all"
                      style={{ height: `${(day.newWords / maxWeekly) * 100}%` }}
                      title={t("progress.activityCount", { count: day.newWords })}
                    />
                    <div
                      className="w-full rounded-b-lg bg-mint/70"
                      style={{ height: `${(day.reviews / maxWeekly) * 100}%` }}
                      title={t("progress.activityCount", { count: day.reviews })}
                    />
                  </div>
                  <span className="text-2xs font-extrabold text-muted">{day.label}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-center gap-4 text-2xs font-bold text-muted">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-primary" /> {t("progress.newWords")}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-mint" /> {t("progress.reviews")}</span>
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-extrabold text-ink">{t("progress.byStep")}</h2>
            <Badge tone="primary">{records.length} {t("common.words")}</Badge>
          </div>
          <div className="space-y-3">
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
                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${percent(count, Math.max(1, records.length))}%`, background: step.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold text-ink">{t("progress.byLevel")}</h2>
          <Link href="/vocabulary" className="text-xs font-extrabold text-primary hover:underline">
            {t("nav.dictionary")}
          </Link>
        </div>
        {loading ? (
          <LevelStatGridSkeleton count={LEVEL_ORDER.length} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {levelStats.map(({ level, total, learned, mastered }) => (
              <div key={level} className="rounded-2xl border border-line bg-cream/50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 font-display text-sm font-extrabold text-ink">
                    <LevelBadge level={level} /> {level}
                  </span>
                  <span className="text-xs font-bold text-muted">{learned}/{total.toLocaleString()}</span>
                </div>
                <ProgressBar value={learned} total={total || 1} className="mt-2" />
                <p className="mt-1.5 text-2xs font-bold text-muted">
                  {mastered} {t("common.mastered").toLowerCase()} · {percent(learned, total || 1)}% {t("common.learned").toLowerCase()}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-extrabold text-ink">{t("home.recent")}</h2>
          <Link href="/vocabulary" className="inline-flex items-center gap-1 text-xs font-extrabold text-primary hover:underline">
            {t("common.all")} <ArrowRight size={13} />
          </Link>
        </div>
        {loading ? (
          <WordRowGridSkeleton count={6} />
        ) : recent.length ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((word) => {
              const record = progress.wordProgress[word.id];
              return (
                <Link
                  key={word.id}
                  href={`/vocabulary?q=${encodeURIComponent(word.word)}`}
                  className="flex items-center gap-2.5 rounded-2xl border border-line bg-cream/50 p-2.5 transition-colors hover:border-primary/30 hover:bg-primary-soft/30"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-paper">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={stepInfo(record?.step ?? 1).icon}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold text-ink">{word.word}</p>
                    <p className="truncate text-xs font-semibold text-muted">{topicName(word.topic, language)} · {word.meaning}</p>
                  </div>
                  <LevelBadge level={word.level} />
                </Link>
              );
            })}
          </div>
        ) : (
          <EmptyState
            emoji="📊"
            title={t("progress.emptyTitle")}
            description={t("progress.emptyDesc")}
            action={
              <Link href="/learn">
                <Button><BookOpenText size={16} /> {t("learn.start")}</Button>
              </Link>
            }
          />
        )}
      </Card>
    </div>
  );
}
