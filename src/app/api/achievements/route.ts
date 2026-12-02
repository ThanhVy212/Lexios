import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { getAchievementSnapshot } from "@/lib/achievement-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * How far every plate has come for this account, plus what was already
 * claimed. Nothing is written here: the goals are recomputed from the stored
 * progress, so the screen can never show a finished goal that the data does not
 * support.
 */
export async function GET() {
  const user = await getAuthUser();
  if (!user) return unauthorized();
  return Response.json(await getAchievementSnapshot(user.id, user.settings.dailyGoal), {
    headers: NO_STORE,
  });
}
