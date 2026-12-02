import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { deleteWord, getWordById, updateWord } from "@/lib/server-words";
import { findUserWord } from "@/lib/user-words";
import { InputError, errorResponse } from "@/lib/validation";
import { parseWordPatch } from "@/lib/word-input";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getAuthUser();
  const word = await getWordById(id, user?.id);
  if (!word) return Response.json({ error: "Word not found" }, { status: 404 });
  return Response.json({ word }, { headers: NO_STORE });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  try {
    const { id } = await params;
    // Personal words belong to one account; dictionary entries stay read-only
    // until the admin role ships.
    const mine = await findUserWord(user.id, id);
    if (!mine && user.role !== "admin") {
      return Response.json({ error: "Forbidden", code: "forbidden" }, { status: 403 });
    }

    const patch = parseWordPatch(await request.json());
    const updated = await updateWord(id, patch, user.id);
    if (!updated) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ word: updated });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] update word failed:", error);
    return Response.json({ error: "Could not update word" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  try {
    const { id } = await params;
    const mine = await findUserWord(user.id, id);
    if (!mine && user.role !== "admin") {
      return Response.json({ error: "Forbidden", code: "forbidden" }, { status: 403 });
    }

    const deleted = await deleteWord(id, user.id);
    if (!deleted) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not delete word" },
      { status: 500 }
    );
  }
}
