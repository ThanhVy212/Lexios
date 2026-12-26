import { Schema, model, models } from "mongoose";

/** Per-user daily counters; the activity calendar reads straight from here. */
const StudyLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    date: { type: String, required: true },
    newWords: { type: Number, default: 0 },
    reviews: { type: Number, default: 0 },
    correct: { type: Number, default: 0 },
    wrong: { type: Number, default: 0 },
    spellingCorrect: { type: Number, default: 0 },
    spellingWrong: { type: Number, default: 0 },
    /** Finished game rounds, plus the daytime windows the answers fell into. */
    games: { type: Number, default: 0 },
    reviewAnswers: { type: Number, default: 0 },
    onTime: { type: Number, default: 0 },
    early: { type: Number, default: 0 },
    late: { type: Number, default: 0 },
    recovered: { type: Boolean, default: false },
  },
  { timestamps: false, versionKey: false }
);

StudyLogSchema.index({ userId: 1, date: 1 }, { unique: true });

export const StudyLogModel = models.StudyLog || model("StudyLog", StudyLogSchema);
