import type { AchievementState, AchievementView, AdminAchievement, GameProgress } from "@/lib/achievements";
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

export async function fetchWords(
  params: Partial<WordFilters> & { ids?: string[]; random?: boolean; count?: number } = {}
): Promise<WordsResponse> {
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

  const response = await apiFetch(`/api/words?${search.toString()}`);
  if (!response.ok) throw new Error("Could not load words");
  return (await response.json()) as WordsResponse;
}

export async function fetchWord(id: string): Promise<Word | null> {
  const response = await apiFetch(`/api/words/${encodeURIComponent(id)}`);
  if (!response.ok) return null;
  const data = (await response.json()) as { word: Word };
  return data.word;
}

/** Fetch words by id in chunks (the API caps a single page at 200 words). */
export async function fetchWordsByIds(ids: string[]): Promise<Word[]> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 150) chunks.push(unique.slice(i, i + 150));

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const response = await apiFetch(`/api/words?ids=${encodeURIComponent(chunk.join(","))}&limit=200`);
      if (!response.ok) return [];
      const data = (await response.json()) as WordsResponse;
      return data.words;
    })
  );

  const map = new Map<string, Word>();
  for (const word of results.flat()) map.set(word.id, word);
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

export async function fetchWordStats(): Promise<WordStatsResponse> {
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

export async function createWord(word: Partial<Word>) {
  const response = await apiFetch("/api/words", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(word),
  });
  const data = (await response.json()) as { word?: Word; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not add word");
  return data.word!;
}

export async function deleteWord(id: string) {
  const response = await apiFetch(`/api/words/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete word");
}

export async function updateWord(id: string, patch: Partial<Word>): Promise<Word> {
  const response = await apiFetch(`/api/words/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await response.json()) as { word?: Word; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not update word");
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
  const response = await apiFetch("/api/progress");
  if (!response.ok) return EMPTY_PROGRESS;
  return (await response.json().catch(() => EMPTY_PROGRESS)) as ProgressState;
}

export function learnWordOnServer(wordId: string, meta: Record<string, string> = {}) {
  return sendJson<{ ok?: boolean }>("/api/progress/learn", { wordId, ...meta, hour: localHour() });
}

export function reviewWordOnServer(wordId: string, correct: boolean, meta: Record<string, string> = {}) {
  return sendJson<{ ok?: boolean }>("/api/progress/review", {
    wordId,
    correct,
    ...meta,
    hour: localHour(),
  });
}

export function logPracticeOnServer(correct: boolean, count = 1) {
  return sendJson<{ ok?: boolean }>("/api/progress/practice", { correct, count, hour: localHour() });
}

export function logSpellingOnServer(correct: boolean) {
  return sendJson<{ ok?: boolean }>("/api/progress/spelling", { correct, hour: localHour() });
}

export async function resetProgressOnServer() {
  await apiFetch("/api/progress", { method: "DELETE" });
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

export async function fetchDecks(): Promise<UserDeck[]> {
  const response = await apiFetch("/api/decks");
  if (!response.ok) throw new Error("Could not load decks");
  const data = (await response.json()) as { decks: UserDeck[] };
  return data.decks ?? [];
}

export async function fetchDeck(id: string): Promise<{ deck: UserDeck; words: Word[] }> {
  const response = await apiFetch(`/api/decks/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error("Could not load deck");
  return (await response.json()) as { deck: UserDeck; words: Word[] };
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
  return data.deck!;
}

export async function deleteDeck(id: string): Promise<void> {
  const response = await apiFetch(`/api/decks/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error("Could not delete deck");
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

