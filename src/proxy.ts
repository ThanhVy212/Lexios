import { NextResponse, type NextRequest } from "next/server";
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
 * Applies the API rate limit and mirrors the counters as response headers so
 * clients can back off before they are rejected.
 */
async function rateLimitApi(request: NextRequest) {
  const tier = resolveRateLimitTier(request.nextUrl.pathname, request.method);
  const result = await limitRequest(tier, requestIdentifier(request.headers));

  const headers = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.reset / 1000)),
  };

  if (!result.success) {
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
 * the JWT is still valid (it lives 15 minutes). Expired access tokens are
 * exchanged for new ones client-side via /api/auth/refresh.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // APIs keep their own auth handling, but every call spends from a bucket.
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return rateLimitApi(request);
  }

  const signedIn = Boolean(
    request.cookies.get(ACCESS_COOKIE)?.value || request.cookies.get(REFRESH_COOKIE)?.value
  );

  if (AUTH_PAGES.some((page) => matches(page, pathname))) {
    return signedIn ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
  }

  if (!signedIn && MEMBER_ONLY.some((page) => matches(page, pathname))) {
    const signin = new URL("/signin", request.url);
    signin.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(signin);
  }

  // Everything else is readable without an account.
  return NextResponse.next();
}

export const config = {
  // Pages first (auth redirects), then the JSON API for rate limiting.
  matcher: ["/((?!api|_next|.*\\..*).*)", "/api/:path*"],
};
