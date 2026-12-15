import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Polygon, Rect } from 'react-native-svg';
import { Check, List, Lock, X } from 'lucide-react-native';
import { Sheet } from '@/components/ui';
import { Gradient } from '@/components/Gradient';
import { useAuth } from '@/auth/AuthContext';
import { events } from '@/lib/events';
import { fonts } from '@/lib/fonts';
import { isActivePro } from '@/lib/plans';
import type { LayerVisibility } from '@/map/layers';
import { useMapState } from '@/map/MapContext';

// "Map layers" sheet behind the DP Layers tab (PlotMitra Prototype v2): Plans as two tiles with the
// opacity slider under them, Reference switches with line samples, Restrictions (Pro) as switch rows
// with each overlay's map style (dimmed with 🔒 and one Upgrade button when locked), "Show legend".
// No dark backdrop, so the map stays visible while layers are switched.

const BLUE = '#0b4aa2';
/** Picked tile / tick / switch on (design planTiles, refRows, overlayRows: #004aad) */
const PICK = '#004aad';
const RED = '#e3262d';
const MUTED = '#6b7380';

/** Overlay sample, drawn like the layer on the map (layers.ts): see-through fill + border, dashed border, or red / blue lines */
type SampleStyle = { fill: string; border: string; dashed?: boolean; lines?: [string, string] };

const RESTRICTIONS: { key: keyof LayerVisibility; name: string; sample: SampleStyle }[] = [
  { key: 'redlineBlueline', name: 'Redline Blueline', sample: { fill: '#fff', border: '#e6e9ee', lines: ['#ef4444', '#3b82f6'] } },
  { key: 'congestedArea', name: 'Congested Area', sample: { fill: 'rgba(249,115,22,0.5)', border: 'rgba(249,115,22,0.5)' } },
  { key: 'hillStation', name: 'Hill Station', sample: { fill: 'rgba(34,197,94,0.5)', border: '#22c55e' } },
  { key: 'todZones', name: 'TOD Zones', sample: { fill: '#fff', border: '#be123c', dashed: true } },
  { key: 'riverMh', name: 'River MH', sample: { fill: 'rgba(66,165,245,0.5)', border: '#1565c0' } },
  { key: 'waterbody', name: 'Water Body', sample: { fill: 'rgba(0,137,123,0.5)', border: '#004d40' } },
  // Not in the design; kept so the feature isn't lost (user's choice, 2026-12-14). Purple outlines on the map.
  { key: 'authorities', name: 'Maharashtra Authorities', sample: { fill: '#fff', border: '#7b2cbf' } },
];

function OverlaySwatch({ sample, size = 18 }: { sample: SampleStyle; size?: number }) {
  const line = Math.max(1.5, size / 7);
  return (
    <View style={{
      width: size, height: size, borderRadius: 4, borderWidth: 1.5,
      borderColor: sample.border, borderStyle: sample.dashed ? 'dashed' : 'solid', backgroundColor: sample.fill,
      justifyContent: 'center', gap: size / 6, paddingHorizontal: 1, overflow: 'hidden',
    }}>
      {sample.lines?.map((c) => <View key={c} style={{ height: line, borderRadius: line / 2, backgroundColor: c }} />)}
    </View>
  );
}

/** Line sample for the Reference rows: brown contour curve, orange dashed boundary */
function LineSample({ path, color, dash }: { path: string; color: string; dash?: string }) {
  return (
    <Svg width={28} height={14} viewBox="0 0 28 14">
      <Path d={path} stroke={color} strokeWidth={2} fill="none" strokeLinecap="round" strokeDasharray={dash} />
    </Svg>
  );
}

/** 36×20 switch, brand blue when on */
function Switch({ value }: { value: boolean }) {
  return (
    <View style={[s.track, { backgroundColor: value ? PICK : '#d9dde3' }]}>
      <View style={[s.knob, { left: value ? 18 : 2 }]} />
    </View>
  );
}

