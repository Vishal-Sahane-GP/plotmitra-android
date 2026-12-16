import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getValidAccessToken, refreshAccessToken } from './api';
import { notifySuccess } from './events';
import { kv } from './kv';

/** Error codes the panels show: lock card for the first two, a plain message otherwise. */
export type PlanErrorCode = 'REQUIRES_PLAN' | 'FREE_TRIAL_EXPIRED' | 'DOWNLOAD_FAILED' | string;
export const isLockError = (e: unknown) => e === 'REQUIRES_PLAN' || e === 'FREE_TRIAL_EXPIRED';

const TRIAL_EXPIRED_DETAIL = 'Free trial expired. Please upgrade to continue.';

class PlanError extends Error {}

/** Authorized fetch; 402/403 become REQUIRES_PLAN / FREE_TRIAL_EXPIRED (same as the web panels). */
export async function planFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const send = async (token: string | null) =>
    fetch(url, {
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  let res = await send(await getValidAccessToken());
  if (res.status === 401) {
    const fresh = await refreshAccessToken();
    if (fresh) res = await send(fresh);
  }
  if (res.status === 402 || res.status === 403) {
    const data = await res.json().catch(() => null);
    throw new PlanError(data?.detail === TRIAL_EXPIRED_DETAIL ? 'FREE_TRIAL_EXPIRED' : 'REQUIRES_PLAN');
  }
  if (!res.ok) throw new PlanError(`Server error: ${res.status}`);
  return res;
}

/** Land Insights data: a stalled connection ends as an error ("Could not load…") instead of loading forever */
const DATA_TIMEOUT_MS = 30_000;
/** Generated files (PDF / DP map / KML) can take a while on the server */
const FILE_TIMEOUT_MS = 180_000;

/**
 * Runs `run` with a signal that aborts after `ms`, or when the caller's own `outer` signal aborts (Cancel).
 * Covers the whole request, the answer's body included.
 */
async function withTimeout<T>(outer: AbortSignal | null | undefined, ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const onAbort = () => ctrl.abort();
  if (outer?.aborted) ctrl.abort();
  else outer?.addEventListener('abort', onAbort);
  try {
    return await run(ctrl.signal);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

export async function planJson<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  return withTimeout(init.signal, DATA_TIMEOUT_MS, async (signal) => (await planFetch(url, { ...init, signal })).json());
}

export const errorCode = (e: unknown): PlanErrorCode =>
  e instanceof Error ? e.message : 'DOWNLOAD_FAILED';

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  kml: 'application/vnd.google-earth.kml+xml',
  geojson: 'application/geo+json',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
};

const safeName = (name: string) => name.replace(/[\\/:*?"<>|\s]+/g, '_');

/**
 * POSTs `body`, saves the response to the cache folder and opens the share sheet
 * (Save to Files / Drive / WhatsApp…). Throws a PlanErrorCode on failure.
 */
export async function downloadAndShare(url: string, body: unknown, filename: string) {
  const bytes = await fetchFileBytes(url, body);
  return saveAndShare(bytes, filename);
}

export async function saveAndShare(content: Uint8Array | string, filename: string) {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const file = new File(Paths.cache, safeName(filename));
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: MIME[ext], dialogTitle: filename });
  }
  notifySuccess();
  return file.uri;
}

// ── Get report flow (map popup): save to the user's folder instead of opening the share sheet ──

/** POSTs `body` and returns the response bytes; `signal` cancels the request. Throws a PlanErrorCode. */
export async function fetchFileBytes(url: string, body: unknown, signal?: AbortSignal) {
  return withTimeout(signal, FILE_TIMEOUT_MS, async (s) => {
    const res = await planFetch(url, { method: 'POST', body: JSON.stringify(body), signal: s });
    return new Uint8Array(await res.arrayBuffer());
  });
}

/** Writes the file into the app's cache folder (used for Share, and for Open when no folder was picked) */
/** A file this app already wrote to its cache (e.g. a downloaded report), or null */
export function cachedFile(filename: string): File | null {
  const file = new File(Paths.cache, safeName(filename));
  return file.exists ? file : null;
}

export async function writeCacheFile(content: Uint8Array, filename: string) {
  const file = new File(Paths.cache, safeName(filename));
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  return file;
}

const REPORTS_FOLDER_KEY = 'reports_folder_uri';

function savedFolder(): Directory | null {
  const uri = kv.get(REPORTS_FOLDER_KEY);
  if (!uri) return null;
  try {
    const dir = new Directory(uri);
    return dir.exists ? dir : null;
  } catch {
    return null;
  }
}

/**
 * Readable name of a picked folder, from its Android tree URI:
 * content://…/tree/primary%3ADownload%2FPlotMitra → "Download/PlotMitra"
 */
export function folderLabel(uri: string) {
  const path = decodeURIComponent(uri).match(/\/tree\/[^:/]*:([^/]*)/)?.[1];
  return path || 'your folder';
}

export type SavedFile = { file: File; folder: string };

async function writeInto(dir: Directory, content: Uint8Array, filename: string, mimeType: string): Promise<SavedFile> {
  const file = dir.createFile(safeName(filename), mimeType);
  await file.write(content);
  return { file, folder: folderLabel(dir.uri) };
}

/**
 * Saves into the folder the user picked before (the choice and its permission are kept across
 * restarts). Null when no folder is chosen yet, or it was deleted / is no longer allowed —
 * then the app asks again (pickFolderAndSave).
 */
export async function saveToSavedFolder(content: Uint8Array, filename: string, mimeType: string): Promise<SavedFile | null> {
  const known = savedFolder();
  if (!known) return null;
  try {
    return await writeInto(known, content, filename, mimeType);
  } catch {
    kv.remove(REPORTS_FOLDER_KEY);
    return null;
  }
}

/** True when a save folder was picked before and is still there (Download panel: ask before starting) */
export const hasSaveFolder = () => savedFolder() != null;

/** Opens Android's folder picker and remembers the choice, without saving anything. False if cancelled. */
export async function pickSaveFolder(): Promise<boolean> {
  let picked: Directory;
  try { picked = await Directory.pickDirectoryAsync(); } catch { return false; }
  if (!picked?.uri) return false;
  kv.set(REPORTS_FOLDER_KEY, picked.uri);
  return true;
}

export const mimeOf = (filename: string) => MIME[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** Opens Android's folder picker, remembers the choice and saves the file there. Null if cancelled. */
export async function pickFolderAndSave(content: Uint8Array, filename: string, mimeType: string): Promise<SavedFile | null> {
  let picked: Directory;
  try { picked = await Directory.pickDirectoryAsync(); } catch { return null; }
  if (!picked?.uri) return null;
  kv.set(REPORTS_FOLDER_KEY, picked.uri);
  return writeInto(picked, content, filename, mimeType);
}
