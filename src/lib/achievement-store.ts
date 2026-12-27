import { connectDB, isDbConfigured } from "@/lib/db";
import { UserAchievementModel } from "@/lib/models/UserAchievement";
import { GameStatModel, UserStatModel } from "@/lib/models/GameStat";
import {
  ACHIEVEMENT_VIEWS,
  ACHIEVEMENTS,
  EMPTY_GAME_PROGRESS,
  GAME_MODES,
  SHOWCASE_LIMIT,
  applyAchievementOverrides,
  evaluateAchievements,
  toAchievementViews,
  type AchievementState,
  type AchievementView,
  type GameMode,
  type GameModeStat,
  type GameProgress,
} from "@/lib/achievements";
import { getAchievementOverrides, getEffectiveCatalogue } from "@/lib/achievement-admin";
import { getUserProgress, logGamePlayForUser } from "@/lib/user-progress";
import { recordGameRoundStreak } from "@/lib/user-stats";

/** Everything a screen needs: how far each goal is, and what was already earned. */
export interface AchievementSnapshot {
  states: Record<string, AchievementState>;
  games: GameProgress;
  /** Claimed ids the learner put on show, in slot order. */
  showcase: string[];
  /** The merged catalogue — admin edits included — the screen renders. */
  catalogue: AchievementView[];
}

interface StoredGameStat {
  mode: string;
  plays?: number;
  correct?: number;
  wrong?: number;
  bestScore?: number;
  cleanRuns?: number;
}

interface StoredClaim {
  id: string;
  claimedAt?: Date | string | null;
}

interface StoredAchievements {
  /** Only earned plates; empty until the learner claims their first one. */
  claims: StoredClaim[];
  showcase: string[];
}

/** Keeps the first date per id, dropping unclaimed legacy rows on the way. */
function normalizeClaims(rows: StoredClaim[]): StoredClaim[] {
  const byId = new Map<string, StoredClaim>();
  for (const row of rows) {
    if (!row?.id || !row.claimedAt || byId.has(row.id)) continue;
    byId.set(row.id, { id: row.id, claimedAt: row.claimedAt });
  }
  return [...byId.values()];
}

/**
 * Reads the account's sparse claim list. No document exists until the first
 * claim or showcase write, so a read never creates one.
 *
 * Older deployments stored the whole catalogue as an `achievements` array with
 * `claimedAt: null` on unearned rows. A document that still has that shape is
 * converted once, keeping only the earned rows.
 */
async function readAchievementDoc(userId: string): Promise<StoredAchievements> {
  const doc = await UserAchievementModel.findOne({ userId }).lean<{
    claims?: StoredClaim[];
    achievements?: StoredClaim[];
    showcase?: string[];
  }>();

  if (!doc) return { claims: [], showcase: [] };

  const showcase = (doc.showcase ?? []).filter((id): id is string => typeof id === "string");
  const claims = normalizeClaims(doc.claims ?? []);

  if (doc.achievements?.length) {
    const merged = normalizeClaims([...claims, ...doc.achievements]);
    await UserAchievementModel.updateOne(
      { userId },
      { $set: { claims: merged }, $unset: { achievements: "" } }
    );
    return { claims: merged, showcase };
  }

  return { claims, showcase };
}

interface StoredUserStat {
  cleanRunStreak?: number;
  bestCleanRunStreak?: number;
  reviewAnswerStreak?: number;
  bestReviewAnswerStreak?: number;
}

async function getGameProgress(userId: string): Promise<GameProgress> {
  const [rows, stat] = await Promise.all([
    GameStatModel.find({ userId }).lean<StoredGameStat[]>(),
    UserStatModel.findOne({ userId }).lean<StoredUserStat | null>(),
  ]);

  const modes: Partial<Record<GameMode, GameModeStat>> = {};
  for (const row of rows) {
    if (!(GAME_MODES as readonly string[]).includes(row.mode)) continue;
    modes[row.mode as GameMode] = {
      plays: row.plays ?? 0,
      correct: row.correct ?? 0,
      wrong: row.wrong ?? 0,
      bestScore: row.bestScore ?? 0,
      cleanRuns: row.cleanRuns ?? 0,
    };
  }

  return {
    modes,
    bestCleanRunStreak: stat?.bestCleanRunStreak ?? 0,
    bestReviewAnswerStreak: stat?.bestReviewAnswerStreak ?? 0,
  };
}

