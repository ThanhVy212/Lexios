"use client";

import { ttsRequestUrl } from "@/lib/audio";
import { OFFLINE_GUEST, readCache, writeCache } from "@/lib/offline-db";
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
  if (!list.length || typeof caches === "undefined") {
    onProgress?.(list.length, list.length);
    return { assets: 0, failed: 0 };
  }

  const cache = await caches.open(MEDIA_CACHE);
  const worker = list.some((url) => !url.startsWith("/")) ? await mediaWorker() : null;
  let done = 0;
  let assets = 0;
  let failed = 0;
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

  return { assets, failed };
}