/** Small map preview: DP as coloured zoning blocks, RP as a green → blue wash */
function PlanPreview({ kind }: { kind: 'dp' | 'rp' }) {
  if (kind === 'rp') {
    return (
      <View style={s.preview}>
        <Gradient from="rgba(74,222,128,0.75)" to="rgba(96,165,250,0.75)" />
        <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 48" preserveAspectRatio="none">
          <Path d="M0 30 C 25 20, 45 40, 70 26 S 95 18, 100 22" stroke="rgba(255,255,255,0.8)" strokeWidth={1.5} fill="none" />
        </Svg>
      </View>
    );
  }
  return (
    <View style={s.preview}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 48" preserveAspectRatio="none">
        <Rect x={0} y={0} width={100} height={48} fill="#eef1ea" />
        <Polygon points="0,0 34,0 30,26 0,30" fill="rgba(255,206,16,0.7)" />
        <Polygon points="34,0 66,0 62,20 30,26" fill="rgba(244,114,182,0.6)" />
        <Polygon points="66,0 100,0 100,24 62,20" fill="rgba(96,165,250,0.6)" />
        <Polygon points="0,30 30,26 28,48 0,48" fill="rgba(74,222,128,0.6)" />
        <Polygon points="30,26 62,20 64,48 28,48" fill="rgba(255,206,16,0.7)" />
        <Polygon points="62,20 100,24 100,48 64,48" fill="rgba(244,114,182,0.6)" />
        <Path d="M0 30 L30 26 L62 20 L100 24 M30 26 L34 0 M30 26 L28 48 M62 20 L66 0 M62 20 L64 48" stroke="#fff" strokeWidth={1.2} fill="none" />
      </Svg>
    </View>
  );
}

