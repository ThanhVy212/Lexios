"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Upload, X } from "lucide-react";
import { useSettings } from "@/components/providers";
import { Badge, Button, Modal, Select, Spinner } from "@/components/ui";
import { LEVEL_ORDER, TOPIC_KEYS, topicInfo, topicName } from "@/data/topics";
import { createAdminWord, updateAdminWord, uploadImage } from "@/lib/api";
import type { AdminWord, Level, Word, WordType } from "@/lib/types";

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

export type WordEditorFormState = typeof EMPTY_FORM;

function splitList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function errorMessage(cause: unknown, fallback: string, rateLimited: string) {
  const message = cause instanceof Error ? cause.message : fallback;
  return message === "rate_limited" ? rateLimited : message;
}

export function formFromWord(word: AdminWord | Word | null): WordEditorFormState {
  if (!word) return EMPTY_FORM;
  return {
    word: word.word || "",
    meaning: word.meaning || "",
    definition: word.definition || "",
    example: word.example || "",
    exampleTranslation: word.exampleTranslation || "",
    phoneticUs: word.phoneticUs || "",
    phoneticUk: word.phoneticUk || "",
    level: (word.level || "B1") as Level,
    topic: word.topic || "general",
    type: (word.type || "word") as WordType,
    partOfSpeech: word.partOfSpeech || "noun",
    imageUrl: word.imageUrl || "",
    synonyms: Array.isArray(word.synonyms) ? word.synonyms.join(", ") : "",
    antonyms: Array.isArray(word.antonyms) ? word.antonyms.join(", ") : "",
    collocations: Array.isArray(word.collocations) ? word.collocations.join(", ") : "",
  };
}

export const inputClass =
  "h-11 w-full rounded-xl border border-line bg-cream px-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/50 focus:border-primary/40 focus:ring-4 focus:ring-primary/10";

