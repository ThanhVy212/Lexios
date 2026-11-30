import type { NextRequest } from "next/server";
import { getDifficultWords } from "@/lib/admin-analytics";
import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { clampInteger } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Words with the highest wrong-answer ratio across every learner. */
export async function GET(request: NextRequest) {
  const user = await getAdminUser();
  if (!user) return unauthorized();

  const limit = clampInteger(request.nextUrl.searchParams.get("limit"), 20, 1, 100);
  const minAttempts = clampInteger(
    request.nextUrl.searchParams.get("minAttempts"),
    3,
    1,
    10_000
  );
  return Response.json(await getDifficultWords(limit, minAttempts));
}
