"use client";

import { ttsRequestUrl } from "@/lib/audio";
import {
  OFFLINE_GUEST,
  deleteCacheKeys,
  deleteCachePrefix,
  readCache,
  writeCache,
} from "@/lib/offline-db";
import type { AppSettings, UserDeck, Word } from "@/lib/types";

/**
 * Downloads the pieces of one deck that the study screens need away from the
 * network: the deck record, its words, word photos and the generated
 * pronunciations. Everything is stored under the account scope in IndexedDB
 * and in a Cache Storage bucket the service worker can read while offline.
 */

export const MEDIA_CACHE = "lexio-media";

export interface DeckDownloadResult {
  /** Media files already present or fetched now. */
  assets: number;
  /** Files that could not be downloaded; the deck still works without them. */
  failed: number;
}

/** Cache key holding the list of decks the learner explicitly downloaded. */
const OFFLINE_DECKS_KEY = "offline-decks";

/** Fired after a deck is downloaded or removed so every screen can refresh. */
export const OFFLINE_DECKS_EVENT = "lexio:offline-decks-changed";

export interface OfflineDeckRecord {
  deckId: string;
  name: string;
  wordCount: number;
  downloadedAt: number;
  /** Media files already present or fetched now. */
  assets: number;
  /** Files that could not be downloaded; the deck still works without them. */
  failed: number;
  /** Word cache keys written by this download, used for cleanup. */
  wordIds?: string[];
  /** Media URLs warmed by this download, used for cleanup. */
  media?: string[];
}

function scopeOf(userId: string) {
  return userId || OFFLINE_GUEST;
}

/** Every deck the learner downloaded on this device, newest first. */
export async function listOfflineDecks(userId: string): Promise<OfflineDeckRecord[]> {
  const records = await readCache<OfflineDeckRecord[]>(scopeOf(userId), OFFLINE_DECKS_KEY);
  if (!Array.isArray(records)) return [];
  return records
    .filter((record) => record && typeof record.deckId === "string")
    .sort((a, b) => b.downloadedAt - a.downloadedAt);
}

export async function isDeckDownloadedOffline(
  userId: string,
  deckId: string
): Promise<boolean> {
  const records = await listOfflineDecks(userId);
  return records.some((record) => record.deckId === deckId);
}

/** Lets the deck list and settings screen react without shared React state. */
export function notifyOfflineDecksChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OFFLINE_DECKS_EVENT));
  }
}

async function writeOfflineRecords(userId: string, records: OfflineDeckRecord[]) {
  await writeCache(scopeOf(userId), OFFLINE_DECKS_KEY, records);
}

/**
 * Removes one deck's offline copy. Word and media entries shared with a deck
 * that is still downloaded stay in place so the other deck keeps working.
 */
export async function removeDeckOffline(userId: string, deckId: string): Promise<void> {
  const records = await listOfflineDecks(userId);
  const target = records.find((record) => record.deckId === deckId);
  const remaining = records.filter((record) => record.deckId !== deckId);
  const scope = scopeOf(userId);

  await writeOfflineRecords(userId, remaining);
  await deleteCacheKeys(scope, [`deck:${deckId}`]);

  if (target?.wordIds?.length) {
    const keep = new Set(remaining.flatMap((record) => record.wordIds ?? []));
    const drop = target.wordIds
      .filter((id) => !keep.has(id))
      .map((id) => `word:${id}`);
    await deleteCacheKeys(scope, drop);
  }

  if (target?.media?.length && typeof caches !== "undefined") {
    try {
      const keep = new Set(remaining.flatMap((record) => record.media ?? []));
      const cache = await caches.open(MEDIA_CACHE);
      await Promise.all(
        target.media
          .filter((url) => !keep.has(url))
          .map((url) => cache.delete(url).catch(() => false))
      );
    } catch {
      // Media is a cached bonus; failing to prune it must not block removal.
    }
  }

  notifyOfflineDecksChanged();
}

/** Removes every downloaded deck for one account plus its media entries. */
export async function clearOfflineDecks(userId: string): Promise<void> {
  const records = await listOfflineDecks(userId);
  const scope = scopeOf(userId);

  await writeOfflineRecords(userId, []);
  await deleteCachePrefix(scope, "deck:");
  await deleteCachePrefix(scope, "word:");

  if (typeof caches !== "undefined") {
    try {
      const media = new Set(records.flatMap((record) => record.media ?? []));
      const cache = await caches.open(MEDIA_CACHE);
      await Promise.all(Array.from(media).map((url) => cache.delete(url).catch(() => false)));
    } catch {
      // The account records are already gone; stale media is harmless.
    }
  }

  notifyOfflineDecksChanged();
}

