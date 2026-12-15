import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import {
  Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, FileDown, Grid2x2Check, House, IndianRupee, Landmark, Layers, Lightbulb, Lock, Share2, TriangleAlert, User, X,
} from 'lucide-react-native';
import { C, Handle, Sheet, useBackClose, useToast } from '@/components/ui';
import { Gradient } from '@/components/Gradient';
import { BlurredText } from '@/components/BlurredText';
import Svg, { Circle as SvgCircle, Path } from 'react-native-svg';
import { cachedFile, isLockError } from '@/lib/planRequest';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { parcelKey, type Parcel } from '@/lib/types';
import { defaultBookmarkName } from '@/lib/bookmarks';
import { useCachedRequest } from '@/lib/useCachedRequest';
import * as Clipboard from 'expo-clipboard';
import { fmtArea } from '@/features/tools/MeasureTool';
import { reportJob, useReportJob } from '@/features/plot/reportJob';
import { useAuth } from '@/auth/AuthContext';
import { isActivePro, isPlanActive } from '@/lib/plans';
import { useMapState } from '@/map/MapContext';
import { googleMapsLink } from '@/features/plot/ShareLocationCard';
import { useSaveParcel } from '@/features/plot/useSaveParcel';
import { ClassicOwners, ClassicRates, ClassicRisks, useZone } from './ClassicPanels';
import { estimate, fmtLakh, OwnersList, pickRate, RatesPanel, rateText, RisksList, shortYear } from './PlotPanels';
import {
  fetchOwnerCount, fetchRates, fetchRisks, financialYears, ownerCountKey, ownersKey, parcelInfo, pointGeometry, ratesKey, risksKey,
  type Geometry, type ParcelInfo,
} from './requests';
import { inDegrees, parseKml, type KmlFeature } from './kml';
import { GovernsCard } from './GovernsCard';
import type { CheckArea } from '@/lib/events';

