import type { NextRequest } from "next/server";

interface OpenverseResult {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  creator: string;
  license: string;
  foreign_landing_url: string;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

async function searchOpenverse(q: string, licensedOnly: boolean) {
  const params = new URLSearchParams({ q, page_size: "10", mature: "false" });
  if (licensedOnly) params.set("license_type", "all-cc");

  const response = await fetch(`https://api.openverse.org/v1/images/?${params.toString()}`, {
    headers: { "User-Agent": BROWSER_UA, Accept: "application/json" },
    cache: "no-store",
    // The public API is occasionally slow from cold start; don't hang the UI.
    signal: AbortSignal.timeout(7_000),
  });

  if (!response.ok) throw new Error(`Openverse ${response.status}`);
  const data = (await response.json()) as { results?: OpenverseResult[] };
  return (data.results ?? []).map((item) => ({
    id: item.id,
    url: item.thumbnail || item.url,
    fullUrl: item.url,
    title: item.title,
    creator: item.creator,
    license: item.license,
    source: item.foreign_landing_url,
  }));
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim();
  if (!q) return Response.json({ images: [] });

  // Openverse intermittently answers 504, so race the license-filtered query
  // against an unfiltered one and take whichever answers first.
  try {
    const images = await Promise.any([searchOpenverse(q, true), searchOpenverse(q, false)]);
    if (images.length) return Response.json({ images });
  } catch (error) {
    console.error("[lexio] image search failed:", error instanceof Error ? error.message : error);
  }

  const fallback = [1, 2, 3, 4].map((index) => ({
    id: `fallback-${index}`,
    url: `https://loremflickr.com/640/480/${encodeURIComponent(q)}?lock=${index * 37}`,
    fullUrl: `https://loremflickr.com/640/480/${encodeURIComponent(q)}?lock=${index * 37}`,
    title: q,
    creator: "LoremFlickr",
    license: "CC",
    source: "https://loremflickr.com",
  }));

  return Response.json({ images: fallback });
}
