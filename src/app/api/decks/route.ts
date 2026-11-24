import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { createUserDeck, getUserDecks } from "@/lib/deck-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const decks = await getUserDecks(user.id);
  return Response.json({ decks });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  try {
    const body = await request.json();
    if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
      return Response.json({ error: "Deck name is required" }, { status: 400 });
    }

    const deck = await createUserDeck(user.id, {
      name: body.name,
      description: body.description,
      color: body.color,
      tags: body.tags,
      wordIds: body.wordIds,
    });

    return Response.json({ deck }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to create deck" },
      { status: 500 }
    );
  }
}
