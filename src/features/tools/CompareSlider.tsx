import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { useMapState } from '@/map/MapContext';
import { PlotMap } from '@/map/PlotMap';
import { fonts } from '@/lib/fonts';

/**
 * Before/after slider, same as the web (Mobilecompareslider.jsx): above the line the map without the
 * DP / RP layers, below it the map with them; the basemap is the same on both sides. The web
 * scissor-clips plu1_fill → geoserver-dp-layer in the GL canvas; MapLibre native has no custom GL
 * layers, so the same PlotMap component (variant="compare", without those layers) is shown in a clip
 * box above the line. Its camera follows the main map on every frame, so both stay aligned.
 * Touches pass through to the main map, so panning, zooming and the map buttons keep working.
 */
export function CompareSlider({ top, bottom, showUserLocation }: { top: number; bottom: number; showUserLocation?: boolean }) {
  const m = useMapState();
  const open = m.tool === 'compare';
  const { height: windowH } = useWindowDimensions();
  // Height of the map area (the copy is full map size, so it lines up with the main map)
  const [areaH, setAreaH] = useState(windowH);
  const height = areaH;
  const [y, setY] = useState(height / 2);
  const cam = useRef<CameraRef>(null);
  const [initial, setInitial] = useState<{ center: [number, number]; zoom: number } | null>(null);

  useEffect(() => {
    if (!open) { m.viewSync.current = null; return; }
    setY(height / 2);
    setInitial({ center: m.getCenter(), zoom: m.getZoom() });
    m.viewSync.current = ({ center, zoom, bearing }) => cam.current?.jumpTo({ center, zoom, bearing });
    return () => { m.viewSync.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The Compare button shows only at zoom >= 15 with DP or RP on (MapControls, like the web). When that
  // stops being true the button disappears, so close compare too instead of leaving it open with no way out.
  const available = m.atPlotZoom && (m.dpVisible || m.visibility.rp);
  useEffect(() => {
    if (open && !available) m.setTool('none');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, available]);

  // Built once per opening: dragging only changes the clip box, never re-renders the map copy
  const copy = useMemo(() => initial && (
    <PlotMap variant="compare" compareCameraRef={cam} compareInitialView={initial} showUserLocation={showUserLocation} />
  ), [initial, showUserLocation]);

  if (!open || !initial) return null;
  const clamp = (v: number) => Math.max(top + 5, Math.min(height - bottom - 20, v));

  return (
    <>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}
        onLayout={(e) => setAreaH(e.nativeEvent.layout.height)} />
      {/* Above the line: the map without DP / RP. The copy is full map size and pinned to the top, so it
          lines up pixel for pixel with the main map; only the clip box's bottom edge moves. */}
      <View pointerEvents="none" style={[s.clip, { height: y }]}>
        <View style={[s.copy, { height }]}>{copy}</View>
      </View>

      {/* web MobileCompareSlider: thin line with a ▲▼ handle in the middle */}
      <View pointerEvents="none" style={[s.line, { top: y - 0.75 }]} />
      <View
        style={[s.handle, { top: y - 20 }]}
        hitSlop={16}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderMove={(e) => setY(clamp(e.nativeEvent.pageY))}
      >
        <Text style={s.arrow}>▲</Text>
        <Text style={s.arrow}>▼</Text>
      </View>
      <HintBadge top={top + 24} />
    </>
  );
}

/** "↕️ Drag up/down to compare" for the first 4 seconds */
function HintBadge({ top }: { top: number }) {
  const [show, setShow] = useState(true);
  const [bob] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const t = setTimeout(() => setShow(false), 4000);
    const loop = Animated.loop(Animated.timing(bob, { toValue: 1, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => { clearTimeout(t); loop.stop(); };
  }, [bob]);
  if (!show) return null;
  return (
    <View pointerEvents="none" style={[s.hintWrap, { top }]}>
      <View style={s.hint}>
        <Animated.Text style={{ fontSize: 16, transform: [{ translateY: bob.interpolate({ inputRange: [0, 0.5, 1], outputRange: [-3, 3, -3] }) }] }}>↕️</Animated.Text>
        <Text style={s.hintText}>Drag up/down to compare</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  clip: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden', zIndex: 20 },
  copy: { position: 'absolute', top: 0, left: 0, right: 0 },
  line: { position: 'absolute', left: 0, right: 0, height: 1.5, backgroundColor: 'rgba(31,41,55,0.6)', zIndex: 21 },
  handle: { position: 'absolute', left: '50%', marginLeft: -12, width: 24, height: 40, alignItems: 'center', justifyContent: 'center', zIndex: 22 },
  arrow: { fontSize: 18, lineHeight: 17, color: '#1f2937' },
  hintWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50, elevation: 12 },
  hint: {
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#f9a8d4',
    paddingHorizontal: 12, paddingVertical: 6, elevation: 10, shadowColor: '#ec4899', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 },
  },
  hintText: { fontSize: 11, fontFamily: fonts.bold, color: '#db2777' },
});
