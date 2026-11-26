import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { addWordsToDeck, removeWordsFromDeck } from "@/lib/deck-store";
import { parseDeckAction, parseDeckWordIds } from "@/lib/deck-input";
import { InputError, asRecord, errorResponse } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  try {
    const body = asRecord(await request.json());
    const action = parseDeckAction(body.action);
    const wordIds = parseDeckWordIds(body.wordIds);

    const deck =
      action === "add"
        ? await addWordsToDeck(user.id, id, wordIds)
        : await removeWordsFromDeck(user.id, id, wordIds);

    if (!deck) return Response.json({ error: "Deck not found" }, { status: 404 });

    return Response.json({ deck });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] deck word update failed:", error);
    return Response.json({ error: "Failed to update deck words" }, { status: 500 });
  }
}
