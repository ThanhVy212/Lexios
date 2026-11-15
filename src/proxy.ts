import { NextResponse, type NextRequest } from "next/server";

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
 * Optimistic gate only: it checks that a session cookie exists, never whether
 * the JWT is still valid (it lives 15 minutes). Expired access tokens are
 * exchanged for new ones client-side via /api/auth/refresh.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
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
  // Pages only: APIs, Next internals and static files keep their own handling.
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
