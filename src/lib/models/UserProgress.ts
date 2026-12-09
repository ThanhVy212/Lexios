import { Schema, model, models } from "mongoose";

/** One record per (user, word) pair — the Golden review state of that word. */
const UserProgressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    wordId: { type: String, required: true },
    step: { type: Number, default: 1, min: 1, max: 5 },
    mastered: { type: Boolean, default: false },
    learnedAt: { type: Date, required: true },
    lastReviewedAt: { type: Date, required: true },
    nextReviewAt: { type: String, default: "" },
    timesCorrect: { type: Number, default: 0 },
    timesWrong: { type: Number, default: 0 },
    lastResult: { type: String, enum: ["correct", "wrong"], default: "correct" },
    /** Level the word fell from after a wrong answer; cleared once restored. */
    recoveryStep: { type: Number, default: 0, min: 0, max: 5 },
    /** Cached word metadata so dashboards never re-fetch every learned word. */
    level: { type: String, default: "" },
    topic: { type: String, default: "" },
    word: { type: String, default: "" },
  },
  { timestamps: false, versionKey: false }
);

UserProgressSchema.index({ userId: 1, wordId: 1 }, { unique: true });

export const UserProgressModel = models.UserProgress || model("UserProgress", UserProgressSchema);
