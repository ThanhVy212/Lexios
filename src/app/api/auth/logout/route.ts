import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { REFRESH_COOKIE, clearAuthCookies, revokeSession } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const store = await cookies();
  await revokeSession(store.get(REFRESH_COOKIE)?.value);

  const response = NextResponse.json({ ok: true });
  clearAuthCookies(response, request);
  return response;
}
