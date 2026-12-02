import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  unauthorized: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
}));

const progress = vi.hoisted(() => ({
  learnWordForUser: vi.fn(),
  reviewWordForUser: vi.fn(),
  logPracticeForUser: vi.fn(),
  logSpellingForUser: vi.fn(),
  progressWordExists: vi.fn(),
  getUserProgress: vi.fn(),
  resetUserProgress: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/user-progress", () => progress);
vi.mock("@/lib/achievement-store", () => ({ resetAchievementsForUser: vi.fn() }));

import { GET as progressGET } from "@/app/api/progress/route";
import { POST as learnPOST } from "@/app/api/progress/learn/route";
import { POST as practicePOST } from "@/app/api/progress/practice/route";
import { POST as reviewPOST } from "@/app/api/progress/review/route";

const user = {
  id: "507f1f77bcf86cd799439011",
  email: "learner@example.com",
  name: "Learner",
  role: "user" as const,
};

function post(url: string, body: unknown) {
  return new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  auth.getAuthUser.mockReset().mockResolvedValue(user);
  progress.learnWordForUser.mockReset().mockResolvedValue(undefined);
  progress.reviewWordForUser.mockReset().mockResolvedValue("reviewed");
  progress.logPracticeForUser.mockReset().mockResolvedValue(undefined);
  progress.progressWordExists.mockReset().mockResolvedValue(true);
  progress.getUserProgress.mockReset().mockResolvedValue({ wordProgress: {}, logs: {} });
  progress.resetUserProgress.mockReset().mockResolvedValue(undefined);
});

describe("GET /api/progress", () => {
  it("marks the personal payload as no-store", async () => {
    const response = await progressGET();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("POST /api/progress/learn", () => {
  it("rejects a malformed word id before touching the database", async () => {
    const response = await learnPOST(
      post("/api/progress/learn", { wordId: "not a real id" })
    );

    expect(response.status).toBe(400);
    expect(progress.progressWordExists).not.toHaveBeenCalled();
    expect(progress.learnWordForUser).not.toHaveBeenCalled();
  });

  it("rejects a word the account cannot see", async () => {
    progress.progressWordExists.mockResolvedValue(false);

    const response = await learnPOST(post("/api/progress/learn", { wordId: "invented-word" }));

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "word_not_found" });
    expect(progress.learnWordForUser).not.toHaveBeenCalled();
  });

  it("stores only sanitized metadata", async () => {
    const response = await learnPOST(
      post("/api/progress/learn", {
        wordId: "journey",
        level: "Z9",
        topic: "  travel  ",
        word: "  journey  ",
        hour: 6,
      })
    );

    expect(response.status).toBe(200);
    expect(progress.learnWordForUser).toHaveBeenCalledWith(
      user.id,
      "journey",
      { topic: "travel", word: "journey" },
      6
    );
  });
});

describe("POST /api/progress/review", () => {
  it("asks the client to wait when the word is not due yet", async () => {
    progress.reviewWordForUser.mockResolvedValue("not_due");

    const response = await reviewPOST(
      post("/api/progress/review", { wordId: "journey", correct: true })
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: "review_not_due" });
  });

  it("accepts a due review", async () => {
    const response = await reviewPOST(
      post("/api/progress/review", { wordId: "journey", correct: true })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});

describe("POST /api/progress/practice", () => {
  it("ignores a client-supplied count so one call cannot inflate the calendar", async () => {
    const response = await practicePOST(
      post("/api/progress/practice", { correct: true, count: 500 })
    );

    expect(response.status).toBe(200);
    expect(progress.logPracticeForUser).toHaveBeenCalledWith(user.id, true, 1, undefined);
  });
});
