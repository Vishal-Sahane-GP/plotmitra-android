import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { booleanPointInPolygon, point as turfPoint, pointOnFeature, polygon as turfPolygon } from '@turf/turf';
import { useAuth } from '@/auth/AuthContext';
import { events, type CheckArea, type PlanPick } from '@/lib/events';
import { useToast } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { saveUserLocation } from '@/lib/userLocation';
import { analytics } from '@/lib/analytics';
import { isActivePro } from '@/lib/plans';
import { takeRestoredSheets, updateSession } from '@/lib/session';
import type { Bookmark } from '@/lib/bookmarks';
import { PlotMap } from '@/map/PlotMap';
import { useMapState, type Tool } from '@/map/MapContext';
import { PlacesSearch, type GutResult } from '@/features/search/PlacesSearch';
import { MapControls } from '@/features/map/MapControls';
import { NavBar, NAV_H, type NavTab } from '@/features/map/NavBar';
import { MeasureTool } from '@/features/tools/MeasureTool';
import { SlopeTool } from '@/features/tools/SlopeTool';
import { SatelliteTool } from '@/features/tools/SatelliteTool';
import { CompareSlider } from '@/features/tools/CompareSlider';
import { Legend } from '@/features/tools/Legend';
import { DownloadPanel } from '@/features/download/DownloadPanel';
import { LandInsightsSheet } from '@/features/insights/LandInsightsSheet';
import { SavedPlotsPage } from '@/features/saved/SavedPlotsPage';
import { MapLayersSheet } from '@/features/layers/MapLayersSheet';
import { AccountPage } from '@/features/account/AccountPage';
import { ChatSheet } from '@/features/chat/ChatSheet';
import { PaymentModal } from '@/features/payment/PaymentModal';
import { FeedbackModal, FeedbackPrompt } from '@/features/feedback/Feedback';
import { MapGuide } from '@/features/guide/MapGuide';
import { ReportStatusCard } from '@/features/plot/ReportStatusCard';
import { useReportJob } from '@/features/plot/reportJob';
import { PEEK_GAP, PlotPeekCard } from '@/features/plot/PlotPeekCard';
import { TermsConsentCard } from '@/features/consent/TermsConsentCard';
import { acceptConsent, flushConsent, getConsent } from '@/lib/consentApi';

