import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exchangeGoogleCode } from "@/lib/auth/google";

const request = new Request("https://lexio.test/api/auth/callback/google");

interface UserInfo {
  sub?: string;
  email?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean | string;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Queues the token exchange and the userinfo response in call order. */
function mockGoogle(profile: UserInfo, options: { tokenStatus?: number } = {}) {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      options.tokenStatus && options.tokenStatus >= 400
        ? jsonResponse({ error: "invalid_grant" }, options.tokenStatus)
        : jsonResponse({ access_token: "access-token" })
    )
    .mockResolvedValueOnce(jsonResponse(profile));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("exchangeGoogleCode", () => {
  it("returns the profile when Google marks the email as verified", async () => {
    mockGoogle({
      sub: "google-1",
      email: "Learner@Example.com",
      name: "  Learner  ",
      picture: "https://cdn.test/avatar.png",
      email_verified: true,
    });

    const result = await exchangeGoogleCode("code", request);

    expect(result).toEqual({
      status: "ok",
      profile: {
        googleId: "google-1",
        email: "learner@example.com",
        name: "Learner",
        avatar: "https://cdn.test/avatar.png",
      },
    });
  });

  it("accepts the string form Google sometimes returns", async () => {
    mockGoogle({
      sub: "google-1",
      email: "learner@example.com",
      email_verified: "true",
    });

    await expect(exchangeGoogleCode("code", request)).resolves.toMatchObject({
      status: "ok",
    });
  });

  it("marks an unverified email without returning a profile", async () => {
    mockGoogle({
      sub: "google-1",
      email: "learner@example.com",
      email_verified: false,
    });

    await expect(exchangeGoogleCode("code", request)).resolves.toEqual({
      status: "unverified",
    });
  });

  it("fails closed when email_verified is missing", async () => {
    mockGoogle({ sub: "google-1", email: "learner@example.com" });

    await expect(exchangeGoogleCode("code", request)).resolves.toEqual({
      status: "unverified",
    });
  });

  it("reports a failed token exchange", async () => {
    mockGoogle({ sub: "google-1", email: "learner@example.com" }, { tokenStatus: 400 });

    await expect(exchangeGoogleCode("code", request)).resolves.toEqual({
      status: "failed",
    });
  });

  it("reports a profile without a stable id", async () => {
    mockGoogle({ email: "learner@example.com", email_verified: true });

    await expect(exchangeGoogleCode("code", request)).resolves.toEqual({
      status: "failed",
    });
  });
});