function toUnlocked(claims: StoredClaim[]): Record<string, string> {
  const unlocked: Record<string, string> = {};
  for (const claim of claims) {
    if (!claim.claimedAt) continue;
    unlocked[claim.id] = new Date(claim.claimedAt).toISOString();
  }
  return unlocked;
}

function buildSnapshot(
  progress: Awaited<ReturnType<typeof getUserProgress>>,
  games: GameProgress,
  unlocked: Record<string, string>,
  rawShowcase: string[],
  catalogueDefs: ReturnType<typeof applyAchievementOverrides>,
  dailyGoal: number
): AchievementSnapshot {
  const catalogue = toAchievementViews(catalogueDefs);
  const visible = new Set(catalogue.map((view) => view.id));

  const list = evaluateAchievements(
    { logs: progress.logs, wordProgress: progress.wordProgress, games, dailyGoal },
    unlocked,
    catalogueDefs
  );
  const states: Record<string, AchievementState> = {};
  for (const state of list) states[state.id] = state;

  // Only claimed plates that still exist can be on show; stale ids are dropped
  // from the reply (and from the next write) instead of reaching a profile.
  const showcase = rawShowcase
    .filter((id) => Boolean(unlocked[id]) && visible.has(id))
    .slice(0, SHOWCASE_LIMIT);

  return { states, games, showcase, catalogue };
}

/**
 * Recomputes the whole collection from the stored progress. Progress itself is
 * never cached: the account's document only records which goals were claimed,
 * so a goal can never be "reached" without the data behind it.
 */
export async function getAchievementSnapshot(userId: string, dailyGoal: number): Promise<AchievementSnapshot> {
  const empty: AchievementSnapshot = {
    states: {},
    games: EMPTY_GAME_PROGRESS,
    showcase: [],
    catalogue: ACHIEVEMENT_VIEWS,
  };
  if (!isDbConfigured()) return empty;
  try {
    await connectDB();
    const [progress, games, stored, overrides] = await Promise.all([
      getUserProgress(userId, { skipOrphanCleanup: true }),
      getGameProgress(userId),
      readAchievementDoc(userId),
      getAchievementOverrides(),
    ]);

    // Admin edits (renames, new targets, hidden plates) are merged before the
    // evaluation, so a deleted plate stops counting toward mythic goals too.
    const catalogueDefs = applyAchievementOverrides(ACHIEVEMENTS, overrides);
    const unlocked = toUnlocked(stored.claims);
    return buildSnapshot(progress, games, unlocked, stored.showcase, catalogueDefs, dailyGoal);
  } catch (error) {
    console.error("[lexio] achievement snapshot failed:", error);
    return empty;
  }
}

/**
 * Records a claim. The goal is re-checked here, so a client cannot hand itself
 * an achievement it has not finished. The push is one atomic write on the
 * sparse claim list; a duplicate (parallel request) is treated as "already
 * claimed" instead of creating a second row.
 */
