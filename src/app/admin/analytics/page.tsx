"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BrainCircuit,
  CalendarDays,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { useAuth, useSettings } from "@/components/providers";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LevelBadge,
  ProgressBar,
  Segmented,
  Spinner,
  StatCard,
  TopicBadge,
} from "@/components/ui";
import { LEVEL_ORDER } from "@/data/topics";
import {
  fetchAnalyticsOverview,
  fetchDifficultWords,
  fetchDropoffAnalysis,
} from "@/lib/api";
import type {
  AnalyticsOverview,
  DifficultWordsResponse,
  DropoffAnalysis,
  Level,
} from "@/lib/types";
import { cn, percent } from "@/lib/utils";

type Range = "7" | "30" | "90";

const RANGE_OPTIONS: Array<{ value: Range; label: string }> = [
  { value: "7", label: "7" },
  { value: "30", label: "30" },
  { value: "90", label: "90" },
];

function shortDate(value: string) {
  return value.slice(5);
}

export default function AdminAnalyticsPage() {
  const { t } = useSettings();
  const { user, ready } = useAuth();
  const isAdmin = ready && user?.role === "admin";

  const [range, setRange] = useState<Range>("30");
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [difficult, setDifficult] = useState<DifficultWordsResponse | null>(null);
  const [dropoff, setDropoff] = useState<DropoffAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    Promise.all([
      fetchAnalyticsOverview(Number(range)),
      fetchDifficultWords(20, 3),
      fetchDropoffAnalysis(),
    ])
      .then(([nextOverview, nextDifficult, nextDropoff]) => {
        if (!alive) return;
        setOverview(nextOverview);
        setDifficult(nextDifficult);
        setDropoff(nextDropoff);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(
          cause instanceof Error ? cause.message : t("admin.analytics.loadFailed")
        );
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isAdmin, range, t, tick]);

  const maxNewWords = useMemo(
    () => Math.max(1, ...(overview?.daily.map((point) => point.newWords) ?? [0])),
    [overview]
  );
  const maxActive = useMemo(
    () => Math.max(1, ...(overview?.daily.map((point) => point.activeUsers) ?? [0])),
    [overview]
  );
  const maxLevelUsers = useMemo(
    () =>
      Math.max(
        1,
        dropoff?.totals.learnersWithProgress ?? 0,
        ...(dropoff?.levels.map((row) => row.users) ?? [0])
      ),
    [dropoff]
  );
  const maxStepWords = useMemo(
    () => Math.max(1, ...(dropoff?.steps.map((row) => row.words) ?? [0])),
    [dropoff]
  );

  if (!ready) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              <BarChart3 size={12} /> {t("admin.tabs.analytics")}
            </Badge>
            {overview && (
              <Badge tone="mint">
                {t("admin.analytics.learnersCount", { count: overview.learners })}
              </Badge>
            )}
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">
            {t("admin.analytics.title")}
          </h1>
          <p className="mt-2 max-w-3xl text-sm font-medium leading-relaxed text-muted">
            {t("admin.analytics.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            options={RANGE_OPTIONS}
            value={range}
            onChange={(value) => {
              setLoading(true);
              setError("");
              setRange(value);
            }}
          />
          <Button
            variant="outline"
            onClick={() => {
              setLoading(true);
              setError("");
              setTick((value) => value + 1);
            }}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            {t("admin.analytics.refresh")}
          </Button>
        </div>
      </header>

      {error && (
        <div className="rounded-2xl bg-coral-soft px-4 py-3 text-sm font-bold text-[#b4442a]">
          {error}
        </div>
      )}

      {loading && !overview ? (
        <div className="flex items-center justify-center py-24">
          <Spinner className="h-8 w-8" />
        </div>
      ) : (
        <>
          {/* Retention & activity KPIs */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard
              icon={<Activity size={18} />}
              label={t("admin.analytics.dau")}
              value={overview?.dau ?? 0}
              hint={t("admin.analytics.dauHint")}
              tone="primary"
            />
            <StatCard
              icon={<Users size={18} />}
              label={t("admin.analytics.mau")}
              value={overview?.mau ?? 0}
              hint={t("admin.analytics.mauHint")}
              tone="sky"
            />
            <StatCard
              icon={<TrendingUp size={18} />}
              label={t("admin.analytics.retention7")}
              value={`${overview?.retention7 ?? 0}%`}
              hint={t("admin.analytics.retentionHint", {
                retained: overview?.retained7 ?? 0,
                eligible: overview?.eligible7 ?? 0,
              })}
              tone="mint"
            />
            <StatCard
              icon={<TrendingUp size={18} />}
              label={t("admin.analytics.retention30")}
              value={`${overview?.retention30 ?? 0}%`}
              hint={t("admin.analytics.retentionHint", {
                retained: overview?.retained30 ?? 0,
                eligible: overview?.eligible30 ?? 0,
              })}
              tone="sun"
            />
            <StatCard
              icon={<CalendarDays size={18} />}
              label={t("admin.analytics.newWords")}
              value={overview?.totalNewWords ?? 0}
              hint={t("admin.analytics.newWordsHint", { days: overview?.days ?? 0 })}
              tone="coral"
            />
            <StatCard
              icon={<TrendingUp size={18} />}
              label={t("admin.analytics.avgNewWords")}
              value={overview?.avgNewWords ?? 0}
              hint={t("admin.analytics.avgNewWordsHint")}
              tone="primary"
            />
          </div>

          {/* Daily activity */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-ink">
                    {t("admin.analytics.newWordsDaily")}
                  </h2>
                  <p className="text-xs font-medium text-muted">
                    {t("admin.analytics.newWordsDailyDesc")}
                  </p>
                </div>
                <Badge tone="primary">
                  {t("admin.analytics.totalReviews", {
                    count: overview?.totalReviews ?? 0,
                  })}
                </Badge>
              </div>
              <DailyBars
                points={overview?.daily ?? []}
                valueKey="newWords"
                max={maxNewWords}
                tone="primary"
                emptyLabel={t("admin.analytics.noActivity")}
              />
            </Card>

            <Card className="p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-ink">
                    {t("admin.analytics.activeDaily")}
                  </h2>
                  <p className="text-xs font-medium text-muted">
                    {t("admin.analytics.activeDailyDesc")}
                  </p>
                </div>
                <Badge tone="sky">
                  {t("admin.analytics.totalUsers", { count: overview?.totalUsers ?? 0 })}
                </Badge>
              </div>
              <DailyBars
                points={overview?.daily ?? []}
                valueKey="activeUsers"
                max={maxActive}
                tone="sky"
                emptyLabel={t("admin.analytics.noActivity")}
              />
            </Card>
          </div>

          {/* Difficult words */}
          <Card className="overflow-hidden p-0">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/70 px-4 py-4 sm:px-5">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink">
                  <AlertTriangle size={17} className="text-[#d95736]" />
                  {t("admin.analytics.difficultTitle")}
                </h2>
                <p className="mt-0.5 max-w-2xl text-xs font-medium leading-relaxed text-muted">
                  {t("admin.analytics.difficultDesc", {
                    attempts: difficult?.minAttempts ?? 3,
                  })}
                </p>
              </div>
              <Badge tone="coral">
                {t("admin.analytics.difficultCount", {
                  count: difficult?.words.length ?? 0,
                })}
              </Badge>
            </div>

            {!difficult?.words.length ? (
              <div className="p-6">
                <EmptyState
                  emoji="🧠"
                  title={t("admin.analytics.difficultEmpty")}
                  description={t("admin.analytics.difficultEmptyDesc")}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line bg-cream/60 text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">
                      <th className="w-12 px-4 py-2.5">#</th>
                      <th className="px-3 py-2.5">{t("common.word")}</th>
                      <th className="px-3 py-2.5">{t("admin.analytics.errorRate")}</th>
                      <th className="px-3 py-2.5 text-right">{t("admin.analytics.wrong")}</th>
                      <th className="px-3 py-2.5 text-right">{t("admin.analytics.correct")}</th>
                      <th className="px-3 py-2.5 text-right">{t("admin.analytics.learners")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {difficult.words.map((row, index) => (
                      <tr
                        key={row.wordId}
                        className="border-b border-line/60 last:border-0 align-middle"
                      >
                        <td className="px-4 py-2.5 font-display text-sm font-extrabold text-muted">
                          {index + 1}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-display text-sm font-extrabold text-ink">
                              {row.word}
                            </span>
                            {row.level && <LevelBadge level={row.level as Level} />}
                            {row.topic && <TopicBadge topic={row.topic} />}
                          </div>
                          <p className="mt-0.5 text-2xs font-bold text-muted/70">{row.wordId}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <ProgressBar
                              value={Math.round(row.errorRate * 100)}
                              total={100}
                              className="h-2 w-24"
                              barClassName="bg-gradient-to-r from-[#f08a6d] to-[#d95736]"
                            />
                            <span className="text-xs font-extrabold text-[#b4442a]">
                              {Math.round(row.errorRate * 100)}%
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right text-sm font-extrabold text-[#b4442a]">
                          {row.wrong}
                        </td>
                        <td className="px-3 py-2.5 text-right text-sm font-bold text-muted">
                          {row.correct}
                        </td>
                        <td className="px-3 py-2.5 text-right text-sm font-bold text-ink">
                          {row.learners}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Drop-off */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4 sm:p-5">
              <div className="mb-4">
                <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink">
                  <TrendingDown size={17} className="text-primary" />
                  {t("admin.analytics.levelFunnel")}
                </h2>
                <p className="mt-0.5 text-xs font-medium leading-relaxed text-muted">
                  {t("admin.analytics.levelFunnelDesc")}
                </p>
              </div>
              <div className="space-y-3">
                {LEVEL_ORDER.map((level) => {
                  const row = dropoff?.levels.find((item) => item.level === level);
                  const users = row?.users ?? 0;
                  const inactive = row?.inactive ?? 0;
                  return (
                    <div key={level}>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <LevelBadge level={level} />
                        <span className="text-2xs font-bold text-muted">
                          {t("admin.analytics.inactiveCount", {
                            inactive,
                            total: users,
                          })}
                        </span>
                      </div>
                      <div className="relative h-6 overflow-hidden rounded-lg bg-[#eee8de]">
                        <div
                          className="h-full rounded-lg bg-gradient-to-r from-primary to-[#a855f7] transition-all"
                          style={{ width: `${percent(users, maxLevelUsers)}%` }}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-lg bg-[#b4442a]/30"
                          style={{ width: `${percent(inactive, maxLevelUsers)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-4 sm:p-5">
              <div className="mb-4">
                <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink">
                  <BrainCircuit size={17} className="text-[#178f86]" />
                  {t("admin.analytics.stepFunnel")}
                </h2>
                <p className="mt-0.5 text-xs font-medium leading-relaxed text-muted">
                  {t("admin.analytics.stepFunnelDesc")}
                </p>
              </div>
              <div className="space-y-3">
                {(dropoff?.steps ?? []).map((row) => (
                  <div key={row.step}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-ink">
                        {t("admin.analytics.stepLabel", { step: row.step })}
                      </span>
                      <span className="text-2xs font-bold text-muted">
                        {t("admin.analytics.stuckCount", {
                          stuck: row.stuck,
                          total: row.words,
                        })}
                      </span>
                    </div>
                    <div className="h-6 overflow-hidden rounded-lg bg-[#eee8de]">
                      <div
                        className={cn(
                          "h-full rounded-lg bg-gradient-to-r transition-all",
                          row.step === 5
                            ? "from-[#37b8ae] to-[#178f86]"
                            : "from-[#7ddbd1] to-[#37b8ae]"
                        )}
                        style={{ width: `${percent(row.words, maxStepWords)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink">
                <AlertTriangle size={17} className="text-[#d95736]" />
                {t("admin.analytics.postWrong")}
              </h2>
              <p className="mt-1 text-xs font-medium leading-relaxed text-muted">
                {t("admin.analytics.postWrongDesc", {
                  days: dropoff?.postWrong.windowDays ?? 7,
                })}
              </p>
              <p className="mt-4 font-display text-4xl font-extrabold text-[#b4442a]">
                {dropoff?.postWrong.rate ?? 0}%
              </p>
              <p className="text-xs font-bold text-muted">
                {t("admin.analytics.postWrongDetail", {
                  abandoned: dropoff?.postWrong.abandonedAfterWrong ?? 0,
                  inactive: dropoff?.postWrong.inactiveUsers ?? 0,
                })}
              </p>
            </Card>

            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink">
                <TrendingUp size={17} className="text-[#178f86]" />
                {t("admin.analytics.completion")}
              </h2>
              <p className="mt-1 text-xs font-medium leading-relaxed text-muted">
                {t("admin.analytics.completionDesc")}
              </p>
              <p className="mt-4 font-display text-4xl font-extrabold text-[#178f86]">
                {dropoff?.totals.completionRate ?? 0}%
              </p>
              <p className="text-xs font-bold text-muted">
                {t("admin.analytics.completionDetail", {
                  mastered: dropoff?.totals.masteredWords ?? 0,
                  total: dropoff?.totals.learnedWords ?? 0,
                })}
              </p>
            </Card>

            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink">
                <Users size={17} className="text-primary" />
                {t("admin.analytics.coverage")}
              </h2>
              <p className="mt-1 text-xs font-medium leading-relaxed text-muted">
                {t("admin.analytics.coverageDesc")}
              </p>
              <p className="mt-4 font-display text-4xl font-extrabold text-primary">
                {dropoff?.totals.learnersWithProgress ?? 0}
              </p>
              <p className="text-xs font-bold text-muted">
                {t("admin.analytics.coverageDetail", {
                  learners: overview?.learners ?? 0,
                })}
              </p>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function DailyBars({
  points,
  valueKey,
  max,
  tone,
  emptyLabel,
}: {
  points: AnalyticsOverview["daily"];
  valueKey: "newWords" | "activeUsers";
  max: number;
  tone: "primary" | "sky";
  emptyLabel: string;
}) {
  const hasData = points.some((point) => point[valueKey] > 0);
  if (!hasData) {
    return (
      <div className="flex h-40 items-center justify-center rounded-2xl border border-dashed border-line bg-cream/50 text-xs font-bold text-muted">
        {emptyLabel}
      </div>
    );
  }

  const barClass =
    tone === "primary"
      ? "bg-gradient-to-t from-primary to-[#a855f7]"
      : "bg-gradient-to-t from-[#37b8ae] to-[#7ddbd1]";

  return (
    <div className="flex h-40 items-end gap-[3px] overflow-x-auto pb-5 no-scrollbar">
      {points.map((point, index) => {
        const value = point[valueKey];
        const height = Math.max(value > 0 ? 4 : 0, percent(value, max));
        const showLabel =
          points.length <= 14 || index % Math.ceil(points.length / 8) === 0;
        return (
          <div
            key={point.date}
            className="group relative flex h-full min-w-[6px] flex-1 items-end justify-center"
            title={`${point.date}: ${value}`}
          >
            <span className="absolute -top-0.5 hidden text-2xs font-extrabold text-ink group-hover:block">
              {value}
            </span>
            <div
              className={cn("w-full shrink-0 rounded-t-md transition-all", barClass)}
              style={{ height: `${height}%` }}
            />
            {showLabel && (
              <span className="absolute -bottom-5 whitespace-nowrap text-[9px] font-bold text-muted">
                {shortDate(point.date)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
