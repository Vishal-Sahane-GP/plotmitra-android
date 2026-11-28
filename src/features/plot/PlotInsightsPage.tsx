import { useEffect, useMemo, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { Bookmark, ChevronLeft, Lock, MapPin } from 'lucide-react-native';
import { Button, C, Card, usePresence, useBackClose } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { isLockError } from '@/lib/planRequest';
import { parcelKey, parcelPlace, type Parcel } from '@/lib/types';
import { useAuth } from '@/auth/AuthContext';
import { OwnersPanel, RatesPanel, RisksPanel, ZonePanel, useZone } from '@/features/insights/Panels';
import { normalCase, pointGeometry, ownersKey, type ParcelInfo } from '@/features/insights/requests';
import { peekRequest } from '@/lib/useCachedRequest';
import { ShareLocationCard } from './ShareLocationCard';
import { useSaveParcel } from './useSaveParcel';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'owners', label: 'Owners' },
  { id: 'zoning', label: 'Zoning' },
  { id: 'rates', label: 'Rates' },
  { id: 'risks', label: 'Risks' },
] as const;
type TabId = typeof TABS[number]['id'];

export const parcelInfo = (p: Parcel | null): ParcelInfo | null => p && ({
  gut: p.gut, village: p.village, taluka: p.taluka, district: p.district,
  villageEn: p.villageEn || p.village, talukaEn: p.talukaEn || p.taluka, districtEn: p.districtEn || p.district,
});

type Props = { visible: boolean; parcel: Parcel | null; bottom: number; onBack: () => void; onExport: () => void };

