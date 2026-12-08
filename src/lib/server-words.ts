import fs from "node:fs/promises";
import path from "node:path";
import type { PipelineStage } from "mongoose";
import { LEVEL_ORDER } from "@/data/topics";
import { connectDB, isDbConfigured } from "@/lib/db";
import { WordModel } from "@/lib/models/Word";
import { UserDeckModel } from "@/lib/models/UserDeck";
import { UserProgressModel } from "@/lib/models/UserProgress";
import { isProgressCollection, type Word, type WordFilters, type WordsResponse } from "@/lib/types";
import {
  USER_WORDS_COLLECTION,
  aggregateUserWords,
  countUserWords,
  deleteUserWord,
  deleteUserWords,
  findUserWord,
  findUserWords,
  insertUserWord,
  isValidUserId,
  updateUserWord,
} from "@/lib/user-words";
import { forgetWordProgress, getProgressWordIds } from "@/lib/user-progress";
import { forgetUploadedAsset, forgetUploadedAssets } from "@/lib/uploaded-assets";
import { clampInteger, searchText } from "@/lib/validation";
import { parseWordStorePatch } from "@/lib/word-input";

export interface WordQuery extends WordFilters {
  ids?: string[];
  random?: boolean;
  count?: number;
}

/**
 * The curated dataset lives outside `src/` so it never ships in the client
 * bundle. It is only read on the server, to seed MongoDB.
 */
const DATASET_PATH = path.join(process.cwd(), "scripts", "data", "words.json");

let datasetPromise: Promise<Word[]> | null = null;

async function loadDataset(): Promise<Word[]> {
  if (!datasetPromise) {
    datasetPromise = fs
      .readFile(DATASET_PATH, "utf8")
      .then((raw) => JSON.parse(raw) as Word[])
      .catch((error) => {
        datasetPromise = null;
        throw error;
      });
  }
  return datasetPromise;
}

let seedPromise: Promise<number> | null = null;
/** Once the dictionary is known to be populated the check never runs again. */
let seeded = false;

export async function seedWordsToMongo() {
  const db = await connectDB();
  if (!db) throw new Error("MONGODB_URI is not configured");
  const dataset = await loadDataset();
  const operations = dataset.map((word) => ({
    updateOne: {
      filter: { id: word.id },
      update: { $set: word },
      upsert: true,
    },
  }));
  for (let i = 0; i < operations.length; i += 500) {
    await WordModel.bulkWrite(operations.slice(i, i + 500), { ordered: false });
  }
  return dataset.length;
}

