import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Check, X } from 'lucide-react-native';
import { Sheet } from '@/components/ui';
import { useAuth } from '@/auth/AuthContext';
import { events } from '@/lib/events';
import { fonts } from '@/lib/fonts';
import { isActivePro } from '@/lib/plans';
import { HT_FILL, HT_SAMPLE_BORDER } from '@/map/electricInfo';
import { MIDC_COLOR, type LayerVisibility } from '@/map/layers';
import { useMapState } from '@/map/MapContext';

// "Map layers" sheet behind the DP Layers tab (PlotMitra Prototype v2, sheetDp): Plans as two tiles with the
// opacity slider under them, Reference switches with line samples, Restrictions (Pro) as switch rows
// with each overlay's map style (dimmed with a lock and one Upgrade button when locked), "Show legend".
// No dark backdrop, so the map stays visible while layers are switched.

const BLUE = '#004aad';
const RED = '#e3262d';
const INK = '#14181f';
const MUTED = '#6b7380';

/** Overlay sample (design OVS): fill, border, border style; Redline Blueline has a red and a blue line */
type Sample = { fill: string; border: string; dashed?: boolean; twoLine?: boolean };

// Maharashtra Authorities: removed on 2026-12-16 (not in the design), added back after Water Body as on the web
// (user's choice, 2026-12-23); it starts off
const RESTRICTIONS: { key: keyof LayerVisibility; name: string; sample: Sample }[] = [
  { key: 'redlineBlueline', name: 'Redline Blueline', sample: { fill: '#fff', border: RED, twoLine: true } },
  { key: 'congestedArea', name: 'Congested Area', sample: { fill: 'rgba(249,115,22,0.5)', border: 'rgba(249,115,22,0.5)' } },
  { key: 'hillStation', name: 'Hill Station', sample: { fill: 'rgba(34,197,94,0.5)', border: '#22c55e' } },
  { key: 'todZones', name: 'TOD Zones', sample: { fill: '#fff', border: '#be123c', dashed: true } },
  { key: 'riverMh', name: 'River MH', sample: { fill: 'rgba(66,165,245,0.5)', border: '#1565c0' } },
  { key: 'waterbody', name: 'Water Body', sample: { fill: 'rgba(0,137,123,0.5)', border: '#004d40' } },
  { key: 'authorities', name: 'Maharashtra Authorities', sample: { fill: '#fff', border: '#7b2cbf' } },
  // As the web app's overlays (both off at start): grey buffer / indigo area
  { key: 'htLines', name: 'Electric Lines (HT)', sample: { fill: HT_FILL, border: HT_SAMPLE_BORDER } },
  { key: 'midc', name: 'MIDC Industrial Area', sample: { fill: '#fff', border: MIDC_COLOR, dashed: true } },
];

/** 28 × 20 sample, 5px corners, 2px border (design) */
function OverlaySwatch({ sample }: { sample: Sample }) {
  return (
    <View style={[s.swatch, { backgroundColor: sample.fill, borderColor: sample.border, borderStyle: sample.dashed ? 'dashed' : 'solid' }]}>
      {sample.twoLine && (
        <>
          <View style={[s.swLine, { top: 4, backgroundColor: RED }]} />
          <View style={[s.swLine, { top: 10, backgroundColor: '#1565c0' }]} />
        </>
      )}
    </View>
  );
}

/** Line sample for the Reference rows (28 × 16): brown contour curve, orange dashed boundary */
function LineSample({ path, color, dash }: { path: string; color: string; dash?: string }) {
  return (
    <Svg width={28} height={16} viewBox="0 0 28 16">
      <Path d={path} stroke={color} strokeWidth={2} fill="none" strokeLinecap="round" strokeDasharray={dash} />
    </Svg>
  );
}

/** 36 × 20 switch, 14px knob 3px in (design), brand blue when on */
function Switch({ value }: { value: boolean }) {
  return (
    <View style={[s.track, { backgroundColor: value ? BLUE : '#d9dde3' }]}>
      <View style={[s.knob, { left: value ? 19 : 3 }]} />
    </View>
  );
}

/** Colour bands over the map picture, like the design's linear-gradient(135deg, …) */
const TINTS: Record<'dp' | 'rp', { offset: number; color: string; opacity: number }[]> = {
  // Hard bands: yellow 0–30%, pink 30–55%, blue 55–75%, green 75–100%
  dp: [
    { offset: 0, color: '#ffce10', opacity: 0.55 }, { offset: 0.3, color: '#ffce10', opacity: 0.55 },
    { offset: 0.3, color: '#f472b6', opacity: 0.5 }, { offset: 0.55, color: '#f472b6', opacity: 0.5 },
    { offset: 0.55, color: '#60a5fa', opacity: 0.45 }, { offset: 0.75, color: '#60a5fa', opacity: 0.45 },
    { offset: 0.75, color: '#4ade80', opacity: 0.5 }, { offset: 1, color: '#4ade80', opacity: 0.5 },
  ],
  // Smooth green → blue
  rp: [{ offset: 0, color: '#4ade80', opacity: 0.55 }, { offset: 1, color: '#60a5fa', opacity: 0.5 }],
};

