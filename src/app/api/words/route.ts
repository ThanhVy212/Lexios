import type { NextRequest } from "next/server";
import { createWord, getWordById, getWords } from "@/lib/server-words";
import type { Level, PosClass, Source, Word, WordType } from "@/lib/types";
import { slugify } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const level = searchParams.get("level") as Level | null;
  const type = searchParams.get("type") as WordType | null;
  const source = searchParams.get("source") as Source | null;
  const pos = searchParams.get("pos") as PosClass | null;
  const countParam = Number(searchParams.get("count") ?? 0);

  const result = await getWords({
    q: searchParams.get("q") ?? undefined,
    level: level ?? undefined,
    topic: searchParams.get("topic") ?? undefined,
    type: type ?? undefined,
    pos: pos ?? undefined,
    source: source ?? undefined,
    page: Number(searchParams.get("page") ?? 1),
    limit: Number(searchParams.get("limit") ?? 24),
    sort: (searchParams.get("sort") as "az" | "za" | "level" | "newest" | null) ?? "az",
    ids: searchParams.get("ids")?.split(",").filter(Boolean),
    random: searchParams.get("random") === "1",
    count: Number.isFinite(countParam) && countParam > 0 ? countParam : undefined,
  });

  return Response.json(result);
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Partial<Word>;
    const word = (body.word ?? "").trim();
    const meaning = (body.meaning ?? "").trim();

    if (!word || !meaning) {
      return Response.json({ error: "word and meaning are required" }, { status: 400 });
    }

    const baseId = slugify(word) || `word-${Date.now().toString(36)}`;
    let id = baseId;
    if (await getWordById(id)) {
      id = `${baseId}-${Date.now().toString(36)}`;
    }

    const record: Word = {
      id,
      word,
      phoneticUs: body.phoneticUs ?? "",
      phoneticUk: body.phoneticUk ?? "",
      meaning,
      definition: body.definition ?? "",
      example: body.example ?? "",
      exampleTranslation: body.exampleTranslation ?? "",
      level: (body.level as Level) ?? "B1",
      topic: body.topic ?? "general",
      partOfSpeech: body.partOfSpeech ?? "word",
      type: (body.type as WordType) ?? (word.includes(" ") ? "phrase" : "word"),
      imageUrl: body.imageUrl ?? "",
      imageCredit: body.imageCredit ?? "",
      audioUs: body.audioUs ?? "",
      audioUk: body.audioUk ?? "",
      synonyms: body.synonyms ?? [],
      antonyms: body.antonyms ?? [],
      collocations: body.collocations ?? [],
      source: "manual",
      createdAt: new Date().toISOString(),
    };

    const created = await createWord(record);
    return Response.json({ word: created }, { status: 201 });
  } catch (error) {
    console.error("[lexio] create word failed:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not create word" },
      { status: 500 }
    );
  }
}
