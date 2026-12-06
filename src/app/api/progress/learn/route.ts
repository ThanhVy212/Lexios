import { getAuthUser, unauthorized } from "@/lib/auth/session";
import type { WordMeta } from "@/lib/schedule";
import { learnWordForUser, progressWordExists } from "@/lib/user-progress";
import { runProgressMutation } from "@/lib/progress-mutations";
import { readWordMeta, readWordId, readHour, readMutationId } from "@/app/api/progress/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const wordId = readWordId(body);
  if (!wordId) return Response.json({ error: "wordId is required" }, { status: 400 });
  if (!(await progressWordExists(user.id, wordId))) {
    return Response.json({ error: "word_not_found" }, { status: 404 });
  }

  const outcome = await runProgressMutation(user.id, readMutationId(body), () =>
    learnWordForUser(user.id, wordId, readWordMeta(body) as WordMeta, readHour(body))
  );
  if (!outcome.applied) return Response.json({ ok: true, duplicate: true });
  return Response.json({ ok: true });
}
