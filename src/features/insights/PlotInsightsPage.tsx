import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { Bookmark, ChevronDown, ChevronLeft, ChevronRight, House, LayoutGrid, Lock, MapPin } from 'lucide-react-native';
import { C, usePresence, useBackClose } from '@/components/ui';
import { SkGroup, SkLine, Skel } from '@/components/Skeleton';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { isLockError } from '@/lib/planRequest';
import { useCachedRequest } from '@/lib/useCachedRequest';
import { isActivePro, isPlanActive } from '@/lib/plans';
import { parcelKey, type Parcel } from '@/lib/types';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
import { FAB_RISE } from '@/features/map/NavBar';
import { reportJob, useReportJob } from '@/features/plot/reportJob';
import { useSaveParcel } from '@/features/plot/useSaveParcel';
import { ShareLocationCard } from '@/features/plot/ShareLocationCard';
import { useZone } from './ClassicPanels';
import { GovernsCard } from './GovernsCard';
import {
  AdvantagesList, isAdvantageHit, isRestrictionHit, LayoutsList, OwnersList, RatesPanel, RisksList,
} from './PlotPanels';
import {
  fetchLayouts, fetchRates, fetchRisks, financialYears, isNotDeployed, layoutsKey, ownersKey, parcelInfo,
  pointGeometry, ratesKey, risksKey, type SanctionedLayout,
} from './requests';

/**
 * Land Insights for a selected plot as the website's mobile Insights page (plotmitrafront PlotInsightsPage.jsx):
 * a full-screen page on the nav bar — header (Back · Gut · place · Save), tabs Overview / Owners / Zoning / Rates /
 * Risks (🔒 on locked ones), and a footer with Generate report and Share location.
 * The app's own parts are placed in it: "Who governs this land?", nearby sanctioned layouts (with View on map) and
 * "What can I build here?" on Overview, and the advantages under the restrictions on Risks.
 * Owners, rates and risks are only asked for once their tab is opened; the layouts as soon as the page opens.
 */

export type TabId = 'overview' | 'owners' | 'zoning' | 'rates' | 'risks';
/** The layouts list as it was left for the map (open layout, scroll is not kept on this page) */
export type LayoutsUi = { idx: number | null; y: number };

const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'owners', label: 'Owners' },
  { id: 'zoning', label: 'Zoning' },
  { id: 'rates', label: 'Rates' },
  { id: 'risks', label: 'Risks' },
];

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
const lower = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
/** "18.512345°N, 73.678912°E" */
const coordText = (lat: number, lng: number) =>
  `${Math.abs(lat).toFixed(6)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(6)}°${lng >= 0 ? 'E' : 'W'}`;

