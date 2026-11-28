import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { area as turfArea, distance as turfDistance, point, polygon } from '@turf/turf';
import { Ruler } from 'lucide-react-native';
import { Button, C, CloseButton, Sheet } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { useMapState } from '@/map/MapContext';

const fmtDistance = (km: number) => (km < 1 ? `${(km * 1000).toFixed(1)} m` : `${km.toFixed(3)} km`);
const fmtArea = (m2: number) => (m2 < 1_000_000 ? `${m2.toFixed(1)} m²` : `${(m2 / 1_000_000).toFixed(3)} km²`);

/** Distance & area measurement: tap points, then Finish */
export function MeasureTool({ bottom }: { bottom: number }) {
  const m = useMapState();
  const open = m.tool === 'measure';
  const [points, setPoints] = useState<[number, number][]>([]);
  const [finished, setFinished] = useState(false);
  const finishedRef = useRef(false);
  finishedRef.current = finished;

  useEffect(() => {
    if (!open) { setPoints([]); setFinished(false); m.setOverlay('measure', null); return; }
    return m.claimPress(({ lngLat }) => {
      if (!finishedRef.current) setPoints((p) => [...p, lngLat]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const { distance, area } = useMemo(() => {
    let d = 0;
    for (let i = 0; i < points.length - 1; i++) d += turfDistance(point(points[i]), point(points[i + 1]), { units: 'kilometers' });
    const a = points.length >= 3 ? turfArea(polygon([[...points, points[0]]])) : null;
    return { distance: d, area: a };
  }, [points]);

  useEffect(() => {
    if (!open) return;
    m.setOverlay('measure', {
      color: C.purple,
      points,
      dashed: !finished,
      line: points.length >= 2 ? (finished ? [...points, points[0]] : points) : null,
      polygon: points.length >= 3 ? [...points, points[0]] : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, finished, open]);

  const close = () => m.setTool('none');
  const clear = () => { setPoints([]); setFinished(false); };

  return (
    <Sheet visible={open} onClose={close} bottom={bottom} backdrop={false} zIndex={50}>
      <View style={s.header}>
        <View style={s.headLeft}><Ruler size={16} color="#fff" /><Text style={s.headTitle}>Measure Tool</Text></View>
        <CloseButton onPress={close} size={28} />
      </View>
      <View style={s.body}>
        {points.length === 0 && <Text style={s.hint}>Tap on the map to add points</Text>}
        {points.length >= 3 && !finished && <Text style={s.hintStrong}>Tap Finish to close the shape</Text>}
        {points.length > 0 && (
          <View style={s.rowBetween}>
            <Text style={s.label}>Points added</Text>
            <Text style={s.count}>{points.length}</Text>
          </View>
        )}
        {distance > 0 && <Stat label="Distance" value={fmtDistance(distance)} />}
        {area != null && area > 0 && <Stat label="Area" value={fmtArea(area)} />}
        <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
          {points.length > 0 && <Button label="Clear" variant="outline" color={C.purple} style={{ flex: 1, height: 40 }} onPress={clear} />}
          <Button label={finished ? 'Finished ✓' : 'Finish'} style={{ flex: 1, height: 40 }} color={C.purple}
            disabled={points.length < 3 || finished} onPress={() => setFinished(true)} />
        </View>
      </View>
    </Sheet>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={s.statValue}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.purple },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headTitle: { color: '#fff', fontSize: 14, fontFamily: fonts.bold },
  body: { padding: 16, gap: 12 },
  hint: { textAlign: 'center', fontSize: 12, color: '#9ca3af', fontFamily: fonts.regular, paddingVertical: 6 },
  hintStrong: { textAlign: 'center', fontSize: 12, color: C.purple, fontFamily: fonts.semibold },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 12, color: '#9ca3af', fontFamily: fonts.regular },
  count: { fontSize: 12, fontFamily: fonts.bold, color: '#9333ea', backgroundColor: '#faf5ff', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  stat: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  statLabel: { fontSize: 10, fontFamily: fonts.bold, color: '#9333ea', textTransform: 'uppercase', letterSpacing: 0.5 },
  statValue: { fontSize: 15, fontFamily: fonts.bold, color: '#1f2937', marginTop: 2 },
});
