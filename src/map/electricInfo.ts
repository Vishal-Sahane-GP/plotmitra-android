// Electric line / tower buffers (electric_layer), as the web app (plotmitrafront electricInfo.js): the map colours by
// voltage and how the details are written. Shared by the map layer (layers.ts), the legend, the restriction card
// (PlotPanels / ClassicPanels) and the "Electric line zone" note (HtZoneNote).

/** Map colour of a line's buffer outline and label, by voltage: highest first, a line takes the first `from` it reaches */
export const VOLTAGE_COLORS = [
  { from: 500, label: '500 kV and above', color: '#7e22ce' },
  { from: 400, label: '400 kV', color: '#7f1d1d' },
  { from: 220, label: '220 kV', color: '#f08c00' },
  { from: 100, label: '100–132 kV', color: '#2563eb' },
  { from: 1, label: '66 kV and below', color: '#15803d' },
  { from: 0, label: 'Voltage not known', color: '#0f766e' },
];

// The data mostly stores volts (132000, 400000); some rows may say kV. A plain number of 1000 or more is volts.
/** The value as written, before the unit: "132000", "132000 V", "132 kV", "132KV" → 132000 / 132; anything else → 0 */
const RAW = ['to-number', ['let', 's', ['downcase', ['to-string', ['get', 'voltage']]],
  ['case',
    ['>=', ['index-of', 'k', ['var', 's']], 0], ['slice', ['var', 's'], 0, ['index-of', 'k', ['var', 's']]],
    ['>=', ['index-of', 'v', ['var', 's']], 0], ['slice', ['var', 's'], 0, ['index-of', 'v', ['var', 's']]],
    ['var', 's']]], 0];
/** The voltage in kV, for the map: 132000 V → 132, "132 kV" → 132; unreadable → 0 */
const KV = ['let', 'n', RAW, ['case', ['>=', ['var', 'n'], 1000], ['/', ['var', 'n'], 1000], ['var', 'n']]];
/** Map expression: the voltage written for a label, "132 kV"; one that can't be read is shown as it is */
export const VOLTAGE_TEXT: any = ['case', ['>=', KV, 1], ['concat', ['to-string', KV], ' kV'], ['to-string', ['get', 'voltage']]];
/** Map expression: the voltage's colour */
export const VOLTAGE_COLOR: any = ['case',
  ...VOLTAGE_COLORS.slice(0, -1).flatMap((c) => [['>=', KV, c.from], c.color]),
  VOLTAGE_COLORS[VOLTAGE_COLORS.length - 1].color];
/** Map filters: the voltage could be read / it couldn't (that outline is drawn dashed) */
export const VOLTAGE_KNOWN: any = ['>=', KV, 1];
export const VOLTAGE_UNKNOWN: any = ['<', KV, 1];

/** Buffer fill (every voltage) and the sample's border, as the web layers panel */
export const HT_FILL = 'rgba(209,213,219,0.5)';
export const HT_SAMPLE_BORDER = '#9ca3af';

/** Types sharing their first word are written once: "Transmission line", "Transmission tower" → "Transmission line, tower" */
export const joinTypes = (types: string[]) => {
  const first = types[0].split(' ')[0];
  const shared = types.length > 1 && types.every((t) => t.split(' ')[0] === first && t.includes(' '));
  return shared ? `${first} ${types.map((t) => t.slice(first.length + 1)).join(', ')}` : types.join(', ');
};

const bareNumber = (v: unknown) => typeof v === 'number' || /^\s*\d+(\.\d+)?\s*$/.test(String(v));
/** A bare number is in metres */
export const metres = (v: unknown) => (bareNumber(v) ? `${String(v).trim()} m` : String(v));
/** The voltage in kV: 132000 / "132000 V" → "132 kV", "132" / "132 kV" → "132 kV" (1000 or more is volts); anything else as it is */
export const kilovolts = (v: unknown) => {
  const m = String(v).trim().match(/^(\d+(?:\.\d+)?)\s*(kv|v)?$/i);
  if (!m) return String(v);
  let n = Number(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'v' || (unit === '' && n >= 1000)) n /= 1000;
  return `${Number(n.toFixed(2))} kV`;
};

/** One electric zone under a tapped point (electric_layer: subcategor, voltage, buff_dist) */
export type HtZone = { type: string | null; voltage: string | null; buffer: string | null };

/** The safety note (restriction card and the zone note) */
export const ELECTRIC_NOTE = "Building is restricted inside this line's safety zone. Check the required safety distance with the electricity company and the planning authority before you buy or build.";
