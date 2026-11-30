import type { NextRequest } from "next/server";
import { restoreWordRevision } from "@/lib/admin-words";
import { forbidden, getAdminUser, unauthorized } from "@/lib/auth/session";
import {
  InputError,
  asRecord,
  clampInteger,
  errorResponse,
  readRequiredString,
} from "@/lib/validation";
import { requireOwnerId } from "@/lib/word-input";
import { getWordRevisions } from "@/lib/word-history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The edit trail of one word, newest first. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAdminUser();
  if (!user) return unauthorized();

  try {
    const { id } = await params;
    const ownerId = requireOwnerId(request.nextUrl.searchParams.get("ownerId"));
    const limit = clampInteger(request.nextUrl.searchParams.get("limit"), 50, 1, 200);
    const revisions = await getWordRevisions(
      id,
      ownerId ? "personal" : "dictionary",
      ownerId ?? "",
      limit
    );
    return Response.json({ revisions });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin word history read failed:", error);
    return Response.json({ error: "Could not load word history" }, { status: 500 });
  }
}

/** Undo: writes the snapshot of the chosen revision back to the word. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const { id } = await params;
    const body = asRecord(await request.json());
    const revisionId = readRequiredString(body.revisionId, "revisionId", {
      maxLength: 64,
      pattern: /^[A-Za-z0-9_-]{1,64}$/,
    });
    const ownerId = requireOwnerId(body.ownerId);

    const word = await restoreWordRevision(revisionId, ownerId, {
      id: user.id,
      email: user.email,
    });
    if (!word) {
      // A successful undo of a create removes the word, so null is not an error.
      return Response.json({ ok: true, word: null, wordId: id });
    }
    return Response.json({ ok: true, word });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin word restore failed:", error);
    return Response.json({ error: "Could not restore this revision" }, { status: 400 });
  }
}
