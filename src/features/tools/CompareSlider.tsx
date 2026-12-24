import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ChevronsUpDown, MoveVertical } from 'lucide-react-native';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { useMapState } from '@/map/MapContext';
import { PlotMap } from '@/map/PlotMap';
import { fonts } from '@/lib/fonts';
import { analytics } from '@/lib/analytics';

/**
 * Before/after slider, same as the web (Mobilecompareslider.jsx): above the line the map without the
 * DP / RP layers, below it the map with them; the basemap is the same on both sides. The web
 * scissor-clips plu1_fill → geoserver-dp-layer in the GL canvas; MapLibre native has no custom GL
 * layers, so the same PlotMap component (variant="compare", without those layers) is shown in a clip
 * box above the line. Its camera follows the main map on every frame, so both stay aligned.
 * Touches pass through to the main map, so panning, zooming and the map buttons keep working.
 * Look: PlotMitra Prototype v2 — blue line, round handle, "Basemap" / "DP layer" labels on the line.
 * `hideHint`: the base map menu or the Legend is open (the design hides the hint then, for good).
 */
const BLUE = '#004aad';

export function CompareSlider({ top, bottom, showUserLocation, hideHint }: {
  top: number; bottom: number; showUserLocation?: boolean; hideHint?: boolean;
}) {
  const m = useMapState();
  const open = m.tool === 'compare';
  // DP or RP on: something to compare. Plot zoom: those layers are drawn (minzoom 15). Below it the split
  // hides and comes back on zooming in (design); it only switches off when DP and RP are both off.
  const hasLayers = m.dpVisible || m.visibility.rp;
  // From zoom 14, like its Compare button (design cmpOn)
  const shown = open && m.atDpZoom && hasLayers;
  const { height: windowH } = useWindowDimensions();
  // Height of the map area (the copy is full map size, so it lines up with the main map)
  const [areaH, setAreaH] = useState(windowH);
  const height = areaH;
  const [y, setY] = useState(height / 2);
  const cam = useRef<CameraRef>(null);
  const [initial, setInitial] = useState<{ center: [number, number]; zoom: number } | null>(null);
  // "Drag up/down to compare": 4 s after opening, gone sooner on the first drag or the base map menu / Legend
  const [hint, setHint] = useState(false);

  // On open: line in the middle and the hint. Each time the split shows (opened, or zoomed back in):
  // the copy starts at the main map's position. Same render, no extra one.
  const [was, setWas] = useState({ open, shown });
  if (open !== was.open || shown !== was.shown) {
    setWas({ open, shown });
    if (open && !was.open) { setY(height / 2); setHint(true); }
    if (shown && !was.shown) setInitial({ center: m.getCenter(), zoom: m.getZoom() });
    if (!shown) setInitial(null);
  }
  if (hint && (!shown || hideHint)) setHint(false);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), 4000);
    return () => clearTimeout(t);
  }, [hint]);

  // Analytics, as the web app (Compareslider.jsx): compare_open, once each time compare is opened
  useEffect(() => {
    if (!open) return;
    analytics.trackTool('compare_open', 'Compare DP layer',
      { dp_visible: m.dpVisible, rp_visible: m.visibility.rp }, m.getCenter(), m.getZoom());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // While shown, the copy follows the main map on every camera frame
  useEffect(() => {
    if (!shown) { m.setViewSync(null); return; }
    m.setViewSync(({ center, zoom, bearing }) => cam.current?.jumpTo({ center, zoom, bearing }));
    return () => { m.setViewSync(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  // DP and RP both turned off: nothing to compare, so compare switches off (its button is gone too).
  // Zooming out only hides the split; the button comes back blue and the split returns on zooming in.
  useEffect(() => {
    if (open && !hasLayers) m.setTool('none');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hasLayers]);

  // Built once per opening: dragging only changes the clip box, never re-renders the map copy
  const copy = useMemo(() => initial && (
    <PlotMap variant="compare" compareCameraRef={cam} compareInitialView={initial} showUserLocation={showUserLocation} />
  ), [initial, showUserLocation]);

  if (!shown || !initial) return null;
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

      {/* Blue line with a round handle in the middle; "Basemap" above it, "DP layer" below it (design) */}
      <View pointerEvents="none" style={[s.line, { top: y - 1 }]} />
      <View pointerEvents="none" style={[s.label, s.labelTop, { top: y - 26 }]}><Text style={s.labelTopText}>Basemap</Text></View>
      <View pointerEvents="none" style={[s.label, s.labelBottom, { top: y + 8 }]}><Text style={s.labelBottomText}>DP layer</Text></View>
      <View
        style={[s.handle, { top: y - 18 }]}
        hitSlop={16}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={() => setHint(false)}
        onResponderMove={(e) => setY(clamp(e.nativeEvent.pageY))}
      >
        <ChevronsUpDown size={18} color={BLUE} strokeWidth={2.4} />
      </View>
      {hint && (
        <View pointerEvents="none" style={[s.hintWrap, { top: top + 24 }]}>
          <View style={s.hint}>
            <MoveVertical size={12} color={BLUE} strokeWidth={2.6} />
            <Text style={s.hintText}>Drag up/down to compare</Text>
          </View>
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  clip: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden', zIndex: 20 },
  copy: { position: 'absolute', top: 0, left: 0, right: 0 },
  line: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: BLUE, zIndex: 21 },
  handle: {
    position: 'absolute', left: '50%', marginLeft: -18, width: 36, height: 36, borderRadius: 18, zIndex: 22, elevation: 6,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 2, borderColor: BLUE,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 },
  },
  label: { position: 'absolute', left: 10, zIndex: 22, elevation: 5, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  labelTop: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6e9ee' },
  labelBottom: { backgroundColor: BLUE },
  labelTopText: { fontSize: 11, fontFamily: fonts.bold, color: '#14181f' },
  labelBottomText: { fontSize: 11, fontFamily: fonts.bold, color: '#fff' },
  hintWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50, elevation: 12 },
  hint: {
    flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#fff', borderRadius: 999, borderWidth: 1, borderColor: '#cfdcf0',
    paddingHorizontal: 12, paddingVertical: 6, elevation: 6, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
  },
  hintText: { fontSize: 11, fontFamily: fonts.bold, color: BLUE },
});
