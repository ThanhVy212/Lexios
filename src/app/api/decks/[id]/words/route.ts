import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { addWordsToDeck, removeWordsFromDeck } from "@/lib/deck-store";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  try {
    const body = await request.json();
    const action = body.action === "remove" ? "remove" : "add";
    const wordIds = Array.isArray(body.wordIds) ? (body.wordIds as string[]) : [];

    if (!wordIds.length) {
      return Response.json({ error: "wordIds array required" }, { status: 400 });
    }

    const deck =
      action === "add"
        ? await addWordsToDeck(user.id, id, wordIds)
        : await removeWordsFromDeck(user.id, id, wordIds);

    if (!deck) return Response.json({ error: "Deck not found" }, { status: 404 });

    return Response.json({ deck });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to update deck words" },
      { status: 500 }
    );
  }
}
