import { Schema, model, models } from "mongoose";

const UserDeckSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String, default: "" },
    color: { type: String, default: "#6C4CF1" },
    tags: { type: [String], default: [] },
    wordIds: { type: [String], default: [] },
    createdAt: { type: String, default: () => new Date().toISOString() },
    updatedAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: false, versionKey: false }
);

UserDeckSchema.index({ userId: 1, createdAt: -1 });
UserDeckSchema.index({ userId: 1, tags: 1 });

export const UserDeckModel = models.UserDeck || model("UserDeck", UserDeckSchema);
