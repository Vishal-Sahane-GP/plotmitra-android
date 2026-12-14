import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { bearing as turfBearing, distance as turfDistance, point } from '@turf/turf';
import Svg, { Path } from 'react-native-svg';
import { ChevronDown, Mountain, X } from 'lucide-react-native';
import { Handle, Sheet } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { errorCode, planJson } from '@/lib/planRequest';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
import { LoginGate } from '@/features/insights/LandInsightsSheet';
import { EL_BLUE, EL_RED, ElevationChart, fmtDist } from './ElevationChart';

// Elevation profile between two tapped points. Look: PlotMitra Prototype v2 (design/User flow design request1.html):
// white header with a collapse arrow, A / B step cards, Distance · Slope · Ratio · Min–Max, a Flat / Gentle / Steep badge.

type ProfilePoint = { lat: number; lng: number; distance: number; elevation: number };
type Profile = { points: ProfilePoint[]; total_distance: number; min_elevation: number; max_elevation: number };

const DARK = '#14181f';
const MUTED = '#6b7380';
const BORDER = '#e6e9ee';
const UPGRADE_RED = '#e3262d';

/** "1 : 8"; "Level" when almost flat (prototype) */
const ratioText = (pct: number) => (pct < 0.5 ? 'Level' : `1 : ${Math.round(100 / pct)}`);
/** Flat < 3 %, Gentle < 8 %, else Steep: label, background, text colour (prototype) */
const slopeBadge = (pct: number) =>
  pct < 3 ? ['Flat', '#e7f6ec', '#1b7a3a'] : pct < 8 ? ['Gentle', '#fff4e0', '#9a5b00'] : ['Steep', '#fdeaea', '#c01010'];

