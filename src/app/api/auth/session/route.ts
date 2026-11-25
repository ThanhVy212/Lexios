import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  getAuthUser,
  rotateSession,
  setAuthCookies,
} from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Returns the signed-in account. An expired access token is transparently
 * refreshed here, so opening the app after a break never bounces the user out.
 * Guests get `{ user: null }` with a 200: "no session" is a normal answer, not
 * an error, and it keeps the browser console clean for signed-out visitors.
 */
export async function GET(request: Request) {
  const user = await getAuthUser();
  if (user) return NextResponse.json({ user }, { headers: NO_STORE });

  const store = await cookies();
  const token = store.get(REFRESH_COOKIE)?.value;
  if (token) {
    const rotated = await rotateSession(token, request);
    if (rotated) {
      const response = NextResponse.json({ user: rotated.user });
      setAuthCookies(response, rotated.tokens, request);
      return response;
    }
    // Another tab may have rotated this token while the request was in flight.
    // Leave the cookies alone so that tab's fresh session is not wiped.
    return NextResponse.json({ user: null }, { headers: NO_STORE });
  }

  const response = NextResponse.json({ user: null }, { headers: NO_STORE });
  clearAuthCookies(response, request);
  return response;
}
