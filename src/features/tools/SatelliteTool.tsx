import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { ChevronLeft, ChevronRight, History, X } from 'lucide-react-native';
import { SkGroup, SkLine, Skel } from '@/components/Skeleton';
import { Gradient } from '@/components/Gradient';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { analytics } from '@/lib/analytics';
import { kv } from '@/lib/kv';
import { getValidAccessToken } from '@/lib/api';
import { isPlanActive } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import { WAYBACK_CONFIG_URL } from '@/map/layers';
import { useMapState } from '@/map/MapContext';

// Satellite history (PlotMitra Prototype v2): bottom card with the date, "Esri Wayback · release N of M"
// ("Loading imagery…" while switching), ‹ › and a release slider with year labels; an "Imagery · date" pill
// on the map. Gate popup for login / trial (plotmitrafront SatelliteTool.jsx).

const BLUE = '#004aad';

const CACHE_KEY = 'wayback_versions_cache_v2';
const CACHE_TTL_DAYS = 30;
const DEBOUNCE_MS = 700;
/** "Loading imagery…" ends after this long even if the map never reports a full frame */
const LOADING_MAX_MS = 15_000;

type Versions = { yearMap: Record<string, string>; years: string[] };

let versionsPromise: Promise<Versions> | null = null;
function loadVersions(): Promise<Versions> {
  try {
    const raw = kv.get(CACHE_KEY);
    if (raw) {
      const { yearMap, years, timestamp } = JSON.parse(raw);
      if ((Date.now() - timestamp) / 86_400_000 < CACHE_TTL_DAYS) return Promise.resolve({ yearMap, years });
    }
  } catch { /* refetch */ }
  versionsPromise ??= fetch(WAYBACK_CONFIG_URL).then((r) => r.json()).then((config: Record<string, { itemTitle?: string }>) => {
    const releases: { release: string; date: string }[] = [];
    Object.entries(config).forEach(([release, info]) => {
      const m = info.itemTitle?.match(/Wayback (\d{4}-\d{2}-\d{2})/);
      if (m) releases.push({ release, date: m[1] });
    });
    releases.sort((a, b) => a.date.localeCompare(b.date));
    const yearMap: Record<string, string> = {};
    releases.forEach((r) => { yearMap[r.date] = r.release; });
    const years = releases.map((r) => r.date);
    kv.set(CACHE_KEY, JSON.stringify({ yearMap, years, timestamp: Date.now() }));
    return { yearMap, years };
  }).finally(() => { versionsPromise = null; });
  return versionsPromise;
}

