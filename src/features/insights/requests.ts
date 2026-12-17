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
  status?: string | null; // "FINAL" | "TENTATIVE" | any other the server adds
  /** The status badge's colour from the server ("#15803d"); null → the app's own (FINAL green, others amber) */
  status_color?: string | null;
  year_label?: string | null;
  plots?: number | null;
  area_ha?: number | null;
  authority?: string | null;
  facts?: { label: string; value: string }[] | null;
  amenities?: string[] | null;
  /** The layout's outline (GeoJSON, 4326): drawn by "View on map" */
  geometry?: { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] } | null;
};
/** radius_m: the radius the server searched (it picks it); source_note: the line under the list (null → the app's own) */
export type LayoutsReply = { radius_m: number; layouts_found: number; layouts: SanctionedLayout[]; source_note?: string | null };

export const layoutsKey = (g: Geometry | null) => (g ? `layouts|${JSON.stringify(g)}` : null);
export const fetchLayouts = (g: Geometry) =>
  // No radius sent: the server searches its own configured radius and answers it in radius_m
  planJson<unknown>(`${ROOT}/api/layouts/nearby`, { method: 'POST', body: JSON.stringify({ geometry: g }) })
    .then(cleanLayouts);

// ── Server answers made safe to draw ─────────────────────────────────────────────────────────────
// Whatever the server sends (extra fields, numbers as strings, nulls, objects where text was expected), the
// panels get only plain text, finite numbers and valid outlines, so a server change can't break the screen.

/** The endpoint isn't on the server yet (404): the section shows "Coming soon" until it is */
export const isNotDeployed = (error?: string | null) => error === 'Server error: 404';

/** Text from a string or number; anything else (objects, arrays, empty) → null */
const text = (v: unknown): string | null => {
  if (typeof v === 'string') return v.trim() || null;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
};
/** A finite number from a number or a numeric string ("3.20"), else null */
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
/** "#15803d" / "#0a7" → "#15803d" / "#00aa77"; anything else → null */
const hexColor = (v: unknown): string | null => {
  const t = text(v);
  if (!t) return null;
  if (/^#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(t)) return `#${t.slice(1).split('').map((c) => c + c).join('')}`.toLowerCase();
  return null;
};
const round = (v: number | null, places: number) => (v == null ? null : Math.round(v * 10 ** places) / 10 ** places);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** { label, value } rows with both as text; others dropped */
const cleanFacts = (v: unknown) => list(v).flatMap((f) => {
  const label = text((f as any)?.label); const value = text((f as any)?.value);
  return label && value ? [{ label, value }] : [];
});
const cleanStrings = (v: unknown) => list(v).map(text).filter((t): t is string => !!t);

/** A ring of [lng, lat] pairs in degrees (the native map crashes on a latitude beyond ±90), closed or not */
const validRing = (r: unknown): r is number[][] => Array.isArray(r) && r.length >= 4 && r.every((p) =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90);
const validPolygon = (rings: unknown) => Array.isArray(rings) && rings.length > 0 && rings.every(validRing);
/** The outline if it is a Polygon / MultiPolygon in lng/lat degrees, else null (no "View on map") */
const cleanGeometry = (g: any): SanctionedLayout['geometry'] => {
  if (g?.type === 'Polygon' && validPolygon(g.coordinates)) return { type: 'Polygon', coordinates: g.coordinates };
  if (g?.type === 'MultiPolygon' && Array.isArray(g.coordinates) && g.coordinates.length > 0 && g.coordinates.every(validPolygon)) {
    return { type: 'MultiPolygon', coordinates: g.coordinates };
  }
  return null;
};

function cleanLayouts(raw: unknown): LayoutsReply {
  const r = (raw ?? {}) as Record<string, unknown>;
  const layouts: SanctionedLayout[] = list(r.layouts)
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
    .map((l) => {
      const plots = num(l.plots);
      return {
        name: text(l.name) ?? 'Unnamed layout',
        lp_number: text(l.lp_number),
        distance_m: round(num(l.distance_m), 0),
        direction: text(l.direction),
        status: text(l.status),
        status_color: hexColor(l.status_color),
        year_label: text(l.year_label),
        plots: plots == null ? null : Math.round(plots),
        area_ha: round(num(l.area_ha), 2),
        authority: text(l.authority),
        facts: cleanFacts(l.facts),
        amenities: cleanStrings(l.amenities),
        geometry: cleanGeometry(l.geometry),
      };
    });
  const radius = num(r.radius_m);
  return {
    radius_m: radius != null && radius > 0 ? radius : 1000,
    layouts_found: num(r.layouts_found) ?? layouts.length,
    layouts,
    source_note: text(r.source_note),
  };
}

// ── What can I build here? (backend build/permitted) ────────────────────────────────────────────
// A general answer the server fills as it likes: a headline, label / value rows and notes. New rows or notes
// on the server show in the app without an app update.

export type BuildReply = { summary: string | null; items: { label: string; value: string }[]; notes: string[] };

export const buildKey = (g: Geometry | null) => (g ? `build|${JSON.stringify(g)}` : null);
export const fetchBuild = (g: Geometry) =>
  planJson<unknown>(`${ROOT}/api/build/permitted`, { method: 'POST', body: JSON.stringify({ geometry: g }) })
    .then((raw): BuildReply => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return { summary: text(r.summary), items: cleanFacts(r.items), notes: cleanStrings(r.notes) };
    });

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
