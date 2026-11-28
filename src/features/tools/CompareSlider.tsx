import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Camera, Layer, Map, RasterSource, type CameraRef } from '@maplibre/maplibre-react-native';
import { BASE_STYLE, BASEMAPS } from '@/map/layers';
import { useMapState } from '@/map/MapContext';
import { fonts } from '@/lib/fonts';

/**
 * Before/after slider: above the line the map shows the basemap only, below it the DP layers.
 * The web app clips the GL canvas; natively we lay a second, basemap-only map over the top part
 * and keep its camera in step with the main map.
 */
export function CompareSlider({ top, bottom }: { top: number; bottom: number }) {
  const m = useMapState();
  const open = m.tool === 'compare';
  const { width, height } = useWindowDimensions();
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

  if (!open || !initial) return null;
  const clamp = (v: number) => Math.max(top + 10, Math.min(height - bottom - 30, v));
  const b = BASEMAPS[m.basemap];

  return (
    <>
      <View pointerEvents="none" style={[s.clip, { height: y }]}>
        <View style={{ width, height }}>
          <Map style={StyleSheet.absoluteFill} mapStyle={BASE_STYLE as any} logo={false} attribution={false}
            compass={false} scaleBar={false} dragPan={false} touchZoom={false} doubleTapZoom={false}
            touchRotate={false} touchPitch={false}>
            <Camera ref={cam} initialViewState={initial} />
            <RasterSource id="cmp-base" tiles={[...b.tiles]} tileSize={256} maxzoom={b.maxzoom}>
              <Layer id="cmp-base-layer" type="raster" />
            </RasterSource>
          </Map>
        </View>
      </View>

      <View pointerEvents="none" style={[s.line, { top: y }]} />
      <View
        style={[s.handle, { top: y - 22 }]}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderMove={(e) => setY(clamp(e.nativeEvent.pageY))}
      >
        <Text style={s.arrows}>⇅</Text>
      </View>
      <View pointerEvents="none" style={[s.tag, { top: y - 30, left: 12 }]}><Text style={s.tagText}>Without DP</Text></View>
      <View pointerEvents="none" style={[s.tag, { top: y + 8, left: 12 }]}><Text style={s.tagText}>With DP</Text></View>
    </>
  );
}

const s = StyleSheet.create({
  clip: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden', zIndex: 20 },
  line: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(31,41,55,0.7)', zIndex: 21 },
  handle: {
    position: 'absolute', alignSelf: 'center', left: '50%', marginLeft: -22, width: 44, height: 44, borderRadius: 22,
    backgroundColor: '#fff', borderWidth: 2, borderColor: '#1f2937', alignItems: 'center', justifyContent: 'center',
    zIndex: 22, elevation: 8,
  },
  arrows: { fontSize: 20, color: '#1f2937', fontFamily: fonts.bold },
  tag: { position: 'absolute', zIndex: 22, backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  tagText: { fontSize: 11, fontFamily: fonts.bold, color: '#1f2937' },
});