type Progress = (done: number, total: number) => void;

/**
 * The page CSP only lets the page itself fetch same-origin URLs, so remote
 * photos are handed to the worker, whose own policy allows https. The worker
 * answers over a private port so the downloader still knows each result.
 */
async function mediaWorker(): Promise<ServiceWorker | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (navigator.serviceWorker.controller) return navigator.serviceWorker.controller;
  const registration = await Promise.race([
    navigator.serviceWorker.getRegistration().catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500)),
  ]);
  return registration?.active ?? null;
}

function cacheViaWorker(worker: ServiceWorker, url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      channel.port1.close();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 20_000);
    channel.port1.onmessage = (event: MessageEvent) => {
      const reply = event.data as { type?: string; id?: string; ok?: boolean };
      if (reply?.type === "CACHE_URL_DONE" && reply.id === id) finish(Boolean(reply.ok));
    };
    worker.postMessage({ type: "CACHE_URL", id, url }, [channel.port2]);
  });
}

async function cacheAsset(cache: Cache, url: string) {
  try {
    if (await cache.match(url)) return true;
    // Cross-origin photos are opaque responses: `cache.add` rejects them
    // because their status is 0, so fetch and `put` the response instead.
    const request = new Request(url, {
      mode: url.startsWith("/") ? "same-origin" : "no-cors",
    });
    const response = await fetch(request);
    if (!response || !(response.ok || response.type === "opaque")) return false;
    await cache.put(url, response);
    return true;
  } catch {
    return false;
  }
}

/** Warms deck words + media; safe to call repeatedly. */
export async function downloadDeckOffline(
  userId: string,
  deck: UserDeck,
  words: Word[],
  settings: Pick<AppSettings, "accent" | "voice" | "dataSaver">,
  onProgress?: Progress
): Promise<DeckDownloadResult> {
  const scope = userId || OFFLINE_GUEST;

  await Promise.all([
    writeCache(scope, `deck:${deck.id}`, { deck, words }),
    ...words.map((word) => writeCache(scope, `word:${word.id}`, word)),
  ]);

  // The deck list is what the decks screen reads at cold start, so merge this
  // deck into the cached copy instead of waiting for another online visit.
  const cachedDecks = (await readCache<UserDeck[]>(scope, "decks")) ?? [];
  const merged = cachedDecks.some((item) => item.id === deck.id)
    ? cachedDecks.map((item) => (item.id === deck.id ? deck : item))
    : [deck, ...cachedDecks];
  await writeCache(scope, "decks", merged);

  const urls = new Set<string>();
  for (const word of words) {
    // Data saver keeps the offline deck light: pronunciation still downloads,
    // but the word photos are left out and the topic icon is shown instead.
    if (!settings.dataSaver && word.imageUrl?.trim()) urls.add(word.imageUrl.trim());
    if (word.word?.trim()) urls.add(ttsRequestUrl(word.word, settings.accent, settings.voice));
  }

  const list = Array.from(urls);
  let assets = 0;
  let failed = 0;

  if (!list.length || typeof caches === "undefined") {
    onProgress?.(list.length, list.length);
  } else {
    const cache = await caches.open(MEDIA_CACHE);
    const worker = list.some((url) => !url.startsWith("/")) ? await mediaWorker() : null;
    let done = 0;
    let cursor = 0;

    // Six parallel requests keep the phone's connection busy without starving
    // the page or hammering the TTS endpoint.
    const workers = Array.from({ length: Math.min(6, list.length) }, async () => {
      while (cursor < list.length) {
        const url = list[cursor++];
        const ok =
          !url.startsWith("/") && worker
            ? await cacheViaWorker(worker, url)
            : await cacheAsset(cache, url);
        if (ok) assets += 1;
        else failed += 1;
        done += 1;
        onProgress?.(done, list.length);
      }
    });
    await Promise.all(workers);
  }

  // Remember which decks are explicitly available offline and exactly which
  // word/media entries belong to them, so the list can be shown and removed.
  const records = await listOfflineDecks(userId);
  const record: OfflineDeckRecord = {
    deckId: deck.id,
    name: deck.name,
    wordCount: words.length,
    downloadedAt: Date.now(),
    assets,
    failed,
    wordIds: words.map((word) => word.id),
    media: list,
  };
  await writeOfflineRecords(userId, [
    record,
    ...records.filter((item) => item.deckId !== deck.id),
  ]);
  notifyOfflineDecksChanged();

  return { assets, failed };
}
