"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Filter,
  Flag,
  Folder,
  History,
  Layers,
  Plus,
  Search,
  Target,
  Trash2,
  X,
} from "lucide-react";
import AddToDeckModal from "@/components/AddToDeckModal";
import EditWordModal from "@/components/EditWordModal";
import ReportWordModal from "@/components/ReportWordModal";
import WordNote from "@/components/WordNote";
import { useAuth, useProgress, useSettings } from "@/components/providers";
import { Skeleton, WordGridSkeleton } from "@/components/skeletons";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  LevelBadge,
  Modal,
  ProgressBar,
  Select,
  TopicBadge,
  WordImage,
} from "@/components/ui";
import { LEVEL_ORDER, TOPIC_KEYS, topicInfo, topicName } from "@/data/topics";
import { deleteWord, fetchDecks } from "@/lib/api";
import { playSfx } from "@/lib/audio";
import { isDue, stepDelayLabel, stepInfo } from "@/lib/schedule";
import type { Level, UserDeck, Word, WordType } from "@/lib/types";
import { useDebouncedValue, useWords } from "@/lib/use-words";
import { useLocalizedMeanings } from "@/lib/use-meanings";
import { clearSearchHistory, loadSearchHistory, pushSearchHistory } from "@/lib/search-history";
import { posLabel, relativeTime } from "@/lib/utils";
import { useWordNotes } from "@/lib/word-notes";

const PAGE_SIZE = 24;

