import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { countPendingReports } from "@/lib/report-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return unauthorized();

  const pendingCount = await countPendingReports();
  return Response.json({ pendingCount });
}
