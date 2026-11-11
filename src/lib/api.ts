import type { Word, WordFilters, WordsResponse } from "@/lib/types";

export async function fetchWords(
  params: Partial<WordFilters> & { ids?: string[]; random?: boolean; count?: number } = {}
): Promise<WordsResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.level && params.level !== "all") search.set("level", params.level);
  if (params.topic && params.topic !== "all") search.set("topic", params.topic);
  if (params.type && params.type !== "all") search.set("type", params.type);
  if (params.pos && params.pos !== "all") search.set("pos", params.pos);
  if (params.source && params.source !== "all") search.set("source", params.source);
  if (params.page) search.set("page", String(params.page));
  if (params.limit) search.set("limit", String(params.limit));
  if (params.sort) search.set("sort", params.sort);
  if (params.ids?.length) search.set("ids", params.ids.join(","));
  if (params.random) search.set("random", "1");
  if (params.count) search.set("count", String(params.count));

  const response = await fetch(`/api/words?${search.toString()}`);
  if (!response.ok) throw new Error("Could not load words");
  return (await response.json()) as WordsResponse;
}

export async function fetchWord(id: string): Promise<Word | null> {
  const response = await fetch(`/api/words/${encodeURIComponent(id)}`);
  if (!response.ok) return null;
  const data = (await response.json()) as { word: Word };
  return data.word;
}

/** Fetch words by id in chunks (the API caps a single page at 200 words). */
export async function fetchWordsByIds(ids: string[]): Promise<Word[]> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 150) chunks.push(unique.slice(i, i + 150));

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const response = await fetch(`/api/words?ids=${encodeURIComponent(chunk.join(","))}&limit=200`);
      if (!response.ok) return [];
      const data = (await response.json()) as WordsResponse;
      return data.words;
    })
  );

  const map = new Map<string, Word>();
  for (const word of results.flat()) map.set(word.id, word);
  return unique.map((id) => map.get(id)).filter((word): word is Word => Boolean(word));
}

export interface WordStatsResponse {
  total: number;
  byLevel: Record<string, number>;
  byTopic: Record<string, number>;
  byType: Record<string, number>;
  bySource: Record<string, number>;
  withImages: number;
  withExamples: number;
  withTranslations: number;
  dbConfigured: boolean;
}

export async function fetchWordStats(): Promise<WordStatsResponse> {
  const response = await fetch("/api/stats");
  if (!response.ok) throw new Error("Could not load word stats");
  return (await response.json()) as WordStatsResponse;
}

export async function translateText(text: string, target = "vi") {
  const response = await fetch(`/api/translate?text=${encodeURIComponent(text)}&target=${target}`);
  if (!response.ok) return "";
  const data = (await response.json()) as { translation?: string };
  return data.translation ?? "";
}

export interface ImageResult {
  id: string;
  url: string;
  fullUrl: string;
  title: string;
  creator: string;
  license: string;
  source: string;
}

export async function searchImages(q: string): Promise<ImageResult[]> {
  const response = await fetch(`/api/images?q=${encodeURIComponent(q)}`);
  if (!response.ok) return [];
  const data = (await response.json()) as { images: ImageResult[] };
  return data.images ?? [];
}

export async function uploadImage(file: File) {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch("/api/upload", { method: "POST", body: form });
  const data = (await response.json()) as { url?: string; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Upload failed");
  return data.url ?? "";
}

export async function createWord(word: Partial<Word>) {
  const response = await fetch("/api/words", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(word),
  });
  const data = (await response.json()) as { word?: Word; error?: string };
  if (!response.ok) throw new Error(data.error ?? "Could not add word");
  return data.word!;
}

export async function deleteWord(id: string) {
  const response = await fetch(`/api/words/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete word");
}
