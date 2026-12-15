import { useMemo, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, FileDown, Landmark, X } from 'lucide-react-native';
import { usePresence } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { governanceOf } from '@/lib/governance';
import { parcelKey, type Parcel } from '@/lib/types';
import { useMapState } from '@/map/MapContext';
import { fmtArea } from '@/features/tools/MeasureTool';
import { useZone } from '@/features/insights/ClassicPanels';
import { pointGeometry } from '@/features/insights/requests';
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

/** Gap between the card and the top of the nav bar (room for the Premium circle) */
export const PEEK_GAP = 18;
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

  // Zone chip ("Residential", design): the same zone request Land Insights makes (shared cache).
  // Hidden while loading, when locked or when there is no zone.
  const lng = shown?.coordinates.lng; const lat = shown?.coordinates.lat;
  const geometry = useMemo(() => (visible && lng != null && lat != null ? pointGeometry(lng, lat) : null), [visible, lng, lat]);
  const { data: zoneData } = useZone(geometry);
  const zone: string | null = zoneData?.rp?.zone || zoneData?.landuse?.zone || null;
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
            {!!zone && <Text style={s.zone} numberOfLines={1}>{zone}</Text>}
          </View>
          {!!sub && <Text style={s.sub} numberOfLines={2}>{sub}</Text>}
          {!!gov && (
            <Pressable onPress={onGoverns ?? onInsights} hitSlop={4} accessibilityRole="button"
              accessibilityLabel={`Who governs this land? ${gov.name}`}
              style={({ pressed }) => [s.gov, { backgroundColor: gov.bg }, pressed && { opacity: 0.75 }]}>
              <Landmark size={11} color={gov.c} strokeWidth={2.4} />
              <Text style={[s.govText, { color: gov.c }]} numberOfLines={1}>{gov.name}</Text>
            </Pressable>
          )}
        </View>
        <Pressable onPress={onPdf} disabled={busy && !loading} accessibilityLabel="Download report (PDF)" hitSlop={4}
          style={({ pressed }) => [s.pdf, pressed && { backgroundColor: '#f1f6fd' }, busy && !loading && { opacity: 0.5 }]}>
          {loading ? <ActivityIndicator size="small" color={BLUE} /> : <FileDown size={18} color={BLUE} strokeWidth={2.2} />}
        </Pressable>
        <Pressable onPress={onInsights} accessibilityLabel="Insights"
          style={({ pressed }) => [s.insights, pressed && { opacity: 0.85 }]}>
          <Text style={s.insightsText}>Insights</Text>
          <ChevronRight size={16} color="#fff" strokeWidth={2.6} />
        </Pressable>
      </View>
      </View>
      {/* ✕ on the card's top-right corner (design); inside the wrapper so Android still takes the tap */}
      <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close" style={({ pressed }) => [s.close, pressed && { backgroundColor: '#dfe2e7' }]}>
        <X size={13} color="#374151" strokeWidth={2.6} />
      </Pressable>
    </Animated.View>
  );
}

const BLUE = '#0b4aa2';

const s = StyleSheet.create({
  // Wrapper: 8px of room above and right of the card for the corner ✕
  wrap: { position: 'absolute', left: 12, right: 4, zIndex: 55, elevation: 19, paddingTop: 8, paddingRight: 8 },
  card: {
    elevation: 19,
    backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 12, gap: 2,
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#141828', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 8 },
  },
  top: { height: 22, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#d9dde3' },
  close: {
    position: 'absolute', right: 0, top: 0, width: 24, height: 24, borderRadius: 12, zIndex: 2, elevation: 21,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#eceef1', borderWidth: 1.5, borderColor: '#fff',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  zone: {
    flexShrink: 1, fontSize: 11, fontFamily: fonts.bold, color: BLUE, backgroundColor: '#e6eefa',
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  texts: { flex: 1, gap: 2 },
  title: { flexShrink: 0, fontSize: 16, fontFamily: fonts.bold, color: '#14181f' },
  sub: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
  gov: {
    alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 4,
    marginTop: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999,
  },
  govText: { flexShrink: 1, fontSize: 11, fontFamily: fonts.bold },
  pdf: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderColor: '#cfdcf0', backgroundColor: '#fff',
  },
  insights: {
    height: 38, paddingLeft: 16, paddingRight: 12, borderRadius: 19, backgroundColor: BLUE,
    flexDirection: 'row', alignItems: 'center', gap: 4,
  },
  insightsText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
});
