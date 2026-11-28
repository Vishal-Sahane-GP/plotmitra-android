import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import { C, Card, LockCard, SectionLabel, StateText } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { isLockError } from '@/lib/planRequest';
import { useCachedRequest } from '@/lib/useCachedRequest';
import {
  fetchOwners, fetchRates, fetchRisks, fetchZone, financialYears, normalCase, ownersKey, ratesKey, risksKey,
  zoneKey, zoneSwatch, type Geometry, type ParcelInfo,
} from './requests';

const trialEnded = 'Your free trial has ended';

// ── Zoning ────────────────────────────────────────────────────────────────
export function useZone(geometry: Geometry | null, enabled = true) {
  return useCachedRequest<any>(enabled ? zoneKey(geometry) : null, () => fetchZone(geometry!));
}

export function ZonePanel({ geometry, onUpgrade }: { geometry: Geometry | null; onUpgrade?: () => void }) {
  const { data, error, loading } = useZone(geometry);
  if (error) {
    if (isLockError(error)) {
      return <LockCard title={error === 'FREE_TRIAL_EXPIRED' ? trialEnded : 'Zone info is locked'}
        text="See the DP zone, regional plan and DP road for every gut." onUpgrade={onUpgrade} />;
    }
    return <StateText>Couldn't check zoning for this plot. Try again later.</StateText>;
  }
  if (loading || !data) return <StateText>Checking zone…</StateText>;

  const dpZone = data.landuse?.zone;
  const rows: { label: string; value: string }[] = [];
  if (data.rp?.zone) rows.push({ label: 'Regional Plan', value: normalCase(data.rp.zone) });
  if (data.dproads?.zone) rows.push({ label: 'DP road', value: normalCase(data.dproads.zone) });
  if (!dpZone && rows.length === 0) return <StateText>No DP or RP zoning found at this location.</StateText>;

  return (
    <Card style={{ padding: 0 }}>
      {dpZone && (
        <View style={s.zoneTop}>
          <View style={[s.swatch, { backgroundColor: zoneSwatch(dpZone) }]} />
          <View style={{ flex: 1 }}>
            <Text style={s.small}>Development Plan zone</Text>
            <Text style={s.big}>{normalCase(dpZone)}</Text>
          </View>
        </View>
      )}
      {rows.map((r) => (
        <View key={r.label} style={s.row}>
          <Text style={s.rowLabel}>{r.label}</Text>
          <Text style={s.rowValue}>{r.value}</Text>
        </View>
      ))}
    </Card>
  );
}

// ── Owners (7/12) ─────────────────────────────────────────────────────────
export function OwnersPanel({ info, onUpgrade }: { info: ParcelInfo | null; onUpgrade?: () => void }) {
  const { data, error, loading } = useCachedRequest<any>(ownersKey(info), () => fetchOwners(info!));
  if (!ownersKey(info)) return <StateText>No plot found at this point.</StateText>;
  if (loading) return <StateText>Fetching land records…</StateText>;
  if (error) {
    if (isLockError(error)) {
      return <LockCard title={error === 'FREE_TRIAL_EXPIRED' ? trialEnded : 'Owner records are on Basic'}
        text="See 7/12 owner names, hissa and share area for every gut." onUpgrade={onUpgrade} />;
    }
    return <StateText>Owner records aren't available for this plot.</StateText>;
  }
  if (!data) return <StateText>No data available</StateText>;
  const owners = (data.owners ?? []).filter((o: any) => o.owner_name !== 'No Owner');
  if (owners.length === 0) return <StateText>No owner records found</StateText>;
  const village = info?.villageEn || data.village || info?.village;
  const has = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '';

  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>Land owners ({owners.length})</SectionLabel>
      {owners.map((o: any, i: number) => (
        <Card key={i} style={s.ownerCard}>
          <View style={s.ownerNum}><Text style={s.ownerNumText}>{i + 1}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.ownerName}>{o.owner_name}</Text>
            {(has(o.area) || has(o.hissa)) && (
              <View style={s.tags}>
                {has(o.area) && <Text style={[s.tag, s.tagBlue]}>{Number(o.area).toFixed(2)} Ha</Text>}
                {has(o.hissa) && <Text style={[s.tag, s.tagRed]}>हिस्सा {o.hissa}</Text>}
              </View>
            )}
          </View>
        </Card>
      ))}
      <Text style={s.foot}>Source: 7/12 extract{village ? ` · Village ${village}` : ''}</Text>
    </View>
  );
}

// ── Ready reckoner rates ──────────────────────────────────────────────────
const unitLabel = (unit: unknown) => {
  const u = unit == null ? '' : String(unit).trim();
  if (!u) return null;
  if (u.includes('चौ')) return '/ m²';
  if (u.includes('हे')) return '/ ha';
  return `/ ${u}`;
};
const shortYear = (y: string) => y.replace(/^(\d{4})-\d{2}(\d{2})$/, '$1–$2');
const URBAN_TYPES: [string, string][] = [
  ['open_land', 'Open Land'], ['residential', 'Residential'], ['office', 'Office'], ['shop', 'Shop'], ['industrial', 'Industrial'],
];

