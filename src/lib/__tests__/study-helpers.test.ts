import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Word } from "@/lib/types";
import { clearLearnSession, loadLearnSession, saveLearnSession } from "@/lib/learn-session";
import { clearSearchHistory, loadSearchHistory, pushSearchHistory } from "@/lib/search-history";
import { readWordNotes, writeWordNote } from "@/lib/word-notes";

/** Minimal `localStorage` so the device-only helpers can run under Node. */
class MemoryStorage {
  private data = new Map<string, string>();

  getItem(key: string) {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }

  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }

  removeItem(key: string) {
    this.data.delete(key);
  }

  clear() {
    this.data.clear();
  }
}

const storage = new MemoryStorage();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", {
    localStorage: storage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const word = {
  id: "word-1",
  word: "apple",
  meaning: "quả táo",
  level: "A1",
  topic: "food",
} as Word;

describe("search history", () => {
  it("keeps the newest query first and dedupes ignoring case", () => {
    pushSearchHistory("apple");
    pushSearchHistory("pear");
    pushSearchHistory("APPLE");
    expect(loadSearchHistory()).toEqual(["APPLE", "pear"]);
  });

  it("trims empty queries and caps the list", () => {
    pushSearchHistory("   ");
    for (let i = 0; i < 8; i += 1) pushSearchHistory(`q${i}`);
    expect(loadSearchHistory()).toHaveLength(6);
    expect(loadSearchHistory()[0]).toBe("q7");
  });

  it("clears the stored history", () => {
    pushSearchHistory("apple");
    clearSearchHistory();
    expect(loadSearchHistory()).toEqual([]);
  });
});

describe("word notes", () => {
  it("stores notes per account and removes blank ones", () => {
    writeWordNote("user-1", "word-1", "  táo = apple  ");
    expect(readWordNotes("user-1")).toEqual({ "word-1": "táo = apple" });

    writeWordNote("user-1", "word-1", "   ");
    expect(readWordNotes("user-1")).toEqual({});
  });

  it("never leaks one account's notes into another", () => {
    writeWordNote("user-1", "word-1", "mine");
    expect(readWordNotes("user-2")).toEqual({});
    expect(readWordNotes("")).toEqual({});
  });
});

describe("learn session", () => {
  const snapshot = {
    words: [word],
    originalWords: [word],
    index: 7,
    stage: "back" as const,
    reviewRound: 1,
    score: { correct: 2, wrong: 1 },
    userAnswers: {},
    misspelled: [],
    activeDeckTitle: "Deck",
    elapsedMs: 90_000,
  };

  it("round-trips a session and clamps an out-of-range index", () => {
    saveLearnSession("user-1", snapshot);
    const saved = loadLearnSession("user-1");
    expect(saved).toMatchObject({
      index: 0,
      stage: "back",
      score: { correct: 2, wrong: 1 },
      activeDeckTitle: "Deck",
      elapsedMs: 90_000,
    });
  });

  it("drops snapshots that are empty or older than a week", () => {
    saveLearnSession("user-1", { ...snapshot, words: [], originalWords: [] });
    expect(loadLearnSession("user-1")).toBeNull();

    saveLearnSession("user-1", snapshot);
    const weekLater = Date.now() + 8 * 24 * 60 * 60 * 1000;
    vi.spyOn(Date, "now").mockReturnValue(weekLater);
    expect(loadLearnSession("user-1")).toBeNull();
    vi.restoreAllMocks();
  });

  it("clears one account without touching another", () => {
    saveLearnSession("user-1", snapshot);
    saveLearnSession("user-2", snapshot);
    clearLearnSession("user-1");
    expect(loadLearnSession("user-1")).toBeNull();
    expect(loadLearnSession("user-2")).not.toBeNull();
  });
});
