import { connectDB, isDbConfigured } from "@/lib/db";
import { dictionaryDefinitions, isDictionaryWord } from "@/lib/dictionary";
import { WordModel } from "@/lib/models/Word";
import { translateMany } from "@/lib/translate";
import type { PosClass } from "@/lib/types";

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
  if (!isDbConfigured()) return Response.json({ meanings: {} });

  try {
    const db = await connectDB();
    if (!db) return Response.json({ meanings: {} });

    const docs = await WordModel.find(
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
    ).lean<LocalizeDoc[]>();

    const meanings: Record<string, string> = {};
    const operations: Array<Record<string, unknown>> = [];
    const pending: Array<{ id: string; text: string }> = [];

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
          operations.push({
            updateOne: {
              filter: { id },
              update: { $set: { meaningEn: definition, meaningEnSource: "dictionary" } },
            },
          });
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
        operations.push({
          updateOne: { filter: { id: entry.id }, update: { $set: { [FIELD[target]]: value } } },
        });
      });
    }

    if (operations.length) {
      await WordModel.bulkWrite(operations as never[], { ordered: false });
    }

    return Response.json({ meanings });
  } catch (error) {
    console.error("[lexio] localize failed:", error);
    return Response.json({ meanings: {} });
  }
}
