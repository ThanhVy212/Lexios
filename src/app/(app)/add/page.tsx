"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Lightbulb,
  Plus,
  Search,
  Upload,
  Wand2,
} from "lucide-react";
import { useAuth, useSettings } from "@/components/providers";
import { FormSkeleton, ImageGridSkeleton } from "@/components/skeletons";
import { Badge, Button, Card, LevelBadge, Modal, Select, Spinner, TopicBadge, WordImage } from "@/components/ui";
import { LEVEL_ORDER, TOPIC_KEYS, topicInfo, topicName } from "@/data/topics";
import { createDeck, createWord, fetchDecks, searchImages, translateText, updateDeckWords, uploadImage, type ImageResult } from "@/lib/api";
import type { Level, UserDeck, Word, WordType } from "@/lib/types";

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
  imageCredit: "",
  synonyms: "",
  antonyms: "",
  collocations: "",
};

type FormState = typeof EMPTY_FORM;

export default function AddWordPage() {
  const { t, language } = useSettings();
  const { user, ready } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Word | null>(null);
  const [decks, setDecks] = useState<UserDeck[]>([]);
  const [decksLoading, setDecksLoading] = useState(true);
  const [selectedDeckId, setSelectedDeckId] = useState("");
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [quickDeckName, setQuickDeckName] = useState("");
  const [creatingDeck, setCreatingDeck] = useState(false);
  const [translating, setTranslating] = useState<"meaning" | "example" | "">("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [imageOpen, setImageOpen] = useState(false);
  const [imageQuery, setImageQuery] = useState("");
  const [imageResults, setImageResults] = useState<ImageResult[]>([]);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // New words belong to an account's own collection, so guests are sent to
  // sign in first — the proxy already does this on a cold navigation, and this
  // covers a session that expired while the form was open.
  useEffect(() => {
    if (ready && !user) router.replace("/signin?next=%2Fadd");
  }, [ready, user, router]);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    setDecksLoading(true);
    fetchDecks()
      .then((res) => {
        if (!alive) return;
        setDecks(res);
        if (res.length > 0) {
          setSelectedDeckId((current) => current || res[0].id);
        }
        setDecksLoading(false);
      })
      .catch(() => {
        if (alive) setDecksLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user]);

  const handleQuickCreateDeck = async () => {
    if (!quickDeckName.trim()) return;
    setCreatingDeck(true);
    try {
      const newDeck = await createDeck({ name: quickDeckName.trim() });
      setDecks((prev) => [newDeck, ...prev]);
      setSelectedDeckId(newDeck.id);
      setQuickDeckName("");
      setShowQuickCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tạo bộ sưu tập thất bại");
    } finally {
      setCreatingDeck(false);
    }
  };

  const levelOptions = useMemo(() => LEVEL_ORDER.map((level) => ({ value: level, label: level })), []);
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

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const preview: Word = {
    id: "preview",
    word: form.word || "new word",
    phoneticUs: form.phoneticUs,
    phoneticUk: form.phoneticUk,
    meaning: form.meaning || t("add.meaning"),
    definition: form.definition,
    example: form.example,
    exampleTranslation: form.exampleTranslation,
    level: form.level,
    topic: form.topic,
    partOfSpeech: form.partOfSpeech,
    type: form.type,
    imageUrl: form.imageUrl,
    imageCredit: form.imageCredit,
    audioUs: "",
    audioUk: "",
    synonyms: [],
    antonyms: [],
    collocations: [],
    source: "manual",
    createdAt: new Date().toISOString(),
  };

  const autoTranslate = async (field: "meaning" | "example") => {
    const text = field === "meaning" ? form.word : form.example;
    if (!text.trim()) {
      setError(field === "meaning" ? t("add.needWordFirst") : t("add.needExampleFirst"));
      return;
    }
    setTranslating(field);
    setError("");
    try {
      const translation = await translateText(text, "vi");
      if (translation) {
        if (field === "meaning") update("meaning", translation);
        else update("exampleTranslation", translation);
      } else {
        setError(t("add.translateFailed"));
      }
    } catch {
      setError(t("add.translateFailed"));
    }
    setTranslating("");
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    setUploadError("");
    try {
      const url = await uploadImage(file);
      update("imageUrl", url);
      update("imageCredit", "Cloudinary");
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : t("add.uploadFailed"));
    }
    setUploading(false);
  };

  const searchForImages = async () => {
    const query = imageQuery.trim() || form.word.trim();
    if (!query) {
      setUploadError(t("add.imageQueryRequired"));
      return;
    }
    setImageLoading(true);
    setImageError("");
    try {
      const results = await searchImages(query);
      setImageResults(results);
    } catch {
      setImageResults([]);
      setImageError(t("add.imageSearchFailed"));
    }
    setImageLoading(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedDeckId) {
      setError("Vui lòng chọn bộ sưu tập (Deck) để lưu từ vựng.");
      return;
    }
    if (!form.word.trim() || !form.meaning.trim()) {
      setError(t("add.needWordAndMeaning"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const word = await createWord({
        ...form,
        synonyms: form.synonyms.split(",").map((value) => value.trim()).filter(Boolean),
        antonyms: form.antonyms.split(",").map((value) => value.trim()).filter(Boolean),
        collocations: form.collocations.split(",").map((value) => value.trim()).filter(Boolean),
      });
      // Add word to selected deck
      await updateDeckWords(selectedDeckId, [word.id], "add");
      setCreated(word);
      setForm(EMPTY_FORM);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("add.saveFailed"));
    }
    setSaving(false);
  };

  if (!ready || !user || decksLoading) {
    return <FormSkeleton />;
  }

  if (decks.length === 0) {
    return (
      <div className="space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Badge tone="primary">
              <Plus size={12} /> {t("nav.add")}
            </Badge>
            <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("add.title")}</h1>
            <p className="mt-1 max-w-2xl text-sm font-medium text-muted">{t("add.subtitle")}</p>
          </div>
          <Link href="/vocabulary">
            <Button variant="outline" size="sm">← {t("nav.dictionary")}</Button>
          </Link>
        </header>

        <Card className="mx-auto max-w-xl p-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <FolderPlus size={36} />
          </div>
          <h2 className="mt-4 font-display text-xl font-extrabold text-ink">
            Bạn cần tạo bộ sưu tập trước khi thêm từ
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-relaxed text-muted">
            Mỗi từ vựng cá nhân bạn thêm cần thuộc một bộ sưu tập (Deck) để hệ thống có thể lên lịch ôn tập, học ngắt quãng và áp dụng vào trò chơi.
          </p>

          <div className="mt-6 flex flex-col items-center gap-3">
            <Link href="/decks">
              <Button size="lg">
                <FolderPlus size={18} /> Đi tới Quản lý bộ sưu tập để tạo deck
              </Button>
            </Link>
            <span className="text-2xs font-bold text-muted">hoặc tạo nhanh một bộ sưu tập ngay tại đây</span>
            <div className="flex w-full max-w-sm items-center gap-2">
              <input
                type="text"
                value={quickDeckName}
                onChange={(e) => setQuickDeckName(e.target.value)}
                placeholder="Tên bộ sưu tập (VD: Từ vựng giao tiếp)..."
                className="h-10 flex-1 rounded-xl border border-line bg-cream px-3 text-xs font-bold text-ink outline-none focus:border-primary"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleQuickCreateDeck();
                  }
                }}
              />
              <Button
                type="button"
                disabled={creatingDeck || !quickDeckName.trim()}
                onClick={handleQuickCreateDeck}
              >
                {creatingDeck ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Tạo
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (created) {
    const savedDeck = decks.find((d) => d.id === selectedDeckId);
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card className="overflow-hidden p-0 text-center">
          <div className="mesh-hero px-6 py-8 text-white">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-3xl bg-white/15 text-4xl backdrop-blur">🎉</div>
            <h1 className="font-display text-2xl font-extrabold">{t("add.saved")}</h1>
            <p className="mt-1 text-sm font-semibold text-white/75">{t("add.savedDesc", { word: created.word })}</p>
            {savedDeck && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-bold text-white backdrop-blur">
                <Folder size={13} /> Bộ sưu tập: {savedDeck.name}
              </p>
            )}
          </div>
          <div className="space-y-4 p-5">
            <div className="flex items-center justify-center gap-2">
              <LevelBadge level={created.level} />
              <TopicBadge topic={created.topic} />
              <Badge tone="sun">{t("add.yours")}</Badge>
            </div>
            <p className="font-display text-2xl font-extrabold text-ink">{created.word}</p>
            <p className="text-sm font-semibold text-muted">{created.meaning}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setCreated(null)}>
                <Plus size={16} /> {t("add.addAnother")}
              </Button>
              {savedDeck && (
                <Link href={`/decks?id=${savedDeck.id}`}>
                  <Button variant="outline">
                    <Folder size={16} /> Xem bộ sưu tập ({savedDeck.name})
                  </Button>
                </Link>
              )}
              <Link href={`/vocabulary?q=${encodeURIComponent(created.word)}`}>
                <Button variant="outline">
                  <Search size={16} /> {t("add.viewInDictionary")}
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Badge tone="primary">
            <Plus size={12} /> {t("nav.add")}
          </Badge>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("add.title")}</h1>
          <p className="mt-1 max-w-2xl text-sm font-medium text-muted">{t("add.subtitle")}</p>
        </div>
        <Link href="/vocabulary">
          <Button variant="outline" size="sm">← {t("nav.dictionary")}</Button>
        </Link>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
        <Card className="p-5 sm:p-6">
          <form onSubmit={submit} className="space-y-4">
            {/* Bộ sưu tập (Deck) */}
            <div className="rounded-2xl border border-line/80 bg-cream/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                  Bộ sưu tập lưu từ <span className="text-coral">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowQuickCreate((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-2xs font-bold text-primary hover:underline"
                  >
                    <Plus size={12} /> {showQuickCreate ? "Hủy" : "Tạo deck mới"}
                  </button>
                  <span className="text-muted/40">·</span>
                  <Link href="/decks" className="inline-flex items-center gap-1 text-2xs font-bold text-muted hover:text-ink">
                    Quản lý bộ sưu tập <ExternalLink size={11} />
                  </Link>
                </div>
              </div>

              {showQuickCreate ? (
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={quickDeckName}
                    onChange={(e) => setQuickDeckName(e.target.value)}
                    placeholder="Tên bộ sưu tập mới (VD: IELTS Speaking)..."
                    className="h-9 flex-1 rounded-xl border border-line bg-surface px-3 text-xs font-bold text-ink outline-none focus:border-primary"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleQuickCreateDeck();
                      }
                    }}
                  />
                  <Button
                    size="sm"
                    type="button"
                    disabled={creatingDeck || !quickDeckName.trim()}
                    onClick={handleQuickCreateDeck}
                  >
                    {creatingDeck ? <Loader2 size={13} className="animate-spin" /> : <FolderPlus size={13} />} Lưu deck
                  </Button>
                </div>
              ) : (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {decks.map((deck) => {
                    const isSelected = deck.id === selectedDeckId;
                    return (
                      <button
                        key={deck.id}
                        type="button"
                        onClick={() => setSelectedDeckId(deck.id)}
                        className={`flex items-center justify-between rounded-xl border p-2.5 text-left transition ${
                          isSelected
                            ? "border-primary bg-primary-soft/50 ring-2 ring-primary/20"
                            : "border-line bg-surface hover:border-primary/50"
                        }`}
                      >
                        <div className="flex items-center gap-2 overflow-hidden">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: deck.color || "var(--color-primary)" }}
                          />
                          <span className="truncate text-xs font-bold text-ink">
                            {deck.name}
                          </span>
                        </div>
                        <span className="text-2xs font-medium text-muted shrink-0">
                          {deck.wordIds?.length ?? 0} từ
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("add.word")} required>
                <input
                  value={form.word}
                  onChange={(event) => update("word", event.target.value)}
                  placeholder="e.g. resilient"
                  className={inputClass}
                />
              </Field>
              <Field label={t("add.phonetic")}>
                <input
                  value={form.phoneticUs}
                  onChange={(event) => update("phoneticUs", event.target.value)}
                  placeholder="/rɪˈzɪliənt/"
                  className={inputClass}
                />
              </Field>
            </div>

            <Field
              label={t("add.meaning")}
              required
              action={
                <button
                  type="button"
                  onClick={() => autoTranslate("meaning")}
                  disabled={translating === "meaning"}
                  className="inline-flex items-center gap-1 text-2xs font-extrabold text-primary hover:underline disabled:opacity-50"
                >
                  {translating === "meaning" ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />} {t("add.autoTranslate")}
                </button>
              }
            >
              <input
                value={form.meaning}
                onChange={(event) => update("meaning", event.target.value)}
                placeholder={t("add.meaningPlaceholder")}
                className={inputClass}
              />
            </Field>

            <Field label={t("add.definition")}>
              <input
                value={form.definition}
                onChange={(event) => update("definition", event.target.value)}
                placeholder="able to recover quickly from difficulties"
                className={inputClass}
              />
            </Field>

            <Field
              label={t("add.example")}
              action={
                <button
                  type="button"
                  onClick={() => autoTranslate("example")}
                  disabled={translating === "example"}
                  className="inline-flex items-center gap-1 text-2xs font-extrabold text-primary hover:underline disabled:opacity-50"
                >
                  {translating === "example" ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />} {t("add.translateExample")}
                </button>
              }
            >
              <textarea
                value={form.example}
                onChange={(event) => update("example", event.target.value)}
                rows={2}
                placeholder={t("add.examplePlaceholder")}
                className={`${inputClass} h-auto py-2.5`}
              />
            </Field>

            <Field label={t("add.exampleTranslation")}>
              <input
                value={form.exampleTranslation}
                onChange={(event) => update("exampleTranslation", event.target.value)}
                placeholder={t("add.exampleTranslationPlaceholder")}
                className={inputClass}
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t("common.level")} plain>
                <Select
                  value={form.level}
                  options={levelOptions}
                  onChange={(value) => update("level", value as Level)}
                  ariaLabel={t("common.level")}
                />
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
                <Select
                  value={form.type}
                  options={typeOptions}
                  onChange={(value) => update("type", value as WordType)}
                  ariaLabel={t("common.type")}
                />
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

            <Field label={t("add.image")}>
              <div className="space-y-2">
                <input
                  value={form.imageUrl}
                  onChange={(event) => update("imageUrl", event.target.value)}
                  placeholder="https://..."
                  className={inputClass}
                />
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) handleUpload(file);
                      event.target.value = "";
                    }}
                  />
                  <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {t("add.upload")}
                  </Button>
                  <Button
                    type="button"
                    variant="soft"
                    size="sm"
                    onClick={() => {
                      setImageOpen(true);
                      if (!imageQuery) setImageQuery(form.word);
                    }}
                  >
                    <Search size={14} /> {t("add.searchImage")}
                  </Button>
                </div>
                {uploadError && <p className="text-xs font-bold text-[#d95736]">{uploadError}</p>}
                <p className="text-2xs font-medium leading-relaxed text-muted">
                  {t("add.imageHint")}
                </p>
              </div>
            </Field>

            {error && <div className="rounded-2xl bg-coral-soft px-4 py-3 text-xs font-bold leading-relaxed text-[#b4442a]">{error}</div>}

            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <Button type="submit" disabled={saving} size="lg">
                {saving ? <Spinner className="text-white" /> : <CheckCircle2 size={18} />} {t("common.save")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setForm(EMPTY_FORM)}>
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        </Card>

        <div className="space-y-4">
          <Card className="overflow-hidden p-0">
            <div className="border-b border-line px-4 py-3">
              <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-muted">{t("add.preview")}</p>
            </div>
            <WordImage word={preview} className="h-40 w-full" />
            <div className="p-4">
              <div className="flex flex-wrap gap-1.5">
                <LevelBadge level={form.level} />
                <TopicBadge topic={form.topic} />
                <Badge tone="sun">{t("add.yours")}</Badge>
              </div>
              <p className="mt-2 font-display text-2xl font-extrabold text-ink">{preview.word}</p>
              <p className="font-mono text-xs font-bold text-muted">{form.phoneticUs || "—"}</p>
              <p className="mt-2 text-sm font-bold leading-snug text-ink">{preview.meaning}</p>
              {preview.example && <p className="mt-2 text-xs font-medium italic leading-relaxed text-muted">“{preview.example}”</p>}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
              <Lightbulb size={15} className="text-primary" /> {t("add.tipsTitle")}
            </div>
            <ul className="mt-2 space-y-1.5 text-xs font-medium leading-relaxed text-muted">
              <li>• {t("add.tip1")}</li>
              <li>• {t("add.tip2")}</li>
              <li>• {t("add.tip3")}</li>
              <li>• {t("add.tip4")}</li>
            </ul>
            <Link href="/learn" className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-primary hover:underline">
              {t("add.learnNew")} <ArrowRight size={12} />
            </Link>
          </Card>
        </div>
      </div>

      <Modal open={imageOpen} onClose={() => setImageOpen(false)} title={t("add.imageSearchTitle")} wide>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={imageQuery}
              onChange={(event) => setImageQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  searchForImages();
                }
              }}
              placeholder={t("add.imageSearchPlaceholder")}
              className="h-10 w-full rounded-xl border border-line bg-cream pl-9 pr-3 text-sm font-semibold outline-none focus:border-primary/40"
            />
          </div>
          <Button onClick={searchForImages} disabled={imageLoading}>
            {imageLoading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} {t("add.search")}
          </Button>
        </div>

        {imageError && (
          <div className="mt-3 rounded-2xl bg-coral-soft px-3.5 py-2.5 text-xs font-bold text-[#b4442a]">
            {imageError}
          </div>
        )}

        {imageLoading ? (
          <ImageGridSkeleton count={6} />
        ) : imageResults.length ? (
          <div className="mt-4 grid max-h-[50vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
            {imageResults.map((image) => (
              <button
                key={image.id}
                onClick={() => {
                  update("imageUrl", image.fullUrl || image.url);
                  update("imageCredit", `${image.creator || "Openverse"} · ${image.license}`);
                  setImageOpen(false);
                }}
                className="group overflow-hidden rounded-2xl border-2 border-line bg-cream text-left transition-all hover:border-primary"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image.url}
                  alt={image.title}
                  loading="lazy"
                  onError={(event) => {
                    // Openverse thumbnails can expire; retry the original file.
                    const img = event.currentTarget;
                    if (image.fullUrl && img.src !== image.fullUrl) img.src = image.fullUrl;
                  }}
                  className="h-28 w-full object-cover transition-transform group-hover:scale-105"
                />
                <p className="line-clamp-1 px-2 py-1.5 text-2xs font-bold text-muted">{image.title || imageQuery}</p>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-line bg-cream/50 px-4 py-10 text-center">
            <ImageIcon size={28} className="mx-auto text-muted/50" />
            <p className="mt-2 text-xs font-bold text-muted">{t("add.imageEmpty")}</p>
          </div>
        )}
        <p className="mt-3 text-2xs font-medium text-muted">{t("add.imageCreditNote")}</p>
      </Modal>
    </div>
  );
}

const inputClass =
  "h-11 w-full rounded-xl border border-line bg-cream px-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/50 focus:border-primary/40 focus:ring-4 focus:ring-primary/10";

function Field({
  label,
  required,
  action,
  plain = false,
  children,
}: {
  label: string;
  required?: boolean;
  action?: React.ReactNode;
  /** Wraps the control in a `div` instead of a `label` (for button-based pickers). */
  plain?: boolean;
  children: React.ReactNode;
}) {
  const caption = (
    <span className="mb-1 flex items-center justify-between gap-2">
      <span className="text-xs font-extrabold uppercase tracking-[0.12em] text-muted">
        {label} {required && <span className="text-coral">*</span>}
      </span>
      {action}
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
