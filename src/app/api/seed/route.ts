import type { NextRequest } from "next/server";
import { countWords, seedWordsToMongo } from "@/lib/server-words";
import { isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    dbConfigured: isDbConfigured(),
    words: await countWords(),
  });
}

export async function POST(request: NextRequest) {
  const secret = process.env.SEED_SECRET;
  if (secret && request.nextUrl.searchParams.get("secret") !== secret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDbConfigured()) {
    return Response.json(
      { error: "MONGODB_URI is not configured. Add it to .env.local first." },
      { status: 400 }
    );
  }
  try {
    const count = await seedWordsToMongo();
    return Response.json({ ok: true, seeded: count });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Seeding failed" },
      { status: 500 }
    );
  }
}
