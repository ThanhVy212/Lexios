import { getAuthUser } from "@/lib/auth/session";
import { connectDB, isDbConfigured } from "@/lib/db";
import { dictionaryDefinitions, isDictionaryWord } from "@/lib/dictionary";
import { WordModel } from "@/lib/models/Word";
import { requestIdentifier } from "@/lib/rate-limit";
import { MAX_TRANSLATE_CHARS, translateMany } from "@/lib/translate";
import {
  consumeWindow,
  positiveIntFromEnv,
  quotaHeaders,
  quotaRejected,
  reserveDaily,
} from "@/lib/usage-limit";
import type { PosClass } from "@/lib/types";
import { bulkWriteUserWords, findUserWords } from "@/lib/user-words";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Target = "en" | "zh";

const FIELD: Record<Target, "meaningEn" | "meaningZh"> = { en: "meaningEn", zh: "meaningZh" };
const MAX_IDS = 60;
/** `meaning` is stored in Vietnamese, so that is always the translation source. */
const SOURCE = "vi";

interface LocalizeBody {
  ids?: string[];
  target?: string;
}

interface LocalizeDoc {
  id: string;
  word?: string;
  meaning?: string;
  posClass?: string;
  meaningEn?: string;
  meaningZh?: string;
  meaningEnSource?: string;
}

/**
 * Returns the meaning of each word in the requested language.
 *
 * English prefers a real dictionary definition (Oxford, then the free
 * Dictionary API) and only falls back to translating the Vietnamese meaning
 * for phrases and idioms that have no dictionary entry. Chinese is always
 * translated. Results are cached in MongoDB so later requests are instant.
 */
export async function POST(request: Request) {
  let body: LocalizeBody;
  try {
    body = (await request.json()) as LocalizeBody;
  } catch {
    return Response.json({ meanings: {} });
  }

  const target: Target = body.target === "zh" ? "zh" : "en";
  const ids = Array.from(new Set((body.ids ?? []).filter(Boolean))).slice(0, MAX_IDS);
  if (!ids.length) return Response.json({ meanings: {} });

  const ipQuota = await consumeWindow(
    "localize:ip",
    requestIdentifier(request.headers),
    positiveIntFromEnv("LOCALIZE_IP_PER_MINUTE", 20),
    60
  );
  if (!ipQuota.allowed) return quotaRejected("localize_rate_limited", ipQuota);

  if (!isDbConfigured()) return Response.json({ meanings: {} });

  try {
    const db = await connectDB();
    if (!db) return Response.json({ meanings: {} });

    const user = await getAuthUser();
    if (user) {
      const userQuota = await consumeWindow(
        "localize:user",
        user.id,
        positiveIntFromEnv("LOCALIZE_USER_PER_MINUTE", 60),
        60
      );
      if (!userQuota.allowed) return quotaRejected("localize_rate_limited", userQuota);
    }
    const [sharedDocs, personalDocs] = await Promise.all([
      WordModel.find(
        { id: { $in: ids } },
        {
          _id: 0,
          id: 1,
          word: 1,
          meaning: 1,
          posClass: 1,
          meaningEn: 1,
          meaningZh: 1,
          meaningEnSource: 1,
        }
      ).lean<LocalizeDoc[]>(),
      user ? findUserWords(user.id, ids) : Promise.resolve([]),
    ]);

    // Personal words are resolved from the account collection; the shared
    // dictionary always wins when both hold the same id.
    const personalIds = new Set<string>();
    const sharedIds = new Set(sharedDocs.map((doc) => doc.id));
    const docs: LocalizeDoc[] = [...sharedDocs];
    for (const doc of personalDocs as unknown as LocalizeDoc[]) {
      if (!doc.id || sharedIds.has(doc.id)) continue;
      docs.push(doc);
      personalIds.add(doc.id);
    }

    const meanings: Record<string, string> = {};
    const operations: Array<Record<string, unknown>> = [];
    const personalOperations: Array<Record<string, unknown>> = [];
    const pending: Array<{ id: string; text: string }> = [];
    const cacheUpdate = (id: string, update: Record<string, unknown>) => {
      const operation = { updateOne: { filter: { id }, update } };
      if (personalIds.has(id)) personalOperations.push(operation);
      else operations.push(operation);
    };

    if (target === "en") {
      // Words whose definition already came from a dictionary never need a
      // second lookup; the rest are resolved now.
      const lookups: Array<{ id: string; word: string; pos: PosClass }> = [];
      for (const doc of docs) {
        if (doc.meaningEn && doc.meaningEnSource === "dictionary") {
          meanings[doc.id] = doc.meaningEn;
        } else if (doc.word && isDictionaryWord(doc.word)) {
          lookups.push({ id: doc.id, word: doc.word, pos: (doc.posClass ?? "other") as PosClass });
        }
      }

      if (lookups.length) {
        const defined = await dictionaryDefinitions(lookups);
        for (const [id, definition] of Object.entries(defined)) {
          meanings[id] = definition;
          cacheUpdate(id, { $set: { meaningEn: definition, meaningEnSource: "dictionary" } });
        }
      }

      for (const doc of docs) {
        if (meanings[doc.id]) continue;
        if (doc.meaningEn) meanings[doc.id] = doc.meaningEn;
        else if (doc.meaning) pending.push({ id: doc.id, text: doc.meaning });
      }
    } else {
      for (const doc of docs) {
        const cached = doc[FIELD[target]];
        if (cached) meanings[doc.id] = cached;
        else if (doc.meaning) pending.push({ id: doc.id, text: doc.meaning });
      }
    }

    if (pending.length) {
      const characters = pending.reduce(
        (sum, entry) => sum + Math.min(entry.text.length, MAX_TRANSLATE_CHARS),
        0
      );
      const budget = await reserveDaily(
        "translate:chars",
        characters,
        positiveIntFromEnv("TRANSLATE_DAILY_CHAR_BUDGET", 500_000)
      );
      if (!budget.allowed) {
        // Return the meanings that were already cached; the page keeps working
        // with Vietnamese text for the entries that still need a translation.
        console.warn(
          `[lexio] translate budget exhausted; skipped ${pending.length} localize entries`
        );
        return Response.json(
          { meanings, budgetExceeded: true },
          {
            headers: {
              ...quotaHeaders(budget),
              "Cache-Control": "no-store",
            },
          }
        );
      }

      const translated = await translateMany(
        pending.map((entry) => entry.text),
        target,
        SOURCE
      );
      pending.forEach((entry, index) => {
        const value = translated[index];
        if (!value) return;
        // An echo means the translator left the Vietnamese untouched — never
        // cache that as an English definition.
        if (target === "en" && value.trim() === entry.text.trim()) return;
        meanings[entry.id] = value;
        cacheUpdate(entry.id, { $set: { [FIELD[target]]: value } });
      });
    }

    if (operations.length) {
      await WordModel.bulkWrite(operations as never[], { ordered: false });
    }
    if (user && personalOperations.length) {
      await bulkWriteUserWords(user.id, personalOperations);
    }

    return Response.json({ meanings });
  } catch (error) {
    console.error("[lexio] localize failed:", error);
    return Response.json({ meanings: {} });
  }
}
