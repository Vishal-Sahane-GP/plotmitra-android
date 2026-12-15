import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import type { Governance } from '@/lib/governance';
import type { Parcel } from '@/lib/types';
import { GovernsMiniMap } from './GovernsMiniMap';

/**
 * "Who governs this land?" sheet (PlotMitra Prototype v2): over Land Insights with the screen dimmed. Title and a
 * round ✕, the mini map (boundary + plot), the name, an "Urban area" / "Rural area" pill, then "Planning
 * authority" and "Building permission from" (rows without data are left out). Backdrop, ✕ and Back close it.
 * A Modal, so it covers the whole screen although the card sits inside the Land Insights sheet.
 */
export function GovernsSheet({ gov, parcel, visible, onClose }: {
  gov: Governance; parcel: Parcel; visible: boolean; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  // Rural: the village's English name from the map tiles, when the plot's own name is Marathi (opened from search)
  const [found, setFound] = useState<{ parcel: Parcel; name: string } | null>(null);
  const name = !gov.urban && found?.parcel === parcel ? `${found.name} Gram Panchayat` : gov.name;
  const rows: [string, string][] = [];
  if (gov.planning) rows.push(['Planning authority', gov.planning]);
  if (gov.permit) rows.push(['Building permission from', gov.permit]);
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={s.handleWrap}><View style={s.handle} /></View>
          <View style={s.head}>
            <Text style={s.title}>Who governs this land?</Text>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"
              style={({ pressed }) => [s.close, pressed && { backgroundColor: '#dfe2e7' }]}>
              <X size={16} color="#374151" strokeWidth={2.4} />
            </Pressable>
          </View>
          {visible && <GovernsMiniMap gov={gov} parcel={parcel} onVillage={(n) => setFound({ parcel, name: n })} />}
          <Text style={s.name}>{name}</Text>
          <View style={[s.pill, { backgroundColor: gov.bg }]}>
            <Text style={[s.pillText, { color: gov.c }]}>{gov.type}</Text>
          </View>
          {rows.length > 0 && (
            <View style={s.rows}>
              {rows.map(([k, v], i) => (
                <View key={k} style={[s.row, i > 0 && s.rowSep]}>
                  <Text style={s.rowKey}>{k}</Text>
                  <Text style={s.rowVal} numberOfLines={2}>{v}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16 },
  handleWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#d5dae2' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  title: { fontSize: 13, fontFamily: fonts.bold, color: '#4a5260' },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eceef1' },
  name: { marginTop: 14, fontSize: 18, fontFamily: fonts.extrabold, color: '#14181f' },
  pill: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  pillText: { fontSize: 11, fontFamily: fonts.bold },
  rows: { marginTop: 14, borderTopWidth: 1, borderTopColor: '#eef0f3' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
  rowSep: { borderTopWidth: 1, borderTopColor: '#eef0f3' },
  rowKey: { fontSize: 13, fontFamily: fonts.regular, color: '#6b7380' },
  rowVal: { flexShrink: 1, textAlign: 'right', fontSize: 13, fontFamily: fonts.extrabold, color: '#14181f' },
});
