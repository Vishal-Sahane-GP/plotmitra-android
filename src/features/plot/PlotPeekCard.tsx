import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ChevronRight, FileDown, X } from 'lucide-react-native';
import { usePresence } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { governanceOf } from '@/lib/governance';
import { parcelKey, type Parcel } from '@/lib/types';
import { useMapState } from '@/map/MapContext';
import { fmtArea } from '@/features/tools/MeasureTool';
import { useZone } from '@/features/insights/ClassicPanels';
import { HtZoneNote } from '@/features/insights/HtZoneNote';
import { pointGeometry, type Geometry } from '@/features/insights/requests';
import { Skel } from '@/components/Skeleton';
import { useAuth } from '@/auth/AuthContext';
import { isActivePro } from '@/lib/plans';
import { reportJob, useReportJob } from './reportJob';

/**
 * Plot card above the nav bar after a plot tap (design "User flow design request1", peek card):
 * "Gut 260" over "Pirangut · Pune · 0.42 ha", a PDF button (the report download that the
 * old "Get report" popup started) and "Insights ›", which opens the app's Land Insights sheet for this
 * plot. Dragging the card up opens it too; ✕ or dragging it down closes it (unselects the plot).
 * The area is measured from the plot's outline on the map.
 */

/** Gap between the card and the top of the nav bar (design1: 86 from the bottom over a 58 nav bar) */
export const PEEK_GAP = 28;
/** An upward drag longer than this opens Land Insights */
const OPEN_DRAG = 24;

export function PlotPeekCard({ visible, parcel, bottom, onInsights, onGoverns, onClose, onHeight }: {
  visible: boolean; parcel: Parcel | null; bottom: number; onInsights: () => void;
  /** Authority chip: Land Insights with "Who governs this land?" open (design openGovMap) */
  onGoverns?: () => void;
  /** ✕ or a swipe down: the plot is unselected */
  onClose: () => void; onHeight?: (h: number) => void;
}) {
  const { user } = useAuth();
  const m = useMapState();
  const job = useReportJob();
  const { mounted, anim } = usePresence(visible && !!parcel);
  // Keeps the last plot on screen while the card fades out
  const [shown, setShown] = useState<Parcel | null>(parcel);
  if (visible && parcel && shown !== parcel) setShown(parcel);

  // Zone chip ("Residential", design): the zones of the WHOLE plot — its outline is sent, so the same plot shows the
  // same zones wherever it was tapped, and every zone it touches (comma-separated). The land-use (DP) zones first,
  // else the RP ones. The tap point is used instead when the outline can't be found (not in 2.5 s, or none) or its
  // request fails. A skeleton while loading; hidden when locked or when there is no zone.
  const lng = shown?.coordinates.lng; const lat = shown?.coordinates.lat;
  const shape = m.selectedShape?.key === shown ? m.selectedShape : null;
  const outline = shape?.outline; // undefined: still being worked out
  const [waitedFor, setWaitedFor] = useState<Parcel | null>(null);
  useEffect(() => {
    if (!visible || !shown) return;
    const t = setTimeout(() => setWaitedFor(shown), 2500);
    return () => clearTimeout(t);
  }, [visible, shown]);
  const outlineGeo = useMemo(() => (visible && outline ? (outline as unknown as Geometry) : null), [visible, outline]);
  const outlineZone = useZone(outlineGeo);
  const usePoint = outline === null || (outline === undefined && waitedFor === shown) || !!outlineZone.error;
  const pointGeo = useMemo(() => (visible && usePoint && lng != null && lat != null ? pointGeometry(lng, lat) : null), [visible, usePoint, lng, lat]);
  const pointZone = useZone(pointGeo);
  const zoneData = outlineGeo && !outlineZone.error ? outlineZone.data : pointZone.data;
  const zone: string | null = zoneData?.landuse?.zone || zoneData?.rp?.zone || null;
  const zoneLoading = visible && !zone && (outlineZone.loading || pointZone.loading || (outline === undefined && waitedFor !== shown));
  // Authority chip ("🏛 Pirangut Gram Panchayat", design): hidden when the plot was not looked up on the map
  const gov = useMemo(() => (shown ? governanceOf(shown) : null), [shown]);

  // Drag up → Land Insights, drag down → close (taps on the buttons still go to the buttons)
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderRelease: (_, g) => {
      if (g.dy < -OPEN_DRAG) onInsights();
      else if (g.dy > OPEN_DRAG) onClose();
    },
  }), [onInsights, onClose]);

  if (!mounted || !shown) return null;

  const key = parcelKey(shown);
  const loading = job.status === 'running' && job.key === key;
  const busy = job.status === 'running' || job.status === 'needFolder';
  const place = shown.villageEn || shown.village;
  const label = `Gut ${shown.gut}${place ? `, ${place}` : ''}`;
  const area = m.selectedShape?.key === shown && m.selectedShape.areaM2 ? fmtArea(m.selectedShape.areaM2) : null;
  // Village · district · area, no taluka (design: "Pirangut · Pune · 0.42 ha")
  const sub = [place, shown.districtEn || shown.district, area].filter(Boolean).join(' · ');

  // Same report as the old "Get report" popup; progress / saved / failed show in ReportStatusCard
  const onPdf = () => {
    if (busy) return;
    reportJob.start({ key, label, gut: shown.gut, village: shown.village, taluka: shown.taluka, district: shown.district }, isActivePro(user));
  };

  return (
    <Animated.View {...pan.panHandlers} onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}
      style={[s.wrap, { bottom, opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }]}>
      <View style={s.card}>
      {/* Drag handle in the middle */}
      <View style={s.top}>
        <View style={s.handle} />
      </View>
      <View style={s.row}>
        <View style={s.texts}>
          <View style={s.titleRow}>
            <Text style={s.title} numberOfLines={1}>Gut {shown.gut}</Text>
            {zone ? <Text style={s.zone} numberOfLines={1}>{zone}</Text> : zoneLoading ? <Skel w={72} h={15} r={8} /> : null}
          </View>
          {!!sub && <Text style={s.sub} numberOfLines={2}>{sub}</Text>}
          {!!gov && (
            <Pressable onPress={onGoverns ?? onInsights} hitSlop={4} accessibilityRole="button"
              accessibilityLabel={`Who governs this land? ${gov.name}`}
              style={({ pressed }) => [s.gov, { backgroundColor: gov.bg }, pressed && { opacity: 0.75 }]}>
              <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={gov.c} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M3 21h18M5 21V10M19 21V10M9.5 21V10M14.5 21V10M2 10l10-6 10 6z" />
              </Svg>
              {/* Design: "{name} · {type}", e.g. "Pirangut Gram Panchayat · Rural area" */}
              <Text style={[s.govText, { color: gov.c }]} numberOfLines={1}>{gov.name} · {gov.type}</Text>
            </Pressable>
          )}
        </View>
        <Pressable onPress={onPdf} disabled={busy && !loading} accessibilityLabel="Download report (PDF)" hitSlop={4}
          style={({ pressed }) => [s.pdf, pressed && { backgroundColor: '#eef3fb' }, busy && !loading && { opacity: 0.5 }]}>
          {loading ? <ActivityIndicator size="small" color={BLUE} /> : <FileDown size={18} color={BLUE} strokeWidth={2} />}
        </Pressable>
        <Pressable onPress={onInsights} accessibilityLabel="Insights"
          style={({ pressed }) => [s.insights, pressed && { backgroundColor: '#003d91' }]}>
          <Text style={s.insightsText}>Insights</Text>
          <ChevronRight size={16} color="#fff" strokeWidth={2.4} />
        </Pressable>
      </View>
      {/* "Electric line zone": the tapped point is inside a line's safety buffer (web PlotPeekCard) */}
      {!!shown.htZones?.length && (
        <HtZoneNote key={key} zones={shown.htZones} style={{ marginHorizontal: 12, marginBottom: 10 }} />
      )}
      </View>
      {/* ✕ on the card's top-right corner (design); inside the wrapper so Android still takes the tap */}
      <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close" style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
        <X size={12} color="#4a5260" strokeWidth={2.4} />
      </Pressable>
    </Animated.View>
  );
}

