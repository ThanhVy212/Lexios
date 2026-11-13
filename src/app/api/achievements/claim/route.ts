import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { claimAchievementForUser } from "@/lib/achievement-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The only write that can unlock a plate: the goal is re-checked server side,
 * so a client cannot hand itself an achievement it has not finished. The answer
 * carries the fresh snapshot so the screen updates in one round trip.
 */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const achievementId = typeof body?.id === "string" ? body.id.trim() : "";
  if (!achievementId) return Response.json({ error: "id is required" }, { status: 400 });

  const { claimed, snapshot } = await claimAchievementForUser(
    user.id,
    achievementId,
    user.settings.dailyGoal
  );
  return Response.json({ claimed, ...snapshot }, { status: claimed ? 200 : 409 });
}