/** "Land Insights" (lightbulb tab): selected plot, uploaded KML, or a shape drawn on the map */
// Layout follows the web app's mobile panel (PdfPanel.jsx + ProKMLPanel.jsx): it slides up from the
// bottom of the screen over the nav bar, max 70% high.
export function LandInsightsSheet({ visible, onClose, onHeight, area = null, onPickPlot, onDrawArea, onClearArea, governsOpen, onGovernsOpen }: {
  visible: boolean; onClose: () => void; onHeight?: (h: number) => void;
  /** A custom area drawn with the Measure tool ("Check this area") */
  area?: CheckArea | null;
  /** "Check any land" choices: Tap a plot (closes the sheet) / Draw an area (opens Measure in Area mode) */
  onPickPlot: () => void; onDrawArea: () => void; onClearArea: () => void;
  /** "Who governs this land?" sheet, opened from the plot card's authority chip; left out = the card opens it itself */
  governsOpen?: boolean; onGovernsOpen?: (open: boolean) => void;
}) {
  const { isLoggedIn } = useAuth();
  const m = useMapState();
  const insets = useSafeAreaInsets();
  const parcel = m.selectedParcel;
  // Save / Share are header icon buttons; Save opens the name bar, Share the share menu (design)
  const showActions = isLoggedIn && !!parcel;
  // A selected plot (logged in): the design's plot layout — "Gut 260" header, summary cards, Generate report
  const plotView = isLoggedIn && !!parcel;
  const toast = useToast();
  // Save plot: the name bar under the header (design); closed for another plot or when the sheet closes
  const [naming, setNaming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [namingFor, setNamingFor] = useState<{ parcel: Parcel | null; visible: boolean }>({ parcel, visible });
  if (namingFor.parcel !== parcel || namingFor.visible !== visible) {
    setNamingFor({ parcel, visible });
    setNaming(false); setSharing(false);
  }
  const showNaming = naming && showActions && visible;
  // Back closes the name bar first (the sheet's own back handler was added earlier)
  useBackClose(showNaming, () => setNaming(false));
  // Share menu under the header (design): Share location / Open report PDF
  const showSharing = sharing && showActions && visible && !showNaming;
  useBackClose(showSharing, () => setSharing(false));
  // Edge-to-edge Android doesn't resize the window: lift the sheet above the keyboard while typing the name
  const [kbH, setKbH] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKbH(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKbH(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const headerProps = {
    sharing: showSharing,
    onShare: () => { setNaming(false); setSharing((v) => !v); },
    onSaveNew: () => { setSharing(false); setNaming(true); },
    onRemoved: () => { setNaming(false); toast.show('Removed from saved plots'); },
  };

  return (
    <Sheet visible={visible} onClose={onClose} bottom={showNaming ? kbH : 0} maxHeight="70%" backdrop={false} zIndex={60} elevation={20} onHeight={onHeight}
      style={{ borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderColor: '#f3f4f6' }}>
      {/* White header with a divider (PlotMitra Prototype v2) */}
      <Handle />
      {plotView ? <PlotHeader parcel={parcel!} onClose={onClose} {...headerProps} /> : (
      <View style={s.header}>
        <View style={s.headLeft}>
          <Lightbulb size={20} color="#4a5260" strokeWidth={2} />
          <Text style={s.headTitle}>Land Insights</Text>
        </View>
        <View style={s.headRight}>
          {showActions && <HeaderActions parcel={parcel!} {...headerProps} />}
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close" style={s.closeBtn}><X size={20} color="#4a5260" strokeWidth={2} /></Pressable>
        </View>
      </View>
      )}
      {showNaming && (
        <NameBar parcel={parcel!} onCancel={() => setNaming(false)}
          onSaved={() => { setNaming(false); toast.show('Plot saved'); }} />
      )}
      {showSharing && <ShareBar parcel={parcel!} onDone={() => setSharing(false)} />}
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: plotView ? 12 : 12 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        {!isLoggedIn ? (
          <LoginGate text="Please login to view land insights" items={['Owner Info', 'Ready Reckoner Rate', 'Affected Layer']}
            onLogin={() => { onClose(); events.openLogin.emit(); }} />
        ) : parcel ? <ParcelView parcel={parcel} onToast={(msg) => toast.show(msg)} governsOpen={visible && governsOpen} onGovernsOpen={onGovernsOpen} /> : <ToolsView active={visible} area={area} onPickPlot={onPickPlot} onDrawArea={onDrawArea} onClearArea={onClearArea} />}
      </ScrollView>
      {plotView && <GenerateReport parcel={parcel!} bottomInset={insets.bottom} />}
      {toast.node}
    </Sheet>
  );
}

type SaveHandlers = { onSaveNew: () => void; onRemoved: () => void; sharing: boolean; onShare: () => void };

/** Bookmark + Share icon buttons in the header.
 *  Bookmark: not saved → the name bar opens (onSaveNew); saved → removed at once ("Removed from saved plots").
 *  Share: opens / closes the share menu under the header (ShareBar). */
function HeaderActions({ parcel, big, onSaveNew, onRemoved, sharing, onShare }: { parcel: Parcel; big?: boolean } & SaveHandlers) {
  const { isLoggedIn } = useAuth();
  const { saved, saving, toggle } = useSaveParcel(parcel);
  const onBookmark = async () => {
    if (!isLoggedIn || !saved) { if (isLoggedIn) onSaveNew(); else toggle(); return; }
    if ((await toggle()) === false) onRemoved();
  };
  return (
    <>
      <Pressable onPress={onBookmark} disabled={saving} accessibilityLabel={saved ? 'Remove bookmark' : 'Save plot'}
        style={({ pressed }) => [s.iconBtn, big && s.iconBtnBig, (saved || pressed) && s.iconBtnOn, saving && { opacity: 0.6 }]}>
        <Bookmark size={big ? 17 : 16} color={big && !saved ? '#4a5260' : '#0b4aa2'} fill={saved ? '#0b4aa2' : 'none'} strokeWidth={2} />
      </Pressable>
      <Pressable onPress={onShare} accessibilityLabel="Share" accessibilityState={{ expanded: sharing }}
        style={({ pressed }) => [s.iconBtn, big && s.iconBtnBig, pressed && s.iconBtnOn, sharing && s.shareOpen]}>
        <Share2 size={16} color={sharing ? '#0b4aa2' : big ? '#4a5260' : '#374151'} strokeWidth={2} />
      </Pressable>
    </>
  );
}

function Accordion({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={s.acc}>
      <Pressable onPress={() => setOpen(!open)} style={({ pressed }) => [s.accHead, pressed && { backgroundColor: '#f3f4f6' }]}>
        <View style={s.accLeft}>
          <Text style={s.accIcon}>{icon}</Text>
          <Text style={s.accTitle}>{title}</Text>
        </View>
        <ChevronDown size={18} color="#9ca3af" style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open && <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>{children}</View>}
    </View>
  );
}

/** Compact "🧭 ZONE · DP: PSP" card (web: KMLComponents/ZonePanel.jsx). Hidden when there is nothing to show. */
function ZoneCard({ geometry, onUpgrade }: { geometry: Geometry | null; onUpgrade: () => void }) {
  const { data, error, loading } = useZone(geometry);
  if (error) {
    if (!isLockError(error)) return null; // non-critical row: fail silently, like the web
    return (
      <View style={[s.zone, s.zoneLocked]}>
        <Text style={s.zoneLockedText}>🔒 Zone info locked</Text>
        <Pressable onPress={onUpgrade} style={s.zoneUpgrade}><Gradient from="#0b4aa2" to="#0b4aa2" /><Text style={s.zoneUpgradeText}>Upgrade</Text></Pressable>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={[s.zone, s.zoneLoading]}>
        <ActivityIndicator size="small" color="#0b4aa2" />
        <Text style={s.zoneLoadingText}>Checking zone...</Text>
      </View>
    );
  }
  if (!data) return null;
  const rows: { label: string; value: string }[] = [];
  if (data.rp?.zone) rows.push({ label: 'RP', value: data.rp.zone });
  if (data.landuse?.zone) rows.push({ label: 'DP', value: data.landuse.zone });
  if (data.dproads?.zone) rows.push({ label: 'DP Road', value: data.dproads.zone });
  if (!rows.length) return null;
  return (
    <View style={s.zone}>
      <View style={s.zoneHead}>
        <Text style={{ fontSize: 16 }}>🧭</Text>
        <Text style={s.zoneLabel}>Zone</Text>
      </View>
      <View style={{ gap: 4, paddingHorizontal: 4 }}>
        {rows.map((r) => (
          <View key={r.label} style={s.zoneRow}>
            <Text style={s.zoneKey}>{r.label}:</Text>
            <Text style={s.zoneValue}>{r.value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Planning-authority card: an "Authority" label over the authority's full name from the DB
 *  ("Pune Municipal Corporation"), or "Location" over the place when there is none, with a DP-layer toggle */
function AuthorityCard({ info, geometry, mhAuthority, onUpgrade }: {
  info: ParcelInfo | null; geometry: Geometry | null; mhAuthority?: Parcel['authority']; onUpgrade: () => void;
}) {
  const m = useMapState();
  const { data, error } = useZone(geometry);
  if (error && isLockError(error)) return null; // the ZoneCard below shows the lock
  const zoneAuthority = data?.authority?.name ?? data?.authority ?? data?.planning_authority ?? null;
  const authority: string | null = mhAuthority?.fullName || mhAuthority?.name
    || (typeof zoneAuthority === 'string' && zoneAuthority) || null;
  const label = authority ? 'Authority' : 'Location';
  const value = authority
    || [info?.villageEn || info?.village, info?.talukaEn || info?.taluka, info?.districtEn || info?.district].filter(Boolean).join(', ')
    || 'Land Zone';
  return (
    <View style={s.auth}>
      <Gradient from="#f1f6fd" to="#f1f6fd" horizontal />
      <View style={s.authTop}>
        <View style={s.authIcon}><Gradient from="#0b4aa2" to="#0b4aa2" />
          <Landmark size={22} color="#fff" strokeWidth={2} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.authLabel}>{label}</Text>
          <Text style={s.authTitle} numberOfLines={2}>{value}</Text>
        </View>
        <Pressable onPress={() => m.setDpVisible(!m.dpVisible)} hitSlop={6} accessibilityLabel="Toggle DP layer"
          style={({ pressed }) => [s.authLayers, (m.dpVisible || pressed) && { borderColor: '#cfdcf0' }]}>
          <Layers size={16} color={m.dpVisible ? '#0b4aa2' : '#6b7280'} strokeWidth={2} />
        </Pressable>
      </View>
    </View>
  );
}

function InsightBlocks({ info, geometry, zone = true, mhAuthority }: {
  info: ParcelInfo | null; geometry: Geometry | null; zone?: boolean; mhAuthority?: Parcel['authority'];
}) {
  const upgrade = () => events.openPayment.emit();
  const upgradeBasic = () => events.openPayment.emit('basic');
  return (
    <View style={{ gap: 8 }}>
      {zone && <AuthorityCard info={info} geometry={geometry} mhAuthority={mhAuthority} onUpgrade={upgrade} />}
      {zone && <ZoneCard geometry={geometry} onUpgrade={upgrade} />}
      {/* Old (Play Store) look inside the accordions; the Insights page keeps the new panels */}
      <Accordion title="Owner Info" icon="👤"><ClassicOwners info={info} onUpgrade={upgradeBasic} /></Accordion>
      <Accordion title="Ready Reckoner Rate" icon="📊"><ClassicRates info={info} onUpgrade={upgradeBasic} /></Accordion>
      <Accordion title="Affected Layer" icon="🗂️"><ClassicRisks geometry={geometry} onUpgrade={upgrade} /></Accordion>
    </View>
  );
}

// ── Selected plot (PlotMitra Prototype v2, Land Insights) ─────────────────────────────────────────
// Restrictions bar, the Authority and Zone cards, then five summary cards (icon box, question, bold answer)
// that open to the same panels as before (owners table, rates, affected layers). The summaries use the same
// requests as those panels (shared cache), so nothing is fetched twice.

const D_BLUE = '#004aad';
/** Locked cards' pill (design.html) */
const LOCK_RED = '#e81515';

/** Plot area in m² from the outline on the map (approximate, see MapContext.SelectedShape); null until found */
function usePlotArea(parcel: Parcel) {
  const m = useMapState();
  return m.selectedShape?.key === parcel && m.selectedShape.areaM2 ? m.selectedShape.areaM2 : null;
}

/** "Save plot" name bar under the header: name box (default "Gut 260, Pirangut", selected), Cancel / Save */
function NameBar({ parcel, onCancel, onSaved }: { parcel: Parcel; onCancel: () => void; onSaved: () => void }) {
  const { saving, toggle } = useSaveParcel(parcel);
  const [name, setName] = useState(() => defaultBookmarkName(parcel));
  const save = async () => {
    if (saving) return;
    if ((await toggle(name)) === true) onSaved();
  };
  return (
    <View style={s.nameBar}>
      <Text style={s.nameLabel}>Save plot as</Text>
      <TextInput value={name} onChangeText={setName} autoFocus selectTextOnFocus maxLength={60}
        placeholder={defaultBookmarkName(parcel)} placeholderTextColor="#9aa1ab" returnKeyType="done" onSubmitEditing={save}
        style={s.nameInput} />
      <View style={s.nameActions}>
        <Pressable onPress={onCancel} style={({ pressed }) => [s.nameBtn, s.nameCancel, pressed && { backgroundColor: '#f5f6f8' }]}>
          <Text style={s.nameCancelText}>Cancel</Text>
        </Pressable>
        <Pressable onPress={save} disabled={saving} style={({ pressed }) => [s.nameBtn, s.nameSave, (pressed || saving) && { opacity: 0.85 }]}>
          {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.nameSaveText}>Save</Text>}
        </Pressable>
      </View>
    </View>
  );
}

/** Share menu under the header (design): Share location (phone's share menu, Google Maps link) and
 *  Open report PDF (this plot's report, once it has been generated; greyed out before that) */
function ShareBar({ parcel, onDone }: { parcel: Parcel; onDone: () => void }) {
  // Same file name as the report job writes to the app's cache
  const [pdf] = useState(() => cachedFile(`Gut_${parcel.gut}_${parcel.village}_${parcel.taluka}.pdf`));
  const shareLocation = () => {
    const { lat, lng } = parcel.coordinates;
    Share.share({ message: googleMapsLink(lat, lng), title: 'Plot location' }).catch(() => {});
    onDone();
  };
  const openPdf = async () => {
    if (!pdf) return;
    try { await pdf.preview({ mimeType: 'application/pdf', title: pdf.name }); } catch { /* no viewer */ }
    onDone();
  };
  return (
    <View style={s.shareBar}>
      <Pressable onPress={shareLocation} style={({ pressed }) => [s.shareRow, pressed && { backgroundColor: '#eef3fb' }]}>
        <Share2 size={16} color="#0b4aa2" strokeWidth={2} />
        <View style={{ flex: 1 }}>
          <Text style={s.shareTitle}>Share location</Text>
          <Text style={s.shareSub}>Google Maps link to this plot</Text>
        </View>
      </Pressable>
      <Pressable onPress={openPdf} disabled={!pdf}
        style={({ pressed }) => [s.shareRow, s.shareRowSep, !pdf && { opacity: 0.5 }, pressed && { backgroundColor: '#eef3fb' }]}>
        <FileDown size={16} color="#0b4aa2" strokeWidth={2} />
        <View style={{ flex: 1 }}>
          <Text style={s.shareTitle}>Open report PDF</Text>
          <Text style={s.shareSub}>{pdf ? 'Opens in your PDF viewer' : 'Generate the report first'}</Text>
        </View>
      </Pressable>
    </View>
  );
}

/** "Gut 260" over "Pirangut · Pune · 0.42 ha", square Bookmark / Share, grey round ✕ */
function PlotHeader({ parcel, onClose, ...save }: { parcel: Parcel; onClose: () => void } & SaveHandlers) {
  const areaM2 = usePlotArea(parcel);
  // Village · district · area, no taluka (design: "Pirangut · Pune · 0.42 ha")
  const sub = [parcel.villageEn || parcel.village, parcel.districtEn || parcel.district, areaM2 ? fmtArea(areaM2) : null].filter(Boolean).join(' · ');
  return (
    <View style={s.plotHeader}>
      <View style={{ flex: 1 }}>
        <Text style={s.plotTitle} numberOfLines={1}>Gut {parcel.gut}</Text>
        {!!sub && <Text style={s.plotSub} numberOfLines={1}>{sub}</Text>}
      </View>
      <HeaderActions parcel={parcel} big {...save} />
      <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"
        style={({ pressed }) => [s.plotClose, pressed && { backgroundColor: '#dfe2e7' }]}>
        <X size={16} color="#2b313b" strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

/** "Generate report" fixed under the cards: the same report as the plot card's PDF button */
function GenerateReport({ parcel, bottomInset }: { parcel: Parcel; bottomInset: number }) {
  const job = useReportJob();
  const { user } = useAuth();
  const key = parcelKey(parcel);
  const running = job.status === 'running' && job.key === key;
  const busy = job.status === 'running' || job.status === 'needFolder';
  const start = () => {
    if (busy) return;
    const place = parcel.villageEn || parcel.village;
    reportJob.start({
      key, label: `Gut ${parcel.gut}${place ? `, ${place}` : ''}`,
      gut: parcel.gut, village: parcel.village, taluka: parcel.taluka, district: parcel.district,
    }, isActivePro(user));
  };
  return (
    <View style={[s.genWrap, { paddingBottom: 12 + bottomInset }]}>
      <Pressable onPress={start} disabled={busy} accessibilityLabel="Generate report"
        style={({ pressed }) => [s.genBtn, busy && !running && { opacity: 0.6 }, pressed && { opacity: 0.9 }]}>
        {running ? <ActivityIndicator size="small" color="#fff" /> : <FileDown size={18} color="#fff" strokeWidth={2.2} />}
        <Text style={s.genText}>{running ? 'Generating report…' : 'Generate report'}</Text>
      </Pressable>
    </View>
  );
}

type CardKey = 'risk' | 'rate' | 'owner';

/** "18.512345°N, 73.678912°E" */
const coordText = (lat: number, lng: number) =>
  `${Math.abs(lat).toFixed(6)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(6)}°${lng >= 0 ? 'E' : 'W'}`;

function ParcelView({ parcel, onToast, governsOpen, onGovernsOpen }: {
  parcel: Parcel; onToast: (msg: string) => void; governsOpen?: boolean; onGovernsOpen?: (open: boolean) => void;
}) {
  const c = parcel.coordinates;
  const geometry = useMemo(() => pointGeometry(c.lng, c.lat), [c.lng, c.lat]);
  const info = useMemo(() => parcelInfo(parcel), [parcel]);
  const areaM2 = usePlotArea(parcel);
  const upgrade = () => events.openPayment.emit();
  // Owners and rates are Basic features: their Upgrade selects Basic (design)
  const upgradeBasic = () => events.openPayment.emit('basic');
  // One card open at a time (design)
  const [open, setOpen] = useState<CardKey | null>(null);
  const toggle = (k: CardKey) => setOpen((o) => (o === k ? null : k));
  const [years] = useState(() => financialYears());
  const [year, setYear] = useState(years[0]);
  // The rate picked for the estimate (null = Open land / the first rate); a new year starts from the default again
  const [picked, setPicked] = useState<string | null>(null);
  const changeYear = (y: string) => { setYear(y); setPicked(null); };

  const risks = useCachedRequest<any>(risksKey(geometry), () => fetchRisks(geometry));
  // Owners are a Basic feature (Basic and Pro): without an active paid plan the card is locked from the start,
  // as in the design, and the count isn't even asked for (a `null` key waits)
  const { user } = useAuth();
  const ownersByPlan = isPlanActive(user);
  // Only the number here (land/owners/count, not a plan use); the owners list loads when the card is opened
  const ownerCount = useCachedRequest<{ owner_count: number }>(ownersByPlan ? ownerCountKey(info) : null, () => fetchOwnerCount(info!));
  const rates = useCachedRequest<any>(ratesKey(info, year), () => fetchRates(info!, year));

  // Restrictions
  const riskLocked = !!risks.error && isLockError(risks.error);
  const matched = Number(risks.data?.layers_matched ?? 0);
  const checked = risks.data?.layers_checked;
  // Owners
  const owners = ownerCount.data?.owner_count ?? 0;
  // Rate: the picked rate × plot area
  const rate = rates.data ? pickRate(rates.data, picked) : null;
  const total = estimate(rate, areaM2);
  const rateLocked = !!rates.error && isLockError(rates.error);
  // Owners: locked without a paid plan; with one, still locked if the owners list answers "plan required"
  // for this plot (the server has the last word, e.g. a plan that ended since the profile was loaded)
  const [ownersLockedFor, setOwnersLockedFor] = useState<string | null>(null);
  const oKey = ownersKey(info);
  const ownersLocked = !ownersByPlan || (!!oKey && ownersLockedFor === oKey);

  // Design: "Coordinates copied", and the copy icon is a green ✓ for 1.5 s
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);
  const copyCoords = async () => {
    await Clipboard.setStringAsync(coordText(c.lat, c.lng));
    onToast('Coordinates copied');
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  return (
    <View style={{ gap: 12 }}>
      <RestrictionBar loading={risks.loading} locked={riskLocked} failed={!!risks.error && !riskLocked}
        matched={matched} checked={checked} hasData={!!risks.data} onOpen={() => setOpen('risk')} onUpgrade={upgrade} />

      {/* Authority and Zone cards: not in the design's plot view (user's choice, 2026-12-12); kept here to turn back on.
          The KML / drawn-shape views still show them (InsightBlocks).
      <AuthorityCard info={info} geometry={geometry} mhAuthority={parcel.authority} onUpgrade={upgrade} />
      <ZoneCard geometry={geometry} onUpgrade={upgrade} />
      */}

      {/* The cards, 8 apart (design.html) */}
      <View style={{ gap: 8 }}>
      <InsightCard icon={House} label="What can I build here?" onPress={() => onToast('Coming soon')}
        value={<SoonValue sub="Permitted use & FSI" />} />

      <InsightCard icon={TriangleAlert} label="Any restrictions?" open={open === 'risk'} onPress={() => toggle('risk')}
        loading={risks.loading} locked={riskLocked} lockedText="2 found of 24" tier="PRO" onUpgrade={upgrade} failed={!!risks.error && !riskLocked}
        value={risks.data ? (
          <>
            <Text style={[s.cardValue, { color: matched ? '#c01010' : '#1b7a3a' }]}>{matched ? `${matched} found` : 'All clear'}</Text>
            {checked != null && <Text style={s.cardSub}>  of {checked} layers checked</Text>}
          </>
        ) : null}>
        <RisksList data={risks.data} loading={risks.loading} error={risks.error} onUpgrade={upgrade} />
      </InsightCard>

      {/* Opens its own sheet (design), so it is not part of the one-open-at-a-time cards */}
      <GovernsCard parcel={parcel} open={governsOpen} onOpenChange={onGovernsOpen} />

      {/* While another year loads, the card keeps its place and the panel shows the loading (year chips stay) */}
      <InsightCard icon={IndianRupee} label="Ready Reckoner Rate" open={open === 'rate'} onPress={() => toggle('rate')}
        loading={rates.loading && open !== 'rate'} locked={rateLocked && open !== 'rate'} lockedText="₹98.7 L" tier="BASIC" onUpgrade={upgradeBasic}
        failed={!!rates.error && !rateLocked && open !== 'rate'}
        value={rates.loading ? <Text style={[s.cardValue, s.cardNone, { fontSize: 14 }]}>Loading…</Text>
          : rates.error ? <Text style={[s.cardValue, s.cardNone, { fontSize: 14 }]}>{rateLocked ? 'Locked' : 'Not available'}</Text>
          : rates.data ? (rate ? (
            <Text style={s.cardValue}>{total != null ? `₹${fmtLakh(total)}` : rateText(rate)}</Text>
          ) : <Text style={[s.cardValue, s.cardNone]}>No rates</Text>) : null}
        sub={!rates.loading && !rates.error && rate ? (
          <Text style={s.rateSub} numberOfLines={1}>
            {total != null && <Text style={s.cardSubBold}>{rateText(rate)}</Text>}
            {total != null ? ' · ' : ''}{rate.label} · RR {shortYear(year)}
          </Text>
        ) : !rates.loading && rates.data ? <Text style={s.cardSub}>for {shortYear(year)}</Text> : null}>
        <RatesPanel years={years} year={year} onYear={changeYear} data={rates.data} loading={rates.loading} error={rates.error}
          picked={picked} onPick={setPicked} areaM2={areaM2} onUpgrade={upgradeBasic} />
      </InsightCard>

      <InsightCard icon={User} label="Who owns it?" open={open === 'owner'} onPress={() => toggle('owner')}
        loading={ownerCount.loading} locked={ownersLocked} lockedText="3 owners · Patil +2" tier="BASIC" onUpgrade={upgradeBasic}
        value={ownerCount.data ? (
          <Text style={[s.cardValue, !owners && s.cardNone]}>{owners ? `${owners} owner${owners > 1 ? 's' : ''}` : 'No records'}</Text>
          // No number (count not available): the list still opens from the card
        ) : ownerCount.error ? <Text style={[s.cardValue, s.cardNone, { fontSize: 14 }]}>Tap to view</Text> : null}>
        <OwnersList info={info} onUpgrade={upgradeBasic} onLocked={() => setOwnersLockedFor(oKey)} />
      </InsightCard>

      <InsightCard icon={Grid2x2Check} label="Nearby sanctioned layouts" onPress={() => onToast('Coming soon')}
        value={<SoonValue sub="within 1 km" />} />
      </View>

      {/* The plot's point, tap to copy (design) */}
      <Pressable onPress={copyCoords} hitSlop={6} accessibilityLabel="Copy coordinates" style={({ pressed }) => [s.coords, pressed && { opacity: 0.6 }]}>
        <Text style={s.coordsText}>{coordText(c.lat, c.lng)}</Text>
        {copied ? <Check size={12} color="#22c55e" strokeWidth={2.6} /> : <Copy size={12} color="#9aa1ab" strokeWidth={2} />}
      </Pressable>
    </View>
  );
}

/** "Checking restriction layers…" / "● 2 restrictions found ›" / "No restrictions found" / "Restriction check needs Pro ›"
 *  (locked: opens Choose Your Plan with Pro picked, like the locked card) */
function RestrictionBar({ loading, locked, failed, matched, checked, hasData, onOpen, onUpgrade }: {
  loading: boolean; locked: boolean; failed: boolean; matched: number; checked?: number; hasData: boolean; onOpen: () => void; onUpgrade: () => void;
}) {
  if (failed) return null;
  if (locked) {
    return (
      <Pressable onPress={onUpgrade} accessibilityRole="button" accessibilityHint="Opens the plans"
        style={({ pressed }) => [s.bar, { backgroundColor: '#f5f7fb' }, pressed && { opacity: 0.85 }]}>
        <View style={[s.barDot, { backgroundColor: '#4a5260' }]} />
        <Text style={[s.barText, { color: '#4a5260' }]}>Restriction check needs Pro</Text>
        <ChevronRight size={16} color="#4a5260" strokeWidth={2.4} />
      </Pressable>
    );
  }
  const st = loading || !hasData ? { txt: `Checking ${checked ?? ''}${checked ? ' ' : ''}restriction layers…`, c: '#6b7380', bg: '#f5f7fb', arrow: false }
    : matched ? { txt: `${matched} restriction${matched > 1 ? 's' : ''} found`, c: '#c01010', bg: '#fdeaea', arrow: true }
    : { txt: 'No restrictions found', c: '#1b7a3a', bg: '#eefaf2', arrow: false };
  return (
    <Pressable onPress={st.arrow ? onOpen : undefined} disabled={!st.arrow}
      style={({ pressed }) => [s.bar, { backgroundColor: st.bg }, pressed && { opacity: 0.85 }]}>
      <View style={[s.barDot, { backgroundColor: st.c }]} />
      <Text style={[s.barText, { color: st.c }]}>{st.txt}</Text>
      {st.arrow && <ChevronRight size={16} color={st.c} strokeWidth={2.4} />}
    </Pressable>
  );
}

/** "Coming soon" pill and a grey note after it (design.html) */
function SoonValue({ sub }: { sub: string }) {
  return (
    <View style={s.soonRow}>
      <Text style={s.soon}>Coming soon</Text>
      <Text style={s.soonSub} numberOfLines={1}>{sub}</Text>
    </View>
  );
}

/**
 * Summary card: light-blue icon box, grey question, bold answer (or "Loading…" / "Not available"), ⌄ when it
 * opens; `children` show under it when open. Locked (design.html): the answer greyed out as placeholder text
 * (`lockedText`) blurred as in the design, and a red pill with the plan tier where the ⌄ would be.
 * `lockedText` is sample text, not this plot's data (a locked request returns none).
 */
function InsightCard({ icon: Icon, label, value, sub, open, onPress, loading, locked, lockedText, tier, onUpgrade, failed, children }: {
  icon: typeof House; label: string; value?: React.ReactNode; sub?: React.ReactNode; open?: boolean; onPress?: () => void;
  loading?: boolean; locked?: boolean; lockedText?: string; tier?: string; onUpgrade?: () => void; failed?: boolean; children?: React.ReactNode;
}) {
  const expandable = !!children && !locked;
  return (
    <View style={s.card}>
      <Pressable onPress={locked ? onUpgrade : onPress} style={({ pressed }) => [s.cardHead, pressed && { backgroundColor: '#f7f9fc' }]}>
        <View style={s.cardIcon}><Icon size={16} color={D_BLUE} strokeWidth={2} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.cardLabel}>{label}</Text>
          {locked ? (
            <View style={s.lockedValue}><BlurredText>{lockedText || 'Locked value'}</BlurredText></View>
          ) : loading ? (
            <View style={s.cardRow}><ActivityIndicator size="small" color={D_BLUE} /><Text style={s.cardSub}>  Loading…</Text></View>
          ) : failed ? (
            <Text style={[s.cardValue, s.cardNone, { fontSize: 14 }]}>Not available</Text>
          ) : (
            <>
              {!!value && <View style={s.cardRow}>{value}</View>}
              {sub}
            </>
          )}
        </View>
        {locked && (
          <View style={s.lockPill}>
            <Lock size={12} color={LOCK_RED} strokeWidth={2.4} />
            <Text style={s.lockPillText}>{tier || 'PRO'}</Text>
          </View>
        )}
        {expandable && (
          <ChevronDown size={18} color="#9aa1ab" strokeWidth={2.2} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
        )}
      </Pressable>
      {expandable && open && <View style={s.cardBody}>{children}</View>}
    </View>
  );
}

const centerOf = (pts: [number, number][]): [number, number] => {
  const lngs = pts.map((p) => p[0]); const lats = pts.map((p) => p[1]);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
};

/**
 * No plot selected: "Check any land" (PlotMitra Prototype v2, design2.html) — three ways to mark the land.
 * Tap a plot → closes the sheet for a plot tap. Draw an area → the Measure tool in Area mode, whose
 * "Check this area" comes back here with the shape (`area`). Upload KML → file picker, results here.
 */
function ToolsView({ active, area, onPickPlot, onDrawArea, onClearArea }: {
  active: boolean; area: CheckArea | null; onPickPlot: () => void; onDrawArea: () => void; onClearArea: () => void;
}) {
  const m = useMapState();
  const [view, setView] = useState<'choose' | 'kml' | 'area'>('choose');
  // KML
  const [kml, setKml] = useState<{ name: string; features: KmlFeature[] } | null>(null);
  const [kmlInfo, setKmlInfo] = useState<ParcelInfo | null>(null);
  const [kmlError, setKmlError] = useState<string | null>(null);
  // Custom area (from the Measure tool): plot info and Maharashtra authority under its centre
  const [areaInfo, setAreaInfo] = useState<ParcelInfo | null>(null);
  const [areaAuthority, setAreaAuthority] = useState<Parcel['authority']>(null);

  // Back to the chooser when the sheet closes; a new area from the Measure tool shows its view.
  // Both in the same render (no extra render from an effect).
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (!active) { setView('choose'); setKml(null); setKmlInfo(null); setKmlError(null); }
  }
  const [shownArea, setShownArea] = useState<CheckArea | null>(null);
  if (area !== shownArea) {
    setShownArea(area);
    setAreaInfo(null); setAreaAuthority(null);
    if (area) { setView('area'); setKml(null); setKmlInfo(null); setKmlError(null); }
    else if (view === 'area') setView('choose');
  }

  const parcelAtLngLat = async (lngLat: [number, number]) => {
    const point = await m.project(lngLat);
    return point ? m.parcelAt(point, lngLat) : null;
  };

  // Cleans up the map when the sheet closes
  useEffect(() => {
    if (active) return;
    m.setOverlay('draw', null); m.setOverlay('kml', null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Custom area: outline on the map, then the plot under its centre
  useEffect(() => {
    if (!active || !area) { m.setOverlay('draw', null); return; }
    const ring = [...area.pts, area.pts[0]];
    m.setOverlay('draw', { color: D_BLUE, points: [], line: ring, polygon: ring });
    let stale = false;
    parcelAtLngLat(centerOf(area.pts)).then((p) => {
      if (stale) return;
      setAreaInfo(p?.gut ? parcelInfo(p) : null);
      setAreaAuthority(p?.authority ?? null);
    }).catch(() => {});
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, area]);

  const areaGeometry: Geometry | null = useMemo(
    () => (area ? { type: 'Polygon', coordinates: [[...area.pts, area.pts[0]]] } : null), [area]);

  const kmlGeometry: Geometry | null = useMemo(() => {
    const f = kml?.features[0];
    if (!f) return null;
    return f.type === 'point' ? pointGeometry(f.lng, f.lat) : { type: 'Polygon', coordinates: [f.coords] };
  }, [kml]);

  const upload = async () => {
    setKmlError(null);
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.google-earth.kml+xml', 'text/xml', 'application/xml', '*/*'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    try {
      const text = await new File(asset.uri).text();
      const { features } = parseKml(text);
      if (!features.length) { setKmlError('No points or polygons found in this KML'); return; }
      if (!features.every(inDegrees)) { setKmlError("This KML doesn't use latitude/longitude"); return; }
      if (area) onClearArea();
      setKml({ name: asset.name, features });
      setKmlInfo(null);
      setView('kml');
      const all = features.flatMap((f) => (f.type === 'point' ? [[f.lng, f.lat] as [number, number]] : f.coords));
      const lngs = all.map((p) => p[0]); const lats = all.map((p) => p[1]);
      m.setOverlay('kml', {
        color: C.purple,
        points: features.filter((f) => f.type === 'point').map((f) => [(f as any).lng, (f as any).lat] as [number, number]),
        polygon: (features.find((f) => f.type === 'polygon') as any)?.coords ?? null,
        line: (features.find((f) => f.type === 'polygon') as any)?.coords ?? null,
      });
      m.fitBounds([Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]);
      // Tiles at the new view need a moment to render before we can read the plot under the center
      setTimeout(async () => {
        const p = await parcelAtLngLat(centerOf(all));
        setKmlInfo(p?.gut ? parcelInfo(p) : null);
      }, 1800);
    } catch {
      setKmlError('Could not read this file');
    }
  };

  const removeKml = () => { setKml(null); setKmlInfo(null); m.setOverlay('kml', null); };
  const backToChoose = () => {
    removeKml(); setKmlError(null);
    if (area) onClearArea();
    setView('choose');
  };

  if (view === 'kml' && kml) {
    return (
      <>
        <BackRow onPress={backToChoose} />
        <View style={s.file}>
          <Text style={{ fontSize: 12 }}>📄</Text>
          <Text style={s.fileName} numberOfLines={1}>{kml.name}</Text>
          <Pressable onPress={upload} style={s.replace}><Text style={s.replaceText}>Replace</Text></Pressable>
          <Pressable onPress={backToChoose} hitSlop={8} style={s.remove}><X size={12} color="#f87171" strokeWidth={2.5} /></Pressable>
        </View>
        {!!kmlError && <Text style={s.err}>{kmlError}</Text>}
        <InsightBlocks info={kmlInfo} geometry={kmlGeometry} zone={false} />
      </>
    );
  }

  if (view === 'area' && area) {
    return (
      <>
        <BackRow onPress={backToChoose} />
        <View style={{ gap: 2 }}>
          <Text style={s.chooseTitle}>Custom area · {area.label}</Text>
          <Text style={s.chooseSub}>Drawn on the map · {area.pts.length} corners</Text>
        </View>
        <InsightBlocks info={areaInfo} geometry={areaGeometry} mhAuthority={areaAuthority} />
      </>
    );
  }

  return (
    <>
      <View style={{ gap: 2 }}>
        <Text style={s.chooseTitle}>Check any land</Text>
        <Text style={s.chooseSub}>Pick how you want to mark the area</Text>
      </View>
      <View style={{ gap: 8 }}>
        <ChoiceCard kind="tap" title="Tap a plot on the map" sub="Fastest · uses the 7/12 boundary" onPress={onPickPlot} />
        <ChoiceCard kind="draw" title="Draw an area" sub="Mark the corners by tapping" onPress={onDrawArea} />
        <ChoiceCard kind="kml" title="Upload KML" sub="From Google Earth or a surveyor" onPress={upload} />
      </View>
      {!!kmlError && <Text style={s.err}>{kmlError}</Text>}
    </>
  );
}

/** One way to check land: blue icon tile, title and line, grey › (design2: 56px min, 12px radius) */
function ChoiceCard({ kind, title, sub, onPress }: { kind: 'tap' | 'draw' | 'kml'; title: string; sub: string; onPress: () => void }) {
  const p = { stroke: D_BLUE, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => [s.choice, pressed && s.choicePressed]}>
      <View style={s.choiceIcon}>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          {kind === 'tap' && (<>
            <Path {...p} d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
            <Path {...p} d="M13 13l6 6" />
          </>)}
          {kind === 'draw' && (<>
            <Path {...p} d="M4 6l14-2 2 14-14 2z" />
            <SvgCircle cx={4} cy={6} r={1.5} fill={D_BLUE} />
            <SvgCircle cx={18} cy={4} r={1.5} fill={D_BLUE} />
            <SvgCircle cx={20} cy={18} r={1.5} fill={D_BLUE} />
            <SvgCircle cx={6} cy={20} r={1.5} fill={D_BLUE} />
          </>)}
          {kind === 'kml' && (<>
            <Path {...p} d="M4 16v1a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-1" />
            <Path {...p} d="m8 8 4-4 4 4" />
            <Path {...p} d="M12 4v12" />
          </>)}
        </Svg>
      </View>
      <View style={s.choiceText}>
        <Text style={s.choiceTitle}>{title}</Text>
        <Text style={s.choiceSub}>{sub}</Text>
      </View>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path d="m9 18 6-6-6-6" stroke="#9aa1ab" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}

/** "‹ Other ways to check": back to the chooser */
function BackRow({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={s.back}>
      <ChevronLeft size={16} color={D_BLUE} strokeWidth={2.4} />
      <Text style={s.backText}>Other ways to check</Text>
    </Pressable>
  );
}

/** web: "Login Required" block with a lock tile, green ticks and the gradient button */
export function LoginGate({ text, items, onLogin }: { text: string; items: string[]; onLogin: () => void }) {
  return (
    <View style={s.gate}>
      <View style={s.gateIcon}>
        <Svg width={32} height={32} viewBox="0 0 24 24" fill="none">
          <Path d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" stroke="#0b4aa2" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
      <View style={{ alignItems: 'center' }}>
        <Text style={s.gateTitle}>Login Required</Text>
        <Text style={s.gateText}>{text}</Text>
      </View>
      <View style={{ gap: 4 }}>
        {items.map((t) => (
          <View key={t} style={s.tickRow}><Text style={s.tickMark}>✓</Text><Text style={s.tick}>{t}</Text></View>
        ))}
      </View>
      {/* PlotMitra Prototype v2: solid brand blue */}
      <Pressable onPress={onLogin} style={({ pressed }) => [s.gateBtn, pressed && { opacity: 0.9 }]}>
        <Text style={s.gateBtnText}>Login to Continue</Text>
      </Pressable>
    </View>
  );
}


const s = StyleSheet.create({
  tickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  tickMark: { fontSize: 12, color: '#22c55e', fontFamily: fonts.regular },
  gateBtn: { overflow: 'hidden', borderRadius: 12, paddingHorizontal: 24, paddingVertical: 10, backgroundColor: '#0b4aa2' },
  gateBtnText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  remove: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  // design2: 12px all round, divider below
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12,
    borderBottomWidth: 1, borderBottomColor: '#eef0f3', backgroundColor: '#fff',
  },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  iconBtnOn: { backgroundColor: '#f1f6fd', borderColor: '#cfdcf0' },
  shareOpen: { backgroundColor: '#f1f6fd', borderColor: '#6b93cf' },
  shareBar: { marginHorizontal: 12, marginTop: 8, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#f5f8fd', overflow: 'hidden' },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  shareRowSep: { borderTopWidth: 1, borderTopColor: '#e3eaf5' },
  shareTitle: { fontSize: 13, fontFamily: fonts.semibold, color: '#14181f' },
  shareSub: { fontSize: 11, fontFamily: fonts.regular, color: '#6b7380', marginTop: 1 },
  closeBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  auth: { borderWidth: 1, borderColor: '#cfdcf0', borderRadius: 16, padding: 14, gap: 12, overflow: 'hidden' },
  authTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  authIcon: { width: 44, height: 44, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  authTitle: { fontSize: 14, lineHeight: 19, fontFamily: fonts.bold, color: '#111827' },
  authLabel: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7280', marginBottom: 1 },
  authLayers: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  headTitle: { color: '#14181f', fontSize: 17, fontFamily: fonts.extrabold },
  gate: { alignItems: 'center', gap: 16, paddingVertical: 32, paddingHorizontal: 16 },
  gateIcon: { width: 64, height: 64, borderRadius: 16, backgroundColor: '#f1f6fd', alignItems: 'center', justifyContent: 'center' },
  gateTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#14181f' },
  gateText: { fontSize: 12, color: '#9aa1ab', fontFamily: fonts.regular, marginTop: 4 },
  tick: { fontSize: 12, color: '#4a5260', fontFamily: fonts.regular },
  acc: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  accHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: '#f9fafb' },
  accLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  accIcon: { fontSize: 16 },
  accTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#374151' },
  save: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 40, borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb', backgroundColor: '#fff' },
  savePressed: { borderColor: '#cfdcf0', backgroundColor: '#f1f6fd' },
  saveOn: { backgroundColor: '#f1f6fd', borderColor: '#cfdcf0' },
  saveText: { fontSize: 14, fontFamily: fonts.bold, color: '#4b5563' },
  zone: { borderWidth: 1, borderColor: '#f1f5f9', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#f1f6fd' },
  zoneHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  zoneLabel: { fontSize: 10, fontFamily: fonts.bold, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 2 },
  zoneRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  zoneKey: { fontSize: 10, lineHeight: 15, fontFamily: fonts.semibold, color: '#4b5563' },
  zoneValue: { flex: 1, fontSize: 11, lineHeight: 15, fontFamily: fonts.bold, color: '#0b4aa2' },
  zoneLocked: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  zoneLockedText: { fontSize: 12, fontFamily: fonts.semibold, color: '#374151' },
  zoneUpgrade: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 8, overflow: 'hidden' },
  zoneUpgradeText: { fontSize: 10, fontFamily: fonts.bold, color: '#fff' },
  zoneLoading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12 },
  zoneLoadingText: { fontSize: 12, color: '#9ca3af', fontFamily: fonts.regular },
  shareBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  shareOn: { borderColor: '#0b4aa2', backgroundColor: '#f1f6fd' },
  shareText: { fontSize: 12, fontFamily: fonts.bold, color: '#475569' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#f1f6fd' },
  fileName: { flex: 1, fontSize: 11, fontFamily: fonts.semibold, color: '#374151' },
  replace: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: '#e6eefa' },
  replaceText: { fontSize: 10, fontFamily: fonts.bold, color: '#0b4aa2' },
  // "Check any land" (design2)
  chooseTitle: { fontSize: 16, fontFamily: fonts.extrabold, color: '#14181f' },
  chooseSub: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
  choice: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff',
  },
  choicePressed: { backgroundColor: '#f5f7fa' },
  choiceIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#eef4fc', alignItems: 'center', justifyContent: 'center' },
  choiceText: { flex: 1, minWidth: 0, gap: 1 },
  choiceTitle: { fontSize: 14, fontFamily: fonts.bold, color: '#14181f' },
  choiceSub: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  backText: { fontSize: 13, fontFamily: fonts.semibold, color: D_BLUE },
  err: { fontSize: 12, color: '#dc2626', fontFamily: fonts.semibold, textAlign: 'center' },
  // Selected plot (PlotMitra Prototype v2)
  plotHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 2, paddingBottom: 10,
    borderBottomWidth: 1, borderBottomColor: '#eef0f3', backgroundColor: '#fff',
  },
  plotTitle: { fontSize: 17, fontFamily: fonts.extrabold, color: '#14181f' },
  plotSub: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7380', marginTop: 1 },
  iconBtnBig: { width: 36, height: 36, borderRadius: 10 },
  plotClose: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eceef1' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10 },
  barDot: { width: 8, height: 8, borderRadius: 4 },
  barText: { flex: 1, fontSize: 13, fontFamily: fonts.bold },
  card: { borderWidth: 1, borderColor: '#e6e9ee', borderRadius: 12, backgroundColor: '#fff', overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  cardIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eef3fb' },
  cardLabel: { fontSize: 11, fontFamily: fonts.bold, color: '#6b7380', marginBottom: 2 },
  cardRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  cardValue: { fontSize: 15, fontFamily: fonts.extrabold, color: '#14181f' },
  cardNone: { color: '#9aa1ab' },
  cardSub: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
  rateSub: { fontSize: 12, fontFamily: fonts.regular, color: '#4a5260', marginTop: 1 },
  lockedValue: { marginTop: 2 },
  lockPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 999, backgroundColor: '#fdeaea',
  },
  lockPillText: { fontSize: 11, fontFamily: fonts.extrabold, color: LOCK_RED },
  soonRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 1, flexShrink: 1 },
  soonSub: { flexShrink: 1, fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
  cardSubBold: { fontFamily: fonts.bold, color: '#14181f' },
  cardBody: { paddingHorizontal: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: '#eef0f3', paddingTop: 8 },
  soon: {
    fontSize: 11, fontFamily: fonts.extrabold, color: D_BLUE, backgroundColor: '#eef3fb',
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden',
  },
  genWrap: { paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#eef0f3', backgroundColor: '#fff' },
  genBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: 12, backgroundColor: D_BLUE },
  genText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  coords: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 2 },
  coordsText: { fontSize: 11, fontFamily: 'monospace', color: '#6b7380' },
  nameBar: { marginHorizontal: 12, marginTop: 8, padding: 12, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#f5f8fd' },
  nameLabel: { fontSize: 12, fontFamily: fonts.semibold, color: '#4a5260' },
  nameInput: { height: 42, borderRadius: 10, borderWidth: 1, borderColor: '#d5dae2', backgroundColor: '#fff', paddingHorizontal: 12, fontSize: 14, color: '#14181f', fontFamily: fonts.semibold },
  nameActions: { flexDirection: 'row', gap: 8 },
  nameBtn: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  nameCancel: { borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff' },
  nameCancelText: { fontSize: 13.5, fontFamily: fonts.semibold, color: '#14181f' },
  nameSave: { backgroundColor: '#0b4aa2' },
  nameSaveText: { fontSize: 13.5, fontFamily: fonts.bold, color: '#fff' },
});