/** Tile picture (design): the topo map, cover-fitted, with the plan's colour tint on top */
function PlanPreview({ kind }: { kind: 'dp' | 'rp' }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { w, h } = size;
  // CSS 135deg: the gradient runs top-left → bottom-right and is (w + h) / √2 long, centred on the box
  const q = (w + h) / 4;
  return (
    <View style={s.preview} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Image source={require('../../../assets/images/topo-map.png')} style={StyleSheet.absoluteFill} resizeMode="cover" />
      {w > 0 && (
        <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <LinearGradient id={`tint-${kind}`} gradientUnits="userSpaceOnUse" x1={w / 2 - q} y1={h / 2 - q} x2={w / 2 + q} y2={h / 2 + q}>
              {TINTS[kind].map((t, i) => <Stop key={i} offset={t.offset} stopColor={t.color} stopOpacity={t.opacity} />)}
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#tint-${kind})`} />
        </Svg>
      )}
    </View>
  );
}

/** Horizontal 0–100 opacity slider (same value as the slider on the map); blue thumb and fill (design accent #004aad) */
function OpacityBar() {
  const m = useMapState();
  const [w, setW] = useState(0);
  const KNOB = 16;
  const run = Math.max(1, w - KNOB);
  const set = (x: number) => m.setOpacity(Math.round(Math.max(0, Math.min(1, (x - KNOB / 2) / run)) * 20) / 20);
  return (
    <View style={s.opRow}>
      <Text style={s.opLabel}>Opacity</Text>
      <View style={s.opTrack} onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => set(e.nativeEvent.locationX)} onResponderMove={(e) => set(e.nativeEvent.locationX)}>
        <View pointerEvents="none" style={s.opRail} />
        <View pointerEvents="none" style={[s.opFill, { width: KNOB / 2 + m.opacity * run }]} />
        <View pointerEvents="none" style={[s.opKnob, { left: m.opacity * run }]} />
      </View>
      <Text style={s.opValue}>{Math.round(m.opacity * 100)}%</Text>
    </View>
  );
}

/** Design's lock: 16px, #6b7380 */
function LockIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={11} width={16} height={10} rx={2} stroke={MUTED} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" stroke={MUTED} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Design's legend icon: three lines with small squares */
function LegendIcon() {
  const p = { stroke: BLUE, strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24">
      <Path d="M8 6h13M8 12h13M8 18h13" {...p} />
      <Rect x={3} y={5} width={2} height={2} {...p} />
      <Rect x={3} y={11} width={2} height={2} {...p} />
      <Rect x={3} y={17} width={2} height={2} {...p} />
    </Svg>
  );
}

