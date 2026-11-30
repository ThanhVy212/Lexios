import type { NextRequest } from "next/server";
import { forbidden, getAdminUser, unauthorized } from "@/lib/auth/session";
import { createAdminWord, getAdminWords } from "@/lib/admin-words";
import type { AdminWordScope, Level, Word } from "@/lib/types";
import { InputError, errorResponse } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lists the dictionary and every learner's own words in one paged response. */
export async function GET(request: NextRequest) {
  const user = await getAdminUser();
  if (!user) return unauthorized();

  const searchParams = request.nextUrl.searchParams;
  const scope = (searchParams.get("scope") as AdminWordScope | null) ?? "all";
  const result = await getAdminWords({
    q: searchParams.get("q") ?? undefined,
    level: (searchParams.get("level") as Level | null) ?? undefined,
    topic: searchParams.get("topic") ?? undefined,
    source: searchParams.get("source") ?? undefined,
    scope: ["all", "dictionary", "personal"].includes(scope) ? scope : "all",
    sort: (searchParams.get("sort") as "az" | "za" | "level" | "newest" | null) ?? "newest",
    page: Number(searchParams.get("page") ?? 1),
    limit: Number(searchParams.get("limit") ?? 20),
  });

  return Response.json(result);
}

/** Adds a word to the shared dictionary (never to an account's collection). */
export async function POST(request: Request) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const body = (await request.json()) as Partial<Word>;
    const word = await createAdminWord(body, { id: user.id, email: user.email });
    return Response.json({ word }, { status: 201 });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin word create failed:", error);
    return Response.json({ error: "Could not create word" }, { status: 400 });
  }
}
