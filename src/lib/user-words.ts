import type { Collection, Document } from "mongodb";
import { connectDB } from "@/lib/db";
import type { Word } from "@/lib/types";
import { parseWordStorePatch } from "@/lib/word-input";

/**
 * Personal words never enter the shared dictionary. The app keeps two word
 * collections: `words` is the curated dictionary every account reads, and
 * `user_words` holds the words learners add themselves — one row per word,
 * tagged with the owner's `userId`, so two accounts can hold the same spelling
 * (or even the same id) without colliding.
 */
export const USER_WORDS_COLLECTION = "user_words";

/** Set once this process created the collection's indexes. */
let prepared = false;

export function isValidUserId(userId: string) {
  return /^[A-Za-z0-9_-]{1,64}$/.test(userId);
}

async function userWords(): Promise<Collection<Document> | null> {
  const db = await connectDB();
  return db?.connection.db?.collection(USER_WORDS_COLLECTION) ?? null;
}

/**
 * Creates the shared collection (and its indexes) the first time it is needed.
 * MongoDB would create it on the first insert anyway; doing it here lets the
 * word APIs union an empty-but-initialised collection.
 */
export async function ensureUserWordsCollection() {
  const collection = await userWords();
  if (!collection) return null;
  if (prepared) return collection;

  try {
    // `id` is unique per account, never globally: the shared dictionary owns
    // the global ids, this collection only scopes them to their owner.
    await collection.createIndex({ userId: 1, id: 1 }, { unique: true, name: "user_id_unique" });
    await collection.createIndex({ userId: 1, topic: 1, level: 1 }, { name: "user_topic_level" });
    await collection.createIndex({ userId: 1, word: 1 }, { name: "user_word_lookup" });
    prepared = true;
  } catch (error) {
    // A concurrent request may have created the same indexes first.
    const code = (error as { code?: number }).code;
    if (code === 85 || code === 86) prepared = true;
    else throw error;
  }
  return collection;
}

/** Owner scoping is added here, so callers only ever pass the word's own key. */
const OWNER_PROJECTION = { _id: 0, userId: 0 } as const;

export async function findUserWord(userId: string, id: string): Promise<Word | null> {
  if (!isValidUserId(userId)) return null;
  const collection = await userWords();
  if (!collection) return null;
  const doc = await collection.findOne({ userId, id }, { projection: OWNER_PROJECTION });
  return (doc as unknown as Word) ?? null;
}

export async function findUserWords(userId: string, ids: string[]) {
  if (!isValidUserId(userId) || !ids.length) return [];
  const collection = await userWords();
  if (!collection) return [];
  return collection
    .find({ userId, id: { $in: ids } }, { projection: OWNER_PROJECTION })
    .toArray();
}

export async function insertUserWord(userId: string, word: Word) {
  const collection = await ensureUserWordsCollection();
  if (!collection) throw new Error("MONGODB_URI is not configured");
  await collection.insertOne({ ...word, userId } as Document);
  return word;
}

export async function updateUserWord(userId: string, id: string, patch: Partial<Word>) {
  if (!isValidUserId(userId)) return null;
  const clean = parseWordStorePatch(patch);
  if (!Object.keys(clean).length) return findUserWord(userId, id);
  const collection = await userWords();
  if (!collection) return null;
  const result = await collection.updateOne({ userId, id }, { $set: clean as Document });
  if (!result.matchedCount) return null;
  return findUserWord(userId, id);
}

export async function deleteUserWord(userId: string, id: string) {
  if (!isValidUserId(userId)) return false;
  const collection = await userWords();
  if (!collection) return false;
  const result = await collection.deleteOne({ userId, id });
  return result.deletedCount > 0;
}

/** One round trip for a batch the caller has already scoped to its owner. */
export async function deleteUserWords(userId: string, ids: string[]) {
  if (!isValidUserId(userId) || !ids.length) return 0;
  const collection = await userWords();
  if (!collection) return 0;
  const result = await collection.deleteMany({ userId, id: { $in: ids } });
  return result.deletedCount;
}

export async function countUserWords(userId: string, filter: Record<string, unknown> = {}) {
  if (!isValidUserId(userId)) return 0;
  const collection = await userWords();
  if (!collection) return 0;
  return collection.countDocuments({ ...filter, userId });
}

export async function aggregateUserWords(
  userId: string,
  pipeline: Record<string, unknown>[]
): Promise<Record<string, unknown>[]> {
  if (!isValidUserId(userId)) return [];
  const collection = await userWords();
  if (!collection) return [];
  return collection.aggregate([{ $match: { userId } }, ...pipeline]).toArray();
}

/**
 * Writes personal words in one round trip. Every filter is scoped to its owner
 * here, so callers build operations with the word's own key only.
 */
export async function bulkWriteUserWords(userId: string, operations: Record<string, unknown>[]) {
  if (!isValidUserId(userId) || !operations.length) return;
  const collection = await userWords();
  if (!collection) return;
  const scoped = operations.map((operation) => {
    const update = (operation as { updateOne?: { filter?: Document } }).updateOne;
    if (!update) return operation;
    return { updateOne: { ...update, filter: { ...(update.filter ?? {}), userId } } };
  });
  await collection.bulkWrite(scoped as never[], { ordered: false });
}
