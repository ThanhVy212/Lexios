import { logPracticeForUser } from "@/lib/user-progress";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { readCorrect, readHour } from "@/app/api/progress/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Counts quiz answers from the games so the calendar stays accurate. */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // One answer per request: the client's `count` is ignored so a single call
  // cannot inflate the calendar or the achievements.
  await logPracticeForUser(user.id, readCorrect(body), 1, readHour(body));
  return Response.json({ ok: true });
}
