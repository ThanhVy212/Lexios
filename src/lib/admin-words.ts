import type { Collection, Document } from "mongodb";
import { connectDB } from "@/lib/db";
import { UserModel } from "@/lib/models/User";
import { UserProgressModel } from "@/lib/models/UserProgress";
import { createWord, ensureSeeded, updateWord } from "@/lib/server-words";
import type { AdminWord, AdminWordsResponse, AdminWordScope, Word } from "@/lib/types";
import {
  USER_WORDS_COLLECTION,
  deleteUserWord,
  ensureUserWordsCollection,
  insertUserWord,
  updateUserWord,
} from "@/lib/user-words";
import { forgetWordProgress } from "@/lib/user-progress";
import { forgetUploadedAsset, forgetUploadedAssets } from "@/lib/uploaded-assets";
import type { WordImportRow } from "@/lib/admin-word-excel";
import { InputError, clampInteger, searchText } from "@/lib/validation";
import { parseWordCreate, parseWordPatch, requireWordCore } from "@/lib/word-input";
import {
  changedWordFields,
  getWordRevision,
  recordWordRevision,
  recordWordRevisions,
  restorableSnapshot,
  wordSnapshot,
  type RecordRevisionInput,
  type RevisionActor,
} from "@/lib/word-history";

/**
 * Admin reads across both word collections at once. The shared dictionary has
 * no owner, while `user_words` rows are scoped by `userId`; the union below
 * tags every row with its collection so the manager can show (and edit) both
 * without merging two independent paginations in memory.
 */

const DICTIONARY_COLLECTION = "words";

export interface AdminWordQuery {
  q?: string;
  level?: string;
  topic?: string;
  source?: string;
  scope?: AdminWordScope;
  sort?: "az" | "za" | "level" | "newest";
  page?: number;
  limit?: number;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function searchScoreExpression(cleanQ: string, escapedQ: string) {
  return {
    $switch: {
      branches: [
        {
          case: { $eq: [{ $toLower: { $ifNull: ["$word", ""] } }, cleanQ] },
          then: 1,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$word", ""] },
              regex: `^${escapedQ}`,
              options: "i",
            },
          },
          then: 2,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$word", ""] },
              regex: escapedQ,
              options: "i",
            },
          },
          then: 3,
        },
        {
          case: {
            $eq: [{ $toLower: { $ifNull: ["$meaning", ""] } }, cleanQ],
          },
          then: 4,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$meaning", ""] },
              regex: escapedQ,
              options: "i",
            },
          },
          then: 5,
        },
        {
          case: {
            $regexMatch: {
              input: { $ifNull: ["$definition", ""] },
              regex: escapedQ,
              options: "i",
            },
          },
          then: 6,
        },
        {
          case: {
            $or: [
              {
                $regexMatch: {
                  input: { $ifNull: ["$example", ""] },
                  regex: escapedQ,
                  options: "i",
                },
              },
              {
                $regexMatch: {
                  input: { $ifNull: ["$exampleTranslation", ""] },
                  regex: escapedQ,
                  options: "i",
                },
              },
            ],
          },
          then: 7,
        },
      ],
      default: 8,
    },
  };
}

function buildMatch(query: AdminWordQuery) {
  const filter: Record<string, unknown> = {};
  if (query.level && query.level !== "all") filter.level = query.level;
  if (query.topic && query.topic !== "all") filter.topic = query.topic;
  if (query.source && query.source !== "all") filter.source = query.source;
  const search = searchText(query.q);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { word: rx },
      { meaning: rx },
      { definition: rx },
      { example: rx },
      { exampleTranslation: rx },
    ];
  }
  return filter;
}

function dictionaryPipeline(match: Record<string, unknown>) {
  return [{ $match: match }, { $addFields: { __collection: "dictionary" } }];
}

function personalPipeline(match: Record<string, unknown>) {
  return [{ $match: match }, { $addFields: { __collection: "personal" } }];
}

async function collection(name: string): Promise<Collection<Document> | null> {
  const db = await connectDB();
  return db?.connection.db?.collection(name) ?? null;
}

