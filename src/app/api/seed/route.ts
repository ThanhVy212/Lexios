import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getAdminUser } from "@/lib/auth/session";
import { countWords, seedWordsToMongo } from "@/lib/server-words";
import { isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_SECRET_LENGTH = 16;

function providedSecret(request: NextRequest) {
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  if (authorization.toLowerCase().startsWith("bearer ")) {
    return authorization.slice(7).trim();
  }
  // Header only: a `?secret=` query would leak into access logs, browser
  // history, and the Referer of any link followed from the response.
  return request.headers.get("x-seed-secret")?.trim() || "";
}

function secretMatches(provided: string, expected: string) {
  if (!provided || !expected) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

export async function GET() {
  return Response.json({
    dbConfigured: isDbConfigured(),
    words: await countWords(),
  });
}

/**
 * Seeding overwrites dictionary rows, so it is restricted to an admin session
 * or a configured `SEED_SECRET`. If neither is available the route fails closed
 * instead of exposing an unauthenticated write endpoint.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser();
  if (!admin) {
    const configured = process.env.SEED_SECRET?.trim() ?? "";
    if (configured.length < MIN_SECRET_LENGTH) {
      return Response.json({ error: "seed_not_configured" }, { status: 503 });
    }
    if (!secretMatches(providedSecret(request), configured)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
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
    console.error("[lexio] seeding failed:", error);
    return Response.json({ error: "Seeding failed" }, { status: 500 });
  }
}
