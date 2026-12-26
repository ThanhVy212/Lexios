import { recoverStreakForUser } from "@/lib/user-progress";
import { getAuthUser, unauthorized } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const missedDateKey = typeof body?.missedDateKey === "string" ? body.missedDateKey.trim() : "";
  const todayDateKey = typeof body?.todayDateKey === "string" ? body.todayDateKey.trim() : "";
  const minReviews = Math.max(0, Math.round(Number(body?.targetReviews) || 0));
  const minGames = Math.max(2, Math.round(Number(body?.targetGames) || 2));

  const res = await recoverStreakForUser(user.id, missedDateKey, todayDateKey, minReviews, minGames);
  if (!res.ok) {
    return Response.json({ ok: false, reason: res.reason }, { status: 400 });
  }
  return Response.json({ ok: true });
}
