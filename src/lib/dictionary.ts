import type { PosClass } from "@/lib/types";

/**
 * English definitions are read from a real dictionary instead of being
 * machine-translated from Vietnamese, so learners see the sense a
 * lexicographer wrote rather than an approximate rendering.
 *
 * Oxford Dictionaries is queried when OXFORD_APP_ID / OXFORD_APP_KEY are
 * configured. Without keys the Wiktionary REST API is used, which also covers
 * idioms such as “a piece of cake”; the free Dictionary API is the last resort.
 * Results are memoised per process.
 */
const CACHE = new Map<string, string>();
const CACHE_LIMIT = 4000;
const TIMEOUT = 4000;
const MAX_LENGTH = 190;
/** Single words and short phrases: idioms such as “break the ice” have entries too. */
const LOOKUPABLE = /^[a-z][a-z'’-]*(?: [a-z'’-]+){0,4}$/i;

const POS_NAMES: Record<PosClass, string[]> = {
  noun: ["noun"],
  verb: ["verb"],
  adjective: ["adjective"],
  adverb: ["adverb"],
  other: [],
};

interface FreeEntry {
  meanings?: Array<{
    partOfSpeech?: string;
    definitions?: Array<{ definition?: string }>;
  }>;
}

interface WiktionaryGroup {
  partOfSpeech?: string;
  definitions?: Array<{ definition?: string }>;
}

interface OxfordEntry {
  lexicalEntries?: Array<{
    lexicalCategory?: { id?: string };
    entries?: Array<{ senses?: Array<{ definitions?: string[] }> }>;
  }>;
}

interface Sense {
  pos: string;
  definition?: string;
}

/** `null` means the dictionary answered but has no entry for the word. */
type Lookup = string | null;

/** Wiktionary definitions arrive as HTML fragments with inline references. */
function stripMarkup(value: string): string {
  return value
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<sup[\s\S]*?<\/sup>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Trims a long dictionary sentence at a natural boundary. */
function shorten(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= MAX_LENGTH) return clean;
  const cut = clean.slice(0, MAX_LENGTH);
  const stop = Math.max(cut.lastIndexOf(";"), cut.lastIndexOf(", "), cut.lastIndexOf(". "));
  const base = stop > 70 ? cut.slice(0, stop) : cut.replace(/\s+\S*$/, "");
  return `${base.replace(/[.,;:\s]+$/, "")}…`;
}

const NOISE_SENSE =
  /^(used other than figuratively|alternative (?:form|spelling) of|(?:plural|singular|past tense|past participle|present participle|comparative|superlative|third-person singular[a-z ]*) of|a (?:female|male) (?:given|first) name|a surname)/i;
const ACRONYM_SENSE = /^(?:initialism|abbreviation) of/i;

/**
 * Prefers the sense whose part of speech matches the word record. Wiktionary
 * entries can list an archaic or dated sense first (`academic` → “belonging to
 * the school of Plato”), so the free source keeps two senses to stay truthful
 * without hiding the everyday meaning. Form-of and cross-reference notes are
 * skipped: they are not meanings a learner can use.
 */
function pickDefinition(senses: Sense[], pos: PosClass, max = 1, prefer?: RegExp): string {
  const wanted = POS_NAMES[pos];
  const preferred = senses.filter((sense) => wanted.includes(sense.pos));
  const pool = preferred.length ? preferred : senses;
  const ordered = prefer
    ? [...pool.filter((sense) => prefer.test(sense.definition ?? "")), ...pool]
    : pool;
  const picked: string[] = [];

  for (const sense of ordered) {
    const definition = sense.definition?.replace(/\s+/g, " ").trim();
    if (!definition || definition.length < 3) continue;
    if (NOISE_SENSE.test(definition)) continue;
    if (picked.some((existing) => existing.toLowerCase() === definition.toLowerCase())) continue;
    picked.push(definition);
    if (picked.length >= max) break;
  }

  if (!picked.length) return "";
  if (picked.length === 1) return shorten(picked[0]);
  const clauses = picked.map((definition) => definition.replace(/[.;\s]+$/, ""));
  return shorten(`${clauses.join("; ")}.`);
}

