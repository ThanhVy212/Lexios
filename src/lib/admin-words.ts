import type { Collection, Document } from "mongodb";
import { connectDB } from "@/lib/db";
import { UserModel } from "@/lib/models/User";
import { createWord, ensureSeeded, updateWord } from "@/lib/server-words";
import type { AdminWord, AdminWordsResponse, AdminWordScope, Word } from "@/lib/types";
import {
  USER_WORDS_COLLECTION,
  deleteUserWord,
  ensureUserWordsCollection,
  updateUserWord,
} from "@/lib/user-words";
import { forgetWordProgress } from "@/lib/user-progress";
import type { WordImportRow } from "@/lib/admin-word-excel";
import { clampInteger, searchText } from "@/lib/validation";
import { parseWordCreate, parseWordPatch, requireWordCore } from "@/lib/word-input";

/**
 * Admin reads across both word collections at once. The shared dictionary has
 * no owner, while `user_words` rows are scoped by `userId`; the union below
 * tags every row with its collection so the manager can show (and edit) both
 * without merging two independent paginations in memory.
 */

const DICTIONARY_COLLECTION = "words";

export interface AdminWordQuery {
  q?: string;
  level?: string;
  topic?: string;
  source?: string;
  scope?: AdminWordScope;
  sort?: "az" | "za" | "level" | "newest";
  page?: number;
  limit?: number;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function searchScoreExpression(cleanQ: string, escapedQ: string) {
  return {
    $switch: {
      branches: [
        {
          case: { $eq: [{ $toLower: { $ifNull: ["$word", ""] } }, cleanQ] },
          then: 1,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$word", ""] },
              regex: `^${escapedQ}`,
              options: "i",
            },
          },
          then: 2,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$word", ""] },
              regex: escapedQ,
              options: "i",
            },
          },
          then: 3,
        },
        {
          case: {
            $eq: [{ $toLower: { $ifNull: ["$meaning", ""] } }, cleanQ],
          },
          then: 4,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$meaning", ""] },
              regex: escapedQ,
              options: "i",
            },
          },
          then: 5,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$definition", ""] },
              regex: escapedQ,
              options: "i",
            },
          },
          then: 6,
        },
        {
          case: {
            $or: [
              {
                $regexMatch: {
                  input: { $ifNull: ["$example", ""] },
                  regex: escapedQ,
                  options: "i",
                },
              },
              {
                $regexMatch: {
                  input: { $ifNull: ["$exampleTranslation", ""] },
                  regex: escapedQ,
                  options: "i",
                },
              },
            ],
          },
          then: 7,
        },
      ],
      default: 8,
    },
  };
}

function buildMatch(query: AdminWordQuery) {
  const filter: Record<string, unknown> = {};
  if (query.level && query.level !== "all") filter.level = query.level;
  if (query.topic && query.topic !== "all") filter.topic = query.topic;
  if (query.source && query.source !== "all") filter.source = query.source;
  const search = searchText(query.q);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { word: rx },
      { meaning: rx },
      { definition: rx },
      { example: rx },
      { exampleTranslation: rx },
    ];
  }
  return filter;
}

function dictionaryPipeline(match: Record<string, unknown>) {
  return [{ $match: match }, { $addFields: { __collection: "dictionary" } }];
}

function personalPipeline(match: Record<string, unknown>) {
  return [{ $match: match }, { $addFields: { __collection: "personal" } }];
}

async function collection(name: string): Promise<Collection<Document> | null> {
  const db = await connectDB();
  return db?.connection.db?.collection(name) ?? null;
}

/** Strips the aggregation-only fields and tags each row with its collection. */
function toAdminWords(rows: Document[]): AdminWord[] {
  return rows.map((row) => {
    const record = { ...row } as Document;
    const collectionName: AdminWord["collection"] =
      record.__collection === "personal" ? "personal" : "dictionary";
    const ownerId = typeof record.userId === "string" ? record.userId : undefined;
    delete record.__collection;
    delete record.userId;
    return { ...(record as unknown as Word), collection: collectionName, ownerId };
  });
}

function scopePipeline(scope: AdminWordScope, match: Record<string, unknown>) {
  if (scope === "personal") return personalPipeline(match);
  if (scope === "dictionary") return dictionaryPipeline(match);
  return [
    ...dictionaryPipeline(match),
    { $unionWith: { coll: USER_WORDS_COLLECTION, pipeline: personalPipeline(match) } },
  ];
}

const SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  az: { word: 1 },
  za: { word: -1 },
  level: { level: 1, word: 1 },
  newest: { createdAt: -1 },
};

