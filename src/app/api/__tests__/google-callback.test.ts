import { beforeEach, describe, expect, it, vi } from "vitest";

const google = vi.hoisted(() => ({
  exchangeGoogleCode: vi.fn(),
  appOrigin: () => "https://lexio.test",
}));

vi.mock("@/lib/auth/google", () => google);
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "state-123" }) }),
}));
vi.mock("@/lib/auth/session", () => ({
  OAUTH_STATE_COOKIE: "lexio_oauth_state",
  isSecureRequest: () => false,
  issueSession: vi.fn(),
  setAuthCookies: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ connectDB: vi.fn() }));
vi.mock("@/lib/models/User", () => ({ UserModel: {} }));
vi.mock("@/lib/user-words", () => ({ ensureUserWordsCollection: vi.fn() }));

import { GET } from "@/app/api/auth/google/callback/route";

function callbackRequest() {
  return new Request("https://lexio.test/api/auth/callback/google?state=state-123&code=abc");
}

function errorCode(response: Response) {
  const location = response.headers.get("location") ?? "";
  return new URL(location).searchParams.get("error");
}

beforeEach(() => {
  google.exchangeGoogleCode.mockReset();
});

describe("GET /api/auth/google/callback", () => {
  it("sends unverified accounts back with a dedicated error", async () => {
    google.exchangeGoogleCode.mockResolvedValue({ status: "unverified" });

    const response = await GET(callbackRequest());

    expect(response.status).toBe(307);
    expect(errorCode(response)).toBe("google_unverified");
  });

  it("keeps the generic error for a failed exchange", async () => {
    google.exchangeGoogleCode.mockResolvedValue({ status: "failed" });

    const response = await GET(callbackRequest());

    expect(response.status).toBe(307);
    expect(errorCode(response)).toBe("google_failed");
  });
});
