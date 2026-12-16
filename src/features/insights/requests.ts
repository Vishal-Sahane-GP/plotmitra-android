import { planJson } from '@/lib/planRequest';
import type { Parcel } from '@/lib/types';

// Same endpoints as the web panels (note: owners uses a single /api prefix)
const ROOT = 'https://plotmitra.geopulsea.com/api';

export type ParcelInfo = {
  gut: string | null;
  village: string | null;
  taluka: string | null;
  district: string | null;
  villageEn?: string | null;
  talukaEn?: string | null;
  districtEn?: string | null;
};

export type Geometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'LineString'; coordinates: [number, number][] }
  | { type: 'Polygon'; coordinates: [number, number][][] };

export const zoneKey = (g: Geometry | null) => (g ? `zone|${JSON.stringify(g)}` : null);
export const fetchZone = (g: Geometry) =>
  planJson(`${ROOT}/api/spatial-dp/intersect`, { method: 'POST', body: JSON.stringify({ geometry: g, srid: 4326 }) });

export const ownersKey = (p: ParcelInfo | null) =>
  p?.gut && p?.village ? `owners|${p.district}|${p.taluka}|${p.village}|${p.gut}` : null;
export const fetchOwners = (p: ParcelInfo) => {
  const q = new URLSearchParams({
    district_name: p.district || '', taluka_name: p.taluka || '', village_name: p.village || '', gut_number: p.gut || '',
  });
  return planJson(`${ROOT}/land/owners?${q}`);
};

/**
 * Only the number of owners (Land Insights' closed "Who owns it?" card). Not a plan feature on the backend, so it
 * does not use up the plan / trial like land/owners does; the full list is fetched only when the card is opened.
 */
export const ownerCountKey = (p: ParcelInfo | null) =>
  p?.gut && p?.village ? `ownercount|${p.district}|${p.taluka}|${p.village}|${p.gut}` : null;
export const fetchOwnerCount = (p: ParcelInfo) => {
  const q = new URLSearchParams({
    district_name: p.district || '', taluka_name: p.taluka || '', village_name: p.village || '', gut_number: p.gut || '',
  });
  return planJson<{ owner_count: number }>(`${ROOT}/land/owners/count?${q}`);
};

/** From 2022-2023 the ASR dataset uses English village names, Marathi before that */
export function rateVillage(p: ParcelInfo, year: string) {
  const start = parseInt(year.split('-')[0], 10);
  return start >= 2022 ? (p.villageEn || p.village || '') : (p.village || p.villageEn || '');
}
export const ratesKey = (p: ParcelInfo | null, year: string) => {
  if (!p) return null;
  const v = rateVillage(p, year);
  return v ? `rates|${v}|${p.talukaEn || p.taluka}|${p.districtEn || p.district}|${p.gut}|${year}` : null;
};
export const fetchRates = (p: ParcelInfo, year: string) => {
  const q = new URLSearchParams({
    village: rateVillage(p, year),
    taluka: p.talukaEn || p.taluka || '',
    district: p.districtEn || p.district || '',
    year,
  });
  if (p.gut) q.set('survey_no', p.gut);
  return planJson(`${ROOT}/api/asr/rates?${q}`);
};

export const risksKey = (g: Geometry | null) => (g ? `risks|${JSON.stringify(g)}` : null);
export const fetchRisks = (g: Geometry) =>
  planJson(`${ROOT}/api/spatial/intersect`, { method: 'POST', body: JSON.stringify({ geometry: g }) });

/** One sanctioned layout (backend geo/views.py NearbyLayouts); every field but the name may be missing */
export type SanctionedLayout = {
  name: string;
  lp_number?: string | null;
  distance_m?: number | null;
  direction?: string | null;
  status?: string | null; // "FINAL" | "TENTATIVE"
  year_label?: string | null;
  plots?: number | null;
  area_ha?: number | null;
  authority?: string | null;
  facts?: { label: string; value: string }[] | null;
  amenities?: string[] | null;
  /** The layout's outline (GeoJSON, 4326): drawn by "View on map" */
  geometry?: { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] } | null;
};
export type LayoutsReply = { radius_m: number; layouts_found: number; layouts: SanctionedLayout[] };

export const layoutsKey = (g: Geometry | null) => (g ? `layouts|${JSON.stringify(g)}` : null);
export const fetchLayouts = (g: Geometry) =>
  planJson<LayoutsReply>(`${ROOT}/api/layouts/nearby`, { method: 'POST', body: JSON.stringify({ geometry: g, radius_m: 1000 }) });

/** Maharashtra ASR years run April → March; latest first */
export function financialYears(startYear = 2015) {
  const now = new Date();
  const current = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const years: string[] = [];
  for (let y = startYear; y <= current; y++) years.push(`${y}-${y + 1}`);
  return years.reverse();
}

export const pointGeometry = (lng: number, lat: number): Geometry => ({ type: 'Point', coordinates: [lng, lat] });



/** Request fields for a tapped plot (English names fall back to the Marathi ones) */
export const parcelInfo = (p: Parcel | null): ParcelInfo | null => p && ({
  gut: p.gut, village: p.village, taluka: p.taluka, district: p.district,
  villageEn: p.villageEn || p.village, talukaEn: p.talukaEn || p.taluka, districtEn: p.districtEn || p.district,
});