export async function claimAchievementForUser(
  userId: string,
  achievementId: string,
  dailyGoal: number
): Promise<{ claimed: boolean; snapshot: AchievementSnapshot }> {
  const empty: AchievementSnapshot = {
    states: {},
    games: EMPTY_GAME_PROGRESS,
    showcase: [],
    catalogue: ACHIEVEMENT_VIEWS,
  };
  if (!isDbConfigured()) return { claimed: false, snapshot: empty };

  await connectDB();
  const [progress, games, stored, overrides] = await Promise.all([
    getUserProgress(userId, { skipOrphanCleanup: true }),
    getGameProgress(userId),
    readAchievementDoc(userId),
    getAchievementOverrides(),
  ]);

  const catalogueDefs = applyAchievementOverrides(ACHIEVEMENTS, overrides);
  const unlocked = toUnlocked(stored.claims);
  const snapshot = buildSnapshot(progress, games, unlocked, stored.showcase, catalogueDefs, dailyGoal);

  const state = snapshot.states[achievementId];
  const exists = snapshot.catalogue.some((view) => view.id === achievementId);
  if (!exists || !state?.completed) return { claimed: false, snapshot };
  if (state.unlockedAt) return { claimed: false, snapshot };

  const claimedAt = new Date();
  let claimed = false;
  try {
    const result = await UserAchievementModel.updateOne(
      // The filter matches only when this id is not stored yet.
      { userId, "claims.id": { $ne: achievementId } },
      {
        $push: { claims: { id: achievementId, claimedAt } },
        $setOnInsert: { showcase: [] },
      },
      { upsert: true }
    );
    claimed = result.modifiedCount > 0 || result.upsertedCount > 0;
  } catch (error) {
    // Two parallel claims: the unique userId index refused the second insert,
    // which means the first one already recorded the plate.
    if ((error as { code?: number }).code !== 11000) throw error;
  }

  if (!claimed) {
    // Another parallel request may have just recorded the claim; refresh once.
    return { claimed: false, snapshot: await getAchievementSnapshot(userId, dailyGoal) };
  }

  // Re-evaluate in memory with the newly claimed plate instead of repeating
  // all progress/game/override database queries a second time.
  const nextUnlocked = { ...unlocked, [achievementId]: claimedAt.toISOString() };
  return {
    claimed: true,
    snapshot: buildSnapshot(progress, games, nextUnlocked, stored.showcase, catalogueDefs, dailyGoal),
  };
}

/**
 * Stores the profile showcase. Only claimed plates are accepted, duplicates are
 * dropped, and the list is capped at the five slots the showcase art offers.
 * The stored order is the slot order.
 */
export async function setShowcaseForUser(
  userId: string,
  ids: unknown
): Promise<{ showcase: string[] }> {
  await connectDB();
  const [{ claims }, catalogue] = await Promise.all([
    readAchievementDoc(userId),
    getEffectiveCatalogue(),
  ]);
  const claimed = new Set(claims.map((claim) => claim.id));
  const visible = new Set(catalogue.map((def) => def.id));

  const next: string[] = [];
  if (Array.isArray(ids)) {
    for (const id of ids) {
      if (typeof id !== "string" || !claimed.has(id) || !visible.has(id) || next.includes(id)) continue;
      next.push(id);
      if (next.length === SHOWCASE_LIMIT) break;
    }
  }

  await UserAchievementModel.updateOne(
    { userId },
    { $set: { showcase: next }, $setOnInsert: { claims: [] } },
    { upsert: true }
  );
  return { showcase: next };
}

function readScore(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(500, Math.round(value))) : 0;
}

/**
 * One finished game round: adds a play (and a perfect run when nothing was
 * missed) to the mode, and keeps the two cross-round streaks truthful.
 *
 * Only a round that reached the game's own summary counts. Leaving halfway
 * still logs the answers to the study calendar, but it must never mint a play,
 * a perfect run or a day in the marathon counters.
 */
export async function logGameSessionForUser(
  userId: string,
  mode: string,
  correctInput: number,
  wrongInput: number,
  hour: number | undefined,
  completed: boolean
): Promise<void> {
  if (!(GAME_MODES as readonly string[]).includes(mode)) return;
  const correct = readScore(correctInput);
  const wrong = readScore(wrongInput);
  if (!completed || correct + wrong === 0) return;

  await connectDB();
  const perfect = correct > 0 && wrong === 0;

  await GameStatModel.updateOne(
    { userId, mode },
    {
      $inc: { plays: 1, correct, wrong, cleanRuns: perfect ? 1 : 0 },
      $max: { bestScore: correct },
      $set: { lastPlayedAt: new Date() },
    },
    { upsert: true }
  );

  await recordGameRoundStreak(userId, perfect);
  await logGamePlayForUser(userId, hour);
}

/** Drops every achievement record and counter of one account (progress reset). */
export async function resetAchievementsForUser(userId: string): Promise<void> {
  await connectDB();
  await Promise.all([
    // Claims and showcase live in one sparse document; deleting it is the reset.
    UserAchievementModel.deleteOne({ userId }),
    GameStatModel.deleteMany({ userId }),
    UserStatModel.deleteOne({ userId }),
  ]);
}