function VocabularyInner() {
  const searchParams = useSearchParams();
  const { t, language } = useSettings();
  const { progress, learnWord } = useProgress();
  const { user } = useAuth();

  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [level, setLevel] = useState<Level | "all">((searchParams.get("level") as Level) || "all");
  const [topic, setTopic] = useState(searchParams.get("topic") ?? "all");
  const [deckId, setDeckId] = useState<string>(searchParams.get("deck") ?? "all");
  const [userDecks, setUserDecks] = useState<UserDeck[]>([]);
  const [type, setType] = useState<WordType | "all">("all");
  /** Which slice of the dictionary/progress to show. */
  const [status, setStatus] = useState<"all" | "learned" | "mastered" | "due" | "personal">("all");
  const [sort, setSort] = useState<"az" | "za" | "level" | "newest">("az");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Word | null>(null);
  const [reportWord, setReportWord] = useState<Word | null>(null);
  const [deckWord, setDeckWord] = useState<Word | null>(null);
  const [editingPersonalWord, setEditingPersonalWord] = useState<Word | null>(null);
  const [wordToDelete, setWordToDelete] = useState<Word | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [learnedNotice, setLearnedNotice] = useState("");
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const { noteFor, saveNote } = useWordNotes(user?.id ?? "");

  const debouncedQ = useDebouncedValue(q);

  useEffect(() => {
    // Load the device's recent queries once the page is mounted.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearchHistory(loadSearchHistory());
  }, []);

  useEffect(() => {
    // Keep the local filter state in sync when the shell search navigates here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQ(searchParams.get("q") ?? "");
    setLevel((searchParams.get("level") as Level) || "all");
    setTopic(searchParams.get("topic") ?? "all");
    setStatus("all");
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetchDecks()
      .then((res) => {
        if (!alive) return;
        setUserDecks(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user]);

  const learnedTotal = useMemo(
    () => Object.keys(progress.wordProgress).length,
    [progress.wordProgress]
  );

  const masteredTotal = useMemo(
    () => Object.values(progress.wordProgress).filter((record) => record.mastered).length,
    [progress.wordProgress]
  );

  const dueTotal = useMemo(
    () => Object.values(progress.wordProgress).filter((record) => isDue(record)).length,
    [progress.wordProgress]
  );

  // Signed-in accounts filter on the server from their schedule; a guest keeps
  // the schedule only on this device, so their ids are shipped with the query.
  const guestProgressIds = useMemo(() => {
    if (status === "all" || user) return undefined;
    if (status === "personal") return ["__no-personal__"];
    const ids = Object.values(progress.wordProgress)
      .filter((record) => {
        if (status === "learned") return true;
        if (status === "mastered") return record.mastered;
        return isDue(record);
      })
      .map((record) => record.wordId);
    // An empty list must not degrade into "no ids filter" and show everything.
    return ids.length ? ids : ["__no-progress__"];
  }, [progress.wordProgress, status, user]);

  const { words, total, loading, error, hasMore, source, reload } = useWords({
    q: debouncedQ,
    level,
    topic,
    type,
    sort,
    deck: deckId !== "all" ? deckId : undefined,
    collection: status !== "all" && user ? status : undefined,
    ids: guestProgressIds,
    page,
    limit: PAGE_SIZE,
  });

  const { meaningOf, ready } = useLocalizedMeanings(words, language);

  const learnedCount = useMemo(
    () => words.filter((word) => progress.wordProgress[word.id]).length,
    [words, progress.wordProgress]
  );

  const selectedRecord = selected ? progress.wordProgress[selected.id] : undefined;

  const handleLearn = (word: Word) => {
    playSfx("learn-button");
    learnWord(word.id, { level: word.level, topic: word.topic, word: word.word });
    setLearnedNotice(t("vocabulary.learnedNotice", { word: word.word }));
    window.setTimeout(() => setLearnedNotice(""), 2600);
  };

  const handleDelete = (word: Word) => {
    setWordToDelete(word);
  };

  const handleConfirmDelete = async () => {
    if (!wordToDelete) return;
    setDeleting(true);
    try {
      await deleteWord(wordToDelete.id);
      setWordToDelete(null);
      setSelected(null);
      reload();
    } catch {
      window.alert(t("vocabulary.deleteFailed") || "Không thể xóa từ này.");
    } finally {
      setDeleting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /** Saves the current query to the device's recent-search list. */
  const rememberSearch = (term: string) => {
    if (!term.trim()) return;
    setSearchHistory(pushSearchHistory(term));
  };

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

  const typeOptions = useMemo(
    () => [
      { value: "all", label: `${t("common.type")}: ${t("common.all")}` },
      { value: "word", label: t("type.word") },
      { value: "phrase", label: t("type.phrase") },
      { value: "idiom", label: t("type.idiom") },
      { value: "phrasal-verb", label: t("type.phrasalVerb") },
    ],
    [t]
  );

  const sortOptions = useMemo(
    () => [
      { value: "az", label: t("vocabulary.sortAz") },
      { value: "za", label: t("vocabulary.sortZa") },
      { value: "level", label: t("vocabulary.sortLevel") },
      { value: "newest", label: t("vocabulary.sortNewest") },
    ],
    [t]
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              <BookOpen size={12} /> {t("nav.dictionary")}
            </Badge>
            <Badge tone="mint">
              <Layers size={12} /> {total.toLocaleString()} {t("common.words")}
            </Badge>
            {source && (
              <Badge tone={source === "mongodb" ? "sky" : "sun"}>
                {source === "mongodb" ? "MongoDB" : "Offline"}
              </Badge>
            )}
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("dictionary.title")}</h1>
          <p className="mt-1 text-sm font-medium text-muted">{t("dictionary.subtitle", { count: total.toLocaleString() })}</p>
        </div>
        <Link href="/add">
          <Button>
            <Plus size={16} /> {t("dictionary.add")}
          </Button>
        </Link>
      </header>

      {/* `relative z-20` keeps the filter dropdowns above the result cards. */}
      <Card className="relative z-20 p-4">
        <div className="relative">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
            onFocus={() => {
              setSearchHistory(loadSearchHistory());
              setSearchOpen(true);
            }}
            onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                rememberSearch(q);
                setSearchOpen(false);
              }
              if (event.key === "Escape") setSearchOpen(false);
            }}
            placeholder={t("common.search")}
            className="h-12 w-full rounded-2xl border border-line bg-cream pl-11 pr-10 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
          />
          {q && (
            <button
              onClick={() => {
                setQ("");
                setPage(1);
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg bg-paper p-1 text-muted hover:text-ink"
            >
              <X size={15} />
            </button>
          )}
          {searchOpen && searchHistory.length > 0 && (
            <div
              className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-line bg-paper p-1.5 shadow-soft"
              onMouseDown={(event) => event.preventDefault()}
            >
              <div className="flex items-center justify-between px-2 py-1">
                <span className="inline-flex items-center gap-1 text-2xs font-extrabold uppercase tracking-wider text-muted">
                  <History size={12} /> {t("vocabulary.recentSearches")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearSearchHistory();
                    setSearchHistory([]);
                    setSearchOpen(false);
                  }}
                  className="rounded-lg px-1.5 py-0.5 text-2xs font-bold text-muted transition-colors hover:bg-cream hover:text-ink"
                >
                  {t("vocabulary.clearHistory")}
                </button>
              </div>
              {searchHistory.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setQ(term);
                    setPage(1);
                    setSearchOpen(false);
                    setSearchHistory(pushSearchHistory(term));
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm font-semibold text-ink transition-colors hover:bg-cream"
                >
                  <History size={14} className="shrink-0 text-muted" />
                  <span className="truncate">{term}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-2xs font-extrabold uppercase tracking-wider text-muted">
            <Filter size={12} /> {t("common.level")}
          </span>
          <button
            onClick={() => {
              setLevel("all");
              setPage(1);
            }}
            className={`rounded-lg px-2.5 py-1.5 text-2xs font-extrabold transition-colors ${level === "all" ? "bg-primary text-white" : "bg-cream text-muted hover:text-ink"}`}
          >
            {t("common.all")}
          </button>
          {LEVEL_ORDER.map((item) => (
            <button
              key={item}
              onClick={() => {
                setLevel(item);
                setPage(1);
              }}
              className={`rounded-lg px-2.5 py-1.5 text-2xs font-extrabold transition-colors ${level === item ? "bg-primary text-white" : "bg-cream text-muted hover:text-ink"}`}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line/60 pt-2.5">
          <span className="inline-flex items-center gap-1 text-2xs font-extrabold uppercase tracking-wider text-muted">
            <Target size={12} /> {t("vocabulary.status")}
          </span>
          {(
            [
              { value: "all", label: t("collection.all"), count: undefined },
              { value: "learned", label: t("collection.learned"), count: learnedTotal },
              { value: "mastered", label: t("collection.mastered"), count: masteredTotal },
              { value: "due", label: t("collection.due"), count: dueTotal },
              { value: "personal", label: t("collection.personal"), count: undefined },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => {
                setStatus(item.value);
                setPage(1);
              }}
              className={`rounded-lg px-2.5 py-1.5 text-2xs font-extrabold transition-colors ${
                status === item.value
                  ? "bg-primary text-white"
                  : "bg-cream text-muted hover:text-ink"
              }`}
            >
              {item.label}
              {typeof item.count === "number" && (
                <span className={status === item.value ? "ml-1 text-white/70" : "ml-1 text-muted/60"}>
                  {item.count.toLocaleString()}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Select
            value={topic}
            options={topicOptions}
            onChange={(next) => {
              setTopic(next);
              setPage(1);
            }}
            ariaLabel={t("common.topic")}
            searchable
            searchPlaceholder={t("common.searchTopic")}
            emptyLabel={t("common.noResults")}
          />
          <Select
            value={type}
            options={typeOptions}
            onChange={(next) => {
              setType(next as WordType | "all");
              setPage(1);
            }}
            ariaLabel={t("common.type")}
          />
          <Select
            value={sort}
            options={sortOptions}
            onChange={(next) => {
              setSort(next as typeof sort);
              setPage(1);
            }}
            ariaLabel={t("common.sort")}
          />
        </div>

        {user && userDecks.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line/60 pt-2.5">
            <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">
              {t("nav.decks")}:
            </span>
            <select
              value={deckId}
              onChange={(e) => {
                setDeckId(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded-xl border border-line bg-cream/70 px-2.5 text-xs font-semibold text-ink outline-none transition focus:border-primary"
            >
              <option value="all">{t("common.all")}</option>
              {userDecks.map((d) => (
                <option key={d.id} value={d.id}>
                  📁 {d.name} ({d.wordIds?.length ?? 0})
                </option>
              ))}
            </select>
            {deckId !== "all" && (
              <button
                type="button"
                onClick={() => setDeckId("all")}
                className="text-2xs font-bold text-primary hover:underline"
              >
                {t("common.reset")}
              </button>
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-muted">
          <span>
            {loading ? t("common.loading") : `${words.length} / ${total.toLocaleString()} ${t("common.words")}`}
            {learnedCount > 0 && (
              <span className="ml-2 text-[#178f86]">· {t("vocabulary.learnedInPage", { count: learnedCount })}</span>
            )}
          </span>
          {(q || level !== "all" || topic !== "all" || type !== "all" || deckId !== "all" || status !== "all") && (
            <button
              onClick={() => {
                setQ("");
                setLevel("all");
                setTopic("all");
                setType("all");
                setDeckId("all");
                setStatus("all");
                setPage(1);
              }}
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              <X size={12} /> {t("vocabulary.filtersClear")}
            </button>
          )}
        </div>
      </Card>

      {error && <div className="rounded-2xl bg-coral-soft px-4 py-3 text-xs font-bold text-[#b4442a]">{error}</div>}

      {loading ? (
        <WordGridSkeleton count={6} />
      ) : words.length ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {words.map((word) => {
              const record = progress.wordProgress[word.id];
              return (
                <div
                  key={word.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelected(word)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelected(word);
                    }
                  }}
                  className="card-surface group cursor-pointer overflow-hidden rounded-[24px] p-0 text-left transition-transform duration-300 hover:scale-[1.01] focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 motion-reduce:hover:scale-100"
                >
                  <div className="flex gap-3 p-3">
                    <WordImage word={word} className="h-24 w-24 shrink-0 rounded-2xl" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <LevelBadge level={word.level} />
                        <TopicBadge topic={word.topic} />
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <p className="truncate font-display text-lg font-extrabold text-ink">{word.word}</p>
                        <AudioButton word={word} className="shrink-0 px-1.5 py-1" />
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs font-semibold leading-relaxed text-muted">
                        {ready(word.id) ? meaningOf(word) : <Skeleton className="h-3 w-32" />}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="text-2xs font-bold text-muted/70">{posLabel(word, t, language)}</span>
                        {record && (
                          <Badge tone={record.mastered ? "mint" : "primary"}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={stepInfo(record.step).icon}
                              alt=""
                              loading="lazy"
                              className="h-4 w-4 shrink-0 rounded-full object-cover"
                            />
                            {record.mastered ? t("common.mastered") : t("vocabulary.stepLabel", { step: record.step })}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  {word.example && (
                    <p className="truncate border-t border-line/70 bg-cream/40 px-3 py-2 text-xs font-medium italic text-muted">
                      “{word.example}”
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>
              <ChevronLeft size={15} /> {t("vocabulary.prev")}
            </Button>
            <span className="rounded-xl bg-paper px-3 py-2 text-xs font-extrabold text-muted shadow-sm">
              {page} / {totalPages}
            </span>
            <Button variant="outline" size="sm" onClick={() => setPage((value) => value + 1)} disabled={!hasMore}>
              {t("vocabulary.next")} <ChevronRight size={15} />
            </Button>
          </div>
        </>
      ) : (
        <EmptyState
          emoji="🔎"
          title={t("vocabulary.empty")}
          description={
            total === 0 && !debouncedQ
              ? t("vocabulary.seedEmpty")
              : t("vocabulary.emptyDesc")
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setQ("");
                  setLevel("all");
                  setTopic("all");
                  setType("all");
                  setStatus("all");
                  setPage(1);
                }}
              >
                {t("vocabulary.filtersClear")}
              </Button>
              <Link href="/add">
                <Button>
                  <Plus size={16} /> {t("dictionary.add")}
                </Button>
              </Link>
            </div>
          }
        />
      )}

      {learnedNotice && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-ink px-4 py-2.5 text-xs font-extrabold text-white shadow-soft lg:bottom-8">
          <BookOpen size={14} className="mr-1 inline text-sun" /> {learnedNotice}
        </div>
      )}

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={t("dictionary.detail")} wide>
        {selected && (
          <div className="grid gap-4 sm:grid-cols-[0.85fr_1.15fr]">
            <div>
              <WordImage word={selected} className="h-48 w-full rounded-2xl sm:h-56" />
              <div className="mt-3 flex flex-wrap gap-1.5">
                <LevelBadge level={selected.level} />
                <TopicBadge topic={selected.topic} />
                <Badge tone="neutral">{posLabel(selected, t, language)}</Badge>
              </div>
              {selectedRecord ? (
                <div className="mt-3 rounded-2xl bg-primary-soft/60 p-3">
                  <p className="text-2xs font-extrabold uppercase tracking-wider text-primary">{t("vocabulary.reviewSchedule")}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-extrabold text-ink">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={stepInfo(selectedRecord.step).icon}
                      alt=""
                      loading="lazy"
                      className="h-5 w-5 shrink-0 rounded-full object-cover"
                    />
                    {t("vocabulary.stepLabel", { step: selectedRecord.step })} · {stepDelayLabel(selectedRecord.step, t)}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-muted">
                    {selectedRecord.mastered
                      ? t("vocabulary.masteredFull")
                      : selectedRecord.nextReviewAt
                        ? t("vocabulary.nextReviewAt", { time: relativeTime(selectedRecord.nextReviewAt, language) })
                        : t("vocabulary.waitingSchedule")}
                  </p>
                  <ProgressBar value={selectedRecord.step} total={5} className="mt-2" />
                  <div className="mt-2 flex gap-3 text-2xs font-bold text-muted">
                    <span>✓ {selectedRecord.timesCorrect}</span>
                    <span>✗ {selectedRecord.timesWrong}</span>
                  </div>
                </div>
              ) : (
                <Button onClick={() => handleLearn(selected)} className="mt-3 w-full">
                  <BookOpen size={16} /> {t("vocabulary.learnThis")}
                </Button>
              )}
              {Boolean(user && selected.personal) && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingPersonalWord(selected)}
                    className="mt-2 w-full justify-center"
                  >
                    <Edit2 size={14} /> Chỉnh sửa từ này
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => handleDelete(selected)} disabled={deleting} className="mt-1.5 w-full">
                    <Trash2 size={14} /> {deleting ? t("vocabulary.deleting") : t("vocabulary.deleteWord")}
                  </Button>
                </>
              )}

              <div className="mt-2.5 flex flex-col gap-1.5">
                {user && !selected.personal && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full justify-center"
                    onClick={() => setDeckWord(selected)}
                  >
                    <Folder size={14} className="text-primary" /> {t("decks.addToDeck")}
                  </Button>
                )}
                {!selected.personal && (
                  <button
                    type="button"
                    onClick={() => setReportWord(selected)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-line/80 py-2 text-2xs font-extrabold text-muted transition hover:bg-cream hover:text-ink"
                  >
                    <Flag size={13} className="text-[#b4442a]" /> {t("report.button")}
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <h2 className="font-display text-3xl font-extrabold leading-tight text-ink">{selected.word}</h2>
                <p className="mt-1 font-mono text-sm font-bold text-muted">
                  {selected.phoneticUs || selected.phoneticUk || "—"}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <AudioButton word={selected} />
                  <AudioButton word={selected} slow label={t("common.slow")} />
                </div>
              </div>

              <div>
                <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">{t("common.meaning")}</p>
                <p className="mt-1 text-base font-extrabold leading-snug text-ink">
                  {ready(selected.id) ? (
                    meaningOf(selected)
                  ) : (
                    <Skeleton className="h-4 w-40" />
                  )}
                </p>
                {selected.definition && <p className="mt-1 text-xs font-medium italic leading-relaxed text-muted">{selected.definition}</p>}
              </div>

              {selected.example && (
                <div className="rounded-2xl bg-cream p-3">
                  <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("common.example")}</p>
                  <p className="mt-1 text-sm font-semibold italic leading-relaxed text-ink">“{selected.example}”</p>
                  {language === "vi" && selected.exampleTranslation && (
                    <p className="mt-1 text-xs font-medium leading-relaxed text-muted">{selected.exampleTranslation}</p>
                  )}
                </div>
              )}

              <WordNote
                key={selected.id}
                note={noteFor(selected.id)}
                onSave={(value) => saveNote(selected.id, value)}
              />

              {(selected.synonyms.length > 0 || selected.antonyms.length > 0 || selected.collocations.length > 0) && (
                <div className="space-y-2">
                  {selected.synonyms.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("vocabulary.synonyms")}</span>
                      {selected.synonyms.map((value) => <Badge key={value} tone="mint">{value}</Badge>)}
                    </div>
                  )}
                  {selected.antonyms.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("vocabulary.antonyms")}</span>
                      {selected.antonyms.map((value) => <Badge key={value} tone="coral">{value}</Badge>)}
                    </div>
                  )}
                  {selected.collocations.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">{t("vocabulary.collocations")}</span>
                      {selected.collocations.map((value) => <Badge key={value} tone="sun">{value}</Badge>)}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <span className="text-2xs font-bold text-muted">
                  {t("vocabulary.source")}: {selected.source} · {selected.imageCredit || "Lexio"}
                </span>
                <Link href="/learn">
                  <Button variant="ghost" size="sm">
                    {t("vocabulary.learnMore")} <ArrowRight size={14} />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ReportWordModal
        word={reportWord}
        isOpen={Boolean(reportWord)}
        onClose={() => setReportWord(null)}
      />

      <EditWordModal
        key={`${editingPersonalWord ? "edit" : "closed"}-${editingPersonalWord?.id ?? ""}`}
        open={Boolean(editingPersonalWord)}
        word={editingPersonalWord}
        onClose={() => setEditingPersonalWord(null)}
        onSaved={(updated) => {
          if (selected?.id === updated.id) setSelected(updated);
          void reload();
        }}
      />

      <AddToDeckModal
        word={deckWord}
        isOpen={Boolean(deckWord)}
        onClose={() => setDeckWord(null)}
      />

      {/* Confirm Delete Personal Word Modal */}
      <ConfirmDialog
        open={Boolean(wordToDelete)}
        title={t("vocabulary.deleteWord") || "Xác nhận xóa từ"}
        description={
          t("vocabulary.deleteConfirm") ||
          "Bạn có chắc chắn muốn xóa từ vựng này khỏi danh sách từ của bạn không? Hành động này không thể hoàn tác."
        }
        primaryAction={{
          label: deleting ? t("vocabulary.deleting") : t("common.delete") || "Xóa từ vựng",
          tone: "danger",
          pending: deleting,
          onClick: () => void handleConfirmDelete(),
        }}
        secondaryAction={{ label: t("common.cancel"), onClick: () => setWordToDelete(null) }}
        onDismiss={() => setWordToDelete(null)}
      >
        {wordToDelete && (
          <div className="rounded-2xl border border-line bg-cream p-4">
            <p className="font-display text-lg font-extrabold text-ink">{wordToDelete.word}</p>
            <p className="text-sm font-semibold text-muted">{wordToDelete.meaning}</p>
            {wordToDelete.phoneticUs && (
              <p className="mt-1 font-mono text-xs font-semibold text-muted">{wordToDelete.phoneticUs}</p>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}

export default function VocabularyPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-5">
          <Skeleton className="h-24 rounded-[26px]" />
          <WordGridSkeleton count={6} />
        </div>
      }
    >
      <VocabularyInner />
    </Suspense>
  );
}
