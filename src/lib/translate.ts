/**
 * Server-side helpers around the public Google translate endpoint.
 * Responses are memoised per process so repeat lookups stay cheap.
 */
const CACHE = new Map<string, string>();
const CACHE_LIMIT = 5000;

function remember(key: string, value: string) {
  if (CACHE.size >= CACHE_LIMIT) CACHE.clear();
  CACHE.set(key, value);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(text: string, target: string, source: string): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${source}&tl=${target}&dt=t&q=${encodeURIComponent(
    text.slice(0, 800)
  )}`;
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    },
    cache: "no-store",
  });

  if (!response.ok) throw new Error(`Translate request failed (${response.status})`);
  const data = (await response.json()) as unknown;
  const segments = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
  return segments
    .map((segment) => (Array.isArray(segment) ? String(segment[0] ?? "") : ""))
    .join("")
    .trim();
}

export async function translateText(text: string, target = "vi", source = "en"): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const key = `${source}:${target}:${trimmed}`;
  const cached = CACHE.get(key);
  if (cached) return cached;

  // The public endpoint throttles bursts with 429s and empty bodies, so a few
  // spaced retries keep a whole batch from silently losing entries.
  let failure: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const translation = await request(trimmed, target, source);
      if (translation) {
        remember(key, translation);
        return translation;
      }
    } catch (error) {
      failure = error;
    }
    if (attempt < 2) await sleep(180 * (attempt + 1));
  }

  if (failure) throw failure;
  return "";
}

/** Translate many short strings with a small concurrency window. */
export async function translateMany(
  texts: string[],
  target: string,
  source = "en",
  concurrency = 3
): Promise<string[]> {
  const results = new Array<string>(texts.length).fill("");
  let cursor = 0;

  async function worker() {
    while (cursor < texts.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await translateText(texts[index], target, source);
      } catch {
        results[index] = "";
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, texts.length) }, worker));
  return results;
}
