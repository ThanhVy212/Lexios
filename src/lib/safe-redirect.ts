/**
 * Same-origin redirect targets for the sign-in flow.
 *
 * `?next=` is attacker-controlled, so a simple `startsWith("/")` check is not
 * enough: browsers treat `\` as `/`, strip tabs/newlines, and resolve `//host`
 * as a different origin. Parsing with `URL` applies those same normalizations
 * before the origin check, which turns every bypass into a rejected value
 * instead of a cross-origin redirect.
 */

/** Only local paths this app could actually serve are accepted. */
const FALLBACK = "/";
const MAX_LENGTH = 2048;
const SENTINEL_ORIGIN = "https://lexio.invalid";

export function safeNextPath(value: string | null | undefined, fallback = FALLBACK): string {
  if (typeof value !== "string") return fallback;

  const candidate = value.trim();
  if (!candidate || candidate.length > MAX_LENGTH) return fallback;

  // The app only ever generates absolute paths. Reject schemes, relative
  // paths, and the protocol-relative form before parsing.
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return fallback;

  // Browsers normalize these to separators; reject them outright so the value
  // cannot change meaning between the server and `window.location`.
  if (candidate.includes("\\") || /[\u0000-\u001f\u007f]/.test(candidate)) return fallback;

  try {
    const target = new URL(candidate, SENTINEL_ORIGIN);
    if (target.origin !== SENTINEL_ORIGIN) return fallback;
    if (target.username || target.password) return fallback;

    const path = `${target.pathname}${target.search}${target.hash}`;
    if (!path.startsWith("/") || path.startsWith("//")) return fallback;
    return path;
  } catch {
    return fallback;
  }
}
