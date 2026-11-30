import { forbidden, getAdminUser } from "@/lib/auth/session";
import { deleteAdminWord, updateAdminWord } from "@/lib/admin-words";
import { InputError, asRecord, errorResponse } from "@/lib/validation";
import { parseWordPatch, requireOwnerId } from "@/lib/word-input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `ownerId` is set for personal words; dictionary rows are edited in place. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const { id } = await params;
    const body = asRecord(await request.json());
    const ownerId = requireOwnerId(body.ownerId);
    const patch = parseWordPatch(body);

    const updated = await updateAdminWord(id, patch, ownerId, {
      id: user.id,
      email: user.email,
    });
    if (!updated) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ word: updated });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin word update failed:", error);
    return Response.json({ error: "Could not update word" }, { status: 400 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const { id } = await params;
    const ownerId = requireOwnerId(request.headers.get("x-owner-id"));
    const deleted = await deleteAdminWord(id, ownerId, {
      id: user.id,
      email: user.email,
    });
    if (!deleted) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin word delete failed:", error);
    return Response.json({ error: "Could not delete word" }, { status: 400 });
  }
}
