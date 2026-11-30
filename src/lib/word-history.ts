import { connectDB } from "@/lib/db";
import { WordRevisionModel } from "@/lib/models/WordRevision";
import type { Word, WordRevision, WordRevisionAction } from "@/lib/types";

/**
 * Every field a word snapshot carries. Ownership markers (`personal`,
 * `ownerId`, `collection`) and Mongo's `_id` are intentionally excluded: the
 * revision row already stores that identity separately.
 */
const SNAPSHOT_FIELDS: Array<keyof Word> = [
  "id",
  "word",
  "phoneticUs",
  "phoneticUk",
  "meaning",
  "meaningEn",
  "meaningZh",
  "definition",
  "example",
  "exampleTranslation",
  "level",
  "topic",
  "partOfSpeech",
  "posClass",
  "type",
  "imageUrl",
  "imageCredit",
  "audioUs",
  "audioUk",
  "synonyms",
  "antonyms",
  "collocations",
  "source",
  "createdAt",
];

/** Fields undo is allowed to write back; identity columns stay untouched. */
const RESTORABLE_FIELDS = SNAPSHOT_FIELDS.filter(
  (field) => field !== "id" && field !== "source" && field !== "createdAt"
);

export interface RevisionActor {
  id: string;
  email: string;
}

export interface RecordRevisionInput {
  wordId: string;
  collection: "dictionary" | "personal";
  ownerId?: string;
  action: WordRevisionAction;
  actor?: RevisionActor;
  before?: Partial<Word> | null;
  after?: Partial<Word> | null;
  groupId?: string;
  /** Overrides the generated summary (used by restore and bulk actions). */
  summary?: string;
}

export function wordSnapshot(word: Partial<Word> | null | undefined): Partial<Word> | null {
  if (!word) return null;
  const snapshot: Record<string, unknown> = {};
  for (const field of SNAPSHOT_FIELDS) {
    if (word[field] !== undefined) snapshot[field] = word[field];
  }
  return snapshot as Partial<Word>;
}

function sameValue(a: unknown, b: unknown) {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
  return (a ?? "") === (b ?? "");
}

export function changedWordFields(
  before: Partial<Word> | null | undefined,
  after: Partial<Word> | null | undefined
) {
  const fields: string[] = [];
  for (const field of SNAPSHOT_FIELDS) {
    if (!sameValue(before?.[field], after?.[field])) fields.push(field);
  }
  return fields;
}

function shortValue(value: unknown) {
  if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
  const text = String(value ?? "").trim();
  if (!text) return "—";
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

export function describeWordChanges(
  before: Partial<Word> | null | undefined,
  after: Partial<Word> | null | undefined,
  changedFields: string[]
) {
  if (!before && after) return "created";
  if (before && !after) return "deleted";
  if (!changedFields.length) return "no changes";
  const parts = changedFields.slice(0, 3).map((field) => {
    const key = field as keyof Word;
    return `${field}: ${shortValue(before?.[key])} → ${shortValue(after?.[key])}`;
  });
  if (changedFields.length > 3) parts.push(`+${changedFields.length - 3} more`);
  return parts.join(" · ");
}

/** History writes are best-effort: a failed audit row must not fail the edit. */
export async function recordWordRevision(input: RecordRevisionInput) {
  try {
    await connectDB();
    const before = wordSnapshot(input.before);
    const after = wordSnapshot(input.after);
    const changedFields = changedWordFields(before, after);
    await WordRevisionModel.create({
      wordId: input.wordId,
      wordCollection: input.collection,
      ownerId: input.ownerId ?? "",
      action: input.action,
      actorId: input.actor?.id ?? "",
      actorEmail: input.actor?.email ?? "",
      summary: input.summary ?? describeWordChanges(before, after, changedFields),
      changedFields,
      before,
      after,
      groupId: input.groupId ?? "",
    });
  } catch (error) {
    console.error("[lexio] word revision write failed:", error);
  }
}

/** One insert for a whole bulk action instead of N round trips. */
export async function recordWordRevisions(inputs: RecordRevisionInput[]) {
  if (!inputs.length) return;
  try {
    await connectDB();
    const rows = inputs.map((input) => {
      const before = wordSnapshot(input.before);
      const after = wordSnapshot(input.after);
      const changedFields = changedWordFields(before, after);
      return {
        wordId: input.wordId,
        wordCollection: input.collection,
        ownerId: input.ownerId ?? "",
        action: input.action,
        actorId: input.actor?.id ?? "",
        actorEmail: input.actor?.email ?? "",
        summary: input.summary ?? describeWordChanges(before, after, changedFields),
        changedFields,
        before,
        after,
        groupId: input.groupId ?? "",
      };
    });
    await WordRevisionModel.insertMany(rows, { ordered: false });
  } catch (error) {
    console.error("[lexio] bulk word revision write failed:", error);
  }
}

function toRevision(row: Record<string, unknown>): WordRevision {
  return {
    id: String(row._id ?? ""),
    wordId: String(row.wordId ?? ""),
    collection: row.wordCollection === "personal" ? "personal" : "dictionary",
    ownerId: typeof row.ownerId === "string" && row.ownerId ? row.ownerId : undefined,
    action: (row.action as WordRevisionAction) ?? "update",
    actorId: String(row.actorId ?? ""),
    actorEmail: String(row.actorEmail ?? ""),
    summary: String(row.summary ?? ""),
    changedFields: Array.isArray(row.changedFields) ? (row.changedFields as string[]) : [],
    before: (row.before as Partial<Word> | null) ?? null,
    after: (row.after as Partial<Word> | null) ?? null,
    groupId: typeof row.groupId === "string" && row.groupId ? row.groupId : undefined,
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : String(row.createdAt ?? new Date().toISOString()),
  };
}

export async function getWordRevisions(
  wordId: string,
  collection: "dictionary" | "personal",
  ownerId = "",
  limit = 50
): Promise<WordRevision[]> {
  try {
    await connectDB();
    const rows = await WordRevisionModel.find(
      { wordId, wordCollection: collection, ownerId },
      {
        wordId: 1,
        wordCollection: 1,
        ownerId: 1,
        action: 1,
        actorId: 1,
        actorEmail: 1,
        summary: 1,
        changedFields: 1,
        before: 1,
        after: 1,
        groupId: 1,
        createdAt: 1,
      }
    )
      .sort({ createdAt: -1 })
      .limit(Math.min(200, Math.max(1, limit)))
      .lean<Record<string, unknown>[]>();
    return rows.map(toRevision);
  } catch (error) {
    console.error("[lexio] word history read failed:", error);
    return [];
  }
}

export async function getWordRevision(id: string): Promise<WordRevision | null> {
  try {
    await connectDB();
    const row = await WordRevisionModel.findById(id).lean<Record<string, unknown> | null>();
    return row ? toRevision(row) : null;
  } catch (error) {
    console.error("[lexio] word revision read failed:", error);
    return null;
  }
}

/** Builds the `$set` payload for an undo, keeping only content fields. */
export function restorableSnapshot(snapshot: Partial<Word> | null | undefined) {
  if (!snapshot) return null;
  const clean: Record<string, unknown> = {};
  for (const field of RESTORABLE_FIELDS) {
    if (snapshot[field] !== undefined) clean[field] = snapshot[field];
  }
  return clean;
}
