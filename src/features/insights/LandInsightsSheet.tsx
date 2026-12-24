import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Easing, Keyboard, LayoutAnimation, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import {
  Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, House, IndianRupee, Landmark, Layers, LayoutGrid, Lightbulb, Lock, Share2, TrendingUp, TriangleAlert, Users, X,
} from 'lucide-react-native';
import { C, Handle, Sheet, useBackClose, useToast } from '@/components/ui';
import { Gradient } from '@/components/Gradient';
import Svg, { Circle as SvgCircle, Path } from 'react-native-svg';
import { isLockError } from '@/lib/planRequest';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { analytics } from '@/lib/analytics';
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
import {
  AdvantagesList, estimate, fmtLakh, hasOutline, isAdvantageHit, isRestrictionHit, LayoutsList, OwnersList, pickRate,
  RatesPanel, rateText, RisksList, shortYear,
} from './PlotPanels';
import {
  fetchLayouts, fetchOwnerCount, fetchRates, fetchRisks, financialYears, isNotDeployed, layoutsKey, ownerCountKey,
  ownersKey, parcelInfo, pointGeometry, ratesKey, risksKey, type Geometry, type ParcelInfo, type SanctionedLayout,
} from './requests';
import { inDegrees, parseKml, type KmlFeature } from './kml';
import { GovernsCard } from './GovernsCard';
import { HtZoneNote } from './HtZoneNote';
import { SectionSheet } from './SectionSheet';
import { SkGroup, SkLine, Skel } from '@/components/Skeleton';
import { PopupOutlet, PopupProvider, PopupStore, usePopupOpen, useReduceMotion } from './PopupHost';
import type { CheckArea } from '@/lib/events';

