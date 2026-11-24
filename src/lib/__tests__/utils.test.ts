import { describe, expect, it } from "vitest";
import { isAnswerCorrect, normalizeAnswer, percent, slugify } from "@/lib/utils";

describe("normalizeAnswer", () => {
  it("trims, lowercases, and removes punctuation spacing", () => {
    expect(normalizeAnswer("  Hello, World! ")).toBe("helloworld");
  });

  it("normalizes typographic apostrophes", () => {
    expect(normalizeAnswer("don’t")).toBe("don't");
  });
});

describe("isAnswerCorrect", () => {
  it("accepts answers that differ only by case and punctuation", () => {
    expect(isAnswerCorrect("Apple", " apple. ")).toBe(true);
  });

  it("rejects genuinely different answers", () => {
    expect(isAnswerCorrect("apple", "orange")).toBe(false);
  });
});

describe("slugify", () => {
  it("removes Vietnamese diacritics and collapses separators", () => {
    expect(slugify("Học từ vựng!")).toBe("hoc-tu-vung");
  });
});

describe("percent", () => {
  it("returns zero when the total is zero", () => {
    expect(percent(5, 0)).toBe(0);
  });

  it("rounds to the nearest whole percent", () => {
    expect(percent(1, 3)).toBe(33);
  });
});
