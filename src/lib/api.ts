import type { AchievementState, AchievementView, AdminAchievement, GameProgress } from "@/lib/achievements";
import {
  OFFLINE_GUEST,
  deleteCachePrefix,
  deleteMutation,
  listMutations,
  pendingMutationCount,
  queueMutation,
  readCache,
  writeCache,
} from "@/lib/offline-db";
import type {
  AdminBulkDeleteResult,
  AdminBulkWordPatch,
  AdminBulkWordTarget,
  AdminBulkWordsResult,
  AdminWordHistoryResponse,
  AdminWordScope,
  AdminWordsResponse,
  AnalyticsOverview,
  AppSettings,
  AuthUser,
  DifficultWordsResponse,
  DropoffAnalysis,
  ProgressState,
  UserDeck,
  Word,
  WordFilters,
  WordReport,
  WordReportReason,
  WordReportStatus,
  WordRevision,
  WordsResponse,
} from "@/lib/types";

let refreshPromise: Promise<boolean> | null = null;

/**
 * IndexedDB snapshots are namespaced by account. The providers set the scope
 * as soon as the session resolves; guests keep a separate `guest` scope, so
 * signing in never mixes one learner's cached deck with another's.
 */
let offlineScope = OFFLINE_GUEST;

/**
 * Responses already in this tab's memory. Navigating back to a screen can then
 * paint its last data immediately instead of waiting for the API again; the
 * entry is refreshed in the background when it gets old.
 */
interface MemoryEntry<T> {
  value: T;
  at: number;
}

const memory = new Map<string, MemoryEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

const WORDS_TTL = 30_000;
const STATS_TTL = 5 * 60_000;
const DECKS_TTL = 30_000;
const WORD_TTL = 5 * 60_000;

function memoryRead<T>(key: string): MemoryEntry<T> | undefined {
  return memory.get(key) as MemoryEntry<T> | undefined;
}

function memoryWrite<T>(key: string, value: T, at = Date.now()) {
  memory.set(key, { value, at });
  // Keep the map small: word rows are also stored by id and would otherwise
  // grow with every page the learner visits.
  if (memory.size > 600) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
}

/** Drops matching in-memory and IndexedDB snapshots after a write. */
function forget(prefix: string) {
  for (const key of memory.keys()) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
  void deleteCachePrefix(offlineScope, prefix);
}

export function setOfflineUser(userId: string | null) {
  const next = userId || OFFLINE_GUEST;
  if (next !== offlineScope) {
    // Never let one account's snapshots leak into another's session.
    memory.clear();
    inflight.clear();
  }
  offlineScope = next;
}

export function currentOfflineUser() {
  return offlineScope;
}

function remember(key: string, value: unknown) {
  memoryWrite(key, value);
  void writeCache(offlineScope, key, value);
}

function recall<T>(key: string) {
  return readCache<T>(offlineScope, key);
}

/**
 * Runs a request once per key. Parallel screens asking for the same data (and
 * a background refresh racing a foreground read) share one network call.
 */
