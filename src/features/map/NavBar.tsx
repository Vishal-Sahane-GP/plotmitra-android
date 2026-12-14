import { useEffect, useId, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Crown, Lightbulb } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';

// Bottom navigation as in plotmitrafront (MobileInterface.jsx: CurvedNavBg, TabButton, Premium FAB)

export const NAV_H = 58;
export const FAB_RISE = 20;
const SHINE_W = 42;

export type NavTab = 'rasters' | 'download' | 'slope' | 'pdf';

type TabDef = { id: NavTab; label: string; delay: number; icon: (active: boolean) => ReactNode };

// PlotMitra Prototype v2: grey tabs; the selected one blue on a light-blue round pill
const TAB_GREY = '#5b6b82';
const TAB_BLUE = '#004aad';
const TAB_PILL = '#e6eefa';
const tabColor = (active: boolean) => (active ? TAB_BLUE : TAB_GREY);

function StrokeIcon({ d, color }: { d: string; color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path d={d} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
// Folded map with zoning blocks (PlotMitra Prototype v2), so it reads as a development plan
const LAYERS = 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15M3 11.5h6M15 12.5h6M9 9h6';
const DOWNLOAD = 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4';
const SLOPE = 'M3 17l4-8 4 4 4-6 4 10';

// Order (user's choice): Insights and Download swapped; Elevation profile took Satellite's slot
// (Satellite moved to the map buttons). Entry delays stay with the slot.
const TABS: TabDef[] = [
  { id: 'rasters', label: 'DP Layers', delay: 50, icon: (a) => <StrokeIcon d={LAYERS} color={tabColor(a)} /> },
  { id: 'pdf', label: 'Insights', delay: 120, icon: (a) => <PulsingBulb active={a} /> },
  { id: 'slope', label: 'Elevation', delay: 260, icon: (a) => <StrokeIcon d={SLOPE} color={tabColor(a)} /> },
  { id: 'download', label: 'Download', delay: 190, icon: (a) => <StrokeIcon d={DOWNLOAD} color={tabColor(a)} /> },
];

/** Springs up from below when the bar first appears */
function useEntry(delay: number, from: { y: number; scale: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.sequence([Animated.delay(delay), Animated.spring(v, { toValue: 1, stiffness: 380, damping: 14, mass: 1, useNativeDriver: true })]);
    a.start();
    return () => a.stop();
  }, [v, delay]);
  return {
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from.y, 0] }) },
      { scale: v.interpolate({ inputRange: [0, 1], outputRange: [from.scale, 1] }) },
    ],
  };
}

/** Lightbulb that "blinks" (1 → 1.3 → 1 → 1.15 → 1 in 0.5s, every 3s) while the tab is not active */
function PulsingBulb({ active }: { active: boolean }) {
  const [v] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (active) { v.setValue(1); return; }
    const step = (to: number) => Animated.timing(v, { toValue: to, duration: 125, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(1.3), step(1), step(1.15), step(1), Animated.delay(2500)]));
    loop.start();
    return () => loop.stop();
  }, [active, v]);
  return (
    <Animated.View style={{ transform: [{ scale: v }] }}>
      <Lightbulb size={20} color={tabColor(active)} strokeWidth={2} />
    </Animated.View>
  );
}

function TabButton({ tab, active, onPress }: { tab: TabDef; active: boolean; onPress: () => void }) {
  const entry = useEntry(tab.delay, { y: 28, scale: 0.6 });
  return (
    <Pressable onPress={onPress} accessibilityLabel={tab.label} style={s.tab}>
      {({ pressed }) => (
        <Animated.View style={[s.tabInner, entry, pressed && { transform: [{ scale: 0.72 }] }]}>
          <View style={s.iconWrap}>
            {active && <View style={s.activePill} />}
            <View style={{ padding: 4, transform: [{ scale: active ? 1.15 : 1 }] }}>{tab.icon(active)}</View>
          </View>
          <Text style={[s.label, { color: tabColor(active) }]}>{tab.label}</Text>
        </Animated.View>
      )}
    </Pressable>
  );
}

/** Android "Remove animations" setting */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduce(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduce;
}

// Calmer than the web (user's choice, 2026-11-30): the pulse rings keep going, but the crown wiggle
// and the shimmer play a few times after the bar appears, then rest. Nothing moves with "Remove animations" on.
const WIGGLES = 3;
const SHINES = 3;
// Premium button: solid red with a white crown; colour and soft ring from PlotMitra Prototype v2
const PREMIUM_RED = '#e81515';

