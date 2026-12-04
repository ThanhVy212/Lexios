import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSession } from "@/lib/api";

const user = {
  id: "user-1",
  email: "learner@example.com",
  name: "Learner",
  avatar: "",
  provider: "local",
  role: "user",
  settings: {},
  createdAt: new Date().toISOString(),
};

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchSession", () => {
  it("retries once when the first probe fails, as after waking from sleep", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(json({ user }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSession()).resolves.toEqual(user);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a 200 guest answer as final and does not retry", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ user: null }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSession()).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("propagates a persistent failure so the shell stops its skeleton", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchSession()).rejects.toThrow("offline");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
