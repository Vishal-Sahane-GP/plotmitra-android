import { useSyncExternalStore } from 'react';
import type { File } from 'expo-file-system';
import { notifySuccess } from '@/lib/events';
import { analytics } from '@/lib/analytics';
import { errorCode, isLockError, mimeOf, saveToSavedFolder, writeCacheFile } from '@/lib/planRequest';
import { fetchPlotFile, plotFileName, type FileKind, type PlotRef } from '@/features/plot/usePlotDownload';

/**
 * The Download panel's files for one plot (PlotMitra Prototype v2, Download).
 * Kept outside React so the files keep generating when the panel is closed ("You can close this —
 * files keep generating"), and the panel shows the same progress when it is opened again.
 * Each file is fetched on its own, so one can fail (Retry) while the others are saved.
 */

export type DlPlot = PlotRef & { label: string };

export type FileJob =
  | { status: 'run' }
  /** saved: the copy in the user's folder (null when only the app's copy exists) */
  | { status: 'done'; name: string; cache: File; saved: File | null }
  /** locked: the server answered REQUIRES_PLAN / FREE_TRIAL_EXPIRED for this file; reason: why it failed, for its
   *  message (trial: the 5 free tries are used up; plan: needs a plan; daily: today's 20 PDFs; other: anything else) */
  | { status: 'fail'; locked: boolean; reason: FailReason };

export type FailReason = 'trial' | 'plan' | 'daily' | 'other';
/** The backend's answer as a reason: 402 trial expired, 402/403 plan, 429 today's PDF limit (exports/views.py) */
const failReason = (code: string): FailReason =>
  code === 'FREE_TRIAL_EXPIRED' ? 'trial' : code === 'REQUIRES_PLAN' ? 'plan' : code === 'Server error: 429' ? 'daily' : 'other';

export type DownloadState =
  | { status: 'idle' }
  | { status: 'active'; plot: DlPlot; kinds: FileKind[]; files: Partial<Record<FileKind, FileJob>>; savedIn: string | null };

let state: DownloadState = { status: 'idle' };
const listeners = new Set<() => void>();
const set = (next: DownloadState) => { state = next; listeners.forEach((l) => l()); };
/** Bumped by reset(): answers from an older job are dropped */
let generation = 0;

const setFile = (gen: number, kind: FileKind, job: FileJob, savedIn?: string) => {
  if (gen !== generation || state.status !== 'active') return;
  set({ ...state, files: { ...state.files, [kind]: job }, savedIn: savedIn ?? state.savedIn });
};

async function run(gen: number, plot: DlPlot, kind: FileKind) {
  setFile(gen, kind, { status: 'run' });
  try {
    const bytes = await fetchPlotFile(plot, kind);
    const name = plotFileName(plot, kind);
    const cache = await writeCacheFile(bytes, name);
    const saved = await saveToSavedFolder(bytes, name, mimeOf(name));
    setFile(gen, kind, { status: 'done', name: cache.name, cache, saved: saved?.file ?? null }, saved?.folder);
    // Analytics only, as the web app (runFile): which file, for which plot, and whether it downloaded
    if (gen === generation) analytics.trackPlot('file_download', plot, { file: kind, result: 'done' });
  } catch (e) {
    const code = errorCode(e);
    setFile(gen, kind, { status: 'fail', locked: isLockError(code), reason: failReason(code) });
    if (gen === generation) analytics.trackPlot('file_download', plot, { file: kind, result: 'failed' });
  }
  if (gen === generation && isFinished() && doneCount() > 0) notifySuccess();
}

export const isRunning = (s: DownloadState = state) =>
  s.status === 'active' && Object.values(s.files).some((f) => f?.status === 'run');
const isFinished = (s: DownloadState = state) => s.status === 'active' && !isRunning(s);
const doneCount = (s: DownloadState = state) =>
  s.status === 'active' ? Object.values(s.files).filter((f) => f?.status === 'done').length : 0;

export const downloadJob = {
  get: () => state,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  /** Starts every picked file at once (the folder must already be chosen, see hasSaveFolder) */
  start(plot: DlPlot, kinds: FileKind[]) {
    if (isRunning() || !kinds.length) return;
    const gen = ++generation;
    set({ status: 'active', plot, kinds, files: {}, savedIn: null });
    kinds.forEach((k) => run(gen, plot, k));
  },
  retry(kind: FileKind) {
    if (state.status !== 'active' || state.files[kind]?.status !== 'fail') return;
    run(generation, state.plot, kind);
  },
  /** Done / Change plot / panel closed after finishing: back to an empty panel */
  reset() {
    if (isRunning()) return;
    generation++;
    set({ status: 'idle' });
  },
};

export const useDownloadJob = () => useSyncExternalStore(downloadJob.subscribe, downloadJob.get);

/** "Saved to Download/PlotMitra" · "2 saved · 1 failed" · "Files ready" (kept in the app only).
 *  A file refused because the free trial is used up or today's PDF limit is reached says so instead. */
export function finishedText(s: Extract<DownloadState, { status: 'active' }>) {
  const jobs = Object.values(s.files);
  const done = jobs.filter((f) => f?.status === 'done').length;
  const fails = jobs.filter((f): f is Extract<FileJob, { status: 'fail' }> => f?.status === 'fail');
  const saved = done ? `${done} saved · ` : '';
  if (fails.some((f) => f.reason === 'trial')) return `${saved}Free trial ended · Upgrade to Basic for unlimited downloads`;
  if (fails.some((f) => f.reason === 'daily')) return `${saved}Today's limit of 20 PDFs reached · Try again tomorrow`;
  const failed = fails.length;
  if (failed) return `${done} saved · ${failed} failed`;
  return s.savedIn ? `Saved to ${s.savedIn}` : 'Files ready';
}
