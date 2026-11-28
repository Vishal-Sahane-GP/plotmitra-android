import { useEffect, useState } from 'react';
import { errorCode } from './planRequest';

type Entry = { data?: any; error?: string };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();

export const clearRequestCache = () => cache.clear();

/** Reads a finished result without starting a request */
export const peekRequest = (key: string | null) => (key ? cache.get(key) : undefined);

/**
 * Runs `fn` once per `key` and shares the result between every panel that asks for it
 * (peek card, Insights page, Land Insights sheet). `key = null` waits.
 */
export function useCachedRequest<T>(key: string | null, fn: () => Promise<T>) {
  const [state, setState] = useState<Entry & { loading: boolean }>(() => {
    const hit = key ? cache.get(key) : undefined;
    return { ...hit, loading: !!key && !hit };
  });

  useEffect(() => {
    if (!key) { setState({ loading: false }); return; }
    const hit = cache.get(key);
    if (hit) { setState({ ...hit, loading: false }); return; }
    let alive = true;
    setState({ loading: true });
    let p = inflight.get(key);
    if (!p) {
      p = fn().then(
        (data) => ({ data }),
        (e) => ({ error: errorCode(e) }),
      ).then((entry) => {
        cache.set(key, entry);
        inflight.delete(key);
        return entry;
      });
      inflight.set(key, p);
    }
    p.then((entry) => { if (alive) setState({ ...entry, loading: false }); });
    return () => { alive = false; };
    // fn is recreated each render; the key identifies the request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state as { data?: T; error?: string; loading: boolean };
}
