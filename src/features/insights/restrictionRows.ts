import { joinTypes, kilovolts, metres } from '@/map/electricInfo';

// Restriction results ("Any restrictions?") with their own rows, as the web app (plotmitrafront
// AffectedLayerPanel.jsx): electric lines (one block: Type, Voltage, Buffer distance, then a safety note) and MIDC
// Industrial Area (Name, Area in ha). Used by the Insights page list (PlotPanels RisksList) and the classic panel.

/** Matched on the server's layer name ("Electric Line / Tower Buffer") */
export const isElectric = (layer: unknown) => /electric/i.test(String(layer ?? ''));
/** "MIDC Industrial Area" */
export const isMidc = (layer: unknown) => /midc/i.test(String(layer ?? ''));

/** The card's title: electric lines get the web's own wording; other layers keep the server's name */
export const layerTitle = (layer: unknown) => (isElectric(layer) ? 'Affected by electric lines' : String(layer ?? ''));

type Row = [label: string, value: string];
type Feature = Record<string, unknown>;

/** Non-empty values; keys that differ only in case are kept once */
const filled = (f: Feature) => {
  const seen = new Set<string>();
  return Object.entries(f).filter(([k, v]) => {
    if (v === null || v === undefined || v === '') return false;
    const lk = k.toLowerCase();
    if (seen.has(lk)) return false;
    seen.add(lk);
    return true;
  });
};
/** Column names compared without case, spaces or underscores */
const keyOf = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
const valuesOf = (f: Feature) => Object.fromEntries(filled(f).map(([k, v]) => [keyOf(k), v]));

// The server's names for each point (clean_electric sends "type", "volatge", "Buffer Distance"; the table's own
// column names and the right spelling are kept too)
const ELECTRIC_ROWS: [string, string[]][] = [
  ['Type', ['type', 'subcategor', 'subcategory']],
  ['Voltage', ['volatge', 'voltage']],
  ['Buffer distance', ['bufferdistance', 'buffdist', 'buffer']],
];
const electricRows = (f: Feature): Row[] => {
  const values = valuesOf(f);
  return ELECTRIC_ROWS.flatMap(([label, names]): Row[] => {
    const name = names.find((n) => n in values);
    if (!name) return [];
    const v = values[name];
    return [[label, label === 'Buffer distance' ? metres(v) : label === 'Voltage' ? kilovolts(v) : String(v)]];
  });
};

/** Hectares to two places: 12.3456 / "12.3456" → "12.35 ha"; a value that isn't a number is shown as it is */
const hectares = (v: unknown) => {
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ha` : String(v);
};
// MIDC: only its name and area (the server also sends "code", left out)
const midcRows = (f: Feature): Row[] => {
  const values = valuesOf(f);
  const rows: Row[] = [];
  if ('name' in values) rows.push(['Name', String(values.name)]);
  if ('areaha' in values) rows.push(['Area', hectares(values.areaha)]);
  return rows;
};

/**
 * The layer's blocks of rows, or null for a layer shown with all its fields. Electric lines are one block: the line
 * and its towers are the same thing to a buyer, so every point lists its different values once
 * (Type: "Transmission line, tower"; Voltage: "132 kV").
 */
export function specialBlocks(layer: unknown, features: Feature[]): Row[][] | null {
  if (isMidc(layer)) return features.map(midcRows).filter((rows) => rows.length);
  if (!isElectric(layer)) return null;
  const values = new Map<string, string[]>(ELECTRIC_ROWS.map(([label]) => [label, []]));
  features.forEach((f) => electricRows(f).forEach(([label, value]) => {
    const list = values.get(label)!;
    if (!list.includes(value)) list.push(value);
  }));
  const rows = [...values].filter(([, list]) => list.length)
    .map(([label, list]): Row => [label, label === 'Type' ? joinTypes(list) : list.join(', ')]);
  return rows.length ? [rows] : [];
}

/** The count shown: electric lines (line + towers) and water body count as one, as on the web */
export const layerCount = (r: { layer?: unknown; count?: unknown; features?: unknown[] }, single: boolean) => {
  const n = typeof r.count === 'number' ? r.count : (r.features?.length ?? 0);
  return single ? Math.min(1, r.features?.length || n) : n;
};
