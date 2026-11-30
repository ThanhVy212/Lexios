import { forbidden, getAdminUser } from "@/lib/auth/session";
import { importAdminWords } from "@/lib/admin-words";
import { parseWordWorkbook } from "@/lib/admin-word-excel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_ROWS = 2000;

/**
 * Quick entry: an .xlsx sheet becomes dictionary rows. The reply is a summary
 * (created/updated/skipped + per-row errors) so the manager can fix the file
 * and import it again without guessing what landed.
 */
export async function POST(request: Request) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return Response.json({ error: "missing file" }, { status: 400 });
    }
    if (file.size === 0) {
      return Response.json({ error: "empty file" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return Response.json({ error: "file too large" }, { status: 413 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await parseWordWorkbook(buffer);
    if (parsed.rows.length > MAX_ROWS) {
      return Response.json(
        { error: `too many rows (max ${MAX_ROWS})` },
        { status: 413 }
      );
    }

    const summary = await importAdminWords(parsed.rows, {
      id: user.id,
      email: user.email,
    });
    return Response.json({
      ...summary,
      skipped: summary.skipped + parsed.ignored,
      errors: [...parsed.errors, ...summary.errors],
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not import the workbook" },
      { status: 400 }
    );
  }
}
