"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  Layers,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useSettings } from "@/components/providers";
import { Badge, Button, Card, EmptyState, Spinner } from "@/components/ui";
import {
  LEARNING_PATH_STAGES,
  TOPIC_GROUPS,
  TOPIC_KEYS,
  topicDescription,
  topicInfo,
  topicName,
} from "@/data/topics";
import type { Language } from "@/data/topics";
import { sessionHref } from "@/lib/session";
import { useWordStats } from "@/lib/use-words";
import { cn } from "@/lib/utils";

function groupTitle(title: { vi: string; en: string; zh: string }, language: Language) {
  return language === "en" ? title.en : language === "zh" ? title.zh : title.vi;
}

function TopicThumb({ topic, size = "md" }: { topic: string; size?: "md" | "lg" }) {
  const info = topicInfo(topic);
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden",
        size === "lg" ? "h-24 w-24 rounded-[28px] sm:h-28 sm:w-28" : "h-20 w-20 rounded-[22px]",
        "bg-cream"
      )}
    >
      {info.image ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={info.image} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={info.icon}
          alt=""
          loading="lazy"
          className={cn("object-contain", size === "lg" ? "h-16 w-16" : "h-14 w-14")}
        />
      )}
    </span>
  );
}

function TopicCard({
  topic,
  index,
  count,
  language,
  t,
  onStart,
}: {
  topic: string;
  index: number;
  count: number;
  language: Language;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onStart: (topic: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onStart(topic)}
      className="card-surface group flex w-full items-center gap-4 rounded-[26px] p-3.5 text-left transition-transform duration-300 hover:scale-[1.01] motion-reduce:hover:scale-100"
    >
      <TopicThumb topic={topic} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-base font-extrabold text-ink">
          {topicName(topic, language)}
        </span>
        <span className="mt-0.5 block truncate text-xs font-semibold text-muted">
          {t("topics.cardSubtitle", { index })} · {t("topics.wordsCountLabel", { count })}
        </span>
        <span className="mt-1 line-clamp-2 block text-xs font-medium leading-snug text-muted/80">
          {topicDescription(topic, language)}
        </span>
      </span>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream text-muted transition-colors group-hover:bg-primary-soft group-hover:text-primary">
        <ArrowRight size={16} />
      </span>
    </button>
  );
}

