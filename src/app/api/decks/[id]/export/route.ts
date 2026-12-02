import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { exportDeckToAnki, exportDeckToExcel, getUserDeck } from "@/lib/deck-store";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const result = await getUserDeck(user.id, id, true);
  if (!result) return Response.json({ error: "Deck not found" }, { status: 404 });

  const format = request.nextUrl.searchParams.get("format") || "excel";
  const cleanDeckName = result.deck.name.replace(/[^a-zA-Z0-9_\u00C0-\u1EF9 -]/g, "").trim() || "deck";

  if (format === "anki") {
    const ankiText = exportDeckToAnki(result.deck, result.words ?? []);
    return new Response(ankiText, {
      headers: {
        "Content-Type": "text/tab-separated-values; charset=utf-8",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(cleanDeckName)}_anki.txt"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Default to Excel
  const buffer = await exportDeckToExcel(result.deck, result.words ?? []);
  return new Response(buffer as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(cleanDeckName)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