function loadOnce<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = load()
    .then((value) => {
      remember(key, value);
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

function newMutationId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Exchanges the refresh cookie for a new access token, sharing parallel calls. */
async function refreshAccessToken(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch("/api/auth/refresh", { method: "POST" })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/**
 * `fetch` for app data. The access JWT lives ~15 minutes, so a 401 is answered
 * by refreshing once and replaying the request instead of signing the user out.
 */
export async function apiFetch(url: string, init?: RequestInit, retry = true): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 401 || !retry) return response;
  const refreshed = await refreshAccessToken();
  if (!refreshed) return response;
  return fetch(url, init);
}

async function sendJson<T>(url: string, body?: unknown): Promise<T> {
  const response = await apiFetch(url, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await response.json().catch(() => ({}))) as T;
}

/**
 * A downloaded deck is stored as one record, not as the many query strings the
 * learn screen asks for. Rebuild a `WordsResponse` from that record so
 * `/learn?deck=…` keeps working offline, including its page loop.
 */
async function cachedDeckWords(
  params: Partial<WordFilters> & { ids?: string[]; random?: boolean; count?: number }
): Promise<WordsResponse | null> {
  if (!params.deck) return null;
  const cached = await recall<{ deck: UserDeck; words: Word[] }>(`deck:${params.deck}`);
  if (!cached || !cached.words?.length) return null;

  let words = cached.words.slice();
  if (params.ids?.length) {
    const ids = new Set(params.ids);
    words = words.filter((word) => ids.has(word.id));
  }
  const q = params.q?.trim().toLowerCase();
  if (q) {
    words = words.filter((word) =>
      [word.word, word.meaning, word.definition, word.example].some((value) =>
        value?.toLowerCase().includes(q)
      )
    );
  }
  if (params.level && params.level !== "all") words = words.filter((word) => word.level === params.level);
  if (params.levels?.length) {
    const levels = new Set(params.levels);
    words = words.filter((word) => levels.has(word.level));
  }
  if (params.topic && params.topic !== "all") words = words.filter((word) => word.topic === params.topic);
  if (params.type && params.type !== "all") words = words.filter((word) => word.type === params.type);
  if (params.pos && params.pos !== "all") words = words.filter((word) => word.posClass === params.pos);

  if (params.sort === "az") words.sort((a, b) => a.word.localeCompare(b.word));
  else if (params.sort === "za") words.sort((a, b) => b.word.localeCompare(a.word));
  else if (params.sort === "level") words.sort((a, b) => a.level.localeCompare(b.level));

  if (params.random) {
    for (let i = words.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [words[i], words[j]] = [words[j], words[i]];
    }
  }
  if (params.random && params.count) words = words.slice(0, params.count);

  const limit = Math.max(1, Math.min(200, params.limit ?? 200));
  const page = Math.max(1, params.page ?? 1);
  const start = (page - 1) * limit;
  const sliced = words.slice(start, start + limit);

  return {
    words: sliced,
    total: words.length,
    page,
    limit,
    hasMore: start + limit < words.length,
    source: "offline",
  };
}

function wordsSearch(params: Partial<WordFilters> & { ids?: string[]; random?: boolean; count?: number }) {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.level && params.level !== "all") search.set("level", params.level);
  if (params.levels?.length) search.set("levels", params.levels.join(","));
  if (params.topic && params.topic !== "all") search.set("topic", params.topic);
  if (params.type && params.type !== "all") search.set("type", params.type);
  if (params.pos && params.pos !== "all") search.set("pos", params.pos);
  if (params.source && params.source !== "all") search.set("source", params.source);
  if (params.collection && params.collection !== "all") search.set("collection", params.collection);
  if (params.deck) search.set("deck", params.deck);
  if (params.page) search.set("page", String(params.page));
  if (params.limit) search.set("limit", String(params.limit));
  if (params.sort) search.set("sort", params.sort);
  if (params.ids?.length) search.set("ids", params.ids.join(","));
  if (params.random) search.set("random", "1");
  if (params.count) search.set("count", String(params.count));
  return search;
}

/** Cache key for a listing query, shared by the hook's synchronous peek. */
export function wordsCacheKey(params: Partial<WordFilters> & { ids?: string[]; random?: boolean; count?: number } = {}) {
  return `words:${wordsSearch(params).toString()}`;
}

/** The snapshot already in memory (possibly stale), for an instant first paint. */
export function peekWords(
  params: Partial<WordFilters> & { ids?: string[]; random?: boolean; count?: number } = {}
): WordsResponse | null {
  // A random draw must stay fresh; reusing a snapshot would repeat questions.
  if (params.random) return null;
  return memoryRead<WordsResponse>(wordsCacheKey(params))?.value ?? null;
}

async function requestWords(query: string): Promise<WordsResponse> {
  const response = await apiFetch(`/api/words?${query}`);
  if (!response.ok) throw new Error("Could not load words");
  const data = (await response.json()) as WordsResponse;
  // Keep each word reachable by id too: review and the home screen rebuild
  // their lists from ids even when the listing query itself is not cached.
  for (const word of data.words ?? []) remember(`word:${word.id}`, word);
  return data;
}

