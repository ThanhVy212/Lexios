import { beforeEach, describe, expect, it, vi } from "vitest";

const usage = vi.hoisted(() => ({
  consumeWindow: vi.fn(),
  reserveDaily: vi.fn(),
  positiveIntFromEnv: vi.fn((_name: string, fallback: number) => fallback),
  quotaRejected: vi.fn((error: string, value: { retryAfter: number }) =>
    Response.json({ error, retryAfter: value.retryAfter }, { status: 429 })
  ),
  quotaHeaders: vi.fn(() => ({})),
}));

const state = vi.hoisted(() => ({ docs: [] as Array<Record<string, unknown>> }));

vi.mock("@/lib/usage-limit", () => usage);
vi.mock("@/lib/db", () => ({
  isDbConfigured: () => true,
  connectDB: async () => ({}),
}));
vi.mock("@/lib/auth/session", () => ({
  getAuthUser: async () => null,
}));
vi.mock("@/lib/models/Word", () => ({
  WordModel: {
    find: () => ({ lean: async () => state.docs }),
    bulkWrite: vi.fn(),
  },
}));
vi.mock("@/lib/user-words", () => ({
  findUserWords: async () => [],
  bulkWriteUserWords: vi.fn(),
}));
vi.mock("@/lib/dictionary", () => ({
  isDictionaryWord: () => false,
  dictionaryDefinitions: async () => ({}),
}));
vi.mock("@/lib/translate", () => ({
  MAX_TRANSLATE_CHARS: 800,
  translateMany: vi.fn(async () => []),
}));

import { POST } from "@/app/api/words/localize/route";
import { translateMany } from "@/lib/translate";

const translateMock = vi.mocked(translateMany);

function decision(allowed: boolean) {
  return {
    allowed,
    limit: 10,
    used: allowed ? 0 : 10,
    remaining: allowed ? 10 : 0,
    reset: Date.now() + 60_000,
    retryAfter: 60,
  };
}

function request(body: unknown) {
  return new Request("http://localhost/api/words/localize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  state.docs = [];
  usage.consumeWindow.mockReset().mockResolvedValue(decision(true));
  usage.reserveDaily.mockReset().mockResolvedValue(decision(true));
  usage.quotaRejected.mockClear();
  translateMock.mockReset().mockResolvedValue([]);
});

describe("POST /api/words/localize quotas", () => {
  it("rejects when the per-IP window is exhausted", async () => {
    usage.consumeWindow.mockResolvedValueOnce(decision(false));

    const response = await POST(request({ ids: ["word-1"], target: "zh" }));

    expect(response.status).toBe(429);
    expect(usage.consumeWindow).toHaveBeenCalledWith(
      "localize:ip",
      expect.any(String),
      20,
      60
    );
    expect(usage.reserveDaily).not.toHaveBeenCalled();
  });

  it("returns cached meanings without translating when the daily budget is exhausted", async () => {
    state.docs = [{ id: "word-1", word: "hello", meaning: "xin chào" }];
    usage.reserveDaily.mockResolvedValueOnce(decision(false));

    const response = await POST(request({ ids: ["word-1"], target: "zh" }));
    const body = (await response.json()) as {
      meanings?: Record<string, string>;
      budgetExceeded?: boolean;
    };

    expect(response.status).toBe(200);
    expect(body.budgetExceeded).toBe(true);
    expect(body.meanings).toEqual({});
    expect(translateMock).not.toHaveBeenCalled();
    expect(usage.reserveDaily).toHaveBeenCalledWith(
      "translate:chars",
      "xin chào".length,
      500_000
    );
  });

  it("caches a translated meaning when the budget allows it", async () => {
    state.docs = [{ id: "word-1", word: "hello", meaning: "xin chào" }];
    translateMock.mockResolvedValueOnce(["- xin chào"]);

    const response = await POST(request({ ids: ["word-1"], target: "zh" }));
    const body = (await response.json()) as { meanings?: Record<string, string> };

    expect(response.status).toBe(200);
    expect(body.meanings).toEqual({ "word-1": "- xin chào" });
    expect(translateMock).toHaveBeenCalledWith(["xin chào"], "zh", "vi");
  });
});
