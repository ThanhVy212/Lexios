import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeWindow,
  positiveIntFromEnv,
  reserveDaily,
} from "@/lib/usage-limit";

beforeEach(() => {
  // Force the in-memory fallback so tests never touch a real Redis instance.
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("consumeWindow", () => {
  it("allows exactly the configured number of requests", async () => {
    const scope = randomUUID();

    const first = await consumeWindow(scope, "ip-1", 2, 60);
    const second = await consumeWindow(scope, "ip-1", 2, 60);
    const third = await consumeWindow(scope, "ip-1", 2, 60);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.used).toBe(3);
    expect(third.remaining).toBe(0);
    expect(third.retryAfter).toBeGreaterThan(0);
  });

  it("keeps a separate bucket per identifier", async () => {
    const scope = randomUUID();

    await consumeWindow(scope, "ip-1", 1, 60);

    const other = await consumeWindow(scope, "ip-2", 1, 60);
    expect(other.allowed).toBe(true);
  });
});

describe("reserveDaily", () => {
  it("reserves only while the budget lasts", async () => {
    const scope = randomUUID();

    const first = await reserveDaily(scope, 6, 10);
    const second = await reserveDaily(scope, 6, 10);
    const third = await reserveDaily(scope, 4, 10);

    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(4);
    expect(second.allowed).toBe(false);
    expect(second.used).toBe(6);
    expect(third.allowed).toBe(true);
    expect(third.remaining).toBe(0);
  });

  it("does not consume anything when a reservation is rejected", async () => {
    const scope = randomUUID();

    await reserveDaily(scope, 10, 10);
    const rejected = await reserveDaily(scope, 1, 10);

    expect(rejected.allowed).toBe(false);
    expect(rejected.used).toBe(10);
    expect(rejected.remaining).toBe(0);
  });

  it("treats a zero reservation as a free read", async () => {
    const scope = randomUUID();

    const result = await reserveDaily(scope, 0, 10);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(10);
  });
});

describe("positiveIntFromEnv", () => {
  it("reads a valid value", () => {
    vi.stubEnv("LEXIO_TEST_LIMIT", "42");
    expect(positiveIntFromEnv("LEXIO_TEST_LIMIT", 10)).toBe(42);
  });

  it("falls back for missing or invalid values", () => {
    vi.stubEnv("LEXIO_TEST_LIMIT", "not-a-number");
    expect(positiveIntFromEnv("LEXIO_TEST_LIMIT", 10)).toBe(10);
    vi.stubEnv("LEXIO_TEST_LIMIT", "-3");
    expect(positiveIntFromEnv("LEXIO_TEST_LIMIT", 10)).toBe(10);
  });
});
