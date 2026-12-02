import { Schema, model, models } from "mongoose";

/**
 * Per-account storage counters. Kept out of the user document so the auth
 * payload stays small and quota reads never select password fields.
 */
const UserUsageSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    images: { type: Number, default: 0, min: 0 },
    bytes: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, versionKey: false }
);

export const UserUsageModel = models.UserUsage || model("UserUsage", UserUsageSchema);
