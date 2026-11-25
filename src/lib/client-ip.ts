import { isIP } from "node:net";

/**
 * Client address used for rate-limit buckets and session audit rows.
 *
 * Forwarding headers are plain request headers, so a client can send any value
 * it likes. They are only trustworthy when a reverse proxy in front of the app
 * overwrites or appends them. This module therefore:
 *
 * - ignores the headers unless the deployment declares a trusted proxy
 *   (`TRUST_PROXY_HEADERS=true`, or `VERCEL=1` which sets it automatically);
 * - counts trusted hops from the right, so a spoofed left-hand entry cannot
 *   become the bucket key;
 * - validates the result with `net.isIP`, so arbitrary text never reaches
 *   Redis or the database.
 *
 * Direct deployments without a proxy get one shared bucket (`unknown`). That is
 * deliberate: trusting a client-supplied value would let one caller rotate
 * `x-forwarded-for` and bypass every limit.
 */

/** Shared bucket for requests whose address cannot be established. */
export const UNKNOWN_CLIENT_IP = "unknown";

const MAX_HEADER_LENGTH = 1024;
const DEFAULT_TRUSTED_HOPS = 1;

function proxiesAreTrusted() {
  return process.env.TRUST_PROXY_HEADERS === "true" || Boolean(process.env.VERCEL);
}

/** Number of proxies directly in front of the app that append to the chain. */
function trustedProxyHops() {
  const configured = Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? "", 10);
  if (!Number.isInteger(configured) || configured < 1) return DEFAULT_TRUSTED_HOPS;
  return Math.min(configured, 10);
}

/**
 * Normalizes one forwarded address. Accepts bare IPv4/IPv6, `1.2.3.4:5678`,
 * and `[2001:db8::1]:443`. Zone ids are dropped. Returns `null` for anything
 * that is not an IP address.
 */
export function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) return null;

  let value = raw.trim();
  if (!value || value.length > 64) return null;

  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end === -1) return null;
    value = value.slice(1, end);
  } else if (value.split(":").length === 2) {
    // IPv4 with a port. IPv6 always has more than one colon.
    const [host, port] = value.split(":");
    if (host && port && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && /^\d{1,5}$/.test(port)) {
      value = host;
    }
  }

  // RFC 4007 zone identifier, e.g. `fe80::1%eth0`.
  value = value.replace(/%.+$/, "");
  if (isIP(value) === 0) return null;
  return value.toLowerCase();
}

function forwardedAddress(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for");
  if (!forwarded || forwarded.length > MAX_HEADER_LENGTH) return null;

  const chain = forwarded
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (chain.length === 0) return null;

  const hops = Math.min(trustedProxyHops(), chain.length);
  return normalizeIp(chain[chain.length - hops]);
}

/**
 * Returns the validated client address, or `UNKNOWN_CLIENT_IP` when the
 * deployment has not declared a trusted proxy. Never returns raw header text.
 */
export function clientIp(headers: Headers): string {
  if (!proxiesAreTrusted()) return UNKNOWN_CLIENT_IP;

  return (
    forwardedAddress(headers) ??
    normalizeIp(headers.get("x-real-ip")) ??
    normalizeIp(headers.get("cf-connecting-ip")) ??
    UNKNOWN_CLIENT_IP
  );
}
