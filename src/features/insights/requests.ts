import { planJson } from '@/lib/planRequest';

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

/** Maharashtra ASR years run April → March; latest first */
export function financialYears(startYear = 2015) {
  const now = new Date();
  const current = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const years: string[] = [];
  for (let y = startYear; y <= current; y++) years.push(`${y}-${y + 1}`);
  return years.reverse();
}

export const pointGeometry = (lng: number, lat: number): Geometry => ({ type: 'Point', coordinates: [lng, lat] });

/** "RESIDENTIAL ZONE R1A" → "Residential Zone R1A" (mixed-case values unchanged) */
export const normalCase = (s: unknown) => {
  const str = String(s);
  if (str !== str.toUpperCase()) return str;
  return str.replace(/\S+/g, (w) => (/\d/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()));
};

const ZONE_SWATCHES: [string, string][] = [
  ['residential', '#f2c94c'], ['commercial', '#6f9be8'], ['industrial', '#b08ad9'],
  ['agricultur', '#a3d47e'], ['green', '#3f9c57'], ['public', '#ea7b7a'],
];
export const zoneSwatch = (zone: unknown) => {
  const z = String(zone).toLowerCase();
  return ZONE_SWATCHES.find(([k]) => z.includes(k))?.[1] || '#d9dde3';
};
