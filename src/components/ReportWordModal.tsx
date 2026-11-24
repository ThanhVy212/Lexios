"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Flag, Loader2 } from "lucide-react";
import { useSettings } from "@/components/providers";
import { Button, Modal } from "@/components/ui";
import { createWordReport } from "@/lib/api";
import type { Word, WordReportReason } from "@/lib/types";

const REASONS: WordReportReason[] = [
  "wrong_meaning",
  "broken_audio",
  "typo",
  "bad_example",
  "wrong_topic",
  "wrong_level",
  "wrong_pos",
  "wrong_image",
  "other",
];

interface ReportWordModalProps {
  word: Word | null;
  isOpen?: boolean;
  open?: boolean;
  onClose: () => void;
}

export default function ReportWordModal({ word, isOpen, open, onClose }: ReportWordModalProps) {
  const isVisible = open ?? isOpen ?? false;
  const { t } = useSettings();
  const [reason, setReason] = useState<WordReportReason>("wrong_meaning");
  const [description, setDescription] = useState("");
  const [suggestedCorrection, setSuggestedCorrection] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  if (!word) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      await createWordReport({
        wordId: word.id,
        word: word.word,
        reason,
        description,
        suggestedCorrection,
      });

      setSuccess(true);
      setTimeout(() => {
        setSuccess(false);
        setDescription("");
        setSuggestedCorrection("");
        onClose();
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send report");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={isVisible} onClose={onClose} title={t("report.title")}>
      {success ? (
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-mint-soft text-[#1b7f5a]">
            <CheckCircle2 size={32} />
          </div>
          <p className="mt-3 text-base font-extrabold text-ink">{t("report.success")}</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-2xl border border-line bg-cream/70 p-3.5">
            <div className="flex items-center gap-2 text-sm font-extrabold text-ink">
              <Flag size={15} className="text-primary" />
              <span>{word.word}</span>
              {word.phoneticUs && (
                <span className="text-2xs font-semibold text-muted">/{word.phoneticUs}/</span>
              )}
            </div>
            <p className="mt-1 line-clamp-2 text-xs font-medium text-muted">{word.meaning}</p>
          </div>

          <div>
            <label className="mb-2 block text-xs font-extrabold text-ink">
              {t("report.reason")}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-bold transition-all ${
                    reason === r
                      ? "border-primary bg-primary-soft text-primary shadow-sm"
                      : "border-line bg-paper text-muted hover:border-line-hard hover:text-ink"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      reason === r ? "bg-primary" : "bg-line-hard"
                    }`}
                  />
                  <span>{t(`report.reason.${r}`)}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-extrabold text-ink">
              {t("report.correction")}
            </label>
            <input
              type="text"
              value={suggestedCorrection}
              onChange={(e) => setSuggestedCorrection(e.target.value)}
              placeholder={t("report.correctionPlaceholder")}
              className="h-10 w-full rounded-xl border border-line bg-paper px-3 text-xs font-medium text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-extrabold text-ink">
              {t("report.description")}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("report.descriptionPlaceholder")}
              className="w-full resize-none rounded-xl border border-line bg-paper p-3 text-xs font-medium text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-coral-soft p-2.5 text-xs font-semibold text-[#b4442a]">
              <AlertCircle size={14} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? <Loader2 size={15} className="animate-spin" /> : <Flag size={15} />}
              {t("report.submit")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
