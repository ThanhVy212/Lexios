import { describe, expect, it } from "vitest";
import { readCorrect, readHour, readMutationId, readWordId, readWordMeta } from "@/app/api/progress/body";

describe("readWordId", () => {
  it("accepts dictionary-style ids", () => {
    expect(readWordId({ wordId: "a-blessing-in-disguise" })).toBe("a-blessing-in-disguise");
    expect(readWordId({ wordId: "  word_1  " })).toBe("word_1");
  });

  it("rejects values that are not id-shaped", () => {
    expect(readWordId({ wordId: "" })).toBe("");
    expect(readWordId({ wordId: "two words" })).toBe("");
    expect(readWordId({ wordId: "../etc/passwd" })).toBe("");
    expect(readWordId({ wordId: 42 })).toBe("");
    expect(readWordId(null)).toBe("");
  });

  it("rejects ids longer than the pattern allows", () => {
    expect(readWordId({ wordId: "a".repeat(81) })).toBe("");
  });
});

describe("readWordMeta", () => {
  it("keeps known levels and trims the text fields", () => {
    expect(
      readWordMeta({ level: "B2", topic: "  travel  ", word: "  journey  " })
    ).toEqual({ level: "B2", topic: "travel", word: "journey" });
  });

  it("drops unknown levels instead of storing them", () => {
    expect(readWordMeta({ level: "Z9", topic: "travel" })).toEqual({ topic: "travel" });
    expect(readWordMeta({ level: "a1" })).toEqual({});
  });

  it("bounds topic and word length", () => {
    const meta = readWordMeta({ topic: "t".repeat(200), word: "w".repeat(300) });

    expect(meta.topic).toHaveLength(80);
    expect(meta.word).toHaveLength(160);
  });

  it("returns an empty object for missing metadata", () => {
    expect(readWordMeta(null)).toEqual({});
    expect(readWordMeta({})).toEqual({});
  });
});

describe("readCorrect and readHour", () => {
  it("only treats the boolean true as a correct answer", () => {
    expect(readCorrect({ correct: true })).toBe(true);
    expect(readCorrect({ correct: "true" })).toBe(false);
    expect(readCorrect(null)).toBe(false);
  });

  it("accepts a local hour inside 0–23", () => {
    expect(readHour({ hour: 5 })).toBe(5);
    expect(readHour({ hour: 23.9 })).toBe(23);
    expect(readHour({ hour: 24 })).toBeUndefined();
    expect(readHour({ hour: -1 })).toBeUndefined();
    expect(readHour({ hour: "5" })).toBe(5);
    expect(readHour(null)).toBeUndefined();
  });
});

describe("readMutationId", () => {
  it("keeps uuid-shaped ids used by the offline queue", () => {
    const id = "3f0c6a9e-7d1b-4a55-9b2e-6a0f9f8b1c2d";
    expect(readMutationId({ mutationId: id })).toBe(id);
    expect(readMutationId({ mutationId: "  abcdef12  " })).toBe("abcdef12");
  });

  it("drops malformed or missing ids", () => {
    expect(readMutationId({ mutationId: "short" })).toBe("");
    expect(readMutationId({ mutationId: "two words" })).toBe("");
    expect(readMutationId({ mutationId: 42 })).toBe("");
    expect(readMutationId(null)).toBe("");
  });
});
