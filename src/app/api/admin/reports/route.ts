import type { NextRequest } from "next/server";
import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { REPORT_REASONS, REPORT_STATUSES } from "@/lib/report-input";
import { getWordReports } from "@/lib/report-store";
import { InputError, clampInteger, errorResponse, readEnum } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const admin = await getAdminUser();
  if (!admin) return unauthorized();

  try {
    const searchParams = request.nextUrl.searchParams;
    const statusParam = searchParams.get("status");
    const reasonParam = searchParams.get("reason");
    const status =
      statusParam === "all" ? "all" : (readEnum(statusParam, "status", REPORT_STATUSES) ?? "all");
    const reason =
      reasonParam === "all" ? "all" : (readEnum(reasonParam, "reason", REPORT_REASONS) ?? "all");
    const q = searchParams.get("q") ?? undefined;
    const page = clampInteger(searchParams.get("page"), 1, 1, 1_000_000);
    const limit = clampInteger(searchParams.get("limit"), 20, 1, 100);

    const result = await getWordReports({
      status,
      reason,
      q,
      page,
      limit,
    });

    return Response.json(result);
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin reports read failed:", error);
    return Response.json({ error: "Failed to load reports" }, { status: 500 });
  }
}