function TopicsInner() {
  const { t, language } = useSettings();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { stats, loading } = useWordStats();
  const [query, setQuery] = useState("");

  const counts = stats?.byTopic ?? {};
  const requested = searchParams.get("topic") ?? "";
  const selected = TOPIC_KEYS.includes(requested) ? requested : "";

  /** Tapping a topic starts its auto-sized session straight away. */
  const startTopic = (topic: string) => router.push(sessionHref(topic));

  const cardProps = {
    language,
    t,
    onStart: startTopic,
  };

  const term = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      TOPIC_KEYS.filter((key) => {
        if (!term) return true;
        const info = topicInfo(key);
        return [info.vi, info.en, info.zh, info.descVi, info.descEn, info.descZh]
          .join(" ")
          .toLowerCase()
          .includes(term);
      }),
    [term]
  );

  const totalWords = stats?.total ?? 0;

  if (selected) {
    const info = topicInfo(selected);
    const group = TOPIC_GROUPS.find((item) => item.keys.includes(selected));
    const siblings = (group?.keys ?? []).filter((key) => key !== selected).slice(0, 6);
    return (
      <div className="space-y-6">
        <Link
          href="/topics"
          className="inline-flex items-center gap-1.5 rounded-xl bg-paper px-3 py-2 text-xs font-extrabold text-muted shadow-sm transition-colors hover:text-ink"
        >
          <ArrowLeft size={15} /> {t("topics.allTopics")}
        </Link>

        <Card className="overflow-hidden p-0">
          <div className={cn("relative h-44 bg-gradient-to-br sm:h-56", info.gradient)}>
            {info.image && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={info.image} alt={info.en} className="h-full w-full object-cover" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#1d1530]/85 via-[#1d1530]/25 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7">
              <Badge tone="neutral" className="bg-white/20 text-white backdrop-blur">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={info.icon} alt="" className="h-4 w-4 shrink-0 rounded-[5px] object-cover" />
                {counts[selected] ? t("topics.wordsCountLabel", { count: counts[selected] }) : t("common.loading")}
              </Badge>
              <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight sm:text-4xl">
                {topicName(selected, language)}
              </h1>
              <p className="mt-1 max-w-2xl text-sm font-medium text-white/80">
                {topicDescription(selected, language)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 p-5">
            <Button size="lg" onClick={() => startTopic(selected)}>
              <Sparkles size={17} /> {t("topics.startLearning")}
              <ArrowRight size={16} />
            </Button>
            <Link href={`/vocabulary?topic=${selected}`}>
              <Button variant="outline" size="lg">
                <BookOpen size={16} /> {t("nav.dictionary")}
              </Button>
            </Link>
            <Link href="/games">
              <Button variant="ghost" size="lg">
                <Compass size={16} /> {t("nav.games")}
              </Button>
            </Link>
          </div>
        </Card>

        {siblings.length > 0 && (
          <section>
            <h2 className="mb-3 font-display text-lg font-extrabold text-ink">
              {group ? groupTitle(group.title, language) : t("topics.allTitle")}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {siblings.map((key) => (
                <TopicCard
                  key={key}
                  topic={key}
                  index={TOPIC_KEYS.indexOf(key) + 1}
                  count={counts[key] ?? 0}
                  {...cardProps}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="primary">
            <Compass size={12} /> {t("nav.topics")}
          </Badge>
          <Badge tone="mint">
            <Layers size={12} /> {t("topics.groupCount", { count: TOPIC_KEYS.length })}
          </Badge>
          <Badge tone="sun">
            <BookOpen size={12} /> {loading ? "…" : totalWords.toLocaleString()} {t("common.words")}
          </Badge>
        </div>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("topics.pageTitle")}</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("topics.pageSubtitle")}</p>
      </header>

      <Card className="p-4">
        <div className="relative">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("topics.searchPlaceholder")}
            aria-label={t("topics.searchLabel")}
            className="h-12 w-full rounded-2xl border border-line bg-cream pl-11 pr-10 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg bg-paper p-1 text-muted hover:text-ink"
              aria-label={t("common.close")}
            >
              <X size={15} />
            </button>
          )}
        </div>
      </Card>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : !term ? (
        <>
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold text-ink">{t("topics.featured")}</h2>
              <span className="text-xs font-bold text-muted">
                {t("topics.groupCount", { count: LEARNING_PATH_STAGES[0].keys.length })}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {LEARNING_PATH_STAGES[0].keys.map((key) => (
                <TopicCard
                  key={key}
                  topic={key}
                  index={TOPIC_KEYS.indexOf(key) + 1}
                  count={counts[key] ?? 0}
                  {...cardProps}
                />
              ))}
            </div>
          </section>

          {TOPIC_GROUPS.map((group) => {
            const keys = group.keys.filter((key) => TOPIC_KEYS.includes(key));
            if (!keys.length) return null;
            return (
              <section key={group.title.en}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-display text-lg font-extrabold text-ink">{groupTitle(group.title, language)}</h2>
                  <span className="text-xs font-bold text-muted">
                    {t("topics.groupCount", { count: keys.length })}
                  </span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {keys.map((key) => (
                    <TopicCard
                      key={key}
                      topic={key}
                      index={TOPIC_KEYS.indexOf(key) + 1}
                      count={counts[key] ?? 0}
                      {...cardProps}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </>
      ) : matches.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {matches.map((key) => (
            <TopicCard
              key={key}
              topic={key}
              index={TOPIC_KEYS.indexOf(key) + 1}
              count={counts[key] ?? 0}
              {...cardProps}
            />
          ))}
        </div>
      ) : (
        <EmptyState emoji="🔎" title={t("topics.noResults")} description={t("topics.pageSubtitle")} />
      )}
    </div>
  );
}

export default function TopicsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      }
    >
      <TopicsInner />
    </Suspense>
  );
}