const BLUE = '#004aad';

// design1.html plot card (dc-tpl 1144-1168), value for value (user's choice, 2026-12-16)
const s = StyleSheet.create({
  // Wrapper: room above (10) and right (6) of the card for the corner ✕; the card's right edge stays 12 from the screen
  wrap: { position: 'absolute', left: 12, right: 6, zIndex: 55, elevation: 19, paddingTop: 10, paddingRight: 6 },
  card: {
    elevation: 19,
    backgroundColor: '#fff', borderRadius: 14,
    shadowColor: '#141828', shadowOpacity: 0.2, shadowRadius: 24, shadowOffset: { width: 0, height: 8 },
  },
  top: { alignItems: 'center', paddingTop: 4 },
  handle: { width: 28, height: 3, borderRadius: 2, backgroundColor: '#d9dde3' },
  close: {
    position: 'absolute', right: 0, top: 0, width: 26, height: 26, borderRadius: 13, zIndex: 2, elevation: 21,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f3f6', borderWidth: 2, borderColor: '#fff',
    shadowColor: '#141828', shadowOpacity: 0.22, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  zone: {
    flexShrink: 1, fontSize: 11, fontFamily: fonts.bold, color: BLUE, backgroundColor: '#eef3fb',
    paddingHorizontal: 6, borderRadius: 999, overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 2, paddingRight: 8, paddingBottom: 8, paddingLeft: 12 },
  texts: { flex: 1, minWidth: 0, paddingRight: 4 },
  title: { flexShrink: 0, fontSize: 15, fontFamily: fonts.extrabold, color: '#14181f' },
  sub: { fontSize: 12, fontFamily: fonts.medium, color: '#6b7380' },
  gov: {
    alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 5,
    marginTop: 4, height: 22, paddingHorizontal: 8, borderRadius: 999,
  },
  govText: { flexShrink: 1, fontSize: 11, fontFamily: fonts.extrabold },
  pdf: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff',
  },
  insights: {
    height: 36, paddingLeft: 14, paddingRight: 10, borderRadius: 18, backgroundColor: BLUE,
    flexDirection: 'row', alignItems: 'center', gap: 4,
  },
  insightsText: { fontSize: 13, fontFamily: fonts.bold, color: '#fff' },
});