const fmtFull = (d: string | null) => {
  if (!d) return '';
  const [y, m, day] = d.split('-').map((n) => parseInt(n, 10));
  return new Date(y, m - 1, day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Historical satellite imagery (Esri Wayback) with a date slider */
export function SatelliteTool() {
  const m = useMapState();
  const insets = useSafeAreaInsets();
  const { isLoggedIn, user } = useAuth();
  const open = m.tool === 'satellite';
  const [versions, setVersions] = useState<Versions | null>(null);
  // The date the user picked on the slider; null = the latest date
  const [selected, setSelected] = useState<string | null>(null);
  // The backend's trial answer for Free users (null = not answered yet)
  const [checked, setChecked] = useState<'ok' | 'expired' | null>(null);
  const [trackW, setTrackW] = useState(0);
  // The release whose loading gave up (LOADING_MAX_MS)
  const [timedOut, setTimedOut] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Basic/Pro skip the trial check (so buying a plan unlocks the tool at once); Free users wait for the backend
  const access: 'checking' | 'ok' | 'expired' | null =
    !open || !isLoggedIn ? null : isPlanActive(user) ? 'ok' : (checked ?? 'checking');

  // On close, or on log-in / log-out, reset in the same render (no extra render from an effect)
  const [was, setWas] = useState({ open, isLoggedIn });
  if (open !== was.open || isLoggedIn !== was.isLoggedIn) {
    setWas({ open, isLoggedIn });
    setChecked(null);
    if (!open) setSelected(null);
  }

  useEffect(() => { loadVersions().then(setVersions).catch(() => {}); }, []);

  // Free users: ask the backend once per opening (5 free sessions)
  useEffect(() => {
    if (!open || !isLoggedIn || isPlanActive(user)) return;
    let stale = false;
    // Same rule as the web app: only 402 means the trial is used up; anything else lets the user in
    getValidAccessToken()
      .then((token) => fetch('https://plotmitra.geopulsea.com/api/api/satellite/check-access', {
        method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {},
      }))
      .then((res) => { if (!stale) setChecked(res.status === 402 ? 'expired' : 'ok'); })
      .catch(() => { if (!stale) setChecked('ok'); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isLoggedIn]);

  const apply = useCallback((date: string) => {
    if (!versions) return;
    const release = versions.yearMap[date];
    if (!release) return;
    m.setWaybackRelease(release);
  }, [versions, m]);

  // Open on the latest imagery
  useEffect(() => {
    if (!open || access !== 'ok' || !versions) return;
    apply(versions.years[versions.years.length - 1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, access, versions]);

  // On close: cancel a pending date change and take the old imagery off the map
  useEffect(() => {
    if (open) return;
    if (debounce.current) clearTimeout(debounce.current);
    m.setWaybackRelease(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const r = m.waybackRelease;
    if (!r) return;
    const t = setTimeout(() => setTimedOut(r), LOADING_MAX_MS);
    return () => clearTimeout(t);
  }, [m.waybackRelease]);

  const change = (date: string) => {
    setSelected(date);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => apply(date), DEBOUNCE_MS);
  };

  const close = () => m.setTool('none');
  if (!open) return null;

  if (!isLoggedIn || access === 'expired') {
    // web GatePopup: centred card with a purple → pink → amber strip on top
    return (
      <Modal transparent animationType="fade" visible onRequestClose={close}>
        <Pressable style={s.backdrop} onPress={close}>
          {/* Logged out: the design's plain white card (PlotMitra Prototype v2); Free Trial Ended keeps the web look */}
          <Pressable style={[s.gate, !isLoggedIn && s.gatePlain]} onPress={() => {}}>
            <View style={[s.gateBar, !isLoggedIn && { backgroundColor: GATE_BLUE }]}>{isLoggedIn && <Gradient3 />}</View>
            <View style={s.gateBody}>
              {!isLoggedIn ? (
                <>
                  <View style={[s.gateIcon, s.gateIconBlue]}>
                    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                      <Path d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" stroke={GATE_BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    </Svg>
                  </View>
                  <View style={{ alignItems: 'center' }}>
                    <Text style={[s.gateTitle, s.gateTitlePlain]}>Login Required</Text>
                    <Text style={[s.gateText, s.gateTextPlain]}>Please login to access historical satellite imagery</Text>
                  </View>
                  <View style={{ alignSelf: 'stretch', gap: 8 }}>
                    <Pressable style={({ pressed }) => [s.gateBtn, s.gateBtnSolid, pressed && { opacity: 0.9 }]} onPress={() => { close(); events.openLogin.emit(); }}>
                      <Text style={s.gateBtnText}>Login to Continue</Text>
                    </Pressable>
                    <Pressable onPress={close} style={{ paddingVertical: 8 }}><Text style={[s.closeText, s.closeTextPlain]}>Close</Text></Pressable>
                  </View>
                </>
              ) : (
                <>
                  <Wiggle><View style={s.crownBox}><Text style={{ fontSize: 30 }}>👑</Text></View></Wiggle>
                  <View style={{ alignItems: 'center' }}>
                    <Text style={s.gateTitle}>Free Trial Ended</Text>
                    <Text style={s.gateText}>You&apos;ve used your 5 free sessions. Upgrade to continue.</Text>
                  </View>
                  <View style={{ alignSelf: 'stretch', paddingHorizontal: 12, alignItems: 'center', gap: 8 }}>
                    <Pressable style={[s.gateBtn, { alignSelf: 'stretch' }]} onPress={() => {
                      // Analytics, as the web app (dp.jsx): locked_tap "Satellite history"
                      analytics.trackEvent('locked_tap', 'interaction', 'Satellite history', { feature: 'satellite_history' });
                      events.openPayment.emit('basic');
                    }}>
                      <Gradient from="#f59e0b" to="#d97706" /><Text style={s.gateBtnText}>Upgrade Plan 👑</Text>
                    </Pressable>
                    <Text style={s.gateNote}>Basic & Pro plans available</Text>
                  </View>
                  <Pressable onPress={close} style={{ alignSelf: 'stretch', paddingVertical: 8 }}><Text style={s.closeText}>Close</Text></Pressable>
                </>
              )}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  const years = versions?.years ?? [];
  // The slider's date: the one the user picked, else the latest
  const shown = selected ?? years[years.length - 1] ?? null;
  const idx = shown ? years.indexOf(shown) : -1;
  const n = years.length;
  const pos = (i: number) => (n > 1 ? i / (n - 1) : 0);
  const pct = idx >= 0 ? pos(idx) : 0;
  const fromX = (px: number) => {
    if (!n || trackW <= 0) return;
    const i = Math.round(Math.max(0, Math.min(1, px / trackW)) * (n - 1));
    if (years[i] !== shown) change(years[i]);
  };
  // "Loading imagery…": the picked date isn't on the map yet (waiting for the pause, or for its tiles),
  // until MapLibre has drawn a full frame of it, or after 15 s at most
  const pendingPick = !!shown && versions?.yearMap[shown] !== m.waybackRelease;
  const drawing = !!m.waybackRelease && m.waybackDrawn !== m.waybackRelease && timedOut !== m.waybackRelease;
  const loading = pendingPick || drawing;
  // Ticks: one per release, taller where a new year starts; year labels every 3rd year and the last ('14 '17 …)
  const yearStarts = years.map((d, i) => i === 0 || years[i - 1].slice(0, 4) !== d.slice(0, 4));
  const firsts = years.map((d, i) => ({ y: d.slice(0, 4), i })).filter((_, i) => yearStarts[i]);
  const yearLabels = firsts.filter((_, k) => k % 3 === 0 || k === firsts.length - 1);
  const KNOB = 20;

  return (
    <>
      {/* On the map, under the search bar: the date of the imagery being shown */}
      {access === 'ok' && !!shown && (
        <View pointerEvents="none" style={[s.pillWrap, { top: insets.top + 64 }]}>
          <View style={s.pill}>
            <History size={13} color="#fff" strokeWidth={2.4} />
            <Text style={s.pillText}>Imagery · {fmtFull(shown)}</Text>
          </View>
        </View>
      )}

      <View style={[s.card, { paddingBottom: 12 + insets.bottom }]}>
        {access === 'checking' ? (
          // The card's shape while access is checked: the three head lines (✕ stays usable) and the slider row
          <>
            <View style={s.head}>
              <SkGroup style={s.headText}>
                <SkLine h={16}><Skel w={112} h={9} r={4} /></SkLine>
                <SkLine h={24}><Skel w={136} h={18} r={6} d={0.1} /></SkLine>
                <SkLine h={16}><Skel w={176} h={9} r={4} d={0.2} /></SkLine>
              </SkGroup>
              <CloseButton onPress={close} />
            </View>
            <View style={s.sliderRow}>
              <Skel w={44} h={44} r={12} d={0.3} />
              <View style={s.trackCol}>
                <View style={s.track}><Skel h={4} r={2} d={0.1} /></View>
                <View style={[s.years, { flexDirection: 'row', justifyContent: 'space-between' }]}>
                  {[0, 0.1, 0.2, 0.3].map((d) => <Skel key={d} w={16} h={8} r={4} d={d} style={{ marginTop: 3 }} />)}
                </View>
              </View>
              <Skel w={44} h={44} r={12} d={0.2} />
            </View>
          </>
        ) : (
          <>
            <View style={s.head}>
              <View style={s.headText}>
                <Text style={s.kicker}>Historical imagery</Text>
                <Text style={[s.bigDate, loading && { opacity: 0.45 }]}>{shown ? fmtFull(shown) : '—'}</Text>
                <Text style={s.sub}>{loading ? 'Loading imagery…' : idx >= 0 ? `Esri Wayback · release ${idx + 1} of ${n}` : 'Esri Wayback'}</Text>
              </View>
              <CloseButton onPress={close} />
            </View>

            <View style={s.sliderRow}>
              <Pressable onPress={() => idx > 0 && change(years[idx - 1])} disabled={idx <= 0} hitSlop={6} accessibilityLabel="Earlier imagery"
                style={({ pressed }) => [s.step, idx <= 0 && { opacity: 0.35 }, pressed && { backgroundColor: '#f1f6fd' }]}>
                <ChevronLeft size={18} color={BLUE} strokeWidth={2.6} />
              </Pressable>
              <View style={s.trackCol}>
                <View style={s.track}
                  onLayout={(e: LayoutChangeEvent) => setTrackW(e.nativeEvent.layout.width)}
                  onStartShouldSetResponder={() => true}
                  onMoveShouldSetResponder={() => true}
                  onResponderTerminationRequest={() => false}
                  onResponderGrant={(e) => fromX(e.nativeEvent.locationX)}
                  onResponderMove={(e) => fromX(e.nativeEvent.locationX)}>
                  <View pointerEvents="none" style={s.rail} />
                  {trackW > 0 && years.map((y, i) => (i <= idx ? null : (
                    <View key={y} pointerEvents="none" style={[s.tick, {
                      left: pos(i) * trackW, top: yearStarts[i] ? 8 : 10, height: yearStarts[i] ? 12 : 8,
                      backgroundColor: yearStarts[i] ? '#b8c0cc' : '#d5dae2',
                    }]} />
                  )))}
                  <View pointerEvents="none" style={[s.fill, { width: pct * trackW }]} />
                  {trackW > 0 && <View pointerEvents="none" style={[s.knob, { left: pct * trackW - KNOB / 2 }]} />}
                </View>
                <View style={s.years}>
                  {trackW > 0 && yearLabels.map(({ y, i }) => (
                    <Text key={y} style={[s.yearText, { left: Math.min(0.96, Math.max(0.04, pos(i))) * trackW - 12 }]}>&apos;{y.slice(2)}</Text>
                  ))}
                </View>
              </View>
              <Pressable onPress={() => idx < n - 1 && change(years[idx + 1])} disabled={idx >= n - 1} hitSlop={6} accessibilityLabel="Later imagery"
                style={({ pressed }) => [s.step, idx >= n - 1 && { opacity: 0.35 }, pressed && { backgroundColor: '#f1f6fd' }]}>
                <ChevronRight size={18} color={BLUE} strokeWidth={2.6} />
              </Pressable>
            </View>
          </>
        )}
      </View>
    </>
  );
}

function CloseButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityLabel="Close" style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
      <X size={14} color="#4a5260" strokeWidth={2.6} />
    </Pressable>
  );
}

/** Purple → pink → amber strip (web: linear-gradient(90deg, #a855f7, #ec4899, #f59e0b)) */
function Gradient3() {
  return (
    <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ flex: 1, overflow: 'hidden' }}><Gradient from="#a855f7" to="#ec4899" horizontal /></View>
      <View style={{ flex: 1, overflow: 'hidden' }}><Gradient from="#ec4899" to="#f59e0b" horizontal /></View>
    </View>
  );
}

/** Crown box rocking -8° ↔ 8° every 2.5s */
function Wiggle({ children }: { children: ReactNode }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: 500, useNativeDriver: true }), Animated.delay(2000)]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View style={{ transform: [{ rotate: v.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: ['-8deg', '8deg', '-8deg', '8deg', '0deg'] }) }] }}>
      {children}
    </Animated.View>
  );
}

