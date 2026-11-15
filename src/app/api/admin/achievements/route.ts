import { forbidden, getAdminUser } from "@/lib/auth/session";
import { getAdminAchievements } from "@/lib/achievement-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every plate, including the soft-deleted ones, for the admin manager. */
export async function GET() {
  const user = await getAdminUser();
  if (!user) return forbidden();
  return Response.json(await getAdminAchievements());
}
