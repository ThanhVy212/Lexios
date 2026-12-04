import { describe, expect, it } from "vitest";
import { filterReviewStep, reviewDirection, reviewRounds, reviewStep } from "@/lib/schedule";
import type { WordProgress } from "@/lib/types";

const NOW = new Date("2026-01-10T12:00:00.000Z");

function record(
  wordId: string,
  step: number,
  dueOffsetMinutes: number,
  overrides: Partial<WordProgress> = {}
): WordProgress {
  return {
    wordId,
    step,
    mastered: false,
    learnedAt: "2026-01-01T00:00:00.000Z",
    lastReviewedAt: "2026-01-01T00:00:00.000Z",
    nextReviewAt: new Date(NOW.getTime() + dueOffsetMinutes * 60_000).toISOString(),
    timesCorrect: 0,
    timesWrong: 0,
    lastResult: "correct",
    ...overrides,
  };
}

describe("reviewStep", () => {
  it("clamps unexpected stored steps into the five milestones", () => {
    expect(reviewStep({ step: 0 })).toBe(1);
    expect(reviewStep({ step: 9 })).toBe(5);
  });
});

describe("reviewDirection", () => {
  it("always uses listen-and-choose at round 1", () => {
    expect(reviewDirection(1)).toBe("listen");
    expect(reviewDirection(0)).toBe("listen");
  });

  it("uses one of the two recall directions at rounds 2 and 3", () => {
    expect(reviewDirection(2, () => 0.2)).toBe("word-meaning");
    expect(reviewDirection(2, () => 0.8)).toBe("meaning-word");
    expect(reviewDirection(3, () => 0.2)).toBe("word-meaning");
    expect(reviewDirection(3, () => 0.8)).toBe("meaning-word");
  });

  it("always uses retype at rounds 4 and 5", () => {
    expect(reviewDirection(4)).toBe("retype");
    expect(reviewDirection(5)).toBe("retype");
    expect(reviewDirection(9)).toBe("retype");
  });
});

describe("reviewRounds", () => {
  it("counts only due words at each milestone", () => {
    const records = [
      record("a", 1, -5),
      record("b", 1, -60 * 4),
      record("c", 2, -10),
      record("d", 3, 10), // not due yet
      record("e", 4, -30, { mastered: true }),
    ];

    const { due, counts } = reviewRounds(records, NOW);

    expect(due.map((item) => item.wordId).sort()).toEqual(["a", "b", "c"]);
    expect(counts).toEqual({ 1: 2, 2: 1, 3: 0, 4: 0, 5: 0 });
  });

  it("returns the whole due queue for the all-rounds filter", () => {
    const { due } = reviewRounds([record("a", 1, -5), record("b", 2, -5)], NOW);

    expect(filterReviewStep(due, "all")).toEqual(due);
  });

  it("narrows the due queue to one milestone without touching the rest", () => {
    const { due } = reviewRounds(
      [record("a", 1, -5), record("b", 1, -6), record("c", 2, -5)],
      NOW
    );

    expect(filterReviewStep(due, 1).map((item) => item.wordId).sort()).toEqual(["a", "b"]);
    expect(filterReviewStep(due, 2).map((item) => item.wordId)).toEqual(["c"]);
    expect(filterReviewStep(due, 5)).toEqual([]);
    expect(due).toHaveLength(3);
  });
});