export async function fetchWords(
  params: Partial<WordFilters> & { ids?: string[]; random?: boolean; count?: number } = {}
): Promise<WordsResponse> {
  const query = wordsSearch(params).toString();
  const key = `words:${query}`;

  // Random draws are per-call: caching one would repeat the same words in the
  // next game round. They still fall back to the deck/last snapshot offline.
  if (params.random) {
    try {
      return await loadOnce(key, () => requestWords(query));
    } catch (error) {
      const deckFallback = await cachedDeckWords(params);
      if (deckFallback) return deckFallback;
      const stored = await recall<WordsResponse>(key);
      if (stored) return stored;
      throw error;
    }
  }

  const cached = memoryRead<WordsResponse>(key);
  if (cached) {
    // A slightly old page is fine to paint; refresh it for the next visit.
    if (Date.now() - cached.at >= WORDS_TTL) {
      void loadOnce(key, () => requestWords(query)).catch(() => {});
    }
    return cached.value;
  }

  const stored = await recall<WordsResponse>(key);
  if (stored) {
    // An IndexedDB snapshot is stale-but-usable: paint now, refresh in the
    // background instead of blocking navigation on the network.
    memoryWrite(key, stored, 0);
    void loadOnce(key, () => requestWords(query)).catch(() => {});
    return stored;
  }

  try {
    return await loadOnce(key, () => requestWords(query));
  } catch (error) {
    const deckFallback = await cachedDeckWords(params);
    if (deckFallback) return deckFallback;
    throw error;
  }
}