/** Horizontal 0–100 opacity slider (same value as the slider on the map) */
function OpacityBar() {
  const m = useMapState();
  const [w, setW] = useState(0);
  const KNOB = 18;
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
    { key: 'allFeatures' as const, label: 'Admin boundaries', path: 'M1 7 H27', color: '#ff6600', dash: '4 3' },
  ];
  const onCount = plans.filter((p) => p.on).length + reference.filter((r) => m.visibility[r.key]).length
    + (pro ? RESTRICTIONS.filter((r) => m.visibility[r.key]).length : 0);

  // Locked rows and the button: login first, then the plans (Pro is picked by default there)
  const unlock = () => {
    if (!isLoggedIn) { onClose(); events.openLogin.emit(); return; }
    events.openPayment.emit();
  };

  return (
    <Sheet visible={visible} onClose={onClose} bottom={0} backdrop={false} maxHeight="78%" zIndex={60} elevation={26} style={s.sheet}>
      <View style={s.header}>
        <Text style={s.title}>Map layers</Text>
        <Text style={s.count}>{onCount} on</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close" style={({ pressed }) => [s.close, pressed && { opacity: 0.85 }]}>
          <X size={16} color="#fff" strokeWidth={2.6} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 10 }]}>
        {/* Plans */}
        <View>
          <Text style={s.section}>Plans</Text>
          <View style={s.tiles}>
            {plans.map((p) => (
              <Pressable key={p.kind} onPress={p.toggle} accessibilityRole="switch" accessibilityState={{ checked: p.on }}
                style={({ pressed }) => [s.tile, p.on && s.tileOn, pressed && { opacity: 0.9 }]}>
                <PlanPreview kind={p.kind} />
                <View style={s.tileFoot}>
                  <Text style={[s.tileText, p.on && { color: PICK }]} numberOfLines={1}>{p.label}</Text>
                  <View style={[s.tick, p.on && s.tickOn]}>{p.on && <Check size={11} color="#fff" strokeWidth={3.4} />}</View>
                </View>
              </Pressable>
            ))}
          </View>
          {plans.some((p) => p.on) && <OpacityBar />}
        </View>

        {/* Reference */}
        <View>
          <Text style={s.section}>Reference</Text>
          {reference.map((r) => (
            <Pressable key={r.key} onPress={() => m.setLayer(r.key, !m.visibility[r.key])} style={s.row}
              accessibilityRole="switch" accessibilityState={{ checked: m.visibility[r.key] }}>
              <LineSample path={r.path} color={r.color} dash={r.dash} />
              <Text style={s.rowText}>{r.label}</Text>
              <Switch value={m.visibility[r.key]} />
            </Pressable>
          ))}
        </View>

        {/* Restrictions (Pro): switches; locked → dimmed rows with 🔒 and one button */}
        <View>
          <View style={s.sectionRow}>
            <Text style={s.section}>Restrictions</Text>
            <Text style={s.proTag}>PRO</Text>
          </View>
          {RESTRICTIONS.map((r) => (
            <Pressable key={r.key} onPress={() => (pro ? m.setLayer(r.key, !m.visibility[r.key]) : unlock())}
              style={[s.row, !pro && { opacity: 0.55 }]}
              accessibilityRole={pro ? 'switch' : 'button'} accessibilityState={pro ? { checked: m.visibility[r.key] } : undefined}>
              <View style={{ width: 28, alignItems: 'center' }}><OverlaySwatch sample={r.sample} /></View>
              {/* Design: dark when on, grey when off */}
              <Text style={[s.rowText, { color: pro && m.visibility[r.key] ? '#14181f' : '#4a5260' }]} numberOfLines={1}>{r.name}</Text>
              {pro ? <Switch value={m.visibility[r.key]} /> : <Lock size={14} color={MUTED} strokeWidth={2.4} />}
            </Pressable>
          ))}
          {!pro && (
            <Pressable onPress={unlock} style={({ pressed }) => [s.upgrade, { backgroundColor: isLoggedIn ? RED : BLUE }, pressed && { opacity: 0.9 }]}>
              <Text style={s.upgradeText}>{isLoggedIn ? 'Upgrade to Pro' : 'Login to Continue'}</Text>
            </Pressable>
          )}
        </View>

        <Pressable onPress={onShowLegend} hitSlop={6} style={s.legend}>
          {/* List icon before the text (design) */}
          <List size={15} color={BLUE} strokeWidth={2.2} />
          <Text style={s.legendText}>Show legend</Text>
        </Pressable>
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 1, borderColor: '#eef0f3', backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 },
  title: { fontSize: 17, color: '#14181f', fontFamily: fonts.extrabold },
  count: { fontSize: 11, color: BLUE, fontFamily: fonts.bold, backgroundColor: '#eef4fc', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  close: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#4a5260', alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 14, gap: 10 },
  section: { fontSize: 10.5, color: MUTED, fontFamily: fonts.bold, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 4 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  proTag: { fontSize: 9, color: RED, fontFamily: fonts.extrabold, backgroundColor: 'rgba(227,38,45,0.08)', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, overflow: 'hidden', marginBottom: 4 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, borderRadius: 10, borderWidth: 1.5, borderColor: '#e6e9ee', overflow: 'hidden', backgroundColor: '#fff' },
  tileOn: { borderColor: PICK },
  preview: { height: 48, overflow: 'hidden', backgroundColor: '#eef1ea' },
  tileFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 7 },
  tileText: { flex: 1, fontSize: 12.5, color: '#14181f', fontFamily: fonts.bold },
  tick: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: '#b8c0cc', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: PICK, borderColor: PICK },
  opRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  opLabel: { fontSize: 12, color: MUTED, fontFamily: fonts.semibold },
  opTrack: { flex: 1, height: 24, justifyContent: 'center' },
  opRail: { position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2, backgroundColor: '#e6e9ee' },
  opFill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: BLUE },
  opKnob: { position: 'absolute', width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff', borderWidth: 2, borderColor: BLUE, elevation: 2 },
  opValue: { width: 38, textAlign: 'right', fontSize: 12, color: '#14181f', fontFamily: fonts.bold },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 38 },
  rowText: { flex: 1, fontSize: 13.5, color: '#14181f', fontFamily: fonts.semibold },
  track: { width: 36, height: 20, borderRadius: 10 },
  knob: { position: 'absolute', top: 2, width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff', elevation: 1 },
  upgrade: { height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  upgradeText: { fontSize: 13.5, color: '#fff', fontFamily: fonts.bold },
  legend: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  legendText: { fontSize: 13, color: BLUE, fontFamily: fonts.bold },
});
