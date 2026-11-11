import { getWordStats } from "@/lib/server-words";
import { isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const stats = await getWordStats();
  return Response.json({ ...stats, dbConfigured: isDbConfigured() });
}
