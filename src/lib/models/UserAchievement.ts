import { Schema, model, models } from "mongoose";

/**
 * One document per account. Only *claims* are stored — a sparse list, not one
 * row per catalogue entry:
 *
 *   { userId, claims: [{ id, claimedAt }], showcase: ["id", ...] }
 *
 * An unclaimed plate has nothing to persist: its progress is recomputed from
 * the activity data (study logs, word progress, game stats) on every read. That
 * keeps the document small, means a new achievement needs no backfill, and
 * removes the seeding write that used to happen on the first read.
 *
 * `showcase` holds at most five claimed ids, in slot order. The store validates
 * it against `claims` so an unclaimed plate can never reach a profile.
 */
const AchievementClaimSchema = new Schema(
  {
    id: { type: String, required: true },
    claimedAt: { type: Date, required: true },
  },
  { _id: false }
);

const UserAchievementSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    claims: { type: [AchievementClaimSchema], default: [] },
    /** Claimed ids chosen for the profile, in slot order (at most five). */
    showcase: { type: [String], default: [] },
  },
  { timestamps: true, versionKey: false, collection: "user_achievements" }
);

export const UserAchievementModel =
  models.UserAchievement || model("UserAchievement", UserAchievementSchema);
