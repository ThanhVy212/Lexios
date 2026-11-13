import { logPracticeForUser } from "@/lib/user-progress";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { readCorrect, readCount, readHour } from "@/app/api/progress/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Counts quiz answers from the games so the calendar stays accurate. */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  await logPracticeForUser(user.id, readCorrect(body), readCount(body), readHour(body));
  return Response.json({ ok: true });
}
