import { logSpellingForUser } from "@/lib/user-progress";
import { runProgressMutation } from "@/lib/progress-mutations";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { readCorrect, readHour, readMutationId } from "@/app/api/progress/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const mutation = await runProgressMutation(user.id, readMutationId(body), () =>
    logSpellingForUser(user.id, readCorrect(body), readHour(body))
  );
  if (!mutation.applied) return Response.json({ ok: true, duplicate: true });
  return Response.json({ ok: true });
}
