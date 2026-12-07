import { describe, expect, it } from "vitest";
import {
  buildSecurityHeaders,
  contentSecurityPolicy,
  serviceWorkerContentSecurityPolicy,
} from "@/lib/security-headers";

function toMap(entries: ReturnType<typeof buildSecurityHeaders>) {
  return new Map(entries.map((entry) => [entry.key.toLowerCase(), entry.value]));
}

describe("buildSecurityHeaders", () => {
  it("sends the full production header set", () => {
    const headers = toMap(buildSecurityHeaders({ isDev: false }));
    const csp = headers.get("content-security-policy") ?? "";

    expect(headers.get("strict-transport-security")).toBe(
      "max-age=63072000; includeSubDomains; preload"
    );
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("permissions-policy")).toContain("camera=()");
    expect(headers.get("permissions-policy")).toContain("microphone=()");
    expect(headers.get("permissions-policy")).toContain("geolocation=()");
    expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("relaxes only what local development needs", () => {
    const headers = toMap(buildSecurityHeaders({ isDev: true }));
    const csp = headers.get("content-security-policy") ?? "";

    expect(headers.has("strict-transport-security")).toBe(false);
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("does not allow external scripts, frames, or objects", () => {
    const directives = contentSecurityPolicy(false)
      .split(";")
      .map((directive) => directive.trim());

    const scriptSrc = directives.find((directive) => directive.startsWith("script-src")) ?? "";
    expect(scriptSrc).toBe("script-src 'self' 'unsafe-inline'");
    expect(directives).toContain("object-src 'none'");
    expect(directives).toContain("frame-src 'none'");
  });

  it("lets the service worker fetch remote photos without relaxing the page", () => {
    const worker = serviceWorkerContentSecurityPolicy()
      .split(";")
      .map((directive) => directive.trim());

    expect(worker).toContain("connect-src 'self' https:");
    expect(worker).toContain("object-src 'none'");
    // The page CSP stays strict: only the worker may reach remote images.
    expect(contentSecurityPolicy(false)).toContain("connect-src 'self';");
  });
});
