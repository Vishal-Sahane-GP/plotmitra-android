import { useCallback, useEffect, useState } from 'react';
import { errorCode } from './planRequest';

type Entry = { data?: any; error?: string };
type Cached = { data: any; at: number };

/** Answers older than this are fetched again */
const TTL_MS = 30 * 60 * 1000;
/** Oldest answers are dropped beyond this many, so browsing many plots doesn't fill memory */
const MAX_ENTRIES = 50;

// Only successful answers are kept; a failed request is tried again the next time a panel asks.
const cache = new Map<string, Cached>();
const inflight = new Map<string, Promise<Entry>>();

export const clearRequestCache = () => cache.clear();

function getFresh(key: string): Entry | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL_MS) { cache.delete(key); return undefined; }
  // Map keeps insertion order: re-insert so the most recently used stays last
  cache.delete(key);
  cache.set(key, hit);
  return { data: hit.data };
}

function put(key: string, data: any) {
  cache.delete(key);
  cache.set(key, { data, at: Date.now() });
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
}

/**
 * Runs `fn` once per `key` and shares the result between every panel that asks for it
 * (Land Insights sheet, KML, drawn shapes). `key = null` waits.
 */
export function useCachedRequest<T>(key: string | null, fn: () => Promise<T>) {
  const [state, setState] = useState<Entry & { loading: boolean }>(() => {
    const hit = key ? getFresh(key) : undefined;
    return { ...hit, loading: !!key && !hit };
  });

  // Another key: cached data or "loading" in the same render (no extra render from an effect)
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    const hit = key ? getFresh(key) : undefined;
    setState({ ...hit, loading: !!key && !hit });
  }

  // retry(): asks again (a failed answer is never cached, so the effect below fetches it anew)
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    if (!key) return;
    setState({ loading: true });
    setAttempt((n) => n + 1);
  }, [key]);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const hit = getFresh(key);
    // Already shown from the cache → nothing to change (returning prev skips the re-render). Still
    // resolved here in case the cache filled between the render and this effect.
    let p: Promise<Entry> | undefined = hit ? Promise.resolve(hit) : inflight.get(key);
    if (!p) {
      p = fn().then(
        (data) => { put(key, data); return { data } as Entry; },
        (e) => ({ error: errorCode(e) }),
      ).finally(() => { inflight.delete(key); });
      inflight.set(key, p);
    }
    p.then((entry) => {
      if (alive) setState((prev) => (hit && !prev.loading ? prev : { ...entry, loading: false }));
    });
    return () => { alive = false; };
    // fn is recreated each render; the key identifies the request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  return { ...(state as { data?: T; error?: string; loading: boolean }), retry };
}
