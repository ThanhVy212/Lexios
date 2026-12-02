import type { NextRequest } from "next/server";

interface ImageResult {
  id: string;
  url: string;
  fullUrl: string;
  title: string;
  creator: string;
  license: string;
  source: string;
}

/** Openverse's public API is often slow or returns 504 from some networks. */
interface OpenverseResult {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  creator: string;
  license: string;
  foreign_landing_url: string;
}

interface WikimediaPage {
  pageid: number;
  title: string;
  index?: number;
  imageinfo?: Array<{
    thumburl?: string;
    url?: string;
    descriptionurl?: string;
    extmetadata?: Record<string, { value?: string }>;
  }>;
}

const BROWSER_UA =
  "Lexio/1.0 (vocabulary flashcard app; https://github.com/) Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function stripHtml(value: string | undefined) {
  if (!value) return "";
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function searchOpenverse(q: string, licensedOnly: boolean): Promise<ImageResult[]> {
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
    // Thumbnails are smaller; the modal falls back to the full file on error.
    url: item.thumbnail || item.url,
    fullUrl: item.url,
    title: item.title,
    creator: item.creator,
    license: item.license,
    source: item.foreign_landing_url,
  }));
}

/**
 * Wikimedia Commons is a key-free, reliably reachable source. Its generated
 * thumbnails are stable, unlike Openverse's occasional 504/thumbnail failures.
 */
async function searchWikimedia(q: string): Promise<ImageResult[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `${q} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: "12",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "480",
  });

  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
    headers: { "User-Agent": BROWSER_UA, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });

  if (!response.ok) throw new Error(`Wikimedia ${response.status}`);
  const data = (await response.json()) as { query?: { pages?: Record<string, WikimediaPage> } };
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  return pages.flatMap((page) => {
    const info = page.imageinfo?.[0];
    if (!info?.thumburl) return [];
    const meta = info.extmetadata ?? {};
    const creator = stripHtml(meta.Artist?.value ?? meta.Credit?.value) || "Wikimedia Commons";
    return [
      {
        id: `wikimedia-${page.pageid}`,
        url: info.thumburl,
        fullUrl: info.url ?? info.thumburl,
        title: page.title.replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, ""),
        creator: creator.slice(0, 120),
        license: meta.LicenseShortName?.value ?? "CC",
        source: info.descriptionurl ?? "",
      },
    ];
  });
}

/** Resolve only with a non-empty list, so an empty provider cannot win the race. */
function withResults(promise: Promise<ImageResult[]>) {
  return promise.then((images) => {
    if (!images.length) throw new Error("empty");
    return images;
  });
}

export async function GET(request: NextRequest) {
  // Bound the query before it reaches a third-party search API.
  const q = (request.nextUrl.searchParams.get("q")?.trim() ?? "").slice(0, 100);
  if (!q) return Response.json({ images: [] });

  // Providers disagree on availability; take the first one that answers with
  // actual images instead of showing broken tiles.
  try {
    const images = await Promise.any([
      withResults(searchWikimedia(q)),
      withResults(searchOpenverse(q, true)),
      withResults(searchOpenverse(q, false)),
    ]);
    return Response.json({ images });
  } catch (error) {
    console.error("[lexio] image search failed:", error instanceof Error ? error.message : error);
    return Response.json({ images: [] });
  }
}
