import { getAuthUser } from "@/lib/auth/session";
import { getWordStats } from "@/lib/server-words";
import { isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const user = await getAuthUser();
  const stats = await getWordStats(user?.id);
  return Response.json({ ...stats, dbConfigured: isDbConfigured() }, { headers: NO_STORE });
}
