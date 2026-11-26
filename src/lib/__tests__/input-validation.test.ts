import { describe, expect, it } from "vitest";
import { parseDeckCreate, parseDeckPatch, parseDeckWordIds } from "@/lib/deck-input";
import { parseReportCreate, parseReportPatch } from "@/lib/report-input";
import { clampInteger, readUrl } from "@/lib/validation";
import { parseWordCreate, parseWordPatch, parseWordStorePatch } from "@/lib/word-input";

describe("word input whitelist", () => {
  it("rejects missing or wrongly typed core fields", () => {
    expect(() => parseWordCreate({ word: "hello" })).toThrow(/meaning is required/);
    expect(() => parseWordCreate({ word: 12, meaning: "xin chào" })).toThrow(/word must be a string/);
    expect(() => parseWordCreate(null)).toThrow(/JSON object/);
  });

  it("rejects invalid enums and unsafe URLs", () => {
    expect(() =>
      parseWordCreate({ word: "hello", meaning: "xin chào", level: "Z9" })
    ).toThrow(/level must be one of/);
    expect(() =>
      parseWordCreate({
        word: "hello",
        meaning: "xin chào",
        imageUrl: "javascript:alert(1)",
      })
    ).toThrow(/http or https/);
  });

  it("drops ownership and system fields on a public patch", () => {
    const patch = parseWordPatch({
      id: "hijacked",
      _id: "mongo-id",
      userId: "another-account",
      source: "seed",
      createdAt: "1999-01-01T00:00:00.000Z",
      personal: true,
      meaningEn: "cached override",
      meaningZh: "cached override",
      arbitraryKey: "ignored",
      word: "resilient",
      level: "B2",
    });

    expect(patch).toEqual({ word: "resilient", level: "B2" });
  });

  it("lets the internal store keep cache clears without opening ownership fields", () => {
    const patch = parseWordStorePatch({
      id: "hijacked",
      userId: "another-account",
      source: "seed",
      meaning: "nghĩa mới",
      meaningEn: "",
      meaningZh: "",
    });

    expect(patch).toEqual({ meaning: "nghĩa mới", meaningEn: "", meaningZh: "" });
  });

  it("trims and de-duplicates list fields", () => {
    const patch = parseWordPatch({
      word: "resilient",
      synonyms: [" tough ", "tough", "", "strong"],
    });

    expect(patch.synonyms).toEqual(["tough", "strong"]);
  });
});

describe("deck input whitelist", () => {
  it("requires a name and validates ids and colours", () => {
    expect(() => parseDeckCreate({})).toThrow(/name is required/);
    expect(() => parseDeckCreate({ name: "My deck", color: "red" })).toThrow(/color/);
    expect(() => parseDeckCreate({ name: "My deck", wordIds: ["../etc/passwd"] })).toThrow(
      /invalid id/
    );
  });

  it("drops ownership fields and accepts valid fields", () => {
    const patch = parseDeckPatch({
      id: "deck_hijacked",
      userId: "another-account",
      name: "  Travel  ",
      description: "  Words for the trip  ",
      tags: ["travel", "travel", "a1"],
      color: "#6C4CF1",
    });

    expect(patch).toEqual({
      name: "Travel",
      description: "Words for the trip",
      tags: ["travel", "a1"],
      color: "#6C4CF1",
    });
  });

  it("requires a non-empty word id list for deck word changes", () => {
    expect(() => parseDeckWordIds([])).toThrow(/wordIds array required/);
    expect(() => parseDeckWordIds("word-one")).toThrow(/array of strings/);
    expect(parseDeckWordIds(["word-one", "word-one"])).toEqual(["word-one"]);
  });
});

describe("report input whitelist", () => {
  it("accepts a valid public report and rejects invalid enums or types", () => {
    expect(
      parseReportCreate({
        wordId: "resilient",
        word: "resilient",
        reason: "typo",
        description: "  missing accent  ",
      })
    ).toEqual({
      wordId: "resilient",
      word: "resilient",
      reason: "typo",
      description: "missing accent",
    });

    expect(() =>
      parseReportCreate({ wordId: "resilient", word: "resilient", reason: "not-a-reason" })
    ).toThrow(/reason must be one of/);
    expect(() =>
      parseReportCreate({ wordId: {}, word: "resilient", reason: "typo" })
    ).toThrow(/wordId must be a string/);
  });

  it("validates admin report patches", () => {
    expect(parseReportPatch({ status: "resolved", adminNote: " fixed " })).toEqual({
      status: "resolved",
      adminNote: "fixed",
    });
    expect(() => parseReportPatch({ status: "deleted" })).toThrow(/status must be one of/);
    expect(() => parseReportPatch({})).toThrow(/No editable report fields/);
  });
});

describe("query validation helpers", () => {
  it("falls back instead of producing NaN for paging", () => {
    expect(clampInteger("abc", 1, 1, 100)).toBe(1);
    expect(clampInteger("", 20, 1, 100)).toBe(20);
    expect(clampInteger("-5", 20, 1, 100)).toBe(1);
    expect(clampInteger("500", 20, 1, 100)).toBe(100);
    expect(clampInteger(Number.NaN, 7, 1, 100)).toBe(7);
  });

  it("allows only http(s) URLs or local paths", () => {
    expect(readUrl("https://example.com/a.png", "imageUrl")).toBe(
      "https://example.com/a.png"
    );
    expect(readUrl("/assets/icon.svg", "imageUrl")).toBe("/assets/icon.svg");
    expect(() => readUrl("//evil.example/a.png", "imageUrl")).toThrow(/stay on this site/);
    expect(() => readUrl("data:image/svg+xml,<svg/>", "imageUrl")).toThrow(/http or https/);
  });
});
