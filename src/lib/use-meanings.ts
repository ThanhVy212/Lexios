"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
import type { Language } from "@/lib/i18n";
import type { Word } from "@/lib/types";

/** v3: English entries hold Wiktionary/Oxford definitions, so older caches must be dropped. */
const CACHE_KEY = "lexio.meanings.v3";
const CHUNK = 50;
const CACHE_LIMIT = 4000;

type Cache = Record<string, Record<string, string>>;

const EMPTY_MEANINGS: Record<string, string> = {};

function readCache(): Cache {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Cache) : {};
  } catch {
    return {};
  }
}

function persist(language: string, additions: Record<string, string>) {
  if (typeof window === "undefined") return;
  try {
    const cache = readCache();
    const bucket = { ...(cache[language] ?? {}), ...additions };
    cache[language] = bucket;
    if (Object.keys(bucket).length > CACHE_LIMIT) return;
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // storage full or unavailable — the in-memory copy still works
  }
}

/**
 * Keeps the meaning of every visible word in sync with the selected language.
 * Vietnamese comes straight from the word record; other languages are
 * translated once on the server and cached both in MongoDB and localStorage.
 */
export function useLocalizedMeanings(words: Word[], language: Language) {
  // Entries are scoped to the language they were fetched for, so switching
  // English → Chinese can never reuse English text for a Chinese lookup.
  const [cached, setCached] = useState<{ language: Language; values: Record<string, string> }>(() => ({
    language,
    values: {},
  }));
  const [loading, setLoading] = useState(false);

  const map = useMemo(
    () => (cached.language === language ? cached.values : EMPTY_MEANINGS),
    [cached, language]
  );

  const remember = useCallback(
    (entries: Record<string, string>) => {
      setCached((current) => ({
        language,
        values: { ...(current.language === language ? current.values : EMPTY_MEANINGS), ...entries },
      }));
    },
    [language]
  );

  const ids = useMemo(() => {
    if (language === "vi") return "";
    const unique = Array.from(new Set(words.map((word) => word.id).filter(Boolean)));
    return unique.sort().join(",");
  }, [words, language]);

  useEffect(() => {
    if (language === "vi" || !ids) return;

    const wanted = ids.split(",");
    const stored = readCache()[language] ?? {};
    const missing: string[] = [];
    for (const id of wanted) {
      const word = words.find((item) => item.id === id);
      const inline = language === "en" ? word?.meaningEn : word?.meaningZh;
      if (inline || stored[id] || map[id]) continue;
      missing.push(id);
    }

    // Seed from record fields + localStorage synchronously.
    const seeded: Record<string, string> = {};
    for (const id of wanted) {
      const word = words.find((item) => item.id === id);
      const inline = language === "en" ? word?.meaningEn : word?.meaningZh;
      if (inline) seeded[id] = inline;
      else if (stored[id]) seeded[id] = stored[id];
    }
    if (Object.keys(seeded).length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      remember(seeded);
    }
    if (!missing.length) return;

    let alive = true;
    setLoading(true);

    (async () => {
      const chunks: string[][] = [];
      for (let index = 0; index < missing.length; index += CHUNK) {
        chunks.push(missing.slice(index, index + CHUNK));
      }
      const collected: Record<string, string> = {};
      for (const chunk of chunks) {
        try {
          const response = await apiFetch("/api/words/localize", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: chunk, target: language }),
          });
          if (!response.ok) continue;
          const data = (await response.json()) as { meanings?: Record<string, string> };
          Object.assign(collected, data.meanings ?? {});
        } catch {
          // ignore — fall back to the Vietnamese meaning
        }
      }
      if (!alive) return;
      if (Object.keys(collected).length) {
        remember(collected);
        persist(language, collected);
      }
      setLoading(false);
    })();

    return () => {
      alive = false;
    };
    // `map` is intentionally excluded: it is written by this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, language, words, remember]);

  const meaningOf = useCallback(
    (word: Pick<Word, "id" | "meaning" | "meaningEn" | "meaningZh">) => {
      if (language === "vi") return word.meaning;
      return map[word.id] ?? word.meaning;
    },
    [language, map]
  );

  /** False while a non-Vietnamese meaning is still being fetched. */
  const ready = useCallback(
    (id: string) => language === "vi" || Boolean(map[id]),
    [language, map]
  );

  return { meaningOf, ready, loading };
}

/**
 * Convenience wrapper: returns the same words with `meaning` replaced by the
 * translation for the active language. Games and cards can then keep using
 * `word.meaning` unchanged.
 */
export function useLocalizedWords(words: Word[], language: Language): Word[] {
  const { meaningOf } = useLocalizedMeanings(words, language);
  return useMemo(
    () =>
      language === "vi"
        ? words
        : words.map((word) => ({ ...word, meaning: meaningOf(word) })),
    [words, language, meaningOf]
  );
}
