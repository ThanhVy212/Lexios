import { connectDB, isDbConfigured } from "@/lib/db";
import { StudyLogModel } from "@/lib/models/StudyLog";
import { UserProgressModel } from "@/lib/models/UserProgress";
import { WordModel } from "@/lib/models/Word";
import {
  isDue,
  isOnTimeReview,
  newWordProgress,
  reviewWordProgress,
  type WordMeta,
} from "@/lib/schedule";
import {
  isProgressCollection,
  type ProgressCollection,
  type ProgressState,
  type StudyLog,
  type WordProgress,
} from "@/lib/types";
import { findUserWord, findUserWords } from "@/lib/user-words";
import { ID_PATTERN } from "@/lib/validation";
import { dateKey } from "@/lib/utils";
import { recordReviewAnswerStreak } from "@/lib/user-stats";

interface StoredProgress {
  wordId: string;
  step: number;
  mastered: boolean;
  learnedAt: Date | string;
  lastReviewedAt: Date | string;
  nextReviewAt?: string;
  timesCorrect?: number;
  timesWrong?: number;
  lastResult?: "correct" | "wrong";
  recoveryStep?: number;
  level?: string;
  topic?: string;
  word?: string;
}

interface StoredLog {
  date: string;
  newWords?: number;
  reviews?: number;
  correct?: number;
  wrong?: number;
  spellingCorrect?: number;
  spellingWrong?: number;
  games?: number;
  reviewAnswers?: number;
  onTime?: number;
  early?: number;
  late?: number;
  recovered?: boolean;
}

const EMPTY: ProgressState = { wordProgress: {}, logs: {} };