export function PlotInsightsPage({ visible, parcel, bottom, onBack, onToast, governsOpen, onGovernsOpen, initialLayoutsUi, onShowLayouts }: {
  visible: boolean; parcel: Parcel;
  /** The top of the nav bar: the page sits on it */
  bottom: number;
  onBack: () => void; onToast: (msg: string) => void;
  /** "Who governs this land?" sheet, opened from the plot card's authority chip */
  governsOpen?: boolean; onGovernsOpen?: (open: boolean) => void;
  /** Back from the layouts on the map: Overview with the layouts list open again, that layout open */
  initialLayoutsUi?: LayoutsUi | null;
  /** "View on map" (a layout's index) / "Show all layouts on map" */
  onShowLayouts?: (layouts: SanctionedLayout[], which: number | 'all', ui: LayoutsUi) => void;
}) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const m = useMapState();
  const { mounted, anim } = usePresence(visible);
  useBackClose(visible, onBack);

  // Tab, visited tabs (their data is asked for from the first visit), share card: back to the start for another plot
  const [tab, setTab] = useState<TabId>('overview');
  const [visited, setVisited] = useState<Record<TabId, boolean>>({ overview: true, owners: false, zoning: false, rates: false, risks: false });
  const [shareOpen, setShareOpen] = useState(false);
  const [layOpen, setLayOpen] = useState(!!initialLayoutsUi);
  const [shownFor, setShownFor] = useState(parcel);
  if (shownFor !== parcel) {
    setShownFor(parcel);
    setTab('overview'); setVisited({ overview: true, owners: false, zoning: false, rates: false, risks: false });
    setShareOpen(false); setLayOpen(false);
  }
  const selectTab = (id: TabId) => { setTab(id); if (!visited[id]) setVisited((v) => ({ ...v, [id]: true })); };

  const c = parcel.coordinates;
  const geometry = useMemo(() => pointGeometry(c.lng, c.lat), [c.lng, c.lat]);
  const info = useMemo(() => parcelInfo(parcel), [parcel]);
  const areaM2 = m.selectedShape?.key === parcel && m.selectedShape.areaM2 ? m.selectedShape.areaM2 : null;
  const upgrade = () => events.openPayment.emit();

  // Zone (Overview and Zoning)
  const zone = useZone(geometry);
  const zoneLocked = !!zone.error && isLockError(zone.error);
  const dpZone = zone.data?.landuse?.zone ? lower(String(zone.data.landuse.zone)) : null;
  const rpZone = zone.data?.rp?.zone ? lower(String(zone.data.rp.zone)) : null;
  const dpRoad = zone.data?.dproads?.zone ? lower(String(zone.data.dproads.zone)) : null;
  const zoneCards = [
    dpZone && { label: 'DP zone', value: dpZone },
    rpZone && { label: 'Regional Plan', value: rpZone },
    dpRoad && { label: 'DP road', value: dpRoad },
  ].filter(Boolean) as { label: string; value: string }[];
  const glance = [dpZone && `DP zone: ${dpZone}.`, rpZone && `Regional plan: ${rpZone}.`, dpRoad && `DP road: ${dpRoad}.`].filter(Boolean).join(' ');

  // Owners: a Basic feature — without an active paid plan the tab is locked from the start; with one, still locked
  // if the owners list answers "plan required" for this plot
  const ownersByPlan = isPlanActive(user);
  const oKey = ownersKey(info);
  const [ownersLockedFor, setOwnersLockedFor] = useState<string | null>(null);
  const ownersLocked = !ownersByPlan || (!!oKey && ownersLockedFor === oKey);

  // Rates (asked for once the tab is opened)
  const [years] = useState(() => financialYears());
  const [year, setYear] = useState(years[0]);
  const [picked, setPicked] = useState<string | null>(null);
  const changeYear = (y: string) => { setYear(y); setPicked(null); };
  // Rates: a paid feature like owners — without an active paid plan the tab is locked from the start and the
  // rates aren't asked for
  const ratesByPlan = isPlanActive(user);
  const rates = useCachedRequest<any>(ratesByPlan && visited.rates ? ratesKey(info, year) : null, () => fetchRates(info!, year));
  // Another year picked: the last rates stay (dimmed) until the new ones arrive (this plot's only)
  const ratePlot = `${info?.district}|${info?.taluka}|${info?.village}|${info?.gut}`;
  const [shownRates, setShownRates] = useState<{ data: any; plot: string } | null>(null);
  if (!rates.loading && rates.data && shownRates?.data !== rates.data) setShownRates({ data: rates.data, plot: ratePlot });
  const refreshing = rates.loading && shownRates?.plot === ratePlot;
  const rateData = refreshing ? shownRates!.data : rates.data;
  const ratesLocked = !ratesByPlan || (!!rates.error && isLockError(rates.error));

  // Restrictions and advantages: one check (asked for once the tab is opened)
  const risks = useCachedRequest<any>(visited.risks ? risksKey(geometry) : null, () => fetchRisks(geometry));
  const risksLocked = !!risks.error && isLockError(risks.error);
  const { riskData, plusHits } = useMemo(() => {
    const d = risks.data;
    if (!d) return { riskData: d, plusHits: [] as any[] };
    const all: any[] = d.results ?? [];
    const hits = all.filter(isRestrictionHit);
    return { riskData: { ...d, results: hits, layers_matched: hits.length }, plusHits: all.filter(isAdvantageHit) };
  }, [risks.data]);
  const matched = Number(riskData?.layers_matched ?? 0);
  const checked = risks.data?.layers_checked;

  // Sanctioned layouts within 1 km (asked for when the page opens: the Overview row shows the count)
  const layouts = useCachedRequest(visible ? layoutsKey(geometry) : null, () => fetchLayouts(geometry));
  const layoutsLocked = !!layouts.error && isLockError(layouts.error);
  const laySoon = !!layouts.error && !layoutsLocked && isNotDeployed(layouts.error);
  const layFailed = !!layouts.error && !layoutsLocked && !laySoon;
  const layList = layouts.data?.layouts ?? [];
  const layCount = layList.length;
  const layValue = layoutsLocked ? 'PRO' : laySoon ? 'Coming soon' : layFailed ? 'Not available'
    : layouts.data ? (layCount ? `${layCount} layout${layCount > 1 ? 's' : ''}` : 'No layouts') : '';
  const layUi = useRef<LayoutsUi>({ idx: initialLayoutsUi?.idx ?? null, y: 0 });
  const toMap = (which: number | 'all') => {
    const ui = { idx: which === 'all' ? layUi.current.idx : which, y: 0 };
    onShowLayouts?.(layList, which, ui);
  };

  // Coordinates: Copy → "Copied" for 1.5 s
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);
  const copyCoords = async () => {
    try { await Clipboard.setStringAsync(coordText(c.lat, c.lng)); } catch { return; }
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  // Save (header): saves with the default name; renaming is on the Saved plots page
  const save = useSaveParcel(parcel);
  const onSave = async () => {
    const res = await save.toggle();
    if (res === true) onToast('Plot saved');
    else if (res === false) onToast('Removed from saved plots');
  };

  // Generate report: the same PDF as the plot card's Report button; progress shows in ReportStatusCard
  const job = useReportJob();
  const key = parcelKey(parcel);
  const reportLoading = job.status === 'running' && job.key === key;
  const reportBusy = job.status === 'running' || job.status === 'needFolder';
  const village = parcel.villageEn || parcel.village;
  const startReport = () => {
    if (reportBusy) return;
    reportJob.start({
      key, label: `Gut ${parcel.gut}${village ? `, ${village}` : ''}`,
      gut: parcel.gut, village: parcel.village, taluka: parcel.taluka, district: parcel.district,
    }, isActivePro(user));
  };

  if (!mounted) return null;

  const place = [village, parcel.talukaEn || parcel.taluka, parcel.districtEn || parcel.district].filter(Boolean).join(' · ');
  const lockOf: Record<TabId, boolean> = { overview: false, owners: ownersLocked, zoning: zoneLocked, rates: ratesLocked, risks: risksLocked };
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const pane = (id: TabId) => (tab === id ? s.pane : s.hidden);

  return (
    <Animated.View style={[s.page, { bottom, opacity: anim, transform: [{ translateY }] }]}>
      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <View style={s.headRow}>
          <Pressable onPress={onBack} hitSlop={4} accessibilityLabel="Back" style={({ pressed }) => [s.roundBtn, pressed && { backgroundColor: '#e6e9ee' }]}>
            <ChevronLeft size={18} color={C.dark} strokeWidth={2.2} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title} numberOfLines={1}>Gut {parcel.gut || '—'}</Text>
            {!!place && <Text style={s.place} numberOfLines={1}>{place}</Text>}
          </View>
          <Pressable onPress={onSave} disabled={save.saving} accessibilityLabel={save.saved ? 'Remove from saved plots' : 'Save plot'}
            style={({ pressed }) => [s.roundBtn, save.saved && s.roundBtnOn, (pressed || save.saving) && { opacity: 0.6 }]}>
            <Bookmark size={18} color={save.saved ? C.blue : C.dark} fill={save.saved ? C.blue : 'none'} strokeWidth={2.2} />
          </Pressable>
        </View>

        {/* Tabs: spread across the width; on a narrow phone they scroll sideways */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}
          contentContainerStyle={s.tabs}>
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <Pressable key={t.id} onPress={() => selectTab(t.id)} accessibilityRole="tab" accessibilityState={{ selected: active }}
                style={[s.tab, { borderBottomColor: active ? C.blue : 'transparent' }]}>
                <Text style={[s.tabText, { color: active ? C.blue : C.muted }]}>{t.label}</Text>
                {lockOf[t.id] && <Lock size={11} color={C.red} strokeWidth={2.6} />}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Body */}
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
        {/* Overview */}
        <View style={pane('overview')}>
          {!!glance && (
            <View style={s.glance}>
              <Text style={s.glanceKicker}>At a glance</Text>
              <Text style={s.glanceText}>{glance}</Text>
            </View>
          )}
          {zone.loading && (
            <View style={s.checking}><ActivityIndicator size="small" color={C.faint} /><Text style={s.note}>Checking zone…</Text></View>
          )}
          {!zone.loading && (zone.data || zone.error) && zoneCards.length === 0 && !zoneLocked && (
            <Text style={s.note}>{zone.error ? "Couldn't check zoning" : 'No zoning data found for this plot'}</Text>
          )}
          {zoneCards.length > 0 && (
            <View style={s.grid}>
              {zoneCards.map((z) => (
                <View key={z.label} style={[s.card, s.gridCard]}>
                  <Text style={s.cardLabel}>{z.label}</Text>
                  <Text style={s.cardValue}>{z.value}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={[s.card, s.coords]}>
            <MapPin size={18} color={C.red} strokeWidth={2} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.cardLabel}>Coordinates</Text>
              <Text style={s.coordsText} numberOfLines={1}>{coordText(c.lat, c.lng)}</Text>
            </View>
            <Pressable onPress={copyCoords} hitSlop={8} accessibilityLabel="Copy coordinates">
              <Text style={[s.copy, copied && { color: '#15803d' }]}>{copied ? 'Copied' : 'Copy'}</Text>
            </Pressable>
          </View>

          {/* Who governs this land? (opens its sheet with the mini map) */}
          <GovernsCard parcel={parcel} open={visible && governsOpen} onOpenChange={onGovernsOpen} />

          {/* Nearby sanctioned layouts: opens the list here; PRO when locked (opens the plans) */}
          <View style={s.card}>
            <Pressable onPress={layoutsLocked ? upgrade : () => setLayOpen((o) => !o)} accessibilityRole="button"
              accessibilityState={{ expanded: layOpen }} style={({ pressed }) => [s.rowBtn, pressed && { opacity: 0.7 }]}>
              <View style={[s.rowIcon, { backgroundColor: '#f0faf3' }]}><LayoutGrid size={16} color="#15803d" strokeWidth={2} /></View>
              <Text style={s.rowTitle} numberOfLines={1}>Nearby sanctioned layouts</Text>
              {layouts.loading ? <Skel w={56} h={10} r={5} />
                : !!layValue && <Text style={[s.rowValue, layoutsLocked && { color: C.red }]} numberOfLines={1}>{layValue}</Text>}
              {layoutsLocked ? <Lock size={14} color={C.red} strokeWidth={2.4} />
                : layOpen ? <ChevronDown size={16} color="#9aa1ab" strokeWidth={2.2} /> : <ChevronRight size={16} color="#9aa1ab" strokeWidth={2.2} />}
            </Pressable>
            {layOpen && !layoutsLocked && (
              <View style={s.rowBody}>
                {laySoon ? <Text style={s.note}>Nearby sanctioned layouts will show here soon.</Text> : (
                  <LayoutsList data={layouts.data} loading={layouts.loading} error={layouts.error} onUpgrade={upgrade}
                    initialOpenIdx={initialLayoutsUi?.idx ?? null} onOpenChange={(i) => { layUi.current.idx = i; }}
                    onMap={(i) => toMap(i)} onShowAll={() => toMap('all')} onRetry={layouts.retry} />
                )}
              </View>
            )}
          </View>

          {/* What can I build here? (Coming soon) */}
          <View style={[s.card, s.rowBtn]}>
            <View style={[s.rowIcon, { backgroundColor: '#fff6e6' }]}><House size={16} color="#92400e" strokeWidth={2} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.rowTitle} numberOfLines={1}>What can I build here?</Text>
              <Text style={s.rowSub}>Permitted use & FSI for this plot will show here.</Text>
            </View>
            <Text style={s.soon}>Coming soon</Text>
          </View>
        </View>

        {/* Owners */}
        {visited.owners && (
          <View style={pane('owners')}>
            {ownersLocked ? (
              <LockedCard title={user && !isPlanActive(user) && user.plan_name ? 'Your plan has ended' : 'Owner details need a paid plan'}
                text="Upgrade to see who owns this plot, with area, hissa and khata." onUpgrade={upgrade} />
            ) : (
              <View style={s.card}>
                <OwnersList info={info} onUpgrade={upgrade} onLocked={() => setOwnersLockedFor(oKey)} />
              </View>
            )}
          </View>
        )}

        {/* Zoning */}
        {visited.zoning && (
          <View style={pane('zoning')}>
            {zoneLocked ? (
              <LockedCard title={zone.error === 'FREE_TRIAL_EXPIRED' ? 'Your free trial has ended' : 'Zone details need a paid plan'}
                text="Upgrade to see the DP and Regional Plan zones for this plot." onUpgrade={upgrade} />
            ) : zone.loading ? <ZoneSkel /> : zoneCards.length ? (
              <View style={s.card}>
                {zoneCards.map((z, i) => (
                  <View key={z.label} style={[s.zoneRow, i > 0 && s.sep]}>
                    <Text style={s.cardLabel}>{z.label}</Text>
                    <Text style={s.zoneValue}>{z.value}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={[s.note, s.center]}>{zone.error ? "Couldn't check zoning" : 'No zoning data found for this plot'}</Text>
            )}
          </View>
        )}

        {/* Rates */}
        {visited.rates && (
          <View style={pane('rates')}>
            {!ratesByPlan ? (
              <LockedCard title={user && user.plan_name ? 'Your plan has ended' : 'Rates need a paid plan'}
                text="Upgrade to see the Ready Reckoner rates and the estimated value of this plot." onUpgrade={upgrade} />
            ) : (
              <View style={s.card}>
                <RatesPanel years={years} year={year} onYear={changeYear} data={rateData} loading={rates.loading && !refreshing}
                  error={refreshing ? undefined : rates.error} refreshing={refreshing}
                  picked={picked} onPick={setPicked} areaM2={areaM2} onUpgrade={upgrade} />
              </View>
            )}
          </View>
        )}

        {/* Risks: restrictions, then advantages, from one check */}
        {visited.risks && (
          <View style={pane('risks')}>
            <SectionHead title="Restrictions"
              value={risks.loading ? null : risks.data ? (matched ? `${matched} found` : 'All clear') : null}
              sub={!risks.loading && checked != null ? `of ${checked} layers checked` : undefined}
              tone={matched ? '#b01010' : '#1b7a3a'} />
            <View style={s.card}>
              <RisksList data={riskData} loading={risks.loading} error={risks.error} onUpgrade={upgrade} />
            </View>
            {!risksLocked && (
              <>
                <SectionHead title="Advantages"
                  value={risks.loading ? null : risks.data ? (plusHits.length ? `${plusHits.length} found` : 'None found') : null}
                  sub={!risks.loading && plusHits.length ? 'that may add value' : undefined} tone="#0f766e" />
                <View style={s.card}>
                  <AdvantagesList results={plusHits} loading={risks.loading} error={risks.error} onUpgrade={upgrade} />
                </View>
              </>
            )}
          </View>
        )}
      </ScrollView>

      {/* Footer: share card above the buttons; padding under the raised Premium button */}
      <View style={[s.footer, { paddingBottom: 10 + FAB_RISE }]}>
        {shareOpen && <ShareLocationCard lat={c.lat} lng={c.lng} onClose={() => setShareOpen(false)} />}
        <View style={s.footBtns}>
          <Pressable onPress={startReport} disabled={reportBusy && !reportLoading} accessibilityRole="button" accessibilityLabel="Generate report"
            style={({ pressed }) => [s.footBtn, s.footBtnLight, ((reportBusy && !reportLoading) || pressed) && { opacity: 0.6 }]}>
            {reportLoading && <ActivityIndicator size="small" color={C.blue} />}
            <Text style={s.footBtnLightText} numberOfLines={1}>{reportLoading ? 'Generating…' : 'Generate report'}</Text>
          </Pressable>
          <Pressable onPress={() => setShareOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: shareOpen }}
            style={({ pressed }) => [s.footBtn, s.footBtnBlue, pressed && { opacity: 0.9 }]}>
            <Text style={s.footBtnBlueText} numberOfLines={1}>Share location</Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

/** A locked tab: lock tile, title, line, Upgrade */
function LockedCard({ title, text, onUpgrade }: { title: string; text: string; onUpgrade: () => void }) {
  return (
    <View style={[s.card, s.locked]}>
      <View style={s.lockTile}><Lock size={22} color={C.blue} strokeWidth={2} /></View>
      <Text style={s.lockTitle}>{title}</Text>
      <Text style={[s.note, s.center]}>{text}</Text>
      <Pressable onPress={onUpgrade} style={({ pressed }) => [s.upgrade, pressed && { opacity: 0.9 }]}>
        <Text style={s.upgradeText}>Upgrade</Text>
      </Pressable>
    </View>
  );
}

/** Risks tab section title: "Restrictions" with "2 found · of 24 layers checked" on the right */
function SectionHead({ title, value, sub, tone }: { title: string; value: string | null; sub?: string; tone: string }) {
  return (
    <View style={s.secHead}>
      <Text style={s.secTitle}>{title}</Text>
      {value ? <Text style={[s.secValue, { color: tone }]}>{value}</Text> : <Skel w={56} h={10} r={5} />}
      {!!sub && <Text style={s.secSub} numberOfLines={1}>{sub}</Text>}
    </View>
  );
}

function ZoneSkel() {
  return (
    <SkGroup style={s.card}>
      {[0, 0.1, 0.2].map((d, i) => (
        <View key={i} style={[s.zoneRow, i > 0 && s.sep]}>
          <SkLine h={15}><Skel w={64} h={8} r={4} d={d} /></SkLine>
          <SkLine h={20}><Skel w="52%" h={11} r={5} d={d + 0.1} /></SkLine>
        </View>
      ))}
    </SkGroup>
  );
}

const s = StyleSheet.create({
  // On the nav bar, under it in drawing order (nav: zIndex 50, elevation 18) so the raised Premium button shows
  // in front; over the search bar and map buttons
  page: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 48, elevation: 16, backgroundColor: C.page },
  header: { backgroundColor: '#fff', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roundBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  roundBtnOn: { backgroundColor: '#eaf0fa' },
  title: { fontSize: 18, lineHeight: 22, fontFamily: fonts.extrabold, color: C.dark },
  place: { fontSize: 12, fontFamily: fonts.regular, color: C.muted },
  tabs: { flexGrow: 1, justifyContent: 'space-between', gap: 12 },
  tab: { height: 40, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 5, borderBottomWidth: 2.5 },
  tabText: { fontSize: 13, fontFamily: fonts.bold },
  pane: { padding: 14, paddingBottom: 20, gap: 10 },
  hidden: { display: 'none' },
  glance: { borderRadius: 16, backgroundColor: C.blue, padding: 16 },
  glanceKicker: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 0.9, textTransform: 'uppercase', color: 'rgba(255,255,255,0.85)' },
  glanceText: { marginTop: 6, fontSize: 15, lineHeight: 22, fontFamily: fonts.medium, color: '#fff' },
  checking: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  note: { fontSize: 12, lineHeight: 17, fontFamily: fonts.regular, color: C.faint, paddingHorizontal: 4 },
  center: { textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 14 },
  gridCard: { flexGrow: 1, flexBasis: '45%', minWidth: 0, padding: 12 },
  cardLabel: { fontSize: 11, fontFamily: fonts.semibold, color: C.faint },
  cardValue: { marginTop: 3, fontSize: 15, lineHeight: 20, fontFamily: fonts.bold, color: C.dark },
  coords: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  coordsText: { fontSize: 13, fontFamily: MONO, color: C.dark },
  copy: { fontSize: 12, fontFamily: fonts.bold, color: C.blue },
  rowBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  rowIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { flexShrink: 1, fontSize: 13.5, fontFamily: fonts.bold, color: C.dark },
  rowSub: { marginTop: 2, fontSize: 11.5, fontFamily: fonts.regular, color: C.faint },
  rowValue: { marginLeft: 'auto', fontSize: 12, fontFamily: fonts.extrabold, color: '#15803d' },
  rowBody: { borderTopWidth: 1, borderTopColor: C.line, padding: 8 },
  soon: { fontSize: 11, fontFamily: fonts.extrabold, color: '#92400e' },
  zoneRow: { paddingHorizontal: 14, paddingVertical: 12 },
  zoneValue: { marginTop: 3, fontSize: 15, fontFamily: fonts.bold, color: C.dark },
  sep: { borderTopWidth: 1, borderTopColor: C.line },
  secHead: { flexDirection: 'row', alignItems: 'baseline', gap: 6, paddingHorizontal: 4, marginTop: 4 },
  secTitle: { flex: 1, fontSize: 14, fontFamily: fonts.extrabold, color: C.dark },
  secValue: { fontSize: 13, fontFamily: fonts.extrabold },
  secSub: { flexShrink: 1, fontSize: 11.5, fontFamily: fonts.regular, color: C.faint },
  locked: { alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 24 },
  lockTile: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#eaf0fa', alignItems: 'center', justifyContent: 'center' },
  lockTitle: { fontSize: 15, fontFamily: fonts.bold, color: C.dark, textAlign: 'center' },
  upgrade: { marginTop: 4, height: 44, paddingHorizontal: 24, borderRadius: 12, backgroundColor: C.blue, justifyContent: 'center' },
  upgradeText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  footer: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.border, paddingHorizontal: 14, paddingTop: 10, gap: 8 },
  footBtns: { flexDirection: 'row', gap: 8 },
  footBtn: { flex: 1, minWidth: 0, height: 48, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  footBtnLight: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9dde3' },
  footBtnLightText: { flexShrink: 1, fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  footBtnBlue: { backgroundColor: C.blue },
  footBtnBlueText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
});

