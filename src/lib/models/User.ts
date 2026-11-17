import { Schema, model, models } from "mongoose";
import { DEFAULT_SETTINGS } from "@/lib/types";

const SettingsSchema = new Schema(
  {
    language: { type: String, enum: ["vi", "en", "zh"], default: DEFAULT_SETTINGS.language },
    accent: { type: String, enum: ["us", "uk"], default: DEFAULT_SETTINGS.accent },
    voice: {
      type: String,
      enum: ["roger", "eric", "daniel", "sarah", "jessica", "alice"],
      default: DEFAULT_SETTINGS.voice,
    },
    rate: { type: Number, default: DEFAULT_SETTINGS.rate, min: 0.5, max: 2 },
    dailyGoal: { type: Number, default: DEFAULT_SETTINGS.dailyGoal, min: 1, max: 500 },
    theme: { type: String, enum: ["light", "dark"], default: DEFAULT_SETTINGS.theme },
    masterVolume: { type: Number, default: DEFAULT_SETTINGS.masterVolume, min: 0, max: 1 },
    voiceVolume: { type: Number, default: DEFAULT_SETTINGS.voiceVolume, min: 0, max: 1 },
    sfxVolume: { type: Number, default: DEFAULT_SETTINGS.sfxVolume, min: 0, max: 1 },
    dictionaryCollection: {
      type: String,
      enum: ["all", "system", "personal", "learned", "mastered", "due"],
      default: DEFAULT_SETTINGS.dictionaryCollection,
    },
    studyCollection: {
      type: String,
      enum: ["all", "system", "personal", "learned", "mastered", "due"],
      default: DEFAULT_SETTINGS.studyCollection,
    },
  },
  { _id: false }
);

const UserSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, index: true, lowercase: true, trim: true },
    /** Empty for Google-only accounts; never selected unless explicitly requested. */
    passwordHash: { type: String, default: "", select: false },
    name: { type: String, default: "", trim: true },
    avatar: { type: String, default: "" },
    provider: { type: String, enum: ["local", "google"], default: "local", index: true },
    googleId: { type: String, default: "", index: true },
    role: { type: String, enum: ["user", "admin"], default: "user", index: true },
    settings: { type: SettingsSchema, default: () => ({ ...DEFAULT_SETTINGS }) },
    createdAt: { type: Date, default: () => new Date() },
    lastLoginAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, versionKey: false }
);

/** A Google account and a password account must never both own the same address. */
UserSchema.index({ googleId: 1 }, { sparse: true });

export const UserModel = models.User || model("User", UserSchema);
