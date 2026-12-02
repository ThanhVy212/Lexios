/**
 * Google OAuth 2.0 (authorization-code flow) with plain fetch calls — no SDK
 * needed for "sign in with Google".
 */
const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

export interface GoogleProfile {
  googleId: string;
  email: string;
  name: string;
  avatar: string;
}

/**
 * Explicit result instead of `null`, so the callback can tell an unverified
 * address apart from a network/configuration failure.
 */
export type GoogleExchangeResult =
  | { status: "ok"; profile: GoogleProfile }
  | { status: "unverified" }
  | { status: "failed" };

export function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function appOrigin(request: Request) {
  const configured = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  return new URL(request.url).origin;
}

export function googleRedirectUri(request: Request) {
  // Defaults to the NextAuth-style path, which is what most Google Cloud
  // projects already have registered; `/api/auth/google/callback` answers the
  // same handler as well.
  return process.env.GOOGLE_REDIRECT_URI?.trim() || `${appOrigin(request)}/api/auth/callback/google`;
}

export function googleAuthUrl(request: Request, state: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: googleRedirectUri(request),
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "select_account",
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

export async function exchangeGoogleCode(
  code: string,
  request: Request
): Promise<GoogleExchangeResult> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: googleRedirectUri(request),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    console.error("[lexio] Google token exchange failed:", response.status, await response.text());
    return { status: "failed" };
  }

  const tokens = (await response.json()) as { access_token?: string };
  if (!tokens.access_token) return { status: "failed" };

  const profileResponse = await fetch(USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    cache: "no-store",
  });
  if (!profileResponse.ok) {
    console.error("[lexio] Google userinfo failed:", profileResponse.status);
    return { status: "failed" };
  }

  const profile = (await profileResponse.json()) as {
    sub?: string;
    email?: string;
    name?: string;
    picture?: string;
    email_verified?: boolean | string;
  };

  if (!profile.sub || !profile.email) return { status: "failed" };

  // Fail closed. Signing in with an unverified address would let someone claim
  // an existing password account that uses the same email.
  if (profile.email_verified !== true && profile.email_verified !== "true") {
    console.warn("[lexio] Google sign-in refused: email is not verified");
    return { status: "unverified" };
  }

  return {
    status: "ok",
    profile: {
      googleId: profile.sub,
      email: profile.email.toLowerCase(),
      name: profile.name?.trim() || profile.email.split("@")[0],
      avatar: profile.picture ?? "",
    },
  };
}
