import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { ChevronLeft, ChevronRight, Lock, X } from 'lucide-react-native';
import { Button, C } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { kv } from '@/lib/kv';
import { getValidAccessToken } from '@/lib/api';
import { isPlanActive } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import { WAYBACK_CONFIG_URL } from '@/map/layers';
import { useMapState } from '@/map/MapContext';

const CACHE_KEY = 'wayback_versions_cache_v2';
const CACHE_TTL_DAYS = 30;
const DEBOUNCE_MS = 700;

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

const fmtShort = (d: string) => { const [y, m] = d.split('-'); return m ? `${parseInt(m, 10)}/${y.slice(2)}` : d; };
const fmtFull = (d: string | null) => {
  if (!d) return '';
  const [y, m, day] = d.split('-').map((n) => parseInt(n, 10));
  return new Date(y, m - 1, day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Historical satellite imagery (Esri Wayback) with a date slider */
export function SatelliteTool({ bottom }: { bottom: number }) {
  const m = useMapState();
  const { isLoggedIn, user } = useAuth();
  const open = m.tool === 'satellite';
  const [versions, setVersions] = useState<Versions | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [access, setAccess] = useState<'checking' | 'ok' | 'expired' | null>(null);
  const [trackW, setTrackW] = useState(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { loadVersions().then(setVersions).catch(() => {}); }, []);

  // Basic/Pro skip the trial check; Free users are checked by the backend (5 free sessions)
  useEffect(() => {
    if (!open || !isLoggedIn) { setAccess(null); return; }
    if (isPlanActive(user)) { setAccess('ok'); return; }
    setAccess('checking');
    // Same rule as the web app: only 402 means the trial is used up; anything else lets the user in
    getValidAccessToken()
      .then((token) => fetch('https://plotmitra.geopulsea.com/api/api/satellite/check-access', {
        method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {},
      }))
      .then((res) => setAccess(res.status === 402 ? 'expired' : 'ok'))
      .catch(() => setAccess('ok'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isLoggedIn]);

  const apply = useCallback((date: string) => {
    if (!versions) return;
    const release = versions.yearMap[date];
    if (!release) return;
    m.setWaybackRelease(release);
    setLoaded(date);
  }, [versions, m]);

  // Open on the latest imagery
  useEffect(() => {
    if (!open || access !== 'ok' || !versions) return;
    const latest = versions.years[versions.years.length - 1];
    setSelected(latest);
    apply(latest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, access, versions]);

  useEffect(() => {
    if (open) return;
    if (debounce.current) clearTimeout(debounce.current);
    m.setWaybackRelease(null);
    setLoaded(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const change = (date: string) => {
    setSelected(date);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => apply(date), DEBOUNCE_MS);
  };

  const close = () => m.setTool('none');
  if (!open) return null;

  const gate = !isLoggedIn || access === 'expired';
  if (gate) {
    return (
      <Modal transparent animationType="fade" visible onRequestClose={close}>
        <Pressable style={s.backdrop} onPress={close}>
          <View style={s.gate}>
            <View style={s.gateBar} />
            <View style={s.gateBody}>
              {!isLoggedIn ? (
                <>
                  <View style={s.gateIcon}><Lock size={28} color={C.purple} /></View>
                  <Text style={s.gateTitle}>Login Required</Text>
                  <Text style={s.gateText}>Please login to access historical satellite imagery</Text>
                  <Button label="Login to Continue" color={C.purple} style={{ alignSelf: 'stretch' }}
                    onPress={() => { close(); events.openLogin.emit(); }} />
                </>
              ) : (
                <>
                  <Text style={{ fontSize: 32 }}>👑</Text>
                  <Text style={s.gateTitle}>Free Trial Ended</Text>
                  <Text style={s.gateText}>You've used your 5 free sessions. Upgrade to continue.</Text>
                  <Button label="Upgrade Plan 👑" color="#d97706" style={{ alignSelf: 'stretch' }}
                    onPress={() => { close(); events.openPayment.emit(); }} />
                  <Text style={s.gateNote}>Basic & Pro plans available</Text>
                </>
              )}
              <Pressable onPress={close}><Text style={s.closeText}>Close</Text></Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>
    );
  }

  const years = versions?.years ?? [];
  const idx = selected ? years.indexOf(selected) : -1;
  const pct = years.length > 1 && idx >= 0 ? idx / (years.length - 1) : 0;
  const fromX = (px: number) => {
    if (!years.length || trackW <= 0) return;
    const i = Math.round(Math.max(0, Math.min(1, px / trackW)) * (years.length - 1));
    if (years[i] !== selected) change(years[i]);
  };

  return (
    <View style={[s.bar, { bottom: bottom + 10 }]}>
      {access === 'checking' || !versions ? (
        <Text style={s.checking}>{access === 'checking' ? 'Checking access…' : 'Loading imagery dates…'}</Text>
      ) : (
        <>
          <Pressable onPress={() => idx > 0 && change(years[idx - 1])} disabled={idx <= 0} style={s.arrow} hitSlop={8}>
            <ChevronLeft size={16} color={idx <= 0 ? '#d1d5db' : '#374151'} />
          </Pressable>
          <Text style={s.edge}>{fmtShort(years[0] ?? '')}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[s.date, { opacity: loaded === selected ? 1 : 0.5 }]} numberOfLines={1}>{fmtFull(selected)}</Text>
            <View
              style={s.track}
              onLayout={(e: LayoutChangeEvent) => setTrackW(e.nativeEvent.layout.width)}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => fromX(e.nativeEvent.locationX)}
              onResponderMove={(e) => fromX(e.nativeEvent.locationX)}
            >
              <View style={s.rail} />
              <View style={[s.fill, { width: `${pct * 100}%` }]} />
              <View style={[s.thumb, { left: pct * trackW - 6 }]} />
            </View>
          </View>
          <Text style={s.edge}>{fmtShort(years[years.length - 1] ?? '')}</Text>
          <Pressable onPress={() => idx < years.length - 1 && change(years[idx + 1])} disabled={idx >= years.length - 1} style={s.arrow} hitSlop={8}>
            <ChevronRight size={16} color={idx >= years.length - 1 ? '#d1d5db' : '#374151'} />
          </Pressable>
        </>
      )}
      <Pressable onPress={close} style={s.arrow} hitSlop={8}><X size={14} color="#9ca3af" /></Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    position: 'absolute', left: 10, right: 10, zIndex: 45, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: 'rgba(255,255,255,0.97)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, elevation: 8,
  },
  checking: { flex: 1, textAlign: 'center', fontSize: 12, color: '#6b7280', fontFamily: 'monospace' },
  arrow: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.05)', alignItems: 'center', justifyContent: 'center' },
  edge: { fontSize: 11, color: '#9ca3af', fontFamily: 'monospace' },
  date: { fontSize: 11, color: '#1d4ed8', fontFamily: fonts.bold, textAlign: 'center', marginBottom: 2 },
  track: { height: 24, justifyContent: 'center' },
  rail: { position: 'absolute', left: 0, right: 0, height: 5, borderRadius: 3, backgroundColor: '#d1d5db' },
  fill: { position: 'absolute', left: 0, height: 5, borderRadius: 3, backgroundColor: '#2563eb' },
  thumb: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: '#1e40af', borderWidth: 2, borderColor: '#fff' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' },
  gate: { width: 288, backgroundColor: '#fff', borderRadius: 18, overflow: 'hidden' },
  gateBar: { height: 4, backgroundColor: C.purple },
  gateBody: { padding: 24, alignItems: 'center', gap: 12 },
  gateIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#faf5ff', alignItems: 'center', justifyContent: 'center' },
  gateTitle: { fontSize: 16, fontFamily: fonts.bold, color: '#1e293b' },
  gateText: { fontSize: 12, lineHeight: 18, color: '#94a3b8', textAlign: 'center', fontFamily: fonts.regular },
  gateNote: { fontSize: 10, color: '#9ca3af', fontFamily: fonts.semibold },
  closeText: { fontSize: 13, color: '#6b7280', fontFamily: fonts.semibold, paddingTop: 4 },
});
