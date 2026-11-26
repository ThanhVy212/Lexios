import { afterEach, describe, expect, it, vi } from "vitest";
import { UNKNOWN_CLIENT_IP, clientIp, normalizeIp } from "@/lib/client-ip";

function headers(values: Record<string, string>) {
  return new Headers(values);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("clientIp", () => {
  it("ignores forwarding headers when no trusted proxy is declared", () => {
    expect(
      clientIp(
        headers({
          "x-forwarded-for": "203.0.113.9",
          "x-real-ip": "203.0.113.8",
          "cf-connecting-ip": "203.0.113.7",
        })
      )
    ).toBe(UNKNOWN_CLIENT_IP);
  });

  it("uses the right-most address behind one trusted proxy", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");

    expect(
      clientIp(headers({ "x-forwarded-for": "1.2.3.4, 198.51.100.7" }))
    ).toBe("198.51.100.7");
  });

  it("counts additional trusted hops from the right", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");

    expect(
      clientIp(
        headers({ "x-forwarded-for": "1.2.3.4, 198.51.100.7, 192.0.2.10" })
      )
    ).toBe("198.51.100.7");
  });

  it("trusts Vercel forwarding headers automatically", () => {
    vi.stubEnv("VERCEL", "1");

    expect(clientIp(headers({ "x-forwarded-for": "198.51.100.20" }))).toBe(
      "198.51.100.20"
    );
  });

  it("falls back to validated real-ip headers only when trusted", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");

    expect(
      clientIp(
        headers({
          "x-forwarded-for": "not-an-ip",
          "x-real-ip": "198.51.100.21",
        })
      )
    ).toBe("198.51.100.21");

    expect(
      clientIp(
        headers({
          "x-forwarded-for": "not-an-ip",
          "cf-connecting-ip": "198.51.100.22",
        })
      )
    ).toBe("198.51.100.22");
  });

  it("never returns unvalidated header text", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");

    expect(
      clientIp(headers({ "x-forwarded-for": "<script>alert(1)</script>" }))
    ).toBe(UNKNOWN_CLIENT_IP);
  });

  it("caps oversized forwarding headers", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");

    expect(clientIp(headers({ "x-forwarded-for": "1".repeat(1_100) }))).toBe(
      UNKNOWN_CLIENT_IP
    );
  });
});

describe("normalizeIp", () => {
  it("strips IPv4 ports", () => {
    expect(normalizeIp("203.0.113.5:8080")).toBe("203.0.113.5");
  });

  it("strips brackets and ports from IPv6 addresses", () => {
    expect(normalizeIp("[2001:DB8::1]:443")).toBe("2001:db8::1");
  });

  it("drops IPv6 zone identifiers", () => {
    expect(normalizeIp("fe80::1%eth0")).toBe("fe80::1");
  });

  it("rejects empty and non-address values", () => {
    expect(normalizeIp("")).toBeNull();
    expect(normalizeIp("example.com")).toBeNull();
    expect(normalizeIp("999.1.1.1")).toBeNull();
  });
});
