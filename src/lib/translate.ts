/**
 * Server-side helpers around the public Google translate endpoint.
 * Responses are memoised per process so repeat lookups stay cheap.
 */
import { reserveDaily, type UsageDecision } from "@/lib/usage-limit";

const CACHE = new Map<string, string>();
const CACHE_LIMIT = 5000;

/** Upper bound for one upstream call; longer text is truncated from the tail. */
export const MAX_TRANSLATE_CHARS = 800;

/** Languages this server is allowed to ask the upstream endpoint for. */
export const TRANSLATION_TARGETS = ["vi", "en", "zh"] as const;
export type TranslationTarget = (typeof TRANSLATION_TARGETS)[number];

const TARGETS = new Set<string>(TRANSLATION_TARGETS);
const SOURCES = new Set<string>(["vi", "en", "zh"]);

/**
 * The value is interpolated into the upstream URL, so it never leaves this
 * function unchecked. Unknown or injected values fall back to Vietnamese.
 */
export function normalizeTranslationTarget(
  value: string | null | undefined
): TranslationTarget {
  return value && TARGETS.has(value) ? (value as TranslationTarget) : "vi";
}

export function normalizeTranslationSource(
  value: string | null | undefined,
  fallback = "en"
): string {
  return value && SOURCES.has(value) ? value : fallback;
}

/** Thrown when the shared daily character budget is exhausted. */
export class TranslationBudgetError extends Error {
  readonly decision: UsageDecision;

  constructor(decision: UsageDecision) {
    super("translation_budget_exceeded");
    this.name = "TranslationBudgetError";
    this.decision = decision;
  }
}

export interface TranslationBudget {
  scope: string;
  limit: number;
}

function remember(key: string, value: string) {
  if (CACHE.size >= CACHE_LIMIT) CACHE.clear();
  CACHE.set(key, value);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(text: string, target: string, source: string): Promise<string> {
  // URLSearchParams encodes every value, so `target` cannot smuggle extra
  // query parameters into the upstream request.
  const query = new URLSearchParams({
    client: "gtx",
    sl: source,
    tl: target,
    dt: "t",
    q: text.slice(0, MAX_TRANSLATE_CHARS),
  });
  const url = `https://translate.googleapis.com/translate_a/single?${query.toString()}`;
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    },
    cache: "no-store",
  });

  if (!response.ok) throw new Error(`Translate request failed (${response.status})`);
  const data = (await response.json()) as unknown;
  const segments = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
  return segments
    .map((segment) => (Array.isArray(segment) ? String(segment[0] ?? "") : ""))
    .join("")
    .trim();
}

export async function translateText(
  text: string,
  target = "vi",
  source = "en",
  budget?: TranslationBudget
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const safeTarget = normalizeTranslationTarget(target);
  const safeSource = normalizeTranslationSource(source);
  const key = `${safeSource}:${safeTarget}:${trimmed}`;
  const cached = CACHE.get(key);
  if (cached) return cached;

  // Cached text is free, so the budget is only touched when an upstream call
  // is about to happen.
  if (budget) {
    const reserved = await reserveDaily(
      budget.scope,
      Math.min(trimmed.length, MAX_TRANSLATE_CHARS),
      budget.limit
    );
    if (!reserved.allowed) throw new TranslationBudgetError(reserved);
  }

  // The public endpoint throttles bursts with 429s and empty bodies, so a few
  // spaced retries keep a whole batch from silently losing entries.
  let failure: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const translation = await request(trimmed, safeTarget, safeSource);
      if (translation) {
        remember(key, translation);
        return translation;
      }
    } catch (error) {
      failure = error;
    }
    if (attempt < 2) await sleep(180 * (attempt + 1));
  }

  if (failure) throw failure;
  return "";
}

/** Translate many short strings with a small concurrency window. */
export async function translateMany(
  texts: string[],
  target: string,
  source = "en",
  concurrency = 3
): Promise<string[]> {
  const results = new Array<string>(texts.length).fill("");
  let cursor = 0;

  async function worker() {
    while (cursor < texts.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await translateText(texts[index], target, source);
      } catch {
        results[index] = "";
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, texts.length) }, worker));
  return results;
}
