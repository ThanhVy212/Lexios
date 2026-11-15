import type { NextRequest } from "next/server";
import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { getAdminWordsForExport } from "@/lib/admin-words";
import { buildWordWorkbook } from "@/lib/admin-word-excel";
import type { AdminWordScope, Level } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Downloads the manager's current filter as an editable .xlsx workbook. */
export async function GET(request: NextRequest) {
  const user = await getAdminUser();
  if (!user) return unauthorized();

  const searchParams = request.nextUrl.searchParams;
  const template = searchParams.get("template") === "1";
  const scope = (searchParams.get("scope") as AdminWordScope | null) ?? "all";

  const words = template
    ? []
    : await getAdminWordsForExport({
        q: searchParams.get("q") ?? undefined,
        level: (searchParams.get("level") as Level | null) ?? undefined,
        topic: searchParams.get("topic") ?? undefined,
        source: searchParams.get("source") ?? undefined,
        scope: ["all", "dictionary", "personal"].includes(scope) ? scope : "all",
        sort: (searchParams.get("sort") as "az" | "za" | "level" | "newest" | null) ?? "newest",
      });

  const buffer = await buildWordWorkbook(words, template);
  const stamp = new Date().toISOString().slice(0, 10);
  const name = template ? "lexio-words-template.xlsx" : `lexio-words-${stamp}.xlsx`;

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