function PremiumFab({ onPress }: { onPress: () => void }) {
  const entry = useEntry(150, { y: 32, scale: 0.4 });
  const reduce = useReduceMotion();
  const shineId = `shine${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [ring] = useState(() => new Animated.Value(0));
  const [ring2] = useState(() => new Animated.Value(0));
  const [wiggle] = useState(() => new Animated.Value(1)); // 1 = crown at rest (0°)
  const [shine] = useState(() => new Animated.Value(1));  // 1 = shimmer off the button
  useEffect(() => {
    if (reduce) {
      ring.setValue(0); ring2.setValue(0); wiggle.setValue(1); shine.setValue(1);
      return;
    }
    const pulse = (v: Animated.Value) => Animated.loop(Animated.timing(v, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    const r1 = pulse(ring);
    const r2 = Animated.sequence([Animated.delay(500), pulse(ring2)]);
    // Crown: -8° → 8° → -8° → 8° → 0 in 0.5s, every 2.5s, WIGGLES times
    const w = Animated.loop(Animated.sequence([
      Animated.timing(wiggle, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.timing(wiggle, { toValue: 1, duration: 500, easing: Easing.linear, useNativeDriver: true }),
      Animated.delay(2000),
    ]), { iterations: WIGGLES });
    // Soft shimmer sweep across the button every 3s, SHINES times
    const sh = Animated.loop(Animated.sequence([
      Animated.timing(shine, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.timing(shine, { toValue: 1, duration: 1500, easing: Easing.linear, useNativeDriver: true }),
      Animated.delay(1500),
    ]), { iterations: SHINES });
    [r1, r2, w, sh].forEach((a) => a.start());
    return () => [r1, r2, w, sh].forEach((a) => a.stop());
  }, [reduce, ring, ring2, wiggle, shine]);

  // Values go 0 → 1 → 0 over a cycle
  const wave = (v: Animated.Value) => v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] });
  return (
    <Animated.View style={[s.fabWrap, entry]}>
      {/* Design: a soft 5px red ring around the button */}
      <View pointerEvents="none" style={s.softRing} />
      <Animated.View pointerEvents="none" style={[s.ring, { backgroundColor: 'rgba(232,21,21,0.35)',
        opacity: wave(ring).interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] }),
        transform: [{ scale: wave(ring).interpolate({ inputRange: [0, 1], outputRange: [1, 1.55] }) }] }]} />
      <Animated.View pointerEvents="none" style={[s.ring, { backgroundColor: 'rgba(232,21,21,0.2)',
        opacity: wave(ring2).interpolate({ inputRange: [0, 1], outputRange: [0.18, 0] }),
        transform: [{ scale: wave(ring2).interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }] }]} />
      <Pressable onPress={onPress} accessibilityLabel="Premium"
        style={({ pressed }) => [s.fab, pressed && { transform: [{ scale: 0.86 }] }]}>
        {/* web: linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent), x -100% → 100% */}
        <Animated.View pointerEvents="none" style={[s.shine, {
          transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-SHINE_W, SHINE_W] }) }],
        }]}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={shineId} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#fff" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#fff" stopOpacity={0.4} />
                <Stop offset="1" stopColor="#fff" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${shineId})`} />
          </Svg>
        </Animated.View>
        <Animated.View style={{ transform: [{ rotate: wiggle.interpolate({
          inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: ['-8deg', '8deg', '-8deg', '8deg', '0deg'] }) }] }}>
          <Crown size={20} color="#fff" strokeWidth={2.4} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

export function NavBar({ active, onTab, onPremium, bottomInset }: {
  active: NavTab | null; onTab: (t: NavTab) => void; onPremium: () => void; bottomInset: number;
}) {
  return (
    <View style={[s.wrap, { height: NAV_H + bottomInset, paddingBottom: bottomInset }]} pointerEvents="box-none">
      <Svg viewBox="0 0 375 58" preserveAspectRatio="none" style={[StyleSheet.absoluteFill, { height: NAV_H }]}>
        <Path d="M0,16 Q0,0 16,0 L152,0 Q159,0 163,6 C167,13 172,20 187.5,20 C203,20 208,13 212,6 Q216,0 223,0 L359,0 Q375,0 375,16 L375,58 L0,58 Z" fill="#fff" />
        <Path d="M0,16 Q0,0 16,0 L152,0 Q159,0 163,6 C167,13 172,20 187.5,20 C203,20 208,13 212,6 Q216,0 223,0 L359,0 Q375,0 375,16"
          fill="none" stroke="rgba(0,74,173,0.14)" strokeWidth={1.5} />
      </Svg>
      {bottomInset > 0 && <View style={[s.insetFill, { height: bottomInset }]} />}
      <View style={s.row}>
        <View style={s.side}>{TABS.slice(0, 2).map((t) => <TabButton key={t.id} tab={t} active={active === t.id} onPress={() => onTab(t.id)} />)}</View>
        <View style={s.center}>
          <PremiumFab onPress={onPremium} />
          <Text style={s.premium}>Premium</Text>
        </View>
        <View style={s.side}>{TABS.slice(2).map((t) => <TabButton key={t.id} tab={t} active={active === t.id} onPress={() => onTab(t.id)} />)}</View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 50, elevation: 18 },
  insetFill: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'flex-end', height: NAV_H },
  side: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  tab: { flex: 1 },
  tabInner: { alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6, gap: 3 },
  iconWrap: { alignItems: 'center', justifyContent: 'center' },
  // Design: light-blue round pill, 4px around the padded icon (28 + 2 × 4 = 36)
  activePill: { position: 'absolute', top: -4, bottom: -4, left: -4, right: -4, borderRadius: 999, backgroundColor: TAB_PILL },
  label: { fontSize: 9, fontFamily: fonts.bold, letterSpacing: 0.3 },
  center: { width: 76, alignItems: 'center' },
  fabWrap: { marginTop: -FAB_RISE, marginBottom: 6, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 48, height: 48, borderRadius: 24 },
  softRing: { position: 'absolute', width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(232,21,21,0.1)' },
  fab: {
    width: 48, height: 48, borderRadius: 24, borderWidth: 3, borderColor: '#fff', overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center', elevation: 10, backgroundColor: PREMIUM_RED,
  },
  // Full inner width of the button (48 minus the 3px border on each side)
  shine: { position: 'absolute', top: 0, bottom: 0, left: 0, width: SHINE_W },
  premium: { fontSize: 9, fontFamily: fonts.bold, color: PREMIUM_RED, paddingBottom: 6, letterSpacing: 0.3 },
});
