import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `public/sw.js` is plain JavaScript loaded by the browser, so its routing is
 * asserted from the source. The regression that matters: API navigations
 * (Google OAuth) must reach the network before the navigation strategy, because
 * a navigation request is fetched with `redirect: "manual"` and the worker
 * cannot follow it. Falling through used to answer the redirect with the cached
 * app shell, leaving the browser on /api/auth/google while still signed out.
 */
const source = readFileSync(path.join(process.cwd(), "public", "sw.js"), "utf8");
const handleBody = source.slice(
  source.indexOf("async function handle(request)"),
  source.indexOf('self.addEventListener("fetch"')
);

describe("public/sw.js routing", () => {
  it("sends API requests to the network before navigation handling", () => {
    const apiBypass = handleBody.indexOf('url.pathname.startsWith("/api/")');
    const navigation = handleBody.indexOf('request.mode === "navigate"');

    expect(apiBypass).toBeGreaterThan(-1);
    expect(navigation).toBeGreaterThan(-1);
    expect(apiBypass).toBeLessThan(navigation);
    // One bypass only: a later duplicate would hide a dead branch.
    expect(handleBody.indexOf('url.pathname.startsWith("/api/")', apiBypass + 1)).toBe(-1);
  });

  it("keeps the pronunciation cache ahead of the API bypass", () => {
    const tts = handleBody.indexOf('url.pathname === "/api/tts"');
    const apiBypass = handleBody.indexOf('url.pathname.startsWith("/api/")');

    expect(tts).toBeGreaterThan(-1);
    expect(tts).toBeLessThan(apiBypass);
  });
});