export async function fetchWord(id: string): Promise<Word | null> {
  const key = `word:${id}`;
  const cached = memoryRead<Word>(key);
  if (cached && Date.now() - cached.at < WORD_TTL) return cached.value;
  try {
    const response = await apiFetch(`/api/words/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error("Could not load word");
    const data = (await response.json()) as { word: Word };
    remember(key, data.word);
    return data.word;
  } catch {
    return cached?.value ?? (await recall<Word>(key));
  }
}

/** Fetch words by id in chunks (the API caps a single page at 200 words). */
export async function fetchWordsByIds(ids: string[]): Promise<Word[]> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return [];

  const map = new Map<string, Word>();
  const missing: string[] = [];
  const now = Date.now();
  for (const id of unique) {
    const cached = memoryRead<Word>(`word:${id}`);
    if (cached && now - cached.at < WORD_TTL) map.set(id, cached.value);
    else missing.push(id);
  }

  if (missing.length) {
    const chunks: string[][] = [];
    for (let i = 0; i < missing.length; i += 150) chunks.push(missing.slice(i, i + 150));

    await Promise.all(
      chunks.map(async (chunk) => {
        try {
          const response = await apiFetch(`/api/words?ids=${encodeURIComponent(chunk.join(","))}&limit=200`);
          if (!response.ok) return;
          const data = (await response.json()) as WordsResponse;
          for (const word of data.words) {
            map.set(word.id, word);
            remember(`word:${word.id}`, word);
          }
        } catch {
          // The per-word cache below covers a chunk that failed mid-session.
        }
      })
    );

    const stillMissing = unique.filter((id) => !map.has(id));
    if (stillMissing.length) {
      const cached = await Promise.all(stillMissing.map((id) => recall<Word>(`word:${id}`)));
      for (const word of cached) {
        if (word) map.set(word.id, word);
      }
    }
  }

  return unique.map((id) => map.get(id)).filter((word): word is Word => Boolean(word));
}

export interface WordStatsResponse {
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
  dbConfigured: boolean;
}

export function peekWordStats(): WordStatsResponse | null {
  return memoryRead<WordStatsResponse>("stats")?.value ?? null;
}

export async function fetchWordStats(): Promise<WordStatsResponse> {
  const cached = memoryRead<WordStatsResponse>("stats");
  if (cached) {
    if (Date.now() - cached.at >= STATS_TTL) {
      void loadOnce("stats", requestWordStats).catch(() => {});
    }
    return cached.value;
  }

  const stored = await recall<WordStatsResponse>("stats");
  if (stored) {
    memoryWrite("stats", stored, 0);
    void loadOnce("stats", requestWordStats).catch(() => {});
    return stored;
  }

  return loadOnce("stats", requestWordStats);
}

async function requestWordStats(): Promise<WordStatsResponse> {
  const response = await apiFetch("/api/stats");
  if (!response.ok) throw new Error("Could not load word stats");
  return (await response.json()) as WordStatsResponse;
}

export async function translateText(text: string, target = "vi") {
  const response = await apiFetch(`/api/translate?text=${encodeURIComponent(text)}&target=${target}`);
  if (!response.ok) return "";
  const data = (await response.json()) as { translation?: string };
  return data.translation ?? "";
}

export interface ImageResult {
  id: string;
  url: string;
  fullUrl: string;
  title: string;
  creator: string;
  license: string;
  source: string;
}

export async function searchImages(q: string): Promise<ImageResult[]> {
  const response = await apiFetch(`/api/images?q=${encodeURIComponent(q)}`);
  if (!response.ok) return [];
  const data = (await response.json()) as { images: ImageResult[] };
  return data.images ?? [];
}

export interface UploadQuota {
  images: number;
  bytes: number;
  maxImages: number;
  maxBytes: number;
}

/** Carries the server's error code so the UI can translate limit messages. */
export class UploadError extends Error {
  readonly code: string;
  readonly quota?: UploadQuota;
  readonly maxBytes?: number;

  constructor(
    code: string,
    message: string,
    extra: { quota?: UploadQuota; maxBytes?: number } = {}
  ) {
    super(message);
    this.name = "UploadError";
    this.code = code;
    this.quota = extra.quota;
    this.maxBytes = extra.maxBytes;
  }
}

export async function uploadImage(file: File) {
  const form = new FormData();
  form.append("file", file);
  const response = await apiFetch("/api/upload", { method: "POST", body: form });
  const data = (await response.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
    code?: string;
    quota?: UploadQuota;
    maxBytes?: number;
  };
  if (!response.ok) {
    throw new UploadError(data.code ?? "upload_failed", data.error ?? "Upload failed", {
      quota: data.quota,
      maxBytes: data.maxBytes,
    });
  }
  return data.url ?? "";
}

/** A word changed: drop list pages, stats and the stored row. */
function invalidateWordData(id?: string) {
  forget("words:");
  forget("stats");
  if (id) forget(`word:${id}`);
}

export async function createWord(word: Partial<Word>) {
  const response = await apiFetch("/api/words", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(word),
  });
  const data = (await response.json()) as { word?: Word; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not add word");
  invalidateWordData(data.word?.id);
  return data.word!;
}

export async function deleteWord(id: string) {
  const response = await apiFetch(`/api/words/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete word");
  invalidateWordData(id);
}

export async function updateWord(id: string, patch: Partial<Word>): Promise<Word> {
  const response = await apiFetch(`/api/words/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await response.json()) as { word?: Word; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not update word");
  invalidateWordData(id);
  return data.word!;
}

/* -------------------------------------------------------------- admin words */

export async function fetchAdminWords(
  params: {
    q?: string;
    level?: string;
    topic?: string;
    source?: string;
    scope?: AdminWordScope;
    sort?: "az" | "za" | "level" | "newest";
    page?: number;
    limit?: number;
  } = {}
): Promise<AdminWordsResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.level && params.level !== "all") search.set("level", params.level);
  if (params.topic && params.topic !== "all") search.set("topic", params.topic);
  if (params.source && params.source !== "all") search.set("source", params.source);
  if (params.scope) search.set("scope", params.scope);
  if (params.sort) search.set("sort", params.sort);
  if (params.page) search.set("page", String(params.page));
  if (params.limit) search.set("limit", String(params.limit));

  const response = await apiFetch(`/api/admin/words?${search.toString()}`);
  if (!response.ok) throw new Error("Could not load admin words");
  return (await response.json()) as AdminWordsResponse;
}

export async function createAdminWord(word: Partial<Word>) {
  const response = await apiFetch("/api/admin/words", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(word),
  });
  const data = (await response.json()) as { word?: Word; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not create word");
  invalidateWordData(data.word?.id);
  return data.word!;
}

export async function updateAdminWord(
  id: string,
  patch: Partial<Word> & { ownerId?: string }
) {
  const response = await apiFetch(`/api/admin/words/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await response.json()) as { word?: Word; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not update word");
  invalidateWordData(id);
  return data.word!;
}

export async function deleteAdminWord(id: string, ownerId?: string) {
  const response = await apiFetch(`/api/admin/words/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: ownerId ? { "x-owner-id": ownerId } : undefined,
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? "Could not delete word");
  }
  invalidateWordData(id);
}

export interface AdminWordImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

/** Builds the download URL for the current admin filters. */
export function adminWordsExportUrl(
  params: {
    q?: string;
    level?: string;
    topic?: string;
    source?: string;
    scope?: AdminWordScope;
    sort?: "az" | "za" | "level" | "newest";
    template?: boolean;
  } = {}
) {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.level && params.level !== "all") search.set("level", params.level);
  if (params.topic && params.topic !== "all") search.set("topic", params.topic);
  if (params.source && params.source !== "all") search.set("source", params.source);
  if (params.scope) search.set("scope", params.scope);
  if (params.sort) search.set("sort", params.sort);
  if (params.template) search.set("template", "1");
  return `/api/admin/words/export?${search.toString()}`;
}

export async function importAdminWords(file: File): Promise<AdminWordImportSummary> {
  const body = new FormData();
  body.set("file", file);
  const response = await apiFetch("/api/admin/words/import", { method: "POST", body });
  const data = (await response.json().catch(() => ({}))) as Partial<AdminWordImportSummary> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error ?? "Could not import the workbook");
  invalidateWordData();
  return {
    created: data.created ?? 0,
    updated: data.updated ?? 0,
    skipped: data.skipped ?? 0,
    errors: data.errors ?? [],
  };
}

/* ----------------------------------------------------- word history & bulk */

export async function fetchAdminWordHistory(
  id: string,
  ownerId?: string
): Promise<WordRevision[]> {
  const search = new URLSearchParams();
  if (ownerId) search.set("ownerId", ownerId);
  const query = search.toString();
  const response = await apiFetch(
    `/api/admin/words/${encodeURIComponent(id)}/history${query ? `?${query}` : ""}`
  );
  if (!response.ok) throw new Error("Could not load word history");
  const data = (await response.json()) as AdminWordHistoryResponse;
  return data.revisions ?? [];
}

/** Undo one history row; `null` means the word was removed (undoing a create). */
export async function restoreAdminWordRevision(
  id: string,
  revisionId: string,
  ownerId?: string
): Promise<Word | null> {
  const response = await apiFetch(`/api/admin/words/${encodeURIComponent(id)}/history`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revisionId, ownerId }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    word?: Word | null;
    error?: string;
  };
  if (!response.ok) throw new Error(data.error ?? "Could not restore this revision");
  invalidateWordData(id);
  return data.word ?? null;
}

export interface AdminBulkSelection {
  targets?: AdminBulkWordTarget[];
  /** Rows to leave untouched when `selectAll` is used. */
  exclude?: AdminBulkWordTarget[];
  filter?: {
    q?: string;
    level?: string;
    topic?: string;
    source?: string;
    scope?: AdminWordScope;
  };
  selectAll?: boolean;
}

export async function bulkUpdateAdminWords(
  input: AdminBulkSelection & { patch: AdminBulkWordPatch }
): Promise<AdminBulkWordsResult> {
  const response = await apiFetch("/api/admin/words/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await response.json().catch(() => ({}))) as Partial<AdminBulkWordsResult> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error ?? "Could not update the selected words");
  invalidateWordData();
  return {
    updated: data.updated ?? 0,
    failed: data.failed ?? 0,
    groupId: data.groupId ?? "",
  };
}

export async function bulkDeleteAdminWords(
  input: AdminBulkSelection
): Promise<AdminBulkDeleteResult> {
  const response = await apiFetch("/api/admin/words/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "delete", ...input }),
  });
  const data = (await response.json().catch(() => ({}))) as Partial<AdminBulkDeleteResult> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error ?? "Could not delete the selected words");
  invalidateWordData();
  return {
    deleted: data.deleted ?? 0,
    failed: data.failed ?? 0,
    groupId: data.groupId ?? "",
  };
}

/* ---------------------------------------------------------------- analytics */

export async function fetchAnalyticsOverview(days = 30): Promise<AnalyticsOverview> {
  const response = await apiFetch(`/api/admin/analytics/overview?days=${days}`);
  if (!response.ok) throw new Error("Could not load analytics");
  return (await response.json()) as AnalyticsOverview;
}

export async function fetchDifficultWords(
  limit = 20,
  minAttempts = 3
): Promise<DifficultWordsResponse> {
  const response = await apiFetch(
    `/api/admin/analytics/difficult-words?limit=${limit}&minAttempts=${minAttempts}`
  );
  if (!response.ok) throw new Error("Could not load difficult words");
  return (await response.json()) as DifficultWordsResponse;
}

export async function fetchDropoffAnalysis(): Promise<DropoffAnalysis> {
  const response = await apiFetch("/api/admin/analytics/dropoff");
  if (!response.ok) throw new Error("Could not load drop-off analytics");
  return (await response.json()) as DropoffAnalysis;
}

/* ---------------------------------------------------------------- account */

export interface AuthResult {
  user?: AuthUser;
  error?: string;
}

/** Current account, refreshing the access token transparently when needed. */
export async function fetchSession(): Promise<AuthUser | null> {
  // A device waking from sleep can lose the first request. Retry once so the
  // header hydrates instead of waiting for a manual page reload.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await apiFetch("/api/auth/session", { cache: "no-store" });
      if (!response.ok) throw new Error(`session probe failed: ${response.status}`);
      const data = (await response.json().catch(() => ({}))) as { user?: AuthUser };
      return data.user ?? null;
    } catch (error) {
      if (attempt === 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return null;
}

export function signIn(email: string, password: string) {
  return sendJson<AuthResult>("/api/auth/login", { email, password });
}

export function signUp(input: { name: string; email: string; password: string }) {
  return sendJson<AuthResult>("/api/auth/register", input);
}

export async function signOut() {
  await apiFetch("/api/auth/logout", { method: "POST" }, false);
}

export async function saveAccount(patch: { name?: string; settings?: Partial<AppSettings> }) {
  const response = await apiFetch("/api/auth/me", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await response.json().catch(() => ({}))) as { user?: AuthUser };
  return data.user ?? null;
}

/* --------------------------------------------------------------- progress */

const EMPTY_PROGRESS: ProgressState = { wordProgress: {}, logs: {} };

/** The learner's clock, not the server's: the habit plates read this hour. */
function localHour() {
  return new Date().getHours();
}

export async function fetchProgress(): Promise<ProgressState> {
  try {
    const response = await apiFetch("/api/progress");
    if (!response.ok) throw new Error("Could not load progress");
    return (await response.json().catch(() => EMPTY_PROGRESS)) as ProgressState;
  } catch {
    const cached = await recall<ProgressState>("progress");
    return cached ?? EMPTY_PROGRESS;
  }
}

interface ProgressWriteResult {
  ok: boolean;
  /** True when the answer was stored on the device for the next sync. */
  queued?: boolean;
}

function announceQueuedAnswer() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("lexio:progress-queued"));
  }
}

/**
 * Sends one progress answer with a mutation id. A network failure (or a
 * server-side 5xx) parks the exact payload in IndexedDB, so the reconnect
 * flush can replay it and the idempotent API counts it once.
 */
async function postProgress(
  path: string,
  body: Record<string, unknown>
): Promise<ProgressWriteResult> {
  const mutationId = newMutationId();
  const payload = { ...body, mutationId };
  try {
    const response = await apiFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.status >= 500) {
      await queueMutation(offlineScope, { mutationId, url: path, body: payload });
      announceQueuedAnswer();
      return { ok: false, queued: true };
    }
    // 4xx answers (bad id, word no longer visible) are final; retrying would
    // only replay the same rejection.
    return { ok: response.ok };
  } catch {
    await queueMutation(offlineScope, { mutationId, url: path, body: payload });
    announceQueuedAnswer();
    return { ok: false, queued: true };
  }
}

/** Number of answers waiting for a connection, for the offline banner. */
export function queuedProgressCount(userId: string) {
  return pendingMutationCount(userId);
}

/**
 * Replays queued answers in order. Stops at the first network failure (or 401)
 * so later answers never overtake an earlier one. A 4xx is dropped because the
 * server will never accept that payload.
 */
export async function flushProgressMutations(userId: string) {
  const queued = await listMutations(userId);
  let synced = 0;

  for (const item of queued) {
    try {
      const response = await apiFetch(item.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item.body),
      });
      if (response.status === 401) break;
      if (!response.ok && response.status < 500) {
        if (item.id !== undefined) await deleteMutation(item.id);
        continue;
      }
      if (!response.ok) break;
      if (item.id !== undefined) await deleteMutation(item.id);
      synced += 1;
    } catch {
      break;
    }
  }

  return { synced, remaining: await pendingMutationCount(userId) };
}

export function learnWordOnServer(wordId: string, meta: Record<string, string> = {}) {
  return postProgress("/api/progress/learn", { wordId, ...meta, hour: localHour() });
}

export function reviewWordOnServer(wordId: string, correct: boolean, meta: Record<string, string> = {}) {
  return postProgress("/api/progress/review", {
    wordId,
    correct,
    ...meta,
    hour: localHour(),
  });
}

export function logPracticeOnServer(correct: boolean, count = 1) {
  return postProgress("/api/progress/practice", { correct, count, hour: localHour() });
}

export function logSpellingOnServer(correct: boolean) {
  return postProgress("/api/progress/spelling", { correct, hour: localHour() });
}

export function recoverStreakOnServer(payload: {
  missedDateKey: string;
  todayDateKey: string;
  targetReviews: number;
  targetGames: number;
}) {
  return postProgress("/api/progress/recover-streak", payload);
}

export async function resetProgressOnServer() {
  await apiFetch("/api/progress", { method: "DELETE" });
  remember("progress", EMPTY_PROGRESS);
}

/* ----------------------------------------------------------- achievements */

/** Progress of every plate, plus the per-mode game record behind them. */
export interface AchievementSnapshot {
  states: Record<string, AchievementState>;
  games: GameProgress;
  /** Claimed ids on show in the profile, in slot order. */
  showcase?: string[];
  /** Merged catalogue (admin edits included); absent on older replies. */
  catalogue?: AchievementView[];
}

const EMPTY_ACHIEVEMENTS: AchievementSnapshot = {
  states: {},
  games: { modes: {}, bestCleanRunStreak: 0, bestReviewAnswerStreak: 0 },
  showcase: [],
};

export async function fetchAchievements(): Promise<AchievementSnapshot> {
  const response = await apiFetch("/api/achievements");
  if (!response.ok) return EMPTY_ACHIEVEMENTS;
  return (await response.json().catch(() => EMPTY_ACHIEVEMENTS)) as AchievementSnapshot;
}

/** Returns the fresh snapshot either way; `claimed` says whether it went through. */
export function claimAchievementOnServer(id: string) {
  return sendJson<{ claimed?: boolean } & AchievementSnapshot>("/api/achievements/claim", { id });
}

export function logGameSessionOnServer(mode: string, correct: number, wrong: number, completed: boolean) {
  return sendJson<{ ok?: boolean } & AchievementSnapshot>("/api/achievements/session", {
    mode,
    correct,
    wrong,
    completed,
    hour: localHour(),
  });
}

/** Writes the five profile slots; the server keeps only claimed ids. */
export function saveAchievementShowcase(ids: string[]) {
  return sendJson<{ showcase?: string[] }>("/api/achievements/showcase", { ids });
}

/* ------------------------------------------------------ admin achievements */

export interface AdminAchievementsResponse {
  achievements: AdminAchievement[];
  total: number;
  deleted: number;
}

export async function fetchAdminAchievements(): Promise<AdminAchievementsResponse> {
  const response = await apiFetch("/api/admin/achievements");
  if (!response.ok) throw new Error("Could not load admin achievements");
  return (await response.json()) as AdminAchievementsResponse;
}

export async function updateAdminAchievement(
  id: string,
  patch: {
    name?: Partial<Record<"vi" | "en" | "zh", string>>;
    how?: Partial<Record<"vi" | "en" | "zh", string>>;
    target?: number;
    rarity?: string;
    deleted?: boolean;
  }
) {
  const response = await apiFetch(`/api/admin/achievements/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await response.json()) as { achievement?: AdminAchievement; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not update achievement");
  return data.achievement!;
}

export async function deleteAdminAchievement(id: string) {
  const response = await apiFetch(`/api/admin/achievements/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not delete achievement");
}

export async function restoreAdminAchievement(id: string) {
  return updateAdminAchievement(id, { deleted: false });
}

/* ------------------------------------------------------ user decks & folders */

export function peekDecks(): UserDeck[] | null {
  return memoryRead<UserDeck[]>("decks")?.value ?? null;
}

export async function fetchDecks(): Promise<UserDeck[]> {
  const cached = memoryRead<UserDeck[]>("decks");
  if (cached) {
    if (Date.now() - cached.at >= DECKS_TTL) {
      void loadOnce("decks", requestDecks).catch(() => {});
    }
    return cached.value;
  }

  const stored = await recall<UserDeck[]>("decks");
  if (stored) {
    memoryWrite("decks", stored, 0);
    void loadOnce("decks", requestDecks).catch(() => {});
    return stored;
  }

  return loadOnce("decks", requestDecks);
}

async function requestDecks(): Promise<UserDeck[]> {
  const response = await apiFetch("/api/decks");
  if (!response.ok) throw new Error("Could not load decks");
  const data = (await response.json()) as { decks: UserDeck[] };
  return data.decks ?? [];
}

export async function fetchDeck(id: string): Promise<{ deck: UserDeck; words: Word[] }> {
  try {
    const response = await apiFetch(`/api/decks/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error("Could not load deck");
    const data = (await response.json()) as { deck: UserDeck; words: Word[] };
    remember(`deck:${id}`, data);
    for (const word of data.words ?? []) remember(`word:${word.id}`, word);
    return data;
  } catch (error) {
    const cached = await recall<{ deck: UserDeck; words: Word[] }>(`deck:${id}`);
    if (cached) return cached;
    throw error;
  }
}

export async function createDeck(input: {
  name: string;
  description?: string;
  color?: string;
  tags?: string[];
  wordIds?: string[];
}): Promise<UserDeck> {
  const response = await apiFetch("/api/decks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await response.json()) as { deck?: UserDeck; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not create deck");
  forget("decks");
  return data.deck!;
}

export async function updateDeck(
  id: string,
  patch: { name?: string; description?: string; color?: string; tags?: string[]; wordIds?: string[] }
): Promise<UserDeck> {
  const response = await apiFetch(`/api/decks/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await response.json()) as { deck?: UserDeck; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not update deck");
  forget("decks");
  forget(`deck:${id}`);
  return data.deck!;
}

export async function deleteDeck(id: string): Promise<void> {
  const response = await apiFetch(`/api/decks/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error("Could not delete deck");
  forget("decks");
  forget(`deck:${id}`);
  // Deleting a deck also removes the custom words that only it held, so the
  // vocabulary pages and their stats must not keep serving the old snapshot.
  invalidateWordData();
}

export async function updateDeckWords(
  deckId: string,
  wordIds: string[],
  action: "add" | "remove" = "add"
): Promise<UserDeck> {
  const response = await apiFetch(`/api/decks/${encodeURIComponent(deckId)}/words`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, wordIds }),
  });
  const data = (await response.json()) as { deck?: UserDeck; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not update deck words");
  forget("decks");
  forget(`deck:${deckId}`);
  return data.deck!;
}

export function deckExportUrl(deckId: string, format: "excel" | "anki" = "excel"): string {
  return `/api/decks/${encodeURIComponent(deckId)}/export?format=${format}`;
}

export async function importDeckFile(
  deckId: string,
  file: File
): Promise<{ added: number; totalParsed: number; errors: string[] }> {
  const body = new FormData();
  body.append("file", file);
  const response = await apiFetch(`/api/decks/${encodeURIComponent(deckId)}/import`, {
    method: "POST",
    body,
  });
  const data = (await response.json()) as { added?: number; totalParsed?: number; errors?: string[]; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not import file");
  return { added: data.added ?? 0, totalParsed: data.totalParsed ?? 0, errors: data.errors ?? [] };
}

/* ------------------------------------------------------ word reports */

export async function createWordReport(input: {
  wordId: string;
  word: string;
  reason: WordReportReason;
  description?: string;
  suggestedCorrection?: string;
}): Promise<WordReport> {
  const response = await apiFetch("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await response.json()) as { report?: WordReport; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not submit report");
  return data.report!;
}

export interface AdminReportsResponse {
  reports: WordReport[];
  total: number;
  pendingCount: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export async function fetchAdminReports(params: {
  status?: WordReportStatus | "all";
  reason?: WordReportReason | "all";
  q?: string;
  page?: number;
  limit?: number;
} = {}): Promise<AdminReportsResponse> {
  const search = new URLSearchParams();
  if (params.status && params.status !== "all") search.set("status", params.status);
  if (params.reason && params.reason !== "all") search.set("reason", params.reason);
  if (params.q) search.set("q", params.q);
  if (params.page) search.set("page", String(params.page));
  if (params.limit) search.set("limit", String(params.limit));

  const response = await apiFetch(`/api/admin/reports?${search.toString()}`);
  if (!response.ok) throw new Error("Could not load reports");
  return (await response.json()) as AdminReportsResponse;
}

export async function updateAdminReport(
  id: string,
  patch: { status?: WordReportStatus; adminNote?: string }
): Promise<WordReport> {
  const response = await apiFetch(`/api/admin/reports/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await response.json()) as { report?: WordReport; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not update report");
  return data.report!;
}

export async function deleteAdminReport(id: string): Promise<void> {
  const response = await apiFetch(`/api/admin/reports/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error("Could not delete report");
}

export async function fetchAdminReportsCount(): Promise<number> {
  const response = await apiFetch("/api/admin/reports/count");
  if (!response.ok) return 0;
  const data = (await response.json()) as { pendingCount: number };
  return data.pendingCount ?? 0;
}

