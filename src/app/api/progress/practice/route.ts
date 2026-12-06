import { logPracticeForUser } from "@/lib/user-progress";
import { runProgressMutation } from "@/lib/progress-mutations";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { readCorrect, readHour, readMutationId } from "@/app/api/progress/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Counts quiz answers from the games so the calendar stays accurate. */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // One answer per request: the client's `count` is ignored so a single call
  // cannot inflate the calendar or the achievements.
  const mutation = await runProgressMutation(user.id, readMutationId(body), () =>
    logPracticeForUser(user.id, readCorrect(body), 1, readHour(body))
  );
  if (!mutation.applied) return Response.json({ ok: true, duplicate: true });
  return Response.json({ ok: true });
}
