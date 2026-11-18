import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/**
 * Server-side rate limits for the JSON API.
 *
 * `src/proxy.ts` calls this before a route handler runs, so protection is
 * applied from one place instead of being repeated in every route.
 *
 * Counters live in Upstash Redis when `UPSTASH_REDIS_REST_URL` and
 * `UPSTASH_REDIS_REST_TOKEN` are present. Without them the limiter falls back
 * to a per-process window: local development keeps working, but the limit is
 * only accurate for a single server instance.
 */

export type RateLimitTier = "auth" | "expensive" | "write" | "read" | "admin";

interface TierConfig {
  /** Requests allowed per window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
}

export const RATE_LIMITS: Record<RateLimitTier, TierConfig> = {
  // Credential stuffing and brute force: a real person never needs this many.
  auth: { limit: 12, windowSeconds: 60 },
  // Calls that reach a paid third party (TTS, translation, image search).
  expensive: { limit: 60, windowSeconds: 60 },
  write: { limit: 60, windowSeconds: 60 },
  read: { limit: 300, windowSeconds: 60 },
  admin: { limit: 120, windowSeconds: 60 },
};

/** Routes counted against the strictest bucket. */
const AUTH_ROUTES = ["/api/auth/login", "/api/auth/register", "/api/auth/google", "/api/auth/callback/google"];
const EXPENSIVE_ROUTES = ["/api/tts", "/api/translate", "/api/images", "/api/upload", "/api/seed", "/api/words/localize"];

function startsWithAny(pathname: string, routes: string[]) {
  return routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/** Picks the bucket for a request. Writes are stricter than reads by default. */
export function resolveRateLimitTier(pathname: string, method: string): RateLimitTier {
  if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) return "admin";
  if (startsWithAny(pathname, AUTH_ROUTES)) return "auth";
  if (startsWithAny(pathname, EXPENSIVE_ROUTES)) return "expensive";
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") return "write";
  return "read";
}

/**
 * Client identity for the counter. Behind Vercel (or any proxy) the first
 * `x-forwarded-for` entry is the real client; direct hits expose `x-real-ip`.
 */
export function requestIdentifier(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || headers.get("cf-connecting-ip")?.trim() || "anonymous";
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  /** Unix timestamp in milliseconds when the window resets. */
  reset: number;
  /** Whole seconds until another request is accepted. */
  retryAfter: number;
}

/* ------------------------------------------------------------ Upstash Redis */

let limiters: Record<RateLimitTier, Ratelimit> | null = null;

function redisLimiters(): Record<RateLimitTier, Ratelimit> | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  if (limiters) return limiters;

  const redis = new Redis({ url, token });
  // A blocked identifier is remembered locally, so a burst of retries is
  // rejected without paying for a Redis round trip on every attempt.
  const ephemeralCache = new Map<string, number>();
  const make = (tier: RateLimitTier) =>
    new Ratelimit({
      redis,
      ephemeralCache,
      // One prefix for the whole app; the tier and identity are in the key.
      prefix: "lexio:ratelimit",
      limiter: Ratelimit.slidingWindow(
        RATE_LIMITS[tier].limit,
        `${RATE_LIMITS[tier].windowSeconds} s` as `${number} s`
      ),
    });

  limiters = {
    auth: make("auth"),
    expensive: make("expensive"),
    write: make("write"),
    read: make("read"),
    admin: make("admin"),
  };
  return limiters;
}

/* ---------------------------------------------------- In-memory fallback */

interface MemoryWindow {
  used: number;
  reset: number;
}

const windows = new Map<string, MemoryWindow>();
const MAX_WINDOWS = 5000;

/** Drops expired counters so a long-running process cannot grow forever. */
function sweep(now: number) {
  for (const [key, window] of windows) {
    if (window.reset <= now) windows.delete(key);
  }
}

function memoryLimit(key: string, config: TierConfig): RateLimitResult {
  const now = Date.now();
  let window = windows.get(key);

  if (!window || window.reset <= now) {
    window = {
      used: 0,
      reset: Math.ceil((now + config.windowSeconds * 1000) / 1000) * 1000,
    };
    windows.set(key, window);
    if (windows.size > MAX_WINDOWS) sweep(now);
  }

  window.used += 1;
  const remaining = Math.max(0, config.limit - window.used);
  return {
    success: window.used <= config.limit,
    limit: config.limit,
    remaining,
    reset: window.reset,
    retryAfter: Math.max(1, Math.ceil((window.reset - now) / 1000)),
  };
}

/* ------------------------------------------------------------------ public */

/**
 * Consumes one unit from the bucket for `identifier` and reports whether the
 * request may continue. Redis failures degrade to the in-memory window rather
 * than blocking the whole app.
 */
export async function limitRequest(tier: RateLimitTier, identifier: string): Promise<RateLimitResult> {
  const config = RATE_LIMITS[tier];
  const reset = Date.now() + config.windowSeconds * 1000;

  // Incident escape hatch: rate limiting never gets in the way of recovery.
  if (process.env.RATE_LIMIT_DISABLED === "true") {
    return { success: true, limit: config.limit, remaining: config.limit, reset, retryAfter: 0 };
  }

  const store = redisLimiters();
  if (store) {
    try {
      const { success, limit, remaining, reset: windowReset } = await store[tier].limit(`${tier}:${identifier}`);
      return {
        success,
        limit,
        remaining,
        reset: windowReset,
        retryAfter: Math.max(1, Math.ceil((windowReset - Date.now()) / 1000)),
      };
    } catch (error) {
      console.error("[lexio] rate limit store unavailable, using memory:", error);
    }
  }

  return memoryLimit(`${tier}:${identifier}`, config);
}
