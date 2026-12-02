import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/tts/route";

const fetchMock = vi.fn(
  async () =>
    new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "content-type": "audio/mpeg" },
    })
);

function request(text: string, ip: string) {
  return new NextRequest(`http://localhost/api/tts?text=${encodeURIComponent(text)}`, {
    headers: { "x-forwarded-for": ip },
  });
}

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("TRUST_PROXY_HEADERS", "true");
  vi.stubEnv("TTS_IP_PER_MINUTE", "100");
  vi.stubEnv("TTS_DAILY_CHAR_BUDGET", "100000");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/tts quotas", () => {
  it("blocks the second request from the same IP when the window is 1", async () => {
    vi.stubEnv("TTS_IP_PER_MINUTE", "1");

    const first = await GET(request("window probe one", "203.0.113.10"));
    const second = await GET(request("window probe two", "203.0.113.10"));

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    await expect(second.json()).resolves.toMatchObject({ error: "tts_rate_limited" });
  });

  it("rejects an uncached clip once the daily character budget is exhausted", async () => {
    vi.stubEnv("TTS_DAILY_CHAR_BUDGET", "5");

    const response = await GET(request("too long for budget", "203.0.113.11"));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({
      error: "tts_daily_budget_exceeded",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serves a cached clip without spending the budget again", async () => {
    const response = await GET(request("cached clip probe", "203.0.113.12"));
    const cached = await GET(request("cached clip probe", "203.0.113.12"));

    expect(response.status).toBe(200);
    expect(cached.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
