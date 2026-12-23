import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View, type DimensionValue, type StyleProp, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Calculator, ChevronDown, Lock, Map as MapIcon, MapPin } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import { isLockError } from '@/lib/planRequest';
import { useCachedRequest } from '@/lib/useCachedRequest';
import { ELECTRIC_NOTE } from '@/map/electricInfo';
import { PlanPdfViewer } from './PlanPdfViewer';
import type { PlanDocument } from './planDocuments';
import { usePopupRisen } from './PopupHost';
import { isElectric, layerCount, layerTitle, specialBlocks } from './restrictionRows';
import { fetchOwners, ownersKey, type LayoutsReply, type ParcelInfo, type SanctionedLayout } from './requests';

// What the selected plot's Land Insights cards show when opened (PlotMitra Prototype v2, design/design.html):
// restrictions list, Ready Reckoner rates with year chips / tabs / an estimate, and the owners list.
// Same data and requests as the classic panels (ClassicPanels.tsx), which the KML / drawn-shape views keep.

const BLUE = '#004aad';
const DARK = '#14181f';
const MUTED = '#6b7380';
const LINE = '#eef0f3';
const BORDER = '#e6e9ee';

const inr = (v: number) => Math.round(v).toLocaleString('en-IN');
/** "2026-2027" → "2026-27" */
export const shortYear = (y: string) => y.replace(/^(\d{4})-\d{2}(\d{2})$/, '$1-$2');
/** "₹98.7 L" / "₹1.23 Cr" (without the ₹) */
export const fmtLakh = (v: number) => (v >= 1e7 ? `${(v / 1e7).toFixed(2)} Cr` : `${(v / 1e5).toFixed(1)} L`);

/** Plan lock inside an opened card: the same Upgrade action as the classic panels */
function LockedBox({ error, what, onUpgrade }: { error: string; what: string; onUpgrade?: () => void }) {
  return (
    <View style={s.locked}>
      <Lock size={18} color={MUTED} strokeWidth={2.2} />
      <Text style={s.lockedTitle}>{error === 'FREE_TRIAL_EXPIRED' ? 'Free Trial Ended' : 'Premium Feature'}</Text>
      <Text style={s.muted}>Upgrade to view {what}</Text>
      <Pressable onPress={onUpgrade} style={({ pressed }) => [s.upgradeBtn, pressed && { opacity: 0.9 }]}>
        <Text style={s.upgradeText}>Upgrade</Text>
      </Pressable>
    </View>
  );
}

const Note = ({ children }: { children: string }) => <Text style={[s.muted, { textAlign: 'center', paddingVertical: 10 }]}>{children}</Text>;

// ── Loading placeholders (design pmSkel: grey #e3e8ef bars, opacity 1 ⇄ 0.45 every 0.8 s, staggered 0 / .1 / .2 / .3 s) ──

