"use client";

import { notFound, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  FileUp,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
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
import {
  createAdminWord,
  deleteAdminWord,
  adminWordsExportUrl,
  fetchAdminWords,
  importAdminWords,
  updateAdminWord,
  type AdminWordImportSummary,
} from "@/lib/api";
import {
  type AdminWord,
  type AdminWordScope,
  type AdminWordsResponse,
  type Level,
  type Word,
  type WordType,
} from "@/lib/types";
import { useDebouncedValue } from "@/lib/use-words";

const PAGE_SIZE = 20;

const EMPTY_FORM = {
  word: "",
  meaning: "",
  definition: "",
  example: "",
  exampleTranslation: "",
  phoneticUs: "",
  phoneticUk: "",
  level: "B1" as Level,
  topic: "general",
  type: "word" as WordType,
  partOfSpeech: "noun",
  imageUrl: "",
  synonyms: "",
  antonyms: "",
  collocations: "",
};

type FormState = typeof EMPTY_FORM;

const SOURCES = ["all", "manual", "seed", "curated", "oxford", "cefr"];

function splitList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function AdminPage() {
  const { t, language } = useSettings();
  const { user, ready } = useAuth();
  const router = useRouter();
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

  const debouncedQ = useDebouncedValue(q);

  // A silent pass refetches the current page without swapping it for the
  // skeleton, so saving many words in a row never flashes the whole table.
  const silentRef = useRef(false);

  useEffect(() => {
    if (ready && !isAdmin) {
      notFound();
    }
  }, [isAdmin, ready]);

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
    fetchAdminWords({ q: debouncedQ, scope, level, topic, source, sort, page, limit: PAGE_SIZE })
      .then((response) => {
        if (!alive) return;
        setData(response);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(cause instanceof Error ? cause.message : t("admin.loadFailed"));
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
      setError(cause instanceof Error ? cause.message : t("admin.importFailed"));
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
          cause instanceof Error ? cause.message : t("admin.deleteFailed")
      );
    } finally {
      setDeleting(false);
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

  if (!ready) return <FormSkeleton />;

  if (!isAdmin) {
    return (
      <Card className="mx-auto max-w-lg p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-soft text-[#d95736]">
          <ShieldCheck size={26} />
        </span>
        <h1 className="mt-4 font-display text-xl font-extrabold text-ink">{t("admin.notAdminTitle")}</h1>
        <p className="mt-2 text-sm font-medium text-muted">{t("admin.notAdminDesc")}</p>
        <Button className="mt-5" onClick={() => router.replace("/")}>
          {t("admin.backHome")}
        </Button>
      </Card>
    );
  }

  const words = data?.words ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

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
                  <th className="w-[38%] px-4 py-3">{t("common.word")}</th>
                  <th className="w-[12%] px-3 py-3">{t("common.level")}</th>
                  <th className="w-[20%] px-3 py-3">{t("common.topic")}</th>
                  <th className="w-[14%] px-3 py-3">{t("admin.collection")}</th>
                  <th className="px-3 py-3 text-right">{t("common.settings")}</th>
                </tr>
              </thead>
              <tbody>
                {words.map((word) => (
                  <tr key={`${word.collection}-${word.ownerId ?? "root"}-${word.id}`} className="border-b border-line/70 last:border-0 align-top">
                    <td className="px-4 py-3">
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
              <Card key={`${word.collection}-${word.ownerId ?? "root"}-${word.id}`} className="p-3.5">
                <div className="flex items-start gap-3">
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

      <WordEditor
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
              <Button variant="ghost" onClick={() => setPendingDelete(null)}>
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

function WordEditor({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: AdminWord | null;
  onClose: () => void;
  onSaved: (message: string, updatedWord?: AdminWord) => void;
}) {
  const { t, language } = useSettings();
  const [form, setForm] = useState<FormState>(() => formFromWord(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const levelOptions = useMemo(() => LEVEL_ORDER.map((item) => ({ value: item, label: item })), []);
  const topicOptions = useMemo(
    () => TOPIC_KEYS.map((key) => ({ value: key, label: topicName(key, language), icon: topicInfo(key).icon })),
    [language]
  );
  const typeOptions = useMemo(
    () => [
      { value: "word", label: t("type.word") },
      { value: "phrase", label: t("type.phrase") },
      { value: "idiom", label: t("type.idiom") },
      { value: "phrasal-verb", label: t("type.phrasalVerb") },
    ],
    [t]
  );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!form.word.trim() || !form.meaning.trim()) {
      setError(t("admin.needWordMeaning"));
      return;
    }

    setSaving(true);
    setError("");

    const payload: Partial<Word> = {
      ...form,
      synonyms: splitList(form.synonyms),
      antonyms: splitList(form.antonyms),
      collocations: splitList(form.collocations),
    };

    try {
      if (initial) {
        // Update existing word and take the server's normalised copy back into
        // the list, so the row matches what the database now holds.
        const saved = await updateAdminWord(initial.id, {
          ...payload,
          ownerId: initial.ownerId,
        });

        const updatedWord: AdminWord = {
          ...initial,
          ...saved,
          collection: initial.collection,
          ownerId: initial.ownerId,
        };

        onSaved(t("admin.saved"), updatedWord);
      } else {
        // Create new word.
        const created = await createAdminWord(payload);

        onSaved(t("admin.created"), { ...created, collection: "dictionary" });
      }
    } catch (cause) {
      setError(
          cause instanceof Error ? cause.message : t("admin.saveFailed")
      );
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? t("admin.editTitle") : t("admin.createTitle")} wide>
      <form onSubmit={submit} className="space-y-4">
        {initial && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-cream px-3.5 py-2.5">
            <Badge tone={initial.collection === "personal" ? "sun" : "sky"}>
              {initial.collection === "personal" ? t("admin.collection.personal") : t("admin.collection.dictionary")}
            </Badge>
            <span className="text-2xs font-bold text-muted">
              {t("admin.owner")}: {initial.ownerEmail || t("admin.noOwner")}
            </span>
            <span className="ml-auto text-2xs font-bold text-muted">{initial.id}</span>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("add.word")} required>
            <input value={form.word} onChange={(event) => update("word", event.target.value)} className={inputClass} />
          </Field>
          <Field label={t("add.phonetic")}>
            <input value={form.phoneticUs} onChange={(event) => update("phoneticUs", event.target.value)} placeholder="/rɪˈzɪliənt/" className={inputClass} />
          </Field>
        </div>

        <Field label={t("add.meaning")} required>
          <input value={form.meaning} onChange={(event) => update("meaning", event.target.value)} className={inputClass} />
        </Field>

        <Field label={t("add.definition")}>
          <input value={form.definition} onChange={(event) => update("definition", event.target.value)} className={inputClass} />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("add.example")}>
            <textarea
              value={form.example}
              onChange={(event) => update("example", event.target.value)}
              rows={2}
              className={`${inputClass} h-auto py-2.5`}
            />
          </Field>
          <Field label={t("add.exampleTranslation")}>
            <textarea
              value={form.exampleTranslation}
              onChange={(event) => update("exampleTranslation", event.target.value)}
              rows={2}
              className={`${inputClass} h-auto py-2.5`}
            />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("common.level")} plain>
            <Select value={form.level} options={levelOptions} onChange={(value) => update("level", value as Level)} ariaLabel={t("common.level")} />
          </Field>
          <Field label={t("common.topic")} plain>
            <Select
              value={form.topic}
              options={topicOptions}
              onChange={(value) => update("topic", value)}
              ariaLabel={t("common.topic")}
              searchable
              searchPlaceholder={t("common.searchTopic")}
              emptyLabel={t("common.noResults")}
            />
          </Field>
          <Field label={t("common.type")} plain>
            <Select value={form.type} options={typeOptions} onChange={(value) => update("type", value as WordType)} ariaLabel={t("common.type")} />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("admin.partOfSpeech")}>
            <input value={form.partOfSpeech} onChange={(event) => update("partOfSpeech", event.target.value)} placeholder="noun" className={inputClass} />
          </Field>
          <Field label={t("add.image")}>
            <input value={form.imageUrl} onChange={(event) => update("imageUrl", event.target.value)} placeholder="https://..." className={inputClass} />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("add.synonyms")}>
            <input value={form.synonyms} onChange={(event) => update("synonyms", event.target.value)} placeholder="tough, strong" className={inputClass} />
          </Field>
          <Field label={t("add.antonyms")}>
            <input value={form.antonyms} onChange={(event) => update("antonyms", event.target.value)} placeholder="fragile" className={inputClass} />
          </Field>
          <Field label={t("add.collocations")}>
            <input value={form.collocations} onChange={(event) => update("collocations", event.target.value)} placeholder="resilient economy" className={inputClass} />
          </Field>
        </div>

        {error && <div className="rounded-2xl bg-coral-soft px-4 py-3 text-xs font-bold leading-relaxed text-[#b4442a]">{error}</div>}

        <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Spinner className="text-white" /> : null}
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function formFromWord(word: AdminWord | null): FormState {
  if (!word) return EMPTY_FORM;
  return {
    word: word.word,
    meaning: word.meaning,
    definition: word.definition,
    example: word.example,
    exampleTranslation: word.exampleTranslation,
    phoneticUs: word.phoneticUs,
    phoneticUk: word.phoneticUk,
    level: word.level,
    topic: word.topic,
    type: word.type,
    partOfSpeech: word.partOfSpeech,
    imageUrl: word.imageUrl,
    synonyms: word.synonyms.join(", "),
    antonyms: word.antonyms.join(", "),
    collocations: word.collocations.join(", "),
  };
}

const inputClass =
  "h-11 w-full rounded-xl border border-line bg-cream px-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/50 focus:border-primary/40 focus:ring-4 focus:ring-primary/10";

function Field({
  label,
  required,
  plain = false,
  children,
}: {
  label: string;
  required?: boolean;
  plain?: boolean;
  children: React.ReactNode;
}) {
  const caption = (
    <span className="mb-1 block text-xs font-extrabold uppercase tracking-[0.12em] text-muted">
      {label} {required && <span className="text-coral">*</span>}
    </span>
  );

  if (plain) {
    return (
      <div>
        {caption}
        {children}
      </div>
    );
  }

  return (
    <label className="block">
      {caption}
      {children}
    </label>
  );
}
