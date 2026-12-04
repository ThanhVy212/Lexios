import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashRefreshToken, verifyAccessToken } from "@/lib/auth/tokens";

const db = vi.hoisted(() => ({
  connectDB: vi.fn(),
  isDbConfigured: () => true,
}));

const models = vi.hoisted(() => ({
  findSession: vi.fn(),
  findUser: vi.fn(),
  rotateSession: vi.fn(),
  deleteSession: vi.fn(),
}));

vi.mock("@/lib/db", () => db);
vi.mock("@/lib/models/RefreshSession", () => ({
  RefreshSessionModel: {
    findOne: models.findSession,
    findOneAndUpdate: models.rotateSession,
    deleteOne: models.deleteSession,
  },
}));
vi.mock("@/lib/models/User", () => ({
  UserModel: { findById: models.findUser },
}));

import { resumeRotatedSession, rotateSession } from "@/lib/auth/session";

const ORIGINAL_SECRET = process.env.AUTH_JWT_SECRET;
const STRONG_SECRET = `test-only-${"x".repeat(48)}`;

const storedUser = {
  _id: { toString: () => "user-1" },
  email: "learner@example.com",
  name: "Learner",
  role: "user",
  settings: null,
};

function lean(value: unknown) {
  return { lean: () => Promise.resolve(value) };
}

beforeEach(() => {
  process.env.AUTH_JWT_SECRET = STRONG_SECRET;
  db.connectDB.mockReset();
  db.connectDB.mockResolvedValue(undefined);
  models.findSession.mockReset();
  models.findUser.mockReset();
  models.rotateSession.mockReset();
  models.deleteSession.mockReset();
  models.deleteSession.mockResolvedValue(undefined);
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.AUTH_JWT_SECRET;
  } else {
    process.env.AUTH_JWT_SECRET = ORIGINAL_SECRET;
  }
});

describe("rotateSession", () => {
  it("records the replaced token hash so a losing request can still resolve", async () => {
    models.rotateSession.mockReturnValue(lean({ _id: "session-1", userId: "user-1" }));
    models.findUser.mockReturnValue(lean(storedUser));

    await rotateSession("old-refresh", new Request("https://lexio.test/api/auth/session"));

    expect(models.rotateSession).toHaveBeenCalledTimes(1);
    const [filter, update] = models.rotateSession.mock.calls[0] as [
      { tokenHash: string },
      { $set: { previousTokenHash?: string } },
    ];
    expect(filter.tokenHash).toBe(hashRefreshToken("old-refresh"));
    expect(update.$set.previousTokenHash).toBe(hashRefreshToken("old-refresh"));
  });

  it("returns null when no live session matches the token", async () => {
    models.rotateSession.mockReturnValue(lean(null));

    await expect(
      rotateSession("stale-refresh", new Request("https://lexio.test/api/auth/session"))
    ).resolves.toBeNull();
  });
});

describe("resumeRotatedSession", () => {
  it("returns a fresh access token only when the token was rotated moments ago", async () => {
    models.findSession.mockReturnValue(lean({ userId: "user-1" }));
    models.findUser.mockReturnValue(lean(storedUser));

    const before = Date.now();
    const result = await resumeRotatedSession("old-refresh");
    const after = Date.now();

    expect(models.findSession).toHaveBeenCalledTimes(1);
    const query = models.findSession.mock.calls[0][0] as {
      previousTokenHash: string;
      lastUsedAt: { $gt: Date };
    };
    expect(query.previousTokenHash).toBe(hashRefreshToken("old-refresh"));
    // The grace window is short: a stolen token stops working almost at once.
    const cutoff = query.lastUsedAt.$gt.getTime();
    expect(cutoff).toBeLessThanOrEqual(after);
    expect(cutoff).toBeGreaterThanOrEqual(before - 15_000);

    expect(result?.user.id).toBe("user-1");
    expect(await verifyAccessToken(result!.accessToken)).toEqual({
      sub: "user-1",
      email: "learner@example.com",
      name: "Learner",
      role: "user",
    });
  });

  it("returns null when no session carries this token as its previous hash", async () => {
    models.findSession.mockReturnValue(lean(null));

    await expect(resumeRotatedSession("old-refresh")).resolves.toBeNull();
    expect(models.findUser).not.toHaveBeenCalled();
  });

  it("returns null when the session's account no longer exists", async () => {
    models.findSession.mockReturnValue(lean({ userId: "user-1" }));
    models.findUser.mockReturnValue(lean(null));

    await expect(resumeRotatedSession("old-refresh")).resolves.toBeNull();
  });

  it("does nothing without a token", async () => {
    await expect(resumeRotatedSession("")).resolves.toBeNull();
    expect(models.findSession).not.toHaveBeenCalled();
  });
});
