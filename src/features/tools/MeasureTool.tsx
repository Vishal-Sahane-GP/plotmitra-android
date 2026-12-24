import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import Svg, { Circle, Path, Polygon, Rect } from 'react-native-svg';
import { area as turfArea, distance as turfDistance, midpoint, point, polygon } from '@turf/turf';
import { ChevronDown, X } from 'lucide-react-native';
import { Sheet } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { useMapState } from '@/map/MapContext';
import { events } from '@/lib/events';
import { analytics } from '@/lib/analytics';

// Look, wording and number formats: PlotMitra Prototype v2 (design/design.html, measureVals):
// a Distance / Area switch, one large result in a unit you can change, lengths on every side,
// Undo · Clear · Done while measuring, then Copy · Share · New measurement.

const BLUE = '#004aad';

/** "210 m" under 1 km, else "1.24 km" */
const fmtDistance = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(2)} km`);
/** Hectares with 2 decimals ("0.42 ha"); under 0.01 ha in m² so it never reads "0.00 ha" */
export const fmtArea = (m2: number) => (m2 < 100 ? `${Math.round(m2)} m²` : `${(m2 / 10_000).toFixed(2)} ha`);

/** Whole number with Indian digit grouping: 1,23,456 (not relying on Intl, which Hermes may lack) */
const groupIN = (v: number) => {
  const s = String(Math.round(v));
  if (s.length <= 3) return s;
  return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`;
};
/** Design's value format: 100+ whole and grouped, 10–99 one decimal, under 10 two decimals */
const fmtValue = (v: number) => (v >= 100 ? groupIN(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

type Mode = 'dist' | 'area';
const UNITS: Record<Mode, [string, number][]> = {
  dist: [['m', 1], ['km', 1000], ['ft', 0.3048]],
  area: [['m²', 1], ['guntha', 101.17], ['acre', 4046.86], ['ha', 10000], ['sq ft', 0.092903]],
};

export function MeasureTool() {
  const m = useMapState();
  const insets = useSafeAreaInsets();
  const open = m.tool === 'measure';
  const [points, setPoints] = useState<[number, number][]>([]);
  const [finished, setFinished] = useState(false);
  const [mode, setMode] = useState<Mode>('dist');
  const [unitIdx, setUnitIdx] = useState<number | null>(null);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sheetH, setSheetH] = useState(0);
  // Where the unit chip's top sits inside the sheet, so the unit menu can open just above it
  const [rowY, setRowY] = useState(0);
  const [chipY, setChipY] = useState(0);
  // Opened from Land Insights ("Draw an area"): Area mode, and "Check this area" once done
  const [forInsights, setForInsights] = useState(false);
  useEffect(() => events.measureForInsights.on(() => {
    setForInsights(true); setMode('area'); setUnitIdx(null); setUnitsOpen(false); setPoints([]); setFinished(false);
  }), []);
  // Plot selected when Measure opened: its boundary, for "Use this plot's boundary" (design)
  const [plotRing, setPlotRing] = useState<{ ring: [number, number][]; label: string } | null>(null);
  useEffect(() => events.measurePlot.on((p) => setPlotRing(p)), []);
  // Latest value for the map-tap handler, updated after each render (before any tap can read it)
  const finishedRef = useRef(false);
  useEffect(() => { finishedRef.current = finished; });

  // On close, reset everything in the same render (no extra render from an effect)
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) { setPoints([]); setFinished(false); setMode('dist'); setUnitIdx(null); setUnitsOpen(false); setForInsights(false); setPlotRing(null); }
  }

  // Each tap on the map adds a point straight away (no double tap: the design finishes with Done)
  useEffect(() => {
    if (!open) { m.setOverlay('measure', null); return; }
    const release = m.claimPress(({ lngLat }) => {
      if (finishedRef.current) return;
      setPoints((p) => [...p, lngLat]);
    });
    return () => release();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(t);
  }, [toast]);

  const isArea = mode === 'area';
  const n = points.length;
  const closed = isArea && n >= 3;

  const calc = useMemo(() => {
    const segs: [[number, number], [number, number]][] = [];
    for (let i = 0; i < n - 1; i++) segs.push([points[i], points[i + 1]]);
    if (closed) segs.push([points[n - 1], points[0]]);
    const lens = segs.map(([a, b]) => turfDistance(point(a), point(b), { units: 'kilometers' }));
    const totalKm = lens.reduce((t, l) => t + l, 0);
    const areaM2 = closed ? turfArea(polygon([[...points, points[0]]])) : 0;
    return { segs, lens, totalKm, areaM2 };
  }, [points, n, closed]);

  const units = UNITS[mode];
  const ui = unitIdx != null ? unitIdx % units.length : (!isArea && calc.totalKm >= 1 ? 1 : 0);
  const [unitLabel, unitFactor] = units[ui];
  const hasVal = isArea ? n >= 3 : n >= 2;
  const value = hasVal ? `${fmtValue((isArea ? calc.areaM2 : calc.totalKm * 1000) / unitFactor)} ${unitLabel}` : '';
  const sub = isArea
    ? `Perimeter ${fmtDistance(calc.totalKm)} · ${n} corners`
    : `Total of ${n - 1} segment${n > 2 ? 's' : ''}`;
  const hint = n === 0 ? (isArea ? (forInsights ? 'Tap the corners of the area to check' : 'Tap the corners of the land') : 'Tap the map to start')
    : isArea ? `Add ${3 - n} more corner${3 - n > 1 ? 's' : ''}` : 'Tap the next point';
  const hintSub = n === 0 ? 'Points join with a line as you tap' : 'Undo removes the last point';
  const canDone = hasVal && !finished;
  const canEdit = n > 0 && !finished;

  useEffect(() => {
    if (!open) return;
    const pills: { coord: [number, number]; text: string; solid?: boolean }[] = n >= 2
      ? calc.segs.map(([a, b], i) => ({
        coord: midpoint(point(a), point(b)).geometry.coordinates as [number, number],
        text: fmtDistance(calc.lens[i]),
      }))
      : [];
    if (closed) {
      const c: [number, number] = [points.reduce((t, p) => t + p[0], 0) / n, points.reduce((t, p) => t + p[1], 0) / n];
      pills.push({ coord: c, text: value, solid: true });
    }
    m.setOverlay('measure', {
      color: BLUE,
      points,
      vertices: true,
      casing: true,
      line: n >= 2 ? (closed ? [...points, points[0]] : points) : null,
      polygon: closed ? [...points, points[0]] : null,
      pills,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, mode, value, open]);

  const close = () => m.setTool('none');
  const pickMode = (k: Mode) => { if (k === mode) return; setMode(k); setUnitIdx(null); setUnitsOpen(false); setFinished(false); };
  const undo = () => { if (canEdit) setPoints((p) => p.slice(0, -1)); };
  const clear = () => { if (canEdit) { setPoints([]); setFinished(false); } };
  const done = () => {
    if (!canDone) return;
    setFinished(true); setUnitsOpen(false);
    // Analytics, as the web app (DesktopMeasureTool.jsx): measure_done
    analytics.trackTool('measure_done', isArea ? 'Measure area' : 'Measure distance', {
      mode: isArea ? 'area' : 'distance',
      value,                                         // as shown, e.g. "1.25 km" or "3.4 acre"
      distance_m: Math.round(calc.totalKm * 1000),   // total length / perimeter
      area_m2: isArea ? Math.round(calc.areaM2) : null,
      points: n,
      from_plot: !!plotRing && points === plotRing.ring,   // "Measure Gut …" instead of tapping corners
    }, points[0], m.getZoom());
  };

  // The plot's corners as an Area measurement (Undo / Clear / Done work as after tapping them)
  const applyPlot = () => {
    if (!plotRing) return;
    setMode('area'); setUnitIdx(null); setUnitsOpen(false); setFinished(false); setPoints(plotRing.ring);
  };
  const startNew = () => { setPoints([]); setFinished(false); setUnitsOpen(false); };
  // Back to Land Insights with this shape ("Custom area · <value>")
  const checkArea = () => {
    // Analytics, as the web app: measure_check_land
    analytics.trackTool('measure_check_land', 'Check measured land',
      { value, area_m2: Math.round(calc.areaM2), points: n }, points[0], m.getZoom());
    events.checkArea.emit({ pts: points, label: value });
  };
  const showCheck = isArea && closed;
  const copy = async () => {
    try { await Clipboard.setStringAsync(value); } catch { return; }
    setToast(`Copied: ${value}`);
  };
  const share = () => {
    const msg = isArea ? `Area: ${value} (perimeter ${fmtDistance(calc.totalKm)})` : `Distance: ${value}`;
    Share.share({ message: msg }).catch(() => { });
  };

  return (
    <>
      {open && toast && (
        <View pointerEvents="none" style={[s.toastWrap, { bottom: sheetH + 12 }]}>
          <Text style={s.toast}>{toast}</Text>
        </View>
      )}
      <Sheet visible={open} onClose={close} swipe bottom={0} backdrop={false} zIndex={60} elevation={20} onHeight={setSheetH}
        style={s.sheet}>
        <View style={[s.body, { paddingBottom: 12 + insets.bottom }]}>
          {/* Distance / Area switch, × on its right */}
          <View style={s.topRow}>
            <View style={s.segment}>
              <ModeTab label="Distance" on={!isArea} onPress={() => pickMode('dist')} d="M3 17 17 3M7 17l-2-2M11 13l-2-2M15 9l-2-2" />
              <ModeTab label="Area" on={isArea} onPress={() => pickMode('area')} d="M4 6l14-2 2 14-14 2z" />
            </View>
            <Pressable onPress={close} hitSlop={8} accessibilityLabel="Close" style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
              <X size={14} color="#4a5260" strokeWidth={2.6} />
            </Pressable>
          </View>

          {/* Result, or the next-step hint */}
          {hasVal ? (
            <View style={s.resultRow} onLayout={(e) => setRowY(e.nativeEvent.layout.y)}>
              <View style={s.textCol}>
                <Text style={s.value} numberOfLines={1}>{value}</Text>
                <Text style={s.sub}>{sub}</Text>
              </View>
              <Pressable onPress={() => setUnitsOpen((o) => !o)} hitSlop={6} accessibilityLabel="Change unit"
                onLayout={(e) => setChipY(e.nativeEvent.layout.y)}
                style={({ pressed }) => [s.unitChip, pressed && { backgroundColor: '#f1f6fd' }]}>
                <Text style={s.unitChipText}>{unitLabel}</Text>
                <ChevronDown size={12} color={BLUE} strokeWidth={2.6} style={unitsOpen ? { transform: [{ rotate: '180deg' }] } : undefined} />
              </Pressable>
            </View>
          ) : (
            <View style={s.hintRow}>
              <View style={s.textCol}>
                <Text style={s.hint}>{hint}</Text>
                <Text style={s.sub}>{hintSub}</Text>
              </View>
              {/* Design: "Measure Gut 260" pill on the right, before the first tap */}
              {n === 0 && plotRing && (
                <Pressable onPress={applyPlot} hitSlop={6} accessibilityLabel={`Measure ${plotRing.label}`}
                  style={({ pressed }) => [s.plotChip, pressed && { backgroundColor: '#f1f6fd' }]}>
                  <Svg width={12} height={12} viewBox="0 0 24 24">
                    <Polygon points="4,6 18,4 20,18 6,20" fill="#ffce10" stroke={BLUE} strokeWidth={2} />
                  </Svg>
                  <Text style={s.plotChipText} numberOfLines={1}>Measure {plotRing.label}</Text>
                </Pressable>
              )}
            </View>
          )}

          {/* Buttons */}
          {!finished ? (
            <View style={s.btnRow}>
              <Pressable onPress={undo} disabled={!canEdit} accessibilityLabel="Undo"
                style={({ pressed }) => [s.btnOutline, s.undo, { opacity: canEdit ? 1 : 0.4 }, pressed && s.pressedOutline]}>
                <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M9 14 4 9l5-5" />
                  <Path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
                </Svg>
              </Pressable>
              <Pressable onPress={clear} disabled={!canEdit}
                style={({ pressed }) => [s.btnOutline, { flex: 1, opacity: canEdit ? 1 : 0.4 }, pressed && s.pressedOutline]}>
                <Text style={s.btnOutlineText}>Clear</Text>
              </Pressable>
              <Pressable onPress={done} disabled={!canDone}
                style={({ pressed }) => [s.btnSolid, { flex: 1.4, backgroundColor: canDone ? BLUE : '#eef0f3' }, pressed && canDone && { opacity: 0.88 }]}>
                <Text style={[s.btnSolidText, { color: canDone ? '#fff' : '#6b7380' }]}>Done</Text>
              </Pressable>
            </View>
          ) : (
            <View style={s.btnRow}>
              <Pressable onPress={copy} style={({ pressed }) => [s.btnOutline, s.iconBtn, pressed && s.pressedOutline]}>
                <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <Rect x={9} y={9} width={12} height={12} rx={2} />
                  <Path d="M5 15V5a2 2 0 0 1 2-2h10" />
                </Svg>
                <Text style={s.btnOutlineText}>Copy</Text>
              </Pressable>
              <Pressable onPress={share} style={({ pressed }) => [s.btnOutline, s.iconBtn, pressed && s.pressedOutline]}>
                <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <Circle cx={18} cy={5} r={3} />
                  <Circle cx={6} cy={12} r={3} />
                  <Circle cx={18} cy={19} r={3} />
                  <Path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
                </Svg>
                <Text style={s.btnOutlineText}>Share</Text>
              </Pressable>
              <Pressable onPress={showCheck ? checkArea : startNew} style={({ pressed }) => [s.btnSolid, { flex: 1.6, backgroundColor: BLUE }, pressed && { opacity: 0.88 }]}>
                <Text style={[s.btnSolidText, { color: '#fff' }]}>{showCheck ? 'Check this land' : 'New measurement'}</Text>
              </Pressable>
            </View>
          )}
        </View>
      </Sheet>
      {/* Unit menu: opens just above the unit chip (drawn outside the sheet so it is not clipped) */}
      {open && unitsOpen && hasVal && sheetH > 0 && (
        <View accessibilityRole="radiogroup" style={[s.unitMenu, { bottom: sheetH - (rowY + chipY) + 6 }]}>
          {units.map(([label], i) => {
            const on = i === ui;
            return (
              <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: on }}
                onPress={() => { setUnitIdx(i); setUnitsOpen(false); }}
                style={({ pressed }) => [s.unitOpt, { backgroundColor: on ? '#eef3fb' : pressed ? '#f5f7fa' : 'transparent' }]}>
                <View style={[s.ring, { borderColor: on ? BLUE : '#b8c0cc' }]}>
                  <View style={[s.ringDot, { backgroundColor: on ? BLUE : 'transparent' }]} />
                </View>
                <Text style={[s.unitOptText, { color: on ? BLUE : '#374151' }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </>
  );
}

/** One side of the Distance / Area switch: white pill with a shadow when on */
function ModeTab({ label, on, onPress, d }: { label: string; on: boolean; onPress: () => void; d: string }) {
  const c = on ? BLUE : '#6b7380';
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.tab, on && s.tabOn]}>
      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
        <Path d={d} stroke={c} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Text style={[s.tabText, { color: c }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#fff',
    boxShadow: '0px -6px 20px rgba(0,0,0,0.18)',
  },
  body: { paddingHorizontal: 12, paddingTop: 8, gap: 8 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segment: { flex: 1, flexDirection: 'row', backgroundColor: '#f1f3f6', borderRadius: 10, padding: 3 },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 28, borderRadius: 8 },
  tabOn: { backgroundColor: '#fff', boxShadow: '0px 1px 3px rgba(0,0,0,0.12)' },
  tabText: { fontSize: 12, fontFamily: fonts.bold },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  textCol: { flex: 1, minWidth: 0, gap: 2 },
  value: { fontSize: 20, lineHeight: 24, fontFamily: fonts.extrabold, color: '#14181f' },
  sub: { fontSize: 12, fontFamily: fonts.medium, color: '#6b7380' },
  hint: { fontSize: 14, fontFamily: fonts.bold, color: '#14181f' },
  unitChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingLeft: 12, paddingRight: 8,
    borderRadius: 999, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff',
  },
  unitChipText: { fontSize: 12, fontFamily: fonts.extrabold, color: BLUE },
  unitMenu: {
    position: 'absolute', right: 12, width: 140, backgroundColor: '#fff', borderRadius: 12, padding: 4,
    boxShadow: '0px 6px 20px rgba(0,0,0,0.2)', zIndex: 61, elevation: 24,
  },
  unitOpt: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 36, paddingHorizontal: 10, borderRadius: 8 },
  ring: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  ringDot: { width: 8, height: 8, borderRadius: 4 },
  unitOptText: { fontSize: 13, fontFamily: fonts.bold },
  btnRow: { flexDirection: 'row', gap: 8 },
  btnOutline: {
    height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
  },
  pressedOutline: { backgroundColor: '#f1f6fd' },
  undo: { width: 44 },
  iconBtn: { flex: 1, flexDirection: 'row', gap: 6 },
  btnOutlineText: { fontSize: 12, fontFamily: fonts.bold, color: BLUE },
  btnSolid: { height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  btnSolidText: { fontSize: 12, fontFamily: fonts.bold },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  plotChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '50%', height: 30,
    paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff',
  },
  plotChipText: { flexShrink: 1, fontSize: 12, fontFamily: fonts.bold, color: BLUE },
  toastWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 200, elevation: 30 },
  toast: {
    backgroundColor: '#14181f', color: '#fff', fontSize: 13, fontFamily: fonts.semibold,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, overflow: 'hidden',
  },
});
