import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { appOrigin, googleAuthUrl, googleConfigured } from "@/lib/auth/google";
import { OAUTH_STATE_COOKIE, isSecureRequest } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Kicks off Google's OAuth 2.0 authorization-code flow. */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  if (!googleConfigured()) {
    return NextResponse.redirect(new URL("/signin?error=google_config", origin));
  }

  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(googleAuthUrl(request, state));
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(request),
    path: "/",
    maxAge: 600,
    priority: "high",
  });
  return response;
}
