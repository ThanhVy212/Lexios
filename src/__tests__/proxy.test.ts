import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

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
        headers: { cookie: "lexio_access=token" },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://lexio.test/");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("leaves public pages alone", async () => {
    const response = await proxy(new NextRequest("https://lexio.test/"));

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});
