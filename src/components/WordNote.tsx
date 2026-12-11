"use client";

import { useEffect, useState } from "react";
import { NotebookPen, Pencil, Trash2 } from "lucide-react";
import { useSettings } from "@/components/providers";
import { Button } from "@/components/ui";

/**
 * A small per-word note editor. The parent owns persistence, so the same block
 * can live on a learn card, a review question or the dictionary detail sheet.
 */
export default function WordNote({
  note,
  onSave,
  onEditingChange,
  showEmpty = true,
  className = "",
}: {
  note: string;
  onSave: (value: string) => void;
  /** Lets the parent hold off auto-advance while a note is being written. */
  onEditingChange?: (editing: boolean) => void;
  /** When false, an empty note renders nothing (useful inside a quiz card). */
  showEmpty?: boolean;
  className?: string;
}) {
  const { t } = useSettings();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);

  useEffect(() => {
    onEditingChange?.(editing);
  }, [editing, onEditingChange]);

  useEffect(() => {
    // A question can change under the editor; never leave the parent paused.
    return () => onEditingChange?.(false);
  }, [onEditingChange]);

  const openEditor = () => {
    setDraft(note);
    setEditing(true);
  };

  if (!note && !showEmpty && !editing) return null;

  if (editing) {
    return (
      <div className={className}>
        <p className="text-2xs font-extrabold uppercase tracking-[0.16em] text-primary">
          {t("learn.noteTitle")}
        </p>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t("learn.notePlaceholder")}
          rows={3}
          autoFocus
          className="mt-2 w-full resize-none rounded-xl border border-line bg-paper px-3 py-2 text-sm font-semibold text-ink outline-none transition focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              onSave(draft.trim());
              setEditing(false);
            }}
          >
            {t("common.save")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
            {t("common.cancel")}
          </Button>
          {note && (
            <Button
              size="sm"
              variant="ghost"
              className="text-[#b4442a]"
              onClick={() => {
                onSave("");
                setDraft("");
                setEditing(false);
              }}
            >
              <Trash2 size={13} /> {t("common.delete")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <button
        type="button"
        onClick={openEditor}
        className={`flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line px-3 py-2 text-2xs font-extrabold text-muted transition-colors hover:border-primary/40 hover:text-primary ${className}`}
      >
        <NotebookPen size={13} /> {t("learn.noteAdd")}
      </button>
    );
  }

  return (
    <div className={`rounded-2xl border border-sun/40 bg-sun-soft/50 p-3 ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1 text-2xs font-extrabold uppercase tracking-[0.16em] text-[#8a6200]">
          <NotebookPen size={12} /> {t("learn.noteTitle")}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={openEditor}
            aria-label={t("common.edit")}
            className="rounded-lg p-1 text-muted transition-colors hover:text-ink"
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            onClick={() => onSave("")}
            aria-label={t("common.delete")}
            className="rounded-lg p-1 text-muted transition-colors hover:text-[#b4442a]"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm font-semibold leading-relaxed text-ink">{note}</p>
    </div>
  );
}
