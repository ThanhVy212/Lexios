import { getDropoffAnalysis } from "@/lib/admin-analytics";
import { getAdminUser, unauthorized } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Level funnel, review-step funnel and post-wrong abandonment. */
export async function GET() {
  const user = await getAdminUser();
  if (!user) return unauthorized();

  return Response.json(await getDropoffAnalysis());
}
