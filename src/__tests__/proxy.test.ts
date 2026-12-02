import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { signAccessToken } from "@/lib/auth/tokens";
import { proxy } from "@/proxy";

process.env.AUTH_JWT_SECRET = "test-secret-".padEnd(48, "x");

async function validAccessCookie() {
  const token = await signAccessToken({
    sub: "user-1",
    email: "learner@example.test",
    name: "Learner",
    role: "user",
  });
  return `lexio_access=${token}`;
}

describe("proxy auth redirects", () => {
  it("sends guests to sign-in with an internal next target", async () => {
    const response = await proxy(new NextRequest("https://lexio.test/add?deck=1"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://lexio.test/signin?next=%2Fadd%3Fdeck%3D1"
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("does not let a signed-in visitor stay on the auth pages", async () => {
    const response = await proxy(
      new NextRequest("https://lexio.test/signin", {
        headers: { cookie: await validAccessCookie() },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://lexio.test/");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("lets a stale cookie open the sign-in page instead of bouncing home", async () => {
    const response = await proxy(
      new NextRequest("https://lexio.test/signin", {
        headers: { cookie: "lexio_access=stale; lexio_refresh=stale" },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets a refresh-only session open the sign-in page for the client to rotate", async () => {
    const response = await proxy(
      new NextRequest("https://lexio.test/signin", {
        headers: { cookie: "lexio_refresh=rotation-candidate" },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("leaves public pages alone", async () => {
    const response = await proxy(new NextRequest("https://lexio.test/"));

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("proxy CSRF guard", () => {
  it("rejects a cross-origin write before the route runs", async () => {
    const response = await proxy(
      new NextRequest("https://lexio.test/api/progress/practice", {
        method: "POST",
        headers: { origin: "https://evil.test" },
      })
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "cross_origin_request" });
  });

  it("allows a same-origin write", async () => {
    const response = await proxy(
      new NextRequest("https://lexio.test/api/progress/practice", {
        method: "POST",
        headers: { origin: "https://lexio.test" },
      })
    );

    expect(response.status).toBe(200);
  });

  it("keeps cross-origin reads readable", async () => {
    const response = await proxy(
      new NextRequest("https://lexio.test/api/words", {
        headers: { origin: "https://evil.test" },
      })
    );

    expect(response.status).toBe(200);
  });
});
