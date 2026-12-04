import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  REFRESH_COOKIE,
  resumeRotatedSession,
  rotateSession,
  setAccessCookie,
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
    // A parallel session probe may have rotated this token a moment ago. It is
    // still the same account, and the browser already holds the new cookie, so
    // answer with a fresh access token instead of failing the page's request.
    const resumed = await resumeRotatedSession(token);
    if (resumed) {
      const response = NextResponse.json({
        user: resumed.user,
        expiresIn: ACCESS_TTL_MINUTES * 60,
      });
      setAccessCookie(response, resumed.accessToken, request);
      return response;
    }

    // Do not clear cookies here: another tab may have rotated the token while
    // this request was in flight, and clearing would wipe its fresh session.
    return NextResponse.json({ error: "invalid_session" }, { status: 401 });
  }

  const response = NextResponse.json({
    user: rotated.user,
    expiresIn: ACCESS_TTL_MINUTES * 60,
  });
  setAuthCookies(response, rotated.tokens, request);
  return response;
}
