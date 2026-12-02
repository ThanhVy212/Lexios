import { afterEach, describe, expect, it, vi } from "vitest";
import { isCrossOriginWrite, isStateChanging } from "@/lib/csrf";

function request(
  method: string,
  headers: Record<string, string> = {},
  url = "https://lexio.test/api/progress/practice"
) {
  return new Request(url, { method, headers });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isStateChanging", () => {
  it("treats only non-safe methods as writes", () => {
    expect(isStateChanging("POST")).toBe(true);
    expect(isStateChanging("delete")).toBe(true);
    expect(isStateChanging("GET")).toBe(false);
    expect(isStateChanging("HEAD")).toBe(false);
    expect(isStateChanging("OPTIONS")).toBe(false);
  });
});

describe("isCrossOriginWrite", () => {
  it("never blocks safe methods, even from another origin", () => {
    expect(isCrossOriginWrite(request("GET", { origin: "https://evil.test" }))).toBe(false);
    expect(isCrossOriginWrite(request("HEAD", { origin: "https://evil.test" }))).toBe(false);
  });

  it("accepts a write whose Origin matches the request origin", () => {
    expect(isCrossOriginWrite(request("POST", { origin: "https://lexio.test" }))).toBe(false);
  });

  it("rejects a write from another origin", () => {
    expect(isCrossOriginWrite(request("DELETE", { origin: "https://evil.test" }))).toBe(true);
    expect(isCrossOriginWrite(request("PATCH", { origin: "https://lexio.test.evil.test" }))).toBe(
      true
    );
  });

  it("rejects the opaque `null` origin", () => {
    expect(isCrossOriginWrite(request("POST", { origin: "null" }))).toBe(true);
  });

  it("falls back to Sec-Fetch-Site when Origin is missing", () => {
    expect(isCrossOriginWrite(request("POST", { "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(isCrossOriginWrite(request("POST", { "sec-fetch-site": "same-site" }))).toBe(true);
    expect(isCrossOriginWrite(request("POST", { "sec-fetch-site": "same-origin" }))).toBe(false);
  });

  it("falls back to Referer when the other headers are missing", () => {
    expect(isCrossOriginWrite(request("POST", { referer: "https://evil.test/page" }))).toBe(true);
    expect(isCrossOriginWrite(request("POST", { referer: "https://lexio.test/page" }))).toBe(false);
    expect(isCrossOriginWrite(request("POST", { referer: "not a url" }))).toBe(true);
  });

  it("allows non-browser writes that carry no browser metadata", () => {
    expect(isCrossOriginWrite(request("POST"))).toBe(false);
  });

  it("accepts the configured APP_URL behind a rewritten internal host", () => {
    vi.stubEnv("APP_URL", "https://app.example.com/");

    expect(
      isCrossOriginWrite(
        request("POST", { origin: "https://app.example.com" }, "http://internal:3000/api/progress")
      )
    ).toBe(false);
  });

  it("ignores an invalid APP_URL instead of opening the guard", () => {
    vi.stubEnv("APP_URL", "not a url");

    expect(isCrossOriginWrite(request("POST", { origin: "https://evil.test" }))).toBe(true);
  });
});