export function MapLayersSheet({ visible, onClose, onShowLegend }: { visible: boolean; onClose: () => void; onShowLegend: () => void }) {
  const insets = useSafeAreaInsets();
  const { isLoggedIn, user } = useAuth();
  const m = useMapState();
  const pro = isActivePro(user);

  const plans = [
    { kind: 'dp' as const, label: 'Development Plan', on: m.dpVisible, toggle: () => m.setDpVisible(!m.dpVisible) },
    { kind: 'rp' as const, label: 'Regional Plan', on: m.visibility.rp, toggle: () => m.setLayer('rp', !m.visibility.rp) },
  ];
  const reference = [
    { key: 'contour' as const, label: 'Contour lines', path: 'M1 12 C 7 4, 13 4, 19 9 S 25 12, 27 6', color: '#c17a3a' },
    { key: 'allFeatures' as const, label: 'Admin boundaries', path: 'M1 8 H27', color: '#ff6600', dash: '4 3' },
  ];
  const onCount = plans.filter((p) => p.on).length + reference.filter((r) => m.visibility[r.key]).length
    + (pro ? RESTRICTIONS.filter((r) => m.visibility[r.key]).length : 0);

  // Locked rows and the button: login first, then the plans (Pro is picked by default there)
  const unlock = () => {
    if (!isLoggedIn) { onClose(); events.openLogin.emit(); return; }
    events.openPayment.emit();
  };

  return (
    <Sheet visible={visible} onClose={onClose} swipe bottom={0} backdrop={false} maxHeight="78%" zIndex={60} elevation={26} style={s.sheet}>
      <View style={s.header}>
        <View style={s.titleRow}>
          <Text style={s.title}>Map layers</Text>
          <Text style={s.count}>{onCount} on</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close" style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
          <X size={14} color="#4a5260" strokeWidth={2.6} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 10 }]}>
        {/* Plans */}
        <View style={{ gap: 6 }}>
          <Text style={s.section}>PLANS</Text>
          <View style={s.tiles}>
            {plans.map((p) => (
              <Pressable key={p.kind} onPress={p.toggle} accessibilityRole="switch" accessibilityState={{ checked: p.on }}
                style={[s.tile, { borderColor: p.on ? BLUE : '#e6e9ee' }]}>
                <PlanPreview kind={p.kind} />
                <View style={s.tileFoot}>
                  <Text style={s.tileText} numberOfLines={1}>{p.label}</Text>
                  <View style={[s.tick, p.on && s.tickOn]}>{p.on && <Check size={11} color="#fff" strokeWidth={3.6} />}</View>
                </View>
              </Pressable>
            ))}
          </View>
          {plans.some((p) => p.on) && <OpacityBar />}
        </View>

        {/* Reference */}
        <View>
          <Text style={[s.section, { paddingBottom: 2 }]}>REFERENCE</Text>
          {reference.map((r) => (
            <Pressable key={r.key} onPress={() => m.setLayer(r.key, !m.visibility[r.key])} style={s.row}
              accessibilityRole="switch" accessibilityState={{ checked: m.visibility[r.key] }}>
              <LineSample path={r.path} color={r.color} dash={r.dash} />
              <Text style={s.rowText}>{r.label}</Text>
              <Switch value={m.visibility[r.key]} />
            </Pressable>
          ))}
        </View>

        {/* Restrictions (Pro): switches; locked → dimmed rows with a lock and one button */}
        <View>
          <View style={s.sectionRow}>
            <Text style={s.section}>RESTRICTIONS</Text>
            <Text style={s.proTag}>PRO</Text>
          </View>
          {RESTRICTIONS.map((r) => (
            <Pressable key={r.key} onPress={() => (pro ? m.setLayer(r.key, !m.visibility[r.key]) : unlock())}
              style={[s.row, !pro && { opacity: 0.55 }]}
              accessibilityRole={pro ? 'switch' : 'button'} accessibilityState={pro ? { checked: m.visibility[r.key] } : undefined}>
              <OverlaySwatch sample={r.sample} />
              <Text style={s.rowText} numberOfLines={1}>{r.name}</Text>
              {pro ? <Switch value={m.visibility[r.key]} /> : <LockIcon />}
            </Pressable>
          ))}
          {!pro && (
            <Pressable onPress={unlock} style={({ pressed }) => [s.upgrade, { backgroundColor: isLoggedIn ? RED : BLUE }, pressed && { opacity: 0.9 }]}>
              <Text style={s.upgradeText}>{isLoggedIn ? 'Upgrade to Pro' : 'Login to Continue'}</Text>
            </Pressable>
          )}
        </View>

        <Pressable onPress={onShowLegend} style={s.legend}>
          <LegendIcon />
          <Text style={s.legendText}>Show legend</Text>
        </Pressable>
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  // Design: 20px top corners, shadow 0 -6px 20px rgba(0,0,0,.18)
  sheet: {
    borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#fff',
    elevation: 0, boxShadow: '0px -6px 20px rgba(0,0,0,0.18)',
  },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 12,
    borderBottomWidth: 1, borderBottomColor: '#eef0f3',
  },
  titleRow: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { fontSize: 16, color: INK, fontFamily: fonts.extrabold },
  count: { fontSize: 12, color: BLUE, fontFamily: fonts.bold },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  body: { paddingTop: 8, paddingHorizontal: 12, gap: 10 },
  section: { fontSize: 11, color: MUTED, fontFamily: fonts.extrabold, letterSpacing: 0.6 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 2 },
  proTag: {
    fontSize: 10, color: '#fff', fontFamily: fonts.extrabold, backgroundColor: RED,
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, overflow: 'hidden',
  },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, padding: 4, gap: 4, borderRadius: 12, borderWidth: 2, backgroundColor: '#fff' },
  preview: { height: 48, borderRadius: 8, overflow: 'hidden', backgroundColor: '#eef1ea' },
  tileFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, paddingHorizontal: 2 },
  tileText: { flexShrink: 1, fontSize: 13, color: INK, fontFamily: fonts.bold },
  tick: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: '#b8c0cc', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: BLUE, borderColor: BLUE },
  opRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 2 },
  opLabel: { fontSize: 12, color: '#4a5260', fontFamily: fonts.semibold },
  opTrack: { flex: 1, height: 20, justifyContent: 'center' },
  opRail: { position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2, backgroundColor: '#e6e9ee' },
  opFill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: BLUE },
  opKnob: { position: 'absolute', width: 16, height: 16, borderRadius: 8, backgroundColor: BLUE },
  opValue: { width: 36, textAlign: 'right', fontSize: 12, color: BLUE, fontFamily: fonts.extrabold },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 38 },
  rowText: { flex: 1, fontSize: 14, color: INK, fontFamily: fonts.semibold },
  swatch: { width: 28, height: 20, borderRadius: 5, borderWidth: 2, overflow: 'hidden' },
  swLine: { position: 'absolute', left: 2, right: 2, height: 2 },
  track: { width: 36, height: 20, borderRadius: 10 },
  knob: {
    position: 'absolute', top: 3, width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff',
    boxShadow: '0px 1px 2px rgba(0,0,0,0.25)',
  },
  upgrade: { height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  upgradeText: { fontSize: 13, color: '#fff', fontFamily: fonts.bold },
  legend: { height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  legendText: { fontSize: 13, color: BLUE, fontFamily: fonts.bold },
});
