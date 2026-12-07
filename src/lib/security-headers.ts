/**
 * HTTP security headers applied to every response through `next.config.ts`.
 *
 * The CSP is static (no per-request nonce) because the app is largely statically
 * rendered and a nonce would force every page into dynamic rendering. Inline
 * scripts/styles stay allowed for the Next.js runtime, but external script
 * origins, framing, plugins, and cross-origin form posts are blocked.
 */

export interface HeaderEntry {
  key: string;
  value: string;
}

export function contentSecurityPolicy(isDev: boolean): string {
  return [
    "default-src 'self'",
    // Next.js hydrates the page with inline bootstrap scripts.
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    // Word images may be hosted anywhere; only HTTPS is accepted.
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    "font-src 'self' data:",
    // All API calls are same-origin. The dev server needs its HMR socket.
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/**
 * The worker script carries its own CSP, which applies to fetches the worker
 * makes while answering `fetch` events. It has to reach cross-origin photos
 * (Cloudinary word images, Google avatars) or every image it proxies fails
 * with a 504. The page itself keeps the stricter `connect-src 'self'`.
 */
export function serviceWorkerContentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    "connect-src 'self' https:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    "object-src 'none'",
    "base-uri 'self'",
  ].join("; ");
}

export function buildSecurityHeaders({ isDev = false }: { isDev?: boolean } = {}): HeaderEntry[] {
  const headers: HeaderEntry[] = [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(isDev) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    },
    // Avoid DNS lookups for every link before the user follows one.
    { key: "X-DNS-Prefetch-Control", value: "off" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];

  // HSTS on plain-HTTP development hosts would be ignored at best and can
  // poison localhost in some browsers, so only production sends it.
  if (!isDev) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }

  return headers;
}
