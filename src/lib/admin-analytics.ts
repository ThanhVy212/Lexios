import { connectDB, isDbConfigured } from "@/lib/db";
import { StudyLogModel } from "@/lib/models/StudyLog";
import { UserModel } from "@/lib/models/User";
import { UserProgressModel } from "@/lib/models/UserProgress";
import { WordModel } from "@/lib/models/Word";
import type {
  AnalyticsDailyPoint,
  AnalyticsOverview,
  DifficultWord,
  DifficultWordsResponse,
  DropoffAnalysis,
  DropoffLevelRow,
  DropoffStepRow,
} from "@/lib/types";
import { addDays, dateKey, startOfDay } from "@/lib/utils";

/**
 * Read-only learning analytics for the admin console. Everything is derived
 * from the two activity collections the learner app already writes:
 *
 *   - `study_logs`  one row per (account, day) with new/review counters
 *   - `user_progress` one row per (account, word) with the Golden schedule
 *
 * No extra event stream is required, so the numbers are available on day one
 * and stay cheap to query through aggregation pipelines.
 */

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const DAY_MS = 86_400_000;

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** Parses a `YYYY-MM-DD` key in local time (not UTC) to keep day math honest. */
function parseDateKey(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function emptyOverview(days: number): AnalyticsOverview {
  return {
    days,
    dau: 0,
    mau: 0,
    totalUsers: 0,
    learners: 0,
    totalNewWords: 0,
    totalReviews: 0,
    avgNewWords: 0,
    retention7: 0,
    retention30: 0,
    eligible7: 0,
    retained7: 0,
    eligible30: 0,
    retained30: 0,
    daily: [],
  };
}

export async function getAnalyticsOverview(days = 30): Promise<AnalyticsOverview> {
  const span = clamp(days, 7, 365);
  if (!isDbConfigured()) return emptyOverview(span);

  try {
    await connectDB();
    const today = startOfDay();
    const start = addDays(today, -(span - 1));
    const startKey = dateKey(start);
    const mauStartKey = dateKey(addDays(today, -29));

    const [dailyRows, mauIds, totalUsers, userRanges] = await Promise.all([
      StudyLogModel.aggregate<{
        date: string;
        activeUsers: number;
        newWords: number;
        reviews: number;
        correct: number;
        wrong: number;
      }>([
        { $match: { date: { $gte: startKey } } },
        {
          $group: {
            _id: "$date",
            users: { $addToSet: "$userId" },
            newWords: { $sum: "$newWords" },
            reviews: { $sum: "$reviews" },
            correct: { $sum: "$correct" },
            wrong: { $sum: "$wrong" },
          },
        },
        {
          $project: {
            _id: 0,
            date: "$_id",
            activeUsers: { $size: "$users" },
            newWords: 1,
            reviews: 1,
            correct: 1,
            wrong: 1,
          },
        },
        { $sort: { date: 1 } },
      ]).exec(),
      StudyLogModel.distinct("userId", { date: { $gte: mauStartKey } }),
      UserModel.countDocuments({}),
      StudyLogModel.aggregate<{ _id: unknown; first: string; last: string }>([
        { $group: { _id: "$userId", first: { $min: "$date" }, last: { $max: "$date" } } },
      ]).exec(),
    ]);

    const byDate = new Map<string, AnalyticsDailyPoint>();
    for (const row of dailyRows) {
      byDate.set(row.date, {
        date: row.date,
        activeUsers: row.activeUsers ?? 0,
        newWords: row.newWords ?? 0,
        reviews: row.reviews ?? 0,
        correct: row.correct ?? 0,
        wrong: row.wrong ?? 0,
      });
    }

    const daily = Array.from({ length: span }, (_, index) => {
      const key = dateKey(addDays(start, index));
      return (
        byDate.get(key) ?? {
          date: key,
          activeUsers: 0,
          newWords: 0,
          reviews: 0,
          correct: 0,
          wrong: 0,
        }
      );
    });

    // Classic N-day retention: of the learners whose first activity is old
    // enough to have had the chance, how many came back on/after day N?
    const todayMs = today.getTime();
    let eligible7 = 0;
    let retained7 = 0;
    let eligible30 = 0;
    let retained30 = 0;
    for (const row of userRanges) {
      const first = parseDateKey(row.first);
      const last = parseDateKey(row.last);
      if (!first || !last) continue;
      const ageDays = Math.floor((todayMs - first.getTime()) / DAY_MS);
      if (ageDays >= 7) {
        eligible7 += 1;
        if (last.getTime() >= first.getTime() + 7 * DAY_MS) retained7 += 1;
      }
      if (ageDays >= 30) {
        eligible30 += 1;
        if (last.getTime() >= first.getTime() + 30 * DAY_MS) retained30 += 1;
      }
    }

    const totalNewWords = daily.reduce((sum, point) => sum + point.newWords, 0);
    const totalReviews = daily.reduce((sum, point) => sum + point.reviews, 0);
    const dau = daily[daily.length - 1]?.activeUsers ?? 0;

    return {
      days: span,
      dau,
      mau: mauIds.length,
      totalUsers,
      learners: userRanges.length,
      totalNewWords,
      totalReviews,
      avgNewWords: Math.round(totalNewWords / span),
      retention7: eligible7 ? Math.round((retained7 / eligible7) * 100) : 0,
      retention30: eligible30 ? Math.round((retained30 / eligible30) * 100) : 0,
      eligible7,
      retained7,
      eligible30,
      retained30,
      daily,
    };
  } catch (error) {
    console.error("[lexio] analytics overview failed:", error);
    return emptyOverview(span);
  }
}

export async function getDifficultWords(
  limit = 20,
  minAttempts = 3
): Promise<DifficultWordsResponse> {
  const safeLimit = clamp(limit, 1, 100);
  const safeMin = clamp(minAttempts, 1, 10_000);
  if (!isDbConfigured()) return { words: [], minAttempts: safeMin };

  try {
    await connectDB();
    const rows = await UserProgressModel.aggregate<{
      _id: string;
      word: string;
      level: string;
      topic: string;
      wrong: number;
      correct: number;
      learners: number;
      attempts: number;
      errorRate: number;
    }>([
      { $match: { timesWrong: { $gt: 0 } } },
      {
        $group: {
          _id: "$wordId",
          word: { $last: "$word" },
          level: { $last: "$level" },
          topic: { $last: "$topic" },
          wrong: { $sum: "$timesWrong" },
          correct: { $sum: "$timesCorrect" },
          learners: { $sum: 1 },
        },
      },
      { $addFields: { attempts: { $add: ["$wrong", "$correct"] } } },
      { $match: { attempts: { $gte: safeMin } } },
      { $addFields: { errorRate: { $divide: ["$wrong", "$attempts"] } } },
      { $sort: { errorRate: -1, wrong: -1, attempts: -1 } },
      { $limit: safeLimit },
    ]).exec();

    const missing = rows.filter((row) => !row.word).map((row) => String(row._id));
    const fallback = new Map<string, { word: string; level: string; topic: string }>();
    if (missing.length) {
      const words = await WordModel.find(
        { id: { $in: missing } },
        { id: 1, word: 1, level: 1, topic: 1 }
      ).lean<{ id: string; word: string; level: string; topic: string }[]>();
      for (const word of words) {
        fallback.set(word.id, { word: word.word, level: word.level, topic: word.topic });
      }
    }

    const words: DifficultWord[] = rows.map((row) => {
      const meta = fallback.get(String(row._id));
      return {
        wordId: String(row._id),
        word: row.word || meta?.word || String(row._id),
        level: row.level || meta?.level || "",
        topic: row.topic || meta?.topic || "",
        wrong: row.wrong ?? 0,
        correct: row.correct ?? 0,
        attempts: row.attempts ?? 0,
        learners: row.learners ?? 0,
        errorRate: row.errorRate ?? 0,
      };
    });

    return { words, minAttempts: safeMin };
  } catch (error) {
    console.error("[lexio] difficult word analytics failed:", error);
    return { words: [], minAttempts: safeMin };
  }
}

function emptyDropoff(): DropoffAnalysis {
  return {
    levels: LEVELS.map((level) => ({ level, users: 0, inactive: 0 })),
    steps: [1, 2, 3, 4, 5].map((step) => ({ step, words: 0, learners: 0, stuck: 0 })),
    postWrong: { inactiveUsers: 0, abandonedAfterWrong: 0, rate: 0, windowDays: 7 },
    totals: {
      learnersWithProgress: 0,
      learnedWords: 0,
      masteredWords: 0,
      completionRate: 0,
    },
  };
}

export async function getDropoffAnalysis(): Promise<DropoffAnalysis> {
  if (!isDbConfigured()) return emptyDropoff();

  try {
    await connectDB();
    const today = startOfDay();
    const inactiveCutoffKey = dateKey(addDays(today, -14));
    const wrongCutoffKey = dateKey(addDays(today, -7));
    const stuckCutoff = new Date(today.getTime() - 14 * DAY_MS);

    const [cachedLevelRows, resolvedLevelRows, stepRows, lastLogs, totalsRows] = await Promise.all([
      // Most rows carry the cached level, written when the word was learned.
      UserProgressModel.aggregate<{ _id: { userId: unknown; level: string } }>([
        { $match: { level: { $in: LEVELS } } },
        { $group: { _id: { userId: "$userId", level: "$level" } } },
      ]).exec(),
      // Older rows predate the metadata cache (or hold an empty string), so
      // fall back to the level on the dictionary/personal word itself.
      UserProgressModel.aggregate<{ _id: { userId: unknown; level: string } }>([
        { $match: { level: { $nin: LEVELS } } },
        { $lookup: { from: "words", localField: "wordId", foreignField: "id", as: "dict" } },
        {
          $lookup: {
            from: "user_words",
            let: { uid: "$userId", wid: "$wordId" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ["$userId", "$$uid"] },
                      { $eq: ["$id", "$$wid"] },
                    ],
                  },
                },
              },
              { $project: { _id: 0, level: 1 } },
            ],
            as: "personal",
          },
        },
        {
          $addFields: {
            resolvedLevel: {
              $ifNull: [{ $first: "$dict.level" }, { $first: "$personal.level" }],
            },
          },
        },
        { $match: { resolvedLevel: { $in: LEVELS } } },
        { $group: { _id: { userId: "$userId", level: "$resolvedLevel" } } },
      ]).exec(),
      UserProgressModel.aggregate<{
        _id: number;
        words: number;
        users: unknown[];
        stuck: number;
      }>([
        {
          $group: {
            _id: "$step",
            words: { $sum: 1 },
            users: { $addToSet: "$userId" },
            stuck: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $lt: ["$step", 5] },
                      { $lt: ["$lastReviewedAt", stuckCutoff] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]).exec(),
      // The most recent activity day of every learner, with its counters.
      StudyLogModel.aggregate<{
        _id: unknown;
        last: { date: string; wrong: number } | null;
      }>([
        { $sort: { date: -1 } },
        { $group: { _id: "$userId", last: { $first: "$$ROOT" } } },
      ]).exec(),
      UserProgressModel.aggregate<{
        words: number;
        mastered: number;
        users: unknown[];
      }>([
        {
          $group: {
            _id: null,
            words: { $sum: 1 },
            mastered: { $sum: { $cond: ["$mastered", 1, 0] } },
            users: { $addToSet: "$userId" },
          },
        },
      ]).exec(),
    ]);

    const lastDateByUser = new Map<string, string>();
    const lastWrongByUser = new Map<string, number>();
    for (const row of lastLogs) {
      const id = String(row._id);
      lastDateByUser.set(id, row.last?.date ?? "");
      lastWrongByUser.set(id, row.last?.wrong ?? 0);
    }

    const levelsByUser = new Map<string, Set<string>>();
    for (const row of [...cachedLevelRows, ...resolvedLevelRows]) {
      const userId = String(row._id?.userId ?? "");
      const level = String(row._id?.level ?? "");
      if (!userId || !level) continue;
      const set = levelsByUser.get(userId) ?? new Set<string>();
      set.add(level);
      levelsByUser.set(userId, set);
    }

    const levelCounts = new Map<string, { users: number; inactive: number }>();
    for (const level of LEVELS) levelCounts.set(level, { users: 0, inactive: 0 });
    for (const [userId, touched] of levelsByUser) {
      let highest = "";
      let highestIndex = -1;
      for (const level of touched) {
        const index = LEVELS.indexOf(level as (typeof LEVELS)[number]);
        if (index > highestIndex) {
          highest = level;
          highestIndex = index;
        }
      }
      if (!highest) continue;
      const entry = levelCounts.get(highest);
      if (!entry) continue;
      entry.users += 1;
      const last = lastDateByUser.get(userId) ?? "";
      if (!last || last < inactiveCutoffKey) entry.inactive += 1;
    }
    const levels: DropoffLevelRow[] = LEVELS.map((level) => ({
      level,
      users: levelCounts.get(level)?.users ?? 0,
      inactive: levelCounts.get(level)?.inactive ?? 0,
    }));

    const stepMap = new Map<number, DropoffStepRow>();
    for (const row of stepRows) {
      const step = clamp(Number(row._id), 1, 5);
      stepMap.set(step, {
        step,
        words: row.words ?? 0,
        learners: Array.isArray(row.users) ? row.users.length : 0,
        stuck: row.stuck ?? 0,
      });
    }
    const steps: DropoffStepRow[] = [1, 2, 3, 4, 5].map(
      (step) => stepMap.get(step) ?? { step, words: 0, learners: 0, stuck: 0 }
    );

    // "Gave up after a wrong review": the last day on record included a wrong
    // answer and the learner has not been back for a week.
    let inactiveUsers = 0;
    let abandonedAfterWrong = 0;
    for (const [userId, date] of lastDateByUser) {
      if (!date || date >= wrongCutoffKey) continue;
      inactiveUsers += 1;
      if ((lastWrongByUser.get(userId) ?? 0) > 0) abandonedAfterWrong += 1;
    }

    const totalsRow = totalsRows[0];
    const learnedWords = totalsRow?.words ?? 0;
    const masteredWords = totalsRow?.mastered ?? 0;

    return {
      levels,
      steps,
      postWrong: {
        inactiveUsers,
        abandonedAfterWrong,
        rate: inactiveUsers ? Math.round((abandonedAfterWrong / inactiveUsers) * 100) : 0,
        windowDays: 7,
      },
      totals: {
        learnersWithProgress: Array.isArray(totalsRow?.users) ? totalsRow.users.length : 0,
        learnedWords,
        masteredWords,
        completionRate: learnedWords ? Math.round((masteredWords / learnedWords) * 100) : 0,
      },
    };
  } catch (error) {
    console.error("[lexio] drop-off analytics failed:", error);
    return emptyDropoff();
  }
}
