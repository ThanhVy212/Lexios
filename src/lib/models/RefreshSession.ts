import { Schema, model, models } from "mongoose";

/**
 * One document per active refresh token. The raw token only ever lives in the
 * client's httpOnly cookie; the database keeps a SHA-256 hash so a dump cannot
 * be replayed.
 */
const RefreshSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    /**
     * The hash this session used before its last rotation. Kept briefly so a
     * request that raced with the rotation can still resolve the account
     * instead of reporting a guest session.
     */
    previousTokenHash: { type: String, default: "", index: true },
    expiresAt: { type: Date, required: true },
    createdAt: { type: Date, default: () => new Date() },
    lastUsedAt: { type: Date, default: () => new Date() },
    userAgent: { type: String, default: "" },
    ip: { type: String, default: "" },
  },
  { timestamps: false, versionKey: false }
);

/** Mongo removes expired sessions on its own. */
RefreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshSessionModel = models.RefreshSession || model("RefreshSession", RefreshSessionSchema);
