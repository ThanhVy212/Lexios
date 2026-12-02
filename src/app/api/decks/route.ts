import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { parseDeckCreate } from "@/lib/deck-input";
import { createUserDeck, getUserDecks } from "@/lib/deck-store";
import { InputError, errorResponse } from "@/lib/validation";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const decks = await getUserDecks(user.id);
  return Response.json({ decks }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  try {
    const input = parseDeckCreate(await request.json());
    const deck = await createUserDeck(user.id, input);

    return Response.json({ deck }, { status: 201 });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] deck create failed:", error);
    return Response.json({ error: "Failed to create deck" }, { status: 500 });
  }
}
