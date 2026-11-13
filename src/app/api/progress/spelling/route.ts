import { logSpellingForUser } from "@/lib/user-progress";
import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { readCorrect, readHour } from "@/app/api/progress/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  await logSpellingForUser(user.id, readCorrect(body), readHour(body));
  return Response.json({ ok: true });
}
