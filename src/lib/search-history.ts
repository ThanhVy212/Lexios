"use client";

/** Recent dictionary searches, stored on this device only. */
const KEY = "lexio:search-history:v1";
const MAX_ITEMS = 6;

export function loadSearchHistory(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

/** Moves one query to the front and returns the new list. */
export function pushSearchHistory(term: string): string[] {
  const cleaned = term.trim();
  if (!cleaned) return loadSearchHistory();
  const next = [cleaned, ...loadSearchHistory().filter((item) => item.toLowerCase() !== cleaned.toLowerCase())].slice(
    0,
    MAX_ITEMS
  );
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // History is a convenience; blocked storage must not break search.
    }
  }
  return next;
}

export function clearSearchHistory() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
