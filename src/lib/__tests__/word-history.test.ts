import { describe, expect, it } from "vitest";
import type { Word } from "@/lib/types";
import {
  changedWordFields,
  describeWordChanges,
  restorableSnapshot,
  wordSnapshot,
} from "@/lib/word-history";

const base = {
  id: "apple",
  word: "apple",
  meaning: "quả táo",
  level: "A1",
  topic: "food",
  source: "manual",
  createdAt: "2026-01-01T00:00:00.000Z",
} as Partial<Word>;

describe("wordSnapshot", () => {
  it("keeps content fields and drops ownership markers", () => {
    const snapshot = wordSnapshot({
      ...base,
      synonyms: ["pome"],
      personal: true,
      userId: "owner-1",
    } as Partial<Word>);

    expect(snapshot).toMatchObject({
      id: "apple",
      word: "apple",
      meaning: "quả táo",
      synonyms: ["pome"],
    });
    expect(snapshot).not.toHaveProperty("personal");
    expect(snapshot).not.toHaveProperty("userId");
  });

  it("omits fields that are undefined", () => {
    const snapshot = wordSnapshot({ ...base, imageUrl: undefined });
    expect(snapshot).not.toHaveProperty("imageUrl");
  });

  it("returns null for a missing word", () => {
    expect(wordSnapshot(null)).toBeNull();
    expect(wordSnapshot(undefined)).toBeNull();
  });
});

describe("changedWordFields", () => {
  it("reports scalars and arrays that actually differ", () => {
    const before = { ...base, synonyms: ["pome"] };
    const after: Partial<Word> = { ...base, level: "A2", synonyms: ["pome", "fruit"] };
    expect(changedWordFields(before, after)).toEqual(["level", "synonyms"]);
  });

  it("ignores arrays with the same contents", () => {
    const before = { ...base, synonyms: ["pome"] };
    const after = { ...base, synonyms: ["pome"] };
    expect(changedWordFields(before, after)).toEqual([]);
  });
});

describe("describeWordChanges", () => {
  it("labels creates and deletes", () => {
    expect(describeWordChanges(null, base, ["id"])).toBe("created");
    expect(describeWordChanges(base, null, ["id"])).toBe("deleted");
  });

  it("returns a no-op label when nothing changed", () => {
    expect(describeWordChanges(base, base, [])).toBe("no changes");
  });

  it("summarizes the first changes and counts the rest", () => {
    const after: Partial<Word> = {
      ...base,
      level: "A2",
      topic: "drink",
      meaning: "táo",
    };
    const summary = describeWordChanges(base, after, [
      "level",
      "topic",
      "meaning",
      "word",
    ]);
    expect(summary).toContain("level: A1 → A2");
    expect(summary).toContain("+1 more");
  });
});

describe("restorableSnapshot", () => {
  it("keeps editable content but not identity or system columns", () => {
    const clean = restorableSnapshot({
      ...base,
      example: "An apple a day.",
      personal: true,
      userId: "owner-1",
    } as Partial<Word>);

    expect(clean).toMatchObject({
      word: "apple",
      meaning: "quả táo",
      example: "An apple a day.",
    });
    expect(clean).not.toHaveProperty("id");
    expect(clean).not.toHaveProperty("source");
    expect(clean).not.toHaveProperty("createdAt");
    expect(clean).not.toHaveProperty("personal");
    expect(clean).not.toHaveProperty("userId");
  });

  it("returns null when there is no snapshot", () => {
    expect(restorableSnapshot(null)).toBeNull();
  });
});
