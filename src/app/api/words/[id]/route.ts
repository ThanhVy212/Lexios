import { deleteWord, getWordById, updateWord } from "@/lib/server-words";
import type { Word } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const word = await getWordById(id);
  if (!word) return Response.json({ error: "Word not found" }, { status: 404 });
  return Response.json({ word });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const patch = (await request.json()) as Partial<Word>;
    delete patch.id;
    delete patch.source;
    const updated = await updateWord(id, patch);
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
  try {
    const { id } = await params;
    const deleted = await deleteWord(id);
    if (!deleted) return Response.json({ error: "Word not found" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not delete word" },
      { status: 500 }
    );
  }
}
