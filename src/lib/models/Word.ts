import { Schema, model, models } from "mongoose";

const WordSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    word: { type: String, required: true, index: true },
    phoneticUs: { type: String, default: "" },
    phoneticUk: { type: String, default: "" },
    meaning: { type: String, required: true },
    meaningEn: { type: String, default: "" },
    /** Where `meaningEn` came from: a dictionary lookup or a translation. */
    meaningEnSource: { type: String, default: "" },
    meaningZh: { type: String, default: "" },
    definition: { type: String, default: "" },
    example: { type: String, default: "" },
    exampleTranslation: { type: String, default: "" },
    level: { type: String, required: true, index: true },
    topic: { type: String, required: true, index: true },
    partOfSpeech: { type: String, default: "word" },
    posClass: { type: String, default: "other", index: true },
    type: { type: String, default: "word", index: true },
    imageUrl: { type: String, default: "" },
    imageCredit: { type: String, default: "" },
    audioUs: { type: String, default: "" },
    audioUk: { type: String, default: "" },
    synonyms: { type: [String], default: [] },
    antonyms: { type: [String], default: [] },
    collocations: { type: [String], default: [] },
    source: { type: String, default: "manual", index: true },
    createdAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: false, versionKey: false }
);

WordSchema.index({ word: "text", meaning: "text", definition: "text", example: "text" });
WordSchema.index({ level: 1, topic: 1, source: 1 });

export const WordModel = models.Word || model("Word", WordSchema);
