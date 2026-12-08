import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { deleteUserDeck, getUserDeck, updateUserDeck } from "@/lib/deck-store";
import { parseDeckPatch } from "@/lib/deck-input";
import { InputError, errorResponse } from "@/lib/validation";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const result = await getUserDeck(user.id, id, true);
  if (!result) return Response.json({ error: "Deck not found" }, { status: 404 });

  return Response.json(result, { headers: NO_STORE });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  try {
    const patch = parseDeckPatch(await request.json());
    if (!Object.keys(patch).length) {
      return Response.json({ error: "No editable deck fields provided" }, { status: 400 });
    }
    const updated = await updateUserDeck(user.id, id, patch);
    if (!updated) return Response.json({ error: "Deck not found" }, { status: 404 });

    return Response.json({ deck: updated });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] deck update failed:", error);
    return Response.json({ error: "Failed to update deck" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  try {
    const success = await deleteUserDeck(user.id, id);
    if (!success) return Response.json({ error: "Deck not found" }, { status: 404 });

    return Response.json({ success: true });
  } catch (error) {
    console.error("[lexio] deck delete failed:", error);
    return Response.json({ error: "Failed to delete deck" }, { status: 500 });
  }
}
