"use client";

import { notFound } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  FileUp,
  History,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useAuth, useSettings } from "@/components/providers";
import { FormSkeleton, WordGridSkeleton } from "@/components/skeletons";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LevelBadge,
  Modal,
  Segmented,
  Select,
  Spinner,
  TopicBadge,
} from "@/components/ui";
import { LEVEL_ORDER, TOPIC_KEYS, topicInfo, topicName } from "@/data/topics";
import AdminWordEditorModal from "@/components/AdminWordEditorModal";
import {
  deleteAdminWord,
  adminWordsExportUrl,
  bulkDeleteAdminWords,
  bulkUpdateAdminWords,
  fetchAdminWordHistory,
  fetchAdminWords,
  importAdminWords,
  restoreAdminWordRevision,
  type AdminWordImportSummary,
} from "@/lib/api";
import {
  type AdminWord,
  type AdminWordScope,
  type AdminWordsResponse,
  type Level,
  type WordRevision,
} from "@/lib/types";
import { useDebouncedValue } from "@/lib/use-words";
import { formatDateTime } from "@/lib/utils";

const PAGE_SIZE = 20;

const SOURCES = ["all", "manual", "seed", "curated", "oxford", "cefr"];

/**
 * API failures arrive as short codes. Rate limiting is the one a person can
 * actually act on, so it gets a translated sentence instead of "rate_limited".
 */
function errorMessage(cause: unknown, fallback: string, rateLimited: string) {
  const message = cause instanceof Error ? cause.message : fallback;
  return message === "rate_limited" ? rateLimited : message;
}

