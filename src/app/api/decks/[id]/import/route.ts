import type { NextRequest } from "next/server";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import {
  getUserDeck,
  importRowsIntoDeck,
  parseExcelRows,
  parseTextRows,
} from "@/lib/deck-store";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const { id } = await params;
  const target = await getUserDeck(user.id, id);
  if (!target) return Response.json({ error: "Deck not found" }, { status: 404 });

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof Blob)) {
      return Response.json({ error: "No file provided" }, { status: 400 });
    }

    const filename = (file as File).name || "file.txt";
    const buffer = Buffer.from(await file.arrayBuffer());

    let rows = [];
    if (filename.endsWith(".xlsx") || filename.endsWith(".xls")) {
      rows = await parseExcelRows(buffer);
    } else {
      const text = buffer.toString("utf-8");
      rows = parseTextRows(text);
    }

    if (!rows.length) {
      return Response.json(
        { error: "No valid word rows found in file" },
        { status: 400 }
      );
    }

    const result = await importRowsIntoDeck(user.id, id, rows);
    return Response.json(result);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to import file" },
      { status: 500 }
    );
  }
}
