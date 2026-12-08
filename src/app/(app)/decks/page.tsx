"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Edit2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Flag,
  Folder,
  FolderPlus,
  Gamepad2,
  Layers,
  Loader2,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import AddToDeckModal from "@/components/AddToDeckModal";
import EditWordModal from "@/components/EditWordModal";
import OfflineDeckButton from "@/components/OfflineDeckButton";
import ReportWordModal from "@/components/ReportWordModal";
import { useAuth, useProgress, useSettings } from "@/components/providers";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  EmptyState,
  LevelBadge,
  Modal,
  ProgressBar,
  Spinner,
  TopicBadge,
  WordImage,
} from "@/components/ui";
import {
  createDeck,
  deckExportUrl,
  deleteDeck,
  deleteWord,
  fetchDeck,
  fetchDecks,
  importDeckFile,
  updateDeck,
  updateDeckWords,
} from "@/lib/api";
import { playSfx } from "@/lib/audio";
import {
  OFFLINE_DECKS_EVENT,
  listOfflineDecks,
  removeDeckOffline,
} from "@/lib/offline-decks";
import { stepDelayLabel, stepInfo } from "@/lib/schedule";
import type { UserDeck, Word } from "@/lib/types";
import { posLabel, relativeTime } from "@/lib/utils";

const COLOR_PRESETS = [
  "#6C4CF1", // Brand Indigo
  "#059669", // Emerald
  "#D97706", // Amber
  "#DC2626", // Red / Coral
  "#2563EB", // Blue
  "#7C3AED", // Violet
  "#DB2777", // Pink
  "#0D9488", // Teal
];

