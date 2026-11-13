import { connectDB } from "@/lib/db";
import { UserStatModel } from "@/lib/models/GameStat";

/**
 * The two streaks that cannot be read back from the activity calendar: game
 * rounds finished without a mistake, and correct review answers in a row.
 * Both live in one document so a write is a single round trip.
 */

interface StoredStat {
  perfectRunStreak?: number;
  bestPerfectRunStreak?: number;
  reviewAnswerStreak?: number;
  bestReviewAnswerStreak?: number;
}

async function readStat(userId: string): Promise<StoredStat> {
  await connectDB();
  const stat = await UserStatModel.findOneAndUpdate(
    { userId },
    {
      $setOnInsert: {
        perfectRunStreak: 0,
        bestPerfectRunStreak: 0,
        reviewAnswerStreak: 0,
        bestReviewAnswerStreak: 0,
      },
    },
    { upsert: true, new: true }
  ).lean<StoredStat | null>();
  return stat ?? {};
}

/** A round with no mistakes extends the run; anything else resets it. */
export async function recordGameRoundStreak(userId: string, perfect: boolean) {
  const stat = await readStat(userId);
  const run = perfect ? (stat.perfectRunStreak ?? 0) + 1 : 0;
  await UserStatModel.updateOne(
    { userId },
    {
      $set: {
        perfectRunStreak: run,
        bestPerfectRunStreak: Math.max(stat.bestPerfectRunStreak ?? 0, run),
      },
    }
  );
}

/** Every Golden-review answer moves the "answers in a row" counter. */
export async function recordReviewAnswerStreak(userId: string, correct: boolean) {
  const stat = await readStat(userId);
  const run = correct ? (stat.reviewAnswerStreak ?? 0) + 1 : 0;
  await UserStatModel.updateOne(
    { userId },
    {
      $set: {
        reviewAnswerStreak: run,
        bestReviewAnswerStreak: Math.max(stat.bestReviewAnswerStreak ?? 0, run),
      },
    }
  );
}
