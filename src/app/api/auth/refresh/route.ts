import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  rotateSession,
  setAuthCookies,
} from "@/lib/auth/session";
import { ACCESS_TTL_MINUTES } from "@/lib/auth/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Exchanges the refresh cookie for a new access cookie (and rotates the refresh token). */
export async function POST(request: Request) {
  const store = await cookies();
  const token = store.get(REFRESH_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: "no_session" }, { status: 401 });
  }

  const rotated = await rotateSession(token, request);
  if (!rotated) {
    const response = NextResponse.json({ error: "invalid_session" }, { status: 401 });
    clearAuthCookies(response, request);
    return response;
  }

  const response = NextResponse.json({
    user: rotated.user,
    expiresIn: ACCESS_TTL_MINUTES * 60,
  });
  setAuthCookies(response, rotated.tokens, request);
  return response;
}
