import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  unauthorized: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
}));

const wordMocks = vi.hoisted(() => ({
  getWordById: vi.fn(),
  updateWord: vi.fn(),
  deleteWord: vi.fn(),
}));

const userWordMocks = vi.hoisted(() => ({
  findUserWord: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => authMocks);
vi.mock("@/lib/server-words", () => wordMocks);
vi.mock("@/lib/user-words", () => userWordMocks);

import { PATCH } from "@/app/api/words/[id]/route";

const user = {
  id: "user-1",
  email: "learner@example.com",
  name: "Learner",
  role: "user" as const,
};

const storedWord = {
  id: "word-1",
  word: "resilient",
  meaning: "kiên cường",
  level: "B1",
};

function patchRequest(body: unknown) {
  return new Request("http://localhost/api/words/word-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  authMocks.getAuthUser.mockReset();
  wordMocks.updateWord.mockReset();
  userWordMocks.findUserWord.mockReset();

  authMocks.getAuthUser.mockResolvedValue(user);
  userWordMocks.findUserWord.mockResolvedValue(storedWord);
  wordMocks.updateWord.mockResolvedValue({ ...storedWord, word: "resilient" });
});

describe("PATCH /api/words/[id]", () => {
  it("passes only whitelisted fields to the store", async () => {
    const response = await PATCH(
      patchRequest({
        id: "hijacked",
        userId: "another-account",
        source: "seed",
        createdAt: "1999-01-01T00:00:00.000Z",
        personal: true,
        meaningEn: "cache override",
        word: "resilient",
        level: "B2",
      }),
      { params: Promise.resolve({ id: "word-1" }) }
    );

    expect(response.status).toBe(200);
    expect(wordMocks.updateWord).toHaveBeenCalledWith(
      "word-1",
      { word: "resilient", level: "B2" },
      "user-1"
    );
  });

  it("rejects invalid field values before touching the store", async () => {
    const response = await PATCH(patchRequest({ word: "resilient", level: "Z9" }), {
      params: Promise.resolve({ id: "word-1" }),
    });

    expect(response.status).toBe(400);
    expect(wordMocks.updateWord).not.toHaveBeenCalled();
  });
});