export default function DecksPage() {
  const { t, language } = useSettings();
  const { user, ready } = useAuth();
  const { progress, learnWord } = useProgress();
  const router = useRouter();

  const [decks, setDecks] = useState<UserDeck[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string>("all");

  // Selected deck detail
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [activeDeck, setActiveDeck] = useState<UserDeck | null>(null);
  const [deckWords, setDeckWords] = useState<Word[]>([]);
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [wordSearch, setWordSearch] = useState("");

  // Word detail & edit modals
  const [selectedWord, setSelectedWord] = useState<Word | null>(null);
  const [editingPersonalWord, setEditingPersonalWord] = useState<Word | null>(null);
  const [reportWord, setReportWord] = useState<Word | null>(null);
  const [addToOtherDeckWord, setAddToOtherDeckWord] = useState<Word | null>(null);
  const [learnedNotice, setLearnedNotice] = useState("");

  // Editor Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDeck, setEditingDeck] = useState<UserDeck | null>(null);
  const [deckName, setDeckName] = useState("");
  const [deckDesc, setDeckDesc] = useState("");
  const [deckColor, setDeckColor] = useState(COLOR_PRESETS[0]);
  const [deckTagsInput, setDeckTagsInput] = useState("");
  const [saving, setSaving] = useState(false);

  // Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [importResult, setImportResult] = useState<{
    added: number;
    totalParsed: number;
    errors: string[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [wordToRemove, setWordToRemove] = useState<Word | null>(null);
  const [removingWord, setRemovingWord] = useState(false);
  const [deckToDelete, setDeckToDelete] = useState<UserDeck | null>(null);
  const [deletingDeck, setDeletingDeck] = useState(false);
  const [offlineDeckIds, setOfflineDeckIds] = useState<Set<string>>(new Set());

  // Require login
  useEffect(() => {
    if (ready && !user) {
      router.replace("/signin?next=%2Fdecks");
    }
  }, [ready, user, router]);

  const loadDecks = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await fetchDecks();
      setDecks(data);
    } catch (err) {
      console.error("Could not load decks:", err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Initial load runs inside the effect so the first paint is not followed by a
  // synchronous state update; `loadDecks` remains for explicit refreshes.
  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetchDecks()
      .then((data) => {
        if (alive) setDecks(data);
      })
      .catch((err) => {
        if (alive) console.error("Could not load decks:", err);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user]);

  // Which decks are stored on this device, kept in sync with downloads made
  // from the detail bar or removed from the settings screen.
  useEffect(() => {
    if (!user?.id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOfflineDeckIds(new Set());
      return;
    }
    let alive = true;
    const load = async () => {
      const records = await listOfflineDecks(user.id);
      if (alive) setOfflineDeckIds(new Set(records.map((record) => record.deckId)));
    };
    void load();
    window.addEventListener(OFFLINE_DECKS_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(OFFLINE_DECKS_EVENT, load);
    };
  }, [user?.id]);

  const loadDeckDetails = useCallback(async (id: string) => {
    setLoadingDeck(true);
    try {
      const res = await fetchDeck(id);
      setActiveDeck(res.deck);
      setDeckWords(res.words);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not load deck");
    } finally {
      setLoadingDeck(false);
    }
  }, []);

  const handleSelectDeck = (deck: UserDeck) => {
    setActiveDeckId(deck.id);
    setActiveDeck(deck);
    void loadDeckDetails(deck.id);
  };

  const handleOpenCreate = () => {
    setEditingDeck(null);
    setDeckName("");
    setDeckDesc("");
    setDeckColor(COLOR_PRESETS[0]);
    setDeckTagsInput("");
    setEditorOpen(true);
  };

  const handleOpenEdit = (deck: UserDeck) => {
    setEditingDeck(deck);
    setDeckName(deck.name);
    setDeckDesc(deck.description || "");
    setDeckColor(deck.color || COLOR_PRESETS[0]);
    setDeckTagsInput((deck.tags || []).join(", "));
    setEditorOpen(true);
  };

  const handleSaveDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deckName.trim()) return;

    setSaving(true);
    const tags = deckTagsInput
      .split(/[,;\n]/)
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      if (editingDeck) {
        const updated = await updateDeck(editingDeck.id, {
          name: deckName.trim(),
          description: deckDesc.trim(),
          color: deckColor,
          tags,
        });
        setDecks((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        if (activeDeck?.id === updated.id) {
          setActiveDeck(updated);
        }
      } else {
        const created = await createDeck({
          name: deckName.trim(),
          description: deckDesc.trim(),
          color: deckColor,
          tags,
        });
        setDecks((prev) => [created, ...prev]);
        handleSelectDeck(created);
      }
      setEditorOpen(false);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Error saving deck");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDeck = (deck: UserDeck) => {
    setDeckToDelete(deck);
  };

  const handleConfirmDeleteDeck = async () => {
    if (!deckToDelete) return;
    setDeletingDeck(true);
    try {
      await deleteDeck(deckToDelete.id);
      if (user?.id) {
        try {
          await removeDeckOffline(user.id, deckToDelete.id);
        } catch {
          // The deck is already deleted; a stale offline copy is harmless.
        }
      }
      setDecks((prev) => prev.filter((d) => d.id !== deckToDelete.id));
      if (activeDeckId === deckToDelete.id) {
        setActiveDeckId(null);
        setActiveDeck(null);
        setDeckWords([]);
      }
      setDeckToDelete(null);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not delete deck");
    } finally {
      setDeletingDeck(false);
    }
  };

  const handleRemoveWordFromDeck = (word: Word) => {
    setWordToRemove(word);
  };

  const handleConfirmRemoveWord = async () => {
    if (!activeDeck || !wordToRemove) return;
    setRemovingWord(true);
    try {
      if (wordToRemove.personal) {
        // Từ cá nhân do người dùng tạo/import: Xóa hoàn toàn khỏi tài khoản và các deck
        await deleteWord(wordToRemove.id);
      } else {
        // Từ từ điển hệ thống: Chỉ gỡ khỏi deck hiện tại
        await updateDeckWords(activeDeck.id, [wordToRemove.id], "remove");
      }
      setActiveDeck((prev) =>
        prev
          ? {
              ...prev,
              wordIds: (prev.wordIds || []).filter((id) => id !== wordToRemove.id),
            }
          : null
      );
      setDeckWords((prev) => prev.filter((w) => w.id !== wordToRemove.id));
      setDecks((prev) =>
        prev.map((d) =>
          d.id === activeDeck.id
            ? {
                ...d,
                wordIds: (d.wordIds || []).filter((id) => id !== wordToRemove.id),
              }
            : d
        )
      );
      if (selectedWord?.id === wordToRemove.id) setSelectedWord(null);
      setWordToRemove(null);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Lỗi khi xóa từ");
    } finally {
      setRemovingWord(false);
    }
  };

  const handleLearnWord = (w: Word) => {
    learnWord(w.id, { level: w.level, topic: w.topic, word: w.word });
    playSfx("correct");
    setLearnedNotice(`Đã thêm "${w.word}" vào tiến độ học!`);
    setTimeout(() => setLearnedNotice(""), 2500);
  };

  const handlePersonalWordSaved = (updated: Word) => {
    setDeckWords((prev) => prev.map((w) => (w.id === updated.id ? { ...w, ...updated } : w)));
    if (selectedWord?.id === updated.id) {
      setSelectedWord((prev) => (prev ? { ...prev, ...updated } : null));
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDeck || !importFile) return;

    setImporting(true);
    setImportResult(null);
    try {
      const res = await importDeckFile(activeDeck.id, importFile);
      setImportResult(res);
      await loadDeckDetails(activeDeck.id);
      void loadDecks();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Import failed");
    } finally {
      setImporting(false);
    }
  };

  // Collect all unique tags across decks
  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const d of decks) {
      for (const t of d.tags || []) set.add(t);
    }
    return Array.from(set);
  }, [decks]);

  const filteredDecks = useMemo(() => {
    return decks.filter((d) => {
      const matchSearch =
        !search.trim() ||
        d.name.toLowerCase().includes(search.toLowerCase()) ||
        d.description?.toLowerCase().includes(search.toLowerCase());
      const matchTag = selectedTag === "all" || (d.tags && d.tags.includes(selectedTag));
      return matchSearch && matchTag;
    });
  }, [decks, search, selectedTag]);

  const filteredWords = useMemo(() => {
    if (!wordSearch.trim()) return deckWords;
    const q = wordSearch.toLowerCase().trim();
    return deckWords.filter(
      (w) =>
        w.word.toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q) ||
        w.definition.toLowerCase().includes(q)
    );
  }, [deckWords, wordSearch]);

  if (!ready || !user) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="primary">
              <Folder size={12} /> {t("nav.decks")}
            </Badge>
            <Badge tone="mint">
              <Layers size={12} /> {decks.length} {t("nav.decks")}
            </Badge>
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">
            {t("decks.title")}
          </h1>
          <p className="mt-1 text-sm font-medium text-muted">{t("decks.subtitle")}</p>
        </div>

        <Button onClick={handleOpenCreate}>
          <FolderPlus size={16} /> {t("decks.create")}
        </Button>
      </header>

      {/* Main Content: If a deck is open, show deck view; otherwise show deck grid */}
      {activeDeck ? (
        /* Single Deck Detail View */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-5 shadow-sm">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setActiveDeckId(null);
                  setActiveDeck(null);
                }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-cream text-muted transition hover:bg-line/40 hover:text-ink"
              >
                <ArrowLeft size={16} />
              </button>

              <div
                className="h-10 w-10 shrink-0 rounded-2xl flex items-center justify-center text-white font-bold"
                style={{ backgroundColor: activeDeck.color || "#6C4CF1" }}
              >
                <Folder size={20} />
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate font-display text-xl font-extrabold text-ink">
                    {activeDeck.name}
                  </h2>
                  <Badge tone="primary">
                    {t("decks.wordsCount", { count: deckWords.length })}
                  </Badge>
                  {offlineDeckIds.has(activeDeck.id) && (
                    <Badge tone="mint">
                      <Download size={10} /> {t("offline.badge")}
                    </Badge>
                  )}
                </div>
                {activeDeck.description && (
                  <p className="mt-0.5 line-clamp-1 text-xs font-medium text-muted">
                    {activeDeck.description}
                  </p>
                )}
                {activeDeck.tags && activeDeck.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {activeDeck.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-lg bg-cream px-2 py-0.5 text-2xs font-bold text-muted"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Deck Action buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {deckWords.length > 0 && (
                <>
                  <Link
                    href={`/learn?deck=${activeDeck.id}`}
                    onClick={() => playSfx("button")}
                  >
                    <Button variant="primary">
                      <Play size={15} /> {t("decks.studyNow")}
                    </Button>
                  </Link>

                  <Link
                    href={`/review?deck=${activeDeck.id}`}
                    onClick={() => playSfx("button")}
                  >
                    <Button variant="outline">
                      <CheckCircle2 size={15} className="text-[#1b7f5a]" /> {t("nav.review")}
                    </Button>
                  </Link>

                  <Link
                    href={`/games?deck=${activeDeck.id}`}
                    onClick={() => playSfx("button")}
                  >
                    <Button variant="outline">
                      <Gamepad2 size={15} /> {t("nav.games")}
                    </Button>
                  </Link>

                  <OfflineDeckButton deck={activeDeck} words={deckWords} />
                </>
              )}

              {/* Export dropdown */}
              <a
                href={deckExportUrl(activeDeck.id, "excel")}
                download
                className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-line bg-paper px-3 text-xs font-bold text-ink transition hover:border-primary/40 hover:bg-cream"
              >
                <FileSpreadsheet size={15} className="text-[#107c41]" />
                <span>Excel</span>
              </a>

              <a
                href={deckExportUrl(activeDeck.id, "anki")}
                download
                className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-line bg-paper px-3 text-xs font-bold text-ink transition hover:border-primary/40 hover:bg-cream"
              >
                <FileText size={15} className="text-[#2563EB]" />
                <span>Anki (.txt)</span>
              </a>

              <Button
                variant="outline"
                onClick={() => {
                  setImportFile(null);
                  setImportResult(null);
                  setImportOpen(true);
                }}
              >
                <Upload size={14} /> {t("decks.import")}
              </Button>

              <button
                type="button"
                onClick={() => handleOpenEdit(activeDeck)}
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-line bg-paper text-muted transition hover:bg-cream hover:text-ink"
              >
                <Edit2 size={15} />
              </button>

              <button
                type="button"
                onClick={() => handleDeleteDeck(activeDeck)}
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-line bg-paper text-[#b4442a] transition hover:bg-coral-soft"
              >
                <Trash2 size={15} />
              </button>
            </div>

            {/* Deck Learning Progress Bar */}
            {deckWords.length > 0 && (
              <div className="mt-4 w-full rounded-2xl bg-cream/70 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold text-ink mb-1.5">
                  <span className="flex items-center gap-1.5 text-muted">
                    <CheckCircle2 size={13} className="text-[#1b7f5a]" /> Tiến độ học bộ từ:
                  </span>
                  <span className="font-extrabold text-primary">
                    {deckWords.filter((w) => Boolean(progress.wordProgress[w.id])).length} / {deckWords.length} từ (
                    {deckWords.length > 0
                      ? Math.round(
                          (deckWords.filter((w) => Boolean(progress.wordProgress[w.id])).length /
                            deckWords.length) *
                            100
                        )
                      : 0}
                    %)
                  </span>
                </div>
                <ProgressBar
                  value={deckWords.filter((w) => Boolean(progress.wordProgress[w.id])).length}
                  total={deckWords.length}
                />
              </div>
            )}
          </div>

          {/* Words Inside Deck */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={wordSearch}
                  onChange={(e) => setWordSearch(e.target.value)}
                  placeholder={t("common.search")}
                  className="h-10 w-full rounded-xl border border-line bg-paper pl-9 pr-3 text-xs font-semibold text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                />
              </div>

              <Link href="/vocabulary">
                <Button variant="ghost">
                  <Plus size={14} /> {t("decks.addToDeck")}
                </Button>
              </Link>
            </div>

            {loadingDeck ? (
              <div className="flex items-center justify-center py-16">
                <Spinner className="h-8 w-8" />
              </div>
            ) : filteredWords.length === 0 ? (
              <Card className="p-8 text-center">
                <EmptyState
                  emoji="📖"
                  title={deckWords.length === 0 ? t("decks.empty") : "No matching words"}
                  description={
                    deckWords.length === 0
                      ? "Hãy vào trang Từ điển và thêm từ vựng vào bộ sưu tập này!"
                      : "Không tìm thấy từ phù hợp với từ khóa."
                  }
                  action={
                    deckWords.length === 0 ? (
                      <Link href="/vocabulary">
                        <Button>
                          <BookOpen size={15} /> {t("nav.dictionary")}
                        </Button>
                      </Link>
                    ) : undefined
                  }
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredWords.map((word) => {
                  const record = progress.wordProgress[word.id];
                  return (
                    <div
                      key={word.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedWord(word)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedWord(word);
                        }
                      }}
                      className="card-surface group cursor-pointer overflow-hidden rounded-[24px] p-0 text-left transition-transform duration-300 hover:scale-[1.01] focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 motion-reduce:hover:scale-100"
                    >
                      <div className="flex gap-3 p-3">
                        <WordImage word={word} className="h-24 w-24 shrink-0 rounded-2xl" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <div className="flex flex-wrap items-center gap-1">
                              <LevelBadge level={word.level} />
                              <TopicBadge topic={word.topic} />
                              {word.personal && <Badge tone="sun">Cá nhân</Badge>}
                            </div>
                            <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                              {Boolean(word.personal) && (
                                <button
                                  type="button"
                                  onClick={() => setEditingPersonalWord(word)}
                                  title="Chỉnh sửa từ"
                                  className="rounded-lg p-1 text-muted hover:bg-cream hover:text-ink transition"
                                >
                                  <Edit2 size={13} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleRemoveWordFromDeck(word)}
                                title={word.personal ? "Xóa từ này" : t("decks.removeWord")}
                                className="rounded-lg p-1 text-muted hover:bg-coral-soft hover:text-[#b4442a] transition"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <p className="truncate font-display text-lg font-extrabold text-ink">{word.word}</p>
                            <AudioButton word={word} className="shrink-0 px-1.5 py-1" />
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs font-semibold leading-relaxed text-muted">
                            {word.meaning}
                          </p>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span className="text-2xs font-bold text-muted/70">{posLabel(word, t, language)}</span>
                            {record ? (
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
                            ) : (
                              <span className="text-2xs font-semibold text-muted bg-cream rounded-md px-1.5 py-0.5">
                                Chưa học
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {word.example && (
                        <p className="line-clamp-1 border-t border-line/70 bg-cream/40 px-3 py-2 text-xs font-medium italic text-muted">
                          “{word.example}”
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Decks Grid List */
        <div className="space-y-4">
          {/* Filters & Tags */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("common.search")}
                className="h-11 w-full rounded-2xl border border-line bg-paper pl-10 pr-4 text-xs font-semibold text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
              />
            </div>

            {allTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedTag("all")}
                  className={`rounded-xl px-2.5 py-1 text-2xs font-bold transition ${
                    selectedTag === "all"
                      ? "bg-primary text-white"
                      : "bg-paper text-muted border border-line hover:text-ink"
                  }`}
                >
                  {t("common.all")}
                </button>
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(tag)}
                    className={`rounded-xl px-2.5 py-1 text-2xs font-bold transition ${
                      selectedTag === tag
                        ? "bg-primary text-white"
                        : "bg-paper text-muted border border-line hover:text-ink"
                    }`}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Spinner className="h-8 w-8" />
            </div>
          ) : filteredDecks.length === 0 ? (
            <Card className="p-12 text-center">
              <EmptyState
                icon={
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src="/assets/icons/empty-folder.svg" alt="" className="mx-auto w-36 h-auto" />
                }
                title={t("decks.empty")}
                description={t("decks.emptyDesc")}
                action={
                  <Button onClick={handleOpenCreate}>
                    <FolderPlus size={16} /> {t("decks.create")}
                  </Button>
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredDecks.map((deck) => (
                <div
                  key={deck.id}
                  onClick={() => handleSelectDeck(deck)}
                  className="group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border border-line bg-paper p-5 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg"
                >
                  {/* Color Banner Bar */}
                  <div
                    className="absolute inset-x-0 top-0 h-1.5 transition-all group-hover:h-2"
                    style={{ backgroundColor: deck.color || "#6C4CF1" }}
                  />

                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-lg font-extrabold text-ink group-hover:text-primary">
                          {deck.name}
                        </h3>
                        {deck.description && (
                          <p className="mt-1 line-clamp-2 text-xs font-medium text-muted">
                            {deck.description}
                          </p>
                        )}
                      </div>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cream text-muted group-hover:bg-primary-soft group-hover:text-primary">
                        <ChevronRight size={16} />
                      </span>
                    </div>

                    {deck.tags && deck.tags.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {deck.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-lg bg-cream px-2 py-0.5 text-2xs font-bold text-muted"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {offlineDeckIds.has(deck.id) && (
                      <div className="mt-2 flex">
                        <Badge tone="mint">
                          <Download size={10} /> {t("offline.badge")}
                        </Badge>
                      </div>
                    )}
                  </div>

                  {/* Progress bar in deck card */}
                  {(() => {
                    const total = deck.wordIds?.length ?? 0;
                    const learned = (deck.wordIds || []).filter((id) => Boolean(progress.wordProgress[id])).length;
                    const percent = total > 0 ? Math.round((learned / total) * 100) : 0;
                    return (
                      <div className="mt-4 space-y-1">
                        <div className="flex items-center justify-between text-2xs font-extrabold text-muted">
                          <span>Đã học {learned}/{total} từ</span>
                          <span className="text-primary font-black">{percent}%</span>
                        </div>
                        <ProgressBar value={learned} total={total} />
                      </div>
                    );
                  })()}

                  <div className="mt-4 flex items-center justify-between border-t border-line/60 pt-3">
                    <span className="text-xs font-extrabold text-ink">
                      {t("decks.wordsCount", { count: deck.wordIds?.length ?? 0 })}
                    </span>
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <Link
                        href={`/learn?deck=${deck.id}`}
                        title={t("decks.studyNow")}
                        className="flex h-7 items-center gap-1 rounded-lg bg-primary-soft px-2 text-2xs font-bold text-primary transition hover:bg-primary hover:text-white"
                      >
                        <Play size={11} /> {t("common.learn")}
                      </Link>
                      <Link
                        href={`/review?deck=${deck.id}`}
                        title={t("nav.review")}
                        className="flex h-7 items-center gap-1 rounded-lg border border-line bg-paper px-2 text-2xs font-bold text-muted transition hover:bg-mint-soft hover:text-[#1b7f5a] hover:border-mint"
                      >
                        <CheckCircle2 size={11} /> {t("nav.review")}
                      </Link>
                      <Link
                        href={`/games?deck=${deck.id}`}
                        title={t("nav.games")}
                        className="flex h-7 items-center gap-1 rounded-lg bg-cream px-2 text-2xs font-bold text-muted transition hover:bg-line-hard hover:text-ink"
                      >
                        <Gamepad2 size={11} /> {t("nav.games")}
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Deck Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDeck ? t("decks.edit") : t("decks.create")}
      >
        <form onSubmit={handleSaveDeck} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-extrabold text-ink">{t("decks.name")} *</label>
            <input
              type="text"
              required
              value={deckName}
              onChange={(e) => setDeckName(e.target.value)}
              placeholder={t("decks.namePlaceholder")}
              className="h-11 w-full rounded-xl border border-line bg-paper px-3.5 text-xs font-semibold text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-extrabold text-ink">{t("decks.desc")}</label>
            <textarea
              rows={2}
              value={deckDesc}
              onChange={(e) => setDeckDesc(e.target.value)}
              placeholder={t("decks.descPlaceholder")}
              className="w-full resize-none rounded-xl border border-line bg-paper p-3 text-xs font-medium text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-extrabold text-ink">{t("decks.color")}</label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setDeckColor(color)}
                  style={{ backgroundColor: color }}
                  className={`flex h-8 w-8 items-center justify-center rounded-xl text-white transition-transform ${
                    deckColor === color ? "scale-110 ring-2 ring-primary ring-offset-2" : "hover:scale-105"
                  }`}
                >
                  {deckColor === color && <Check size={14} />}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-extrabold text-ink">{t("decks.tags")}</label>
            <input
              type="text"
              value={deckTagsInput}
              onChange={(e) => setDeckTagsInput(e.target.value)}
              placeholder={t("decks.tagsPlaceholder")}
              className="h-10 w-full rounded-xl border border-line bg-paper px-3.5 text-xs font-medium text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={() => setEditorOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !deckName.trim()}>
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Import File Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t("decks.importTitle")}
      >
        <form onSubmit={handleImportSubmit} className="space-y-4">
          <p className="text-xs font-medium text-muted">{t("decks.importDesc")}</p>

          <input
            type="file"
            ref={fileInputRef}
            accept=".xlsx,.xls,.csv,.tsv,.txt"
            onChange={(e) => setImportFile(e.target.files?.[0] || null)}
            className="hidden"
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(true);
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) {
                setImportFile(dropped);
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
              isDragging
                ? "border-primary bg-primary-soft/50 ring-2 ring-primary/20"
                : "border-line hover:border-primary/60 hover:bg-cream"
            }`}
          >
            <FileUp size={32} className="text-primary mb-2" />
            <p className="text-xs font-bold text-ink">
              {importFile ? importFile.name : t("decks.importDrag")}
            </p>
            <p className="mt-1 text-2xs text-muted">
              {importFile
                ? `${(importFile.size / 1024).toFixed(1)} KB`
                : "Excel (.xlsx), Anki (.txt, .tsv), hoặc CSV"}
            </p>
          </div>

          {importResult && (
            <div className="rounded-xl bg-mint-soft p-3 text-xs font-bold text-[#1b7f5a]">
              {t("decks.importSuccess", { count: importResult.added })}
              {importResult.errors.length > 0 && (
                <p className="mt-1 text-2xs font-medium text-[#b4442a]">
                  {importResult.errors.length} dòng không thể xử lý.
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={() => setImportOpen(false)}>
              {t("common.close")}
            </Button>
            <Button type="submit" disabled={importing || !importFile}>
              {importing ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              {t("decks.import")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Word Detail Modal */}
      <Modal
        open={Boolean(selectedWord)}
        onClose={() => setSelectedWord(null)}
        title={t("dictionary.detail")}
        wide
      >
        {selectedWord && (
          <div className="grid gap-4 sm:grid-cols-[0.85fr_1.15fr]">
            <div>
              <WordImage word={selectedWord} className="h-48 w-full rounded-2xl sm:h-56" />
              <div className="mt-3 flex flex-wrap gap-1.5">
                <LevelBadge level={selectedWord.level} />
                <TopicBadge topic={selectedWord.topic} />
                <Badge tone="neutral">{posLabel(selectedWord, t, language)}</Badge>
                {selectedWord.personal && <Badge tone="sun">Cá nhân</Badge>}
              </div>

              {progress.wordProgress[selectedWord.id] ? (
                <div className="mt-3 rounded-2xl bg-primary-soft/60 p-3">
                  <p className="text-2xs font-extrabold uppercase tracking-wider text-primary">
                    {t("vocabulary.reviewSchedule")}
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-extrabold text-ink">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={stepInfo(progress.wordProgress[selectedWord.id].step).icon}
                      alt=""
                      loading="lazy"
                      className="h-5 w-5 shrink-0 rounded-full object-cover"
                    />
                    {t("vocabulary.stepLabel", {
                      step: progress.wordProgress[selectedWord.id].step,
                    })}{" "}
                    · {stepDelayLabel(progress.wordProgress[selectedWord.id].step, t)}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-muted">
                    {progress.wordProgress[selectedWord.id].mastered
                      ? t("vocabulary.masteredFull")
                      : progress.wordProgress[selectedWord.id].nextReviewAt
                      ? t("vocabulary.nextReviewAt", {
                          time: relativeTime(
                            progress.wordProgress[selectedWord.id].nextReviewAt,
                            language
                          ),
                        })
                      : t("vocabulary.waitingSchedule")}
                  </p>
                  <ProgressBar
                    value={progress.wordProgress[selectedWord.id].step}
                    total={5}
                    className="mt-2"
                  />
                  <div className="mt-2 flex gap-3 text-2xs font-bold text-muted">
                    <span>✓ {progress.wordProgress[selectedWord.id].timesCorrect}</span>
                    <span>✗ {progress.wordProgress[selectedWord.id].timesWrong}</span>
                  </div>
                </div>
              ) : (
                <Button onClick={() => handleLearnWord(selectedWord)} className="mt-3 w-full">
                  <BookOpen size={16} /> {t("vocabulary.learnThis")}
                </Button>
              )}

              <div className="mt-2.5 flex flex-col gap-1.5">
                {Boolean(selectedWord.personal) && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full justify-center"
                    onClick={() => setEditingPersonalWord(selectedWord)}
                  >
                    <Edit2 size={14} /> Chỉnh sửa từ này
                  </Button>
                )}
                {!selectedWord.personal && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full justify-center"
                      onClick={() => setAddToOtherDeckWord(selectedWord)}
                    >
                      <Folder size={14} className="text-primary" /> {t("decks.addToDeck")}
                    </Button>
                    <button
                      type="button"
                      onClick={() => setReportWord(selectedWord)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-line/80 py-2 text-2xs font-extrabold text-muted transition hover:bg-cream hover:text-ink"
                    >
                      <Flag size={13} className="text-[#b4442a]" /> {t("report.button")}
                    </button>
                  </>
                )}
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => handleRemoveWordFromDeck(selectedWord)}
                  className="w-full justify-center"
                >
                  <Trash2 size={14} /> {selectedWord.personal ? "Xóa từ này" : t("decks.removeWord")}
                </Button>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <h2 className="font-display text-3xl font-extrabold leading-tight text-ink">
                  {selectedWord.word}
                </h2>
                <p className="mt-1 font-mono text-sm font-bold text-muted">
                  {selectedWord.phoneticUs || selectedWord.phoneticUk || "—"}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <AudioButton word={selectedWord} />
                  <AudioButton word={selectedWord} slow label={t("common.slow")} />
                </div>
              </div>

              <div>
                <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">
                  {t("common.meaning")}
                </p>
                <p className="mt-1 text-base font-extrabold leading-snug text-ink">
                  {selectedWord.meaning}
                </p>
                {selectedWord.definition && (
                  <p className="mt-1 text-xs font-medium italic leading-relaxed text-muted">
                    {selectedWord.definition}
                  </p>
                )}
              </div>

              {selectedWord.example && (
                <div className="rounded-2xl bg-cream p-3">
                  <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">
                    {t("common.example")}
                  </p>
                  <p className="mt-1 text-sm font-semibold italic leading-relaxed text-ink">
                    “{selectedWord.example}”
                  </p>
                  {language === "vi" && selectedWord.exampleTranslation && (
                    <p className="mt-1 text-xs font-medium leading-relaxed text-muted">
                      {selectedWord.exampleTranslation}
                    </p>
                  )}
                </div>
              )}

              {(selectedWord.synonyms?.length > 0 ||
                selectedWord.antonyms?.length > 0 ||
                selectedWord.collocations?.length > 0) && (
                <div className="space-y-2">
                  {selectedWord.synonyms?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                        {t("vocabulary.synonyms")}
                      </span>
                      {selectedWord.synonyms.map((v) => (
                        <Badge key={v} tone="mint">
                          {v}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {selectedWord.antonyms?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                        {t("vocabulary.antonyms")}
                      </span>
                      {selectedWord.antonyms.map((v) => (
                        <Badge key={v} tone="coral">
                          {v}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {selectedWord.collocations?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                        {t("vocabulary.collocations")}
                      </span>
                      {selectedWord.collocations.map((v) => (
                        <Badge key={v} tone="sun">
                          {v}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <EditWordModal
        key={`${editingPersonalWord ? "edit" : "closed"}-${editingPersonalWord?.id ?? ""}`}
        open={Boolean(editingPersonalWord)}
        word={editingPersonalWord}
        onClose={() => setEditingPersonalWord(null)}
        onSaved={handlePersonalWordSaved}
      />

      <ReportWordModal
        open={Boolean(reportWord)}
        word={reportWord}
        onClose={() => setReportWord(null)}
      />

      <AddToDeckModal
        open={Boolean(addToOtherDeckWord)}
        word={addToOtherDeckWord}
        onClose={() => setAddToOtherDeckWord(null)}
      />

      {/* Confirm Remove / Delete Word Modal */}
      <Modal
        open={Boolean(wordToRemove)}
        onClose={() => setWordToRemove(null)}
        title={wordToRemove?.personal ? "Xóa từ vựng cá nhân" : (t("decks.removeWord") || "Xóa từ khỏi bộ sưu tập")}
      >
        {wordToRemove && (
          <div className="space-y-4">
            <p className="text-sm font-medium leading-relaxed text-muted">
              {wordToRemove.personal
                ? `Bạn có chắc chắn muốn xóa từ "${wordToRemove.word}" không? Từ này do bạn tạo/nhập và sẽ được xóa hoàn toàn khỏi bộ sưu tập cũng như tài khoản của bạn.`
                : `Bạn có chắc chắn muốn xóa từ "${wordToRemove.word}" khỏi bộ sưu tập "${activeDeck?.name || ""}" không? Từ này vẫn sẽ được giữ trong từ điển hệ thống.`}
            </p>
            <div className="rounded-2xl border border-line bg-cream p-4">
              <p className="font-display text-lg font-extrabold text-ink">{wordToRemove.word}</p>
              <p className="text-sm font-semibold text-muted">{wordToRemove.meaning}</p>
              {wordToRemove.phoneticUs && (
                <p className="mt-1 font-mono text-xs font-semibold text-muted">{wordToRemove.phoneticUs}</p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setWordToRemove(null)} disabled={removingWord}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                onClick={() => void handleConfirmRemoveWord()}
                disabled={removingWord}
              >
                {removingWord ? <Spinner className="text-white" /> : <Trash2 size={14} />}
                {wordToRemove.personal ? "Xóa từ vựng" : (t("decks.removeWord") || "Xóa khỏi bộ sưu tập")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm Delete Deck Modal */}
      <Modal
        open={Boolean(deckToDelete)}
        onClose={() => setDeckToDelete(null)}
        title="Xóa bộ sưu tập"
      >
        {deckToDelete && (
          <div className="space-y-4">
            <p className="text-sm font-medium leading-relaxed text-muted">
              Bạn có chắc chắn muốn xóa bộ sưu tập này không? Các từ cá nhân chỉ thuộc bộ sưu tập này sẽ bị xóa khỏi tài khoản, kèm tiến độ học của chúng. Từ điển hệ thống và từ còn thuộc bộ sưu tập khác sẽ được giữ lại. Hành động này không thể hoàn tác.
            </p>
            <div className="rounded-2xl border border-line bg-cream p-4">
              <div className="flex items-center gap-2.5">
                <span
                  className="h-4 w-4 shrink-0 rounded-full"
                  style={{ backgroundColor: deckToDelete.color || "var(--color-primary)" }}
                />
                <p className="font-display text-lg font-extrabold text-ink">{deckToDelete.name}</p>
              </div>
              {deckToDelete.description && (
                <p className="mt-1 text-xs font-medium text-muted">{deckToDelete.description}</p>
              )}
              <p className="mt-1.5 text-xs font-bold text-muted">
                {deckToDelete.wordIds?.length ?? 0} từ trong bộ sưu tập
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setDeckToDelete(null)} disabled={deletingDeck}>
                {t("common.cancel")}
              </Button>
              <Button variant="danger" onClick={() => void handleConfirmDeleteDeck()} disabled={deletingDeck}>
                {deletingDeck ? <Spinner className="text-white" /> : <Trash2 size={15} />}
                Xóa bộ sưu tập
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {learnedNotice && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-ink px-4 py-2.5 text-xs font-extrabold text-white shadow-soft lg:bottom-8">
          <BookOpen size={14} className="mr-1 inline text-sun" /> {learnedNotice}
        </div>
      )}
    </div>
  );
}
