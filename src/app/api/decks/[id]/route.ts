import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { deleteUserDeck, getUserDeck, updateUserDeck } from "@/lib/deck-store";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const result = await getUserDeck(user.id, id, true);
  if (!result) return Response.json({ error: "Deck not found" }, { status: 404 });

  return Response.json(result);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  try {
    const body = await request.json();
    const updated = await updateUserDeck(user.id, id, body);
    if (!updated) return Response.json({ error: "Deck not found" }, { status: 404 });

    return Response.json({ deck: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to update deck" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const success = await deleteUserDeck(user.id, id);
  if (!success) return Response.json({ error: "Deck not found" }, { status: 404 });

  return Response.json({ success: true });
}
