import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { resetAchievementsForUser } from "@/lib/achievement-store";
import { getUserProgress, resetUserProgress } from "@/lib/user-progress";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Whole learning state of the signed-in account. */
export async function GET() {
  const user = await getAuthUser();
  if (!user) return unauthorized();
  return Response.json(await getUserProgress(user.id), { headers: NO_STORE });
}

/** Clears the account's schedule, activity calendar and achievement record. */
export async function DELETE() {
  const user = await getAuthUser();
  if (!user) return unauthorized();
  await Promise.all([resetUserProgress(user.id), resetAchievementsForUser(user.id)]);
  return Response.json({ ok: true }, { headers: NO_STORE });
}
