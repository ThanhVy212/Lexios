import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { createWord, getWordById, getWords } from "@/lib/server-words";
import type { CollectionScope, Level, PosClass, Source, Word, WordType } from "@/lib/types";
import { slugify } from "@/lib/utils";
import { InputError, errorResponse } from "@/lib/validation";
import { parseWordCreate, requireWordCore } from "@/lib/word-input";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

const LEVELS: Level[] = ["A1", "A2", "B1", "B2", "C1", "C2"];

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const level = searchParams.get("level") as Level | null;
  const levels = searchParams
    .get("levels")
    ?.split(",")
    .filter((value): value is Level => LEVELS.includes(value as Level));
  const type = searchParams.get("type") as WordType | null;
  const source = searchParams.get("source") as Source | null;
  const pos = searchParams.get("pos") as PosClass | null;
  const collection = searchParams.get("collection") as CollectionScope | null;
  const countParam = Number(searchParams.get("count") ?? 0);
  const user = await getAuthUser();

  const result = await getWords(
    {
      q: searchParams.get("q") ?? undefined,
      level: level ?? undefined,
      levels: levels?.length ? levels : undefined,
      topic: searchParams.get("topic") ?? undefined,
      type: type ?? undefined,
      pos: pos ?? undefined,
      source: source ?? undefined,
      collection: collection ?? undefined,
      deck: searchParams.get("deck") ?? undefined,
      page: Number(searchParams.get("page") ?? 1),
      limit: Number(searchParams.get("limit") ?? 24),
      sort: (searchParams.get("sort") as "az" | "za" | "level" | "newest" | null) ?? "az",
      ids: searchParams.get("ids")?.split(",").filter(Boolean),
      random: searchParams.get("random") === "1",
      count: Number.isFinite(countParam) && countParam > 0 ? countParam : undefined,
    },
    user?.id
  );

  return Response.json(result, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  try {
    const clean = parseWordCreate(await request.json());
    const { word, meaning } = requireWordCore(clean);

    const baseId = slugify(word) || `word-${Date.now().toString(36)}`;
    let id = baseId;
    // Look inside the account collection as well: the dictionary should be
    // untouched by personal words, but the same account must stay unique.
    if (await getWordById(id, user.id)) {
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
      partOfSpeech: clean.partOfSpeech || "word",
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

    const created = await createWord(record, user.id);
    return Response.json({ word: created }, { status: 201 });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] create word failed:", error);
    return Response.json({ error: "Could not create word" }, { status: 500 });
  }
}
