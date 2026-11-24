import { Schema, model, models } from "mongoose";

const WordReportSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    wordId: { type: String, required: true, index: true },
    word: { type: String, required: true, index: true },
    reason: {
      type: String,
      required: true,
      enum: [
        "wrong_meaning",
        "broken_audio",
        "typo",
        "bad_example",
        "wrong_topic",
        "wrong_level",
        "wrong_pos",
        "wrong_image",
        "wrong_level_topic",
        "other",
      ],
      index: true,
    },
    description: { type: String, default: "" },
    suggestedCorrection: { type: String, default: "" },
    userId: { type: String, default: "", index: true },
    userEmail: { type: String, default: "" },
    status: {
      type: String,
      required: true,
      enum: ["pending", "resolved", "dismissed"],
      default: "pending",
      index: true,
    },
    adminNote: { type: String, default: "" },
    resolvedAt: { type: String, default: "" },
    createdAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: false, versionKey: false }
);

WordReportSchema.index({ status: 1, createdAt: -1 });

export const WordReportModel = models.WordReport || model("WordReport", WordReportSchema);