export default function AdminPage() {
  const { t, language } = useSettings();
  const { user, ready } = useAuth();
  const isAdmin = ready && user?.role === "admin";

  const [q, setQ] = useState("");
  const [scope, setScope] = useState<AdminWordScope>("all");
  const [level, setLevel] = useState<Level | "all">("all");
  const [topic, setTopic] = useState("all");
  const [source, setSource] = useState("all");
  const [sort, setSort] = useState<"newest" | "az" | "za" | "level">("newest");
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);

  const [data, setData] = useState<AdminWordsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<AdminWord | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminWord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<AdminWordImportSummary | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Bulk editing works on a selection of rows; "select all matching" widens it
  // from the visible page to the whole filtered result set.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  // Rows explicitly unchecked after "select all matching" — kept as a
  // subtraction so the action still covers rows on pages we never loaded.
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [bulkField, setBulkField] = useState<"level" | "topic">("level");
  const [bulkValue, setBulkValue] = useState("A1");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Version history drawer.
  const [historyWord, setHistoryWord] = useState<AdminWord | null>(null);
  const [historyRevisions, setHistoryRevisions] = useState<WordRevision[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyBusy, setHistoryBusy] = useState("");

  const words = data?.words ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const rowKey = useCallback(
    (word: Pick<AdminWord, "id" | "collection" | "ownerId">) =>
      `${word.collection}-${word.ownerId ?? "root"}-${word.id}`,
    []
  );

  const debouncedQ = useDebouncedValue(q);

  // A silent pass refetches the current page without swapping it for the
  // skeleton, so saving many words in a row never flashes the whole table.
  const silentRef = useRef(false);

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    // Fetching mirrors the filter state; the loading flag intentionally flips
    // as soon as the query changes — unless this run is a background sync.
    if (silentRef.current) {
      silentRef.current = false;
    } else {
      setLoading(true);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError("");
    // A filter or page change invalidates the old selection.
    setSelected(new Set());
    setExcluded(new Set());
    setSelectAllMatching(false);
    fetchAdminWords({ q: debouncedQ, scope, level, topic, source, sort, page, limit: PAGE_SIZE })
      .then((response) => {
        if (!alive) return;
        setData(response);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(errorMessage(cause, t("admin.loadFailed"), t("common.rateLimited")));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [debouncedQ, isAdmin, level, page, scope, sort, source, t, tick, topic]);

  const resetPage = useCallback(() => setPage(1), []);

  const openCreate = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (word: AdminWord) => {
    setEditing(word);
    setEditorOpen(true);
  };

  /**
   * Re-syncs the page with the server. `refresh` is used after a write: the row
   * is already patched in place, so the refetch only fixes ordering and counts
   * and must not show the loading skeleton.
   */
  const refresh = useCallback(
    (message: string, resetTo?: number) => {
      setNotice(message);
      silentRef.current = true;
      if (resetTo !== undefined) setPage(resetTo);
      setTick((value) => value + 1);
    },
    []
  );

  const exportHref = useMemo(
    () => adminWordsExportUrl({ q, level, topic, source, scope, sort }),
    [q, level, topic, source, scope, sort]
  );

  /** A plain anchor click keeps the cookie auth and lets the browser save the file. */
  const exportWords = () => {
    const link = document.createElement("a");
    link.href = exportHref;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const openImport = () => {
    setImportResult(null);
    setError("");
    setImportOpen(true);
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImporting(true);
    setError("");
    setNotice("");
    setImportResult(null);
    try {
      const summary = await importAdminWords(file);
      setImportResult(summary);
      refresh(t("admin.importDone", { created: summary.created, updated: summary.updated }));
    } catch (cause) {
      setError(errorMessage(cause, t("admin.importFailed"), t("common.rateLimited")));
    }
    setImporting(false);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;

    setDeleting(true);
    setError("");

    try {
      await deleteAdminWord(pendingDelete.id, pendingDelete.ownerId);

      setData((current) => {
        if (!current) return current;

        return {
          ...current,
          words: current.words.filter(
              (word) =>
                  !(
                      word.id === pendingDelete.id &&
                      word.collection === pendingDelete.collection &&
                      word.ownerId === pendingDelete.ownerId
                  )
          ),
          total: Math.max(0, current.total - 1),
        };
      });

      if (data?.words.length === 1 && page > 1) {
        setPage((current) => Math.max(1, current - 1));
      }

      setPendingDelete(null);
      setNotice(t("admin.deleted"));
    } catch (cause) {
      setError(
          errorMessage(cause, t("admin.deleteFailed"), t("common.rateLimited"))
      );
    } finally {
      setDeleting(false);
    }
  };

  const isWordSelected = (word: AdminWord) => {
    const key = rowKey(word);
    return selectAllMatching ? !excluded.has(key) : selected.has(key);
  };
  const allPageSelected = words.length > 0 && words.every(isWordSelected);
  const selectedCount = selectAllMatching
    ? Math.max(0, total - excluded.size)
    : selected.size;

  const toggleWord = (word: AdminWord) => {
    const key = rowKey(word);
    if (selectAllMatching) {
      setExcluded((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const togglePage = () => {
    if (selectAllMatching) {
      const pageKeys = words.map(rowKey);
      const everySelected = pageKeys.every((key) => !excluded.has(key));
      setExcluded((current) => {
        const next = new Set(current);
        for (const key of pageKeys) {
          if (everySelected) next.add(key);
          else next.delete(key);
        }
        return next;
      });
      return;
    }
    setSelected((current) => {
      if (words.length && words.every((word) => current.has(rowKey(word)))) {
        return new Set();
      }
      return new Set(words.map(rowKey));
    });
  };

  const clearSelection = () => {
    setSelected(new Set());
    setExcluded(new Set());
    setSelectAllMatching(false);
  };

  const applyBulk = async () => {
    const value = bulkValue.trim();
    if (!value) {
      setError(t("admin.bulkNoValue"));
      return;
    }
    if (!selectedCount) return;

    setBulkBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await bulkUpdateAdminWords({
        patch: bulkField === "level" ? { level: value as Level } : { topic: value },
        targets: selectAllMatching
          ? undefined
          : words
              .filter((word) => selected.has(rowKey(word)))
              .map((word) => ({ id: word.id, ownerId: word.ownerId })),
        exclude: selectAllMatching
          ? words
              .filter((word) => excluded.has(rowKey(word)))
              .map((word) => ({ id: word.id, ownerId: word.ownerId }))
          : undefined,
        selectAll: selectAllMatching,
        filter: selectAllMatching
          ? { q: debouncedQ, level, topic, source, scope }
          : undefined,
      });
      clearSelection();
      refresh(t("admin.bulkDone", { count: result.updated }), 1);
    } catch (cause) {
      setError(errorMessage(cause, t("admin.bulkFailed"), t("common.rateLimited")));
    } finally {
      setBulkBusy(false);
    }
  };

  const confirmBulkDelete = async () => {
    if (!selectedCount) return;
    setBulkDeleting(true);
    setError("");
    setNotice("");
    try {
      const result = await bulkDeleteAdminWords({
        targets: selectAllMatching
          ? undefined
          : words
              .filter((word) => selected.has(rowKey(word)))
              .map((word) => ({ id: word.id, ownerId: word.ownerId })),
        exclude: selectAllMatching
          ? words
              .filter((word) => excluded.has(rowKey(word)))
              .map((word) => ({ id: word.id, ownerId: word.ownerId }))
          : undefined,
        selectAll: selectAllMatching,
        filter: selectAllMatching
          ? { q: debouncedQ, level, topic, source, scope }
          : undefined,
      });
      setBulkDeleteOpen(false);
      clearSelection();
      refresh(t("admin.bulkDeleteDone", { count: result.deleted }), 1);
    } catch (cause) {
      setError(
        errorMessage(cause, t("admin.bulkDeleteFailed"), t("common.rateLimited"))
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const openHistory = async (word: AdminWord) => {
    setHistoryWord(word);
    setHistoryRevisions([]);
    setHistoryLoading(true);
    setError("");
    try {
      setHistoryRevisions(await fetchAdminWordHistory(word.id, word.ownerId));
    } catch (cause) {
      setError(errorMessage(cause, t("admin.historyLoadFailed"), t("common.rateLimited")));
    } finally {
      setHistoryLoading(false);
    }
  };

  const undoRevision = async (revision: WordRevision) => {
    if (!historyWord) return;
    setHistoryBusy(revision.id);
    setError("");
    try {
      const restored = await restoreAdminWordRevision(
        historyWord.id,
        revision.id,
        historyWord.ownerId
      );
      if (restored) {
        setData((current) =>
          current
            ? {
                ...current,
                words: current.words.map((word) =>
                  rowKey(word) === rowKey(historyWord)
                    ? {
                        ...word,
                        ...restored,
                        collection: word.collection,
                        ownerId: word.ownerId,
                      }
                    : word
                ),
              }
            : current
        );
        setHistoryRevisions(
          await fetchAdminWordHistory(historyWord.id, historyWord.ownerId)
        );
      } else {
        // Undoing a create removes the word again.
        setData((current) =>
          current
            ? {
                ...current,
                words: current.words.filter(
                  (word) => rowKey(word) !== rowKey(historyWord)
                ),
                total: Math.max(0, current.total - 1),
              }
            : current
        );
        setHistoryWord(null);
      }
      refresh(t("admin.undoDone"));
    } catch (cause) {
      setError(errorMessage(cause, t("admin.undoFailed"), t("common.rateLimited")));
    } finally {
      setHistoryBusy("");
    }
  };

  const levelOptions = useMemo(
    () => [{ value: "all", label: `${t("common.level")}: ${t("common.all")}` }, ...LEVEL_ORDER.map((item) => ({ value: item, label: item }))],
    [t]
  );
  const topicOptions = useMemo(
    () => [
      { value: "all", label: `${t("common.topic")}: ${t("common.all")}` },
      ...TOPIC_KEYS.map((key) => ({ value: key, label: topicName(key, language), icon: topicInfo(key).icon })),
    ],
    [language, t]
  );
  const sourceOptions = useMemo(
    () => SOURCES.map((value) => ({ value, label: value === "all" ? t("common.all") : value })),
    [t]
  );
  const sortOptions = useMemo(
    () => [
      { value: "newest", label: t("vocabulary.sortNewest") },
      { value: "az", label: t("vocabulary.sortAz") },
      { value: "za", label: t("vocabulary.sortZa") },
      { value: "level", label: t("vocabulary.sortLevel") },
    ],
    [t]
  );
  const scopeOptions = useMemo(
    () => [
      { value: "all" as const, label: t("admin.scope.all") },
      { value: "dictionary" as const, label: t("admin.scope.dictionary") },
      { value: "personal" as const, label: t("admin.scope.personal") },
    ],
    [t]
  );
  const bulkFieldOptions = useMemo(
    () => [
      { value: "level", label: t("admin.bulkLevel") },
      { value: "topic", label: t("admin.bulkTopic") },
    ],
    [t]
  );
  const bulkValueOptions = useMemo(() => {
    if (bulkField === "level") {
      return LEVEL_ORDER.map((item) => ({ value: item, label: item }));
    }
    return TOPIC_KEYS.map((key) => ({
      value: key,
      label: topicName(key, language),
      icon: topicInfo(key).icon,
    }));
  }, [bulkField, language]);

  const dateLocale =
    language === "zh" ? "zh-CN" : language === "en" ? "en-US" : "vi-VN";

  const revisionTone = (
    action: WordRevision["action"]
  ): "primary" | "mint" | "coral" | "sun" => {
    if (action === "create") return "mint";
    if (action === "delete") return "coral";
    if (action === "restore") return "sun";
    return "primary";
  };

  if (!ready) return <FormSkeleton />;

  if (!isAdmin) {
    notFound();
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              <ShieldCheck size={12} /> {t("nav.admin")}
            </Badge>
            <Badge tone="mint">{t("admin.count", { count: total })}</Badge>
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("admin.title")}</h1>
          <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">{t("admin.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={exportWords} title={t("admin.exportHint")}>
            <FileDown size={16} /> {t("admin.export")}
          </Button>
          <Button variant="outline" onClick={openImport}>
            <FileUp size={16} /> {t("admin.import")}
          </Button>
          <Button size="lg" onClick={openCreate}>
            <Plus size={17} /> {t("admin.create")}
          </Button>
        </div>
      </header>

      <Card className="relative z-20 space-y-3 p-3.5 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(event) => {
                setQ(event.target.value);
                resetPage();
              }}
              placeholder={t("admin.search")}
              className="h-11 w-full rounded-2xl border border-line bg-cream pl-10 pr-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setTick((value) => value + 1)} disabled={loading}>
              {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              <span className="hidden sm:inline">{t("admin.refresh")}</span>
            </Button>
            <Select
              value={sort}
              options={sortOptions}
              onChange={(value) => {
                setSort(value as typeof sort);
                resetPage();
              }}
              ariaLabel={t("common.sort")}
              className="min-w-36 flex-1 sm:flex-none"
              size="sm"
            />
          </div>
        </div>

        <div className="-mx-1 overflow-x-auto px-1 no-scrollbar">
          <Segmented
            options={scopeOptions}
            value={scope}
            onChange={(value) => {
              setScope(value);
              resetPage();
            }}
            className="whitespace-nowrap"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Select
            value={level}
            options={levelOptions}
            onChange={(value) => {
              setLevel(value as Level | "all");
              resetPage();
            }}
            ariaLabel={t("common.level")}
            size="sm"
          />
          <Select
            value={topic}
            options={topicOptions}
            onChange={(value) => {
              setTopic(value);
              resetPage();
            }}
            ariaLabel={t("common.topic")}
            size="sm"
            searchable
            searchPlaceholder={t("common.searchTopic")}
            emptyLabel={t("common.noResults")}
          />
          <Select
            value={source}
            options={sourceOptions}
            onChange={(value) => {
              setSource(value);
              resetPage();
            }}
            ariaLabel={t("admin.source")}
            size="sm"
          />
          <div className="flex items-center justify-end rounded-2xl bg-cream px-3 text-2xs font-extrabold text-muted">
            {t("admin.count", { count: total })}
          </div>
        </div>
      </Card>

      {notice && (
        <div className="rounded-2xl bg-mint-soft px-4 py-3 text-sm font-bold text-[#178f86]">{notice}</div>
      )}
      {error && (
        <div className="rounded-2xl bg-coral-soft px-4 py-3 text-sm font-bold text-[#b4442a]">{error}</div>
      )}

      {selectedCount > 0 && (
        <Card className="relative z-20 flex flex-wrap items-center gap-2 border-primary/30 bg-primary-soft/40 p-3">
          <Badge tone="primary">
            <Layers size={12} /> {t("admin.selected", { count: selectedCount })}
          </Badge>
          <Select
            value={bulkField}
            options={bulkFieldOptions}
            onChange={(value) => {
              const next = value as "level" | "topic";
              setBulkField(next);
              setBulkValue(next === "level" ? LEVEL_ORDER[0] : TOPIC_KEYS[0]);
            }}
            ariaLabel={t("admin.bulkField")}
            size="sm"
            className="w-36"
          />
          <Select
            value={bulkValue}
            options={bulkValueOptions}
            onChange={setBulkValue}
            ariaLabel={t("admin.bulkValue")}
            size="sm"
            className="w-44"
            searchable={bulkField === "topic"}
            searchPlaceholder={t("common.searchTopic")}
            emptyLabel={t("common.noResults")}
          />
          <Button
            size="sm"
            onClick={() => void applyBulk()}
            disabled={bulkBusy || !bulkValue}
          >
            {bulkBusy ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Layers size={14} />
            )}
            {t("admin.bulkApply")}
          </Button>
          {!selectAllMatching && total > words.length && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setExcluded(new Set());
                setSelectAllMatching(true);
              }}
            >
              {t("admin.bulkSelectAll", { count: total })}
            </Button>
          )}
          {selectAllMatching && (
            <Badge tone="sun">{t("admin.bulkAllMatching")}</Badge>
          )}
          <Button
            size="sm"
            variant="danger"
            onClick={() => setBulkDeleteOpen(true)}
            disabled={bulkBusy || bulkDeleting}
          >
            <Trash2 size={14} /> {t("admin.bulkDelete")}
          </Button>
          <Button size="sm" variant="ghost" onClick={clearSelection} className="ml-auto">
            <X size={14} /> {t("admin.bulkClear")}
          </Button>
        </Card>
      )}

      {loading ? (
        <WordGridSkeleton count={6} />
      ) : words.length === 0 ? (
        <EmptyState
          emoji="🔎"
          title={t("admin.empty")}
          action={
            <Button onClick={openCreate}>
              <Plus size={16} /> {t("admin.create")}
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden overflow-hidden p-0 md:block">
            <table className="w-full table-fixed border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-cream/70 text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">
                  <th className="w-[4%] px-3 py-3">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={togglePage}
                      aria-label={t("admin.selectAll")}
                      className="h-4 w-4 accent-primary"
                    />
                  </th>
                  <th className="w-[34%] px-2 py-3">{t("common.word")}</th>
                  <th className="w-[12%] px-3 py-3">{t("common.level")}</th>
                  <th className="w-[20%] px-3 py-3">{t("common.topic")}</th>
                  <th className="w-[14%] px-3 py-3">{t("admin.collection")}</th>
                  <th className="px-3 py-3 text-right">{t("common.settings")}</th>
                </tr>
              </thead>
              <tbody>
                {words.map((word) => (
                  <tr key={rowKey(word)} className="border-b border-line/70 last:border-0 align-top">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={isWordSelected(word)}
                        onChange={() => toggleWord(word)}
                        aria-label={t("admin.selectWord")}
                        className="h-4 w-4 accent-primary"
                      />
                    </td>
                    <td className="px-2 py-3">
                      <p className="truncate font-display text-sm font-extrabold text-ink">{word.word}</p>
                      <p className="line-clamp-2 text-xs font-semibold text-muted">{word.meaning}</p>
                      <p className="mt-0.5 truncate text-2xs font-bold text-muted/70">
                        {word.source} · {word.id}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <LevelBadge level={word.level} />
                    </td>
                    <td className="px-3 py-3">
                      <TopicBadge topic={word.topic} />
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={word.collection === "personal" ? "sun" : "sky"}>
                        {word.collection === "personal" ? t("admin.collection.personal") : t("admin.collection.dictionary")}
                      </Badge>
                      {word.ownerEmail && (
                        <p className="mt-1 truncate text-2xs font-semibold text-muted" title={word.ownerEmail}>
                          {word.ownerEmail}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openHistory(word)}
                          title={t("admin.history")}
                          className="flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-muted transition-colors hover:bg-sun-soft hover:text-[#a67800]"
                        >
                          <History size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(word)}
                          title={t("admin.editTitle")}
                          className="flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-muted transition-colors hover:bg-primary-soft hover:text-primary"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(word)}
                          title={t("admin.deleteConfirm")}
                          className="flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-muted transition-colors hover:bg-coral-soft hover:text-[#d95736]"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Mobile cards */}
          <div className="space-y-2 md:hidden">
            {words.map((word) => (
              <Card key={rowKey(word)} className="p-3.5">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={isWordSelected(word)}
                    onChange={() => toggleWord(word)}
                    aria-label={t("admin.selectWord")}
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <LevelBadge level={word.level} />
                      <TopicBadge topic={word.topic} />
                      <Badge tone={word.collection === "personal" ? "sun" : "sky"}>
                        {word.collection === "personal" ? t("admin.collection.personal") : t("admin.collection.dictionary")}
                      </Badge>
                    </div>
                    <p className="mt-1.5 truncate font-display text-base font-extrabold text-ink">{word.word}</p>
                    <p className="line-clamp-2 text-xs font-semibold text-muted">{word.meaning}</p>
                    {word.ownerEmail && (
                      <p className="mt-1 truncate text-2xs font-bold text-muted">👤 {word.ownerEmail}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => void openHistory(word)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-cream text-muted transition-colors hover:bg-sun-soft hover:text-[#a67800]"
                      aria-label={t("admin.history")}
                    >
                      <History size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(word)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-cream text-muted transition-colors hover:bg-primary-soft hover:text-primary"
                      aria-label={t("admin.editTitle")}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(word)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-cream text-muted transition-colors hover:bg-coral-soft hover:text-[#d95736]"
                      aria-label={t("admin.deleteConfirm")}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>
              <ChevronLeft size={15} /> {t("common.back")}
            </Button>
            <span className="text-xs font-extrabold text-muted">
              {t("admin.page", { page, total: pageCount })}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pageCount || loading}
              onClick={() => setPage((value) => value + 1)}
            >
              {t("common.next")} <ChevronRight size={15} />
            </Button>
          </div>
        </>
      )}

      <AdminWordEditorModal
        key={`${editorOpen ? "open" : "closed"}-${editing?.collection ?? "new"}-${editing?.id ?? ""}`}
        open={editorOpen}
        initial={editing}
        onClose={() => setEditorOpen(false)}
        onSaved={(message, savedWord) => {
            const wasEditing = Boolean(editing);
            setEditorOpen(false);

            if (savedWord) {
              if (wasEditing) {
                // Patch the row immediately so the table never goes back to the
                // skeleton; the silent refetch below only re-sorts and re-counts.
                setEditing(savedWord);
                setData((current) => {
                  if (!current) return current;

                  return {
                    ...current,
                    words: current.words.map((word) =>
                        word.id === savedWord.id &&
                        word.collection === savedWord.collection &&
                        word.ownerId === savedWord.ownerId
                            ? savedWord
                            : word
                    ),
                  };
                });

                refresh(message);
              } else {
                // A new word is newest, so it belongs on the first page: show it
                // right away and let the silent refetch settle the real order.
                setData((current) =>
                  current && page === 1
                    ? {
                        ...current,
                        words: [savedWord, ...current.words].slice(0, PAGE_SIZE),
                        total: current.total + 1,
                      }
                    : current
                );
                refresh(message, 1);
              }
              return;
            }

            refresh(message);
          }}
      />

      <Modal
        open={Boolean(historyWord)}
        onClose={() => setHistoryWord(null)}
        title={t("admin.historyTitle")}
        wide
      >
        {historyWord && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-cream px-4 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-display text-lg font-extrabold text-ink">
                  {historyWord.word}
                </p>
                <LevelBadge level={historyWord.level} />
                <TopicBadge topic={historyWord.topic} />
              </div>
              <p className="text-sm font-semibold text-muted">{historyWord.meaning}</p>
              <p className="mt-1 text-2xs font-bold text-muted">
                {historyWord.collection === "personal"
                  ? t("admin.collection.personal")
                  : t("admin.collection.dictionary")}
                {historyWord.ownerEmail ? ` · ${historyWord.ownerEmail}` : ""} ·{" "}
                {historyWord.id}
              </p>
            </div>

            <p className="text-xs font-medium leading-relaxed text-muted">
              {t("admin.historyDesc")}
            </p>

            {historyLoading ? (
              <div className="flex items-center justify-center py-10">
                <Spinner className="h-7 w-7" />
              </div>
            ) : historyRevisions.length === 0 ? (
              <EmptyState
                emoji="🕘"
                title={t("admin.historyEmpty")}
                description={t("admin.historyEmptyDesc")}
              />
            ) : (
              <ul className="space-y-2">
                {historyRevisions.map((revision) => (
                  <li
                    key={revision.id}
                    className="rounded-2xl border border-line bg-paper p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={revisionTone(revision.action)}>
                        {t(`admin.historyAction.${revision.action}`)}
                      </Badge>
                      <span className="text-2xs font-bold text-muted">
                        {formatDateTime(revision.createdAt, dateLocale)}
                      </span>
                      <span
                        className="ml-auto max-w-[16rem] truncate text-2xs font-bold text-muted"
                        title={revision.actorEmail}
                      >
                        {revision.actorEmail || t("admin.historyNoActor")}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-ink">
                      {revision.summary}
                    </p>
                    {revision.changedFields.length > 0 && (
                      <p className="mt-0.5 text-2xs font-bold text-muted/80">
                        {revision.changedFields.join(" · ")}
                      </p>
                    )}
                    <div className="mt-2 flex justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void undoRevision(revision)}
                        disabled={Boolean(historyBusy)}
                      >
                        {historyBusy === revision.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Undo2 size={14} />
                        )}
                        {t("admin.undo")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex justify-end border-t border-line pt-3">
              <Button variant="ghost" onClick={() => setHistoryWord(null)}>
                {t("common.close")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={t("admin.deleteTitle")}
      >
        {pendingDelete && (
          <div className="space-y-4">
            <p className="text-sm font-medium leading-relaxed text-muted">
              {t("admin.deleteDesc", {
                word: pendingDelete.word,
                scope:
                  pendingDelete.collection === "personal"
                    ? t("admin.deletePersonal")
                    : t("admin.deleteDictionary"),
              })}
            </p>
            <div className="rounded-2xl bg-cream px-4 py-3">
              <p className="font-display text-lg font-extrabold text-ink">{pendingDelete.word}</p>
              <p className="text-sm font-semibold text-muted">{pendingDelete.meaning}</p>
              {pendingDelete.ownerEmail && (
                <p className="mt-1 text-2xs font-bold text-muted">{t("admin.owner")}: {pendingDelete.ownerEmail}</p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPendingDelete(null)}>
                {t("common.cancel")}
              </Button>
              <Button variant="danger" onClick={confirmDelete} disabled={deleting}>
                {deleting ? <Spinner className="text-white" /> : <Trash2 size={16} />}
                {t("admin.deleteConfirm")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={bulkDeleteOpen}
        onClose={() => {
          if (!bulkDeleting) setBulkDeleteOpen(false);
        }}
        title={t("admin.bulkDeleteTitle")}
      >
        <div className="space-y-4">
          <p className="text-sm font-medium leading-relaxed text-muted">
            {t("admin.bulkDeleteDesc", { count: selectedCount })}
          </p>
          <div className="rounded-2xl bg-coral-soft px-4 py-3 text-xs font-bold text-[#b4442a]">
            {t("admin.bulkDeleteWarning")}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              disabled={bulkDeleting}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => void confirmBulkDelete()}
              disabled={bulkDeleting}
            >
              {bulkDeleting ? <Spinner className="text-white" /> : <Trash2 size={16} />}
              {t("admin.bulkDeleteConfirm")}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Spreadsheet import: template + file picker + a per-row result summary. */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t("admin.importTitle")}
        wide
      >
        <div className="space-y-4">
          <p className="text-sm font-medium leading-relaxed text-muted">{t("admin.importDesc")}</p>

          <div className="rounded-2xl border border-dashed border-line bg-cream p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => fileRef.current?.click()} disabled={importing}>
                {importing ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <FileSpreadsheet size={16} />
                )}
                {importing ? t("admin.importing") : t("admin.chooseFile")}
              </Button>
              <a
                href={adminWordsExportUrl({ template: true })}
                className="text-xs font-extrabold text-primary underline-offset-2 hover:underline"
              >
                {t("admin.downloadTemplate")}
              </a>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={handleImportFile}
            />
            <p className="mt-2 text-2xs font-semibold leading-relaxed text-muted">
              {t("admin.importTypes")}
            </p>
          </div>

          {importResult && (
            <div className="rounded-2xl bg-mint-soft/70 p-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-paper px-2 py-2">
                  <p className="font-display text-lg font-extrabold text-[#178f86]">
                    {importResult.created}
                  </p>
                  <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                    {t("admin.importCreated")}
                  </p>
                </div>
                <div className="rounded-xl bg-paper px-2 py-2">
                  <p className="font-display text-lg font-extrabold text-primary">
                    {importResult.updated}
                  </p>
                  <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                    {t("admin.importUpdated")}
                  </p>
                </div>
                <div className="rounded-xl bg-paper px-2 py-2">
                  <p className="font-display text-lg font-extrabold text-muted">
                    {importResult.skipped}
                  </p>
                  <p className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                    {t("admin.importSkipped")}
                  </p>
                </div>
              </div>

              {importResult.errors.length > 0 && (
                <div className="mt-3 rounded-xl bg-coral-soft/70 p-3">
                  <p className="text-2xs font-extrabold uppercase tracking-wider text-[#b4442a]">
                    {t("admin.importErrors")}
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs font-semibold text-[#a63a22]">
                    {importResult.errors.slice(0, 8).map((item) => (
                      <li key={`${item.row}-${item.message}`}>
                        {t("admin.importRow", { row: item.row })}: {item.message}
                      </li>
                    ))}
                  </ul>
                  {importResult.errors.length > 8 && (
                    <p className="mt-1 text-2xs font-bold text-[#a63a22]">
                      {t("admin.importMoreErrors", { count: importResult.errors.length - 8 })}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="ghost" onClick={() => setImportOpen(false)}>
              {t("common.close")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
