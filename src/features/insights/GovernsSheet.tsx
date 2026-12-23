import { useEffect, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import type { Governance } from '@/lib/governance';
import type { Parcel } from '@/lib/types';
import { GovernsMiniMap } from './GovernsMiniMap';
import { usePopupSlot } from './PopupHost';

/**
 * "Who governs this land?" sheet (PlotMitra Prototype v2): over Land Insights with the screen dimmed. Title and a
 * round ✕, the mini map (boundary + plot), the name, an "Urban area" / "Rural area" pill, then "Planning
 * authority" and "Building permission from" (rows without data are left out). Inside Land Insights it opens in
 * the sheet itself, under its header, with no backdrop (PopupHost, design govOpen); tapping above it, ✕ and Back
 * close it. Elsewhere it falls back to a Modal over the dimmed screen.
 */
export function GovernsSheet({ gov, parcel, visible, onClose }: {
  gov: Governance; parcel: Parcel; visible: boolean; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  // Gram Panchayat: the village's English name from the map tiles, when the plot's own name is Marathi (opened from search)
  const [found, setFound] = useState<{ parcel: Parcel; name: string } | null>(null);
  // A finger on the map: the card doesn't scroll meanwhile, so dragging moves the map
  const [onMap, setOnMap] = useState(false);
  const isGp = !gov.urban && gov.boundary?.kind !== 'region';
  const name = isGp && found?.parcel === parcel ? `${found.name} Gram Panchayat` : gov.name;
  const rows: [string, string][] = [];
  if (gov.planning) rows.push(['Planning authority', gov.planning]);
  if (gov.permit) rows.push(['Building permission from', gov.permit]);
  // Handle + title: the popup's top bar. No swipe here (user's choice, 2026-12-17): closes with ✕, Back or a tap above
  const top = (
    <View style={s.drag}>
      <View style={s.handleWrap}><View style={s.handle} /></View>
      <View style={s.head}>
        <Text style={s.title}>Who governs this land?</Text>
        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"
          style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
          <X size={14} color="#4a5260" strokeWidth={2.4} />
        </Pressable>
      </View>
    </View>
  );
  const inner = (
    <>
      {visible && <GovernsMiniMap gov={gov} parcel={parcel} onVillage={(n) => setFound({ parcel, name: n })} onTouching={setOnMap} />}
      <View style={{ gap: 6 }}>
        <Text style={s.name}>{name}</Text>
        <View style={[s.pill, { backgroundColor: gov.bg }]}>
          <Text style={[s.pillText, { color: gov.c }]}>{gov.type}</Text>
        </View>
      </View>
      {rows.length > 0 && (
        <View style={s.rows}>
          {rows.map(([k, v]) => (
            <View key={k} style={s.row}>
              <Text style={s.rowKey}>{k}</Text>
              <Text style={s.rowVal} numberOfLines={2}>{v}</Text>
            </View>
          ))}
        </View>
      )}
    </>
  );
  // design govOpen: the card scrolls when taller than the room above it (the top bar stays, so it can be swiped)
  const hosted = usePopupSlot(visible, onClose, (
    <View style={s.hostCard}>
      <View style={s.hostTop}>{top}</View>
      <ScrollView style={{ flexShrink: 1 }} scrollEnabled={!onMap} contentContainerStyle={[s.hostBody, { paddingBottom: 16 + insets.bottom }]}>{inner}</ScrollView>
    </View>
  ));
  // Fallback (no Land Insights host): design pmPeek, rises 24 px and fades in over 0.25 s; the dimmed screen appears at once
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (hosted || !visible) return;
    rise.setValue(0);
    Animated.timing(rise, { toValue: 1, duration: 250, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [hosted, visible, rise]);
  if (hosted) return null;
  const translateY = rise.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });
  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <Animated.View style={[s.sheet, s.body, { paddingBottom: 16 + insets.bottom, opacity: rise, transform: [{ translateY }] }]}>
          {top}
          {inner}
        </Animated.View>
      </View>
    </Modal>
  );
}

// PlotMitra Prototype v2 govOpen: 10 above the handle, every part 12 apart, 16 at the sides and bottom
const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,24,31,0.4)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  body: { paddingHorizontal: 16, paddingTop: 10, gap: 12 },
  hostCard: { flexShrink: 1, paddingTop: 10, gap: 12 },
  hostTop: { paddingHorizontal: 16 },
  hostBody: { paddingHorizontal: 16, gap: 12 },
  drag: { gap: 12 },
  handleWrap: { alignItems: 'center' },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#d5d9e0' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, fontSize: 13, fontFamily: fonts.bold, color: '#6b7380' },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f3f6' },
  name: { fontSize: 17, fontFamily: fonts.extrabold, color: '#14181f' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  pillText: { fontSize: 11, fontFamily: fonts.extrabold },
  // One divider over both rows, 10 below it; rows 8 apart without lines
  rows: { gap: 8, borderTopWidth: 1, borderTopColor: '#f1f3f6', paddingTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowKey: { fontSize: 13, fontFamily: fonts.regular, color: '#6b7380' },
  rowVal: { flexShrink: 1, textAlign: 'right', fontSize: 13, fontFamily: fonts.extrabold, color: '#14181f' },
});
