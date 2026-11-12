import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { deleteWord, getWordById, updateWord } from "@/lib/server-words";
import type { Word } from "@/lib/types";
import { findUserWord } from "@/lib/user-words";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getAuthUser();
  const word = await getWordById(id, user?.id);
  if (!word) return Response.json({ error: "Word not found" }, { status: 404 });
  return Response.json({ word });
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

    const patch = (await request.json()) as Partial<Word>;
    delete patch.id;
    delete patch.source;
    const updated = await updateWord(id, patch, user.id);
    if (!updated) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ word: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not update word" },
      { status: 500 }
    );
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
