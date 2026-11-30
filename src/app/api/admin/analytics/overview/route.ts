import type { NextRequest } from "next/server";
import { getAnalyticsOverview } from "@/lib/admin-analytics";
import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { clampInteger } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DAU/MAU, N-day retention and the system-wide daily vocabulary trend. */
export async function GET(request: NextRequest) {
  const user = await getAdminUser();
  if (!user) return unauthorized();

  const days = clampInteger(request.nextUrl.searchParams.get("days"), 30, 7, 365);
  return Response.json(await getAnalyticsOverview(days));
}
