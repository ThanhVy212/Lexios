import { Redis } from "@upstash/redis";

/**
 * Small cost-control layer for endpoints that reach a paid third party.
 *
 * Two shapes are supported:
 *
 *   - `consumeWindow` counts requests in a fixed window (per IP or account);
 *   - `reserveDaily` reserves a character budget for the current UTC day.
 *
 * Redis keeps both counters shared across instances. Without Upstash the
 * fallback is per-process, which is still useful but not a global guarantee.
 */
export interface UsageDecision {
  allowed: boolean;
  limit: number;
  used: number;
  remaining: number;
  /** Epoch milliseconds when the window or day resets. */
  reset: number;
  /** Whole seconds until another request is accepted. */
  retryAfter: number;
}

const MEMORY_LIMIT = 5000;
const memory = new Map<string, { used: number; reset: number }>();

let redis: Redis | null | undefined;

function redisClient(): Redis | null {
  if (redis !== undefined) return redis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  redis = url && token ? new Redis({ url, token }) : null;
  return redis;
}

function sweep(now: number) {
  for (const [key, entry] of memory) {
    if (entry.reset <= now) memory.delete(key);
  }
}

function bounded(value: string) {
  return value.length > 128 ? value.slice(0, 128) : value;
}

function decision(
  allowed: boolean,
  limit: number,
  used: number,
  reset: number,
  now: number
): UsageDecision {
  return {
    allowed,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    reset,
    retryAfter: Math.max(1, Math.ceil((reset - now) / 1000)),
  };
}

/** Reads a positive integer from the environment, ignoring invalid values. */
export function positiveIntFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

const WINDOW_SCRIPT = `
local used = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {used, ttl}
`;

/**
 * Counts one request for `id` in the given scope. The first request starts the
 * window, so a steady user is not kept in a permanently full bucket.
 */
export async function consumeWindow(
  scope: string,
  id: string,
  limit: number,
  windowSeconds: number
): Promise<UsageDecision> {
  const now = Date.now();
  const safeLimit = Math.max(1, Math.floor(limit));
  const seconds = Math.max(1, Math.floor(windowSeconds));
  const key = `lexio:usage:${scope}:${bounded(id)}`;

  const store = redisClient();
  if (store) {
    try {
      const result = (await store.eval(WINDOW_SCRIPT, [key], [seconds])) as [number, number];
      const used = Number(result[0]);
      const ttl = Number(result[1]);
      const reset = now + Math.max(1, ttl) * 1000;
      return decision(used <= safeLimit, safeLimit, used, reset, now);
    } catch (error) {
      console.error("[lexio] usage limit store unavailable, using memory:", error);
    }
  }

  let entry = memory.get(key);
  if (!entry || entry.reset <= now) {
    entry = { used: 0, reset: now + seconds * 1000 };
    memory.set(key, entry);
    if (memory.size > MEMORY_LIMIT) sweep(now);
  }
  entry.used += 1;
  return decision(entry.used <= safeLimit, safeLimit, entry.used, entry.reset, now);
}

const DAILY_SCRIPT = `
local used = tonumber(redis.call('GET', KEYS[1]) or '0')
local amount = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
if used + amount > limit then
  local ttl = redis.call('TTL', KEYS[1])
  if ttl < 0 then
    redis.call('EXPIREAT', KEYS[1], ARGV[3])
    ttl = redis.call('TTL', KEYS[1])
  end
  return {0, used, ttl}
end
local next = redis.call('INCRBY', KEYS[1], amount)
redis.call('EXPIREAT', KEYS[1], ARGV[3])
local ttl = redis.call('TTL', KEYS[1])
return {1, next, ttl}
`;

function nextUtcMidnight(now: number) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

/**
 * Reserves `amount` units from a daily budget. A rejected reservation does not
 * consume anything, so the counter stays usable once the day rolls over.
 */
export async function reserveDaily(
  scope: string,
  amount: number,
  limit: number,
  now = Date.now()
): Promise<UsageDecision> {
  const safeAmount = Math.max(0, Math.floor(amount));
  const safeLimit = Math.max(0, Math.floor(limit));
  const reset = nextUtcMidnight(now);
  const day = new Date(now).toISOString().slice(0, 10);
  const key = `lexio:budget:${scope}:${day}`;

  const store = redisClient();
  if (store) {
    try {
      const result = (await store.eval(DAILY_SCRIPT, [key], [
        safeAmount,
        safeLimit,
        Math.floor(reset / 1000),
      ])) as [number, number, number];
      const allowed = Number(result[0]) === 1;
      const used = Number(result[1]);
      const ttl = Number(result[2]);
      const resetAt = ttl > 0 ? now + ttl * 1000 : reset;
      return decision(allowed, safeLimit, used, resetAt, now);
    } catch (error) {
      console.error("[lexio] usage budget store unavailable, using memory:", error);
    }
  }

  let entry = memory.get(key);
  if (!entry || entry.reset <= now) {
    entry = { used: 0, reset };
    memory.set(key, entry);
    if (memory.size > MEMORY_LIMIT) sweep(now);
  }

  const allowed = entry.used + safeAmount <= safeLimit;
  if (allowed) entry.used += safeAmount;
  return decision(allowed, safeLimit, entry.used, entry.reset, now);
}

/** Headers mirrored on responses so clients can back off before a 429. */
export function quotaHeaders(value: UsageDecision): Record<string, string> {
  return {
    "X-Quota-Limit": String(value.limit),
    "X-Quota-Remaining": String(value.remaining),
    "X-Quota-Reset": String(Math.ceil(value.reset / 1000)),
  };
}

/** Standard 429 body for a rejected window or daily budget. */
export function quotaRejected(error: string, value: UsageDecision) {
  return Response.json(
    { error, retryAfter: value.retryAfter },
    {
      status: 429,
      headers: {
        ...quotaHeaders(value),
        "Retry-After": String(value.retryAfter),
        "Cache-Control": "no-store",
      },
    }
  );
}
