import type { NextRequest } from "next/server";
import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { getWordReports } from "@/lib/report-store";
import type { WordReportReason, WordReportStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const admin = await getAdminUser();
  if (!admin) return unauthorized();

  const searchParams = request.nextUrl.searchParams;
  const status = (searchParams.get("status") as WordReportStatus | "all") || "all";
  const reason = (searchParams.get("reason") as WordReportReason | "all") || "all";
  const q = searchParams.get("q") ?? undefined;
  const page = Number(searchParams.get("page") ?? 1);
  const limit = Number(searchParams.get("limit") ?? 20);

  const result = await getWordReports({
    status,
    reason,
    q,
    page,
    limit,
  });

  return Response.json(result);
}