export function Field({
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

export interface AdminWordEditorModalProps {
  open: boolean;
  initial: AdminWord | Word | null;
  onClose: () => void;
  onSaved: (message: string, updatedWord?: AdminWord) => void;
  banner?: React.ReactNode;
}

export default function AdminWordEditorModal({
  open,
  initial,
  onClose,
  onSaved,
  banner,
}: AdminWordEditorModalProps) {
  const { t, language } = useSettings();
  const [form, setForm] = useState<WordEditorFormState>(() => formFromWord(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const adminInitial: AdminWord | null = useMemo(() => {
    if (!initial) return null;
    const adminWord = initial as AdminWord;
    return {
      ...initial,
      collection: adminWord.collection || (initial.personal ? "personal" : "dictionary"),
      ownerId: adminWord.ownerId,
      ownerEmail: adminWord.ownerEmail,
    };
  }, [initial]);

  useEffect(() => {
    if (open) {
      setForm(formFromWord(initial));
      setError("");
      setUploadError("");
      setUploading(false);
    }
  }, [open, initial]);

  const handleUpload = async (file: File) => {
    setUploading(true);
    setUploadError("");
    try {
      const url = await uploadImage(file);
      update("imageUrl", url);
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : t("add.uploadFailed") || "Tải ảnh thất bại");
    } finally {
      setUploading(false);
    }
  };

  const update = <K extends keyof WordEditorFormState>(key: K, value: WordEditorFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const levelOptions = useMemo(
    () => LEVEL_ORDER.map((item) => ({ value: item, label: item })),
    []
  );
  const topicOptions = useMemo(
    () =>
      TOPIC_KEYS.map((key) => ({
        value: key,
        label: topicName(key, language),
        icon: topicInfo(key).icon,
      })),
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
      if (adminInitial) {
        // Update existing word and take the server's normalised copy back into
        // the list, so the row matches what the database now holds.
        const saved = await updateAdminWord(adminInitial.id, {
          ...payload,
          ownerId: adminInitial.ownerId,
        });

        const updatedWord: AdminWord = {
          ...adminInitial,
          ...saved,
          collection: adminInitial.collection,
          ownerId: adminInitial.ownerId,
        };

        onSaved(t("admin.saved"), updatedWord);
      } else {
        // Create new word.
        const created = await createAdminWord(payload);

        onSaved(t("admin.created"), { ...created, collection: "dictionary" });
      }
    } catch (cause) {
      setError(errorMessage(cause, t("admin.saveFailed"), t("common.rateLimited")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={adminInitial ? t("admin.editTitle") : t("admin.createTitle")}
      wide
      dismissible={false}
    >
      <form onSubmit={submit} className="space-y-4">
        {banner}

        {adminInitial && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-cream px-3.5 py-2.5">
            <Badge tone={adminInitial.collection === "personal" ? "sun" : "sky"}>
              {adminInitial.collection === "personal"
                ? t("admin.collection.personal")
                : t("admin.collection.dictionary")}
            </Badge>
            <span className="text-2xs font-bold text-muted">
              {t("admin.owner")}: {adminInitial.ownerEmail || t("admin.noOwner")}
            </span>
            <span className="ml-auto text-2xs font-bold text-muted">{adminInitial.id}</span>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("add.word")} required>
            <input
              value={form.word}
              onChange={(event) => update("word", event.target.value)}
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

        <Field label={t("add.meaning")} required>
          <input
            value={form.meaning}
            onChange={(event) => update("meaning", event.target.value)}
            className={inputClass}
          />
        </Field>

        <Field label={t("add.definition")}>
          <input
            value={form.definition}
            onChange={(event) => update("definition", event.target.value)}
            className={inputClass}
          />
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

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("admin.partOfSpeech")}>
            <input
              value={form.partOfSpeech}
              onChange={(event) => update("partOfSpeech", event.target.value)}
              placeholder="noun"
              className={inputClass}
            />
          </Field>
          <Field label={t("add.image") || "Ảnh minh họa"}>
            <div className="flex gap-2">
              <input
                value={form.imageUrl}
                onChange={(event) => update("imageUrl", event.target.value)}
                placeholder="https://... hoặc chọn ảnh từ máy"
                className={inputClass}
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload(f);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                className="shrink-0 px-3"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                title="Chọn ảnh từ máy"
              >
                {uploading ? (
                  <Loader2 size={16} className="animate-spin text-primary" />
                ) : (
                  <Upload size={16} className="text-primary" />
                )}
                <span className="hidden sm:inline">Tải lên</span>
              </Button>
            </div>
            {uploadError && (
              <p className="mt-1 text-2xs font-semibold text-[#b4442a]">{uploadError}</p>
            )}
            {form.imageUrl && (
              <div className="mt-2 flex items-center gap-2 rounded-xl border border-line bg-cream p-2">
                <img
                  src={form.imageUrl}
                  alt="Preview"
                  className="h-10 w-10 shrink-0 rounded-lg object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = "none";
                  }}
                />
                <span className="flex-1 truncate text-2xs font-medium text-muted">
                  {form.imageUrl}
                </span>
                <button
                  type="button"
                  onClick={() => update("imageUrl", "")}
                  className="rounded-lg p-1 text-muted hover:bg-cream-dark hover:text-ink"
                  title="Xóa ảnh"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("add.synonyms")}>
            <input
              value={form.synonyms}
              onChange={(event) => update("synonyms", event.target.value)}
              placeholder="tough, strong"
              className={inputClass}
            />
          </Field>
          <Field label={t("add.antonyms")}>
            <input
              value={form.antonyms}
              onChange={(event) => update("antonyms", event.target.value)}
              placeholder="fragile"
              className={inputClass}
            />
          </Field>
          <Field label={t("add.collocations")}>
            <input
              value={form.collocations}
              onChange={(event) => update("collocations", event.target.value)}
              placeholder="resilient economy"
              className={inputClass}
            />
          </Field>
        </div>

        {error && (
          <div className="rounded-2xl bg-coral-soft px-4 py-3 text-xs font-bold leading-relaxed text-[#b4442a]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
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
