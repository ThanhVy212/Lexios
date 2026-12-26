import { describe, expect, it } from "vitest";
import { getStreakRecoveryInfo, isStreakDayActive, longestStreak } from "@/lib/streak";
import type { StudyLog } from "@/lib/types";

function log(date: string, newWords = 5, reviews = 0, recovered = false): StudyLog {
  return { date, newWords, reviews, correct: newWords + reviews, wrong: 0, recovered };
}

describe("streak recovery", () => {
  it("is eligible when only yesterday was missed after an active streak", () => {
    const now = new Date(2026, 11, 26, 14, 0, 0); // 2026-12-26
    const logs: Record<string, StudyLog> = {
      "2026-12-23": log("2026-12-23", 10, 0),
      "2026-12-24": log("2026-12-24", 10, 0),
    };

    const info = getStreakRecoveryInfo(logs, now);
    expect(info.eligible).toBe(true);
    expect(info.lostStreak).toBe(2);
    expect(info.missedDateKey).toBe("2026-12-25");
  });

  it("is not eligible when two consecutive days were missed", () => {
    const now = new Date(2026, 11, 26, 14, 0, 0);
    const logs: Record<string, StudyLog> = {
      "2026-12-23": log("2026-12-23", 10, 0),
    };

    const info = getStreakRecoveryInfo(logs, now);
    expect(info.eligible).toBe(false);
    expect(info.lostStreak).toBe(0);
  });

  it("stitches longestStreak when yesterday is marked recovered", () => {
    const logs: Record<string, StudyLog> = {
      "2026-12-23": log("2026-12-23", 10, 0),
      "2026-12-24": log("2026-12-24", 10, 0),
      "2026-12-25": log("2026-12-25", 0, 0, true),
      "2026-12-26": log("2026-12-26", 20, 10),
    };

    expect(isStreakDayActive(logs["2026-12-25"])).toBe(true);
    expect(longestStreak(logs)).toBe(4);
  });
});
