import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { distance as turfDistance, point } from '@turf/turf';
import { Lock, Mountain } from 'lucide-react-native';
import { Button, C, CloseButton, Sheet } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { errorCode, planJson } from '@/lib/planRequest';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
import { ElevationChart } from './ElevationChart';

type ProfilePoint = { lat: number; lng: number; distance: number; elevation: number };
type Profile = { points: ProfilePoint[]; total_distance: number; min_elevation: number; max_elevation: number };

const ratio = (pct: number) => (pct === 0 ? '1:∞' : `1:${Math.round(100 / Math.abs(pct))}`);
const fmtKm = (km: number) => (km < 1 ? `${(km * 1000).toFixed(0)} m` : `${km.toFixed(2)} km`);

/** Elevation profile between two tapped points */
export function SlopeTool({ bottom }: { bottom: number }) {
  const m = useMapState();
  const { isLoggedIn } = useAuth();
  const open = m.tool === 'slope';
  const [pts, setPts] = useState<[number, number][]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [distKm, setDistKm] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const ptsRef = useRef(pts);
  ptsRef.current = pts;

  const clear = () => { setPts([]); setProfile(null); setError(null); setLoading(false); setScrub(null); };

  useEffect(() => {
    if (!open) { clear(); m.setOverlay('slope', null); return; }
    return m.claimPress(({ lngLat }) => {
      const base = ptsRef.current.length >= 2 ? [] : ptsRef.current;
      if (ptsRef.current.length >= 2) { setProfile(null); setError(null); }
      const next = [...base, lngLat];
      setPts(next);
      if (next.length === 2) fetchProfile(next);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const fetchProfile = async ([a, b]: [number, number][]) => {
    const km = turfDistance(point(a), point(b), { units: 'kilometers' });
    setDistKm(km);
    setLoading(true); setError(null); setProfile(null);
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

  // Map overlay: picked points, the profile line, and the scrubbed point
  useEffect(() => {
    if (!open) return;
    const line = profile ? profile.points.map((p) => [p.lng, p.lat] as [number, number]) : pts.length === 2 ? pts : null;
    const sp = scrub != null && profile ? profile.points[scrub] : null;
    m.setOverlay('slope', {
      color: C.pink,
      points: sp ? [...pts, [sp.lng, sp.lat]] : pts,
      line,
      dashed: true,
      labels: sp ? [{ coord: [sp.lng, sp.lat], text: `${Math.round(sp.elevation)} m` }] : [],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, profile, scrub, open]);

  const close = () => m.setTool('none');
  const upgrade = () => events.openPayment.emit();
  const login = () => { close(); events.openLogin.emit(); };

  const elevA = profile?.points[0]?.elevation;
  const elevB = profile?.points[profile.points.length - 1]?.elevation;
  const diff = elevA != null && elevB != null ? elevB - elevA : 0;
  const slope = profile ? (diff / profile.total_distance) * 100 : null;

  return (
    <Sheet visible={open} onClose={close} bottom={bottom} backdrop={false} maxHeight="60%" zIndex={50}>
      <View style={s.header}>
        <View style={s.headLeft}><Mountain size={16} color="#fff" /><Text style={s.headTitle}>Elevation Profile</Text></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {pts.length > 0 && (
            <Pressable onPress={clear} style={s.clear}><Text style={s.clearText}>Clear</Text></Pressable>
          )}
          <CloseButton onPress={close} size={28} />
        </View>
      </View>
      <ScrollView contentContainerStyle={s.body}>
        {!isLoggedIn || error === 'REQUIRES_LOGIN' ? (
          <Gate icon={<Lock size={28} color={C.purple} />} title="Login Required" text="Please login to use elevation profile"
            button="Login to Continue" onPress={login} />
        ) : (
          <>
            {pts.length === 0 && <Text style={s.hint}>Tap two points on the map to see elevation profile</Text>}
            {pts.length === 1 && <Text style={s.hintPink}>Select second point</Text>}
            {loading && (
              <View style={s.loading}><ActivityIndicator color={C.pink} /><Text style={s.hint}>Fetching elevation...</Text></View>
            )}
            {!loading && profile && slope != null && (
              <>
                <View style={s.stats}>
                  <Stat label="Distance" value={fmtKm(distKm)} />
                  <Stat label="Slope" value={`${slope > 0 ? '⬆' : '⬇'} ${Math.abs(slope).toFixed(1)}%`} sub={ratio(slope)} />
                  <Stat label="Elevation" value={`${elevA} → ${elevB}`} sub="m" />
                  <Stat label="Change" value={`${diff > 0 ? '+' : ''}${diff.toFixed(0)}m`}
                    color={diff > 0 ? '#16a34a' : diff < 0 ? '#dc2626' : '#4b5563'} />
                </View>
                <ElevationChart data={profile.points.map((p) => ({ distance: p.distance, elevation: p.elevation }))} onScrub={setScrub} />
              </>
            )}
            {error && !loading && error !== 'REQUIRES_LOGIN' && (
              error === 'FREE_TRIAL_EXPIRED' || error === 'REQUIRES_PLAN' ? (
                <Gate icon={<Text style={{ fontSize: 26 }}>👑</Text>}
                  title={error === 'FREE_TRIAL_EXPIRED' ? 'Free Trial Ended' : 'Premium Feature'}
                  text={error === 'FREE_TRIAL_EXPIRED' ? "You've used your 5 free calculations. Upgrade to continue." : 'Upgrade to Basic plan to use elevation profile'}
                  button="Upgrade Plan 👑" onPress={upgrade} color="#d97706" />
              ) : (
                <Gate icon={<Text style={{ fontSize: 22 }}>⚠️</Text>} title="Could not fetch elevation" text={error} />
              )
            )}
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, color ? { color } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {!!sub && <Text style={s.statSub}>{sub}</Text>}
    </View>
  );
}

function Gate({ icon, title, text, button, onPress, color }: {
  icon: React.ReactNode; title: string; text: string; button?: string; onPress?: () => void; color?: string;
}) {
  return (
    <View style={s.gate}>
      <View style={s.gateIcon}>{icon}</View>
      <Text style={s.gateTitle}>{title}</Text>
      <Text style={s.gateText}>{text}</Text>
      {button && <Button label={button} onPress={onPress} color={color ?? C.purple} style={{ alignSelf: 'stretch', height: 44 }} />}
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.pink },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headTitle: { color: '#fff', fontSize: 14, fontFamily: fonts.bold },
  clear: { backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 },
  clearText: { color: '#fff', fontSize: 12, fontFamily: fonts.semibold },
  body: { padding: 16, gap: 12 },
  hint: { textAlign: 'center', fontSize: 12, color: '#9ca3af', fontFamily: fonts.regular, paddingVertical: 6 },
  hintPink: { textAlign: 'center', fontSize: 12, color: C.pink, fontFamily: fonts.semibold },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12 },
  stats: { flexDirection: 'row', gap: 6 },
  stat: { flex: 1, backgroundColor: '#fdf2f8', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 5, alignItems: 'center' },
  statLabel: { fontSize: 8, color: '#f472b6', textTransform: 'uppercase', letterSpacing: 0.6, fontFamily: fonts.semibold },
  statValue: { fontSize: 12, fontFamily: fonts.bold, color: '#1f2937' },
  statSub: { fontSize: 9, color: '#db2777', fontFamily: 'monospace' },
  gate: { alignItems: 'center', gap: 8, paddingVertical: 16, paddingHorizontal: 12 },
  gateIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#faf5ff', alignItems: 'center', justifyContent: 'center' },
  gateTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#334155' },
  gateText: { fontSize: 12, color: '#94a3b8', textAlign: 'center', fontFamily: fonts.regular },
});
