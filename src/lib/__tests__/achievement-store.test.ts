import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connectDB: vi.fn(),
  isDbConfigured: vi.fn(),
  getUserProgress: vi.fn(),
  getAchievementOverrides: vi.fn(),
  userAchievementFindOne: vi.fn(),
  userAchievementUpdateOne: vi.fn(),
  gameStatFind: vi.fn(),
  userStatFindOne: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  connectDB: mocks.connectDB,
  isDbConfigured: mocks.isDbConfigured,
}));

vi.mock("@/lib/user-progress", () => ({
  getUserProgress: mocks.getUserProgress,
  logGamePlayForUser: vi.fn(),
}));

vi.mock("@/lib/user-stats", () => ({
  recordGameRoundStreak: vi.fn(),
}));

vi.mock("@/lib/achievement-admin", () => ({
  getAchievementOverrides: mocks.getAchievementOverrides,
  getEffectiveCatalogue: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/models/UserAchievement", () => ({
  UserAchievementModel: {
    findOne: mocks.userAchievementFindOne,
    updateOne: mocks.userAchievementUpdateOne,
    deleteOne: vi.fn(),
  },
}));

vi.mock("@/lib/models/GameStat", () => ({
  GameStatModel: {
    find: mocks.gameStatFind,
  },
  UserStatModel: {
    findOne: mocks.userStatFindOne,
  },
}));

import { claimAchievementForUser } from "@/lib/achievement-store";
import { ACHIEVEMENTS } from "@/lib/achievements";

describe("claimAchievementForUser", () => {
  beforeEach(() => {
    mocks.connectDB.mockReset().mockResolvedValue(null);
    mocks.isDbConfigured.mockReset().mockReturnValue(true);
    mocks.getAchievementOverrides.mockReset().mockResolvedValue([]);
    mocks.userAchievementFindOne.mockReset().mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });
    mocks.userAchievementUpdateOne.mockReset().mockResolvedValue({
      modifiedCount: 1,
      upsertedCount: 0,
    });
    mocks.gameStatFind.mockReset().mockReturnValue({
      lean: vi.fn().mockResolvedValue([]),
    });
    mocks.userStatFindOne.mockReset().mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });
  });

  it("reads user progress only once and returns the unlocked snapshot in memory", async () => {
    const firstWordGoal = ACHIEVEMENTS.find((item) => item.group === "word" && "target" in item && item.target === 1);
    expect(firstWordGoal).toBeDefined();

    mocks.getUserProgress.mockReset().mockResolvedValue({
      wordProgress: {
        w1: {
          wordId: "w1",
          step: 1,
          mastered: false,
          learnedAt: "2026-12-27T00:00:00.000Z",
          lastReviewedAt: "2026-12-27T00:00:00.000Z",
          nextReviewAt: "",
          timesCorrect: 1,
          timesWrong: 0,
          lastResult: "correct",
        },
      },
      logs: {
        "2026-12-27": {
          date: "2026-12-27",
          newWords: 1,
          reviews: 0,
          correct: 1,
          wrong: 0,
          spellingCorrect: 0,
          spellingWrong: 0,
        },
      },
    });

    const result = await claimAchievementForUser("user-1", firstWordGoal!.id, 10);

    expect(result.claimed).toBe(true);
    expect(result.snapshot.states[firstWordGoal!.id]?.unlockedAt).toBeTruthy();
    expect(mocks.getUserProgress).toHaveBeenCalledTimes(1);
    expect(mocks.getUserProgress).toHaveBeenCalledWith("user-1", { skipOrphanCleanup: true });
    expect(mocks.userAchievementUpdateOne).toHaveBeenCalledTimes(1);
  });
});
