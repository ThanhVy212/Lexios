import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The API client keeps a per-tab memory cache so navigating back to a screen
 * does not refetch everything. These tests pin the three behaviours that make
 * that safe: repeat reads reuse the snapshot, random draws never do, and a
 * write drops the affected snapshots.
 */

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

async function freshApi() {
  vi.resetModules();
  return import("@/lib/api");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api memory cache", () => {
  it("serves a repeated word listing without a second request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json({
        words: [{ id: "alpha", word: "alpha" }],
        total: 1,
        page: 1,
        limit: 24,
        hasMore: false,
        source: "mongodb",
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = await freshApi();

    await api.fetchWords({ level: "A1", page: 1 });
    await api.fetchWords({ level: "A1", page: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("serves stats from memory until a word write invalidates them", async () => {
    const stats = {
      total: 8012,
      systemTotal: 8012,
      personalTotal: 0,
      byLevel: {},
      byTopic: {},
      byType: {},
      bySource: {},
      withImages: 0,
      withExamples: 0,
      withTranslations: 0,
      dbConfigured: true,
    };
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/stats")) return Promise.resolve(json(stats));
      return Promise.resolve(json({ ok: true }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const api = await freshApi();

    await api.fetchWordStats();
    await api.fetchWordStats();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await api.deleteWord("alpha");
    await api.fetchWordStats();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not cache a random draw, so game rounds get new words", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        json({
          words: [{ id: "alpha", word: "alpha" }],
          total: 1,
          page: 1,
          limit: 40,
          hasMore: false,
          source: "mongodb",
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = await freshApi();

    await api.fetchWords({ random: true, count: 40 });
    await api.fetchWords({ random: true, count: 40 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
