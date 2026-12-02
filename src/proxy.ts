import { NextResponse, type NextRequest } from "next/server";
import { verifyAccessToken } from "@/lib/auth/tokens";
import { crossOriginRejected, isCrossOriginWrite } from "@/lib/csrf";
import { limitRequest, requestIdentifier, resolveRateLimitTier } from "@/lib/rate-limit";

const ACCESS_COOKIE = "lexio_access";
const REFRESH_COOKIE = "lexio_refresh";

/** Pages that stay open to guests; both redirect home once signed in. */
const AUTH_PAGES = ["/signin", "/signup"];

/**
 * Pages that need an account. Guests can browse, learn and review the shared
 * dictionary, but anything that writes to their own collection starts with a
 * sign-in.
 */
const MEMBER_ONLY = ["/add", "/admin"];

function matches(page: string, pathname: string) {
  return pathname === page || pathname.startsWith(`${page}/`);
}

/**
 * OAuth2 travels as a full-page navigation, never as a `fetch`, so a 429 JSON
 * body would leave the user staring at raw text. These paths bounce back to
 * the sign-in screen with a localized message instead.
 */
const BROWSER_AUTH_ROUTES = ["/api/auth/google", "/api/auth/callback/google"];

function isBrowserAuthRoute(pathname: string) {
  return BROWSER_AUTH_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

/** Redirects depend on cookies, so intermediaries must not cache them. */
function redirectTo(url: URL) {
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * Applies the API rate limit and mirrors the counters as response headers so
 * clients can back off before they are rejected.
 */
async function rateLimitApi(request: NextRequest) {
  // A write from another origin is rejected before it spends rate-limit budget
  // or reaches a route handler. Safe methods (GET/HEAD) stay readable.
  if (isCrossOriginWrite(request)) return crossOriginRejected();

  const { pathname } = request.nextUrl;
  const tier = resolveRateLimitTier(pathname, request.method);
  const result = await limitRequest(tier, requestIdentifier(request.headers));
  const headers = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.reset / 1000)),
  };

  if (!result.success) {
    if (isBrowserAuthRoute(pathname)) {
      const signin = new URL("/signin", request.url);
      signin.searchParams.set("error", "rate_limited");
      return redirectTo(signin);
    }

    return NextResponse.json(
      { error: "rate_limited", retryAfter: result.retryAfter },
      {
        status: 429,
        headers: {
          ...headers,
          "Retry-After": String(result.retryAfter),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const response = NextResponse.next();
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

/**
 * Optimistic gate only: it checks that a session cookie exists, never whether
 * the refresh token is still valid. Access tokens are verified because they
 * are self-contained, so an expired or stale cookie cannot trap the user on
 * the auth pages. Expired access tokens are exchanged for new ones client-side
 * via /api/auth/session and /api/auth/refresh.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // APIs keep their own auth handling, but every call spends from a bucket.
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return rateLimitApi(request);
  }

  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const hasSession = Boolean(accessToken || refreshToken);
  // A cookie that fails signature/expiry checks is not a session. Checking it
  // here prevents the loop where a stale cookie bounced /signin back to "/"
  // while the client had already resolved the visitor as a guest.
  const hasValidAccess = accessToken ? Boolean(await verifyAccessToken(accessToken)) : false;

  if (AUTH_PAGES.some((page) => matches(page, pathname))) {
    // Only skip the sign-in page when the access token verifies. With an
    // expired access token the page itself refreshes the session and then
    // redirects, so a valid refresh cookie still lands the user back home.
    return hasValidAccess ? redirectTo(new URL("/", request.url)) : NextResponse.next();
  }

  if (!hasSession && MEMBER_ONLY.some((page) => matches(page, pathname))) {
    const signin = new URL("/signin", request.url);
    signin.searchParams.set("next", `${pathname}${search}`);
    return redirectTo(signin);
  }

  // Everything else is readable without an account.
  return NextResponse.next();
}

export const config = {
  // Pages first (auth redirects), then the JSON API for rate limiting.
  matcher: ["/((?!api|_next|.*\\..*).*)", "/api/:path*"],
};