function RateRow({ label, value, unit }: { label: string; value: number; unit?: string }) {
  if (!(value > 0)) return null;
  const u = unitLabel(unit);
  return (
    <View style={s.rateRow}>
      <Text style={s.rateLabel}>{label}</Text>
      <Text style={s.rateValue}>₹{value.toLocaleString('en-IN')}{u ? <Text style={s.rateUnit}> {u}</Text> : null}</Text>
    </View>
  );
}

function RateGroup({ name, sub, children }: { name?: string; sub?: string; children: React.ReactNode }) {
  return (
    <Card style={{ padding: 16 }}>
      {!!name && <Text style={s.groupName}>{name}</Text>}
      {!!sub && <Text style={s.groupSub}>{sub}</Text>}
      <View style={{ marginTop: 10, gap: 8 }}>{children}</View>
    </Card>
  );
}

export function RatesPanel({ info, onUpgrade }: { info: ParcelInfo | null; onUpgrade?: () => void }) {
  const years = financialYears();
  const [year, setYear] = useState(years[0]);
  const [picker, setPicker] = useState(false);
  const key = ratesKey(info, year);
  const { data, error, loading } = useCachedRequest<any>(key, () => fetchRates(info!, year));

  let body: React.ReactNode;
  if (!key) body = <StateText>No plot found at this point.</StateText>;
  else if (isLockError(error)) {
    body = <LockCard title={error === 'FREE_TRIAL_EXPIRED' ? trialEnded : 'Ready reckoner rates are locked'}
      text="See government ready reckoner rates for every gut, by year." onUpgrade={onUpgrade} />;
  } else if (error) body = <StateText>No rates found for this location</StateText>;
  else if (loading || !data) body = <StateText>Fetching rates…</StateText>;
  else {
    const urban = data.urban_rates ?? [];
    const rural = data.rural_rates ?? [];
    const inf = data.inf_rates ?? [];
    body = !urban.length && !rural.length && !inf.length ? <StateText>No rates found for this location</StateText> : (
      <>
        {urban.map((r: any, i: number) => (
          <RateGroup key={`u${i}`} name={r.subdivision}>
            {URBAN_TYPES.map(([k, l]) => <RateRow key={k} label={l} value={r[k]} unit={r.unit} />)}
          </RateGroup>
        ))}
        {rural.map((r: any, i: number) => (
          <RateGroup key={`r${i}`} name={r.assessment_type}>
            <RateRow label={r.assessment_range || 'Rate'} value={r.rate} unit={r.unit} />
          </RateGroup>
        ))}
        {inf.map((r: any, i: number) => (
          <RateGroup key={`i${i}`} name={r.location} sub={[r.subdivision, r.division_no].filter(Boolean).join(' · ')}>
            <RateRow label="Rate" value={r.rate} unit={r.unit} />
          </RateGroup>
        ))}
        <Text style={s.foot}>Government valuation for stamp duty — not a market price.</Text>
      </>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <Card style={{ padding: 16 }}>
        <View style={s.rateTop}>
          <SectionLabel style={{ flex: 1 }}>Ready reckoner rate · {shortYear(year)}</SectionLabel>
          <Pressable onPress={() => setPicker(true)} style={s.yearBtn}>
            <Text style={s.yearText}>{year}</Text>
            <ChevronDown size={14} color={C.blue} />
          </Pressable>
        </View>
        {data && !loading && !error && (
          <View style={s.rateMeta}>
            <Text style={s.metaText}>
              {data.survey_no ? `Gut ${data.survey_no}` : ''}{data.survey_no && data.village_matched ? ' · ' : ''}{data.village_matched}
            </Text>
            {!data.survey_no && <Text style={s.villageLevel}>Village-level rates</Text>}
          </View>
        )}
      </Card>
      {body}

      <Modal visible={picker} transparent animationType="fade" onRequestClose={() => setPicker(false)}>
        <Pressable style={s.pickerBackdrop} onPress={() => setPicker(false)}>
          <View style={s.picker}>
            <ScrollView>
              {years.map((y) => (
                <Pressable key={y} onPress={() => { setYear(y); setPicker(false); }}
                  style={[s.pickerRow, y === year && { backgroundColor: '#eaf0fa' }]}>
                  <Text style={[s.pickerText, y === year && { color: C.blue }]}>{y}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

// ── Risks (affected layers) ───────────────────────────────────────────────
const featureRows = (f: Record<string, unknown>) => Object.entries(f)
  .filter(([, v]) => v !== null && v !== undefined && v !== '')
  .filter(([k], i, arr) => arr.findIndex(([k2]) => k2.toLowerCase() === k.toLowerCase()) === i);

function RiskCard({ result }: { result: any }) {
  const [open, setOpen] = useState(false);
  const features = result.features ?? [];
  const count = typeof result.count === 'number' ? result.count : features.length;
  return (
    <Card style={{ paddingVertical: 12, paddingHorizontal: 14 }}>
      <Pressable onPress={() => setOpen(!open)} style={s.riskHead}>
        <View style={[s.dot, { backgroundColor: result.severity === 'high' ? C.red : '#f59e0b' }]} />
        <View style={{ flex: 1 }}>
          <Text style={s.riskName}>{result.layer}</Text>
          <Text style={s.riskCount}>{count} {count === 1 ? 'feature' : 'features'}</Text>
        </View>
        <ChevronDown size={16} color={C.faint} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open && features.length > 0 && (
        <View style={s.riskBody}>
          {features.map((f: any, j: number) => (
            <View key={j} style={j > 0 ? s.featSep : undefined}>
              {featureRows(f).map(([k, v]) => (
                <View key={k} style={s.featRow}>
                  <Text style={s.featKey}>{k.replace(/_/g, ' ')}</Text>
                  <Text style={s.featVal}>{String(v)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

export function RisksPanel({ geometry, onUpgrade }: { geometry: Geometry | null; onUpgrade?: () => void }) {
  const { data, error, loading } = useCachedRequest<any>(risksKey(geometry), () => fetchRisks(geometry!));
  if (loading) return <StateText>Checking affected layers…</StateText>;
  if (error) {
    if (isLockError(error)) {
      return <LockCard title={error === 'FREE_TRIAL_EXPIRED' ? trialEnded : 'Restriction check is on Pro'}
        text="Flood lines, TOD zones, waterbody buffers and NOC triggers — before you quote a client." onUpgrade={onUpgrade} />;
    }
    return <StateText>Could not load layers. Try again later.</StateText>;
  }
  if (!data) return <StateText>No data available</StateText>;
  const results = data.results ?? [];
  if (data.layers_matched === 0 || results.length === 0) {
    return (
      <Card style={{ alignItems: 'center', gap: 8, padding: 20 }}>
        <View style={s.okIcon}><Check size={18} color={C.green} strokeWidth={2.6} /></View>
        <Text style={s.big}>No restrictions found</Text>
      </Card>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{results.length} {results.length === 1 ? 'layer affects' : 'layers affect'} this plot</SectionLabel>
      {results.map((r: any, i: number) => <RiskCard key={i} result={r} />)}
    </View>
  );
}

const s = StyleSheet.create({
  zoneTop: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: C.line },
  swatch: { width: 36, height: 36, borderRadius: 9 },
  small: { fontSize: 11, fontFamily: fonts.semibold, color: C.faint },
  big: { fontSize: 15, fontFamily: fonts.bold, color: C.dark },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line },
  rowLabel: { fontSize: 13, fontFamily: fonts.regular, color: C.faint },
  rowValue: { flex: 1, fontSize: 13, fontFamily: fonts.bold, color: C.dark, textAlign: 'right' },
  ownerCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ownerNum: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#eaf0fa', alignItems: 'center', justifyContent: 'center' },
  ownerNumText: { fontSize: 12, fontFamily: fonts.bold, color: C.blue },
  ownerName: { fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  tag: { fontSize: 11, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden', fontFamily: fonts.bold },
  tagBlue: { backgroundColor: '#eaf0fa', color: C.blue },
  tagRed: { backgroundColor: '#fdecec', color: '#b3161c' },
  foot: { fontSize: 11, color: C.faint, fontFamily: fonts.regular, paddingHorizontal: 4 },
  rateRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  rateLabel: { flex: 1, fontSize: 13, color: C.muted, fontFamily: fonts.regular },
  rateValue: { fontSize: 15, fontFamily: fonts.extrabold, color: C.dark },
  rateUnit: { fontSize: 12, fontFamily: fonts.semibold, color: C.muted },
  groupName: { fontSize: 13, fontFamily: fonts.semibold, color: C.dark },
  groupSub: { fontSize: 12, color: C.faint, fontFamily: fonts.regular },
  rateTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  yearBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: '#d9dde3' },
  yearText: { fontSize: 13, fontFamily: fonts.bold, color: C.blue },
  rateMeta: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  metaText: { fontSize: 12, color: C.muted, fontFamily: fonts.regular },
  villageLevel: { fontSize: 11, fontFamily: fonts.semibold, color: C.muted, backgroundColor: C.chip, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  pickerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 40 },
  picker: { backgroundColor: '#fff', borderRadius: 16, maxHeight: 360, paddingVertical: 6 },
  pickerRow: { paddingVertical: 12, paddingHorizontal: 18 },
  pickerText: { fontSize: 15, fontFamily: fonts.semibold, color: C.dark },
  riskHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  riskName: { fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  riskCount: { fontSize: 12, color: C.muted, fontFamily: fonts.regular },
  riskBody: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line },
  featSep: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line },
  featRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 2 },
  featKey: { fontSize: 12, color: C.faint, textTransform: 'capitalize', fontFamily: fonts.regular },
  featVal: { flex: 1, fontSize: 12, fontFamily: fonts.semibold, color: C.dark, textAlign: 'right' },
  okIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#e7f6ec', alignItems: 'center', justifyContent: 'center' },
});