/** Strips the aggregation-only fields and tags each row with its collection. */
function toAdminWords(rows: Document[]): AdminWord[] {
  return rows.map((row) => {
    const record = { ...row } as Document;
    const collectionName: AdminWord["collection"] =
      record.__collection === "personal" ? "personal" : "dictionary";
    const ownerId = typeof record.userId === "string" ? record.userId : undefined;
    delete record.__collection;
    delete record.userId;
    return { ...(record as unknown as Word), collection: collectionName, ownerId };
  });
}

function scopePipeline(scope: AdminWordScope, match: Record<string, unknown>) {
  if (scope === "personal") return personalPipeline(match);
  if (scope === "dictionary") return dictionaryPipeline(match);
  return [
    ...dictionaryPipeline(match),
    { $unionWith: { coll: USER_WORDS_COLLECTION, pipeline: personalPipeline(match) } },
  ];
}

const SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  az: { word: 1 },
  za: { word: -1 },
  level: { level: 1, word: 1 },
  newest: { createdAt: -1 },
};

export async function getAdminWords(query: AdminWordQuery = {}): Promise<AdminWordsResponse> {
  const page = clampInteger(query.page, 1, 1, 1_000_000);
  const limit = clampInteger(query.limit, 20, 1, 100);
  const empty: AdminWordsResponse = { words: [], total: 0, page, limit, hasMore: false };

  await ensureSeeded();
  await ensureUserWordsCollection();

  const scope = query.scope ?? "all";
  const match = buildMatch(query);
  // The two scopes read different collections: `words` is the shared
  // dictionary, `user_words` holds every learner's own rows. Only "all" unions
  // them; a scoped read must never fall back to the other collection.
  const dictionaryCollection = await collection(DICTIONARY_COLLECTION);
  const personalCollection =
    scope === "personal" ? await collection(USER_WORDS_COLLECTION) : null;
  const source = scope === "personal" ? personalCollection : dictionaryCollection;
  if (!source) return empty;

  const search = searchText(query.q);
  const hasSearch = Boolean(search);
  const cleanQ = search.toLowerCase();
  const escapedQ = escapeRegex(search);

  const pipeline = scopePipeline(scope, match);
  const userSort = SORT_MAP[query.sort ?? "newest"] ?? SORT_MAP.newest;
  const sort = hasSearch ? { __searchScore: 1 as const, ...userSort } : userSort;

  const dataPipeline: Record<string, unknown>[] = [...pipeline];
  if (hasSearch) {
    dataPipeline.push({
      $addFields: {
        __searchScore: searchScoreExpression(cleanQ, escapedQ),
      },
    });
  }
  dataPipeline.push(
    { $sort: sort },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    { $project: { _id: 0, __searchScore: 0 } }
  );

  try {
    const [countRows, rows] = await Promise.all([
      source.aggregate([...pipeline, { $count: "total" }]).toArray(),
      source.aggregate(dataPipeline).toArray(),
    ]);

    const total = (countRows[0]?.total as number | undefined) ?? 0;
    const words = toAdminWords(rows);

    // One lookup for the whole page keeps the owner column cheap to render.
    const owners = new Set(words.map((word) => word.ownerId).filter((id): id is string => Boolean(id)));
    if (owners.size) {
      const users = (await UserModel.find(
        { _id: { $in: Array.from(owners) } },
        { email: 1 }
      ).lean()) as unknown as { _id: { toString(): string }; email: string }[];
      const emails = new Map(users.map((user) => [user._id.toString(), user.email]));
      for (const word of words) {
        if (word.ownerId) word.ownerEmail = emails.get(word.ownerId) ?? "";
      }
    }

    return {
      words: words as AdminWord[],
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  } catch (error) {
    console.error("[lexio] admin word read failed:", error);
    return empty;
  }
}

/** Reads one word together with the collection it lives in. */
async function readAdminWordDoc(
  id: string,
  ownerId?: string
): Promise<{ word: Word; collection: "dictionary" | "personal" } | null> {
  if (ownerId) {
    const personal = await collection(USER_WORDS_COLLECTION);
    if (!personal) return null;
    const doc = await personal.findOne(
      { userId: ownerId, id },
      { projection: { _id: 0, userId: 0 } }
    );
    return doc ? { word: doc as unknown as Word, collection: "personal" } : null;
  }
  const dictionary = await collection(DICTIONARY_COLLECTION);
  if (!dictionary) return null;
  const doc = await dictionary.findOne({ id }, { projection: { _id: 0 } });
  return doc ? { word: doc as unknown as Word, collection: "dictionary" } : null;
}

/**
 * Word level/topic is cached on each progress row for dashboards. Rewriting a
 * word has to update that cache too, otherwise a bulk level change would leave
 * every learner's progress screen showing the old level.
 */
async function syncProgressMetadata(
  wordId: string,
  ownerId: string | undefined,
  word: Partial<Word>
) {
  const set: Record<string, string> = {};
  if (word.level) set.level = word.level;
  if (word.topic) set.topic = word.topic;
  if (word.word) set.word = word.word;
  if (!Object.keys(set).length) return;
  try {
    await UserProgressModel.updateMany(
      ownerId ? { userId: ownerId, wordId } : { wordId },
      { $set: set }
    );
  } catch (error) {
    console.error("[lexio] progress metadata sync failed:", error);
  }
}

async function syncProgressMetadataMany(
  wordIds: string[],
  ownerId: string | undefined,
  patch: Record<string, unknown>
) {
  const set: Record<string, string> = {};
  if (typeof patch.level === "string") set.level = patch.level;
  if (typeof patch.topic === "string") set.topic = patch.topic;
  if (!Object.keys(set).length || !wordIds.length) return;
  try {
    await UserProgressModel.updateMany(
      ownerId ? { userId: ownerId, wordId: { $in: wordIds } } : { wordId: { $in: wordIds } },
      { $set: set }
    );
  } catch (error) {
    console.error("[lexio] bulk progress metadata sync failed:", error);
  }
}

/** Admin-added words always land in the shared dictionary. */
export async function createAdminWord(
  input: Partial<Word>,
  actor?: RevisionActor
): Promise<Word> {
  const clean = parseWordCreate(input);
  const { word, meaning } = requireWordCore(clean);

  await ensureSeeded();
  const baseId = word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || `word-${Date.now().toString(36)}`;
  const wordsCollection = await collection(DICTIONARY_COLLECTION);
  if (!wordsCollection) throw new Error("MONGODB_URI is not configured");

  let id = baseId;
  if (await wordsCollection.findOne({ id }, { projection: { id: 1 } })) {
    id = `${baseId}-${Date.now().toString(36)}`;
  }

  const record: Word = {
    id,
    word,
    phoneticUs: clean.phoneticUs ?? "",
    phoneticUk: clean.phoneticUk ?? "",
    meaning,
    definition: clean.definition ?? "",
    example: clean.example ?? "",
    exampleTranslation: clean.exampleTranslation ?? "",
    level: clean.level ?? "B1",
    topic: clean.topic || "general",
    partOfSpeech: clean.partOfSpeech || "noun",
    posClass: clean.posClass,
    type: clean.type ?? (word.includes(" ") ? "phrase" : "word"),
    imageUrl: clean.imageUrl ?? "",
    imageCredit: clean.imageCredit ?? "",
    audioUs: clean.audioUs ?? "",
    audioUk: clean.audioUk ?? "",
    synonyms: clean.synonyms ?? [],
    antonyms: clean.antonyms ?? [],
    collocations: clean.collocations ?? [],
    source: "manual",
    createdAt: new Date().toISOString(),
  };

  const created = await createWord(record);
  await recordWordRevision({
    wordId: created.id,
    collection: "dictionary",
    action: "create",
    actor,
    before: null,
    after: created,
    summary: "created",
  });
  return created;
}

function cleanPatch(patch: Partial<Word>): Partial<Word> {
  const clean = parseWordPatch(patch);
  // A changed meaning invalidates both cached translations.
  if (typeof clean.meaning === "string") {
    clean.meaningEn = "";
    clean.meaningZh = "";
  }
  return clean;
}

export async function updateAdminWord(
  id: string,
  patch: Partial<Word>,
  ownerId?: string,
  actor?: RevisionActor
): Promise<Word | null> {
  const clean = cleanPatch(patch);
  const before = await readAdminWordDoc(id, ownerId);
  const updated = ownerId ? await updateUserWord(ownerId, id, clean) : await updateWord(id, clean);

  if (updated) {
    const changed = changedWordFields(before?.word, updated);
    if (changed.length) {
      await recordWordRevision({
        wordId: id,
        collection: ownerId ? "personal" : "dictionary",
        ownerId,
        action: "update",
        actor,
        before: before?.word ?? null,
        after: updated,
      });
      await syncProgressMetadata(id, ownerId, updated);
    }
  }
  return updated;
}

export async function deleteAdminWord(
  id: string,
  ownerId?: string,
  actor?: RevisionActor
) {
  const before = await readAdminWordDoc(id, ownerId);
  const imageUrl = before?.word.imageUrl;
  if (ownerId) {
    const deleted = await deleteUserWord(ownerId, id);
    if (deleted) await forgetWordProgress(ownerId, id);
    if (deleted) {
      await forgetUploadedAsset(ownerId, imageUrl);
      await recordWordRevision({
        wordId: id,
        collection: "personal",
        ownerId,
        action: "delete",
        actor,
        before: before?.word ?? null,
        after: null,
      });
    }
    return deleted;
  }
  const wordsCollection = await collection(DICTIONARY_COLLECTION);
  if (!wordsCollection) throw new Error("MONGODB_URI is not configured");
  const result = await wordsCollection.deleteOne({ id });
  if (result.deletedCount > 0) {
    await forgetUploadedAsset(undefined, imageUrl);
    await recordWordRevision({
      wordId: id,
      collection: "dictionary",
      action: "delete",
      actor,
      before: before?.word ?? null,
      after: null,
    });
  }
  return result.deletedCount > 0;
}

/* ------------------------------------------------------------ bulk editing */

export interface AdminBulkSelectionInput {
  /** Explicit rows picked in the table. */
  targets?: Array<{ id: string; ownerId?: string }>;
  /** Rows the manager unchecked after choosing "select all matching". */
  exclude?: Array<{ id: string; ownerId?: string }>;
  /** Apply to every row matching the current filters instead. */
  filter?: AdminWordQuery;
  selectAll?: boolean;
}

export interface AdminBulkUpdateInput extends AdminBulkSelectionInput {
  patch: Partial<Word>;
}

export interface AdminBulkUpdateResult {
  updated: number;
  failed: number;
  groupId: string;
}

export interface AdminBulkDeleteResult {
  deleted: number;
  failed: number;
  groupId: string;
}

const BULK_LIMIT = 2000;

/** Only these columns are safe to rewrite across a whole selection. */
const BULK_FIELDS: Array<keyof Word> = ["level", "topic", "type", "partOfSpeech"];

/** Resolves the current filter into concrete rows, capped so a stray click
 * cannot stream the entire dictionary into memory. */
async function collectBulkTargets(query: AdminWordQuery, limit: number) {
  const scope = query.scope ?? "all";
  const match = buildMatch(query);
  const dictionaryCollection = await collection(DICTIONARY_COLLECTION);
  if (!dictionaryCollection) return [];
  const rows = await dictionaryCollection
    .aggregate([
      ...scopePipeline(scope, match),
      { $project: { id: 1, userId: 1, __collection: 1 } },
      { $limit: limit },
    ])
    .toArray();

  return rows
    .map((row) => ({
      id: String(row.id ?? ""),
      ownerId:
        row.__collection === "personal" && row.userId ? String(row.userId) : undefined,
    }))
    .filter((target) => target.id);
}

/**
 * Turns a selection request into the concrete rows to write. `selectAll`
 * expands the current filter first, then explicit exclusions are subtracted so
 * unchecking one row never narrows the action to the loaded page.
 */
async function resolveBulkTargets(input: AdminBulkSelectionInput) {
  let targets = input.targets ?? [];
  if (input.selectAll) {
    targets = await collectBulkTargets(input.filter ?? {}, BULK_LIMIT);
  }
  if (input.exclude?.length) {
    const excluded = new Set(
      input.exclude.map((target) => `${target.ownerId ?? ""}|${target.id}`)
    );
    targets = targets.filter(
      (target) => !excluded.has(`${target.ownerId ?? ""}|${target.id}`)
    );
  }

  const seen = new Set<string>();
  return targets
    .filter((target) => target.id)
    .filter((target) => {
      const key = `${target.ownerId ?? ""}|${target.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, BULK_LIMIT);
}

function groupBulkTargets(targets: Array<{ id: string; ownerId?: string }>) {
  const dictionaryIds: string[] = [];
  const byOwner = new Map<string, string[]>();
  for (const target of targets) {
    if (target.ownerId) {
      const list = byOwner.get(target.ownerId) ?? [];
      list.push(target.id);
      byOwner.set(target.ownerId, list);
    } else {
      dictionaryIds.push(target.id);
    }
  }
  return { dictionaryIds, byOwner };
}

export async function bulkUpdateAdminWords(
  input: AdminBulkUpdateInput,
  actor?: RevisionActor
): Promise<AdminBulkUpdateResult> {
  const clean = cleanPatch(input.patch);
  const patch: Record<string, unknown> = {};
  for (const field of BULK_FIELDS) {
    if (clean[field] !== undefined) patch[field] = clean[field];
  }
  if (!Object.keys(patch).length) {
    throw new InputError("Choose at least one field to update");
  }

  const unique = await resolveBulkTargets(input);

  const groupId = `bulk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const { dictionaryIds, byOwner } = groupBulkTargets(unique);

  let updated = 0;
  let failed = 0;
  const revisions: RecordRevisionInput[] = [];

  const applyToGroup = async (
    docs: Document[],
    afterById: Map<string, Document>,
    collectionName: "dictionary" | "personal",
    ownerId?: string
  ) => {
    for (const before of docs) {
      const after = afterById.get(String(before.id));
      if (!after) {
        failed += 1;
        continue;
      }
      const changed = changedWordFields(
        before as unknown as Word,
        after as unknown as Word
      );
      if (!changed.length) continue;
      updated += 1;
      revisions.push({
        wordId: String(before.id),
        collection: collectionName,
        ownerId,
        action: "bulk",
        actor,
        before: before as unknown as Word,
        after: after as unknown as Word,
        groupId,
      });
    }
  };

  if (dictionaryIds.length) {
    const wordsCollection = await collection(DICTIONARY_COLLECTION);
    if (!wordsCollection) {
      failed += dictionaryIds.length;
    } else {
      const beforeDocs = await wordsCollection
        .find({ id: { $in: dictionaryIds } }, { projection: { _id: 0 } })
        .toArray();
      await wordsCollection.updateMany({ id: { $in: dictionaryIds } }, { $set: patch });
      const afterDocs = await wordsCollection
        .find({ id: { $in: dictionaryIds } }, { projection: { _id: 0 } })
        .toArray();
      await applyToGroup(
        beforeDocs,
        new Map(afterDocs.map((doc) => [String(doc.id), doc])),
        "dictionary"
      );
      await syncProgressMetadataMany(dictionaryIds, undefined, patch);
    }
  }

  for (const [ownerId, ids] of byOwner) {
    const personal = await collection(USER_WORDS_COLLECTION);
    if (!personal) {
      failed += ids.length;
      continue;
    }
    const beforeDocs = await personal
      .find({ userId: ownerId, id: { $in: ids } }, { projection: { _id: 0, userId: 0 } })
      .toArray();
    await personal.updateMany({ userId: ownerId, id: { $in: ids } }, { $set: patch });
    const afterDocs = await personal
      .find({ userId: ownerId, id: { $in: ids } }, { projection: { _id: 0, userId: 0 } })
      .toArray();
    await applyToGroup(
      beforeDocs,
      new Map(afterDocs.map((doc) => [String(doc.id), doc])),
      "personal",
      ownerId
    );
    await syncProgressMetadataMany(ids, ownerId, patch);
  }

  await recordWordRevisions(revisions);
  return { updated, failed, groupId };
}

/**
 * Removes every selected word in one pass. Personal progress is cleared with
 * the word; dictionary progress is left untouched, matching the single-word
 * delete path (and avoiding wiping a personal word that shares the same id).
 */
export async function bulkDeleteAdminWords(
  input: AdminBulkSelectionInput,
  actor?: RevisionActor
): Promise<AdminBulkDeleteResult> {
  const unique = await resolveBulkTargets(input);
  const groupId = `bulk-del-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const { dictionaryIds, byOwner } = groupBulkTargets(unique);

  let deleted = 0;
  let failed = 0;
  const revisions: RecordRevisionInput[] = [];
  const assets: Array<{ userId?: string; imageUrl?: string }> = [];

  if (dictionaryIds.length) {
    const wordsCollection = await collection(DICTIONARY_COLLECTION);
    if (!wordsCollection) {
      failed += dictionaryIds.length;
    } else {
      const docs = await wordsCollection
        .find({ id: { $in: dictionaryIds } }, { projection: { _id: 0 } })
        .toArray();
      if (docs.length) {
        await wordsCollection.deleteMany({ id: { $in: dictionaryIds } });
      }
      for (const doc of docs) {
        assets.push({ imageUrl: typeof doc.imageUrl === "string" ? doc.imageUrl : undefined });
        revisions.push({
          wordId: String(doc.id),
          collection: "dictionary",
          action: "delete",
          actor,
          before: doc as unknown as Word,
          after: null,
          groupId,
        });
      }
      deleted += docs.length;
      failed += dictionaryIds.length - docs.length;
    }
  }

  for (const [ownerId, ids] of byOwner) {
    const personal = await collection(USER_WORDS_COLLECTION);
    if (!personal) {
      failed += ids.length;
      continue;
    }
    const docs = await personal
      .find({ userId: ownerId, id: { $in: ids } }, { projection: { _id: 0, userId: 0 } })
      .toArray();
    if (docs.length) {
      await personal.deleteMany({ userId: ownerId, id: { $in: ids } });
      await UserProgressModel.deleteMany({ userId: ownerId, wordId: { $in: ids } });
    }
    for (const doc of docs) {
      assets.push({
        userId: ownerId,
        imageUrl: typeof doc.imageUrl === "string" ? doc.imageUrl : undefined,
      });
      revisions.push({
        wordId: String(doc.id),
        collection: "personal",
        ownerId,
        action: "delete",
        actor,
        before: doc as unknown as Word,
        after: null,
        groupId,
      });
    }
    deleted += docs.length;
    failed += ids.length - docs.length;
  }

  await forgetUploadedAssets(assets);
  await recordWordRevisions(revisions);
  return { deleted, failed, groupId };
}

/** Puts a word back to the snapshot saved in a history row. */
export async function restoreWordRevision(
  revisionId: string,
  ownerId: string | undefined,
  actor?: RevisionActor
): Promise<Word | null> {
  const revision = await getWordRevision(revisionId);
  if (!revision) return null;
  if (ownerId && revision.ownerId !== ownerId) return null;
  if (!ownerId && revision.collection !== "dictionary") return null;

  // Undoing a create means the word should disappear again.
  if (!revision.before && revision.after) {
    await deleteAdminWord(revision.wordId, revision.ownerId, actor);
    return null;
  }

  const target = restorableSnapshot(revision.before);
  if (!target) return null;

  const current = await readAdminWordDoc(revision.wordId, revision.ownerId);
  if (current) {
    const restored = revision.ownerId
      ? await updateUserWord(revision.ownerId, revision.wordId, target as Partial<Word>)
      : await updateWord(revision.wordId, target as Partial<Word>);
    if (restored) {
      await recordWordRevision({
        wordId: revision.wordId,
        collection: revision.collection,
        ownerId: revision.ownerId,
        action: "restore",
        actor,
        before: current.word,
        after: restored,
        summary: `restored ${revision.action} revision`,
      });
      await syncProgressMetadata(revision.wordId, revision.ownerId, restored);
    }
    return restored;
  }

  // The word was deleted after this revision; recreate it from the snapshot.
  const snapshot = wordSnapshot(revision.before);
  if (!snapshot?.word || !snapshot.meaning) return null;
  const created = revision.ownerId
    ? await insertUserWord(revision.ownerId, snapshot as Word)
    : await createWord(snapshot as Word);
  await recordWordRevision({
    wordId: revision.wordId,
    collection: revision.collection,
    ownerId: revision.ownerId,
    action: "restore",
    actor,
    before: null,
    after: created,
    summary: "restored deleted word",
  });
  return created;
}

/* ------------------------------------------------------------- spreadsheet */

const EXPORT_LIMIT = 5000;

/**
 * The spreadsheet export follows the manager's filters but skips paging: one
 * sheet holds every matching row, capped so a stray filter cannot stream the
 * whole dictionary into memory.
 */
export async function getAdminWordsForExport(
  query: AdminWordQuery = {}
): Promise<AdminWord[]> {
  await ensureSeeded();
  await ensureUserWordsCollection();

  const scope = query.scope ?? "all";
  const match = buildMatch(query);
  const dictionaryCollection = await collection(DICTIONARY_COLLECTION);
  const personalCollection =
    scope === "personal" ? await collection(USER_WORDS_COLLECTION) : null;
  const source = scope === "personal" ? personalCollection : dictionaryCollection;
  if (!source) return [];

  const sort = SORT_MAP[query.sort ?? "newest"] ?? SORT_MAP.newest;

  try {
    const rows = await source
      .aggregate([
        ...scopePipeline(scope, match),
        { $sort: sort },
        { $limit: EXPORT_LIMIT },
        { $project: { _id: 0 } },
      ])
      .toArray();
    return toAdminWords(rows);
  } catch (error) {
    console.error("[lexio] admin word export failed:", error);
    return [];
  }
}

export interface AdminWordImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

function escapeRegexText(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Rows from a workbook become dictionary entries. A row with a known `id`, or
 * a word that already exists, is patched instead of duplicated — so the same
 * file can be imported twice while editing it in between. Only the cells the
 * sheet actually carries are written; blanks keep the stored value.
 */
export async function importAdminWords(
  rows: WordImportRow[],
  actor?: RevisionActor
): Promise<AdminWordImportSummary> {
  await ensureSeeded();
  const wordsCollection = await collection(DICTIONARY_COLLECTION);
  if (!wordsCollection) throw new Error("MONGODB_URI is not configured");

  const summary: AdminWordImportSummary = { created: 0, updated: 0, skipped: 0, errors: [] };

  for (const row of rows) {
    try {
      const existing = row.id
        ? await wordsCollection.findOne({ id: row.id }, { projection: { id: 1 } })
        : await wordsCollection.findOne(
            { word: new RegExp(`^${escapeRegexText(row.word)}$`, "i") },
            { projection: { id: 1 } }
          );

      if (existing) {
        const patch: Partial<Word> = {
          word: row.word,
          meaning: row.meaning,
          level: row.level,
          topic: row.topic,
          partOfSpeech: row.partOfSpeech,
          type: row.type,
          posClass: row.posClass,
          synonyms: row.synonyms,
          antonyms: row.antonyms,
          collocations: row.collocations,
        };
        if (row.phoneticUs) patch.phoneticUs = row.phoneticUs;
        if (row.phoneticUk) patch.phoneticUk = row.phoneticUk;
        if (row.definition) patch.definition = row.definition;
        if (row.example) patch.example = row.example;
        if (row.exampleTranslation) patch.exampleTranslation = row.exampleTranslation;
        if (row.imageUrl) patch.imageUrl = row.imageUrl;
        await updateAdminWord(String(existing.id), patch, undefined, actor);
        summary.updated += 1;
      } else {
        await createAdminWord({
          word: row.word,
          meaning: row.meaning,
          phoneticUs: row.phoneticUs,
          phoneticUk: row.phoneticUk,
          definition: row.definition,
          example: row.example,
          exampleTranslation: row.exampleTranslation,
          level: row.level,
          topic: row.topic,
          partOfSpeech: row.partOfSpeech,
          type: row.type,
          posClass: row.posClass,
          imageUrl: row.imageUrl,
          synonyms: row.synonyms,
          antonyms: row.antonyms,
          collocations: row.collocations,
        }, actor);
        summary.created += 1;
      }
    } catch (error) {
      summary.errors.push({
        row: row.row,
        message: error instanceof Error ? error.message : "could not import row",
      });
    }
  }

  return summary;
}
