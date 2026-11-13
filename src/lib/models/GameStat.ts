import { Schema, model, models } from "mongoose";

/**
 * One row per (account, game mode). Every finished round adds a play; the
 * accuracy fields accumulate so the game achievements never have to replay
 * the whole history.
 */
const GameStatSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    mode: { type: String, required: true },
    plays: { type: Number, default: 0 },
    correct: { type: Number, default: 0 },
    wrong: { type: Number, default: 0 },
    /** Best single-round score, used by the speed-quiz milestone. */
    bestScore: { type: Number, default: 0 },
    /** Rounds finished without a single mistake. */
    perfectRuns: { type: Number, default: 0 },
    lastPlayedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, versionKey: false }
);

GameStatSchema.index({ userId: 1, mode: 1 }, { unique: true });

export const GameStatModel = models.GameStat || model("GameStat", GameStatSchema);

/**
 * Streak counters that cannot be derived from the activity calendar: clean
 * game rounds in a row and clean review answers in a row.
 */
const UserStatSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    perfectRunStreak: { type: Number, default: 0 },
    bestPerfectRunStreak: { type: Number, default: 0 },
    reviewAnswerStreak: { type: Number, default: 0 },
    bestReviewAnswerStreak: { type: Number, default: 0 },
  },
  { timestamps: false, versionKey: false }
);

export const UserStatModel = models.UserStat || model("UserStat", UserStatSchema);
