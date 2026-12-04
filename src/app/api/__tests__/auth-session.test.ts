import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  REFRESH_COOKIE: "lexio_refresh",
  ACCESS_COOKIE: "lexio_access",
  getAuthUser: vi.fn(),
  rotateSession: vi.fn(),
  resumeRotatedSession: vi.fn(),
  setAuthCookies: vi.fn(),
  setAccessCookie: vi.fn(),
  clearAuthCookies: vi.fn(),
}));

const jar = vi.hoisted(() => ({ values: new Map<string, string>() }));

vi.mock("@/lib/auth/session", () => auth);
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = jar.values.get(name);
      return value === undefined ? undefined : { name, value };
    },
  }),
}));

import { GET as sessionGET } from "@/app/api/auth/session/route";
import { POST as refreshPOST } from "@/app/api/auth/refresh/route";

const user = {
  id: "user-1",
  email: "learner@example.com",
  name: "Learner",
  avatar: "",
  provider: "local" as const,
  role: "user" as const,
  settings: {} as never,
  createdAt: new Date().toISOString(),
};

function request(path = "/api/auth/session") {
  return new Request(`https://lexio.test${path}`, { method: "POST" });
}

beforeEach(() => {
  jar.values.clear();
  for (const mock of Object.values(auth)) {
    if (typeof mock === "function" && "mockReset" in mock) mock.mockReset();
  }
});

describe("GET /api/auth/session", () => {
  it("returns the account when the access token is still valid", async () => {
    auth.getAuthUser.mockResolvedValue(user);

    const response = await sessionGET(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ user });
    expect(auth.rotateSession).not.toHaveBeenCalled();
  });

  it("rotates an expired access token and stores both cookies", async () => {
    jar.values.set("lexio_refresh", "old-refresh");
    auth.getAuthUser.mockResolvedValue(null);
    auth.rotateSession.mockResolvedValue({
      user,
      tokens: { accessToken: "new-access", refreshToken: "new-refresh" },
    });

    const response = await sessionGET(request());

    await expect(response.json()).resolves.toEqual({ user });
    expect(auth.setAuthCookies).toHaveBeenCalledWith(
      expect.anything(),
      { accessToken: "new-access", refreshToken: "new-refresh" },
      expect.anything()
    );
  });

  it("hydrates the account when a parallel request won the rotation race", async () => {
    jar.values.set("lexio_refresh", "old-refresh");
    auth.getAuthUser.mockResolvedValue(null);
    auth.rotateSession.mockResolvedValue(null);
    auth.resumeRotatedSession.mockResolvedValue({ user, accessToken: "fresh-access" });

    const response = await sessionGET(request());

    await expect(response.json()).resolves.toEqual({ user });
    expect(auth.resumeRotatedSession).toHaveBeenCalledWith("old-refresh");
    // Only the access cookie is refreshed; the winning response owns the
    // rotated refresh cookie and must not be overwritten.
    expect(auth.setAccessCookie).toHaveBeenCalledWith(
      expect.anything(),
      "fresh-access",
      expect.anything()
    );
    expect(auth.setAuthCookies).not.toHaveBeenCalled();
    expect(auth.clearAuthCookies).not.toHaveBeenCalled();
  });

  it("stays a guest without wiping cookies for a genuinely invalid token", async () => {
    jar.values.set("lexio_refresh", "stale-refresh");
    auth.getAuthUser.mockResolvedValue(null);
    auth.rotateSession.mockResolvedValue(null);
    auth.resumeRotatedSession.mockResolvedValue(null);

    const response = await sessionGET(request());

    await expect(response.json()).resolves.toEqual({ user: null });
    expect(auth.clearAuthCookies).not.toHaveBeenCalled();
  });

  it("clears cookies when there is no session at all", async () => {
    auth.getAuthUser.mockResolvedValue(null);

    const response = await sessionGET(request());

    await expect(response.json()).resolves.toEqual({ user: null });
    expect(auth.clearAuthCookies).toHaveBeenCalled();
  });
});

describe("POST /api/auth/refresh", () => {
  it("rejects a request without a refresh cookie", async () => {
    const response = await refreshPOST(request("/api/auth/refresh"));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "no_session" });
  });

  it("returns an access token when a parallel request just rotated the cookie", async () => {
    jar.values.set("lexio_refresh", "old-refresh");
    auth.rotateSession.mockResolvedValue(null);
    auth.resumeRotatedSession.mockResolvedValue({ user, accessToken: "fresh-access" });

    const response = await refreshPOST(request("/api/auth/refresh"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ user });
    expect(auth.setAccessCookie).toHaveBeenCalled();
    expect(auth.setAuthCookies).not.toHaveBeenCalled();
  });

  it("keeps returning 401 for an invalid token", async () => {
    jar.values.set("lexio_refresh", "stale-refresh");
    auth.rotateSession.mockResolvedValue(null);
    auth.resumeRotatedSession.mockResolvedValue(null);

    const response = await refreshPOST(request("/api/auth/refresh"));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "invalid_session" });
  });
});