/** Logged-out "Login Required" card's blue (design) */
const GATE_BLUE = '#004aad';

const s = StyleSheet.create({
  // Bottom card over the nav bar (design: Satellite history)
  card: {
    position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 60, elevation: 20, backgroundColor: '#fff',
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 12, paddingTop: 10, gap: 8,
    boxShadow: '0px -6px 20px rgba(0,0,0,0.18)',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headText: { flex: 1, minWidth: 0, gap: 1 },
  kicker: { fontSize: 12, color: '#6b7380', fontFamily: fonts.bold },
  bigDate: { fontSize: 20, lineHeight: 24, color: '#14181f', fontFamily: fonts.extrabold },
  sub: { fontSize: 12, color: '#6b7380', fontFamily: fonts.medium },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  trackCol: { flex: 1, minWidth: 0, gap: 4 },
  track: { height: 28, justifyContent: 'center' },
  rail: { position: 'absolute', left: 0, right: 0, top: 12, height: 4, borderRadius: 2, backgroundColor: '#e3e7ee' },
  fill: { position: 'absolute', left: 0, top: 12, height: 4, borderRadius: 2, backgroundColor: BLUE },
  tick: { position: 'absolute', width: 1.5, marginLeft: -0.75 },
  knob: {
    position: 'absolute', top: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', borderWidth: 3, borderColor: BLUE,
    boxShadow: '0px 1px 4px rgba(0,0,0,0.25)',
  },
  years: { height: 14 },
  yearText: { position: 'absolute', width: 24, textAlign: 'center', fontSize: 10, color: '#9aa1ab', fontFamily: fonts.semibold },
  // Map pill under the search bar: "Imagery · 11 Aug 2025"
  pillWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 40, elevation: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(20,24,31,0.82)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  pillText: { fontSize: 12, color: '#fff', fontFamily: fonts.bold },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' },
  gate: { width: 288, backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', elevation: 16 },
  gateBar: { height: 6 },
  // Logged-out card (design): blue strip on top, blue lock tile, solid blue 44 button
  gatePlain: { elevation: 0, boxShadow: '0px 16px 32px rgba(0,0,0,0.25)' },
  gateIconBlue: { backgroundColor: '#eef3fb' },
  gateTitlePlain: { fontSize: 16, color: '#14181f' },
  gateTextPlain: { color: '#9aa1ab' },
  gateBtnSolid: { backgroundColor: GATE_BLUE, height: 44, paddingVertical: 0, justifyContent: 'center', elevation: 0 },
  closeTextPlain: { color: '#9aa1ab' },
  gateBody: { padding: 24, alignItems: 'center', gap: 16 },
  gateIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: '#faf5ff', alignItems: 'center', justifyContent: 'center' },
  crownBox: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#fefce8', alignItems: 'center', justifyContent: 'center' },
  gateTitle: { fontSize: 16, fontFamily: fonts.bold, color: '#1e293b' },
  gateText: { fontSize: 12, lineHeight: 19, color: '#94a3b8', textAlign: 'center', fontFamily: fonts.regular, marginTop: 6 },
  gateBtn: { overflow: 'hidden', borderRadius: 12, paddingVertical: 10, alignItems: 'center', elevation: 6 },
  gateBtnText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  gateNote: { fontSize: 10, color: '#9ca3af', fontFamily: fonts.semibold },
  closeText: { fontSize: 12, color: '#9ca3af', fontFamily: fonts.semibold, textAlign: 'center' },
});
