/**
 * CSRF guard for state-changing API requests.
 *
 * Session cookies are HttpOnly and `SameSite=Lax`, which already blocks most
 * cross-site form posts. This check adds an explicit, origin-based layer so a
 * write is only accepted from the app itself (or a configured public origin
 * when a reverse proxy rewrites the internal request URL).
 *
 * Browsers send `Origin` on cross-site POST/PUT/PATCH/DELETE. The
 * `Sec-Fetch-Site` and `Referer` fallbacks cover older clients that omit it.
 * A request with none of the three headers cannot come from another website,
 * so non-browser tools keep working.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isStateChanging(method: string) {
  return !SAFE_METHODS.has(method.toUpperCase());
}

function allowedOrigins(request: Request) {
  const origins = new Set<string>();

  try {
    origins.add(new URL(request.url).origin);
  } catch {
    // A malformed URL cannot match any origin; the header checks below fail.
  }

  const configured = process.env.APP_URL?.trim();
  if (configured) {
    try {
      origins.add(new URL(configured).origin);
    } catch {
      // Ignore an invalid APP_URL instead of opening the guard.
    }
  }

  return origins;
}

/** True only when the request is a write coming from another origin. */
export function isCrossOriginWrite(request: Request) {
  if (!isStateChanging(request.method)) return false;

  const allowed = allowedOrigins(request);

  const origin = request.headers.get("origin");
  if (origin) return !allowed.has(origin);

  // `same-site` is a sibling subdomain, not the app itself; reject it too.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return !allowed.has(new URL(referer).origin);
    } catch {
      return true;
    }
  }

  return false;
}

export function crossOriginRejected() {
  return Response.json(
    { error: "cross_origin_request", code: "cross_origin_request" },
    { status: 403, headers: { "Cache-Control": "no-store" } }
  );
}
