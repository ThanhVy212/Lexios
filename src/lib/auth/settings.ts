import { DEFAULT_SETTINGS, type AppSettings } from "@/lib/types";
import { normalizeVoiceId } from "@/lib/voices";

const LANGUAGES = new Set<AppSettings["language"]>(["vi", "en", "zh"]);
const ACCENTS = new Set<AppSettings["accent"]>(["us", "uk"]);
const THEMES = new Set<AppSettings["theme"]>(["light", "dark"]);
const COLLECTIONS = new Set<AppSettings["dictionaryCollection"]>([
  "all",
  "system",
  "personal",
  "learned",
  "mastered",
  "due",
]);

/** Accepts any object shape but only keeps known, in-range settings fields. */
export function sanitizeSettings(input: unknown): Partial<AppSettings> {
  if (!input || typeof input !== "object") return {};
  const source = input as Record<string, unknown>;
  const patch: Partial<AppSettings> = {};

  if (typeof source.language === "string" && LANGUAGES.has(source.language as AppSettings["language"])) {
    patch.language = source.language as AppSettings["language"];
  }
  if (typeof source.accent === "string" && ACCENTS.has(source.accent as AppSettings["accent"])) {
    patch.accent = source.accent as AppSettings["accent"];
  }
  const voice = normalizeVoiceId(source.voice);
  if (voice) {
    patch.voice = voice;
  }
  if (typeof source.theme === "string" && THEMES.has(source.theme as AppSettings["theme"])) {
    patch.theme = source.theme as AppSettings["theme"];
  }
  for (const key of ["masterVolume", "voiceVolume", "sfxVolume"] as const) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      patch[key] = Math.min(1, Math.max(0, value));
    }
  }
  if (
    typeof source.dictionaryCollection === "string" &&
    COLLECTIONS.has(source.dictionaryCollection as AppSettings["dictionaryCollection"])
  ) {
    patch.dictionaryCollection = source.dictionaryCollection as AppSettings["dictionaryCollection"];
  }
  if (
    typeof source.studyCollection === "string" &&
    COLLECTIONS.has(source.studyCollection as AppSettings["studyCollection"])
  ) {
    patch.studyCollection = source.studyCollection as AppSettings["studyCollection"];
  }
  if (typeof source.rate === "number" && Number.isFinite(source.rate)) {
    patch.rate = Math.min(2, Math.max(0.5, source.rate));
  }
  if (typeof source.dailyGoal === "number" && Number.isFinite(source.dailyGoal)) {
    patch.dailyGoal = Math.min(500, Math.max(1, Math.round(source.dailyGoal)));
  }

  return patch;
}

export function settingsWithDefaults(settings: unknown): AppSettings {
  return { ...DEFAULT_SETTINGS, ...sanitizeSettings(settings) };
}
