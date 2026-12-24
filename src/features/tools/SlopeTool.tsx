import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { bearing as turfBearing, distance as turfDistance, point } from '@turf/turf';
import Svg, { Line, Path } from 'react-native-svg';
import { ChevronDown, X } from 'lucide-react-native';
import { Sheet } from '@/components/ui';
import { SkGroup, SkLine, Skel } from '@/components/Skeleton';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { analytics } from '@/lib/analytics';
import { errorCode, planJson } from '@/lib/planRequest';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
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
    // Analytics, as the web app (DesktopSlopeTool.jsx): elevation_profile, done or failed
    const track = (data: object) => analytics.trackTool('elevation_profile', 'Elevation profile',
      { distance_m: Math.round(km * 1000), ...data }, a, m.getZoom());
    try {
      const n = km * 1000 <= 3000 ? 10 : 20;
      const data = await planJson<Profile>(
        `https://plotmitra.geopulsea.com/api/api/slope-analysis/profile?lat1=${a[1]}&lng1=${a[0]}&lat2=${b[1]}&lng2=${b[0]}&points=${n}`,
      );
      setProfile(data);
      const p = data?.points ?? [];
      track({
        result: 'done',
        elevation_a: p.length ? Math.round(p[0].elevation) : null,
        elevation_b: p.length ? Math.round(p[p.length - 1].elevation) : null,
        min_elevation: data?.min_elevation ?? null,
        max_elevation: data?.max_elevation ?? null,
      });
    } catch (e) {
      const code = errorCode(e);
      setError(code === 'Server error: 401' ? 'REQUIRES_LOGIN' : code);
      track({ result: 'failed', error: code });   // REQUIRES_PLAN / FREE_TRIAL_EXPIRED show who hit the paywall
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
  const toggle = () => setCollapsed((c) => !c);
  // Analytics, as the web app (dp.jsx): locked_tap "Slope and elevation"
  const upgrade = () => { analytics.trackEvent('locked_tap', 'interaction', 'Slope and elevation', { feature: 'slope' }); events.openPayment.emit('basic'); };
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
  const hasResult = !loading && !!profile && slope != null && ps.length > 0;
  const sp = scrub != null ? ps[Math.min(scrub, ps.length - 1)] : null;
  const slopeText = slope != null ? `${slope < 0 ? '−' : ''}${absSlope.toFixed(1)}%` : '';

  const locked = error === 'FREE_TRIAL_EXPIRED' || error === 'REQUIRES_PLAN';

  return (
    <Sheet visible={open} onClose={close} swipe bottom={0} backdrop={false} maxHeight="60%" zIndex={60} elevation={20}
      onHeight={setSheetH}
      style={s.sheet}>
      {/* Handle: tap to collapse / expand (design slToggle) */}
      <Pressable onPress={toggle} hitSlop={{ top: 8, bottom: 6, left: 40, right: 40 }} style={s.handleWrap}
        accessibilityRole="button" accessibilityLabel={collapsed ? 'Expand elevation profile' : 'Collapse elevation profile'}>
        <View style={s.handle} />
      </Pressable>
      <View style={[s.header, !collapsed && s.headerLine]}>
        <Pressable onPress={toggle} hitSlop={8} style={s.headLeft}
          accessibilityRole="button" accessibilityLabel={collapsed ? 'Expand elevation profile' : 'Collapse elevation profile'}>
          <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={EL_BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="m8 3 4 8 5-5 5 15H2L8 3z" />
          </Svg>
          <Text style={s.headTitle}>Elevation Profile</Text>
          <ChevronDown size={14} color={MUTED} strokeWidth={2.4} style={{ transform: [{ rotate: collapsed ? '180deg' : '0deg' }] }} />
        </Pressable>
        <View style={s.headRight}>
          {pts.length > 0 && (
            <Pressable onPress={clear} hitSlop={8} style={s.clearBtn}><Text style={s.clearText}>Clear</Text></Pressable>
          )}
          <Pressable onPress={close} hitSlop={6} accessibilityLabel="Close"
            style={({ pressed }) => [s.closeBtn, pressed && { backgroundColor: '#e6e9ee' }]}>
            <X size={14} color="#4a5260" strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>

      {collapsed ? (
        hasResult && isLoggedIn && (
          <Pressable onPress={toggle} style={[s.summary, { paddingBottom: 10 + insets.bottom }]}>
            <Text style={s.summaryText} numberOfLines={1}>
              {fmtDist(distM)}<Text style={s.dot}>{'  ·  '}</Text>{slopeText}<Text style={s.dot}>{'  ·  '}</Text>{ratioText(absSlope)}
            </Text>
            <Text style={[s.badge, s.summaryBadge, { backgroundColor: badgeBg, color: badgeFg }]}>{badgeLabel}</Text>
          </Pressable>
        )
      ) : (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 12 + insets.bottom }]}>
          {!isLoggedIn || error === 'REQUIRES_LOGIN' ? (
            <View style={s.login}>
              <View style={s.loginTile}>
                <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={EL_BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </Svg>
              </View>
              <Text style={s.loginTitle}>Login Required</Text>
              <Text style={s.loginSub}>Please login to use elevation profile</Text>
              <Pressable onPress={login} style={({ pressed }) => [s.loginBtn, pressed && { opacity: 0.9 }]}>
                <Text style={s.loginBtnText}>Login to Continue</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {pts.length < 2 && (
                <View style={s.steps}>
                  <Step letter="A" color={EL_BLUE} title="Tap start point" state={pts.length > 0 ? 'done' : 'active'} />
                  <Step letter="B" color={EL_RED} title="Tap end point" state={pts.length === 1 ? 'active' : 'waiting'} />
                </View>
              )}
              {loading && <SlopeSkel />}
              {hasResult && (
                <>
                  <View style={s.stats}>
                    <Stat label="Distance" value={fmtDist(distM)} />
                    <Stat label="Slope" value={slopeText} />
                    <Stat label="Ratio" value={ratioText(absSlope)} />
                    <Stat label="Min–Max" value={`${Math.round(minE)}–${Math.round(maxE)} m`} />
                  </View>
                  <View style={s.chartBlock}>
                    <View style={s.readoutRow}>
                      <Text style={[s.readout, sp && { color: EL_BLUE }]} numberOfLines={1}>
                        {sp ? `${Math.round(sp.elevation)} m · ${fmtDist(sp.distance)} from A` : 'Drag on the chart to scrub'}
                      </Text>
                      <Text style={[s.badge, { backgroundColor: badgeBg, color: badgeFg }]}>{badgeLabel}</Text>
                    </View>
                    <ElevationChart data={ps.map((p) => ({ distance: p.distance, elevation: p.elevation }))} onScrub={setScrub} />
                  </View>
                </>
              )}
              {error && !loading && (
                locked ? (
                  <View style={s.locked}>
                    <FaintChart />
                    <View style={s.lockedOverlay}>
                      <Text style={s.lockedTitle}>Unlock elevation profile</Text>
                      <Text style={s.lockedText}>Slope, ratio and height between A and B</Text>
                      <Pressable onPress={upgrade} style={({ pressed }) => [s.upgradeBtn, pressed && { opacity: 0.9 }]}>
                        <Text style={s.upgradeText}>Upgrade to Basic</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={s.errorBox}>
                    <Text style={s.errorTitle}>Could not fetch elevation</Text>
                    <Text style={s.errorText}>{error}</Text>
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

/** While the elevation loads: the result's shape in skeleton — four stat boxes, the readout line and the chart (84) */
function SlopeSkel() {
  return (
    <SkGroup style={{ gap: 10 }}>
      <View style={s.stats}>
        {[0, 0.1, 0.2, 0.3].map((d) => (
          <View key={d} style={[s.stat, { gap: 6, paddingVertical: 7 }]}>
            <Skel w="60%" h={8} r={4} d={d} />
            <Skel w="80%" h={11} r={5} d={d + 0.1} />
          </View>
        ))}
      </View>
      <View style={s.chartBlock}>
        <SkLine h={17} style={{ justifyContent: 'space-between' }}><Skel w="52%" h={8} r={4} d={0.2} /><Skel w={56} h={14} r={7} d={0.3} /></SkLine>
        <Skel w="100%" h={84} r={8} d={0.1} />
      </View>
    </SkGroup>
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

/** Pale chart picture behind the "Unlock" text (design: dashed grid, area and line, faded) */
function FaintChart() {
  const line = 'M0,70 C40,62 60,48 100,52 C140,56 160,40 200,44 C240,48 260,30 300,26';
  return (
    <View style={s.faint} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 300 100" preserveAspectRatio="none">
        {[25, 50, 75].map((y) => (
          <Line key={y} x1={0} y1={y} x2={300} y2={y} stroke={BORDER} strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        ))}
        <Path d={`${line} L300,100 L0,100 Z`} fill="rgba(0,74,173,0.12)" />
        <Path d={line} stroke={EL_BLUE} strokeWidth={2} fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </Svg>
    </View>
  );
}

const s = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#fff',
    boxShadow: '0px -6px 20px rgba(0,0,0,0.18)',
  },
  handleWrap: { alignItems: 'center', paddingTop: 6 },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#d9dde3' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: 'transparent',
  },
  headerLine: { borderBottomColor: '#eef0f3' },
  headLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  headTitle: { color: DARK, fontSize: 15, fontFamily: fonts.extrabold },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  clearBtn: { paddingHorizontal: 4, paddingVertical: 2 },
  clearText: { color: EL_BLUE, fontSize: 12, fontFamily: fonts.bold },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  login: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  loginTile: { width: 48, height: 48, borderRadius: 14, backgroundColor: '#eef3fb', alignItems: 'center', justifyContent: 'center' },
  loginTitle: { fontSize: 14, fontFamily: fonts.bold, color: DARK },
  loginSub: { fontSize: 12, fontFamily: fonts.regular, color: '#9aa1ab' },
  loginBtn: { height: 44, borderRadius: 12, paddingHorizontal: 24, backgroundColor: EL_BLUE, alignItems: 'center', justifyContent: 'center' },
  loginBtnText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  steps: { flexDirection: 'row', gap: 8 },
  step: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 8,
    borderRadius: 10, borderWidth: 1, borderColor: '#eef0f3', backgroundColor: '#fff',
  },
  stepActive: { backgroundColor: '#eef3fb', borderColor: '#cfdcf0' },
  stepDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  stepLetter: { fontSize: 11, fontFamily: fonts.extrabold, includeFontPadding: false },
  stepTitle: { fontSize: 13, fontFamily: fonts.bold },
  stepSub: { fontSize: 11, color: MUTED, fontFamily: fonts.medium },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16 },
  muted: { fontSize: 12, color: MUTED, fontFamily: fonts.regular },
  stats: { flexDirection: 'row', gap: 6 },
  stat: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: BORDER, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 5, backgroundColor: '#fff' },
  statLabel: { fontSize: 11, color: MUTED, fontFamily: fonts.semibold },
  statValue: { fontSize: 13, fontFamily: fonts.extrabold, color: DARK },
  chartBlock: { gap: 4 },
  readoutRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  readout: { flex: 1, fontSize: 11, color: MUTED, fontFamily: fonts.bold },
  badge: { fontSize: 11, fontFamily: fonts.bold, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, overflow: 'hidden' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  summaryText: { flex: 1, fontSize: 13, fontFamily: fonts.bold, color: DARK },
  summaryBadge: { paddingVertical: 2 },
  dot: { color: '#c3c8d0' },
  locked: { height: 132, borderRadius: 10, overflow: 'hidden', backgroundColor: '#f7f9fc' },
  faint: { position: 'absolute', left: 0, right: 0, top: 16, bottom: 0, opacity: 0.8 },
  lockedOverlay: {
    position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.55)',
    alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 16,
  },
  lockedTitle: { fontSize: 15, fontFamily: fonts.extrabold, color: DARK, textAlign: 'center' },
  lockedText: { fontSize: 12, color: '#4a5260', fontFamily: fonts.regular, textAlign: 'center' },
  upgradeBtn: { marginTop: 4, height: 44, borderRadius: 12, paddingHorizontal: 20, backgroundColor: UPGRADE_RED, justifyContent: 'center' },
  upgradeText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  errorBox: { alignItems: 'center', paddingVertical: 18, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#fdf3f3' },
  errorTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#c01010' },
  errorText: { fontSize: 12, color: MUTED, fontFamily: fonts.regular, marginTop: 4, textAlign: 'center' },
});
