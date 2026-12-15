import type { Parcel } from './types';

// "Who governs this land?" (Land Insights, PlotMitra Prototype v2). Built from the map's own data:
//  - maharashtra_authorities (name / category: Municipal Corporation, Municipal Council, Nagar Panchayat)
//  - the authority table row (planning region: PMC, PCMC, PMR)
//  - the village (villagesmh)
// Two values are worked out here, not read from the DB (user's choice, 2026-12-15):
//  - a plot outside every town is named "<Village> Gram Panchayat" (the DB has no Gram Panchayat data)
//  - the PMR region is shown as its authority, PMRDA

/** Where the mini map finds the boundary: a town in maharashtra_authorities, or the village in villagesmh */
export type GovBoundary =
  | { kind: 'authority'; name: string; category: string }
  | { kind: 'village'; village: string; taluka: string | null };

export type Governance = {
  /** "Pune Municipal Corporation" / "Pirangut Gram Panchayat" */
  name: string;
  /** Label on the mini map's boundary: "Pune MC" / "Pirangut GP" */
  short: string;
  urban: boolean;
  /** "Urban area" / "Rural area" */
  type: string;
  /** Line / text colour, and the light fill behind it */
  c: string;
  bg: string;
  /** "Planning authority" and "Building permission from"; null rows are hidden */
  planning: string | null;
  permit: string | null;
  boundary: GovBoundary | null;
};

/** Region rows shown by their authority's name */
const REGION_AUTHORITY: Record<string, string> = { PMR: 'PMRDA' };

/** Map legend colours of the town categories (layers.ts AUTHORITIES_COLOR), with a readable text shade */
const CATEGORY: Record<string, { short: string; c: string; bg: string }> = {
  'Municipal Corporation': { short: 'MC', c: '#7b2cbf', bg: '#f3eafb' },
  'Municipal Council': { short: 'Council', c: '#c2255c', bg: '#fdebf1' },
  'Nagar Panchayat': { short: 'NP', c: '#a16207', bg: '#fef6e0' },
};
const RURAL = { c: '#15803d', bg: '#e9f8ee' };

/**
 * What governs the plot. null when it was not looked up on the map (a plot opened from a bookmark carries
 * no authority data), so the card is hidden instead of guessing "Rural area" for a plot that may be in a town.
 */
export function governanceOf(p: Parcel | null): Governance | null {
  if (!p || p.authority === undefined) return null;
  const region = p.planningRegion ?? null;
  const regionName = region ? REGION_AUTHORITY[region.name] ?? region.name : null;
  const a = p.authority;
  const cat = a?.category ? CATEGORY[a.category] : undefined;

  // A town or city (maharashtra_authorities): it plans and gives building permission inside its own limits.
  // Pune and Pimpri-Chinchwad also have their own region row (PMC / PCMC): that short name is used.
  if (a?.name && a.category && cat) {
    const name = `${a.name} ${a.category}`;
    const own = region?.type === 'Municipal Corporation' && a.category === 'Municipal Corporation' ? regionName! : name;
    return {
      name, short: `${a.name} ${cat.short}`, urban: true, type: 'Urban area', c: cat.c, bg: cat.bg,
      planning: own, permit: own,
      boundary: { kind: 'authority', name: a.name, category: a.category },
    };
  }

  // Outside every town: the village's Gram Panchayat, planned by the region (PMRDA) when there is one
  const village = p.villageEn || p.village;
  return {
    name: village ? `${village} Gram Panchayat` : 'Rural area',
    short: village ? `${village} GP` : '',
    urban: false, type: 'Rural area', c: RURAL.c, bg: RURAL.bg,
    planning: regionName, permit: regionName,
    boundary: village ? { kind: 'village', village, taluka: p.talukaEn || p.taluka } : null,
  };
}
