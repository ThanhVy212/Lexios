import { Schema, model, models } from "mongoose";

/**
 * Edits the admin manager makes to the code-defined achievement catalogue.
 *
 * The catalogue itself stays in `src/lib/achievements.ts` — the metric behind a
 * plate is a function, not data, so it cannot live in a document. This
 * collection only stores overrides for one id: renamed/reworded text, a new
 * target or rarity, and a soft-delete flag. Reads merge the rows over the code
 * catalogue, which keeps ids (and therefore claims) stable, and a delete can be
 * undone instead of losing the plate.
 */
const TextSchema = new Schema(
  {
    vi: { type: String, default: "" },
    en: { type: String, default: "" },
    zh: { type: String, default: "" },
  },
  { _id: false }
);

const AchievementOverrideSchema = new Schema(
  {
    /** The catalogue id this row patches (`streak-3`, `mythic-all-star`, ...). */
    id: { type: String, required: true, unique: true },
    name: { type: TextSchema, default: undefined },
    how: { type: TextSchema, default: undefined },
    target: { type: Number, default: undefined },
    rarity: { type: String, default: undefined },
    /** Soft delete: hidden from learners, still visible in the admin list. */
    deleted: { type: Boolean, default: false },
    updatedAt: { type: Date, default: Date.now },
  },
  { versionKey: false, collection: "achievement_overrides" }
);

export const AchievementOverrideModel =
  models.AchievementOverride || model("AchievementOverride", AchievementOverrideSchema);
