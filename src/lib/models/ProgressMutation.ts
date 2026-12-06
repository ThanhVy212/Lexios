import { Schema, model, models } from "mongoose";

/**
 * One row per accepted client mutation. The unique index makes a replay of the
 * same queued answer a no-op, so reconnecting twice (or a retry racing the
 * original request) cannot count a word twice.
 *
 * Rows only need to outlive a realistic offline window; the TTL index removes
 * old reservations after 30 days.
 */
const ProgressMutationSchema = new Schema(
  {
    userId: { type: String, required: true },
    mutationId: { type: String, required: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, versionKey: false }
);

ProgressMutationSchema.index({ userId: 1, mutationId: 1 }, { unique: true });
ProgressMutationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export const ProgressMutationModel =
  models.ProgressMutation || model("ProgressMutation", ProgressMutationSchema);
