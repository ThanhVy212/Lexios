import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/images/route";

const fetchMock = vi.fn();

function emptyPayload() {
  return new Response(JSON.stringify({ results: [], query: { pages: {} } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function callUrl(includes: string) {
  const match = fetchMock.mock.calls.find(([url]) => String(url).includes(includes));
  expect(match).toBeDefined();
  return new URL(String(match?.[0]));
}

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(emptyPayload());
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /api/images query bounds", () => {
  it("does not call a provider without a query", async () => {
    const response = await GET(new NextRequest("http://localhost/api/images?q=%20"));

    await expect(response.json()).resolves.toEqual({ images: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cuts an oversized query before it reaches the providers", async () => {
    const long = "a".repeat(300);
    await GET(new NextRequest(`http://localhost/api/images?q=${long}`));

    expect(callUrl("commons.wikimedia.org").searchParams.get("gsrsearch")).toBe(
      `${"a".repeat(100)} filetype:bitmap`
    );
    expect(callUrl("api.openverse.org").searchParams.get("q")).toBe("a".repeat(100));
  });
});
