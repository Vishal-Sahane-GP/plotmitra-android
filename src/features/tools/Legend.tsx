import { useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { X } from 'lucide-react-native';
import { usePresence, useBackClose } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { PLU_LEGEND, RP_LEGEND } from '@/map/layers';
import { useMapState } from '@/map/MapContext';

export function Legend({ visible, onClose, bottom }: { visible: boolean; onClose: () => void; bottom: number }) {
  const { visibility, dpVisible } = useMapState();
  const { mounted, anim } = usePresence(visible);
  useBackClose(visible, onClose);
  const [tab, setTab] = useState<'plu' | 'rp'>('plu');
  if (!mounted) return null;

  const showPlu = visibility.plu && dpVisible;
  const showRp = visibility.rp;
  const effective = showPlu && showRp ? tab : showPlu ? 'plu' : 'rp';
  const colors = effective === 'plu' ? PLU_LEGEND : RP_LEGEND;
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [-280, 0] });

  return (
    <Animated.View style={[s.panel, { bottom, opacity: anim, transform: [{ translateX }] }]}>
      <View style={s.header}>
        <Text style={s.title}>🗺️  Legend</Text>
        <Pressable onPress={onClose} hitSlop={10}><X size={16} color="#fff" strokeWidth={2.5} /></Pressable>
      </View>
      {showPlu && showRp && (
        <View style={s.tabs}>
          {([['plu', 'Land Use'], ['rp', 'Regional']] as const).map(([id, label]) => (
            <Pressable key={id} onPress={() => setTab(id)} style={[s.tab, tab === id && s.tabActive]}>
              <Text style={[s.tabText, tab === id && { color: '#9333ea' }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!(showPlu && showRp) && (showPlu || showRp) && (
        <Text style={s.sub}>{effective === 'plu' ? 'Land Use Zones' : 'Regional Plan'}</Text>
      )}
      {!showPlu && !showRp ? (
        <Text style={s.empty}>Enable Land Use or Regional Plan layer to see legend</Text>
      ) : (
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 8 }}>
          {Object.entries(colors).map(([zone, color]) => (
            <View key={zone} style={s.row}>
              <View style={[s.swatch, { backgroundColor: color, borderColor: color === '#ffffff' || color === '#fdf02a' ? '#d1d5db' : 'rgba(0,0,0,0.1)' }]} />
              <Text style={s.zone}>{zone}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  panel: { position: 'absolute', left: 12, width: 260, maxHeight: '60%', backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden', zIndex: 46, elevation: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8, backgroundColor: '#a855f7' },
  title: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center' },
  tabActive: { borderBottomWidth: 2, borderBottomColor: '#a855f7', backgroundColor: '#faf5ff' },
  tabText: { fontSize: 11, fontFamily: fonts.bold, color: '#9ca3af' },
  sub: { paddingHorizontal: 16, paddingVertical: 8, fontSize: 11, fontFamily: fonts.semibold, color: '#9333ea', borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  empty: { padding: 24, fontSize: 12, color: '#9ca3af', textAlign: 'center', fontFamily: fonts.regular },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7, paddingHorizontal: 8 },
  swatch: { width: 15, height: 15, borderRadius: 3, borderWidth: 1.5 },
  zone: { flex: 1, fontSize: 12, color: '#374151', fontFamily: fonts.semibold },
});
