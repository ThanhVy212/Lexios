import { Schema, model, models } from "mongoose";

/**
 * One row per change made to a word from the admin console. The snapshot
 * (`before` / `after`) is what makes undo possible: restoring a revision writes
 * the old document back instead of trying to invert a patch.
 *
 * Rows are keyed by the same composite identity the word collections use —
 * `wordId` + `wordCollection` + `ownerId` — because personal words are scoped to
 * their owner and may share an id with a dictionary row. The stored column is
 * `wordCollection` rather than `collection` because Mongoose reserves that
 * pathname; the public `WordRevision.collection` field is mapped in
 * `word-history.ts`.
 */
const WordRevisionSchema = new Schema(
  {
    wordId: { type: String, required: true, index: true },
    wordCollection: { type: String, enum: ["dictionary", "personal"], required: true },
    ownerId: { type: String, default: "" },
    action: {
      type: String,
      enum: ["create", "update", "bulk", "delete", "restore"],
      required: true,
    },
    actorId: { type: String, default: "" },
    actorEmail: { type: String, default: "" },
    /** Short human-readable delta, e.g. "level: B1 → B2". */
    summary: { type: String, default: "" },
    changedFields: { type: [String], default: [] },
    /** Full word snapshot before the change; null for a create. */
    before: { type: Schema.Types.Mixed, default: null },
    /** Full word snapshot after the change; null for a delete. */
    after: { type: Schema.Types.Mixed, default: null },
    /** Groups the rows written by one bulk action so they can be undone together. */
    groupId: { type: String, default: "" },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, versionKey: false, collection: "word_revisions" }
);

WordRevisionSchema.index({ wordId: 1, wordCollection: 1, ownerId: 1, createdAt: -1 });
WordRevisionSchema.index({ groupId: 1 });
WordRevisionSchema.index({ createdAt: -1 });

export const WordRevisionModel =
  models.WordRevision || model("WordRevision", WordRevisionSchema);