const SKEL = '#e3e8ef';
function Skel({ w, h, r, d = 0, style }: { w?: DimensionValue; h: number; r: number; d?: number; style?: StyleProp<ViewStyle> }) {
  const [op] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const ease = Easing.inOut(Easing.ease);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(op, { toValue: 0.45, duration: 800, easing: ease, useNativeDriver: true }),
      Animated.timing(op, { toValue: 1, duration: 800, easing: ease, useNativeDriver: true }),
    ]));
    const t = setTimeout(() => loop.start(), d * 1000);
    return () => { clearTimeout(t); loop.stop(); };
  }, [op, d]);
  return <Animated.View style={[{ width: w, height: h, borderRadius: r, backgroundColor: SKEL, opacity: op, flexShrink: 0 }, style]} />;
}
/** A line of the given height with its bars 8 apart */
const SkLine = ({ h, children, style }: { h: number; children: React.ReactNode; style?: StyleProp<ViewStyle> }) => (
  <View style={[{ height: h, flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>{children}</View>
);
const SkFoot = ({ d = 0 }: { d?: number }) => (
  <View><SkLine h={15}><Skel w="96%" h={8} r={4} d={d} /></SkLine><SkLine h={15}><Skel w="58%" h={8} r={4} d={d + 0.1} /></SkLine></View>
);

/** The popup's summary line while loading: a 14 tall bar and, after it, a 9 tall one. [width, delay] */
export function HeadSkel({ a, b }: { a: [number, number]; b?: [number, number] }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={s.headSkel}>
      <Skel w={a[0]} h={14} r={7} d={a[1]} />
      {b && <Skel w={b[0]} h={9} r={4} d={b[1]} />}
    </View>
  );
}

function RisksSkel() {
  const rows: [number, number, number, number][] = [[120, 0.2, 0.3, 0], [84, 0.1, 0.2, 0.3]];
  return (
    <View style={s.box}>
      {rows.map(([w, d1, d2, d3], i) => (
        <View key={i} style={[s.skRow, i > 0 && s.rowLine]}>
          <SkLine h={18}><Skel w={w} h={10} r={5} d={d1} /></SkLine>
          <View style={{ flex: 1 }} />
          <Skel w={22} h={14} r={7} d={d2} />
          <Skel w={14} h={14} r={7} d={d3} />
        </View>
      ))}
    </View>
  );
}

function PlusSkel() {
  const rows: [DimensionValue, DimensionValue][] = [['54%', '40%'], ['48%', '62%']];
  return (
    <View style={{ gap: 8 }}>
      <View style={s.box}>
        {rows.map(([a, b], i) => (
          <View key={i} style={[s.skRow, i > 0 && s.rowLine]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <SkLine h={18}><Skel w={a} h={10} r={5} d={0.1} /></SkLine>
              <SkLine h={15}><Skel w={b} h={8} r={4} d={0.2} /></SkLine>
            </View>
            <Skel w={14} h={14} r={7} d={0.3} />
          </View>
        ))}
      </View>
      <SkFoot d={0.1} />
    </View>
  );
}

/** `tabs: false`: the rates under the real Urban / Rural tabs (popup, while the rows wait for the rise) */
function RatesSkel({ tabs = true }: { tabs?: boolean }) {
  const rows: [number, DimensionValue, number, number, number][] = [
    [0.1, '56%', 0.2, 68, 0.3], [0, '62%', 0.1, 76, 0.2], [0.3, '36%', 0, 76, 0.1], [0.2, '30%', 0.3, 76, 0],
  ];
  return (
    <View style={{ gap: 10 }}>
      {tabs && (
        <View style={[s.tabs, { gap: 6 }]}>
          {[0.1, 0.2, 0.3].map((d) => <Skel key={d} h={30} r={8} d={d} style={{ flex: 1 }} />)}
        </View>
      )}
      <SkLine h={15}><Skel w="44%" h={8} r={4} /></SkLine>
      <View style={s.box}>
        {rows.map(([d1, w, d2, w2, d3], i) => (
          <View key={i} style={[s.skRow, i > 0 && s.rowLine]}>
            <Skel w={14} h={14} r={7} d={d1} />
            <View style={{ flex: 1, minWidth: 0 }}><SkLine h={18}><Skel w={w} h={10} r={5} d={d2} /></SkLine></View>
            <Skel w={w2} h={10} r={5} d={d3} />
          </View>
        ))}
      </View>
      <View style={[s.calc, { paddingVertical: 8 }]}>
        <SkLine h={18} style={{ flex: 1 }}>
          <Skel w={15} h={15} r={4} d={0.1} />
          <Skel w="46%" h={10} r={5} d={0.2} />
          <View style={{ flex: 1 }} />
          <Skel w={56} h={10} r={5} d={0.3} />
        </SkLine>
      </View>
      <SkFoot />
    </View>
  );
}

/** One layout card while loading: tile, name + badge, LP number, the meta line, ⌄ */
function LayoutSkelCard({ w }: { w: DimensionValue }) {
  return (
    <View style={[s.layCard, { backgroundColor: '#fff', borderColor: '#e3e8ef' }]}>
      <View style={s.layHead}>
        <Skel w={32} h={32} r={9} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <SkLine h={18}><Skel w={w} h={11} r={5} /><Skel w={44} h={14} r={5} d={0.1} /></SkLine>
          <SkLine h={13}><Skel w="52%" h={8} r={4} d={0.2} /></SkLine>
          <SkLine h={15}>
            <Skel w={40} h={8} r={4} d={0.3} /><Skel w={44} h={8} r={4} /><Skel w={36} h={8} r={4} d={0.1} />
          </SkLine>
        </View>
        <Skel w={14} h={14} r={7} d={0.3} style={{ marginTop: 3 }} />
      </View>
    </View>
  );
}

function LayoutsSkel() {
  return (
    <View style={{ gap: 8 }}>
      {(['46%', '54%', '48%'] as DimensionValue[]).map((w, i) => <LayoutSkelCard key={i} w={w} />)}
      <Skel w="100%" h={38} r={10} />
      <SkFoot d={0.1} />
    </View>
  );
}

// design (PlotMitra Prototype v2, design3) owners table while loading: the real header row, then 7 rows of
// #eef0f3 bars (name 78–88% of its cell, the others the cell's width)
function OwnersSkel() {
  const rows: [DimensionValue, number][] = [['84%', 0.1], ['78%', 0.2], ['88%', 0.3], ['72%', 0], ['80%', 0.1], ['76%', 0.2], ['86%', 0.3]];
  const bar = { backgroundColor: OWN_SKEL };
  return (
    <View style={s.ownTable}>
      <OwnersHead />
      {rows.map(([w, d], i) => (
        <View key={i} style={[s.ownRow, s.ownLine]}>
          <View style={s.ownNameCell}><Skel w={w} h={10} r={7} d={d} style={bar} /></View>
          <Skel h={10} r={5} d={d + 0.1} style={[s.ownArea, bar]} />
          <Skel h={10} r={5} d={d + 0.2} style={[s.ownCell, bar]} />
          <Skel h={10} r={5} d={d} style={[s.ownCell, bar]} />
        </View>
      ))}
    </View>
  );
}

/** The table's header row: "Owner name · Area (ha) · Hissa · Khata" on #eef3fb */
function OwnersHead() {
  return (
    <View style={s.ownHeadRow}>
      <Text style={[s.ownTh, s.ownNameCell]}>Owner name</Text>
      <Text style={[s.ownTh, s.ownArea, { textAlign: 'center' }]}>Area (ha)</Text>
      <Text style={[s.ownTh, s.ownCell, { textAlign: 'center' }]}>Hissa</Text>
      <Text style={[s.ownTh, s.ownCell, { textAlign: 'center' }]}>Khata</Text>
    </View>
  );
}

// ── Any restrictions? ────────────────────────────────────────────────────────────────────────────

/** The backend's water body layer (spatial.py: "Water Body"; also "Waterbody", "Water_Body", as the web app). Opened,
 *  it shows only WATER_BODY_TEXT instead of its details (user's choice, 2026-12-15, kept 2026-12-23); its name and ⌄
 *  stay like any other layer, its count is one (web). */
export const isWaterBody = (layer: unknown) => /water[\s_]*body/i.test(String(layer ?? ''));
export const WATER_BODY_TEXT = 'Affected by Water Body';

/** "zone_name" → "Zone name" */
const fieldLabel = (k: string) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Non-empty values; keys that differ only in case are shown once (same rule as the classic panel) */
function featureRows(f: Record<string, unknown>) {
  const seen = new Set<string>();
  return Object.entries(f).filter(([k, v]) => {
    if (v === null || v === undefined || v === '') return false;
    const lk = k.toLowerCase();
    if (seen.has(lk)) return false;
    seen.add(lk);
    return true;
  });
}

/** Affected layers: name, pink count, ⌄; one open at a time with "label · value" rows */
export function RisksList({ data, loading, error, onUpgrade }: { data: any; loading: boolean; error?: string; onUpgrade?: () => void }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  if (loading) return <RisksSkel />;
  if (error) return isLockError(error) ? <LockedBox error={error} what="restrictions" onUpgrade={onUpgrade} /> : <Note>Could not load restrictions</Note>;
  if (!data) return <Note>No data available</Note>;
  const results: any[] = data.results ?? [];
  if (!data.layers_matched || !results.length) {
    return <Text style={s.clear}>Checked {data.layers_checked} layers — none affect this plot.</Text>;
  }
  return (
    <View style={s.box}>
      {results.map((r, i) => {
        const open = openIdx === i;
        // Electric lines / MIDC: their own rows (web AffectedLayerPanel); electric lines and water body count as one
        const blocks = specialBlocks(r.layer, r.features ?? []);
        const count = layerCount(r, isElectric(r.layer) || isWaterBody(r.layer));
        return (
          <View key={i} style={i > 0 && s.rowLine}>
            <Pressable onPress={() => setOpenIdx(open ? null : i)} style={({ pressed }) => [s.riskHead, pressed && { backgroundColor: '#f7f9fc' }]}>
              <Text style={s.riskName} numberOfLines={2}>{layerTitle(r.layer)}</Text>
              <Text style={s.count}>{count}</Text>
              <ChevronDown size={16} color="#9aa1ab" strokeWidth={2.2} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
            </Pressable>
            {open && isWaterBody(r.layer) && (
              <View style={s.fields}><Text style={s.waterBody}>{WATER_BODY_TEXT}</Text></View>
            )}
            {open && !isWaterBody(r.layer) && blocks && (blocks.length > 0 || isElectric(r.layer)) && (
              <View style={s.fields}>
                {blocks.map((rows, j) => (
                  <View key={j} style={[{ gap: 6 }, j > 0 && { borderTopWidth: 1, borderTopColor: LINE, paddingTop: 8 }]}>
                    {rows.map(([k, v]) => (
                      <View key={k} style={s.field}>
                        <Text style={s.fieldKey}>{k}</Text>
                        <Text style={s.fieldValue}>{v}</Text>
                      </View>
                    ))}
                  </View>
                ))}
                {isElectric(r.layer) && <Text style={s.riskNote}>{ELECTRIC_NOTE}</Text>}
              </View>
            )}
            {open && !isWaterBody(r.layer) && !blocks && (
              <View style={s.fields}>
                {(r.features ?? []).map((f: Record<string, unknown>, j: number) => (
                  <View key={j} style={[{ gap: 6 }, j > 0 && { borderTopWidth: 1, borderTopColor: LINE, paddingTop: 8 }]}>
                    {featureRows(f).map(([k, v]) => (
                      <View key={k} style={s.field}>
                        <Text style={s.fieldKey}>{fieldLabel(k)}</Text>
                        <Text style={s.fieldValue}>{String(v)}</Text>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

// ── Any advantages? ──────────────────────────────────────────────────────────────────────────────

/** A layer's tag from the backend (spatial.py "kind"); a server without tags: every layer is a restriction */
export const layerKind = (r: any): string => String(r?.kind ?? 'restriction');
export const isRestrictionHit = (r: any) => layerKind(r) !== 'advantage';
export const isAdvantageHit = (r: any) => layerKind(r) === 'advantage' || layerKind(r) === 'both';

/** design secPop "plus": name 13 Bold, the gain (the layer's note) 11 Bold teal, ⌄; one open at a time with its details,
 *  then "Indicative only…". `results`: the intersect results tagged advantage / both */
export function AdvantagesList({ results, loading, error, onUpgrade }: { results: any[]; loading: boolean; error?: string; onUpgrade?: () => void }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  if (loading) return <PlusSkel />;
  if (error) return isLockError(error) ? <LockedBox error={error} what="advantages" onUpgrade={onUpgrade} /> : <Note>Could not load advantages</Note>;
  if (!results.length) return <Note>No advantages found for this plot</Note>;
  return (
    <View style={{ gap: 8 }}>
      <View style={s.box}>
        {results.map((r, i) => {
          const open = openIdx === i;
          return (
            <View key={i} style={i > 0 && s.rowLine}>
              <Pressable onPress={() => setOpenIdx(open ? null : i)} accessibilityState={{ expanded: open }}
                style={({ pressed }) => [s.plusHead, pressed && { backgroundColor: '#fafbfc' }]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.plusName}>{r.layer}</Text>
                  {!!r.note && <Text style={s.plusGain}>{r.note}</Text>}
                </View>
                <ChevronDown size={16} color="#9aa1ab" strokeWidth={2} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
              </Pressable>
              {open && (
                <View style={s.plusFields}>
                  {(r.features ?? []).map((f: Record<string, unknown>, j: number) => (
                    <View key={j} style={[{ gap: 4 }, j > 0 && { borderTopWidth: 1, borderTopColor: LINE, paddingTop: 6 }]}>
                      {featureRows(f).map(([k, v]) => (
                        <View key={k} style={s.field}>
                          <Text style={s.fieldKey}>{fieldLabel(k)}</Text>
                          <Text style={s.fieldValue}>{String(v)}</Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
        })}
      </View>
      <Text style={s.plusFoot}>Indicative only. Confirm the FSI allowed for this plot with the planning authority.</Text>
    </View>
  );
}

// ── Nearby sanctioned layouts ────────────────────────────────────────────────────────────────────

/** A layout that can be drawn on the map (an outline, or the point the server sends) */
export const hasOutline = (l: SanctionedLayout) => !!l.geometry;

/** design badge colours by property type: text on background; any other type (or the status) grey */
// MahaRERA projectTypeName (all 5 in the records) + the design's Industrial / Public amenity. Per type (tt.html):
// c = badge text and the tile's icon, bg = badge and tile background, card / border = the layout card's tint.
// Commercial, Residential, Industrial and Public amenity are the design's; the others follow the same steps.
type PtypeTheme = { c: string; bg: string; card: string; border: string };
const PTYPE_THEMES: Record<string, PtypeTheme> = {
  'residential / group housing': { c: '#8a5a00', bg: '#fff1c2', card: '#fffbef', border: '#efdfae' }, // amber (design Residential)
  residential: { c: '#8a5a00', bg: '#fff1c2', card: '#fffbef', border: '#efdfae' },
  others: { c: '#4d7c0f', bg: '#eef6dc', card: '#f9fcf3', border: '#d6e6b5' }, // olive
  plotted: { c: '#0e7490', bg: '#dff4f8', card: '#f3fbfd', border: '#bfe3ec' }, // cyan
  mixed: { c: '#c2410c', bg: '#ffedd5', card: '#fff8f1', border: '#f7d4b5' }, // orange
  commercial: { c: '#004aad', bg: '#e3edfb', card: '#f4f8fe', border: '#d3e0f4' }, // blue (design)
  industrial: { c: '#6d28d9', bg: '#efe7fd', card: '#f9f6ff', border: '#ddd0f6' }, // purple (design)
  'public amenity': { c: '#be185d', bg: '#fce7f1', card: '#fef6fa', border: '#f3cfe0' }, // pink (design)
};
/** No type (or one not above): grey */
const PTYPE_GREY: PtypeTheme = { c: '#4a5260', bg: '#eef0f3', card: '#fafbfc', border: '#e3e8ef' };
/** "Residential / Group Housing " / "RESIDENTIAL  /  GROUP HOUSING" → the type's theme; any other → grey */
const ptypeTheme = (t?: string | null): PtypeTheme =>
  (t && PTYPE_THEMES[t.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\s*\/\s*/g, ' / ')]) || PTYPE_GREY;
/** 32000 → "32,000 sq m" */
const sqm = (v: number) => `${Math.round(v).toLocaleString('en-IN')} sq m`;
/** The layout's area in sq m: the server's, else from hectares */
const areaSqm = (l: SanctionedLayout) => l.area_sqm ?? (l.area_ha != null ? l.area_ha * 10000 : null);
/** design facts: the server's when it sends them, else Layout area and Permissible FSI "35,200 sq m (FSI 1.1)" */
function layoutFacts(l: SanctionedLayout): { label: string; value: string }[] {
  if (l.facts?.length) return l.facts;
  const area = areaSqm(l);
  const fsi = l.permissible_fsi_sqm;
  const out: { label: string; value: string }[] = [];
  if (area != null && area > 0) out.push({ label: 'Layout area', value: sqm(area) });
  if (fsi != null && fsi > 0) {
    // The server's figure is already in sq m: shown as it comes (9091.89 → "9,091.89 sq m"), no ratio worked out
    out.push({ label: 'Permissible FSI', value: `${fsi.toLocaleString('en-IN', { maximumFractionDigits: 2 })} sq m` });
  }
  return out;
}

/** The design's file icon (Plan PDF) */
function FileIcon() {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <Path d="M14 2v6h6M9 13h6M9 17h4" />
    </Svg>
  );
}

/** 10 layouts at a time (user's choice; tt.html has 20), then "Showing 10 of 24" and "Load 10 more layouts" */
const LAY_PAGE = 10;

/** design secPop "layout" (tt.html): one tinted card per layout (type-coloured tile, name, type badge, LP number,
 *  Flats/Apts · area · year, ⌄); opened: facts, Roads, "Sanctioned by …" with Plan PDF and View on map. 10 at a
 *  time with "Load N more layouts"; then Show all layouts on map and the source line. The map buttons show only for
 *  layouts with a place on the map, Plan PDF only with a document. */
export function LayoutsList({ data, loading, error, onUpgrade, onMap, onShowAll, onRetry, initialOpenIdx = null, onOpenChange, onOpenDocs }: {
  data?: LayoutsReply | null; loading: boolean; error?: string; onUpgrade?: () => void;
  onMap: (i: number) => void; onShowAll: () => void;
  /** "Try again" after a failed load (no internet, server error) */
  onRetry?: () => void;
  /** The layout open from the start (Back from the map: the one the user was looking at) */
  initialOpenIdx?: number | null;
  /** Tells which layout is open (null: none), so it can be restored after the map */
  onOpenChange?: (i: number | null) => void;
  /** Plan PDF tapped (analytics: layout_pdf_open) */
  onOpenDocs?: (docs: PlanDocument[]) => void;
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(initialOpenIdx);
  // Stable handlers for the memoised cards (the latest callbacks through a ref)
  const cb = useRef({ onMap, onOpenChange, onOpenDocs });
  useEffect(() => { cb.current = { onMap, onOpenChange, onOpenDocs }; });
  const toggle = useCallback((i: number) => setOpenIdx((cur) => (cur === i ? null : i)), []);
  // Reports the open card (kept for Back from the map)
  useEffect(() => { cb.current.onOpenChange?.(openIdx); }, [openIdx]);
  const showOnMap = useCallback((i: number) => cb.current.onMap(i), []);
  // Plan PDF: the layout's documents in the viewer (full screen over the list, which stays as it is)
  const [planDocs, setPlanDocs] = useState<PlanDocument[] | null>(null);
  const openPlan = useCallback((docs: PlanDocument[]) => { cb.current.onOpenDocs?.(docs); setPlanDocs(docs); }, []);
  // Pages shown: enough for the card opened before the map (Back), else the first 10
  const [shown, setShown] = useState(() => Math.max(LAY_PAGE, Math.ceil(((initialOpenIdx ?? -1) + 1) / LAY_PAGE) * LAY_PAGE));
  if (loading) return <LayoutsSkel />;
  if (error) return isLockError(error) ? <LockedBox error={error} what="sanctioned layouts" onUpgrade={onUpgrade} />
    : <LoadFailed what="layouts" onRetry={onRetry} />;
  const layouts = data?.layouts ?? [];
  const radius = data?.radius_m ?? 1000;
  const within = radius < 1000 ? `${Math.round(radius)} m` : `${Number((radius / 1000).toFixed(1))} km`;
  if (!layouts.length) return <Note>{`No sanctioned layouts found within ${within}`}</Note>;
  const count = Math.min(shown, layouts.length);
  const left = layouts.length - count;
  const next = Math.min(LAY_PAGE, left);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 8 }}>
        {layouts.slice(0, count).map((l, i) => (
          <LayoutRow key={i} l={l} i={i} open={openIdx === i} onToggle={toggle} onMap={showOnMap} onPlan={openPlan} />
        ))}
        {left > 0 && (
          <>
            <Text style={s.layCount}>Showing {count} of {layouts.length}</Text>
            <Pressable onPress={() => setShown((n) => n + LAY_PAGE)} accessibilityRole="button"
              style={({ pressed }) => [s.layMoreBtn, pressed && { backgroundColor: '#eef3fb' }]}>
              <ChevronDown size={14} color={BLUE} strokeWidth={2.2} />
              <Text style={s.layMoreText}>Load {next} more layout{next > 1 ? 's' : ''}</Text>
            </Pressable>
          </>
        )}
      </View>
      {layouts.some(hasOutline) && (
        <Pressable onPress={onShowAll} accessibilityRole="button" style={({ pressed }) => [s.layAllBtn, pressed && { backgroundColor: '#eef3fb' }]}>
          <MapIcon size={15} color={BLUE} strokeWidth={2} />
          <Text style={s.layAllText}>Show all layouts on map</Text>
        </Pressable>
      )}
      {/* The server's note when it sends one; else the design's line */}
      <Text style={s.laySource}>
        {data?.source_note ?? 'Source: PMRDA / Collector layout sanction records. Verify with the sanctioning authority before purchase.'}
      </Text>
      {planDocs && <PlanPdfViewer docs={planDocs} onClose={() => setPlanDocs(null)} />}
    </View>
  );
}

/** "Sanctioned by <b>Pune Metropolitan…</b>", as the web app (DesktopLandInsights SanctionedBy): a long name (over
 *  20 letters and 2 words) shows its first two words, a very long word is cut where the line ends; a tap shows it all
 *  (and a second tap shortens it again) */
function SanctionedBy({ name }: { name: string }) {
  const [full, setFull] = useState(false);
  const words = name.split(/\s+/).filter(Boolean);
  const whole = words.join(' ');
  const long = words.length > 2 && whole.length > 20;
  const cut = !long && whole.length > 28;
  if (!long && !cut) return <Text style={s.layBy}>Sanctioned by <Text style={s.layByAuth}>{whole}</Text></Text>;
  return (
    <Text style={s.layBy} onPress={() => setFull((f) => !f)} numberOfLines={cut && !full ? 1 : undefined}
      accessibilityRole="button" accessibilityLabel={`Sanctioned by ${whole}`} accessibilityState={{ expanded: full }}>
      Sanctioned by <Text style={s.layByAuth}>
        {full || cut ? whole : `${words.slice(0, 2).join(' ').replace(/[\s,;:.\-–—(]+$/, '')}…`}
      </Text>
    </Text>
  );
}

/** One layout (closed: the head; open: facts, Roads, Sanctioned by, buttons). Memoised: rows already drawn
 *  don't draw again when more are added or another row opens */
const LayoutRow = memo(function LayoutRow({ l, i, open, onToggle, onMap, onPlan }: {
  l: SanctionedLayout; i: number; open: boolean; onToggle: (i: number) => void; onMap: (i: number) => void;
  onPlan: (docs: PlanDocument[]) => void;
}) {
  // The badge: the property type in its colour; without one, the status in grey. The card, tile and icon follow it.
  const badge = l.ptype ?? l.status ?? null;
  const th = ptypeTheme(l.ptype);
  const area = areaSqm(l);
  const meta = [
    l.plots != null ? `${l.plots} Flats/Apts` : null,
    area != null && area > 0 ? sqm(area) : null,
    l.year_label ? (/^\d{4}$/.test(l.year_label) ? `Sanctioned ${l.year_label}` : l.year_label) : null,
  ].filter(Boolean) as string[];
  const facts = open ? layoutFacts(l) : [];
  const roads = l.roads ?? [];
  // As the web: "Plan PDF", or "Plan file" when none looks like a PDF; several: "Plan PDFs (3)"
  const docs = l.documents ?? [];
  const docsLabel = docs.some((d) => d.pdf) ? 'Plan PDF' : 'Plan file';
  return (
    <View style={[s.layCard, { backgroundColor: th.card, borderColor: th.border }]}>
      <Pressable onPress={() => onToggle(i)} accessibilityState={{ expanded: open }}
        style={({ pressed }) => [s.layHead, pressed && { backgroundColor: 'rgba(20,24,31,0.03)' }]}>
        {/* design: the type's tile (32, radius 9) with the layout icon in the type's colour */}
        <View style={[s.layTile, { backgroundColor: th.bg }]}>
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={th.c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M3 3h18v18H3zM3 10h18M12 10v11" />
          </Svg>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={s.layTitleRow}>
            <Text style={s.layName} numberOfLines={1}>{l.name}</Text>
            {!!badge && <Text style={[s.layStatus, { color: th.c, backgroundColor: th.bg }]}>{badge}</Text>}
          </View>
          {!!l.lp_number && <Text style={s.layLp}>{l.lp_number}</Text>}
          {meta.length > 0 && (
            <View style={s.layMeta}>
              {meta.map((t) => <Text key={t} style={s.layMetaText}>{t}</Text>)}
            </View>
          )}
        </View>
        <ChevronDown size={16} color="#9aa1ab" strokeWidth={2} style={{ marginTop: 2, transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open && (
        <View style={s.layBody}>
          {facts.length > 0 && (
            <View style={s.layFacts}>
              {facts.map((f, j) => (
                <View key={j} style={s.layFact}>
                  <Text style={s.layFactKey}>{f.label}</Text>
                  <Text style={s.layFactValue}>{f.value}</Text>
                </View>
              ))}
            </View>
          )}
          {roads.length > 0 && (
            // design: one line — "Roads", then each road (the side's letter, then the road); wraps only if they don't fit
            <View style={s.layRoads}>
              <Text style={s.layFactKey}>Roads</Text>
              {roads.map((r, j) => (
                <Text key={j} style={s.layRoad}>
                  {!!r.direction && <Text style={s.layRoadDir}>{r.direction.charAt(0).toUpperCase() + ' '}</Text>}
                  <Text style={s.layRoadText}>{r.text}</Text>
                </Text>
              ))}
            </View>
          )}
          <View style={s.layFoot}>
            {l.authority ? <SanctionedBy name={l.authority} /> : <Text style={s.layBy} />}
            {docs.length > 0 && (
              <Pressable onPress={() => onPlan(docs)}
                accessibilityRole="button" accessibilityLabel={`View layout plan${docs.length > 1 ? `s (${docs.length})` : ''}`}
                style={({ pressed }) => [s.layMapBtn, pressed && { backgroundColor: '#eef3fb' }]}>
                <FileIcon />
                <Text style={s.layMapText}>{docs.length > 1 ? `${docsLabel}s (${docs.length})` : docsLabel}</Text>
              </Pressable>
            )}
            {hasOutline(l) && (
              <Pressable onPress={() => onMap(i)} accessibilityRole="button"
                style={({ pressed }) => [s.layMapBtn, pressed && { backgroundColor: '#eef3fb' }]}>
                <MapPin size={13} color={BLUE} strokeWidth={2.2} />
                <Text style={s.layMapText}>View on map</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </View>
  );
});

/** "Could not load …" with Try again (a failed load: no internet or a server error) */
function LoadFailed({ what, onRetry }: { what: string; onRetry?: () => void }) {
  return (
    <View style={{ gap: 8 }}>
      <Note>{`Could not load ${what}. Check your internet and try again.`}</Note>
      {!!onRetry && (
        <Pressable onPress={onRetry} accessibilityRole="button" style={({ pressed }) => [s.layAllBtn, pressed && { backgroundColor: '#eef3fb' }]}>
          <Text style={s.layAllText}>Try again</Text>
        </Pressable>
      )}
    </View>
  );
}

// ── Ready Reckoner Rate ──────────────────────────────────────────────────────────────────────────

type RateTab = 'urban' | 'rural' | 'inf';
/** One rate you can pick for the estimate. `per`: 'm2' (₹/m²), 'ha' (₹/hectare), null when the unit is not known */
export type RateRow = { id: string; tab: RateTab; label: string; sub?: string; value: number; unit: string; per: 'm2' | 'ha' | null };
type RateGroup = { title?: string; rows: RateRow[] };

const unitOf = (unit: unknown): { shown: string; per: 'm2' | 'ha' | null } => {
  const u = String(unit ?? '').trim();
  const l = u.toLowerCase();
  if (/hect|^ha$|^ha\b|h\.?r/.test(l)) return { shown: 'ha', per: 'ha' };
  if (/sq|m²|m2|चौ/.test(l)) return { shown: 'm²', per: 'm2' };
  return { shown: u, per: null };
};

/** The rates of one year as tabs (only tabs with rates), urban grouped by sub-division */
export function rateTabs(data: any): { key: RateTab; label: string; groups: RateGroup[] }[] {
  const urban: RateGroup[] = (data?.urban_rates ?? []).map((r: any, i: number) => ({
    title: r.subdivision ? String(r.subdivision) : undefined,
    rows: ([['Open land', r.open_land], ['Residential', r.residential], ['Office', r.office], ['Shop', r.shop], ['Industrial', r.industrial]] as const)
      .filter(([, v]) => Number(v) > 0)
      .map(([label, v]) => ({ id: `urban:${i}:${label}`, tab: 'urban' as const, label, value: Number(v), unit: 'm²', per: 'm2' as const })),
  })).filter((g: RateGroup) => g.rows.length);
  const rural: RateRow[] = (data?.rural_rates ?? []).filter((r: any) => Number(r.rate) > 0).map((r: any, i: number) => {
    const u = unitOf(r.unit);
    return { id: `rural:${i}`, tab: 'rural', label: String(r.assessment_type ?? 'Rural'), sub: r.assessment_range ? String(r.assessment_range) : undefined, value: Number(r.rate), unit: u.shown, per: u.per };
  });
  const inf: RateRow[] = (data?.inf_rates ?? []).filter((r: any) => Number(r.rate) > 0).map((r: any, i: number) => {
    const u = unitOf(r.unit);
    const sub = [r.subdivision, r.division_no].filter(Boolean).join(' · ');
    return { id: `inf:${i}`, tab: 'inf', label: String(r.location ?? 'Infrastructure'), sub: sub || undefined, value: Number(r.rate), unit: u.shown, per: u.per };
  });
  const tabs: { key: RateTab; label: string; groups: RateGroup[] }[] = [
    { key: 'urban', label: 'Urban', groups: urban },
    { key: 'rural', label: 'Rural', groups: rural.length ? [{ rows: rural }] : [] },
    { key: 'inf', label: 'Infrastructure', groups: inf.length ? [{ rows: inf }] : [] },
  ];
  return tabs.filter((t) => t.groups.length);
}

/** The picked rate (by id), else the first urban rate (Open land), else the first rural / infrastructure one */
export function pickRate(data: any, id: string | null): RateRow | null {
  const all = rateTabs(data).flatMap((t) => t.groups.flatMap((g) => g.rows));
  return (id && all.find((r) => r.id === id)) || all[0] || null;
}

/** Estimate = rate × plot area (m², or hectares for a per-hectare rate); null without an area or a known unit */
export function estimate(row: RateRow | null, areaM2: number | null) {
  if (!row || !areaM2 || !row.per) return null;
  return row.per === 'ha' ? row.value * (areaM2 / 10_000) : row.value * areaM2;
}

/** "₹2,350/m²" */
export const rateText = (r: RateRow) => `₹${inr(r.value)}/${r.unit}`;

const RECENT = 5;

/**
 * Year chips (the last 5, then "Older"), Urban / Rural / Infrastructure tabs, rate rows with a radio
 * (the picked one is used for the estimate), the estimate box and the note.
 */
export function RatesPanel({ years, year, onYear, data, loading, error, picked, onPick, areaM2, onUpgrade, split = false, defer = false, refreshing = false }: {
  years: string[]; year: string; onYear: (y: string) => void;
  data: any; loading: boolean; error?: string;
  picked: string | null; onPick: (id: string) => void; areaM2: number | null; onUpgrade?: () => void;
  /** Popup with a fixed top: the year chips and the Urban / Rural tabs stay put, only the rates below them scroll */
  split?: boolean;
  /** In a Land Insights popup: the rate rows wait until it has risen, then fade in (the rise stays smooth) */
  defer?: boolean;
  /** Another year is loading: the rates shown (the last year's) are dimmed and can't be tapped until it arrives */
  refreshing?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const risen = usePopupRisen();
  const rowsLater = defer && !risen;
  const [olderOpen, setOlderOpen] = useState(false);
  const [tabKey, setTabKey] = useState<RateTab | null>(null);
  const recent = years.slice(0, RECENT);
  const older = years.slice(RECENT);
  const olderOn = older.includes(year);
  const pick = (y: string) => { setOlderOpen(false); if (y !== year) onYear(y); };

  const tabs = data ? rateTabs(data) : [];
  const tab = tabs.find((t) => t.key === tabKey) ?? tabs[0];
  const row = data ? pickRate(data, picked) : null;
  const value = estimate(row, areaM2);
  const villageLevel = !!data && !data.survey_no;

  // design: 28 tall chips ("Older" with a 12 ⌄); the older years are smaller chips (26, 11) in a grey box
  const chip = (label: string, on: boolean, onPress: () => void, chevron?: boolean, small?: boolean) => (
    <Pressable key={label} onPress={onPress} style={[s.chip, chevron && s.chipOlder, small && s.chipSmall, on && s.chipOn]}>
      <Text style={[s.chipText, small && { fontSize: 11 }, on && { color: '#fff' }]}>{label}</Text>
      {chevron && <ChevronDown size={12} color={on ? '#fff' : DARK} strokeWidth={2.4} style={{ transform: [{ rotate: olderOpen ? '180deg' : '0deg' }] }} />}
    </Pressable>
  );

  let body: React.ReactNode;
  // Urban / Rural / Infrastructure: inside the body, or in the fixed top when split
  let tabsNode: React.ReactNode = null;
  if (loading) body = <RatesSkel />;
  else if (error) body = isLockError(error) ? <LockedBox error={error} what="rates" onUpgrade={onUpgrade} /> : <Note>Rate data not available for this location</Note>;
  else if (!tabs.length) body = <Text style={s.noRates}>No rates found for RR {shortYear(year)}</Text>;
  else {
    tabsNode = (
      <View style={s.tabs}>
        {tabs.map((t) => {
          const on = t.key === tab?.key;
          return (
            <Pressable key={t.key} onPress={() => setTabKey(t.key)} style={[s.tab, on && s.tabOn]}>
              <Text style={[s.tabText, on && { color: BLUE }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    );
    body = (
      <View style={{ gap: 10 }}>
        {!split && tabsNode}
        {/* Only village-wide rates get a label; gut-level rates show none (design screenshots) */}
        {villageLevel && <Text style={s.level}>VILLAGE-LEVEL RATES</Text>}
        {tab?.groups.map((g, gi) => (
          <View key={gi} style={{ gap: 6 }}>
            {!!g.title && <Text style={s.groupTitle}>{g.title}</Text>}
            <View style={s.box}>
              {g.rows.map((r, i) => {
                const on = row?.id === r.id;
                return (
                  <Pressable key={r.id} onPress={() => onPick(r.id)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                    style={[s.rateRow, i > 0 && s.rowLine, on && { backgroundColor: '#eef3fb' }]}>
                    <View style={[s.radio, { borderColor: on ? BLUE : '#c3c8d0' }]}>
                      {on && <View style={s.radioDot} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.rateName, on && { color: DARK, fontFamily: fonts.extrabold }]}>{r.label}</Text>
                      {!!r.sub && <Text style={s.rateSub}>{r.sub}</Text>}
                    </View>
                    <Text style={[s.rateValue, on && { color: BLUE }]}>
                      ₹{inr(r.value)}<Text style={s.rateUnit}>/{r.unit}</Text>
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
        {row && value != null && (
          <View style={s.calc}>
            <Calculator size={15} color={BLUE} strokeWidth={2} />
            <Text style={s.calcText} numberOfLines={2}>
              <Text style={{ fontFamily: fonts.bold, color: DARK }}>{row.label} {rateText(row)}</Text>
              {' × '}{row.per === 'ha' ? `${(areaM2! / 10_000).toFixed(2)} ha` : `${inr(areaM2!)} m²`}
            </Text>
            <Text style={s.calcValue}>₹{fmtLakh(value)}</Text>
          </View>
        )}
        <Text style={s.foot}>Govt. Ready Reckoner rate. Market value may differ. Tap a rate to use it for the estimate.</Text>
      </View>
    );
  }

  return (
    <View style={[{ gap: 10 }, split && { flexShrink: 1 }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled contentContainerStyle={{ gap: 6 }} style={{ flexGrow: 0, flexShrink: 0 }}>
        {recent.map((y) => chip(shortYear(y), y === year, () => pick(y)))}
        {older.length > 0 && chip(olderOn ? shortYear(year) : 'Older', olderOn, () => setOlderOpen((o) => !o), true)}
      </ScrollView>
      {olderOpen && (
        <View style={s.olderList}>
          {older.map((y) => chip(shortYear(y), y === year, () => pick(y), false, true))}
        </View>
      )}
      {split ? (
        <>
          <View style={refreshing && s.refreshing} pointerEvents={refreshing ? 'none' : 'auto'}>{tabsNode}</View>
          <ScrollView style={[{ flexShrink: 1 }, refreshing && s.refreshing]} pointerEvents={refreshing ? 'none' : 'auto'}
            contentContainerStyle={{ paddingBottom: 16 + insets.bottom }} keyboardShouldPersistTaps="handled">
            {/* Before the rise ends: light contents (loading, error, no rates) as they are; the rate rows as placeholders */}
            {rowsLater ? (loading || error || !tabs.length ? body : <RatesSkel tabs={false} />) : defer ? <FadeIn>{body}</FadeIn> : body}
          </ScrollView>
        </>
      ) : <View style={refreshing && s.refreshing} pointerEvents={refreshing ? 'none' : 'auto'}>{body}</View>}
    </View>
  );
}

/** Fades its contents in over 0.15 s when it first appears (on the phone's animation thread) */
function FadeIn({ children }: { children: React.ReactNode }) {
  const [o] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(o, { toValue: 1, duration: 150, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [o]);
  return <Animated.View style={{ opacity: o }}>{children}</Animated.View>;
}

// ── Who owns it? ─────────────────────────────────────────────────────────────────────────────────

const SHOWN = 7;
// design3's owners skeleton bars (lighter than the other panels')
const OWN_SKEL = '#eef0f3';
// "+N more owner": the rest are added this many a frame (a loader shows meanwhile), so hundreds of owners
// don't freeze the screen while they are drawn
const BATCH = 40;

/** Owners table (Owner name · Area · Hissa · Khata); first 7 (user's choice), then "+N more owner" */
/** `onLocked`: the server answered that the plan doesn't include owners (the card then shows Locked · BASIC) */
/** `bare` (design3 popup): no "N owners" line of its own (the popup's header shows it), the table straight away */
export function OwnersList({ info, onUpgrade, onLocked, bare = false }: {
  info: ParcelInfo | null; onUpgrade?: () => void; onLocked?: () => void; bare?: boolean;
}) {
  const key = ownersKey(info);
  const { data, error, loading } = useCachedRequest<any>(key, () => fetchOwners(info!));
  // How many rows are drawn, and how many are wanted (all of them after "+N more owner")
  const [count, setCount] = useState(SHOWN);
  const [target, setTarget] = useState(SHOWN);
  const growing = count < target;
  useEffect(() => {
    if (!growing) return;
    const f = requestAnimationFrame(() => setCount((c) => Math.min(target, c + BATCH)));
    return () => cancelAnimationFrame(f);
  }, [growing, count, target]);
  const locked = !!error && isLockError(error);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (locked) onLocked?.(); }, [locked]);
  if (!key) return <Note>No data available</Note>;
  if (loading) return bare ? <OwnersSkel /> : <View><HeadSkel a={[84, 0.1]} /><View style={s.ownBody}><OwnersSkel /></View></View>;
  if (error) return isLockError(error) ? <LockedBox error={error} what="owner info" onUpgrade={onUpgrade} /> : <Note>No owner records found</Note>;
  const owners: any[] = (data?.owners ?? []).filter((o: any) => o.owner_name !== 'No Owner');
  if (!owners.length) return <Note>No owner records found</Note>;
  const list = owners.slice(0, count);
  const more = owners.length - SHOWN;
  const all = !growing && count >= owners.length;
  // design: "3 owners" over a divider, then the list
  return (
    <View>
    {!bare && <View style={s.ownHead}><Text style={s.ownHeadText}>{owners.length} owner{owners.length > 1 ? 's' : ''}</Text></View>}
    <View style={[!bare && s.ownBody, { gap: 8 }]}>
      {/* design3: a table — Owner name · Area (ha) · Hissa · Khata, one line an owner */}
      <View style={s.ownTable}>
        <OwnersHead />
        {list.map((o, i) => {
          const area = o.area != null && o.area !== '' && !isNaN(Number(o.area)) ? Number(o.area).toFixed(2) : '—';
          return (
            <View key={i} style={[s.ownRow, s.ownLine]}>
              <Text style={[s.ownName, s.ownNameCell]}>{o.owner_name}</Text>
              <Text style={[s.ownAreaText, s.ownArea]} numberOfLines={1}>{area}</Text>
              <Text style={[s.ownTd, s.ownCell]} numberOfLines={1}>{o.hissa || '—'}</Text>
              <Text style={[s.ownTd, s.ownCell]} numberOfLines={1}>{o.khata_no || '—'}</Text>
            </View>
          );
        })}
        {/* Adding the rest: skeleton rows (as the table's loading rows) under the drawn ones until every owner is in */}
        {growing && [0.1, 0.2, 0.3].slice(0, Math.min(3, owners.length - count)).map((d, i) => (
          <View key={`sk${i}`} style={[s.ownRow, s.ownLine]} accessibilityRole="progressbar" accessibilityLabel={i ? undefined : 'Loading owners'}>
            <View style={s.ownNameCell}><Skel w={i === 1 ? '72%' : '82%'} h={10} r={7} d={d} style={{ backgroundColor: OWN_SKEL }} /></View>
            <Skel h={10} r={5} d={d + 0.1} style={[s.ownArea, { backgroundColor: OWN_SKEL }]} />
            <Skel h={10} r={5} d={d + 0.2} style={[s.ownCell, { backgroundColor: OWN_SKEL }]} />
            <Skel h={10} r={5} d={d} style={[s.ownCell, { backgroundColor: OWN_SKEL }]} />
          </View>
        ))}
      </View>
      {more > 0 && (growing ? null : (
        <Pressable hitSlop={6} style={{ alignSelf: 'center' }}
          onPress={() => { if (all) { setTarget(SHOWN); setCount(SHOWN); } else setTarget(owners.length); }}>
          <Text style={s.more}>{all ? 'Show less' : `+${more} more owner`}</Text>
        </Pressable>
      ))}
    </View>
    </View>
  );
}

const s = StyleSheet.create({
  muted: { fontSize: 12, color: MUTED, fontFamily: fonts.regular },
  locked: { alignItems: 'center', gap: 4, paddingVertical: 14, borderRadius: 10, backgroundColor: '#f7f9fc' },
  lockedTitle: { fontSize: 14, fontFamily: fonts.bold, color: DARK, marginTop: 2 },
  upgradeBtn: { marginTop: 8, backgroundColor: '#e3262d', borderRadius: 10, paddingHorizontal: 22, paddingVertical: 8 },
  upgradeText: { fontSize: 13, fontFamily: fonts.bold, color: '#fff' },
  box: { borderWidth: 1, borderColor: LINE, borderRadius: 10, overflow: 'hidden', backgroundColor: '#fff' },
  rowLine: { borderTopWidth: 1, borderTopColor: LINE },
  clear: { fontSize: 12, fontFamily: fonts.regular, color: MUTED },
  headSkel: { height: 23, flexDirection: 'row', alignItems: 'center', gap: 8 },
  skRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 9 },
  // Restrictions
  riskHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 9 },
  riskName: { flex: 1, fontSize: 13, fontFamily: fonts.bold, color: DARK },
  count: {
    minWidth: 20, textAlign: 'center', fontSize: 11, fontFamily: fonts.extrabold, color: '#e81515', backgroundColor: '#fdeaea',
    paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, overflow: 'hidden',
  },
  fields: { paddingHorizontal: 10, paddingBottom: 10, gap: 4 },
  field: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  fieldKey: { fontSize: 12, fontFamily: fonts.regular, color: MUTED },
  fieldValue: { flexShrink: 1, textAlign: 'right', fontSize: 12, fontFamily: fonts.bold, color: DARK },
  waterBody: { fontSize: 12, fontFamily: fonts.bold, color: DARK },
  // Electric lines' safety note under its rows (web: 11px, muted)
  riskNote: { marginTop: 4, fontSize: 11, lineHeight: 16, fontFamily: fonts.regular, color: MUTED },
  // Sanctioned layouts (design secPop "layout")
  layHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 10 },
  // tt.html: each layout its own card, 1 px border and background in the type's tint, radius 12, 8 apart
  layCard: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  layTile: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  // "Showing 20 of 24" 11 SemiBold #4a5260; "Load 4 more layouts" 40 tall, dashed #cfdcf0, radius 12, 13 Bold blue
  layCount: { fontSize: 11, fontFamily: fonts.semibold, color: '#4a5260' },
  layMoreBtn: {
    height: 40, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#cfdcf0', backgroundColor: '#fff',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6,
  },
  layMoreText: { fontSize: 13, fontFamily: fonts.bold, color: BLUE },
  layTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  layName: { flexShrink: 1, fontSize: 13, fontFamily: fonts.bold, color: DARK },
  layStatus: { fontSize: 10, fontFamily: fonts.extrabold, letterSpacing: 0.3, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5, overflow: 'hidden' },
  layLp: { fontSize: 11, color: MUTED, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  layMeta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 4 },
  layMetaText: { fontSize: 11, fontFamily: fonts.regular, color: '#4a5260' },
  layBody: { paddingHorizontal: 10, paddingBottom: 10, gap: 8 },
  layFacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  layFact: { flexBasis: '45%', flexGrow: 1, maxWidth: '49%', backgroundColor: '#f4f7fb', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
  layFactKey: { fontSize: 11, fontFamily: fonts.bold, color: '#4a5260' },
  layFactValue: { fontSize: 12, fontFamily: fonts.extrabold, color: DARK },
  // design Roads strip: "Roads" then each road, direction Bold #4a5260, road ExtraBold #14181f
  // design: one row, wrapping, 4 / 12 apart, on #f4f7fb (radius 8, padding 6 / 8)
  layRoads: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4, backgroundColor: '#f4f7fb', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
  layRoad: { fontSize: 12 },
  layRoadDir: { fontFamily: fonts.bold, color: '#4a5260' },
  layRoadText: { fontFamily: fonts.extrabold, color: DARK },
  layFoot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 6 },
  layBy: { flex: 1, minWidth: 0, fontSize: 11, fontFamily: fonts.regular, color: MUTED },
  layByAuth: { fontFamily: fonts.bold, color: '#4a5260' },
  layMapBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff' },
  layMapText: { fontSize: 12, fontFamily: fonts.bold, color: BLUE },
  layAllBtn: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  layAllText: { fontSize: 13, fontFamily: fonts.bold, color: BLUE },
  laySource: { fontSize: 11, fontFamily: fonts.regular, color: '#4a5260' },
  // Advantages (design secPop "plus")
  plusHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 9, backgroundColor: '#fff' },
  plusName: { fontSize: 13, fontFamily: fonts.bold, color: DARK },
  plusGain: { fontSize: 11, fontFamily: fonts.bold, color: '#0f766e' },
  plusFields: { paddingHorizontal: 10, paddingBottom: 10, gap: 4 },
  plusFoot: { fontSize: 11, fontFamily: fonts.regular, color: MUTED },
  // Rates
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 999,
    borderWidth: 1, borderColor: BORDER, backgroundColor: '#fff',
  },
  chipOlder: { gap: 2, paddingLeft: 10, paddingRight: 8 },
  chipSmall: { height: 26, paddingHorizontal: 9 },
  chipOn: { backgroundColor: BLUE, borderColor: BLUE },
  chipText: { fontSize: 12, fontFamily: fonts.bold, color: DARK },
  olderList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 8, borderRadius: 10, backgroundColor: '#f5f7fb' },
  tabs: { flexDirection: 'row', backgroundColor: '#f1f3f6', borderRadius: 10, padding: 3 },
  tab: { flex: 1, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  tabOn: { backgroundColor: '#fff', boxShadow: '0px 1px 3px rgba(20,24,40,0.15)' },
  tabText: { fontSize: 12, fontFamily: fonts.bold, color: '#4a5260' },
  level: {
    alignSelf: 'flex-start', fontSize: 9, fontFamily: fonts.extrabold, color: '#9a5b00', backgroundColor: '#fff4e0',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden', letterSpacing: 0.4,
  },
  groupTitle: { fontSize: 11, fontFamily: fonts.regular, color: '#9aa1ab' },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 9 },
  radio: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: BLUE },
  rateName: { fontSize: 13, fontFamily: fonts.semibold, color: DARK },
  rateSub: { fontSize: 11, fontFamily: fonts.regular, color: MUTED, marginTop: 1 },
  rateValue: { fontSize: 13, fontFamily: fonts.extrabold, color: DARK },
  rateUnit: { fontSize: 11, fontFamily: fonts.semibold, color: MUTED },
  calc: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10,
    backgroundColor: '#eef3fb',
  },
  calcText: { flex: 1, fontSize: 12, fontFamily: fonts.regular, color: DARK },
  calcValue: { fontSize: 13, fontFamily: fonts.extrabold, color: BLUE },
  noRates: { paddingVertical: 14, textAlign: 'center', fontSize: 12, fontFamily: fonts.regular, color: '#9aa1ab' },
  foot: { fontSize: 11, lineHeight: 16, fontFamily: fonts.regular, color: '#9aa1ab' },
  // Owners
  ownHead: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  ownHeadText: { fontSize: 17, fontFamily: fonts.extrabold, color: DARK },
  ownBody: { borderTopWidth: 1, borderTopColor: '#f1f3f6', paddingTop: 12 },
  more: { fontSize: 12, fontFamily: fonts.bold, color: BLUE },
  // Rates of the last year, shown while another loads
  refreshing: { opacity: 0.45 },
  // design3 owners table: #e3e8ef border, 12 corners; columns name (rest) · 54 · 42 · 42, 6 apart, 10 in from the sides
  ownTable: { borderWidth: 1, borderColor: '#e3e8ef', borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  ownHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 32, backgroundColor: '#eef3fb' },
  ownTh: { fontSize: 11, fontFamily: fonts.bold, color: '#3b4a60' },
  ownRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, minHeight: 42, backgroundColor: '#fff' },
  ownLine: { borderTopWidth: 1, borderTopColor: LINE },
  ownNameCell: { flex: 1, minWidth: 0 },
  ownArea: { width: 54 },
  ownCell: { width: 42 },
  ownName: { paddingVertical: 5, fontSize: 12, lineHeight: 16, fontFamily: fonts.bold, color: DARK },
  ownAreaText: { textAlign: 'center', fontSize: 13, fontFamily: fonts.extrabold, color: BLUE },
  ownTd: { textAlign: 'center', fontSize: 13, fontFamily: fonts.semibold, color: DARK },
});
