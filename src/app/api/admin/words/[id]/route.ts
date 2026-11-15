import { forbidden, getAdminUser } from "@/lib/auth/session";
import { deleteAdminWord, updateAdminWord } from "@/lib/admin-words";
import type { Word } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `ownerId` is set for personal words; dictionary rows are edited in place. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const { id } = await params;
    const body = (await request.json()) as Partial<Word> & { ownerId?: string };
    const ownerId = body.ownerId || undefined;
    const patch = { ...body };
    delete patch.ownerId;

    const updated = await updateAdminWord(id, patch, ownerId);
    if (!updated) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ word: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not update word" },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const { id } = await params;
    const ownerId = request.headers.get("x-owner-id") || undefined;
    const deleted = await deleteAdminWord(id, ownerId);
    if (!deleted) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not delete word" },
      { status: 400 }
    );
  }
}
