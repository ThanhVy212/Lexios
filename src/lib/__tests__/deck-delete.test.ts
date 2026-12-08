import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findOne: vi.fn(),
  find: vi.fn(),
  deleteOne: vi.fn(),
  findUserWords: vi.fn(),
  deletePersonalWords: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  connectDB: vi.fn().mockResolvedValue({}),
  isDbConfigured: () => true,
}));

vi.mock("@/lib/models/UserDeck", () => ({
  UserDeckModel: {
    findOne: mocks.findOne,
    find: mocks.find,
    deleteOne: mocks.deleteOne,
  },
}));

vi.mock("@/lib/models/Word", () => ({ WordModel: {} }));

vi.mock("@/lib/user-words", () => ({
  ensureUserWordsCollection: vi.fn(),
  findUserWords: mocks.findUserWords,
  insertUserWord: vi.fn(),
  isValidUserId: () => true,
}));

vi.mock("@/lib/server-words", () => ({
  deletePersonalWords: mocks.deletePersonalWords,
}));

import { deleteUserDeck } from "@/lib/deck-store";

function lean<T>(value: T) {
  return { lean: () => Promise.resolve(value) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findOne.mockReturnValue(lean({ wordIds: ["dict-1", "p-keep", "p-orphan"] }));
  mocks.findUserWords.mockResolvedValue([{ id: "p-keep" }, { id: "p-orphan" }]);
  mocks.find.mockReturnValue(lean([{ wordIds: ["p-keep"] }]));
  mocks.deleteOne.mockResolvedValue({ deletedCount: 1 });
});

describe("deleteUserDeck", () => {
  it("removes the personal words that no other deck still uses", async () => {
    const deleted = await deleteUserDeck("user-1", "deck-1");

    expect(deleted).toBe(true);
    expect(mocks.deletePersonalWords).toHaveBeenCalledWith("user-1", ["p-orphan"]);
    expect(mocks.deleteOne).toHaveBeenCalledWith({ userId: "user-1", id: "deck-1" });
  });

  it("keeps a personal word that another deck still references", async () => {
    mocks.findUserWords.mockResolvedValue([{ id: "p-keep" }]);
    mocks.find.mockReturnValue(lean([{ wordIds: ["p-keep"] }]));

    await deleteUserDeck("user-1", "deck-1");

    expect(mocks.deletePersonalWords).not.toHaveBeenCalled();
    expect(mocks.deleteOne).toHaveBeenCalled();
  });

  it("ignores dictionary ids and only looks at the account's own words", async () => {
    mocks.findUserWords.mockResolvedValue([]);

    await deleteUserDeck("user-1", "deck-1");

    expect(mocks.findUserWords).toHaveBeenCalledWith("user-1", [
      "dict-1",
      "p-keep",
      "p-orphan",
    ]);
    expect(mocks.deletePersonalWords).not.toHaveBeenCalled();
  });

  it("does nothing when the deck does not exist", async () => {
    mocks.findOne.mockReturnValue(lean(null));

    const deleted = await deleteUserDeck("user-1", "missing");

    expect(deleted).toBe(false);
    expect(mocks.deletePersonalWords).not.toHaveBeenCalled();
    expect(mocks.deleteOne).not.toHaveBeenCalled();
  });
});