function toIso(value: Date | string | undefined) {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toWordProgress(record: StoredProgress): WordProgress {
  return {
    wordId: record.wordId,
    step: record.step,
    mastered: record.mastered,
    learnedAt: toIso(record.learnedAt),
    lastReviewedAt: toIso(record.lastReviewedAt),
    nextReviewAt: record.nextReviewAt ?? "",
    timesCorrect: record.timesCorrect ?? 0,
    timesWrong: record.timesWrong ?? 0,
    lastResult: record.lastResult ?? "correct",
    recoveryStep: record.recoveryStep || undefined,
    level: (record.level || undefined) as WordProgress["level"],
    topic: record.topic || undefined,
    word: record.word || undefined,
  };
}

function toStudyLog(log: StoredLog): StudyLog {
  return {
    date: log.date,
    newWords: log.newWords ?? 0,
    reviews: log.reviews ?? 0,
    correct: log.correct ?? 0,
    wrong: log.wrong ?? 0,
    spellingCorrect: log.spellingCorrect ?? 0,
    spellingWrong: log.spellingWrong ?? 0,
    games: log.games ?? 0,
    reviewAnswers: log.reviewAnswers ?? 0,
    onTime: log.onTime ?? 0,
    early: log.early ?? 0,
    late: log.late ?? 0,
    recovered: Boolean(log.recovered),
  };
}

/**
 * Word ids behind the progress collections of the settings picker: everything
 * learned, the words that finished round 5, or the ones a review is waiting on.
 * The schedule is the only place this lives, so the server has to translate a
 * scope into an id list before it can filter the word data.
 */
export async function getProgressWordIds(userId: string, scope: ProgressCollection): Promise<string[]> {
  if (!isDbConfigured() || !isProgressCollection(scope)) return [];
  try {
    await connectDB();
    const records = await UserProgressModel.find(
      { userId },
      { wordId: 1, mastered: 1, nextReviewAt: 1 }
    ).lean<Pick<StoredProgress, "wordId" | "mastered" | "nextReviewAt">[]>();

    const now = Date.now();
    return records
      .filter((record) => {
        if (scope === "learned") return true;
        if (scope === "mastered") return record.mastered;
        if (record.mastered) return false;
        return Boolean(record.nextReviewAt) && new Date(record.nextReviewAt as string).getTime() <= now;
      })
      .map((record) => record.wordId);
  } catch (error) {
    console.error("[lexio] progress ids failed:", error);
    return [];
  }
}

/**
 * Schedule rows can outlive their word (a personal word deleted after it was
 * learned), and a row without its word can never become a review question.
 * Returns the ids that still exist; `null` means the lookup was not reliable,
 * in which case the caller keeps every row instead of deleting data.
 */
async function existingWordIds(userId: string, records: StoredProgress[]) {
  const ids = Array.from(new Set(records.map((record) => record.wordId).filter(Boolean)));
  if (!ids.length) return new Set<string>();

  const [dictionary, personal] = await Promise.all([
    WordModel.find({ id: { $in: ids } }, { _id: 0, id: 1 }).lean(),
    findUserWords(userId, ids),
  ]);
  const existing = new Set<string>([
    ...(dictionary as unknown as { id: string }[]).map((word) => word.id),
    ...(personal as unknown as { id: string }[]).map((word) => word.id),
  ]);

  // An empty catalogue means the lookup cannot be trusted (fresh or offline
  // database), so it must never wipe a whole schedule.
  if (!existing.size) return null;

  const orphans = ids.filter((id) => !existing.has(id));
  if (orphans.length) {
    await UserProgressModel.deleteMany({ userId, wordId: { $in: orphans } });
  }
  return existing;
}

const ORPHAN_CHECK_TTL_MS = 5 * 60_000;
const lastOrphanCheck = new Map<string, number>();

function shouldCheckOrphans(userId: string) {
  const last = lastOrphanCheck.get(userId);
  if (last && Date.now() - last < ORPHAN_CHECK_TTL_MS) return false;
  lastOrphanCheck.set(userId, Date.now());
  if (lastOrphanCheck.size > 1000) {
    const oldest = lastOrphanCheck.keys().next().value;
    if (oldest !== undefined) lastOrphanCheck.delete(oldest);
  }
  return true;
}

/** Reads the whole Golden-review state and activity calendar of one account. */
export async function getUserProgress(
  userId: string,
  options: { skipOrphanCleanup?: boolean } = {}
): Promise<ProgressState> {
  if (!isDbConfigured()) return EMPTY;
  try {
    await connectDB();
    const [records, logs] = await Promise.all([
      UserProgressModel.find({ userId }).lean<StoredProgress[]>(),
      StudyLogModel.find({ userId }).lean<StoredLog[]>(),
    ]);

    // Drop rows whose word no longer exists, both from the payload and from the
    // stored schedule, so the review counts match the words that can load.
    // Throttled per account so frequent reads do not re-scan the catalogue.
    const existing =
      !options.skipOrphanCleanup && shouldCheckOrphans(userId)
        ? await existingWordIds(userId, records).catch((error) => {
            console.error("[lexio] progress cleanup failed:", error);
            return null;
          })
        : null;

    const wordProgress: Record<string, WordProgress> = {};
    for (const record of records) {
      if (!existing || existing.has(record.wordId)) wordProgress[record.wordId] = toWordProgress(record);
    }

    const logMap: Record<string, StudyLog> = {};
    for (const log of logs) logMap[log.date] = toStudyLog(log);

    return { wordProgress, logs: logMap };
  } catch (error) {
    console.error("[lexio] progress read failed:", error);
    return EMPTY;
  }
}

/**
 * Upserts today's counters for this account. `hour` is the learner's local
 * clock (the server may sit in another timezone), and only stamps the daytime
 * windows the habits are measured on.
 */
async function incrementLog(userId: string, patch: Partial<Omit<StudyLog, "date">>, hour?: number) {
  const inc: Record<string, number> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (typeof value === "number" && value !== 0) inc[key] = value;
  }
  if (typeof hour === "number" && Number.isFinite(hour)) {
    const at = ((Math.floor(hour) % 24) + 24) % 24;
    if (at >= 4 && at < 7) inc.early = 1;
    else if (at >= 22 || at < 4) inc.late = 1;
  }
  if (!Object.keys(inc).length) return;

  const date = dateKey();
  await StudyLogModel.updateOne({ userId, date }, { $inc: inc }, { upsert: true });
}

/**
 * A progress write is only valid for a real word the account can see: either a
 * dictionary entry or one of the account's own words. Without this check a
 * client could invent ids and inflate the new-word/review counters.
 */
export async function progressWordExists(userId: string, wordId: string) {
  if (!ID_PATTERN.test(wordId) || !isDbConfigured()) return false;
  await connectDB();
  const [dictionary, personal] = await Promise.all([
    WordModel.exists({ id: wordId }),
    findUserWord(userId, wordId),
  ]);
  return Boolean(dictionary || personal);
}

/** Adds a word to the schedule the first time it is learned. */
export async function learnWordForUser(userId: string, wordId: string, meta: WordMeta = {}, hour?: number) {
  await connectDB();
  const record = newWordProgress(wordId, new Date(), meta);
  const result = await UserProgressModel.updateOne(
    { userId, wordId },
    {
      $setOnInsert: {
        ...record,
        learnedAt: new Date(record.learnedAt),
        lastReviewedAt: new Date(record.lastReviewedAt),
      },
    },
    { upsert: true }
  );
  if (result.upsertedCount) {
    await incrementLog(userId, { newWords: 1, correct: 1 }, hour);
  }
}

/** What one review attempt did to the schedule. */
export type ReviewOutcome = "learned" | "reviewed" | "not_due";

/**
 * Applies one Golden-round answer to a word. A word may only advance when it is
 * actually due, so repeated requests cannot skip the schedule or farm the
 * review counters. The route checks that the word exists first.
 */
