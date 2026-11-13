import { getAuthUser, unauthorized } from "@/lib/auth/session";
import { setShowcaseForUser } from "@/lib/achievement-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The profile showcase: which claimed plates fill the five slots, in order.
 * The store validates the ids against the account's own claims, so the client
 * cannot put an unclaimed plate (or a sixth one) on show.
 */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  return Response.json(await setShowcaseForUser(user.id, body?.ids));
}
