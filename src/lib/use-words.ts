"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchWordStats, fetchWords, peekWords, peekWordStats, type WordStatsResponse } from "@/lib/api";
import type { WordFilters, WordsResponse } from "@/lib/types";

type WordQuery = Partial<WordFilters> & {
  ids?: string[];
  random?: boolean;
  count?: number;
};

export function useWords(query: WordQuery = {}, enabled = true) {
  const key = JSON.stringify(query);
  // Paint the last snapshot of this exact query immediately; the effect below
  // refreshes it in the background when it is missing or old.
  const [data, setData] = useState<WordsResponse | null>(() => (enabled ? peekWords(query) : null));
  const [loading, setLoading] = useState(() => enabled && !peekWords(query));
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    // Fetching is an external sync; the loading flag intentionally mirrors it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError("");
    fetchWords(JSON.parse(key) as WordQuery)
      .then((response) => {
        if (!alive) return;
        setData(response);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(cause instanceof Error ? cause.message : "Could not load words");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [key, enabled, tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);

  return {
    data,
    words: data?.words ?? [],
    total: data?.total ?? 0,
    hasMore: data?.hasMore ?? false,
    source: data?.source,
    loading: enabled && loading,
    error,
    reload,
  };
}

export function useWordStats() {
  const [stats, setStats] = useState<WordStatsResponse | null>(() => peekWordStats());
  const [loading, setLoading] = useState(() => !peekWordStats());

  useEffect(() => {
    let alive = true;
    fetchWordStats()
      .then((response) => {
        if (!alive) return;
        setStats(response);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return { stats, loading };
}

export function useDebouncedValue<T>(value: T, delay = 320) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

export function useCountdown(target?: string) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!target) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [target]);

  return useMemo(() => {
    if (!target) return "";
    const diff = new Date(target).getTime() - now;
    if (diff <= 0) return "";
    const minutes = Math.ceil(diff / 60_000);
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.ceil(minutes / 60);
    if (hours < 24) return `${hours} h`;
    const days = Math.ceil(hours / 24);
    return `${days} d`;
  }, [target, now]);
}
