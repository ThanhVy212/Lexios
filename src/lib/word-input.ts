import type { Level, PosClass, Word, WordType } from "@/lib/types";
import {
  InputError,
  asRecord,
  readEnum,
  readString,
  readStringArray,
  readUrl,
} from "@/lib/validation";

export const WORD_LEVELS: readonly Level[] = ["A1", "A2", "B1", "B2", "C1", "C2"];
export const WORD_TYPES: readonly WordType[] = ["word", "phrase", "idiom", "phrasal-verb"];
export const POS_CLASSES: readonly PosClass[] = ["noun", "verb", "adjective", "adverb", "other"];

const TEXT_LIMITS = {
  word: 120,
  phonetic: 120,
  meaning: 1000,
  definition: 2000,
  example: 1000,
  exampleTranslation: 1000,
  partOfSpeech: 120,
  topic: 64,
  imageCredit: 300,
  translation: 2000,
} as const;

interface ParseWordOptions {
  requireCore?: boolean;
  /**
   * Translation-cache columns are written by the localize flow. Public routes
   * keep this false; internal admin updates may clear the cache when a meaning
   * changes.
   */
  allowTranslationCache?: boolean;
}

/**
 * Whitelists the fields a client may write. Anything not listed here — `id`,
 * `source`, `createdAt`, `personal`, `userId`, translation caches, unknown
 * keys — is dropped before it can reach a `$set`.
 */
export function parseWordInput(
  raw: unknown,
  { requireCore = false, allowTranslationCache = false }: ParseWordOptions = {}
): Partial<Word> {
  const body = asRecord(raw);
  const clean: Partial<Word> = {};

  const word = readString(body.word, "word", {
    minLength: 1,
    maxLength: TEXT_LIMITS.word,
  });
  const meaning = readString(body.meaning, "meaning", {
    minLength: 1,
    maxLength: TEXT_LIMITS.meaning,
  });
  if (requireCore) {
    if (!word) throw new InputError("word is required");
    if (!meaning) throw new InputError("meaning is required");
  }
  if (word !== undefined) clean.word = word;
  if (meaning !== undefined) clean.meaning = meaning;

  const phoneticUs = readString(body.phoneticUs, "phoneticUs", {
    maxLength: TEXT_LIMITS.phonetic,
  });
  if (phoneticUs !== undefined) clean.phoneticUs = phoneticUs;

  const phoneticUk = readString(body.phoneticUk, "phoneticUk", {
    maxLength: TEXT_LIMITS.phonetic,
  });
  if (phoneticUk !== undefined) clean.phoneticUk = phoneticUk;

  const definition = readString(body.definition, "definition", {
    maxLength: TEXT_LIMITS.definition,
  });
  if (definition !== undefined) clean.definition = definition;

  const example = readString(body.example, "example", { maxLength: TEXT_LIMITS.example });
  if (example !== undefined) clean.example = example;

  const exampleTranslation = readString(body.exampleTranslation, "exampleTranslation", {
    maxLength: TEXT_LIMITS.exampleTranslation,
  });
  if (exampleTranslation !== undefined) clean.exampleTranslation = exampleTranslation;

  const level = readEnum(body.level, "level", WORD_LEVELS);
  if (level !== undefined) clean.level = level;

  const topic = readString(body.topic, "topic", { maxLength: TEXT_LIMITS.topic });
  if (topic !== undefined) clean.topic = topic;

  const partOfSpeech = readString(body.partOfSpeech, "partOfSpeech", {
    maxLength: TEXT_LIMITS.partOfSpeech,
  });
  if (partOfSpeech !== undefined) clean.partOfSpeech = partOfSpeech;

  const posClass = readEnum(body.posClass, "posClass", POS_CLASSES);
  if (posClass !== undefined) clean.posClass = posClass;

  const type = readEnum(body.type, "type", WORD_TYPES);
  if (type !== undefined) clean.type = type;

  const imageUrl = readUrl(body.imageUrl, "imageUrl");
  if (imageUrl !== undefined) clean.imageUrl = imageUrl;

  const imageCredit = readString(body.imageCredit, "imageCredit", {
    maxLength: TEXT_LIMITS.imageCredit,
  });
  if (imageCredit !== undefined) clean.imageCredit = imageCredit;

  const audioUs = readUrl(body.audioUs, "audioUs");
  if (audioUs !== undefined) clean.audioUs = audioUs;

  const audioUk = readUrl(body.audioUk, "audioUk");
  if (audioUk !== undefined) clean.audioUk = audioUk;

  const synonyms = readStringArray(body.synonyms, "synonyms", {
    maxItems: 30,
    maxItemLength: 120,
  });
  if (synonyms !== undefined) clean.synonyms = synonyms;

  const antonyms = readStringArray(body.antonyms, "antonyms", {
    maxItems: 30,
    maxItemLength: 120,
  });
  if (antonyms !== undefined) clean.antonyms = antonyms;

  const collocations = readStringArray(body.collocations, "collocations", {
    maxItems: 30,
    maxItemLength: 120,
  });
  if (collocations !== undefined) clean.collocations = collocations;

  if (allowTranslationCache) {
    const meaningEn = readString(body.meaningEn, "meaningEn", {
      maxLength: TEXT_LIMITS.translation,
    });
    if (meaningEn !== undefined) clean.meaningEn = meaningEn;

    const meaningZh = readString(body.meaningZh, "meaningZh", {
      maxLength: TEXT_LIMITS.translation,
    });
    if (meaningZh !== undefined) clean.meaningZh = meaningZh;
  }

  return clean;
}

export function parseWordCreate(raw: unknown) {
  return parseWordInput(raw, { requireCore: true });
}

export function parseWordPatch(raw: unknown) {
  return parseWordInput(raw);
}

/** Store-level guard: still strips ownership/system fields, keeps cache clears. */
export function parseWordStorePatch(raw: unknown) {
  return parseWordInput(raw, { allowTranslationCache: true });
}

export function requireWordCore(input: Partial<Word>) {
  if (!input.word || !input.meaning) throw new InputError("word and meaning are required");
  return { word: input.word, meaning: input.meaning };
}

export function requireOwnerId(value: unknown) {
  return readString(value, "ownerId", {
    maxLength: 64,
    pattern: /^[A-Za-z0-9_-]+$/,
    patternMessage: "ownerId has an invalid format",
  });
}
