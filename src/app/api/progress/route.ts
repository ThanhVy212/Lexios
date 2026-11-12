import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { getUserProgress, resetUserProgress } from "@/lib/user-progress";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Whole learning state of the signed-in account. */
export async function GET() {
  const user = await getAuthUser();
  if (!user) return unauthorized();
  return Response.json(await getUserProgress(user.id));
}

/** Clears the account's schedule and activity calendar. */
export async function DELETE() {
  const user = await getAuthUser();
  if (!user) return unauthorized();
  await resetUserProgress(user.id);
  return Response.json({ ok: true });
}
