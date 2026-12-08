import { describe, expect, it } from "vitest";
import {
  formatSpellingAnswer,
  isAnswerCorrect,
  normalizeAnswer,
  percent,
  sanitizeSpellingInput,
  slugify,
  spellingLength,
  spellingTokens,
} from "@/lib/utils";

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

  it("ignores the separators the spelling grid inserts", () => {
    expect(isAnswerCorrect("generationgap", "generation gap")).toBe(true);
    expect(isAnswerCorrect("wellbeing", "well-being")).toBe(true);
    expect(isAnswerCorrect("dont", "don't")).toBe(true);
    expect(isAnswerCorrect("rocknroll", "rock 'n' roll")).toBe(true);
  });
});

describe("spelling helpers", () => {
  it("marks letters as fillable and spaces as fixed separators", () => {
    const tokens = spellingTokens("generation gap");
    expect(tokens.filter((token) => token.fill)).toHaveLength(13);
    expect(tokens.some((token) => !token.fill && /\s/.test(token.char))).toBe(true);
    expect(spellingLength("generation gap")).toBe(13);
  });

  it("keeps hyphens and apostrophes out of the fillable count", () => {
    expect(spellingLength("well-being")).toBe(9);
    expect(spellingLength("don't")).toBe(4);
    expect(spellingTokens("don't").map((token) => token.char).join("")).toBe("don't");
  });

  it("strips separators from a typed answer", () => {
    expect(sanitizeSpellingInput(" Well-Being! ")).toBe("WellBeing");
    expect(sanitizeSpellingInput("generation gap")).toBe("generationgap");
  });

  it("puts the expected separators back into a typed answer for display", () => {
    expect(formatSpellingAnswer("asteeplearningc", "a steep learning curve")).toBe(
      "a steep learning c"
    );
    expect(formatSpellingAnswer("generationgap", "generation gap")).toBe("generation gap");
    expect(formatSpellingAnswer("wellbeing", "well-being")).toBe("well-being");
    expect(formatSpellingAnswer("dont", "don't")).toBe("don't");
    expect(formatSpellingAnswer("rocknroll", "rock 'n' roll")).toBe("rock 'n' roll");
  });

  it("does not leave a trailing separator on a half-finished answer", () => {
    expect(formatSpellingAnswer("a", "a steep learning curve")).toBe("a");
    expect(formatSpellingAnswer("ast", "a steep learning curve")).toBe("a st");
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