/** Full-screen Insights page, opened from the peek card */
export function PlotInsightsPage({ visible, parcel, bottom, onBack, onExport }: Props) {
  const insets = useSafeAreaInsets();
  const { isLoggedIn } = useAuth();
  const { mounted, anim } = usePresence(visible && !!parcel);
  useBackClose(visible, onBack);
  const { saved, saving, toggle } = useSaveParcel(parcel);
  const [tab, setTab] = useState<TabId>('overview');
  const [visited, setVisited] = useState<Record<string, boolean>>({ overview: true });
  const [shareOpen, setShareOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const key = parcelKey(parcel);

  useEffect(() => { setTab('overview'); setVisited({ overview: true }); setShareOpen(false); }, [key]);

  const coords = parcel?.coordinates;
  const geometry = useMemo(() => (coords ? pointGeometry(coords.lng, coords.lat) : null), [coords?.lat, coords?.lng]);
  const info = useMemo(() => parcelInfo(parcel), [key]);
  const zone = useZone(geometry, isLoggedIn);
  // Only for the lock icon on the tab bar (reads the Owners panel's result)
  const owners = peekRequest(visited.owners ? ownersKey(info) : null) ?? {};
  const upgrade = () => events.openPayment.emit();

  if (!mounted || !parcel) return null;

  const dpZone = zone.data?.landuse?.zone && normalCase(zone.data.landuse.zone);
  const rpZone = zone.data?.rp?.zone && normalCase(zone.data.rp.zone);
  const dpRoad = zone.data?.dproads?.zone && normalCase(zone.data.dproads.zone);
  const glance = [dpZone && `DP zone: ${dpZone}.`, rpZone && `Regional plan: ${rpZone}.`, dpRoad && `DP road: ${dpRoad}.`]
    .filter(Boolean).join(' ');
  const cards = [dpZone && { label: 'DP zone', value: dpZone }, rpZone && { label: 'Regional Plan', value: rpZone },
    dpRoad && { label: 'DP road', value: dpRoad }].filter(Boolean) as { label: string; value: string }[];
  const coordsText = coords ? `${coords.lat.toFixed(6)}°N, ${coords.lng.toFixed(6)}°E` : '';

  const select = (id: TabId) => { setTab(id); setVisited((v) => ({ ...v, [id]: true })); };
  const copy = async () => {
    await Clipboard.setStringAsync(coordsText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const lockedTab = (id: TabId) =>
    (id === 'zoning' && isLockError(zone.error)) || (id === 'owners' && isLockError(owners.error));

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });

  return (
    <Animated.View style={[s.page, { bottom, paddingTop: insets.top, opacity: anim, transform: [{ translateY }] }]}>
      {/* Header */}
      <View style={[s.header, { paddingBottom: isLoggedIn ? 0 : 10 }]}>
        <View style={s.headRow}>
          <Pressable onPress={onBack} style={s.round} accessibilityLabel="Back"><ChevronLeft size={18} color={C.dark} /></Pressable>
          <View style={{ flex: 1 }}>
            <Text style={s.title} numberOfLines={1}>Gut {parcel.gut || '—'}</Text>
            {!!parcelPlace(parcel) && <Text style={s.place} numberOfLines={1}>{parcelPlace(parcel)}</Text>}
          </View>
          <Pressable onPress={toggle} disabled={saving} style={[s.round, saved && { backgroundColor: '#eaf0fa' }]}
            accessibilityLabel={saved ? 'Saved' : 'Save'}>
            <Bookmark size={18} color={saved ? C.blue : C.dark} fill={saved ? C.blue : 'none'} />
          </Pressable>
        </View>
        {isLoggedIn && (
          <View style={s.tabs}>
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <Pressable key={t.id} onPress={() => select(t.id)} style={[s.tab, active && s.tabActive]}>
                  <Text style={[s.tabText, active && { color: C.blue }]}>{t.label}</Text>
                  {lockedTab(t.id) && <Lock size={11} color={C.red} strokeWidth={2.6} style={{ marginLeft: 4 }} />}
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {/* Body */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingBottom: 20, gap: 10 }}>
        {!isLoggedIn ? (
          <View style={s.login}>
            <View style={s.loginIcon}><Lock size={24} color={C.blue} /></View>
            <Text style={s.loginTitle}>Login Required</Text>
            <Text style={s.loginText}>Please login to view land insights</Text>
            <Button label="Login to Continue" onPress={() => events.openLogin.emit()} style={{ paddingHorizontal: 24 }} />
          </View>
        ) : (
          <>
            {tab === 'overview' && (
              <>
                {!!glance && (
                  <View style={s.glance}>
                    <Text style={s.glanceKicker}>At a glance</Text>
                    <Text style={s.glanceText}>{glance}</Text>
                  </View>
                )}
                {zone.loading && <Text style={s.hint}>Checking zone…</Text>}
                {!zone.loading && cards.length === 0 && !isLockError(zone.error) && (
                  <Text style={s.hint}>{zone.error ? "Couldn't check zoning" : 'No zoning data found for this plot'}</Text>
                )}
                {cards.length > 0 && (
                  <View style={s.grid}>
                    {cards.map((c) => (
                      <Card key={c.label} style={s.gridCard}>
                        <Text style={s.small}>{c.label}</Text>
                        <Text style={s.value}>{c.value}</Text>
                      </Card>
                    ))}
                  </View>
                )}
                {coords && (
                  <Card style={s.coordCard}>
                    <MapPin size={18} color={C.red} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.small}>Coordinates</Text>
                      <Text style={s.mono} numberOfLines={1}>{coordsText}</Text>
                    </View>
                    <Pressable onPress={copy} hitSlop={8}>
                      <Text style={[s.copy, { color: copied ? '#15803d' : C.blue }]}>{copied ? 'Copied' : 'Copy'}</Text>
                    </Pressable>
                  </Card>
                )}
                {parcel.authority && (
                  <Card>
                    <Text style={s.value}>{parcel.authority.name || '—'}</Text>
                    <View style={[s.grid, { marginTop: 8 }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.small}>Category</Text>
                        <Text style={s.meta}>{parcel.authority.category || '—'}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.small}>District</Text>
                        <Text style={s.meta}>{parcel.authority.district || '—'}</Text>
                      </View>
                    </View>
                  </Card>
                )}
              </>
            )}
            {tab === 'owners' && <OwnersPanel info={info} onUpgrade={upgrade} />}
            {tab === 'zoning' && <ZonePanel geometry={geometry} onUpgrade={upgrade} />}
            {tab === 'rates' && <RatesPanel info={info} onUpgrade={upgrade} />}
            {tab === 'risks' && <RisksPanel geometry={geometry} onUpgrade={upgrade} />}
          </>
        )}
      </ScrollView>

      {/* Footer */}
      <View style={s.footer}>
        {coords && shareOpen && <ShareLocationCard lat={coords.lat} lng={coords.lng} onClose={() => setShareOpen(false)} />}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label="Download report" variant="outline" style={{ flex: 1 }}
            onPress={() => (isLoggedIn ? onExport() : events.openLogin.emit())} />
          <Button label="Share location" style={{ flex: 1 }} disabled={!coords} onPress={() => setShareOpen(!shareOpen)} />
        </View>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  page: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: C.page, zIndex: 52, elevation: 20 },
  header: { backgroundColor: '#fff', paddingTop: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontFamily: fonts.extrabold, color: C.dark },
  place: { fontSize: 12, color: C.muted, fontFamily: fonts.regular },
  tabs: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  tab: { height: 40, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: C.blue },
  tabText: { fontSize: 13, fontFamily: fonts.bold, color: C.muted },
  login: { alignItems: 'center', gap: 12, paddingVertical: 40 },
  loginIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#eaf0fa', alignItems: 'center', justifyContent: 'center' },
  loginTitle: { fontSize: 15, fontFamily: fonts.bold, color: C.dark },
  loginText: { fontSize: 13, color: C.muted, fontFamily: fonts.regular },
  glance: { borderRadius: 16, backgroundColor: C.blue, padding: 16 },
  glanceKicker: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 0.9, textTransform: 'uppercase', color: 'rgba(255,255,255,0.85)' },
  glanceText: { marginTop: 6, fontSize: 15, lineHeight: 22, fontFamily: fonts.semibold, color: '#fff' },
  hint: { fontSize: 12, color: C.faint, paddingHorizontal: 4, fontFamily: fonts.regular },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridCard: { flexBasis: '48%', flexGrow: 1 },
  small: { fontSize: 11, fontFamily: fonts.semibold, color: C.faint },
  value: { fontSize: 15, fontFamily: fonts.bold, color: C.dark, marginTop: 3 },
  meta: { fontSize: 13, fontFamily: fonts.semibold, color: C.dark },
  coordCard: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mono: { fontSize: 13, fontFamily: 'monospace', color: C.dark },
  copy: { fontSize: 12, fontFamily: fonts.bold },
  footer: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.border, padding: 10, paddingHorizontal: 14, gap: 8 },
});