// Room kept around the plot dot when the map slides it clear of the search bar / plot card / sheet
const DOT_MARGIN = 40;
// A searched gut: zoom for a normal plot; a plot wider than this (degrees, ~400 m) is fitted on screen instead
const GUT_ZOOM = 17.4;
const BIG_PLOT_DEG = 0.004;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const { isLoggedIn, showWelcome, user } = useAuth();
  const m = useMapState();
  const navH = NAV_H + insets.bottom;

  // "Zoom in to explore" guide only for logged-out users; logged in → straight to the map
  const [guide, setGuide] = useState(() => !isLoggedIn);
  const blurTarget = useRef<ComponentRef<typeof View> | null>(null);
  // Sheets that were open when the user left (< 30 min ago, logged in) come back; see lib/session
  const [initialSheets] = useState(() => (isLoggedIn ? takeRestoredSheets() : null));
  const [dpSheet, setDpSheet] = useState(!!initialSheets?.dpSheet);
  const [account, setAccount] = useState(!!initialSheets?.account);
  const [saved, setSaved] = useState(!!initialSheets?.saved);
  const [chat, setChat] = useState(false);
  const [pdf, setPdf] = useState(!!initialSheets?.pdf);
  const [legend, setLegend] = useState(!!initialSheets?.legend);
  // Base map menu (MapControls): only so Compare can hide its hint while the menu is open
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [payment, setPayment] = useState(false);
  const [paymentPick, setPaymentPick] = useState<PlanPick>('pro');
  const [showUser, setShowUser] = useState(false);
  // Search results showing below the search bar (the zoom +/- box hides meanwhile)
  const [searchDrop, setSearchDrop] = useState(false);

  // Logged out / session ended → back to the welcome screen (as the web app does).
  // The sheets close in the same render (no extra render from an effect)…
  const [wasWelcome, setWasWelcome] = useState(false);   // false: also runs on the first render, as the effect did
  if (showWelcome !== wasWelcome) {
    setWasWelcome(showWelcome);
    if (showWelcome) { setAccount(false); setSaved(false); setPdf(false); setChat(false); setDpSheet(false); }
  }
  // …and the map and the route change after it
  useEffect(() => {
    if (!showWelcome) return;
    m.setSelectedParcel(null); m.setTool('none');
    router.replace('/welcome');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showWelcome]);

  // Remember which sheets are open, so they come back if Android kills the app in the background
  useEffect(() => {
    if (isLoggedIn) updateSession({ sheets: { pdf, dpSheet, account, saved, legend } });
  }, [isLoggedIn, pdf, dpSheet, account, saved, legend]);

  // ── Global requests from any panel ───────────────────────────────────────
  const openLogin = useCallback(() => router.push('/login'), []);
  // Profile button while logged out: the Account page opens once login finishes
  const openLoginForAccount = useCallback(() => router.push('/login?next=account'), []);
  useEffect(() => events.openLogin.on(openLogin), [openLogin]);
  useEffect(() => events.openPayment.on((pick) => {
    if (!isLoggedIn) { openLogin(); return; }
    setPaymentPick(pick || 'pro');
    setPayment(true);
  }), [isLoggedIn, openLogin]);

  // Pro users start with the restriction overlays switched on (plotmitrafront dp.jsx, after /auth/me).
  // Not Maharashtra Authorities: it stays off until the user switches it on in Map layers (user's choice, 2026-12-15).
  // Not reported to analytics: the user didn't tap these.
  // Only an active Pro plan: an expired one doesn't switch them on (user's choice, 2026-12-24)
  const isProUser = isActivePro(user);
  useEffect(() => {
    if (!isProUser) return;
    (['redlineBlueline', 'congestedArea', 'hillStation', 'todZones', 'riverMh', 'waterbody'] as const).forEach((k) => m.setLayer(k, true, false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProUser]);

  // Save the user's location once per app open / login (web: LocationPrompt.jsx).
  // Waits for the map guide to close, so the permission dialog doesn't pop up over it.
  const locationSaved = useRef(false);
  useEffect(() => {
    if (!isLoggedIn) { locationSaved.current = false; return; }
    if (guide || locationSaved.current) return;
    locationSaved.current = true;
    saveUserLocation();
  }, [isLoggedIn, guide]);

  // Zooming into plot level while logged out asks for login (once per crossing)
  const askedAtZoom = useRef(false);
  useEffect(() => {
    if (!m.atPlotZoom) { askedAtZoom.current = false; return; }
    if (isLoggedIn || guide || askedAtZoom.current) return;
    askedAtZoom.current = true;
    const t = setTimeout(openLogin, 500);
    return () => clearTimeout(t);
  }, [m.atPlotZoom, isLoggedIn, guide, openLogin]);

  /** closeAllPanels() in dp.jsx */
  const closeAll = useCallback(() => {
    m.setSelectedParcel(null);
    m.setTool('none');
    setLegend(false);
  }, [m]);

  // A tapped plot shows the plot card above the nav bar (design "User flow design request1"); Land Insights
  // opens from its "Insights ›" button (user's choice, 2026-12-11). A gut from search does the same (openGut);
  // a bookmark still opens Land Insights straight away (selectBookmark). (Same render as the tap, no extra render.)
  // Plot card: logged in, a plot with a gut, nothing else open over the map
  const downloadOpen = m.tool === 'download';
  const peekAllowed = isLoggedIn && !pdf && !chat && !dpSheet && !account && !saved && !guide && m.tool === 'none';
  // Design: the report card takes the plot card's place while it shows; the plot card comes back after
  const reportIdle = useReportJob().status === 'idle';
  const peekOpen = peekAllowed && !!m.selectedParcel?.gut && reportIdle;
  const [lastParcel, setLastParcel] = useState<typeof m.selectedParcel>(null);
  // A tap on empty map (no gut) while the plot card shows: closes the card (the effect below unselects)
  const [dropParcel, setDropParcel] = useState<typeof m.selectedParcel>(null);
  // A tap with no gut under it while Land Insights is closed: no sheet, a hint instead (effect below)
  const [noGutTap, setNoGutTap] = useState<typeof m.selectedParcel>(null);
  if (m.selectedParcel !== lastParcel) {
    setLastParcel(m.selectedParcel);
    if (m.selectedParcel && !m.selectedParcel.gut && lastParcel?.gut && peekAllowed) {
      setDropParcel(m.selectedParcel);
    } else if (m.selectedParcel && !chat) {
      setDpSheet(false); setLegend(false);
      // A tap with no gut under it (logged in or out): Land Insights no longer opens for that point, a hint shows
      // and the point is unselected (user's choice, 2026-12-23). With Land Insights already open it stays as before.
      // Logged out on a plot: login (effect below).
      if (!m.selectedParcel.gut && !pdf) setNoGutTap(m.selectedParcel);
    }
  }
  // Logged out, a plot tapped: the login popup opens (design); after login the plot card shows for it
  useEffect(() => {
    if (!isLoggedIn && m.selectedParcel?.gut && !chat) openLogin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.selectedParcel]);
  const { setSelectedParcel } = m;
  useEffect(() => {
    if (dropParcel && m.selectedParcel === dropParcel) setSelectedParcel(null);
  }, [dropParcel, m.selectedParcel, setSelectedParcel]);

  const [peekH, setPeekH] = useState(0);
  const peekBottom = navH + PEEK_GAP;
  const openInsights = useCallback(() => { setLegend(false); setPdf(true); }, []);
  // Plot card's authority chip (design openGovMap): Land Insights with "Who governs this land?" open on top
  const [govOpen, setGovOpen] = useState(false);
  const openGoverns = useCallback(() => { openInsights(); setGovOpen(true); }, [openInsights]);

  // Land Insights "Check any land" (design2): Tap a plot closes the sheet with a hint; Draw an area opens
  // the Measure tool in Area mode, whose "Check this area" reopens Land Insights for the shape
  // Toast just above whatever is at the bottom (design toastBottom): the plot card, the report card,
  // the Satellite card, else the nav bar (design 90 = 32 above the nav bar)
  const toastBottom = peekOpen && peekH ? peekBottom + peekH + 12
    : !reportIdle && !pdf ? navH + 10 + 170
      : m.tool === 'satellite' ? insets.bottom + 190
        : navH + 32;
  const toast = useToast(toastBottom);
  useEffect(() => {
    if (!noGutTap || m.selectedParcel !== noGutTap) return;
    setSelectedParcel(null);
    toast.show('Tap on a plot to see its details');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noGutTap, m.selectedParcel]);
  const [checkArea, setCheckArea] = useState<CheckArea | null>(null);
  // The area belongs to this opening of the sheet: cleared when it closes (same render, no effect)
  const [wasPdf, setWasPdf] = useState(pdf);
  if (pdf !== wasPdf) { setWasPdf(pdf); if (!pdf) setCheckArea(null); }
  const pickPlotForInsights = () => { setPdf(false); toast.show('Tap a plot on the map'); };
  const drawAreaForInsights = () => {
    setPdf(false); setLegend(false); m.setSelectedParcel(null);
    events.measureForInsights.emit();
    m.setTool('measure');
  };
  // "Check this land" (Measure): the Land Insights page of the Gut that covers most of the drawn area,
  // the same page as tapping that Gut. Points spread over the area tell which Gut each part is in.
  useEffect(() => events.checkArea.on(async (area) => {
    m.setTool('none'); m.setSelectedParcel(null); setLegend(false);
    const shape = turfPolygon([[...area.pts, area.pts[0]]]);
    const lngs = area.pts.map((p) => p[0]);
    const lats = area.pts.map((p) => p[1]);
    const w = Math.min(...lngs), e = Math.max(...lngs), s = Math.min(...lats), n = Math.max(...lats);
    // A 7 × 7 grid over the area (only the points inside it), plus one point always inside the shape
    const GRID = 7;
    const samples: [number, number][] = [pointOnFeature(shape).geometry.coordinates as [number, number]];
    for (let i = 0; i < GRID; i++) {
      for (let j = 0; j < GRID; j++) {
        const c: [number, number] = [w + ((i + 0.5) / GRID) * (e - w), s + ((j + 0.5) / GRID) * (n - s)];
        if (booleanPointInPolygon(turfPoint(c), shape)) samples.push(c);
      }
    }
    // How many points fall in each Gut (same gut number in another village = another Gut)
    const hits = new Map<string, { count: number; at: [number, number] }>();
    await Promise.all(samples.map(async (c) => {
      const px = await m.project(c);
      const f = px ? ((await m.queryAt(px, ['all_features_fill'])) ?? [])[0] : null;
      const p = f?.properties as Record<string, unknown> | undefined;
      if (!p?.guts) return;
      const key = [p.districts, p.talukas, p.villages, p.guts].join('|');
      const h = hits.get(key);
      if (h) h.count++;
      else hits.set(key, { count: 1, at: c });
    }));
    // The Gut with the most points = the biggest share of the area; looked up exactly as a tap does
    const best = [...hits.values()].sort((a, b) => b.count - a.count)[0];
    const bestPx = best ? await m.project(best.at) : null;
    const parcel = best && bestPx ? await m.parcelAt(bestPx, best.at) : null;
    if (!parcel?.gut) { toast.show('No plot found in this area'); return; }
    m.setSelectedParcel(parcel);
    setPdf(true);
    if (hits.size > 1) toast.show(`This area covers ${hits.size} plots · showing Gut ${parcel.gut}`, 3000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  // Login finished (design): "Logged in as +91 …", then the Account page when login came from the profile button
  useEffect(() => events.loggedIn.on(({ mobile, account: toAccount }) => {
    toast.show(`Logged in as +91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`);
    if (toAccount) {
      setPdf(false); setSaved(false); setChat(false); setDpSheet(false);
      closeAll();
      setAccount(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  // ✕ or a swipe down on the plot card
  const closePeek = useCallback(() => setSelectedParcel(null), [setSelectedParcel]);

  // A plot low on the screen would sit under the plot card or the Land Insights sheet: once that has its
  // height, the map slides so the dot sits in the clear area above it. Only right after the plot was picked
  // or Insights opened (the sheet grows as its data loads), so it never fights the user's own panning.
  const [insightsH, setInsightsH] = useState(0);
  const [screenH, setScreenH] = useState(0);
  const pickedAt = useRef(0);
  useEffect(() => { pickedAt.current = Date.now(); }, [m.selectedParcel, pdf]);
  const coverH = pdf ? insightsH : peekOpen && peekH ? peekBottom + peekH : 0;
  // Runs once the height has settled (150 ms without a change), not on every step as it grows.
  // Map calls go through the safe m.project / m.unproject (null when the map is not ready).
  useEffect(() => {
    const p = m.selectedParcel;
    if (!p || !coverH || !screenH) return;
    let stale = false;
    const timer = setTimeout(async () => {
      if (Date.now() - pickedAt.current > 3000) return;
      const pt = await m.project([p.coordinates.lng, p.coordinates.lat]);
      if (!pt || stale) return;
      const top = insets.top + 12 + 56 + DOT_MARGIN; // clear of the search bar
      const bottom = screenH - coverH - DOT_MARGIN;
      if (bottom <= top || (pt[1] >= top && pt[1] <= bottom)) return;
      const target = (top + bottom) / 2;
      const center = await m.unproject([pt[0], pt[1] - target + screenH / 2]);
      if (!center || stale || !m.isMapReady()) return;
      m.cameraRef.current?.easeTo({ center: [center[0], center[1]], duration: 450 });
    }, 150);
    return () => { stale = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.selectedParcel, coverH, screenH]);

  // Sheets over the map stop plot taps (the Land Insights sheet allows them once a plot is selected)
  // (Tools that take taps — measure, slope, draw, download-from-map — claim them via claimPress first.)
  const { setBlockParcelTap } = m;
  useEffect(() => {
    // Legend open: a map tap only closes it (design), it doesn't pick a plot
    setBlockParcelTap(dpSheet || account || legend || (pdf && !m.selectedParcel) || m.tool === 'download');
  }, [dpSheet, account, legend, pdf, m.selectedParcel, m.tool, setBlockParcelTap]);
  useEffect(() => events.mapTap.on(() => setLegend(false)), []);

  // Any sheet opening closes the keyboard, so it never sits under or beside a sheet
  useEffect(() => {
    if (pdf || dpSheet || account || saved || legend || downloadOpen) Keyboard.dismiss();
  }, [pdf, dpSheet, account, saved, legend, downloadOpen]);

  const toggleTool = (t: Tool) => {
    if (m.tool === t) { m.setTool('none'); return; }
    setPdf(false); setDpSheet(false);
    // Measure keeps the selected plot's boundary for "Use this plot's boundary" (the selection is cleared next)
    if (t === 'measure' && m.selectedShape?.ring) {
      events.measurePlot.emit({ ring: m.selectedShape.ring, label: m.selectedParcel?.gut ? `Gut ${m.selectedParcel.gut}` : 'this plot' });
    }
    m.setSelectedParcel(null);
    setLegend(false);
    m.setTool(t);
  };

  const onTab = (tab: NavTab) => {
    if (tab === 'rasters') {
      if (downloadOpen) return;
      setPdf(false); closeAll();
      setDpSheet((v) => !v);
    } else if (tab === 'download') {
      setPdf(false); setDpSheet(false);
      toggleTool('download');
    } else if (tab === 'slope') {
      // Same as the old Elevation profile map button
      toggleTool('slope');
    } else if (tab === 'pdf') {
      if (downloadOpen) return;
      setDpSheet(false); closeAll();
      setPdf(true);
    }
  };

  // Same as the old Satellite nav tab (the button now sits with the map buttons)
  // Over the Download panel too: Download closes and Satellite opens (design onSatBtn: closeAll); files that are
  // still generating go on in the background
  const openSatellite = () => {
    setPdf(false); setDpSheet(false);
    toggleTool('satellite');
  };

  const onPremium = () => {
    if (downloadOpen) return;
    if (!isLoggedIn) { openLogin(); return; }
    setAccount(false);
    setPaymentPick('pro');
    setPayment(true);
  };

  const openChat = () => {
    setDpSheet(false); setPdf(false); setSaved(false);
    closeAll();
    setChat(true);
  };

  const toggleAccount = () => {
    if (!isLoggedIn) { openLoginForAccount(); return; }
    if (account) { setAccount(false); return; }
    setPdf(false); setSaved(false); setChat(false); setDpSheet(false);
    closeAll();
    setAccount(true);
  };

  /** Bookmark button on the map (web version1: My Bookmarks sheet) → Saved plots page */
  const openBookmarks = () => {
    setPdf(false); setChat(false); setDpSheet(false); setAccount(false);
    closeAll();
    setSaved(true);
  };

  const selectBookmark = (b: Bookmark) => {
    if (b.lng == null || b.lat == null) return;
    m.flyTo([b.lng, b.lat], b.zoom || 16, 1500);
    m.setSelectedParcel({
      gut: b.gut, village: b.village, taluka: b.taluka, district: b.district,
      villageEn: b.village_en || b.village, talukaEn: b.taluka_en || b.taluka, districtEn: b.district_en || b.district,
      coordinates: { lng: b.lng, lat: b.lat },
    });
    setSaved(false); setAccount(false);
    // As before the plot card: a bookmark opens Land Insights straight away
    if (!chat) setPdf(true);
  };

  // Gut picked in the search: close the open tool and the village card, fly to the gut, then select the plot
  // under its point with the same lookup as a tap (parcelAt), which shows the plot card for it.
  // Its tiles may still be loading when the camera arrives: tried for ~5 s. A map tap, a newer gut, leaving the
  // map screen or the app going to the background (the native map may be rebuilt) cancels.
  const gutReq = useRef(0);
  useEffect(() => {
    const req = gutReq;
    const off = events.mapTap.on(() => { req.current++; });
    return () => { off(); req.current++; };
  }, []);
  useEffect(() => { if (!m.mapReady) gutReq.current++; }, [m.mapReady]);
  // "Finding Gut 260…" under the search bar while a searched gut is being found (it can take a few seconds)
  const [finding, setFinding] = useState<{ id: number; text: string } | null>(null);
  const openGut = useCallback(async (g: GutResult): Promise<boolean | null> => {
    const id = ++gutReq.current;
    setFinding({ id, text: `Finding Gut ${g.gut}…` });
    try { return await findGut(g, id); } finally { setFinding((f) => (f?.id === id ? null : f)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m]);
  // Gut search: a "gut_search" event, as the web app (dp.jsx handleGutSelect, user's choice 2026-12-23): sent once when
  // the lookup ends, never for a cancelled one. Found: the plot; not found: the searched gut and its point (no names)
  const trackGut = (g: GutResult, parcel: typeof m.selectedParcel) =>
    analytics.trackPlot('gut_search', parcel ?? { gut: g.gut, coordinates: { lng: g.lng, lat: g.lat } },
      { found: !!parcel }, m.getZoom());
  const findGut = async (g: GutResult, id: number): Promise<boolean | null> => {
    m.setTool('none'); setLegend(false); setDpSheet(false);
    if (m.searchMarker && !m.searchMarker.pin) m.setSearchMarker(null);
    const lngLat: [number, number] = [g.lng, g.lat];
    const big = !!g.bounds && (g.bounds[1][0] - g.bounds[0][0] > BIG_PLOT_DEG || g.bounds[1][1] - g.bounds[0][1] > BIG_PLOT_DEG);
    if (big && g.bounds) m.fitBounds(g.bounds[0], g.bounds[1]);
    else m.flyTo(lngLat, GUT_ZOOM, 1500);
    await wait(big ? 1300 : 1600);
    // Every 0.5 s for ~5 s; while the map is not ready (just back from the background) it only waits
    const until = Date.now() + 5000;
    while (Date.now() < until) {
      if (id !== gutReq.current) return null;
      if (m.isMapReady()) {
        const point = await m.project(lngLat);
        const parcel = point ? await m.parcelAt(point, lngLat) : null;
        if (id !== gutReq.current) return null;
        // A searched gut shows the plot card, like a tap (user's choice, 2026-12-16); "Insights ›" opens Land Insights
        if (parcel?.gut) {
          setPdf(false); m.setSelectedParcel(parcel);
          trackGut(g, parcel);
          return true;
        }
      }
      await wait(500);
    }
    if (id !== gutReq.current) return null;
    trackGut(g, null);
    return false;
  };

  const activeTab: NavTab | null = pdf ? 'pdf' : dpSheet ? 'rasters' : downloadOpen ? 'download' : m.tool === 'slope' ? 'slope' : null;
  // plotmitrafront layout: search bar top-3 left-3 right-14 inside the safe area
  const searchTop = insets.top + 16; // design: 16 below the status bar

  // Terms acceptance (server: /users/consent). Logged-in users who never accepted get a card that
  // only Continue closes; new logins already accepted on the login screen.
  const [consent, setConsent] = useState({ open: false, marketing: false });
  const userMobile = isLoggedIn ? user?.mobile : undefined;
  useEffect(() => {
    if (!userMobile) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      // An acceptance from login / an earlier Continue that couldn't be sent goes now;
      // while it still can't be sent, don't ask again
      if (!(await flushConsent(userMobile))) return;
      try {
        const c = await getConsent();
        if (!alive || c.accepted) return;
        // A moment after the map is ready (behind the splash if that is still up)
        timer = setTimeout(() => { if (alive) setConsent({ open: true, marketing: !!c.marketing_opt_in }); }, 1000);
      } catch {
        // Server unreachable: ask on the next app open rather than block someone offline
      }
    })();
    return () => { alive = false; clearTimeout(timer); };
  }, [userMobile]);

  const acceptTerms = async (marketing: boolean) => {
    // Sent now, or kept on the phone and sent on the next app open; the card closes either way
    if (userMobile) await acceptConsent(userMobile, marketing);
    setConsent((c) => ({ ...c, open: false }));
  };

  return (
    <View style={s.root} onLayout={(e) => setScreenH(e.nativeEvent.layout.height)}>
      {/* Plain View, not expo-blur's BlurTargetView: on Android that wrapper stopped the compare slider's
          map copy from drawing (both sides looked the same). So the map guide blurs on iOS only (2026-12-11). */}
      <View ref={blurTarget} style={StyleSheet.absoluteFill}>
        {/* Plain View inside: BlurTargetView clips its children to their own boxes on Android, which cut
          off anything drawn outside them (the Premium button rising above the nav bar). A normal
          React Native View lets them draw outside, as before the blur was added. */}
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <PlotMap showUserLocation={showUser} />
          {/* The web app's page starts below the status bar, which sits on a white strip */}
          <View pointerEvents="none" style={[s.statusStrip, { height: insets.top }]} />
          <CompareSlider top={searchTop + 56} bottom={navH} showUserLocation={showUser} hideHint={legend || basemapOpen} />

          <View style={[s.search, { top: searchTop }]}>
            <PlacesSearch onMenu={toggleAccount} onGut={openGut}
              onSelect={(p) => {
                setDpSheet(false); m.goToPlace(p);
                if (!p.isCoordinate) toast.show(`Flying to ${p.name}`);
              }}
              // Design: tapping the box closes the open panels (tools stay, so a measurement isn't lost)
              onFocusBox={() => { setPdf(false); setDpSheet(false); setLegend(false); setSaved(false); }}
              // ✕ in the search bar also removes the searched place's card (not the Download panel's purple pin)
              onClear={() => { if (m.searchMarker && !m.searchMarker.pin) m.setSearchMarker(null); }}
              onDropChange={setSearchDrop}
              onToast={(msg) => toast.show(msg)} />
          </View>

          {finding && (
            <View pointerEvents="none" style={[s.findWrap, { top: searchTop + 56 }]}>
              <View style={s.findPill} accessibilityRole="progressbar" accessibilityLabel={finding.text}>
                <ActivityIndicator size="small" color="#fff" />
                <Text style={s.findText}>{finding.text}</Text>
              </View>
            </View>
          )}

          <MapControls top={insets.top} bottom={insets.bottom} hideZoom={searchDrop} onChat={openChat} onToolToggle={toggleTool} onSatellite={openSatellite}
            onLocated={() => setShowUser(true)} onBookmarks={openBookmarks} onBasemapOpen={setBasemapOpen} />

          {!guide && (
            <Pressable onPress={() => {
              // Over the Download panel too: Download closes, the legend opens (design toggleLegend: closeAll);
              // files still generating go on in the background
              const next = !legend; closeAll(); setLegend(next);
            }}
              style={({ pressed }) => [s.legendBtn, { bottom: insets.bottom + 64 }, legend && s.legendBtnOn, pressed && { transform: [{ scale: 0.95 }] }]}>
              <Text style={[s.legendText, legend && s.legendTextOn]}>Legend</Text>
            </Pressable>
          )}

          <Legend visible={legend} onClose={() => setLegend(false)} bottom={insets.bottom + 99} />
          <SatelliteTool />
          <MeasureTool />
          <SlopeTool />
          <DownloadPanel />

          <LandInsightsSheet visible={pdf} onClose={() => { setPdf(false); setGovOpen(false); m.setSelectedParcel(null); }} onHeight={setInsightsH}
            onCloseKeepPlot={() => { setPdf(false); setGovOpen(false); }}
            governsOpen={govOpen} onGovernsOpen={setGovOpen}
            area={checkArea} onPickPlot={pickPlotForInsights} onDrawArea={drawAreaForInsights} onClearArea={() => setCheckArea(null)} />
          {toast.node}

          {/* Tapped plot: Gut, place · area, PDF and "Insights ›" above the nav bar */}
          <PlotPeekCard visible={peekOpen} parcel={m.selectedParcel} bottom={peekBottom} onInsights={openInsights} onGoverns={openGoverns} onClose={closePeek} onHeight={setPeekH} />

          {!guide && <NavBar active={activeTab} onTab={onTab} onPremium={onPremium} bottomInset={insets.bottom} />}

          {/* "Map layers" (DP Layers tab); Show legend closes it and opens the Legend */}
          <MapLayersSheet visible={dpSheet} onClose={() => setDpSheet(false)} onShowLegend={() => { setDpSheet(false); setLegend(true); }} />
          <ChatSheet visible={chat} parcel={m.selectedParcel} onClose={() => { setChat(false); m.setSelectedParcel(null); }} />
          {/* ☰ → Account page; Account's Saved plots row and the map's bookmark button → Saved plots page (on top of Account) */}
          <AccountPage visible={account} savedOpen={saved} onClose={() => setAccount(false)} onOpenSaved={() => setSaved(true)} />
          <SavedPlotsPage visible={saved} onBack={() => setSaved(false)} onSelect={selectBookmark} />
        </View>
      </View>

      {/* Report progress / saved / failed, just above the nav bar (above the plot card while it shows) */}
      <ReportStatusCard bottom={peekOpen && peekH ? peekBottom + peekH + 10 : navH + 10} docked={pdf} />
      <FeedbackPrompt />
      <MapGuide visible={guide} onClose={() => setGuide(false)} blurTarget={blurTarget} />
      <PaymentModal visible={payment} initialPlan={paymentPick} onClose={() => setPayment(false)}
        onPaid={(name) => toast.show(`🎉 Payment successful! Welcome to ${name}!`)} />
      <FeedbackModal />
      {/* Topmost: one-time Terms acceptance for already-logged-in users */}
      <TermsConsentCard visible={consent.open} initialMarketing={consent.marketing} onAccept={acceptTerms} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#eef5fd' },
  statusStrip: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#fff', zIndex: 46, elevation: 1 },
  search: { position: 'absolute', left: 12, right: 56, zIndex: 45 },
  // "Finding Gut 260…": a dark pill under the search bar (like the map's other pills)
  findWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 44, elevation: 10 },
  findPill: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(20,24,31,0.82)',
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16,
  },
  findText: { fontSize: 12, color: '#fff', fontFamily: fonts.bold },
  legendBtn: {
    position: 'absolute', left: 8, zIndex: 40, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 6,
    // No border (user's choice, 2026-12-11)
    borderRadius: 12, elevation: 6,
    shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
  },
  legendText: { fontSize: 12, fontFamily: fonts.semibold, color: '#4a5260' },
  // While the Legend panel is open: solid blue with white text, like an active side-bar button
  legendBtnOn: { backgroundColor: '#0b4aa2' },
  legendTextOn: { color: '#fff' },
});
