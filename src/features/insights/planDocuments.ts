import { fetch } from 'expo/fetch';
import { getValidAccessToken, refreshAccessToken } from '@/lib/api';

// A sanctioned layout's documents (layouts/nearby → documents: [{ name, size_bytes, url }]), as the web app
// (plotmitrafront planDocuments.js): their addresses, names and the download. Used by the layouts list
// (requests.ts) and PlanPdfViewer.

const ORIGIN = 'https://plotmitra.geopulsea.com';
const ROOT = `${ORIGIN}/api`;
const OTHER_FILE = /\.(dwg|dxf|cad|zip|rar|7z|docx?|xlsx?|csv|txt|jpe?g|png|tiff?|kml|kmz)$/i;

export type PlanDocument = {
  /** "Lay out plan" */
  title: string;
  /** The file name ("LAY OUT PLAN.PDF") */
  file: string;
  url: string;
  /** On PlotMitra's own server: the login is sent with it (and only then) */
  own: boolean;
  /** Looks like a PDF by its name (the download checks the content) */
  pdf: boolean;
  /** Bytes, when the server says */
  size: number | null;
};

/** The full address: "/api/layouts/…" gets the server's address in front; a full http(s) link stays. null: not usable */
function fullUrl(raw: string): string | null {
  try {
    if (/^https?:\/\//i.test(raw)) return new URL(raw).href;
    if (!/^\/(?![/\\])/.test(raw)) return null;
    const href = new URL(raw.startsWith('/api/api/') ? ORIGIN + raw : ROOT + raw).href;
    return href.startsWith(`${ROOT}/`) ? href : null;
  } catch {
    return null;
  }
}

const lastPart = (url: string) => {
  try { return decodeURIComponent(new URL(url).pathname.split('/').pop() ?? ''); } catch { return ''; }
};

/** "LAY OUT PLAN.PDF" → "Lay out plan" */
function niceName(file: string) {
  const s = file.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return 'Layout plan';
  return s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s;
}

/** One entry of the server's list (an address, or { url, name, title, size_bytes }) → a document, or null */
export function cleanDocument(d: unknown): PlanDocument | null {
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const raw = str(d) ?? str(o.url);
  const url = raw && fullUrl(raw);
  if (!url) return null;
  const file = str(o.name) ?? (lastPart(url) || str(o.title) || 'Layout plan.pdf');
  const size = Number(o.size_bytes);
  return {
    title: str(o.title) ?? niceName(file),
    file: file.replace(/[\\/:*?"<>|]+/g, '_'),
    url,
    own: url.startsWith(`${ROOT}/`),
    pdf: !OTHER_FILE.test(file) && !OTHER_FILE.test(lastPart(url)),
    size: Number.isFinite(size) && size > 0 ? size : null,
  };
}

/** "2.4 MB" / "640 KB" */
export function sizeText(bytes: number | null | undefined) {
  if (!bytes) return null;
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

/** OFFLINE | LOGIN | DENIED | MISSING | SERVER | LIMIT (too many requests) | DAY_LIMIT (no more today).
 *  text: the server's own words, shown instead of the code's line */
export class PlanDocumentError extends Error {
  constructor(public code: string, public text: string | null = null) { super(code); }
}

/** FastAPI errors: { detail: string | [{ msg }] }; some routes use { message } / { error } */
function errorMessage(data: unknown): string | null {
  const d = (data && typeof data === 'object' ? data : {}) as { detail?: unknown; message?: unknown; error?: unknown };
  if (typeof d.detail === 'string') return d.detail;
  if (Array.isArray(d.detail) && d.detail[0]?.msg) return String(d.detail[0].msg).replace(/^Value error, /, '');
  if (typeof d.message === 'string') return d.message;
  if (typeof d.error === 'string') return d.error;
  return null;
}

/** "%PDF-" in the first 1 KB */
function looksLikePdf(bytes: Uint8Array) {
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 4 < head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true;
  }
  return false;
}

/**
 * Downloads the document → { bytes, isPdf }. PlotMitra's own files go with the login (renewed once on 401);
 * other addresses without it. onProgress(0…99), or null when the size isn't known. Throws PlanDocumentError.
 */
export async function fetchPlanDocument(doc: PlanDocument, { signal, onProgress }: {
  signal?: AbortSignal; onProgress?: (pct: number | null) => void;
} = {}): Promise<{ bytes: Uint8Array; isPdf: boolean }> {
  const send = (token: string | null) => fetch(doc.url, {
    signal,
    credentials: 'omit',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  let res;
  try {
    res = await send(doc.own ? await getValidAccessToken() : null);
    if (doc.own && res.status === 401) {
      const fresh = await refreshAccessToken();
      if (fresh) res = await send(fresh);
    }
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new PlanDocumentError('OFFLINE');
  }
  if (res.status === 429) {
    const said = errorMessage(await res.json().catch(() => null));
    const text = said ? said.slice(0, 200) : 'Too many requests. Please wait a minute and try again.';
    throw new PlanDocumentError(/today|tomorrow|daily|per day/i.test(text) ? 'DAY_LIMIT' : 'LIMIT', text);
  }
  if (!res.ok) {
    const codes: Record<number, string> = { 401: 'LOGIN', 402: 'DENIED', 403: 'DENIED', 404: 'MISSING', 410: 'MISSING' };
    throw new PlanDocumentError(codes[res.status] ?? 'SERVER');
  }
  const total = Number(res.headers.get('content-length')) || doc.size;
  let bytes: Uint8Array;
  try {
    const reader = res.body?.getReader();
    if (!reader) {
      bytes = new Uint8Array(await res.arrayBuffer());
    } else {
      const parts: Uint8Array[] = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        onProgress?.(total ? Math.min(99, Math.round((got / total) * 100)) : null);
      }
      bytes = new Uint8Array(got);
      let at = 0;
      for (const p of parts) { bytes.set(p, at); at += p.length; }
    }
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new PlanDocumentError('OFFLINE');
  }
  return { bytes, isPdf: looksLikePdf(bytes) };
}
