import type { Collection, Document } from "mongodb";
import { connectDB } from "@/lib/db";
import type { Word } from "@/lib/types";

/**
 * Personal words never enter the shared dictionary. Every account owns a
 * physical collection (`user_words_<id>`) that is merged with `words` at read
 * time, so two accounts can hold the same spelling without colliding.
 */
const USER_WORDS_PREFIX = "user_words_";

/** Collections whose indexes were already ensured by this process. */
const prepared = new Set<string>();

export function isValidUserId(userId: string) {
  return /^[A-Za-z0-9_-]{1,64}$/.test(userId);
}

export function userWordsCollectionName(userId: string) {
  return `${USER_WORDS_PREFIX}${userId}`;
}

/** Collection name for a query pipeline, or `null` for guests / bad ids. */
export function userWordsCollectionFor(userId?: string | null) {
  return userId && isValidUserId(userId) ? userWordsCollectionName(userId) : null;
}

async function rawCollection(name: string): Promise<Collection<Document> | null> {
  const db = await connectDB();
  return db?.connection.db?.collection(name) ?? null;
}

/**
 * Creates the account's collection (and its indexes) the first time it is
 * needed. MongoDB would create it on the first insert anyway; doing it here
 * lets the word APIs union an empty-but-initialised collection.
 */
export async function ensureUserWordsCollection(userId: string) {
  if (!isValidUserId(userId)) return null;
  const name = userWordsCollectionName(userId);
  const collection = await rawCollection(name);
  if (!collection) return null;
  if (prepared.has(name)) return collection;

  try {
    await collection.createIndex({ id: 1 }, { unique: true, name: "id_unique" });
    await collection.createIndex({ topic: 1, level: 1 }, { name: "topic_level" });
    await collection.createIndex({ word: 1 }, { name: "word_lookup" });
    prepared.add(name);
  } catch (error) {
    // A concurrent request may have created the same indexes first.
    const code = (error as { code?: number }).code;
    if (code === 85 || code === 86) prepared.add(name);
    else throw error;
  }
  return collection;
}

export async function findUserWord(userId: string, id: string): Promise<Word | null> {
  if (!isValidUserId(userId)) return null;
  const collection = await rawCollection(userWordsCollectionName(userId));
  if (!collection) return null;
  const doc = await collection.findOne({ id }, { projection: { _id: 0 } });
  return (doc as unknown as Word) ?? null;
}

export async function findUserWords(userId: string, ids: string[]) {
  if (!isValidUserId(userId) || !ids.length) return [];
  const collection = await rawCollection(userWordsCollectionName(userId));
  if (!collection) return [];
  return collection.find({ id: { $in: ids } }, { projection: { _id: 0 } }).toArray();
}

export async function insertUserWord(userId: string, word: Word) {
  const collection = await ensureUserWordsCollection(userId);
  if (!collection) throw new Error("MONGODB_URI is not configured");
  await collection.insertOne({ ...word } as Document);
  return word;
}

export async function updateUserWord(userId: string, id: string, patch: Partial<Word>) {
  if (!isValidUserId(userId)) return null;
  const collection = await rawCollection(userWordsCollectionName(userId));
  if (!collection) return null;
  const result = await collection.updateOne({ id }, { $set: patch as Document });
  if (!result.matchedCount) return null;
  return findUserWord(userId, id);
}

export async function deleteUserWord(userId: string, id: string) {
  if (!isValidUserId(userId)) return false;
  const collection = await rawCollection(userWordsCollectionName(userId));
  if (!collection) return false;
  const result = await collection.deleteOne({ id });
  return result.deletedCount > 0;
}

export async function countUserWords(userId: string, filter: Record<string, unknown> = {}) {
  if (!isValidUserId(userId)) return 0;
  const collection = await rawCollection(userWordsCollectionName(userId));
  if (!collection) return 0;
  return collection.countDocuments(filter);
}

export async function aggregateUserWords(
  userId: string,
  pipeline: Record<string, unknown>[]
): Promise<Record<string, unknown>[]> {
  if (!isValidUserId(userId)) return [];
  const collection = await rawCollection(userWordsCollectionName(userId));
  if (!collection) return [];
  return collection.aggregate(pipeline).toArray();
}

export async function bulkWriteUserWords(userId: string, operations: Record<string, unknown>[]) {
  if (!isValidUserId(userId) || !operations.length) return;
  const collection = await rawCollection(userWordsCollectionName(userId));
  if (!collection) return;
  await collection.bulkWrite(operations as never[], { ordered: false });
}