/** "Land Insights" (lightbulb tab): selected plot, uploaded KML, or a shape drawn on the map */
// Layout follows the web app's mobile panel (PdfPanel.jsx + ProKMLPanel.jsx): it slides up from the
// bottom of the screen over the nav bar, max 70% high.
export function LandInsightsSheet({ visible, onClose, onCloseKeepPlot, onHeight, area = null, onPickPlot, onDrawArea, onClearArea, governsOpen, onGovernsOpen }: {
  visible: boolean; onClose: () => void; onHeight?: (h: number) => void;
  /** Closes the sheet but keeps the plot selected (layouts pill ✕, design: back to the map with the plot card) */
  onCloseKeepPlot?: () => void;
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
  // On the plot page the toast sits above its footer (Generate report / Share location)
  const toast = useToast();
  // Save plot: the name bar under the header (design); closed for another plot or when the sheet closes
  const [naming, setNaming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [namingFor, setNamingFor] = useState<{ parcel: Parcel | null; visible: boolean }>({ parcel, visible });
  // Sanctioned layouts on the map (design "View on map" / "Show all layouts on map"): the sheet steps aside,
  // the outlines and names are drawn, and a pill at the top shows the name with Back (sheet again, layouts open)
  // and ✕. Only for the plot it was opened for, while Land Insights is open.
  // `ui`: the layouts list as it was left (open row, scroll), handed back on Back
  const [layMap, setLayMap] = useState<{ parcel: Parcel; label: string; layouts: SanctionedLayout[]; ui: LayoutsUi } | null>(null);
  const layMapOn = !!layMap && layMap.parcel === parcel && visible;
  // The section ParcelView opens with (the layouts again after Back); `n` remounts it, so Back always reopens them
  const [reopen, setReopen] = useState<{ card: CardKey | null; n: number; ui?: LayoutsUi }>({ card: null, n: 0 });
  if (namingFor.parcel !== parcel || namingFor.visible !== visible) {
    setNamingFor({ parcel, visible });
    setNaming(false); setSharing(false);
    // Layouts on the map and "reopen the layouts" belong to this plot and this opening of the sheet
    setLayMap(null); setReopen((r) => ({ card: null, n: r.n }));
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
  const { setLayoutShapes, fitBounds } = m;
  const shownLayouts = layMapOn ? layMap!.layouts : null;
  useEffect(() => {
    if (!shownLayouts) { setLayoutShapes(null); return; }
    setLayoutShapes(shownLayouts.map((l) => ({ name: l.name, geometry: l.geometry! })));
    // Fit the layouts and the plot in view
    const pts: number[][] = [];
    shownLayouts.forEach((l) => {
      const g = l.geometry!;
      if (g.type === 'Point') { pts.push(g.coordinates); return; }
      (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach((poly) => poly.forEach((ring) => ring.forEach((p) => pts.push(p))));
    });
    if (parcel) pts.push([parcel.coordinates.lng, parcel.coordinates.lat]);
    if (pts.length) {
      // A plain loop, not Math.min(...xs): spreading a very detailed outline's corners overflows the stack
      let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
      for (const [x, y] of pts) {
        west = Math.min(west, x); east = Math.max(east, x); south = Math.min(south, y); north = Math.max(north, y);
      }
      fitBounds([west, south], [east, north]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownLayouts, setLayoutShapes, fitBounds]);
  const showLayouts = (layouts: SanctionedLayout[], which: number | 'all', ui: LayoutsUi) => {
    if (!parcel) return;
    const drawn = which === 'all' ? layouts.filter(hasOutline) : [layouts[which]].filter((l) => l && hasOutline(l));
    if (!drawn.length) return;
    setLayMap({ parcel, layouts: drawn, ui, label: which === 'all' ? `${drawn.length} sanctioned layout${drawn.length > 1 ? 's' : ''}` : drawn[0].name });
  };
  // Back: the layouts popup again, with the same layout open at the same scroll (the list itself comes from the cache)
  const layBack = () => { const ui = layMap?.ui; setReopen((r) => ({ card: 'layout', n: r.n + 1, ui })); setLayMap(null); };
  // ✕ (design): the outlines go and Land Insights closes, the plot stays selected (its plot card shows);
  // without onCloseKeepPlot, Land Insights comes back instead
  const layClear = () => {
    setReopen((r) => ({ card: null, n: r.n + 1 })); setLayMap(null);
    onCloseKeepPlot?.();
  };
  useBackClose(layMapOn, layBack);
  const headerProps = {
    sharing: showSharing,
    onShare: () => { setNaming(false); setSharing((v) => !v); },
    onSaveNew: () => { setSharing(false); setNaming(true); },
    onRemoved: () => { setNaming(false); toast.show('Removed from saved plots'); },
  };
  // Popups (sections, Who governs) open inside this sheet (design secPop / govOpen). While one is open the cards
  // behind step back: they shrink, drop and tilt over a grey-blue ground.
  const [popups] = useState(() => new PopupStore());
  const popupOpen = usePopupOpen(popups);
  // Where the body starts under the header: the popups open from here
  const [bodyY, setBodyY] = useState(0);
  // Height while a popup is open (user's choice A1): the sheet keeps the height it has, so nothing jumps; only a
  // short sheet (under 45% of the screen) grows to 70%, sliding (the layout animation set up just before)
  const { height: winH } = useWindowDimensions();
  const [closedH, setClosedH] = useState(0);
  const grow = closedH < winH * 0.45;
  useEffect(() => {
    popups.setOpenChange((open) => {
      if (grow) LayoutAnimation.configureNext({ duration: open ? 340 : 250, update: { type: LayoutAnimation.Types.easeInEaseOut } });
    });
    return () => popups.setOpenChange(null);
  }, [popups, grow]);
  const sheetHeight = popupOpen ? (grow ? '70%' as const : closedH) : undefined;
  // The popups are drawn in a layer over the sheet (not inside it), the same size as the sheet's own space, so a
  // popup swiped up grows to the full screen on its own while the sheet stays as it is under it. At its normal
  // size a popup starts where the sheet's body starts: the space's height, less the sheet's, plus the header.
  const [slotH, setSlotH] = useState(winH);
  const openSheetH = grow ? slotH * 0.7 : closedH;
  const popupTop = Math.max(0, slotH - openSheetH) + bodyY;
  const reduceMotion = useReduceMotion();
  // The step back: the move (shrink, drop, tilt) runs on the phone's animation thread (tiltN), so a busy app
  // can't slow it; corners, shadow and ground can't, they follow on a second value (tiltJ). Opening 0.34 s
  // (design), closing 0.25 s with the popup sliding down (user's choice B1).
  const [tiltN] = useState(() => new Animated.Value(0));
  const [tiltJ] = useState(() => new Animated.Value(0));
  // While moving, the cards are drawn once as one picture and that picture moves
  const [wasOpen, setWasOpen] = useState(popupOpen);
  const [settling, setSettling] = useState(false);
  if (wasOpen !== popupOpen) { setWasOpen(popupOpen); setSettling(true); }
  useEffect(() => {
    const cfg = { toValue: popupOpen ? 1 : 0, duration: popupOpen ? 340 : 250, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
    const a = Animated.parallel([
      Animated.timing(tiltN, { ...cfg, useNativeDriver: true }),
      Animated.timing(tiltJ, { ...cfg, useNativeDriver: false }),
    ]);
    a.start(({ finished }) => { if (finished) setSettling(false); });
    return () => a.stop();
  }, [popupOpen, tiltN, tiltJ]);
  const moveStyle = reduceMotion ? null : { transform: [
    { perspective: 900 },
    { translateY: tiltN.interpolate({ inputRange: [0, 1], outputRange: [0, 12] }) },
    { rotateX: tiltN.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-6deg'] }) },
    { scale: tiltN.interpolate({ inputRange: [0, 1], outputRange: [1, 0.93] }) },
  ] };
  const cornerStyle = {
    borderRadius: tiltJ.interpolate({ inputRange: [0, 1], outputRange: [0, 16] }),
    // Shown once settled (a picture being moved would cut it off)
    ...(popupOpen && !settling ? { boxShadow: '0px 6px 16px rgba(20,24,40,0.16)' } : {}),
  };
  const backColor = tiltJ.interpolate({ inputRange: [0, 1], outputRange: ['#ffffff', '#dfe5ee'] });
  const raster = settling && !reduceMotion;
  // design: the name bar and the share buttons sit in the header, under "Gut 260" (not in the scrolling cards)
  const bars = (showNaming || showSharing) && (
    <View style={s.headBars}>
      {showNaming && (
        <NameBar parcel={parcel!} onCancel={() => setNaming(false)}
          onSaved={() => { setNaming(false); toast.show('Plot saved'); }} />
      )}
      {showSharing && <ShareBar parcel={parcel!} onDone={() => setSharing(false)} onToast={(msg) => toast.show(msg)} />}
    </View>
  );

  // design: the layouts' pill under the search bar — ● name, Back, ✕
  const layPill = layMapOn && (
    <View pointerEvents="box-none" style={[s.layPillWrap, { top: insets.top + 70 }]}>
      <View style={s.layPill}>
        <View style={s.layPillDot} />
        <Text style={s.layPillText} numberOfLines={1}>{layMap!.label}</Text>
        <Pressable onPress={layBack} accessibilityRole="button" hitSlop={6} style={({ pressed }) => [s.layPillBack, pressed && { opacity: 0.8 }]}>
          <Text style={s.layPillBackText}>Back</Text>
        </Pressable>
        <Pressable onPress={layClear} accessibilityRole="button" accessibilityLabel="Clear" hitSlop={10} style={s.layPillClear}>
          <X size={11} color="#4a5260" strokeWidth={2.6} />
        </Pressable>
      </View>
    </View>
  );

  return (
    <>
    <Sheet visible={visible && !layMapOn} onClose={onClose} swipe={!popupOpen} bottom={showNaming ? kbH : 0} maxHeight="70%"
      height={sheetHeight} backdrop={false} zIndex={60} elevation={20}
      onHeight={(h) => { onHeight?.(h); if (!popupOpen) setClosedH(h); }}
      style={{ borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
      {/* White header with a divider (PlotMitra Prototype v2) */}
      <Handle />
      {plotView ? (
        <View style={s.plotHeadWrap}>
          <PlotHeader parcel={parcel!} onClose={onClose} {...headerProps} />
          {bars}
        </View>
      ) : (
      <View style={s.header}>
        <View style={s.headLeft}>
          <Lightbulb size={20} color="#4a5260" strokeWidth={2} />
          <Text style={s.headTitle}>Land Insights</Text>
        </View>
        <View style={s.headRight}>
          {showActions && <HeaderActions parcel={parcel!} {...headerProps} />}
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close" style={({ pressed }) => [s.closeBtn, pressed && { backgroundColor: '#e6e9ee' }]}><X size={14} color="#4a5260" strokeWidth={2.4} /></Pressable>
        </View>
      </View>
      )}
      <Animated.View style={[s.body, { backgroundColor: backColor }]} onLayout={(e) => setBodyY(e.nativeEvent.layout.y)}>
      <Animated.View style={[s.stackMove, moveStyle]} renderToHardwareTextureAndroid={raster && Platform.OS === 'android'} shouldRasterizeIOS={raster}>
      <Animated.View style={[s.stack, cornerStyle]}>
      <ScrollView style={{ flexGrow: 1, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: plotView ? 12 : 12 + insets.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
        <PopupProvider value={popups}>
        {!isLoggedIn ? (
          <LoginGate text="Please login to view land insights" items={['Owner Info', 'Ready Reckoner Rate', 'Affected Layer']}
            onLogin={() => { onClose(); events.openLogin.emit(); }} />
        ) : parcel ? <ParcelView key={`pv-${reopen.n}`} parcel={parcel} onToast={(msg) => toast.show(msg)} governsOpen={visible && governsOpen} onGovernsOpen={onGovernsOpen}
            initialOpen={reopen.card} initialLayoutsUi={reopen.ui} onShowLayouts={showLayouts} /> : <ToolsView active={visible} area={area} onPickPlot={onPickPlot} onDrawArea={onDrawArea} onClearArea={onClearArea} />}
        </PopupProvider>
      </ScrollView>
      {plotView && <GenerateReport parcel={parcel!} bottomInset={insets.bottom} />}
      </Animated.View>
      </Animated.View>
      </Animated.View>
      {toast.node}
    </Sheet>
    {/* The popups' layer, over the sheet: the same space as the sheet's (above the keyboard while naming) */}
    <View pointerEvents="box-none" onLayout={(e) => setSlotH(e.nativeEvent.layout.height)}
      style={[s.popLayer, { bottom: showNaming ? kbH : 0 }]}>
      {visible && !layMapOn && <PopupOutlet store={popups} top={popupTop} fullHeight={slotH} />}
    </View>
    {layPill}
    </>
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
        <Bookmark size={big ? 17 : 16} color={saved ? '#004aad' : '#4a5260'} fill={saved ? '#004aad' : 'none'} strokeWidth={2} />
      </Pressable>
      <Pressable onPress={onShare} accessibilityLabel="Share" accessibilityState={{ expanded: sharing }}
        style={({ pressed }) => [s.iconBtn, big && s.iconBtnBig, pressed && s.iconBtnOn, sharing && s.shareOpen]}>
        <Share2 size={16} color={sharing ? '#004aad' : '#4a5260'} strokeWidth={2} />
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
      // The zone card's shape: 🧭 ZONE, then one "DP  Residential" line
      <SkGroup style={s.zone}>
        <View style={s.zoneHead}>
          <SkLine h={21}><Skel w={16} h={16} r={8} /><Skel w={36} h={7} r={4} d={0.1} /></SkLine>
        </View>
        <View style={{ paddingHorizontal: 4 }}>
          <SkLine h={15} style={{ gap: 6 }}><Skel w={18} h={7} r={4} d={0.2} /><Skel w="46%" h={8} r={4} d={0.3} /></SkLine>
        </View>
      </SkGroup>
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
  const { data, error, loading } = useZone(geometry);
  if (error && isLockError(error)) return null; // the ZoneCard below shows the lock
  // The authority comes with the zone answer (unless the plot already has it): placeholders until then, so the
  // card doesn't show "Location" first and then switch to "Authority"
  const waiting = loading && !(mhAuthority?.fullName || mhAuthority?.name);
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
          {waiting ? (
            <SkGroup>
              <SkLine h={16} style={{ marginBottom: 1 }}><Skel w={56} h={8} r={4} /></SkLine>
              <SkLine h={19}><Skel w="64%" h={11} r={5} d={0.1} /></SkLine>
            </SkGroup>
          ) : (
            <>
              <Text style={s.authLabel}>{label}</Text>
              <Text style={s.authTitle} numberOfLines={2}>{value}</Text>
            </>
          )}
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
  // Owners and rates: Basic removes their limit, so the plans open on Basic (user's choice, 2026-12-24)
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

/** "Save plot" name bar (userflow): name box (default "Gut 260, Pirangut", selected), Save, then Cancel as text */
function NameBar({ parcel, onCancel, onSaved }: { parcel: Parcel; onCancel: () => void; onSaved: () => void }) {
  const { saving, toggle } = useSaveParcel(parcel);
  const [name, setName] = useState(() => defaultBookmarkName(parcel));
  const save = async () => {
    if (saving) return;
    if ((await toggle(name)) === true) onSaved();
  };
  return (
    <View style={s.nameBar}>
      <TextInput value={name} onChangeText={setName} autoFocus selectTextOnFocus maxLength={60}
        placeholder={defaultBookmarkName(parcel)} placeholderTextColor="#9aa1ab" returnKeyType="done" onSubmitEditing={save}
        style={s.nameInput} />
      <Pressable onPress={save} disabled={saving} style={({ pressed }) => [s.nameSave, (pressed || saving) && { opacity: 0.85 }]}>
        {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.nameSaveText}>Save</Text>}
      </Pressable>
      <Pressable onPress={onCancel} hitSlop={6} style={({ pressed }) => [s.nameCancel, pressed && { opacity: 0.6 }]}>
        <Text style={s.nameCancelText}>Cancel</Text>
      </Pressable>
    </View>
  );
}

/** Share buttons (userflow): WhatsApp · Google Maps · Copy link, all with the plot's Google Maps link */
function ShareBar({ parcel, onDone, onToast }: { parcel: Parcel; onDone: () => void; onToast: (msg: string) => void }) {
  const link = googleMapsLink(parcel.coordinates.lat, parcel.coordinates.lng);
  // Analytics, as the web app: plot_share { method } (whatsapp, google_maps, copy; copy only when it worked)
  const { getZoom } = useMapState();
  const trackShare = (method: string) => analytics.trackPlot('plot_share', parcel, { method }, getZoom());
  const go = (url: string, method: string) => { trackShare(method); Linking.openURL(url).catch(() => onToast("Couldn't open the app")); onDone(); };
  const copy = async () => {
    try { await Clipboard.setStringAsync(link); trackShare('copy'); onToast('Link copied'); } catch { /* clipboard unavailable: no toast */ }
    onDone();
  };
  const btns: [string, () => void][] = [
    ['WhatsApp', () => go(`https://wa.me/?text=${encodeURIComponent(link)}`, 'whatsapp')],
    ['Google Maps', () => go(link, 'google_maps')],
    ['Copy link', copy],
  ];
  return (
    <View style={s.shareBar}>
      {btns.map(([label, onPress]) => (
        <Pressable key={label} onPress={onPress} style={({ pressed }) => [s.shareItem, pressed && { backgroundColor: '#f5f7fa' }]}>
          <Text style={s.shareItemText}>{label}</Text>
        </Pressable>
      ))}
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
        style={({ pressed }) => [s.plotClose, pressed && { backgroundColor: '#e6e9ee' }]}>
        <X size={16} color="#4a5260" strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

/** design's Generate report icon: a file with a down arrow, 17, white */
function ReportIcon() {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><Path d="M14 2v6h6" /><Path d="M12 12v6m-3-3 3 3 3-3" />
    </Svg>
  );
}

/** design's "Who owns it?" icon: a round head over shoulders */
function OwnerIcon({ size = 16, color, strokeWidth = 2 }: RowIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <SvgCircle cx={12} cy={8} r={4} /><Path d="M4 21a8 8 0 0 1 16 0" />
    </Svg>
  );
}

/** "Generate report" fixed under the cards: the same report as the plot card's PDF button */
function GenerateReport({ parcel, bottomInset }: { parcel: Parcel; bottomInset: number }) {
  const job = useReportJob();
  const { isLoggedIn } = useAuth();
  const key = parcelKey(parcel);
  const running = job.status === 'running' && job.key === key;
  const busy = job.status === 'running' || job.status === 'needFolder';
  const start = () => {
    if (busy) return;
    const place = parcel.villageEn || parcel.village;
    reportJob.start({
      key, label: `Gut ${parcel.gut}${place ? `, ${place}` : ''}`,
      gut: parcel.gut, village: parcel.village, taluka: parcel.taluka, district: parcel.district,
    }, isLoggedIn);
  };
  return (
    <View style={[s.genWrap, { paddingBottom: 12 + bottomInset }]}>
      <Pressable onPress={start} disabled={busy} accessibilityLabel="Generate report"
        style={({ pressed }) => [s.genBtn, busy && !running && { opacity: 0.6 }, pressed && { opacity: 0.9 }]}>
        {running ? <ActivityIndicator size="small" color="#fff" /> : <ReportIcon />}
        <Text style={s.genText}>{running ? 'Generating report…' : 'Generate report'}</Text>
      </Pressable>
    </View>
  );
}

type CardKey = 'risk' | 'plus' | 'build' | 'rate' | 'layout' | 'owner';
/** The layouts list as the user left it for the map: the open layout and how far it was scrolled */
type LayoutsUi = { idx: number | null; y: number };
type RowIconProps = { size?: number; color?: string; strokeWidth?: number };

/** "18.512345°N, 73.678912°E" */
const coordText = (lat: number, lng: number) =>
  `${Math.abs(lat).toFixed(6)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(6)}°${lng >= 0 ? 'E' : 'W'}`;

function ParcelView({ parcel, onToast, governsOpen, onGovernsOpen, initialOpen = null, initialLayoutsUi, onShowLayouts }: {
  parcel: Parcel; onToast: (msg: string) => void; governsOpen?: boolean; onGovernsOpen?: (open: boolean) => void;
  /** The section open from the start (the layouts again, after Back from the map) */
  initialOpen?: CardKey | null;
  /** The layouts list as it was left for the map (Back): that layout open, scrolled where it was */
  initialLayoutsUi?: LayoutsUi;
  /** "View on map" (a layout's index) / "Show all layouts on map", with the list as it is left */
  onShowLayouts?: (layouts: SanctionedLayout[], which: number | 'all', ui: LayoutsUi) => void;
}) {
  const c = parcel.coordinates;
  const geometry = useMemo(() => pointGeometry(c.lng, c.lat), [c.lng, c.lat]);
  const info = useMemo(() => parcelInfo(parcel), [parcel]);
  const areaM2 = usePlotArea(parcel);
  // Pro features (restrictions, advantages, layouts): the plans open on Pro
  const upgrade = () => events.openPayment.emit();
  // Owners and rates: Basic removes their limit, so the plans open on Basic (user's choice, 2026-12-24)
  const upgradeBasic = () => events.openPayment.emit('basic');
  // Analytics, as the web app (DesktopLandInsights trackInsight / lockedUpgrade, user's choice 2026-12-23):
  // the plot, at the map's zoom; a locked row or a section's Upgrade sends locked_tap with the feature
  const { getZoom } = useMapState();
  const trackInsight = (type: string, extra: object = {}) => analytics.trackPlot(type, parcel, extra, getZoom());
  const locked = (feature: string, then: () => void) => () => { trackInsight('locked_tap', { feature }); then(); };
  // The section shown in the popup (design2 secPop); one at a time
  const [open, setOpen] = useState<CardKey | null>(initialOpen);
  const [years] = useState(() => financialYears());
  const [year, setYear] = useState(years[0]);
  // The rate picked for the estimate (null = Open land / the first rate); a new year starts from the default again
  const [picked, setPicked] = useState<string | null>(null);
  const changeYear = (y: string) => { setYear(y); setPicked(null); };

  const { user } = useAuth();
  // Restrictions and advantages (backend spatial-dp/intersect): Free and Basic have 5 tries in total, Pro no limit.
  // Pro: checked as soon as the plot opens. Free / Basic: only once the user taps the row, so opening plots
  // doesn't use up the tries (user's choice, 2026-12-24); a `null` key waits.
  const rKey = risksKey(geometry);
  const [riskAskedFor, setRiskAskedFor] = useState<string | null>(null);
  const riskWanted = isActivePro(user) || riskAskedFor === rKey;
  const risks = useCachedRequest<any>(riskWanted ? rKey : null, () => fetchRisks(geometry));
  // Owners (backend land/owners): Free has 5 tries, Basic and Pro no limit. The count (land/owners/count) is not a
  // plan use, so it is asked for every logged-in user; opening the list uses a try, and after the 5th the
  // backend's answer locks the card (onLocked below) (user's choice, 2026-12-24)
  const ownerCount = useCachedRequest<{ owner_count: number }>(ownerCountKey(info), () => fetchOwnerCount(info!));
  // Rates are a Basic feature too (Basic and Pro, design lockOf.rate): without an active paid plan the row is locked
  // from the start with a lock, and the rates aren't asked for (user's choice, 2026-12-23)
  const ratesByPlan = isPlanActive(user);
  const rates = useCachedRequest<any>(ratesByPlan ? ratesKey(info, year) : null, () => fetchRates(info!, year));
  // Sanctioned layouts within 1 km (backend layouts/nearby)
  const layouts = useCachedRequest(layoutsKey(geometry), () => fetchLayouts(geometry));
  const layoutsLocked = !!layouts.error && isLockError(layouts.error);
  const layCount = layouts.data?.layouts?.length ?? 0;
  // design "within 1 km": the server's radius, 500 → "500 m", 1000 → "1 km"
  const layRadius = layouts.data?.radius_m ?? 1000;
  const layWithin = layRadius < 1000 ? `${Math.round(layRadius)} m` : `${Number((layRadius / 1000).toFixed(1))} km`;
  const layList = layouts.data?.layouts ?? [];
  // The endpoint isn't on the server yet (404): the row reads "Layouts" and the popup "Coming soon"; as soon as it is
  // deployed the count and the list show by themselves. Any other failure (no internet, server error): "Not available"
  // and the popup offers Try again.
  const laySoon = !!layouts.error && !layoutsLocked && isNotDeployed(layouts.error);
  const layFailed = !!layouts.error && !layoutsLocked && !laySoon;
  // The layouts list as the user leaves it (open row, scroll): handed to the map so Back restores it. `layRestore`
  // is used once, for the popup reopened by Back; closing the popup forgets it (the next opening starts fresh).
  const layUi = useRef<LayoutsUi>({ idx: initialLayoutsUi?.idx ?? null, y: initialLayoutsUi?.y ?? 0 });
  const [layRestore, setLayRestore] = useState<LayoutsUi | null>(initialLayoutsUi ?? null);
  const toMap = (which: number | 'all') => {
    const ui = { idx: which === 'all' ? layUi.current.idx : which, y: layUi.current.y };
    setOpen(null); onShowLayouts?.(layList, which, ui);
  };
  const closeLayouts = () => { setOpen(null); setLayRestore(null); layUi.current = { idx: null, y: 0 }; };

  // Restrictions
  const riskLocked = !!risks.error && isLockError(risks.error);
  const checked = risks.data?.layers_checked;
  // One check, two lists: the backend tags each layer (kind: restriction / advantage / both); untagged = restriction
  const { riskData, plusHits } = useMemo(() => {
    const d = risks.data;
    if (!d) return { riskData: d, plusHits: [] as any[] };
    const all: any[] = d.results ?? [];
    const hits = all.filter(isRestrictionHit);
    return { riskData: { ...d, results: hits, layers_matched: hits.length }, plusHits: all.filter(isAdvantageHit) };
  }, [risks.data]);
  const matched = Number(riskData?.layers_matched ?? 0);
  // Owners
  const owners = ownerCount.data?.owner_count ?? 0;
  // Another year picked: the last rates shown stay (dimmed) until the new year's arrive, then are swapped in
  // one go, instead of the popup emptying to a loading line and building up again (no flicker)
  // (only this plot's: another plot never shows the last one's rates)
  const ratePlot = `${info?.district}|${info?.taluka}|${info?.village}|${info?.gut}`;
  const [shownRates, setShownRates] = useState<{ data: any; year: string; plot: string } | null>(null);
  if (!rates.loading && rates.data && shownRates?.data !== rates.data) setShownRates({ data: rates.data, year, plot: ratePlot });
  const refreshing = rates.loading && shownRates?.plot === ratePlot;
  const rateData = refreshing ? shownRates!.data : rates.data;
  const rateYear = refreshing ? shownRates!.year : year;
  // Rate: the picked rate × plot area
  const rate = rateData ? pickRate(rateData, picked) : null;
  const total = estimate(rate, areaM2);
  // Also locked if the server answers "plan required" (e.g. a plan that ended since the profile was loaded)
  const rateLocked = !ratesByPlan || (!!rates.error && isLockError(rates.error));
  // Owners: locked once the owners list answers "plan required" / "free trial expired" for this plot
  // (the server has the last word: Free after its 5 tries, or a plan that ended since the profile was loaded)
  const [ownersLockedFor, setOwnersLockedFor] = useState<string | null>(null);
  const oKey = ownersKey(info);
  const ownersLocked = !!oKey && ownersLockedFor === oKey;

  // Design: "Coordinates copied", and the copy icon is a green ✓ for 1.5 s
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);
  const copyCoords = async () => {
    try { await Clipboard.setStringAsync(coordText(c.lat, c.lng)); } catch { return; }
    trackInsight('coords_copy');
    onToast('Coordinates copied');
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  const rateValue = rateLocked ? '' : rates.error ? 'Not available' : shortYear(year);
  const ownerValue = ownersLocked ? '' : ownerCount.data ? (owners ? `${owners} owner${owners > 1 ? 's' : ''}` : 'No records')
    : ownerCount.error ? 'Tap to view' : '';

  // design2: one-line tinted rows, 12 apart; each opens its section in a popup (locked: the plans instead)
  return (
    <View style={{ gap: 12 }}>
      {/* Opens its own sheet (design), so it is not one of the popup sections */}
      <GovernsCard parcel={parcel} banner open={governsOpen} onOpenChange={onGovernsOpen} onOpened={() => trackInsight('governs_view')} />
      {/* "Electric line zone" under the tapped point (web DesktopLandInsights) */}
      <HtZoneNote key={`${parcel.coordinates?.lat},${parcel.coordinates?.lng}`} zones={parcel.htZones} />

      {/* Authority and Zone cards: not in the design's plot view (user's choice, 2026-12-12); kept here to turn back on.
          The KML / drawn-shape views still show them (InsightBlocks).
      <AuthorityCard info={info} geometry={geometry} mhAuthority={parcel.authority} onUpgrade={upgrade} />
      <ZoneCard geometry={geometry} onUpgrade={upgrade} />
      */}

      {/* design order: owners, rates, restrictions, advantages, build, layouts */}
      <InsightRow icon={OwnerIcon} title="Who owns it?" value={ownerValue} c="#5b21b6" bg="#f3effc" locked={ownersLocked}
        loading={!ownersLocked && ownerCount.loading} onPress={ownersLocked ? locked('owners', upgradeBasic) : () => { trackInsight('owner_view'); setOpen('owner'); }} />
      <InsightRow icon={IndianRupee} title="Ready Reckoner rates" value={rateValue} c={D_BLUE} bg="#eef3fb"
        locked={rateLocked}
        onPress={rateLocked ? locked('rates', upgradeBasic) : () => { trackInsight('rates_view'); setOpen('rate'); }} />
      {/* Free / Basic: "Tap to check …" until tapped; the tap starts the check (one try) and opens its popup */}
      <RestrictionBar idle={!riskWanted} loading={risks.loading} locked={riskLocked} failed={!!risks.error && !riskLocked}
        matched={matched} checked={checked} hasData={!!risks.data}
        onOpen={() => { setRiskAskedFor(rKey); trackInsight('restrictions_view'); setOpen('risk'); }} onUpgrade={locked('restrictions', upgrade)} />
      {/* design "Any advantages?": the layers tagged advantage / both from the same check as the restrictions */}
      <AdvantageBar idle={!riskWanted} loading={risks.loading} locked={riskLocked} failed={!!risks.error && !riskLocked}
        found={plusHits.length} hasData={!!risks.data}
        onOpen={() => { setRiskAskedFor(rKey); trackInsight('advantages_view'); setOpen('plus'); }} onUpgrade={locked('advantages', upgrade)} />
      {/* What can I build here?: "Coming soon" only (design) */}
      <InsightRow icon={House} title="What can I build here?" value="Coming soon" c="#92400e" bg="#fff6e6" onPress={() => setOpen('build')} />
      {/* design: "3 layouts" (PRO when locked: opens the plans) */}
      <InsightRow icon={LayoutGrid} title="Nearby sanctioned layouts" c="#15803d" bg="#f0faf3"
        value={layoutsLocked ? 'PRO' : laySoon ? 'Layouts' : layFailed ? 'Not available' : layouts.data ? (layCount ? `${layCount} layout${layCount > 1 ? 's' : ''}` : 'No layouts') : ''}
        loading={layouts.loading} onPress={layoutsLocked ? locked('layouts', upgrade) : () => { trackInsight('layouts_view'); setOpen('layout'); }} />

      {/* design secPop "risk": ⚠ icon tile, "Any restrictions?" over "2 found  of 24 layers checked" */}
      <SectionSheet swipe={false} title="Any restrictions?" visible={open === 'risk'} onClose={() => setOpen(null)}
        icon={<SecIcon d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />}
        value={risks.loading ? <SecValueSkel /> : risks.data ? (
          <>
            <Text style={[s.secValue, matched ? { color: '#b01010' } : null]}>{matched ? `${matched} found` : 'All clear'}</Text>
            {checked != null && <Text style={s.secValueSub}>of {checked} layers checked</Text>}
          </>
        ) : undefined}>
        <RisksList data={riskData} loading={risks.loading} error={risks.error} onUpgrade={locked('restrictions', upgrade)} />
      </SectionSheet>
      {/* design secPop "plus": ↗ icon tile, "Any advantages?" over "2 advantages  that may add value" */}
      <SectionSheet swipe={false} title="Any advantages?" visible={open === 'plus'} onClose={() => setOpen(null)}
        icon={<SecIcon d="m3 17 6-6 4 4 8-8M15 7h6v6" />}
        value={risks.loading ? <SecValueSkel /> : risks.data ? (plusHits.length ? (
          <>
            <Text style={s.secValue}>{plusHits.length} advantage{plusHits.length > 1 ? 's' : ''}</Text>
            <Text style={s.secValueSub}>that may add value</Text>
          </>
        ) : 'No advantages') : undefined}>
        <AdvantagesList results={plusHits} loading={risks.loading} error={risks.error} onUpgrade={locked('advantages', upgrade)} />
      </SectionSheet>
      {/* design secPop "layout": icon tile, "Nearby sanctioned layouts" over "3 layouts  within 1 km", the list on a light grey body */}
      <SectionSheet title="Nearby sanctioned layouts" visible={open === 'layout'} onClose={closeLayouts}
        initialScrollY={layRestore?.y} onScrollY={(y) => { layUi.current.y = y; }}
        icon={<Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={D_BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M3 3h18v18H3zM3 10h18M12 10v11" />
        </Svg>}
        value={layouts.loading ? <SkLine h={26}><Skel w={84} h={15} r={8} /><Skel w={96} h={9} r={5} d={0.2} /></SkLine>
          : laySoon ? 'Coming soon'
          : !layouts.error && layouts.data ? (
            <>
              <Text style={s.secValue}>{layCount ? `${layCount} layout${layCount > 1 ? 's' : ''}` : 'No layouts'}</Text>
              <Text style={s.secValueSub}>within {layWithin}</Text>
            </>
          ) : undefined}>
        {!laySoon && (
          <LayoutsList data={layouts.data} loading={layouts.loading} error={layouts.error} onUpgrade={locked('layouts', upgrade)}
            onOpenDocs={(docs) => trackInsight('layout_pdf_open', { docs: docs.length })}
            initialOpenIdx={layRestore?.idx} onOpenChange={(i) => { layUi.current.idx = i; }}
            onMap={(i) => toMap(i)} onShowAll={() => toMap('all')} onRetry={layouts.retry} />
        )}
      </SectionSheet>
      {/* design secPop "build": house icon tile, "What can I build here?" over "Coming soon", one white note card */}
      <SectionSheet swipe={false} title="What can I build here?" visible={open === 'build'} onClose={() => setOpen(null)} value="Coming soon"
        icon={<Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={D_BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6" />
        </Svg>}>
        <Text style={s.buildNote}>Permitted use & FSI for this plot will show here.</Text>
      </SectionSheet>
      {/* design secPop "rate": ₹ icon tile, "Ready Reckoner rates" over "₹98.7 L  ₹2,350/m² · Open land · RR 26-27"
          (or "No rates  for RR 26-27"); the year chips and tabs stay fixed, only the rates scroll */}
      <SectionSheet title="Ready Reckoner rates" visible={open === 'rate'} onClose={() => setOpen(null)} scroll={false} fill
        icon={<SecIcon d="M6 4h12M6 9h12M6 14l8 7M6 14h3a5 5 0 0 0 0-10" />}
        value={rates.loading && !refreshing ? <SecValueSkel /> : (refreshing || (!rates.error && !!rates.data)) ? (
          <>
            {/* While another year loads: the last one's line, dimmed, with a small spinner at its end */}
            <Text style={[s.secValue, refreshing && s.dim]}>{rate ? (total != null ? `₹${fmtLakh(total)}` : rateText(rate)) : 'No rates'}</Text>
            <Text style={[s.secValueSub, refreshing && s.dim]}>
              {rate ? `${total != null ? `${rateText(rate)} · ` : ''}${rate.label} · RR ${shortYear(rateYear)}` : `for RR ${shortYear(rateYear)}`}
            </Text>
            {refreshing && <ActivityIndicator size="small" color={D_BLUE} style={s.popHeadSpin} />}
          </>
        ) : undefined}>
        <View style={{ flexShrink: 1 }}>
          <RatesPanel years={years} year={year} onYear={changeYear} data={rateData} loading={rates.loading && !refreshing}
            error={refreshing ? undefined : rates.error} refreshing={refreshing}
            picked={picked} onPick={setPicked} areaM2={areaM2} onUpgrade={locked('rates', upgradeBasic)} split defer />
        </View>
      </SectionSheet>
      {/* design3: people icon tile, "Who owns it?" over "4 owners", the table on a light grey body */}
      <SectionSheet title="Who owns it?" visible={open === 'owner'} onClose={() => setOpen(null)}
        icon={<Users size={20} color={D_BLUE} strokeWidth={2} />}
        value={ownerCount.data ? (owners ? `${owners} owner${owners > 1 ? 's' : ''}` : 'No records')
          : ownerCount.loading ? <SkLine h={26}><Skel w={96} h={14} r={7} /></SkLine> : undefined}>
        <OwnersList info={info} onUpgrade={locked('owners', upgradeBasic)} onLocked={() => setOwnersLockedFor(oKey)} bare />
      </SectionSheet>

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
function RestrictionBar({ idle = false, loading, locked, failed, matched, checked, hasData, onOpen, onUpgrade }: {
  /** Free / Basic before the tap: not checked yet ("Tap to check restrictions", same grey row as while checking) */
  idle?: boolean;
  loading: boolean; locked: boolean; failed: boolean; matched: number; checked?: number; hasData: boolean; onOpen: () => void; onUpgrade: () => void;
}) {
  if (idle) return <IdleBar Icon={TriangleAlert} text="Tap to check restrictions" onPress={onOpen} />;
  if (failed) return null;
  if (locked) {
    return (
      <Pressable onPress={onUpgrade} accessibilityRole="button" accessibilityHint="Opens the plans"
        style={({ pressed }) => [s.bar, { backgroundColor: '#f5f7fb' }, pressed && { opacity: 0.85 }]}>
        <TriangleAlert size={16} color="#4a5260" strokeWidth={2} />
        <Text style={[s.barText, { color: '#4a5260' }]}>Restriction check needs Pro</Text>
      </Pressable>
    );
  }
  const st = loading || !hasData ? { txt: `Checking ${checked ?? ''}${checked ? ' ' : ''}restriction layers…`, c: '#6b7380', bg: '#f5f7fb' }
    : matched ? { txt: `${matched} restriction${matched > 1 ? 's' : ''} found`, c: '#c01010', bg: '#fdeaea' }
    : { txt: 'No restrictions found', c: '#1b7a3a', bg: '#eefaf2' };
  // userflow: ⚠ in every state; it always opens the restrictions popup, › once the check is done
  return (
    <Pressable onPress={onOpen} accessibilityRole="button"
      style={({ pressed }) => [s.bar, { backgroundColor: st.bg }, pressed && { opacity: 0.85 }]}>
      <TriangleAlert size={16} color={st.c} strokeWidth={2} />
      <Text style={[s.barText, { color: st.c }]}>{st.txt}</Text>
      {/* design: › whenever it is not locked, while checking too */}
      <ChevronRight size={14} color={st.c} strokeWidth={2.4} />
    </Pressable>
  );
}

/** design "plus" row: "Checking advantages…" / "2 advantages found ›" / "No advantages found" / "Advantages check needs Pro"
 *  (locked: opens the plans, like the restriction row) */
function AdvantageBar({ idle = false, loading, locked, failed, found, hasData, onOpen, onUpgrade }: {
  /** Free / Basic before the tap: not checked yet ("Tap to check advantages") */
  idle?: boolean;
  loading: boolean; locked: boolean; failed: boolean; found: number; hasData: boolean; onOpen: () => void; onUpgrade: () => void;
}) {
  if (idle) return <IdleBar Icon={TrendingUp} text="Tap to check advantages" onPress={onOpen} />;
  if (failed) return null;
  const done = hasData && !loading;
  const st = locked ? { txt: 'Advantages check needs Pro', c: '#4a5260', bg: '#f5f7fb' }
    : !done ? { txt: 'Checking advantages…', c: '#6b7380', bg: '#f5f7fb' }
    : found ? { txt: `${found} advantage${found > 1 ? 's' : ''} found`, c: '#0f766e', bg: '#e3f6f4' }
    : { txt: 'No advantages found', c: '#0f766e', bg: '#e3f6f4' };
  return (
    <Pressable onPress={locked ? onUpgrade : onOpen} accessibilityRole="button" accessibilityHint={locked ? 'Opens the plans' : undefined}
      style={({ pressed }) => [s.bar, { backgroundColor: st.bg }, pressed && { opacity: 0.85 }]}>
      <TrendingUp size={16} color={st.c} strokeWidth={2} />
      <Text style={[s.barText, { color: st.c }]}>{st.txt}</Text>
      {/* design: › whenever it is not locked */}
      {!locked && <ChevronRight size={14} color={st.c} strokeWidth={2.4} />}
    </Pressable>
  );
}

/** A restriction / advantage row not checked yet: the same grey row (colours, icon, ›) as while checking */
function IdleBar({ Icon, text, onPress }: { Icon: typeof TriangleAlert; text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [s.bar, { backgroundColor: '#f5f7fb' }, pressed && { opacity: 0.85 }]}>
      <Icon size={16} color="#6b7380" strokeWidth={2} />
      <Text style={[s.barText, { color: '#6b7380' }]}>{text}</Text>
      <ChevronRight size={14} color="#6b7380" strokeWidth={2.4} />
    </Pressable>
  );
}

/** design secPop header icon: one path, 20, blue, stroke 2 (in the 40 tile) */
function SecIcon({ d }: { d: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={D_BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} />
    </Svg>
  );
}
/** design secPop header value while loading: an 84 × 15 bar and a 96 × 9 bar, 26 tall */
function SecValueSkel() {
  return <SkLine h={26}><Skel w={84} h={15} r={8} /><Skel w={96} h={9} r={5} d={0.2} /></SkLine>;
}

/** design2 Land Insights row: tinted one-line button, icon 16, title 13 Bold, a short value 11 ExtraBold
 *  on the right ("2026-27", "4 owners", "Coming soon", "BASIC"), › 14; all in the row's colour */
function InsightRow({ icon: Icon, title, value, c, bg, loading, locked, onPress }: {
  icon: React.ComponentType<RowIconProps>; title: string; value?: string; c: string; bg: string; loading?: boolean;
  /** Needs a plan: a lock on the right in the row's colour, in place of the value (tap opens the plans) */
  locked?: boolean; onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={locked ? `${title}, locked` : value ? `${title}, ${value}` : title}
      style={({ pressed }) => [s.bar, { backgroundColor: bg }, pressed && { opacity: 0.85 }]}>
      <Icon size={16} color={c} strokeWidth={2} />
      <Text style={[s.barText, { color: c }]} numberOfLines={1}>{title}</Text>
      {/* userflow: a 52×10 bar in the row colour at 20% while the value loads */}
      {locked ? <Lock size={14} color={c} strokeWidth={2.4} />
        : loading ? <View style={[s.rowSkel, { backgroundColor: c }]} />
        : !!value && <Text style={[s.rowValue, { color: c }]} numberOfLines={1}>{value}</Text>}
      <ChevronRight size={14} color={c} strokeWidth={2.4} />
    </Pressable>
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

  // The KML on screen now: the delayed plot lookup below is dropped if it was removed or replaced meanwhile
  const kmlRef = useRef(kml);
  useEffect(() => { kmlRef.current = kml; }, [kml]);

  const upload = async () => {
    setKmlError(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.google-earth.kml+xml', 'text/xml', 'application/xml', '*/*'], copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const text = await new File(asset.uri).text();
      const { features } = parseKml(text);
      if (!features.length) { setKmlError('No points or polygons found in this KML'); return; }
      if (!features.every(inDegrees)) { setKmlError("This KML doesn't use latitude/longitude"); return; }
      if (area) onClearArea();
      const loaded = { name: asset.name, features };
      setKml(loaded);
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
      setTimeout(() => {
        parcelAtLngLat(centerOf(all)).then((p) => {
          if (kmlRef.current !== loaded) return;
          setKmlInfo(p?.gut ? parcelInfo(p) : null);
        }).catch(() => {});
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
          <Path d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" stroke="#004aad" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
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
  // Sanctioned layouts on the map: the pill under the search bar (design)
  layPillWrap: { position: 'absolute', left: 64, right: 64, alignItems: 'center', zIndex: 31, elevation: 20 },
  layPill: {
    flexDirection: 'row', alignItems: 'center', gap: 8, height: 32, paddingLeft: 12, paddingRight: 6, borderRadius: 16,
    backgroundColor: '#fff', boxShadow: '0px 4px 12px rgba(20,24,40,0.2)', maxWidth: '100%',
  },
  layPillDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#16a34a' },
  layPillText: { flexShrink: 1, fontSize: 12, fontFamily: fonts.bold, color: '#15803d' },
  layPillBack: { height: 24, paddingHorizontal: 8, borderRadius: 12, backgroundColor: '#eef3fb', justifyContent: 'center' },
  layPillBackText: { fontSize: 12, fontFamily: fonts.bold, color: '#004aad' },
  layPillClear: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  tickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  tickMark: { fontSize: 12, color: '#22c55e', fontFamily: fonts.regular },
  gateBtn: { overflow: 'hidden', height: 44, borderRadius: 12, paddingHorizontal: 24, justifyContent: 'center', backgroundColor: '#004aad' },
  gateBtnText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  remove: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  // design2: 12px all round, divider below
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12,
    borderBottomWidth: 1, borderBottomColor: '#eef0f3', backgroundColor: '#fff',
  },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  iconBtnOn: { backgroundColor: '#eef3fb', borderColor: '#cfdcf0' },
  shareOpen: { backgroundColor: '#eef3fb', borderColor: '#cfdcf0' },
  // design share buttons: 3 in a row, 6 apart, 44 tall, radius 12, 1 px #cfdcf0, 12 Bold blue
  shareBar: { flexDirection: 'row', gap: 6 },
  shareItem: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shareItemText: { fontSize: 12, fontFamily: fonts.bold, color: '#004aad' },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  auth: { borderWidth: 1, borderColor: '#cfdcf0', borderRadius: 16, padding: 14, gap: 12, overflow: 'hidden' },
  authTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  authIcon: { width: 44, height: 44, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  authTitle: { fontSize: 14, lineHeight: 19, fontFamily: fonts.bold, color: '#111827' },
  authLabel: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7280', marginBottom: 1 },
  authLayers: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  headTitle: { color: '#14181f', fontSize: 17, fontFamily: fonts.extrabold },
  gate: { alignItems: 'center', gap: 16, paddingVertical: 32, paddingHorizontal: 16 },
  gateIcon: { width: 64, height: 64, borderRadius: 16, backgroundColor: '#eef3fb', alignItems: 'center', justifyContent: 'center' },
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
  // design2: padding 2 12 8, gap 8, divider under it
  plotHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 2, paddingBottom: 8 },
  // design: header, then the name bar / share buttons (0 12 10), one divider under them all
  plotHeadWrap: { borderBottomWidth: 1, borderBottomColor: '#eef0f3', backgroundColor: '#fff' },
  headBars: { paddingHorizontal: 12, paddingBottom: 10 },
  // design: the body behind the cards (grey-blue while a popup is open) and the cards' stack that steps back
  body: { flexGrow: 1, flexShrink: 1, overflow: 'hidden' },
  stackMove: { flexGrow: 1, flexShrink: 1, transformOrigin: 'top' },
  stack: { flexGrow: 1, flexShrink: 1, overflow: 'hidden', backgroundColor: '#fff' },
  plotTitle: { fontSize: 17, fontFamily: fonts.extrabold, color: '#14181f' },
  plotSub: { fontSize: 12, fontFamily: fonts.medium, color: '#6b7380' },
  iconBtnBig: { width: 36, height: 36, borderRadius: 10 },
  plotClose: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f3f6' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10 },
  barDot: { width: 8, height: 8, borderRadius: 4 },
  barText: { flex: 1, minWidth: 0, fontSize: 13, fontFamily: fonts.bold },
  rowValue: { flexShrink: 0, fontSize: 11, fontFamily: fonts.extrabold },
  rowSkel: { width: 52, height: 10, borderRadius: 5, opacity: 0.2 },
  // Popup summary (userflow): 17 ExtraBold value + 12 grey note, a #f1f3f6 divider under it, 12 apart
  // Over the Land Insights sheet (zIndex 60, elevation 20)
  popLayer: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 61, elevation: 21 },
  popHead: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  // Ready Reckoner's line: value + note as one wrapping group, so a spinner can sit at the end of the row
  popHeadMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 },
  popHeadSpin: { alignSelf: 'center' },
  dim: { opacity: 0.45 },
  popHeadValue: { fontSize: 17, fontFamily: fonts.extrabold, color: '#14181f' },
  popHeadSub: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
  // design secPop header value: "3 layouts" / "2 found" / "₹98.7 L" 19/26 ExtraBold, then "within 1 km" 12 SemiBold #4a5260
  secValue: { fontSize: 19, lineHeight: 26, fontFamily: fonts.extrabold, color: '#14181f' },
  secValueSub: { fontSize: 12, fontFamily: fonts.semibold, color: '#4a5260' },
  // design secPop "build": the note in a white card, 1 px #e3e8ef, radius 12, padding 14 / 12, 13/19 SemiBold
  buildNote: {
    fontSize: 13, lineHeight: 19, fontFamily: fonts.semibold, color: '#14181f', backgroundColor: '#fff',
    borderWidth: 1, borderColor: '#e3e8ef', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 12, overflow: 'hidden',
  },
  popBody: { borderTopWidth: 1, borderTopColor: '#f1f3f6', paddingTop: 12 },
  // The summary line's loading bars (design: 23 tall, then the divider 12 below)
  popSkel: { marginBottom: 12 },
  popNote: { fontSize: 13, fontFamily: fonts.regular, color: '#4a5260' },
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
  // design name bar: input 44 (radius 12, 1.5 blue border), Save 44 blue, Cancel as grey text; 8 apart
  nameBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameInput: {
    flex: 1, minWidth: 0, height: 44, paddingVertical: 0, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1.5, borderColor: D_BLUE,
    backgroundColor: '#fff', fontSize: 14, color: '#14181f', fontFamily: fonts.regular,
  },
  nameSave: { height: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: D_BLUE, alignItems: 'center', justifyContent: 'center' },
  nameSaveText: { fontSize: 13, fontFamily: fonts.bold, color: '#fff' },
  nameCancel: { height: 44, paddingHorizontal: 6, justifyContent: 'center' },
  nameCancelText: { fontSize: 13, fontFamily: fonts.bold, color: '#6b7380' },
});
