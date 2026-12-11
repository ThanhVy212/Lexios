"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Personal notes / mnemonics per word, kept on this device. Notes are not part
 * of the review schedule, so they never slow down a progress write; they are
 * also namespaced per account so one learner never reads another's notes.
 */
const PREFIX = "lexio:word-notes:v1:";
const NOTES_EVENT = "lexio:word-notes";

function storageKey(userId: string) {
  return `${PREFIX}${userId || "guest"}`;
}

export function readWordNotes(userId: string): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const notes: Record<string, string> = {};
    for (const [wordId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim()) notes[wordId] = value;
    }
    return notes;
  } catch {
    return {};
  }
}

export function writeWordNote(userId: string, wordId: string, note: string) {
  if (typeof window === "undefined" || !wordId) return;
  const notes = readWordNotes(userId);
  const trimmed = note.trim();
  if (trimmed) notes[wordId] = trimmed;
  else delete notes[wordId];
  try {
    if (Object.keys(notes).length) {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(notes));
    } else {
      window.localStorage.removeItem(storageKey(userId));
    }
    window.dispatchEvent(new Event(NOTES_EVENT));
  } catch {
    // A blocked/private storage simply keeps the note for this render only.
  }
}

export function useWordNotes(userId: string) {
  const [notes, setNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    const sync = () => setNotes(readWordNotes(userId));
    sync();
    window.addEventListener(NOTES_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(NOTES_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [userId]);

  const saveNote = useCallback(
    (wordId: string, note: string) => {
      writeWordNote(userId, wordId, note);
      setNotes(readWordNotes(userId));
    },
    [userId]
  );

  const noteFor = useCallback((wordId: string) => notes[wordId] ?? "", [notes]);

  return { notes, noteFor, saveNote };
}
