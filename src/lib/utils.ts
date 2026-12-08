import type { PosClass, WordType } from "@/lib/types";

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/**
 * Localized part-of-speech label. The stored `partOfSpeech` string is Vietnamese
 * (or the word type), so it is only shown as-is for Vietnamese learners.
 */
export function posLabel(
  word: { type?: WordType; posClass?: PosClass; partOfSpeech?: string },
  t: (key: string) => string,
  language: string
) {
  if (word.type === "idiom") return t("type.idiom");
  if (word.type === "phrase") return t("type.phrase");
  if (word.type === "phrasal-verb") return t("type.phrasalVerb");
  if (word.posClass && word.posClass !== "other") return t(`pos.${word.posClass}`);
  if (language === "vi" && word.partOfSpeech) return word.partOfSpeech;
  return t("pos.other");
}

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sample<T>(items: T[], count: number): T[] {
  return shuffle(items).slice(0, count);
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function percent(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

export function dateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60_000);
}

export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000);
}

export function startOfDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatDate(value: string | Date, locale = "vi-VN") {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

export function formatDateTime(value: string | Date, locale = "vi-VN") {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function relativeTime(value: string | Date, locale = "vi") {
  const date = typeof value === "string" ? new Date(value) : value;
  const diff = date.getTime() - Date.now();
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60_000);
  const hours = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);
  const units = {
    vi: { min: "phút", hour: "giờ", day: "ngày", after: "nữa", before: "trước", now: "vừa xong" },
    en: { min: "min", hour: "h", day: "days", after: "in", before: "ago", now: "just now" },
    zh: { min: "分钟", hour: "小时", day: "天", after: "后", before: "前", now: "刚刚" },
  };
  const u = units[(locale as keyof typeof units) in units ? (locale as keyof typeof units) : "en"];

  if (abs < 60_000) return u.now;
  const pick = (amount: number, unit: string) => {
    if (locale === "zh") return diff > 0 ? `${amount} ${unit}${u.after}` : `${amount} ${unit}${u.before}`;
    if (locale === "vi") return diff > 0 ? `${amount} ${unit} ${u.after}` : `${amount} ${unit} ${u.before}`;
    return diff > 0 ? `${u.after} ${amount} ${unit}` : `${amount} ${unit} ${u.before}`;
  };
  if (minutes < 60) return pick(minutes, u.min);
  if (hours < 24) return pick(hours, u.hour);
  return pick(days, u.day);
}

export function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function normalizeAnswer(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[\s,.]+/g, "")
    .replace(/[!?]+$/g, "");
}

/** A letter box or a separator that the spelling input fills in automatically. */
export interface SpellingToken {
  char: string;
  /** True for a character the learner types; false for an auto-inserted one. */
  fill: boolean;
}

/**
 * Splits a word into the characters the learner must type and the separators
 * (spaces, hyphens, apostrophes, periods...) that the input can place for them.
 * Normalizing first keeps an accented letter as one box.
 */
export function spellingTokens(word: string): SpellingToken[] {
  return Array.from(word.normalize("NFC").trim()).map((char) => ({
    char,
    fill: /[\p{L}\p{N}]/u.test(char),
  }));
}

/** Number of boxes a learner actually fills; separators are pre-placed. */
export function spellingLength(word: string) {
  return spellingTokens(word).filter((token) => token.fill).length;
}

/** Drops separators from an input so typing "generationgap" is still valid. */
export function sanitizeSpellingInput(value: string) {
  return value.normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Re-inserts the separators the spelling grid pre-placed (spaces, hyphens,
 * apostrophes) so a feedback message shows "a steep learning c" instead of the
 * unreadable "asteeplearningc".
 */
export function formatSpellingAnswer(input: string, pattern: string) {
  const typed = sanitizeSpellingInput(input);
  if (!pattern) return typed;

  let letterIndex = 0;
  let formatted = "";
  for (const token of spellingTokens(pattern)) {
    if (token.fill) {
      if (letterIndex < typed.length) formatted += typed[letterIndex++];
      continue;
    }
    // Keep a separator only when the learner reached it and typed on, so a
    // half-finished answer never ends with a dangling space or hyphen.
    if (letterIndex > 0 && letterIndex < typed.length) formatted += token.char;
  }

  return formatted + typed.slice(letterIndex);
}

/**
 * Spelling answers ignore case and every separator. The UI pre-inserts spaces,
 * hyphens and apostrophes, so the learner never has to type them.
 */
export function isAnswerCorrect(input: string, expected: string) {
  return sanitizeSpellingInput(input).toLowerCase() === sanitizeSpellingInput(expected).toLowerCase();
}

export function uniqueBy<T>(items: T[], key: (item: T) => string) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const value = key(item);
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}