export async function getAdminWords(query: AdminWordQuery = {}): Promise<AdminWordsResponse> {
  const page = clampInteger(query.page, 1, 1, 1_000_000);
  const limit = clampInteger(query.limit, 20, 1, 100);
  const empty: AdminWordsResponse = { words: [], total: 0, page, limit, hasMore: false };

  await ensureSeeded();
  await ensureUserWordsCollection();

  const scope = query.scope ?? "all";
  const match = buildMatch(query);
  // The two scopes read different collections: `words` is the shared
  // dictionary, `user_words` holds every learner's own rows. Only "all" unions
  // them; a scoped read must never fall back to the other collection.
  const dictionaryCollection = await collection(DICTIONARY_COLLECTION);
  const personalCollection =
    scope === "personal" ? await collection(USER_WORDS_COLLECTION) : null;
  const source = scope === "personal" ? personalCollection : dictionaryCollection;
  if (!source) return empty;

  const search = searchText(query.q);
  const hasSearch = Boolean(search);
  const cleanQ = search.toLowerCase();
  const escapedQ = escapeRegex(search);

  const pipeline = scopePipeline(scope, match);
  const userSort = SORT_MAP[query.sort ?? "newest"] ?? SORT_MAP.newest;
  const sort = hasSearch ? { __searchScore: 1 as const, ...userSort } : userSort;

  const dataPipeline: Record<string, unknown>[] = [...pipeline];
  if (hasSearch) {
    dataPipeline.push({
      $addFields: {
        __searchScore: searchScoreExpression(cleanQ, escapedQ),
      },
    });
  }
  dataPipeline.push(
    { $sort: sort },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    { $project: { _id: 0, __searchScore: 0 } }
  );

  try {
    const [countRows, rows] = await Promise.all([
      source.aggregate([...pipeline, { $count: "total" }]).toArray(),
      source.aggregate(dataPipeline).toArray(),
    ]);

    const total = (countRows[0]?.total as number | undefined) ?? 0;
    const words = toAdminWords(rows);

    // One lookup for the whole page keeps the owner column cheap to render.
    const owners = new Set(words.map((word) => word.ownerId).filter((id): id is string => Boolean(id)));
    if (owners.size) {
      const users = (await UserModel.find(
        { _id: { $in: Array.from(owners) } },
        { email: 1 }
      ).lean()) as unknown as { _id: { toString(): string }; email: string }[];
      const emails = new Map(users.map((user) => [user._id.toString(), user.email]));
      for (const word of words) {
        if (word.ownerId) word.ownerEmail = emails.get(word.ownerId) ?? "";
      }
    }

    return {
      words: words as AdminWord[],
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  } catch (error) {
    console.error("[lexio] admin word read failed:", error);
    return empty;
  }
}

/** Admin-added words always land in the shared dictionary. */
export async function createAdminWord(input: Partial<Word>): Promise<Word> {
  const clean = parseWordCreate(input);
  const { word, meaning } = requireWordCore(clean);

  await ensureSeeded();
  const baseId = word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || `word-${Date.now().toString(36)}`;
  const wordsCollection = await collection(DICTIONARY_COLLECTION);
  if (!wordsCollection) throw new Error("MONGODB_URI is not configured");

  let id = baseId;
  if (await wordsCollection.findOne({ id }, { projection: { id: 1 } })) {
    id = `${baseId}-${Date.now().toString(36)}`;
  }

  const record: Word = {
    id,
    word,
    phoneticUs: clean.phoneticUs ?? "",
    phoneticUk: clean.phoneticUk ?? "",
    meaning,
    definition: clean.definition ?? "",
    example: clean.example ?? "",
    exampleTranslation: clean.exampleTranslation ?? "",
    level: clean.level ?? "B1",
    topic: clean.topic || "general",
    partOfSpeech: clean.partOfSpeech || "noun",
    posClass: clean.posClass,
    type: clean.type ?? (word.includes(" ") ? "phrase" : "word"),
    imageUrl: clean.imageUrl ?? "",
    imageCredit: clean.imageCredit ?? "",
    audioUs: clean.audioUs ?? "",
    audioUk: clean.audioUk ?? "",
    synonyms: clean.synonyms ?? [],
    antonyms: clean.antonyms ?? [],
    collocations: clean.collocations ?? [],
    source: "manual",
    createdAt: new Date().toISOString(),
  };

  return createWord(record);
}

function cleanPatch(patch: Partial<Word>): Partial<Word> {
  const clean = parseWordPatch(patch);
  // A changed meaning invalidates both cached translations.
  if (typeof clean.meaning === "string") {
    clean.meaningEn = "";
    clean.meaningZh = "";
  }
  return clean;
}

export async function updateAdminWord(
  id: string,
  patch: Partial<Word>,
  ownerId?: string
): Promise<Word | null> {
  const clean = cleanPatch(patch);
  if (ownerId) return updateUserWord(ownerId, id, clean);
  return updateWord(id, clean);
}

export async function deleteAdminWord(id: string, ownerId?: string) {
  if (ownerId) {
    const deleted = await deleteUserWord(ownerId, id);
    if (deleted) await forgetWordProgress(ownerId, id);
    return deleted;
  }
  const wordsCollection = await collection(DICTIONARY_COLLECTION);
  if (!wordsCollection) throw new Error("MONGODB_URI is not configured");
  const result = await wordsCollection.deleteOne({ id });
  return result.deletedCount > 0;
}

/* ------------------------------------------------------------- spreadsheet */

const EXPORT_LIMIT = 5000;

/**
 * The spreadsheet export follows the manager's filters but skips paging: one
 * sheet holds every matching row, capped so a stray filter cannot stream the
 * whole dictionary into memory.
 */
export async function getAdminWordsForExport(
  query: AdminWordQuery = {}
): Promise<AdminWord[]> {
  await ensureSeeded();
  await ensureUserWordsCollection();

  const scope = query.scope ?? "all";
  const match = buildMatch(query);
  const dictionaryCollection = await collection(DICTIONARY_COLLECTION);
  const personalCollection =
    scope === "personal" ? await collection(USER_WORDS_COLLECTION) : null;
  const source = scope === "personal" ? personalCollection : dictionaryCollection;
  if (!source) return [];

  const sort = SORT_MAP[query.sort ?? "newest"] ?? SORT_MAP.newest;

  try {
    const rows = await source
      .aggregate([
        ...scopePipeline(scope, match),
        { $sort: sort },
        { $limit: EXPORT_LIMIT },
        { $project: { _id: 0 } },
      ])
      .toArray();
    return toAdminWords(rows);
  } catch (error) {
    console.error("[lexio] admin word export failed:", error);
    return [];
  }
}

export interface AdminWordImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

function escapeRegexText(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Rows from a workbook become dictionary entries. A row with a known `id`, or
 * a word that already exists, is patched instead of duplicated — so the same
 * file can be imported twice while editing it in between. Only the cells the
 * sheet actually carries are written; blanks keep the stored value.
 */
export async function importAdminWords(rows: WordImportRow[]): Promise<AdminWordImportSummary> {
  await ensureSeeded();
  const wordsCollection = await collection(DICTIONARY_COLLECTION);
  if (!wordsCollection) throw new Error("MONGODB_URI is not configured");

  const summary: AdminWordImportSummary = { created: 0, updated: 0, skipped: 0, errors: [] };

  for (const row of rows) {
    try {
      const existing = row.id
        ? await wordsCollection.findOne({ id: row.id }, { projection: { id: 1 } })
        : await wordsCollection.findOne(
            { word: new RegExp(`^${escapeRegexText(row.word)}$`, "i") },
            { projection: { id: 1 } }
          );

      if (existing) {
        const patch: Partial<Word> = {
          word: row.word,
          meaning: row.meaning,
          level: row.level,
          topic: row.topic,
          partOfSpeech: row.partOfSpeech,
          type: row.type,
          synonyms: row.synonyms,
          antonyms: row.antonyms,
          collocations: row.collocations,
        };
        if (row.phoneticUs) patch.phoneticUs = row.phoneticUs;
        if (row.phoneticUk) patch.phoneticUk = row.phoneticUk;
        if (row.definition) patch.definition = row.definition;
        if (row.example) patch.example = row.example;
        if (row.exampleTranslation) patch.exampleTranslation = row.exampleTranslation;
        if (row.imageUrl) patch.imageUrl = row.imageUrl;
        await updateAdminWord(String(existing.id), patch);
        summary.updated += 1;
      } else {
        await createAdminWord({
          word: row.word,
          meaning: row.meaning,
          phoneticUs: row.phoneticUs,
          phoneticUk: row.phoneticUk,
          definition: row.definition,
          example: row.example,
          exampleTranslation: row.exampleTranslation,
          level: row.level,
          topic: row.topic,
          partOfSpeech: row.partOfSpeech,
          type: row.type,
          imageUrl: row.imageUrl,
          synonyms: row.synonyms,
          antonyms: row.antonyms,
          collocations: row.collocations,
        });
        summary.created += 1;
      }
    } catch (error) {
      summary.errors.push({
        row: row.row,
        message: error instanceof Error ? error.message : "could not import row",
      });
    }
  }

  return summary;
}
