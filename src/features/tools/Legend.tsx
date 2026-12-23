import { useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Map as MapIcon, X } from 'lucide-react-native';
import { usePresence, useBackClose } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { HT_FILL, VOLTAGE_COLORS } from '@/map/electricInfo';
import { MIDC_COLOR, PLU_LEGEND, RP_LEGEND } from '@/map/layers';
import { useMapState } from '@/map/MapContext';

// App look (Measure tool, base map menu): white header, brand blue, greys
const BLUE = '#0b4aa2';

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
      {/* Tail pointing down at the Legend button */}
      <View style={s.tail} />
      <View style={s.inner}>
      <View style={s.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <MapIcon size={18} color={BLUE} strokeWidth={2} />
          <Text style={s.title}>Legend</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close"><X size={18} color="#6b7380" strokeWidth={2.2} /></Pressable>
      </View>
      {/* Everything under the header scrolls together (short screens), as the web legend */}
      <ScrollView style={{ flexGrow: 0 }}>
      {/* MIDC Industrial Area: shown while that overlay is on */}
      {visibility.midc && (
        <View style={[s.extra, s.midcRow]}>
          <View style={[s.extraSwatch, { backgroundColor: '#fff', borderColor: MIDC_COLOR, borderStyle: 'dashed' }]} />
          <Text style={s.extraText}>MIDC Industrial Area</Text>
        </View>
      )}
      {/* Electric lines: shown while that overlay is on (grey buffer, outline in the voltage colour, dashed when not known) */}
      {visibility.htLines && (
        <View style={s.extra}>
          <Text style={[s.sub, { paddingHorizontal: 0, paddingTop: 0, marginBottom: 4 }]}>Electric lines</Text>
          <View style={s.voltGrid}>
            {VOLTAGE_COLORS.map(({ from, label, color }) => (
              <View key={label} style={s.voltItem}>
                <View style={[s.extraSwatch, { backgroundColor: HT_FILL, borderColor: color, borderStyle: from === 0 ? 'dashed' : 'solid' }]} />
                <Text style={s.extraText}>{label}</Text>
              </View>
            ))}
          </View>
          <Text style={s.voltNote}>Shaded area: the line / tower safety buffer</Text>
        </View>
      )}
      {showPlu && showRp && (
        <View style={s.tabs}>
          {([['plu', 'Land Use'], ['rp', 'Regional']] as const).map(([id, label]) => (
            <Pressable key={id} onPress={() => setTab(id)} style={[s.tab, tab === id && s.tabActive]}>
              <Text style={[s.tabText, tab === id && { color: BLUE }]}>{label}</Text>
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
        <View style={{ paddingVertical: 8, paddingHorizontal: 12 }}>
          {Object.entries(colors).map(([zone, color]) => (
            <View key={zone} style={s.row}>
              <View style={[s.swatch, { backgroundColor: color, borderColor: color === '#ffffff' || color === '#fdf02a' ? '#d1d5db' : 'rgba(0,0,0,0.1)' }]} />
              <Text style={s.zone}>{zone}</Text>
            </View>
          ))}
        </View>
      )}
      </ScrollView>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  // web: fixed, bottom 6.2rem, left 0.75rem, 260 wide, purple-tinted border
  panel: { position: 'absolute', left: 12, width: 260, maxHeight: '60%', zIndex: 46, elevation: 12 },
  inner: { backgroundColor: 'rgba(255,255,255,0.97)', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#e6e9ee', flexShrink: 1 },
  tail: {
    position: 'absolute', bottom: -8, left: 20, width: 0, height: 0, zIndex: 2,
    borderLeftWidth: 8, borderRightWidth: 8, borderTopWidth: 8,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#fff',
  },
  // White header with a thin line underneath (as the Measure tool)
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: '#eef0f3',
  },
  title: { fontSize: 14, fontFamily: fonts.bold, color: '#14181f' },
  // Grey track, selected tab white with blue text (as the Land Insights switch)
  tabs: { flexDirection: 'row', backgroundColor: '#f3f4f6', borderRadius: 12, padding: 4, gap: 4, marginHorizontal: 12, marginTop: 10 },
  tab: { flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: 'center' },
  tabActive: { backgroundColor: '#fff', elevation: 2, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
  tabText: { fontSize: 12, fontFamily: fonts.bold, color: '#6b7380' },
  // Small capitals in brand blue (same blue as the side-bar borders)
  sub: { paddingHorizontal: 16, paddingTop: 10, fontSize: 10, fontFamily: fonts.bold, color: BLUE, textTransform: 'uppercase', letterSpacing: 0.5 },
  empty: { padding: 24, fontSize: 12, color: '#6b7380', textAlign: 'center', fontFamily: fonts.regular },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 8 },
  swatch: { width: 15, height: 15, borderRadius: 3, borderWidth: 1.5 },
  zone: { flex: 1, fontSize: 12, color: '#4a5260', fontFamily: fonts.semibold },
  // MIDC / electric lines (web legend): 16 × 12 samples, 11px labels, a line under each block
  extra: { paddingTop: 10, paddingBottom: 8, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#eef0f3' },
  midcRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingBottom: 10 },
  extraSwatch: { width: 16, height: 12, borderRadius: 3, borderWidth: 1.5, flexShrink: 0 },
  extraText: { flexShrink: 1, fontSize: 11, lineHeight: 14, color: '#4a5260', fontFamily: fonts.semibold },
  voltGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
  voltItem: { width: '47%', flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 22 },
  voltNote: { marginTop: 2, fontSize: 10.5, lineHeight: 14, color: '#6b7380', fontFamily: fonts.regular },
});
