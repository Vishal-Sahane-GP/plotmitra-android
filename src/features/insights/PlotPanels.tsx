import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Calculator, ChevronDown, Lock } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import { isLockError } from '@/lib/planRequest';
import { useCachedRequest } from '@/lib/useCachedRequest';
import { fetchOwners, ownersKey, type ParcelInfo } from './requests';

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

function Loading({ text }: { text: string }) {
  return (
    <View style={s.loading}>
      <ActivityIndicator size="small" color={BLUE} />
      <Text style={s.muted}>{text}</Text>
    </View>
  );
}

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

// ── Any restrictions? ────────────────────────────────────────────────────────────────────────────

/** The backend's water body layer (spatial.py: "Water Body"). Opened, it shows only WATER_BODY_TEXT instead of
 *  its details (user's choice, 2026-12-15); its name, count and ⌄ stay like any other layer. */
export const isWaterBody = (layer: unknown) => String(layer ?? '').trim().toLowerCase() === 'water body';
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
  if (loading) return <Loading text="Checking restriction layers…" />;
  if (error) return isLockError(error) ? <LockedBox error={error} what="restrictions" onUpgrade={onUpgrade} /> : <Note>Could not load restrictions</Note>;
  if (!data) return <Note>No data available</Note>;
  const results: any[] = data.results ?? [];
  if (!data.layers_matched || !results.length) {
    return <Text style={[s.clear]}>No restrictions found · {data.layers_checked} layers checked</Text>;
  }
  return (
    <View style={s.box}>
      {results.map((r, i) => {
        const open = openIdx === i;
        return (
          <View key={i} style={i > 0 && s.rowLine}>
            <Pressable onPress={() => setOpenIdx(open ? null : i)} style={({ pressed }) => [s.riskHead, pressed && { backgroundColor: '#f7f9fc' }]}>
              <Text style={s.riskName} numberOfLines={2}>{r.layer}</Text>
              <Text style={s.count}>{r.count}</Text>
              <ChevronDown size={16} color="#9aa1ab" strokeWidth={2.2} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
            </Pressable>
            {open && isWaterBody(r.layer) && (
              <View style={s.fields}><Text style={s.waterBody}>{WATER_BODY_TEXT}</Text></View>
            )}
            {open && !isWaterBody(r.layer) && (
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
export function RatesPanel({ years, year, onYear, data, loading, error, picked, onPick, areaM2, onUpgrade }: {
  years: string[]; year: string; onYear: (y: string) => void;
  data: any; loading: boolean; error?: string;
  picked: string | null; onPick: (id: string) => void; areaM2: number | null; onUpgrade?: () => void;
}) {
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

  const chip = (label: string, on: boolean, onPress: () => void, chevron?: boolean) => (
    <Pressable key={label} onPress={onPress} style={[s.chip, on && s.chipOn]}>
      <Text style={[s.chipText, on && { color: '#fff' }]}>{label}</Text>
      {chevron && <ChevronDown size={13} color={on ? '#fff' : DARK} strokeWidth={2.4} style={{ transform: [{ rotate: olderOpen ? '180deg' : '0deg' }] }} />}
    </Pressable>
  );

  let body: React.ReactNode;
  if (loading) body = <Loading text="Fetching rates…" />;
  else if (error) body = isLockError(error) ? <LockedBox error={error} what="rates" onUpgrade={onUpgrade} /> : <Note>Rate data not available for this location</Note>;
  else if (!tabs.length) body = <Note>{`No rates found for ${shortYear(year)}`}</Note>;
  else {
    body = (
      <View style={{ gap: 10 }}>
        {tabs.length > 0 && (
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
        )}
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
            <Calculator size={16} color={BLUE} strokeWidth={2} />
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
    <View style={{ gap: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled contentContainerStyle={{ gap: 8 }}>
        {recent.map((y) => chip(shortYear(y), y === year, () => pick(y)))}
        {older.length > 0 && chip(olderOn ? shortYear(year) : 'Older', olderOn, () => setOlderOpen((o) => !o), true)}
      </ScrollView>
      {olderOpen && (
        <View style={s.olderList}>
          {older.map((y) => chip(shortYear(y), y === year, () => pick(y)))}
        </View>
      )}
      {body}
    </View>
  );
}

// ── Who owns it? ─────────────────────────────────────────────────────────────────────────────────

const SHOWN = 3;

/** Numbered owners with "0.21 ha · Hissa 1/A · Khata 412" tags; first 3, then "+N more owner" */
/** `onLocked`: the server answered that the plan doesn't include owners (the card then shows Locked · BASIC) */
export function OwnersList({ info, onUpgrade, onLocked }: { info: ParcelInfo | null; onUpgrade?: () => void; onLocked?: () => void }) {
  const key = ownersKey(info);
  const { data, error, loading } = useCachedRequest<any>(key, () => fetchOwners(info!));
  const [all, setAll] = useState(false);
  const locked = !!error && isLockError(error);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (locked) onLocked?.(); }, [locked]);
  if (!key) return <Note>No data available</Note>;
  if (loading) return <Loading text="Fetching land records…" />;
  if (error) return isLockError(error) ? <LockedBox error={error} what="owner info" onUpgrade={onUpgrade} /> : <Note>No owner records found</Note>;
  const owners: any[] = (data?.owners ?? []).filter((o: any) => o.owner_name !== 'No Owner');
  if (!owners.length) return <Note>No owner records found</Note>;
  const list = all ? owners : owners.slice(0, SHOWN);
  const more = owners.length - SHOWN;
  return (
    <View style={{ gap: 8 }}>
      <View style={s.box}>
        {list.map((o, i) => {
          const tags = [
            o.area != null && o.area !== '' ? `${Number(o.area).toFixed(2)} ha` : null,
            o.hissa ? `Hissa ${o.hissa}` : null,
            o.khata_no ? `Khata ${o.khata_no}` : null,
          ].filter(Boolean) as string[];
          return (
            <View key={i} style={[s.owner, i > 0 && s.rowLine]}>
              <View style={s.ownerNum}><Text style={s.ownerNumText}>{i + 1}</Text></View>
              <View style={{ flex: 1, gap: 5 }}>
                <Text style={s.ownerName}>{o.owner_name}</Text>
                {tags.length > 0 && (
                  <View style={s.tags}>{tags.map((t) => <Text key={t} style={s.tag}>{t}</Text>)}</View>
                )}
              </View>
            </View>
          );
        })}
      </View>
      {more > 0 && (
        <Pressable onPress={() => setAll((v) => !v)} hitSlop={6} style={{ alignSelf: 'center' }}>
          <Text style={s.more}>{all ? 'Show less' : `+${more} more owner${more > 1 ? 's' : ''}`}</Text>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14 },
  muted: { fontSize: 12, color: MUTED, fontFamily: fonts.regular },
  locked: { alignItems: 'center', gap: 4, paddingVertical: 14, borderRadius: 10, backgroundColor: '#f7f9fc' },
  lockedTitle: { fontSize: 14, fontFamily: fonts.bold, color: DARK, marginTop: 2 },
  upgradeBtn: { marginTop: 8, backgroundColor: '#e3262d', borderRadius: 10, paddingHorizontal: 22, paddingVertical: 8 },
  upgradeText: { fontSize: 13, fontFamily: fonts.bold, color: '#fff' },
  box: { borderWidth: 1, borderColor: BORDER, borderRadius: 10, overflow: 'hidden', backgroundColor: '#fff' },
  rowLine: { borderTopWidth: 1, borderTopColor: LINE },
  clear: { fontSize: 12, fontFamily: fonts.semibold, color: '#1b7a3a', textAlign: 'center', paddingVertical: 10 },
  // Restrictions
  riskHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12 },
  riskName: { flex: 1, fontSize: 14, fontFamily: fonts.bold, color: DARK },
  count: {
    minWidth: 20, textAlign: 'center', fontSize: 11, fontFamily: fonts.bold, color: '#c01010', backgroundColor: '#fdeaea',
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10, overflow: 'hidden',
  },
  fields: { paddingHorizontal: 12, paddingBottom: 12, gap: 6 },
  field: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  fieldKey: { fontSize: 12, fontFamily: fonts.regular, color: MUTED },
  fieldValue: { flexShrink: 1, textAlign: 'right', fontSize: 12, fontFamily: fonts.bold, color: DARK },
  waterBody: { fontSize: 12, fontFamily: fonts.bold, color: DARK },
  // Rates
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, paddingHorizontal: 14, borderRadius: 999,
    borderWidth: 1, borderColor: BORDER, backgroundColor: '#fff',
  },
  chipOn: { backgroundColor: BLUE, borderColor: BLUE },
  chipText: { fontSize: 12, fontFamily: fonts.bold, color: DARK },
  olderList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabs: { flexDirection: 'row', backgroundColor: '#f1f3f6', borderRadius: 10, padding: 3 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8 },
  tabOn: {
    backgroundColor: '#fff', elevation: 2,
    shadowColor: '#141828', shadowOpacity: 0.15, shadowRadius: 3, shadowOffset: { width: 0, height: 1 },
  },
  tabText: { fontSize: 12, fontFamily: fonts.semibold, color: '#4a5260' },
  level: {
    alignSelf: 'flex-start', fontSize: 9, fontFamily: fonts.extrabold, color: '#9a5b00', backgroundColor: '#fff4e0',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden', letterSpacing: 0.4,
  },
  groupTitle: { fontSize: 11, fontFamily: fonts.regular, color: '#9aa1ab' },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11 },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BLUE },
  rateName: { fontSize: 13, fontFamily: fonts.semibold, color: DARK },
  rateSub: { fontSize: 11, fontFamily: fonts.regular, color: MUTED, marginTop: 1 },
  rateValue: { fontSize: 13, fontFamily: fonts.extrabold, color: DARK },
  rateUnit: { fontSize: 10, fontFamily: fonts.regular, color: MUTED },
  calc: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10,
    backgroundColor: '#eef3fb', borderWidth: 1, borderColor: '#d6e2f3',
  },
  calcText: { flex: 1, fontSize: 12, fontFamily: fonts.regular, color: '#4a5260' },
  calcValue: { fontSize: 14, fontFamily: fonts.extrabold, color: BLUE },
  foot: { fontSize: 11, lineHeight: 16, fontFamily: fonts.regular, color: '#9aa1ab' },
  // Owners
  owner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  ownerNum: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eef3fb', marginTop: 1 },
  ownerNumText: { fontSize: 11, fontFamily: fonts.bold, color: BLUE },
  ownerName: { fontSize: 14, fontFamily: fonts.semibold, color: DARK },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: {
    fontSize: 11, fontFamily: fonts.semibold, color: '#4a5260', backgroundColor: '#f1f3f6',
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, overflow: 'hidden',
  },
  more: { fontSize: 12, fontFamily: fonts.bold, color: BLUE },
});