export function SlopeTool() {
  const m = useMapState();
  const insets = useSafeAreaInsets();
  const { height: windowH } = useWindowDimensions();
  const { isLoggedIn } = useAuth();
  const open = m.tool === 'slope';
  const [pts, setPts] = useState<[number, number][]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [distKm, setDistKm] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [sheetH, setSheetH] = useState(0);
  // Latest points for the map-tap handler, updated after each render (before any tap can read them)
  const ptsRef = useRef(pts);
  useEffect(() => { ptsRef.current = pts; });

  const clear = () => { setPts([]); setProfile(null); setError(null); setLoading(false); setScrub(null); };

  // On close, clear the tool in the same render (no extra render from an effect)
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) { clear(); setCollapsed(false); }
  }

  const fetchProfile = async ([a, b]: [number, number][]) => {
    const km = turfDistance(point(a), point(b), { units: 'kilometers' });
    setDistKm(km);
    setLoading(true); setError(null); setProfile(null); setScrub(null);
    try {
      const n = km * 1000 <= 3000 ? 10 : 20;
      const data = await planJson<Profile>(
        `https://plotmitra.geopulsea.com/api/api/slope-analysis/profile?lat1=${a[1]}&lng1=${a[0]}&lat2=${b[1]}&lng2=${b[0]}&points=${n}`,
      );
      setProfile(data);
    } catch (e) {
      const code = errorCode(e);
      setError(code === 'Server error: 401' ? 'REQUIRES_LOGIN' : code);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) { m.setOverlay('slope', null); return; }
    return m.claimPress(({ lngLat }) => {
      // Two points already placed → start again with this tap
      const base = ptsRef.current.length >= 2 ? [] : ptsRef.current;
      if (ptsRef.current.length >= 2) { setProfile(null); setError(null); setScrub(null); }
      const next = [...base, lngLat];
      setPts(next);
      if (next.length === 2) fetchProfile(next);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Map: lettered A / B points, blue dashed profile line, and the arrow that follows the chart
  useEffect(() => {
    if (!open) return;
    const line = profile
      ? profile.points.map((p) => [p.lng, p.lat] as [number, number])
      : pts.length === 2 ? pts : null;
    let arrow: { coord: [number, number]; bearing: number } | null = null;
    if (scrub != null && profile) {
      const ps = profile.points;
      const i = Math.min(scrub, ps.length - 1);
      const from = i < ps.length - 1 ? ps[i] : ps[Math.max(i - 1, 0)];
      const to = i < ps.length - 1 ? ps[i + 1] : ps[i];
      arrow = { coord: [ps[i].lng, ps[i].lat], bearing: turfBearing(point([from.lng, from.lat]), point([to.lng, to.lat])) };
    }
    m.setOverlay('slope', { color: EL_BLUE, points: pts, line, dashed: true, casing: true, arrow, ab: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, profile, scrub, open]);

  // A or B hidden under the open panel: slide the map up so both stay in view (once the panel has settled).
  // Map calls go through the safe m.project / m.unproject.
  useEffect(() => {
    if (!open || collapsed || pts.length < 2 || !sheetH) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const ys: number[] = [];
      for (const p of pts) {
        const sp = await m.project(p);
        if (!sp || stale) return;
        ys.push(sp[1]);
      }
      const limit = windowH - sheetH - 32;
      const top = insets.top + 12 + 56 + 24;   // below the search bar
      const maxY = Math.max(...ys); const minY = Math.min(...ys);
      if (maxY <= limit) return;
      const shift = Math.min(maxY - limit, Math.max(0, minY - top));
      if (shift <= 0) return;
      // New centre = the point `shift` px below the current centre, so everything moves up by `shift`
      const cp = await m.project(m.getCenter());
      if (!cp || stale) return;
      const center = await m.unproject([cp[0], cp[1] + shift]);
      if (!center || stale || !m.isMapReady()) return;
      m.cameraRef.current?.easeTo({ center: [center[0], center[1]], duration: 450 });
    }, 200);
    return () => { stale = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, collapsed, profile, sheetH]);

  const close = () => m.setTool('none');
  const upgrade = () => events.openPayment.emit('basic');
  const login = () => { close(); events.openLogin.emit(); };

  // ── Figures ──
  const ps = profile?.points ?? [];
  const elevA = ps[0]?.elevation;
  const elevB = ps[ps.length - 1]?.elevation;
  const distM = profile?.total_distance || distKm * 1000;
  const slope = profile && elevA != null && elevB != null && distM > 0 ? ((elevB - elevA) / distM) * 100 : null;
  const absSlope = slope != null ? Math.abs(slope) : 0;
  const elevs = ps.map((p) => p.elevation);
  const minE = profile?.min_elevation ?? (elevs.length ? Math.min(...elevs) : 0);
  const maxE = profile?.max_elevation ?? (elevs.length ? Math.max(...elevs) : 0);
  const [badgeLabel, badgeBg, badgeFg] = slopeBadge(absSlope);
  // Total climb / descent along the line (design: "+52 / −18 m"), summed from the profile points
  let gain = 0; let loss = 0;
  for (let i = 1; i < elevs.length; i++) {
    const d = elevs[i] - elevs[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  const hasResult = !loading && !!profile && slope != null && ps.length > 0;
  const sp = scrub != null ? ps[Math.min(scrub, ps.length - 1)] : null;
  const slopeText = slope != null ? `${slope < 0 ? '−' : ''}${absSlope.toFixed(1)}%` : '';

  const locked = error === 'FREE_TRIAL_EXPIRED' || error === 'REQUIRES_PLAN';

  return (
    <Sheet visible={open} onClose={close} bottom={0} backdrop={false} maxHeight="60%" zIndex={60} elevation={20}
      onHeight={setSheetH}
      style={{ borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: 1, borderColor: '#eef0f3', backgroundColor: '#fff' }}>
      <Handle />
      <View style={[s.header, !collapsed && s.headerLine]}>
        <Pressable onPress={() => setCollapsed((c) => !c)} hitSlop={8} style={s.headLeft}
          accessibilityRole="button" accessibilityLabel={collapsed ? 'Expand elevation profile' : 'Collapse elevation profile'}>
          <Mountain size={17} color={EL_BLUE} strokeWidth={2} />
          <Text style={s.headTitle}>Elevation Profile</Text>
          <ChevronDown size={16} color={MUTED} strokeWidth={2.2} style={{ transform: [{ rotate: collapsed ? '180deg' : '0deg' }] }} />
        </Pressable>
        <View style={s.headRight}>
          {pts.length > 0 && (
            <Pressable onPress={clear} hitSlop={8}><Text style={s.clearText}>Clear</Text></Pressable>
          )}
          <Pressable onPress={close} hitSlop={10} accessibilityLabel="Close"><X size={18} color={MUTED} strokeWidth={2.2} /></Pressable>
        </View>
      </View>

      {collapsed ? (
        hasResult && isLoggedIn && (
          <View style={[s.summary, { paddingBottom: 12 + insets.bottom }]}>
            <Text style={s.summaryText} numberOfLines={1}>
              {fmtDist(distM)} · {slopeText} · {ratioText(absSlope)}
            </Text>
            <Text style={[s.badge, { backgroundColor: badgeBg, color: badgeFg }]}>{badgeLabel}</Text>
          </View>
        )
      ) : (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 14 + insets.bottom }]}>
          {!isLoggedIn || error === 'REQUIRES_LOGIN' ? (
            <LoginGate text="Please login to use elevation profile"
              items={['Elevation profile analysis', 'Slope percentage calculation', 'Elevation chart visualization']} onLogin={login} />
          ) : (
            <>
              {pts.length < 2 && (
                <View style={s.steps}>
                  <Step letter="A" color={EL_BLUE} title="Tap start point" state={pts.length > 0 ? 'done' : 'active'} />
                  <Step letter="B" color={EL_RED} title="Tap end point" state={pts.length === 1 ? 'active' : 'waiting'} />
                </View>
              )}
              {loading && (
                <View style={s.loading}><ActivityIndicator size="small" color={EL_BLUE} /><Text style={s.muted}>Fetching elevation...</Text></View>
              )}
              {hasResult && (
                <>
                  <View style={s.stats}>
                    <Stat label="Distance" value={fmtDist(distM)} />
                    <Stat label="Slope" value={slopeText} />
                    <Stat label="Ratio" value={ratioText(absSlope)} />
                    <Stat label="Min–Max" value={`${Math.round(minE)}–${Math.round(maxE)} m`} />
                  </View>
                  <Text style={s.climb} numberOfLines={1}>
                    Climb <Text style={s.climbValue}>+{Math.round(gain)} m</Text>
                    {'  ·  '}Descent <Text style={s.climbValue}>−{Math.round(loss)} m</Text>
                  </Text>
                  <View style={s.readoutRow}>
                    <Text style={[s.readout, sp && { color: EL_BLUE, fontFamily: fonts.semibold }]} numberOfLines={1}>
                      {sp ? `${Math.round(sp.elevation)} m · ${fmtDist(sp.distance)} from A` : 'Drag on the chart to scrub'}
                    </Text>
                    <Text style={[s.badge, { backgroundColor: badgeBg, color: badgeFg }]}>{badgeLabel}</Text>
                  </View>
                  <ElevationChart data={ps.map((p) => ({ distance: p.distance, elevation: p.elevation }))} onScrub={setScrub} />
                </>
              )}
              {error && !loading && (
                locked ? (
                  <View style={s.locked}>
                    <FaintChart />
                    <Text style={s.lockedTitle}>Unlock elevation profile</Text>
                    <Text style={s.lockedText}>Slope, ratio and height between A and B</Text>
                    <Pressable onPress={upgrade} style={({ pressed }) => [s.upgradeBtn, pressed && { opacity: 0.9 }]}>
                      <Text style={s.upgradeText}>Upgrade to Basic</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={s.errorBox}>
                    <Text style={s.errorTitle}>Could not fetch elevation</Text>
                    <Text style={s.lockedText}>{error}</Text>
                  </View>
                )
              )}
            </>
          )}
        </ScrollView>
      )}
    </Sheet>
  );
}

/** A / B step card: done (filled circle, "Point set"), active (light blue, "Tap anywhere on the map"), waiting (grey) */
function Step({ letter, color, title, state }: { letter: string; color: string; title: string; state: 'done' | 'active' | 'waiting' }) {
  const done = state === 'done'; const act = state === 'active';
  return (
    <View style={[s.step, act && s.stepActive]}>
      <View style={[s.stepDot, { backgroundColor: done ? color : '#fff', borderColor: done || act ? color : '#d9dde3' }]}>
        <Text style={[s.stepLetter, { color: done ? '#fff' : act ? color : '#9aa1ab' }]}>{letter}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.stepTitle, { color: act ? EL_BLUE : done ? DARK : MUTED }]} numberOfLines={1}>{title}</Text>
        <Text style={s.stepSub} numberOfLines={2}>{done ? 'Point set' : act ? 'Tap anywhere on the map' : 'After point A'}</Text>
      </View>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
      <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

/** Pale chart picture behind the "Unlock" text */
function FaintChart() {
  return (
    <Svg style={StyleSheet.absoluteFill} viewBox="0 0 300 100" preserveAspectRatio="none" pointerEvents="none">
      <Path d="M0,70 C40,62 60,48 100,52 C140,56 160,40 200,44 C240,48 260,30 300,26 L300,100 L0,100 Z" fill={EL_BLUE} opacity={0.06} />
      <Path d="M0,70 C40,62 60,48 100,52 C140,56 160,40 200,44 C240,48 260,30 300,26" stroke={EL_BLUE} strokeOpacity={0.12} strokeWidth={2} fill="none" />
    </Svg>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 2, paddingBottom: 10 },
  headerLine: { borderBottomWidth: 1, borderBottomColor: '#eef0f3' },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headTitle: { color: DARK, fontSize: 15, fontFamily: fonts.bold },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  clearText: { color: EL_BLUE, fontSize: 13, fontFamily: fonts.semibold },
  body: { paddingHorizontal: 12, paddingTop: 12 },
  steps: { flexDirection: 'row', gap: 8 },
  step: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10,
    borderRadius: 10, borderWidth: 1, borderColor: '#eef0f3', backgroundColor: '#fff',
  },
  stepActive: { backgroundColor: '#f2f6fc', borderColor: '#cfdcf0' },
  stepDot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  stepLetter: { fontSize: 11, fontFamily: fonts.bold, includeFontPadding: false },
  stepTitle: { fontSize: 13, fontFamily: fonts.semibold },
  stepSub: { fontSize: 11, color: MUTED, fontFamily: fonts.regular, marginTop: 1 },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16 },
  muted: { fontSize: 12, color: MUTED, fontFamily: fonts.regular },
  stats: { flexDirection: 'row', gap: 6 },
  stat: { flex: 1, borderWidth: 1, borderColor: BORDER, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: '#fff' },
  statLabel: { fontSize: 10, color: MUTED, fontFamily: fonts.regular },
  statValue: { fontSize: 13, fontFamily: fonts.bold, color: DARK, marginTop: 1 },
  climb: { marginTop: 8, fontSize: 11.5, color: MUTED, fontFamily: fonts.regular },
  climbValue: { color: DARK, fontFamily: fonts.semibold },
  readoutRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8, marginBottom: 6 },
  readout: { flex: 1, fontSize: 11, color: MUTED, fontFamily: fonts.regular },
  badge: { fontSize: 11, fontFamily: fonts.semibold, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16, paddingTop: 2 },
  summaryText: { flex: 1, fontSize: 13, fontFamily: fonts.semibold, color: DARK },
  locked: {
    alignItems: 'center', paddingVertical: 22, paddingHorizontal: 16, borderRadius: 12, overflow: 'hidden',
    backgroundColor: '#f7f9fc', marginTop: 4,
  },
  lockedTitle: { fontSize: 15, fontFamily: fonts.bold, color: DARK },
  lockedText: { fontSize: 12, color: MUTED, fontFamily: fonts.regular, marginTop: 4, textAlign: 'center' },
  upgradeBtn: { marginTop: 14, backgroundColor: UPGRADE_RED, borderRadius: 10, paddingHorizontal: 26, paddingVertical: 10 },
  upgradeText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  errorBox: { alignItems: 'center', paddingVertical: 18, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#fdf3f3', marginTop: 4 },
  errorTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#c01010' },
});