export async function reviewWordForUser(
  userId: string,
  wordId: string,
  correct: boolean,
  meta: WordMeta = {},
  hour?: number
): Promise<ReviewOutcome> {
  await connectDB();
  const existing = await UserProgressModel.findOne({ userId, wordId }).lean<StoredProgress | null>();

  if (!existing) {
    // Reviewing a word that was never learned behaves like learning it.
    const record = newWordProgress(wordId, new Date(), meta);
    const result = await UserProgressModel.updateOne(
      { userId, wordId },
      {
        $setOnInsert: {
          ...record,
          learnedAt: new Date(record.learnedAt),
          lastReviewedAt: new Date(record.lastReviewedAt),
        },
      },
      { upsert: true }
    );
    if (result.upsertedCount) {
      await incrementLog(
        userId,
        {
          newWords: 1,
          correct: correct ? 1 : 0,
          wrong: correct ? 0 : 1,
        },
        hour
      );
    }
    return "learned";
  }

  const current = toWordProgress(existing);
  if (!isDue(current)) return "not_due";

  // A word counts as on-time only when its review was due and answered
  // within the on-time window (not too early, and not overdue).
  const onTime = isOnTimeReview(current);

  const updated = reviewWordProgress(current, correct, new Date(), meta);
  await UserProgressModel.updateOne(
    { userId, wordId },
    {
      $set: {
        step: updated.step,
        mastered: updated.mastered,
        lastReviewedAt: new Date(updated.lastReviewedAt),
        nextReviewAt: updated.nextReviewAt,
        timesCorrect: updated.timesCorrect,
        timesWrong: updated.timesWrong,
        lastResult: updated.lastResult,
        ...(updated.recoveryStep ? { recoveryStep: updated.recoveryStep } : {}),
        ...(updated.level ? { level: updated.level } : {}),
        ...(updated.topic ? { topic: updated.topic } : {}),
        ...(updated.word ? { word: updated.word } : {}),
      },
      ...(updated.recoveryStep ? {} : { $unset: { recoveryStep: 1 } }),
    }
  );
  await incrementLog(
    userId,
    {
      reviews: 1,
      reviewAnswers: 1,
      onTime: onTime ? 1 : 0,
      correct: correct ? 1 : 0,
      wrong: correct ? 0 : 1,
    },
    hour
  );
  await recordReviewAnswerStreak(userId, correct);
  return "reviewed";
}

export async function logPracticeForUser(userId: string, correct: boolean, count = 1, hour?: number) {
  await connectDB();
  const size = Math.min(500, Math.max(1, Math.round(count)));
  await incrementLog(
    userId,
    {
      reviews: size,
      correct: correct ? size : 0,
      wrong: correct ? 0 : size,
    },
    hour
  );
}

/** One finished game round; the daily counter behind the marathon plates. */
export async function logGamePlayForUser(userId: string, hour?: number) {
  await connectDB();
  await incrementLog(userId, { games: 1 }, hour);
}

export async function logSpellingForUser(userId: string, correct: boolean, hour?: number) {
  await connectDB();
  await incrementLog(
    userId,
    {
      spellingCorrect: correct ? 1 : 0,
      spellingWrong: correct ? 0 : 1,
    },
    hour
  );
}

/** Clears the schedule and calendar of one account (custom words are kept). */
export async function resetUserProgress(userId: string) {
  await connectDB();
  await Promise.all([
    UserProgressModel.deleteMany({ userId }),
    StudyLogModel.deleteMany({ userId }),
  ]);
}

/** Called when a custom word is deleted so no orphan schedule record survives. */
export async function forgetWordProgress(userId: string, wordId: string) {
  await connectDB();
  await UserProgressModel.deleteOne({ userId, wordId });
}

/**
 * Repairs a missed yesterday in the activity calendar once today's recovery
 * challenge (reviews + finished game rounds) has been completed.
 */
export async function recoverStreakForUser(
  userId: string,
  missedDateKey: string,
  todayDateKey: string,
  minReviews: number,
  minGames: number
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(missedDateKey) || !/^\d{4}-\d{2}-\d{2}$/.test(todayDateKey)) {
    return { ok: false as const, reason: "invalid_date" };
  }
  await connectDB();
  const todayLog = await StudyLogModel.findOne({ userId, date: todayDateKey }).lean<StoredLog | null>();
  const doneReviews = todayLog?.reviews ?? 0;
  const doneGames = todayLog?.games ?? 0;
  if (doneReviews < minReviews || doneGames < minGames) {
    return { ok: false as const, reason: "goal_not_met" };
  }
  await StudyLogModel.findOneAndUpdate(
    { userId, date: missedDateKey },
    { $set: { recovered: true }, $setOnInsert: { userId, date: missedDateKey } },
    { upsert: true }
  );
  return { ok: true as const };
}