async function fromOxford(word: string, pos: PosClass): Promise<Lookup> {
  const appId = process.env.OXFORD_APP_ID;
  const appKey = process.env.OXFORD_APP_KEY;
  if (!appId || !appKey) return null;

  const response = await fetch(
    `https://od-api.oxforddictionaries.com/api/v2/entries/en-gb/${encodeURIComponent(word)}`,
    {
      headers: { app_id: appId, app_key: appKey, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    }
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Oxford request failed (${response.status})`);

  const data = (await response.json()) as { results?: OxfordEntry[] };
  const senses = (data.results ?? []).flatMap((entry) =>
    (entry.lexicalEntries ?? []).map((lexical) => ({
      pos: (lexical.lexicalCategory?.id ?? "").toLowerCase(),
      definition: lexical.entries?.[0]?.senses?.[0]?.definitions?.[0],
    }))
  );
  return pickDefinition(senses, pos) || null;
}

async function fromWiktionary(word: string, pos: PosClass): Promise<Lookup> {
  const response = await fetch(
    `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
    {
      headers: { "User-Agent": "Lexio/1.0 (vocabulary trainer)", Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    }
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Wiktionary request failed (${response.status})`);

  const data = (await response.json()) as { en?: WiktionaryGroup[] };
  const senses = (data.en ?? []).flatMap((group) =>
    (group.definitions ?? []).map((entry) => ({
      pos: (group.partOfSpeech ?? "").toLowerCase(),
      definition: entry.definition ? stripMarkup(entry.definition) : undefined,
    }))
  );
  // Acronyms list many expansions; the initialism glosses are the useful ones.
  const prefer = /^[A-Z0-9]{2,}$/.test(word) ? ACRONYM_SENSE : undefined;
  return pickDefinition(senses, pos, 2, prefer) || null;
}

async function fromFreeDictionary(word: string, pos: PosClass): Promise<Lookup> {
  const response = await fetch(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    {
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
      headers: { "User-Agent": "Lexio/1.0 (vocabulary trainer)" },
    }
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Dictionary request failed (${response.status})`);

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data)) return null;
  const senses = (data as FreeEntry[]).flatMap((entry) =>
    (entry.meanings ?? []).flatMap((meaning) =>
      (meaning.definitions ?? []).map((definition) => ({
        pos: (meaning.partOfSpeech ?? "").toLowerCase(),
        definition: definition.definition,
      }))
    )
  );
  return pickDefinition(senses, pos, 2) || null;
}

const SOURCES = [fromOxford, fromWiktionary, fromFreeDictionary];

export function isDictionaryWord(word: string) {
  return LOOKUPABLE.test(word.trim());
}

/** Best-effort English definition, or an empty string when none is found. */
export async function dictionaryDefinition(word: string, pos: PosClass = "other"): Promise<string> {
  // Capitalisation matters to dictionaries (“April”, “CD”), so the request
  // keeps the original casing and only the cache key is normalised.
  const term = word.trim();
  if (!term || !isDictionaryWord(term)) return "";

  const key = `${term.toLowerCase()}|${pos}`;
  const cached = CACHE.get(key);
  if (cached !== undefined) return cached;

  let definition = "";
  let answered = true;
  for (const source of SOURCES) {
    try {
      const value = await source(term, pos);
      if (value) {
        definition = value;
        break;
      }
    } catch {
      // A timeout or outage is not a "no entry" answer — retry next time.
      answered = false;
    }
  }

  if (definition || answered) {
    if (CACHE.size >= CACHE_LIMIT) CACHE.clear();
    CACHE.set(key, definition);
  }
  return definition;
}

/**
 * Looks up many words with a small concurrency window and an overall budget,
 * so one slow request can never stall the whole localisation call.
 */
export async function dictionaryDefinitions(
  items: Array<{ id: string; word: string; pos: PosClass }>,
  { concurrency = 8, budgetMs = 8000 }: { concurrency?: number; budgetMs?: number } = {}
): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  const deadline = Date.now() + budgetMs;
  let cursor = 0;

  async function worker() {
    while (cursor < items.length && Date.now() < deadline) {
      const item = items[cursor];
      cursor += 1;
      const definition = await dictionaryDefinition(item.word, item.pos);
      if (definition) found[item.id] = definition;
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return found;
}
