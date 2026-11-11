import fs from "node:fs/promises";
import path from "node:path";
import { LEVEL_ORDER } from "@/data/topics";
import { connectDB, isDbConfigured } from "@/lib/db";
import { WordModel } from "@/lib/models/Word";
import type { Word, WordFilters, WordsResponse } from "@/lib/types";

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

async function ensureSeeded() {
  if (!isDbConfigured()) return false;
  const db = await connectDB();
  if (!db) return false;
  const count = await WordModel.estimatedDocumentCount();
  if (count > 0) return true;
  if (!seedPromise) {
    seedPromise = seedWordsToMongo().finally(() => {
      seedPromise = null;
    });
  }
  await seedPromise;
  return true;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function emptyResponse(limit = 24): WordsResponse {
  return { words: [], total: 0, page: 1, limit, hasMore: false, source: "offline" };
}

export async function getWords(query: WordQuery = {}): Promise<WordsResponse> {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(200, Math.max(1, query.limit ?? 24));

  if (!isDbConfigured()) return emptyResponse(limit);

  try {
    await ensureSeeded();
    const filter: Record<string, unknown> = {};
    if (query.level && query.level !== "all") filter.level = query.level;
    if (query.topic && query.topic !== "all") filter.topic = query.topic;
    if (query.type && query.type !== "all") filter.type = query.type;
    if (query.pos && query.pos !== "all") filter.posClass = query.pos;
    if (query.source && query.source !== "all") filter.source = query.source;
    if (query.ids?.length) filter.id = { $in: query.ids };
    if (query.q?.trim()) {
      const rx = new RegExp(escapeRegex(query.q.trim()), "i");
      filter.$or = [{ word: rx }, { meaning: rx }, { definition: rx }, { example: rx }];
    }

    const total = await WordModel.countDocuments(filter);

    if (query.random) {
      const size = Math.min(200, Math.max(1, query.count ?? limit));
      const words = await WordModel.aggregate([
        { $match: filter },
        { $sample: { size } },
        { $project: { _id: 0 } },
      ]);
      return {
        words: words as Word[],
        total,
        page: 1,
        limit: size,
        hasMore: false,
        source: "mongodb",
      };
    }

    const sortMap: Record<string, Record<string, 1 | -1>> = {
      az: { word: 1 },
      za: { word: -1 },
      level: { level: 1, word: 1 },
      newest: { createdAt: -1 },
    };
    const words = await WordModel.find(filter, { _id: 0 })
      .sort(sortMap[query.sort ?? "az"] ?? sortMap.az)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    return {
      words: words as unknown as Word[],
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

export async function getWordById(id: string): Promise<Word | null> {
  if (!isDbConfigured()) return null;
  try {
    await ensureSeeded();
    const word = await WordModel.findOne({ id }, { _id: 0 }).lean();
    return (word as unknown as Word) ?? null;
  } catch (error) {
    console.error("[lexio] MongoDB lookup failed:", error);
    return null;
  }
}

export async function createWord(word: Word) {
  const db = await connectDB();
  if (!db) throw new Error("MONGODB_URI is not configured");
  const created = await WordModel.create(word);
  const object = created.toObject({ versionKey: false }) as Record<string, unknown>;
  delete object._id;
  return object as unknown as Word;
}

export async function updateWord(id: string, patch: Partial<Word>) {
  const db = await connectDB();
  if (!db) throw new Error("MONGODB_URI is not configured");
  const updated = await WordModel.findOneAndUpdate(
    { id },
    { $set: patch },
    { new: true, projection: { _id: 0 } }
  ).lean();
  return (updated as unknown as Word) ?? null;
}

export async function deleteWord(id: string) {
  const db = await connectDB();
  if (!db) throw new Error("MONGODB_URI is not configured");
  const result = await WordModel.deleteOne({ id });
  return result.deletedCount > 0;
}

export async function countWords() {
  if (!isDbConfigured()) return 0;
  try {
    await ensureSeeded();
    return await WordModel.countDocuments();
  } catch {
    return 0;
  }
}

/** Topic keys that actually contain words, with their counts. */
export async function getTopicCounts(): Promise<Record<string, number>> {
  if (!isDbConfigured()) return {};
  try {
    await ensureSeeded();
    const rows = await WordModel.aggregate<{ _id: string; count: number }>([
      { $match: { topic: { $nin: ["", null] } } },
      { $group: { _id: "$topic", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);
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
    byLevel: {},
    byTopic: {},
    byType: {},
    bySource: {},
    withImages: 0,
    withExamples: 0,
    withTranslations: 0,
  };
}

export async function getWordStats(): Promise<WordStatsSummary> {
  const summary = emptySummary();
  if (!isDbConfigured()) return summary;

  try {
    await ensureSeeded();
    const [levels, topics, types, sources, total, withImages, withExamples, withTranslations] =
      await Promise.all([
        WordModel.aggregate<{ _id: string; count: number }>([
          { $group: { _id: "$level", count: { $sum: 1 } } },
        ]),
        WordModel.aggregate<{ _id: string; count: number }>([
          { $group: { _id: "$topic", count: { $sum: 1 } } },
        ]),
        WordModel.aggregate<{ _id: string; count: number }>([
          { $group: { _id: "$type", count: { $sum: 1 } } },
        ]),
        WordModel.aggregate<{ _id: string; count: number }>([
          { $group: { _id: "$source", count: { $sum: 1 } } },
        ]),
        WordModel.countDocuments(),
        WordModel.countDocuments({ imageUrl: { $nin: ["", null] } }),
        WordModel.countDocuments({ example: { $nin: ["", null] } }),
        WordModel.countDocuments({ exampleTranslation: { $nin: ["", null] } }),
      ]);

    summary.total = total;
    summary.withImages = withImages;
    summary.withExamples = withExamples;
    summary.withTranslations = withTranslations;
    for (const row of levels) if (row._id) summary.byLevel[row._id] = row.count;
    for (const row of topics) if (row._id) summary.byTopic[row._id] = row.count;
    for (const row of types) if (row._id) summary.byType[row._id] = row.count;
    for (const row of sources) if (row._id) summary.bySource[row._id] = row.count;
    return summary;
  } catch (error) {
    console.error("[lexio] MongoDB stats failed:", error);
    return summary;
  }
}

export { LEVEL_ORDER };