export async function ensureSeeded() {
  if (seeded) return true;
  if (!isDbConfigured()) return false;
  const db = await connectDB();
  if (!db) return false;
  const count = await WordModel.estimatedDocumentCount();
  if (count > 0) {
    seeded = true;
    return true;
  }
  if (!seedPromise) {
    seedPromise = seedWordsToMongo().finally(() => {
      seedPromise = null;
    });
  }
  await seedPromise;
  seeded = true;
  return true;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds the relevance scoring expression for search queries:
 * Tier 1: Exact match on word
 * Tier 2: Word starts with query (prefix match)
 * Tier 3: Word contains query (substring)
 * Tier 4: Exact match on meaning
 * Tier 5: Meaning contains query
 * Tier 6: Definition contains query
 * Tier 7: Example or example translation contains query
 * Tier 8: Default
 */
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

function emptyResponse(limit = 24): WordsResponse {
  return { words: [], total: 0, page: 1, limit, hasMore: false, source: "offline" };
}

/** No matches against a reachable database — not the same thing as an offline app. */
function noMatches(limit: number): WordsResponse {
  return { words: [], total: 0, page: 1, limit, hasMore: false, source: "mongodb" };
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Most accounts keep every word in the shared dictionary. Remembering that
 * lets the list query stay a plain indexed read instead of a blocking
 * `$unionWith` + in-memory sort on every page.
 */
const PERSONAL_TTL = 60_000;
const personalCache = new Map<string, { at: number; value: boolean }>();

async function accountHasPersonalWords(userId: string) {
  const hit = personalCache.get(userId);
  if (hit && Date.now() - hit.at < PERSONAL_TTL) return hit.value;
  try {
    const value = (await countUserWords(userId, {})) > 0;
    personalCache.set(userId, { at: Date.now(), value });
    return value;
  } catch {
    // Unknown: keep merging rather than hide the account's own words.
    return true;
  }
}

/** Stats run several aggregations; a minute of staleness is invisible here. */
const STATS_TTL = 60_000;
const statsCache = new Map<string, { at: number; value: WordStatsSummary }>();

function invalidateWordCaches(userId?: string) {
  statsCache.clear();
  if (userId) personalCache.delete(userId);
}

/**
 * `userId` merges that account's own rows of `user_words` into every query,
 * unless the caller narrows `collection` to `system` or `personal`. The
 * progress scopes (`learned`, `mastered`, `due`) first become an id list from
 * the account's schedule and then filter the merged data. Guests always get the
 * shared dictionary; a progress scope has nothing to read without an account.
 */
export async function getWords(query: WordQuery = {}, userId?: string): Promise<WordsResponse> {
  const page = clampInteger(query.page, 1, 1, 1_000_000);
  const limit = clampInteger(query.limit, 24, 1, 200);
  const randomSize = clampInteger(query.count, limit, 1, 200);

  if (!isDbConfigured()) return emptyResponse(limit);

  try {
    await ensureSeeded();
    const ownerId = userId && isValidUserId(userId) ? userId : "";
    const scope = query.collection ?? "all";

    // A progress scope is a set of ids, so it narrows whatever else was asked
    // for; when it is empty the page is empty rather than a full dictionary.
    let ids = query.ids;
    if (isProgressCollection(scope)) {
      if (!ownerId) return noMatches(limit);
      const allowed = new Set(await getProgressWordIds(ownerId, scope));
      ids = ids?.length ? ids.filter((id) => allowed.has(id)) : Array.from(allowed);
      if (!ids.length) return noMatches(limit);
    }

    // A custom deck is a user-curated set of word ids from both system and personal collections
    if (query.deck) {
      if (!ownerId) return noMatches(limit);
      const deckDoc = (await UserDeckModel.findOne(
        { userId: ownerId, id: query.deck },
        { wordIds: 1 }
      ).lean()) as { wordIds?: string[] } | null;
      if (!deckDoc || !deckDoc.wordIds?.length) return noMatches(limit);
      const deckIds = new Set(deckDoc.wordIds);
      ids = ids?.length ? ids.filter((id) => deckIds.has(id)) : deckDoc.wordIds;
      if (!ids.length) return noMatches(limit);
    }

    const filter: Record<string, unknown> = {};
    if (query.levels?.length) filter.level = { $in: query.levels };
    else if (query.level && query.level !== "all") filter.level = query.level;
    if (query.topic && query.topic !== "all" && query.topic !== "custom") filter.topic = query.topic;
    if (query.type && query.type !== "all") filter.type = query.type;
    if (query.pos && query.pos !== "all") filter.posClass = query.pos;
    if (query.source && query.source !== "all") filter.source = query.source;
    if (ids?.length) filter.id = { $in: ids };
    const search = searchText(query.q);
    const hasSearch = Boolean(search);
    const cleanQ = search.toLowerCase();
    const escapedQ = escapeRegex(search);

    if (hasSearch) {
      const rx = new RegExp(escapedQ, "i");
      filter.$or = [
        { word: rx },
        { meaning: rx },
        { definition: rx },
        { example: rx },
        { exampleTranslation: rx },
      ];
    }

    // A "system" scope hides the account's own words; "personal" reads only
    // them. Guests always fall back to the shared dictionary. Accounts with no
    // personal words skip the union entirely, which keeps their reads on the
    // dictionary's indexes.
    const personal =
      ownerId && scope !== "system" && (await accountHasPersonalWords(ownerId))
        ? USER_WORDS_COLLECTION
        : null;

    const sortMap: Record<string, Record<string, 1 | -1>> = {
      az: { word: 1 },
      za: { word: -1 },
      level: { level: 1, word: 1 },
      newest: { createdAt: -1 },
    };
    const userSort = sortMap[query.sort ?? "az"] ?? sortMap.az;
    // When searching, prioritize exact & prefix word matches over meaning and example matches.
    const sort = hasSearch ? { __searchScore: 1 as const, ...userSort } : userSort;

    // Personal-only reads never have to merge two collections.
    if (scope === "personal" && ownerId) {
      const total = await countUserWords(ownerId, filter);
      if (query.random) {
        const size = randomSize;
        const words = await aggregateUserWords(ownerId, [
          { $match: filter },
          { $addFields: { personal: true } },
          { $sample: { size } },
          { $project: { _id: 0, userId: 0 } },
        ]);
        return {
          words: words as unknown as Word[],
          total,
          page: 1,
          limit: size,
          hasMore: false,
          source: "mongodb",
        };
      }
      const personalPipeline: Record<string, unknown>[] = [
        { $match: filter },
        { $addFields: { personal: true } },
      ];
      if (hasSearch) {
        personalPipeline.push({
          $addFields: {
            __searchScore: searchScoreExpression(cleanQ, escapedQ),
          },
        });
      }
      personalPipeline.push(
        { $sort: sort },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $project: { _id: 0, userId: 0, __searchScore: 0 } }
      );
      const words = await aggregateUserWords(ownerId, personalPipeline);
      return {
        words: words as unknown as Word[],
        total,
        page,
        limit,
        hasMore: page * limit < total,
        source: "mongodb",
      };
    }

    const total = personal
      ? (await WordModel.countDocuments(filter)) + (await countUserWords(ownerId, filter))
      : await WordModel.countDocuments(filter);

    if (query.random) {
      const size = randomSize;
      const [shared, mine] = await Promise.all([
        WordModel.aggregate([{ $match: filter }, { $sample: { size } }, { $project: { _id: 0 } }]),
        personal
          ? aggregateUserWords(ownerId, [
              { $match: filter },
              { $addFields: { personal: true } },
              { $sample: { size } },
              { $project: { _id: 0, userId: 0 } },
            ])
          : Promise.resolve([] as Record<string, unknown>[]),
      ]);
      const words = shuffle([...(shared as Word[]), ...(mine as unknown as Word[])]).slice(0, size);
      return {
        words,
        total,
        page: 1,
        limit: size,
        hasMore: false,
        source: "mongodb",
      };
    }

    // The account's rows share the dictionary's shape, so the union only has to
    // narrow them to their owner before the shared sort and paging apply.
    const pipeline: Record<string, unknown>[] = [{ $match: filter }];
    if (personal) {
      pipeline.push({
        $unionWith: {
          coll: personal,
          pipeline: [
            { $match: { ...filter, userId: ownerId } },
            { $addFields: { personal: true } },
          ],
        },
      });
    }
    if (hasSearch) {
      pipeline.push({
        $addFields: {
          __searchScore: searchScoreExpression(cleanQ, escapedQ),
        },
      });
    }
    pipeline.push(
      { $sort: sort },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      { $project: { _id: 0, userId: 0, __searchScore: 0 } }
    );
    const words = (await WordModel.aggregate(pipeline as unknown as PipelineStage[])) as Word[];

    return {
      words,
      total,
      page,
      limit,
      hasMore: page * limit < total,
      source: "mongodb",
    };
  } catch (error) {
    console.error("[lexio] MongoDB read failed:", error);
    return emptyResponse(limit);
  }
}

export async function getWordById(id: string, userId?: string): Promise<Word | null> {
  if (!isDbConfigured()) return null;
  try {
    await ensureSeeded();
    const word = await WordModel.findOne({ id }, { _id: 0 }).lean();
    if (word) return word as unknown as Word;
    if (!userId) return null;
    const mine = await findUserWord(userId, id);
    return mine ? { ...mine, personal: true } : null;
  } catch (error) {
    console.error("[lexio] MongoDB lookup failed:", error);
    return null;
  }
}

/** Without a `userId` the word goes to the shared dictionary (scripts only). */
export async function createWord(word: Word, userId?: string) {
  if (userId && isValidUserId(userId)) {
    const created = await insertUserWord(userId, word);
    invalidateWordCaches(userId);
    return created;
  }
  const db = await connectDB();
  if (!db) throw new Error("MONGODB_URI is not configured");
  const created = await WordModel.create(word);
  const object = created.toObject({ versionKey: false }) as Record<string, unknown>;
  delete object._id;
  invalidateWordCaches();
  return object as unknown as Word;
}

export async function updateWord(id: string, patch: Partial<Word>, userId?: string) {
  const clean = parseWordStorePatch(patch);
  if (userId && isValidUserId(userId) && (await findUserWord(userId, id))) {
    const updated = await updateUserWord(userId, id, clean);
    invalidateWordCaches(userId);
    return updated;
  }
  const db = await connectDB();
  if (!db) throw new Error("MONGODB_URI is not configured");
  const updated = await WordModel.findOneAndUpdate(
    { id },
    { $set: clean },
    { new: true, projection: { _id: 0 } }
  ).lean();
  invalidateWordCaches();
  return (updated as unknown as Word) ?? null;
}

/** Personal words are deleted from the owner's collection, never the dictionary. */
export async function deleteWord(id: string, userId?: string) {
  const ownerId = userId && isValidUserId(userId) ? userId : undefined;
  const personal = ownerId ? await findUserWord(ownerId, id) : null;
  if (ownerId && personal && (await deleteUserWord(ownerId, id))) {
    await forgetUploadedAsset(ownerId, personal.imageUrl);
    await forgetWordProgress(ownerId, id);
    try {
      await UserDeckModel.updateMany({ userId: ownerId, wordIds: id }, { $pull: { wordIds: id } });
    } catch {
      // non-fatal
    }
    invalidateWordCaches(ownerId);
    return true;
  }
  const db = await connectDB();
  if (!db) throw new Error("MONGODB_URI is not configured");
  // Dictionary rows have no owner; read the image first so its uploaded asset
  // can be removed after the row is gone.
  const existing = await WordModel.findOne({ id }, { imageUrl: 1 }).lean();
  const result = await WordModel.deleteOne({ id });
  if (result.deletedCount > 0) {
    await forgetUploadedAsset(undefined, existing?.imageUrl ?? undefined);
    invalidateWordCaches();
  }
  return result.deletedCount > 0;
}

/**
 * Removes several of an account's personal words in one pass, with the same
 * cleanup as the single-word path. A deck delete uses this for the custom
 * words that only that deck referenced; keeping them would leave rows the
 * learner can no longer reach through any collection.
 */
export async function deletePersonalWords(userId: string, ids: string[]) {
  if (!isValidUserId(userId) || !ids.length) return 0;

  const cleanIds = Array.from(new Set(ids.filter((id) => typeof id === "string" && id)));
  if (!cleanIds.length) return 0;

  try {
    const docs = (await findUserWords(userId, cleanIds)) as unknown as Word[];
    if (!docs.length) return 0;

    const ownedIds = docs.map((doc) => doc.id);
    await Promise.all([
      deleteUserWords(userId, ownedIds),
      UserProgressModel.deleteMany({ userId, wordId: { $in: ownedIds } }),
      UserDeckModel.updateMany(
        { userId, wordIds: { $in: ownedIds } },
        { $pull: { wordIds: { $in: ownedIds } } } as never
      ),
    ]);

    await forgetUploadedAssets(
      docs.map((doc) => ({ userId, imageUrl: doc.imageUrl }))
    );
    invalidateWordCaches(userId);
    return ownedIds.length;
  } catch (error) {
    console.error("[lexio] personal word batch delete failed:", error);
    // Let the deck delete fail too: retrying must not leave ghost rows behind.
    throw error;
  }
}

export async function countWords(userId?: string) {
  if (!isDbConfigured()) return 0;
  try {
    await ensureSeeded();
    const total = await WordModel.countDocuments();
    return userId ? total + (await countUserWords(userId)) : total;
  } catch {
    return 0;
  }
}

/** Topic keys that actually contain words, with their counts. */
export async function getTopicCounts(userId?: string): Promise<Record<string, number>> {
  if (!isDbConfigured()) return {};
  try {
    await ensureSeeded();
    const ownerId = userId && isValidUserId(userId) ? userId : null;
    const pipeline: Record<string, unknown>[] = ownerId
      ? [
          {
            $unionWith: {
              coll: USER_WORDS_COLLECTION,
              pipeline: [{ $match: { userId: ownerId } }],
            },
          },
        ]
      : [];
    pipeline.push(
      { $match: { topic: { $nin: ["", null] } } },
      { $group: { _id: "$topic", count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    );
    const rows = await WordModel.aggregate<{ _id: string; count: number }>(
      pipeline as unknown as PipelineStage[]
    );
    const counts: Record<string, number> = {};
    for (const row of rows) if (row._id) counts[row._id] = row.count;
    return counts;
  } catch (error) {
    console.error("[lexio] MongoDB topic stats failed:", error);
    return {};
  }
}

export interface WordStatsSummary {
  total: number;
  systemTotal: number;
  personalTotal: number;
  byLevel: Record<string, number>;
  byTopic: Record<string, number>;
  byType: Record<string, number>;
  bySource: Record<string, number>;
  withImages: number;
  withExamples: number;
  withTranslations: number;
}

function emptySummary(): WordStatsSummary {
  return {
    total: 0,
    systemTotal: 0,
    personalTotal: 0,
    byLevel: {},
    byTopic: {},
    byType: {},
    bySource: {},
    withImages: 0,
    withExamples: 0,
    withTranslations: 0,
  };
}

export async function getWordStats(userId?: string): Promise<WordStatsSummary> {
  const cacheKey = userId && isValidUserId(userId) ? userId : "";
  const cached = statsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < STATS_TTL) return cached.value;

  const summary = emptySummary();
  if (!isDbConfigured()) return summary;

  try {
    await ensureSeeded();
    const ownerId = userId && isValidUserId(userId) ? userId : null;
    const personalRows: PipelineStage[] = ownerId
      ? [
          {
            $unionWith: {
              coll: USER_WORDS_COLLECTION,
              pipeline: [{ $match: { userId: ownerId } }],
            },
          },
        ]
      : [];
    const groupBy = (field: string) =>
      WordModel.aggregate<{ _id: string; count: number }>([
        ...personalRows,
        { $group: { _id: field, count: { $sum: 1 } } },
      ]);
    const countMerged = async (filter: Record<string, unknown>) => {
      const shared = await WordModel.countDocuments(filter);
      return userId ? shared + (await countUserWords(userId, filter)) : shared;
    };

    const [levels, topics, types, sources, total, withImages, withExamples, withTranslations, systemTotal] =
      await Promise.all([
        groupBy("$level"),
        groupBy("$topic"),
        groupBy("$type"),
        groupBy("$source"),
        countMerged({}),
        countMerged({ imageUrl: { $nin: ["", null] } }),
        countMerged({ example: { $nin: ["", null] } }),
        countMerged({ exampleTranslation: { $nin: ["", null] } }),
        WordModel.countDocuments({}),
      ]);

    summary.total = total;
    summary.systemTotal = systemTotal;
    summary.personalTotal = Math.max(total - systemTotal, 0);
    summary.withImages = withImages;
    summary.withExamples = withExamples;
    summary.withTranslations = withTranslations;
    for (const row of levels) if (row._id) summary.byLevel[row._id] = row.count;
    for (const row of topics) if (row._id) summary.byTopic[row._id] = row.count;
    for (const row of types) if (row._id) summary.byType[row._id] = row.count;
    for (const row of sources) if (row._id) summary.bySource[row._id] = row.count;
    statsCache.set(cacheKey, { at: Date.now(), value: summary });
    return summary;
  } catch (error) {
    console.error("[lexio] MongoDB stats failed:", error);
    return summary;
  }
}

export { LEVEL_ORDER };
