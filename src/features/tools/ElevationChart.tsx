import { useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { fonts } from '@/lib/fonts';

export type ElevPoint = { distance: number; elevation: number };   // distance in metres

export const EL_BLUE = '#004aad';
export const EL_RED = '#e81515';

/** "385 m" / "1.24 km" (PlotMitra Prototype v2) */
export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

/**
 * Elevation profile as in PlotMitra Prototype v2: blue line over a light-blue area, dashed guide lines,
 * "▲ highest" / "▼ lowest" labels, and an A … B distance row under it. Drag a finger across it to scrub.
 */
export function ElevationChart({ data, height = 96, onScrub }: {
  data: ElevPoint[]; height?: number; onScrub?: (index: number | null) => void;
}) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  const maxD = Math.max(1, data[data.length - 1]?.distance ?? 1);
  const elevs = data.map((d) => d.elevation);
  const lowI = elevs.indexOf(Math.min(...elevs));
  const highI = elevs.indexOf(Math.max(...elevs));
  // Room above the highest point (its label) and below the lowest (its label)
  const lo = (elevs[lowI] ?? 0) - Math.max(4, (elevs[highI] - elevs[lowI]) * 0.45);
  const hi = (elevs[highI] ?? 1) + Math.max(4, (elevs[highI] - elevs[lowI]) * 0.55);
  const x = (d: number) => (d / maxD) * width;
  const y = (e: number) => ((hi - e) / Math.max(1, hi - lo)) * height;

  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.distance).toFixed(1)},${y(d.elevation).toFixed(1)}`).join(' ');
  const area = data.length ? `${line} L${width},${height} L0,${height} Z` : '';

  const scrub = (px: number) => {
    if (!data.length || width <= 0) return;
    const d = (Math.max(0, Math.min(width, px)) / width) * maxD;
    let best = 0;
    data.forEach((p, i) => { if (Math.abs(p.distance - d) < Math.abs(data[best].distance - d)) best = i; });
    setActive(best);
    onScrub?.(best);
  };
  const end = () => { setActive(null); onScrub?.(null); };
  const a = active != null ? data[active] : null;

  // Labels sit at the point's x, kept inside the chart (10–90 %)
  const labelLeft = (i: number) => `${Math.max(10, Math.min(90, (x(data[i]?.distance ?? 0) / Math.max(1, width)) * 100))}%` as const;

  return (
    <View>
      <View
        style={[s.chart, { height }]}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => scrub(e.nativeEvent.locationX)}
        onResponderMove={(e) => scrub(e.nativeEvent.locationX)}
        onResponderRelease={end}
        onResponderTerminate={end}
      >
        {width > 0 && data.length > 1 && (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="elevBlue" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={EL_BLUE} stopOpacity={0.16} />
                <Stop offset="1" stopColor={EL_BLUE} stopOpacity={0.05} />
              </LinearGradient>
            </Defs>
            {[0.25, 0.5, 0.75].map((t) => (
              <Line key={t} x1={0} x2={width} y1={height * t} y2={height * t} stroke="#dfe5ee" strokeWidth={1} strokeDasharray="3 4" />
            ))}
            <Path d={area} fill="url(#elevBlue)" />
            <Path d={line} stroke={EL_BLUE} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            {a && (
              <>
                <Line x1={x(a.distance)} x2={x(a.distance)} y1={0} y2={height} stroke={EL_BLUE} strokeWidth={1} strokeDasharray="3 3" />
                <Circle cx={x(a.distance)} cy={y(a.elevation)} r={5} fill="#fff" stroke={EL_BLUE} strokeWidth={2.5} />
              </>
            )}
          </Svg>
        )}
        {width > 0 && data.length > 1 && !a && (
          <>
            <Text pointerEvents="none" style={[s.peak, s.high, { left: labelLeft(highI), top: Math.max(0, y(elevs[highI]) - 18) }]}>
              ▲ {Math.round(elevs[highI])} m
            </Text>
            <Text pointerEvents="none" style={[s.peak, s.low, { left: labelLeft(lowI), top: Math.min(height - 14, y(elevs[lowI]) + 4) }]}>
              ▼ {Math.round(elevs[lowI])} m
            </Text>
          </>
        )}
        {a && width > 0 && (
          <Text pointerEvents="none"
            style={[s.scrubChip, { left: Math.min(Math.max(0, x(a.distance) - 26), Math.max(0, width - 52)), top: Math.max(0, y(a.elevation) - 26) }]}>
            {Math.round(a.elevation)} m
          </Text>
        )}
      </View>
      {/* A … B */}
      <View style={s.axis}>
        <View style={s.axisSide}>
          <View style={[s.badge, { backgroundColor: EL_BLUE }]}><Text style={s.badgeText}>A</Text></View>
          <Text style={s.axisText}>0 m</Text>
        </View>
        <View style={s.axisSide}>
          <Text style={s.axisText}>{fmtDist(maxD)}</Text>
          <View style={[s.badge, { backgroundColor: EL_RED }]}><Text style={s.badgeText}>B</Text></View>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  chart: { backgroundColor: '#f7f9fc', borderRadius: 8, overflow: 'hidden' },
  peak: { position: 'absolute', fontSize: 10, fontFamily: fonts.bold, transform: [{ translateX: -24 }] },
  high: { color: EL_BLUE },
  low: { color: '#4a5260' },
  scrubChip: {
    position: 'absolute', width: 52, textAlign: 'center', fontSize: 10, fontFamily: fonts.bold, color: '#fff',
    backgroundColor: EL_BLUE, borderRadius: 6, paddingVertical: 2, overflow: 'hidden',
  },
  axis: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  axisSide: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 10, fontFamily: fonts.bold, color: '#fff', includeFontPadding: false },
  axisText: { fontSize: 11, fontFamily: fonts.regular, color: '#4a5260' },
});
