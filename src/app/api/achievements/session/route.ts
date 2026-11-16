import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { getAchievementSnapshot, logGameSessionForUser } from "@/lib/achievement-store";
import { readHour } from "@/app/api/progress/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readScore(body: Record<string, unknown> | null, key: string) {
  const value = Number(body?.[key]);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/**
 * One game round. Both counters arrive together so a round can never be
 * recorded as perfect after the fact, and `completed` keeps an abandoned round
 * out of the game record. The mode decides which legend plate moves and the
 * daily play counter behind the marathon ones. The refreshed snapshot comes
 * back so the screen shows the moved bars without another read.
 */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const mode = typeof body?.mode === "string" ? body.mode.trim() : "";
  const correct = readScore(body, "correct");
  const wrong = readScore(body, "wrong");
  const completed = body?.completed === true;
  if (!mode || correct + wrong === 0) {
    return Response.json({ error: "mode and answers are required" }, { status: 400 });
  }

  await logGameSessionForUser(user.id, mode, correct, wrong, readHour(body), completed);
  return Response.json(await getAchievementSnapshot(user.id, user.settings.dailyGoal));
}
