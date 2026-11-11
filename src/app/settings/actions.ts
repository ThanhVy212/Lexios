"use server";

import { isDbConfigured } from "@/lib/db";
import { countWords, seedWordsToMongo } from "@/lib/server-words";

export interface SyncResult {
  ok: boolean;
  seeded?: number;
  total?: number;
  error?: string;
}

/**
 * Re-sync the bundled vocabulary dataset into MongoDB.
 * Runs on the server only so SEED_SECRET never reaches the browser.
 */
export async function syncVocabulary(): Promise<SyncResult> {
  if (!isDbConfigured()) {
    return { ok: false, error: "MONGODB_URI is not configured" };
  }
  try {
    const seeded = await seedWordsToMongo();
    const total = await countWords();
    return { ok: true, seeded, total };
  } catch (error) {
    console.error("[lexio] vocabulary sync failed:", error);
    return { ok: false, error: error instanceof Error ? error.message : "Seeding failed" };
  }
}
