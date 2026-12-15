import { useState } from 'react';
import { downloadAndShare, errorCode, fetchFileBytes } from '@/lib/planRequest';

export const PDF_GENERATE_API = 'https://plotmitra.geopulsea.com/api/api/pdf/generate';
export const KML_GENERATE_API = 'https://plotmitra.geopulsea.com/api/api/kml/generate';
export const DPPDF_GENERATE_API = 'https://plotmitra.geopulsea.com/api/api/dppdf/generate';

export type FileKind = 'pdf' | 'dppdf' | 'kml';
export const FILE_TYPES: Record<FileKind, { label: string; api: string; ext: string; extraBody: object }> = {
  pdf: { label: 'PDF', api: PDF_GENERATE_API, ext: 'pdf', extraBody: { edge_buffer: 10 } },
  kml: { label: 'KML', api: KML_GENERATE_API, ext: 'kml', extraBody: {} },
  dppdf: { label: 'DP PDF', api: DPPDF_GENERATE_API, ext: 'pdf', extraBody: { edge_buffer: 20 } },
};

export type PlotRef = { gut: string | null; village: string | null; taluka: string | null; district: string | null };

const requestBody = (plot: PlotRef, kind: FileKind) =>
  ({ gut_number: plot.gut, village: plot.village, taluka: plot.taluka, district: plot.district, ...FILE_TYPES[kind].extraBody });

/** "Gut_260_Pirangut_Mulshi.pdf" (DP map: "…_DP.pdf") */
export const plotFileName = (plot: PlotRef, kind: FileKind) =>
  `Gut_${plot.gut}_${plot.village}_${plot.taluka}${kind === 'dppdf' ? '_DP' : ''}.${FILE_TYPES[kind].ext}`;

export async function downloadPlotFile(plot: PlotRef, kind: FileKind) {
  return downloadAndShare(FILE_TYPES[kind].api, requestBody(plot, kind), plotFileName(plot, kind));
}

/** One file's bytes (Download panel's background job). Throws a PlanErrorCode. */
export const fetchPlotFile = (plot: PlotRef, kind: FileKind, signal?: AbortSignal) =>
  fetchFileBytes(FILE_TYPES[kind].api, requestBody(plot, kind), signal);

/** error: null | REQUIRES_PLAN | FREE_TRIAL_EXPIRED | DOWNLOAD_FAILED */
export function usePlotDownload(plot: PlotRef | null, kind: FileKind) {
  const [loading, setLoading] = useState(false);
  // The error remembers which plot it belongs to, so picking another plot hides it (no reset effect)
  const plotKey = `${plot?.gut}|${plot?.village}`;
  const [failure, setFailure] = useState<{ key: string; code: string } | null>(null);
  const error = failure?.key === plotKey ? failure.code : null;

  const download = async () => {
    if (loading || !plot) return false;
    setFailure(null);
    setLoading(true);
    try {
      await downloadPlotFile(plot, kind);
      return true;
    } catch (e) {
      const code = errorCode(e);
      setFailure({ key: plotKey, code: code === 'REQUIRES_PLAN' || code === 'FREE_TRIAL_EXPIRED' ? code : 'DOWNLOAD_FAILED' });
      return false;
    } finally {
      setLoading(false);
    }
  };
  return { download, loading, error };
}
