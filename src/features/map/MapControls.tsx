import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { Check, LocateFixed, Map as MapIcon, MessageCircle, Mountain, Ruler } from 'lucide-react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { RoundButton } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { useMapState, type Tool } from '@/map/MapContext';

export function MapControls({ top, bottom, onChat, onToolToggle, onLocated }: {
  top: number; bottom: number; onChat: () => void; onToolToggle: (t: Tool) => void; onLocated: () => void;
}) {
  const m = useMapState();
  const [basemapOpen, setBasemapOpen] = useState(false);
  const showDpControls = m.atPlotZoom && (m.dpVisible || m.visibility.rp);

  const locate = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return;
    onLocated();
    const pos = await Location.getLastKnownPositionAsync() ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    if (pos) m.flyTo([pos.coords.longitude, pos.coords.latitude], 16, 1500);
  };

  const icon = (on: boolean) => (on ? '#fff' : '#374151');

  return (
    <>
      <View style={[s.column, { top }]} pointerEvents="box-none">
        <RoundButton onPress={() => setBasemapOpen(!basemapOpen)} active={basemapOpen} label="Base map">
          <MapIcon size={20} color={icon(basemapOpen)} />
        </RoundButton>
        <RoundButton onPress={() => onToolToggle('measure')} active={m.tool === 'measure'} label="Measure">
          <Ruler size={17} color={icon(m.tool === 'measure')} />
        </RoundButton>
        <RoundButton onPress={() => onToolToggle('slope')} active={m.tool === 'slope'} label="Elevation profile">
          <Mountain size={18} color={icon(m.tool === 'slope')} />
        </RoundButton>
        <RoundButton onPress={locate} label="My location">
          <LocateFixed size={18} color="#374151" />
        </RoundButton>
        {showDpControls && <OpacitySlider />}
        {showDpControls && (
          <RoundButton onPress={() => onToolToggle('compare')} active={m.tool === 'compare'} label="Compare">
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path d="M7 16l-4-4 4-4" stroke={icon(m.tool === 'compare')} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M17 8l4 4-4 4" stroke={icon(m.tool === 'compare')} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Line x1="3" y1="12" x2="21" y2="12" stroke={icon(m.tool === 'compare')} strokeWidth={2} strokeDasharray="3 2.5" />
            </Svg>
          </RoundButton>
        )}
      </View>

      <RoundButton onPress={onChat} label="Land assistant" style={[s.chat, { bottom }]}>
        <MessageCircle size={20} color="#374151" />
      </RoundButton>

      {basemapOpen && (
        <>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setBasemapOpen(false)} />
          <View style={[s.basemap, { top }]}>
            <Text style={s.basemapTitle}>Base Map</Text>
            {([['osm', '🗺️', 'Topo'], ['satellite', '🛰️', 'Satellite']] as const).map(([k, e, l]) => {
              const on = m.basemap === k;
              return (
                <Pressable key={k} onPress={() => { m.setBasemap(k); setBasemapOpen(false); }} style={[s.option, on && s.optionOn]}>
                  <Text style={{ fontSize: 16 }}>{e}</Text>
                  <Text style={[s.optionText, on && { color: '#1d4ed8' }]}>{l}</Text>
                  {on && <Check size={12} color="#3b82f6" style={{ marginLeft: 'auto' }} />}
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </>
  );
}

/** Vertical 0–100 slider for DP / RP opacity */
function OpacitySlider() {
  const m = useMapState();
  const H = 100;
  const set = (y: number) => m.setOpacity(Math.round(Math.max(0, Math.min(1, 1 - y / H)) * 20) / 20);
  return (
    <View style={s.slider}>
      <Text style={s.sliderValue}>{Math.round(m.opacity * 100)}</Text>
      <View
        style={{ height: H, width: 36, alignItems: 'center' }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => set(e.nativeEvent.locationY)}
        onResponderMove={(e) => set(e.nativeEvent.locationY)}
      >
        <View pointerEvents="none" style={s.rail} />
        <View pointerEvents="none" style={[s.fill, { height: `${m.opacity * 100}%` }]} />
        <View pointerEvents="none" style={[s.knob, { bottom: m.opacity * H - 5 }]} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  column: { position: 'absolute', right: 8, zIndex: 40, alignItems: 'center', gap: 10 },
  chat: { position: 'absolute', right: 8, zIndex: 40 },
  basemap: {
    position: 'absolute', right: 58, zIndex: 41, backgroundColor: '#fff', borderRadius: 12, padding: 8, gap: 6,
    minWidth: 140, elevation: 10,
  },
  basemapTitle: { fontSize: 10, fontFamily: fonts.bold, color: '#9ca3af', textTransform: 'uppercase', paddingHorizontal: 4 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#f3f4f6' },
  optionOn: { borderColor: '#3b82f6', backgroundColor: '#eff6ff' },
  optionText: { fontSize: 12, fontFamily: fonts.semibold, color: '#374151' },
  slider: { alignItems: 'center', gap: 4, paddingVertical: 4 },
  sliderValue: { fontSize: 10, fontFamily: fonts.bold, color: '#2563eb', textShadowColor: 'rgba(255,255,255,0.9)', textShadowRadius: 3 },
  rail: { position: 'absolute', top: 0, bottom: 0, width: 10, borderRadius: 5, backgroundColor: 'rgba(156,163,175,0.6)' },
  fill: { position: 'absolute', bottom: 0, width: 10, borderRadius: 5, backgroundColor: '#3b82f6' },
  knob: { position: 'absolute', width: 16, height: 10, borderRadius: 3, backgroundColor: '#2563eb', borderWidth: 2, borderColor: '#fff' },
});

