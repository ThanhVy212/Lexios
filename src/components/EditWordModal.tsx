"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Upload, X } from "lucide-react";
import { useSettings } from "@/components/providers";
import { Button, Modal, Select, Spinner } from "@/components/ui";
import { LEVEL_ORDER, TOPIC_KEYS, topicInfo, topicName } from "@/data/topics";
import { updateWord, uploadImage } from "@/lib/api";
import type { Level, Word, WordType } from "@/lib/types";

interface EditWordModalProps {
  open: boolean;
  word: Word | null;
  onClose: () => void;
  onSaved: (updated: Word) => void;
}

const inputClass =
  "h-11 w-full rounded-xl border border-line bg-cream px-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/50 focus:border-primary/40 focus:ring-4 focus:ring-primary/10";

function splitList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function EditWordModal({ open, word, onClose, onSaved }: EditWordModalProps) {
  const { t, language } = useSettings();

  const [form, setForm] = useState({
    word: "",
    meaning: "",
    definition: "",
    example: "",
    exampleTranslation: "",
    phoneticUs: "",
    level: "B1" as Level,
    topic: "general",
    type: "word" as WordType,
    partOfSpeech: "noun",
    imageUrl: "",
    synonyms: "",
    antonyms: "",
    collocations: "",
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (word && open) {
      setForm({
        word: word.word || "",
        meaning: word.meaning || "",
        definition: word.definition || "",
        example: word.example || "",
        exampleTranslation: word.exampleTranslation || "",
        phoneticUs: word.phoneticUs || "",
        level: word.level || "B1",
        topic: word.topic || "general",
        type: word.type || "word",
        partOfSpeech: word.partOfSpeech || "noun",
        imageUrl: word.imageUrl || "",
        synonyms: Array.isArray(word.synonyms) ? word.synonyms.join(", ") : "",
        antonyms: Array.isArray(word.antonyms) ? word.antonyms.join(", ") : "",
        collocations: Array.isArray(word.collocations) ? word.collocations.join(", ") : "",
      });
      setError("");
      setUploadError("");
      setUploading(false);
    }
  }, [word, open]);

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

  const update = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!word) return;

    if (!form.word.trim() || !form.meaning.trim()) {
      setError(t("add.required") || "Vui lòng nhập từ và nghĩa.");
      return;
    }

    setSaving(true);
    setError("");

    try {
      const payload: Partial<Word> = {
        word: form.word.trim(),
        meaning: form.meaning.trim(),
        definition: form.definition.trim(),
        example: form.example.trim(),
        exampleTranslation: form.exampleTranslation.trim(),
        phoneticUs: form.phoneticUs.trim(),
        level: form.level,
        topic: form.topic,
        type: form.type,
        partOfSpeech: form.partOfSpeech.trim(),
        imageUrl: form.imageUrl.trim(),
        synonyms: splitList(form.synonyms),
        antonyms: splitList(form.antonyms),
        collocations: splitList(form.collocations),
      };

      const updated = await updateWord(word.id, payload);
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update word");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={word ? `${t("common.edit") || "Sửa từ"}: ${word.word}` : "Sửa từ"}
      wide
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.word")} <span className="text-coral">*</span>
            </label>
            <input
              value={form.word}
              onChange={(e) => update("word", e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.phonetic")}
            </label>
            <input
              value={form.phoneticUs}
              onChange={(e) => update("phoneticUs", e.target.value)}
              placeholder="/rɪˈzɪliənt/"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
            {t("add.meaning")} <span className="text-coral">*</span>
          </label>
          <input
            value={form.meaning}
            onChange={(e) => update("meaning", e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
            {t("add.definition")}
          </label>
          <input
            value={form.definition}
            onChange={(e) => update("definition", e.target.value)}
            className={inputClass}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.example")}
            </label>
            <textarea
              value={form.example}
              onChange={(e) => update("example", e.target.value)}
              rows={2}
              className={`${inputClass} h-auto py-2.5`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.exampleTranslation")}
            </label>
            <textarea
              value={form.exampleTranslation}
              onChange={(e) => update("exampleTranslation", e.target.value)}
              rows={2}
              className={`${inputClass} h-auto py-2.5`}
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("common.level")}
            </label>
            <Select
              value={form.level}
              options={levelOptions}
              onChange={(v) => update("level", v as Level)}
              ariaLabel={t("common.level")}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("common.topic")}
            </label>
            <Select
              value={form.topic}
              options={topicOptions}
              onChange={(v) => update("topic", v)}
              ariaLabel={t("common.topic")}
              searchable
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("common.type")}
            </label>
            <Select
              value={form.type}
              options={typeOptions}
              onChange={(v) => update("type", v as WordType)}
              ariaLabel={t("common.type")}
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("admin.partOfSpeech") || "Từ loại"}
            </label>
            <input
              value={form.partOfSpeech}
              onChange={(e) => update("partOfSpeech", e.target.value)}
              placeholder="noun, verb..."
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.image") || "Ảnh minh họa"}
            </label>
            <div className="flex gap-2">
              <input
                value={form.imageUrl}
                onChange={(e) => update("imageUrl", e.target.value)}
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
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.synonyms")}
            </label>
            <input
              value={form.synonyms}
              onChange={(e) => update("synonyms", e.target.value)}
              placeholder="tough, strong"
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.antonyms")}
            </label>
            <input
              value={form.antonyms}
              onChange={(e) => update("antonyms", e.target.value)}
              placeholder="fragile"
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase tracking-wider text-muted">
              {t("add.collocations")}
            </label>
            <input
              value={form.collocations}
              onChange={(e) => update("collocations", e.target.value)}
              placeholder="resilient economy"
              className={inputClass}
            />
          </div>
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
