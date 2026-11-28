import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Download, History, Layers, Lightbulb } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';

export const NAV_H = 58;
export const FAB_RISE = 20;

export type NavTab = 'rasters' | 'download' | 'satellite' | 'pdf';

const TABS: { id: NavTab; label: string; color: string; Icon: typeof Layers }[] = [
  { id: 'rasters', label: 'DP Layers', color: '#7c3aed', Icon: Layers },
  { id: 'download', label: 'Download', color: '#2563eb', Icon: Download },
  { id: 'satellite', label: 'Satellite', color: '#ec4899', Icon: History },
  { id: 'pdf', label: 'Insights', color: '#f59e0b', Icon: Lightbulb },
];

export function NavBar({ active, onTab, onPremium, bottomInset }: {
  active: NavTab | null; onTab: (t: NavTab) => void; onPremium: () => void; bottomInset: number;
}) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 2200, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const tab = (t: typeof TABS[number]) => {
    const on = active === t.id;
    return (
      <Pressable key={t.id} onPress={() => onTab(t.id)} style={s.tab} accessibilityLabel={t.label}>
        <View style={[s.pill, on && { backgroundColor: t.color }]}>
          <t.Icon size={20} color={on ? '#fff' : t.color} strokeWidth={2} />
        </View>
        <Text style={[s.label, { color: on ? t.color : '#9ca3af' }]}>{t.label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={[s.wrap, { height: NAV_H + bottomInset, paddingBottom: bottomInset }]} pointerEvents="box-none">
      <Svg viewBox="0 0 375 58" preserveAspectRatio="none" style={[StyleSheet.absoluteFill, { height: NAV_H }]}>
        <Path d="M0,16 Q0,0 16,0 L152,0 Q159,0 163,6 C167,13 172,20 187.5,20 C203,20 208,13 212,6 Q216,0 223,0 L359,0 Q375,0 375,16 L375,58 L0,58 Z" fill="#fff" />
        <Path d="M0,16 Q0,0 16,0 L152,0 Q159,0 163,6 C167,13 172,20 187.5,20 C203,20 208,13 212,6 Q216,0 223,0 L359,0 Q375,0 375,16"
          fill="none" stroke="rgba(139,92,246,0.25)" strokeWidth={1.5} />
      </Svg>
      {bottomInset > 0 && <View style={[s.insetFill, { height: bottomInset }]} />}
      <View style={s.row}>
        <View style={s.side}>{TABS.slice(0, 2).map(tab)}</View>
        <View style={s.center}>
          <View style={s.fabWrap}>
            <Animated.View pointerEvents="none" style={[s.ring, {
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }],
            }]} />
            <Pressable onPress={onPremium} style={({ pressed }) => [s.fab, pressed && { transform: [{ scale: 0.88 }] }]} accessibilityLabel="Premium">
              <Text style={{ fontSize: 18 }}>👑</Text>
            </Pressable>
          </View>
          <Text style={s.premium}>Premium</Text>
        </View>
        <View style={s.side}>{TABS.slice(2).map(tab)}</View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 50, elevation: 18 },
  insetFill: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'flex-end', height: NAV_H },
  side: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6, gap: 3 },
  pill: { paddingHorizontal: 14, paddingVertical: 4, borderRadius: 16 },
  label: { fontSize: 9, fontFamily: fonts.bold, letterSpacing: 0.3 },
  center: { width: 76, alignItems: 'center' },
  fabWrap: { marginTop: -FAB_RISE, marginBottom: 4, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(168,85,247,0.35)' },
  fab: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#a855f7', borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 8 },
  premium: { fontSize: 9, fontFamily: fonts.bold, color: '#a855f7', paddingBottom: 6, letterSpacing: 0.3 },
});
