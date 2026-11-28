import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthContext';
import { events } from '@/lib/events';
import { fonts } from '@/lib/fonts';
import type { Bookmark } from '@/lib/bookmarks';
import { PlotMap } from '@/map/PlotMap';
import { useMapState, type Tool } from '@/map/MapContext';
import { PlacesSearch } from '@/features/search/PlacesSearch';
import { MapControls } from '@/features/map/MapControls';
import { NavBar, NAV_H, type NavTab } from '@/features/map/NavBar';
import { DpLayersSheet } from '@/features/map/DpLayersSheet';
import { MeasureTool } from '@/features/tools/MeasureTool';
import { SlopeTool } from '@/features/tools/SlopeTool';
import { SatelliteTool } from '@/features/tools/SatelliteTool';
import { CompareSlider } from '@/features/tools/CompareSlider';
import { Legend } from '@/features/tools/Legend';
import { DownloadPanel } from '@/features/download/DownloadPanel';
import { PlotPeekCard } from '@/features/plot/PlotPeekCard';
import { PlotInsightsPage } from '@/features/plot/PlotInsightsPage';
import { ExportPlotSheet } from '@/features/plot/ExportPlotSheet';
import { LandInsightsSheet } from '@/features/insights/LandInsightsSheet';
import { AccountPage } from '@/features/account/AccountPage';
import { SavedPlotsPage } from '@/features/account/SavedPlotsPage';
import { ChatSheet } from '@/features/chat/ChatSheet';
import { PaymentModal } from '@/features/payment/PaymentModal';
import { FeedbackModal, FeedbackPrompt } from '@/features/feedback/Feedback';
import { MapGuide } from '@/features/guide/MapGuide';

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const { isLoggedIn, showWelcome } = useAuth();
  const m = useMapState();
  const navH = NAV_H + insets.bottom;

  const [guide, setGuide] = useState(true);
  const [dpSheet, setDpSheet] = useState(false);
  const [account, setAccount] = useState(false);
  const [saved, setSaved] = useState(false);
  const [chat, setChat] = useState(false);
  const [pdf, setPdf] = useState(false);
  const [peek, setPeek] = useState(false);
  const [insights, setInsights] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [legend, setLegend] = useState(false);
  const [payment, setPayment] = useState(false);
  const [showUser, setShowUser] = useState(false);

  // Logged out / session ended → back to the welcome screen (as the web app does)
  useEffect(() => {
    if (!showWelcome) return;
    setAccount(false); setSaved(false); setPdf(false); setChat(false); setDpSheet(false);
    m.setSelectedParcel(null); m.setTool('none');
    router.replace('/welcome');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showWelcome]);

  // ── Global requests from any panel ───────────────────────────────────────
  const openLogin = useCallback(() => router.push('/login'), []);
  useEffect(() => events.openLogin.on(openLogin), [openLogin]);
  useEffect(() => events.openPayment.on(() => (isLoggedIn ? setPayment(true) : openLogin())), [isLoggedIn, openLogin]);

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

  // A tapped plot shows the peek card (unless chat / insights / Land Insights is already following plots)
  useEffect(() => {
    if (m.selectedParcel) {
      if (chat || insights || pdf) return;
      setPeek(true);
    } else {
      setPeek(false); setInsights(false); setExportOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.selectedParcel]);

  // Any other panel or tool hides the peek card, Insights page and Export sheet
  useEffect(() => {
    if (dpSheet || account || pdf || chat || saved || m.tool !== 'none' || legend) {
      setPeek(false); setInsights(false); setExportOpen(false);
    }
  }, [dpSheet, account, pdf, chat, saved, m.tool, legend]);

  // Sheets over the map stop plot taps (the Land Insights sheet allows them once a plot is selected)
  // (Tools that take taps — measure, slope, draw, download-from-map — claim them via claimPress first.)
  useEffect(() => {
    m.blockParcelTap.current = dpSheet || account || (pdf && !m.selectedParcel) || m.tool === 'download';
  }, [dpSheet, account, pdf, m.selectedParcel, m.tool, m.blockParcelTap]);

  const downloadOpen = m.tool === 'download';

  const toggleTool = (t: Tool) => {
    if (m.tool === t) { m.setTool('none'); return; }
    setPdf(false); setDpSheet(false);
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
    } else if (tab === 'satellite') {
      if (downloadOpen) return;
      setPdf(false); setDpSheet(false);
      toggleTool('satellite');
    } else if (tab === 'pdf') {
      if (downloadOpen) return;
      setDpSheet(false); closeAll();
      setPdf(true);
    }
  };

  const onPremium = () => {
    if (downloadOpen) return;
    if (!isLoggedIn) { openLogin(); return; }
    setAccount(false);
    setPayment(true);
  };

  const openChat = () => {
    setDpSheet(false); setPdf(false); setSaved(false);
    closeAll();
    setChat(true);
  };

  const toggleAccount = () => {
    if (!isLoggedIn) { openLogin(); return; }
    if (account) { setAccount(false); return; }
    setPdf(false); setSaved(false); setChat(false); setDpSheet(false);
    closeAll();
    setAccount(true);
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
  };

  const activeTab: NavTab | null = pdf ? 'pdf' : dpSheet ? 'rasters' : downloadOpen ? 'download' : m.tool === 'satellite' ? 'satellite' : null;
  const searchTop = insets.top + 10;

  return (
    <View style={s.root}>
      <PlotMap showUserLocation={showUser} />
      <CompareSlider top={searchTop + 56} bottom={navH} />

      <View style={[s.search, { top: searchTop }]}>
        <PlacesSearch onMenu={toggleAccount} onSelect={(p) => { setDpSheet(false); m.goToPlace(p); }} />
      </View>

      <MapControls top={searchTop + 58} bottom={navH + 90} onChat={openChat} onToolToggle={toggleTool} onLocated={() => setShowUser(true)} />

      {!guide && (
        <Pressable onPress={() => { if (!downloadOpen) { const next = !legend; closeAll(); setLegend(next); } }}
          style={[s.legendBtn, { bottom: navH + 10 }]}>
          <Text style={s.legendText}>Legend</Text>
        </Pressable>
      )}

      <Legend visible={legend} onClose={() => setLegend(false)} bottom={navH + 56} />
      <SatelliteTool bottom={navH} />
      <MeasureTool bottom={navH} />
      <SlopeTool bottom={navH} />
      <DownloadPanel bottom={navH} />

      <PlotPeekCard visible={peek} parcel={m.selectedParcel} bottom={navH}
        onViewInsights={() => { setPeek(false); setInsights(true); }}
        onExport={() => setExportOpen(true)}
        onClose={() => { setPeek(false); m.setSelectedParcel(null); }} />
      <PlotInsightsPage visible={insights} parcel={m.selectedParcel} bottom={navH}
        onBack={() => { setInsights(false); setPeek(true); }}
        onExport={() => setExportOpen(true)} />
      <ExportPlotSheet visible={exportOpen} parcel={m.selectedParcel} bottom={navH} onClose={() => setExportOpen(false)} />
      <LandInsightsSheet visible={pdf} bottom={navH} onClose={() => { setPdf(false); m.setSelectedParcel(null); }} />

      {!guide && <NavBar active={activeTab} onTab={onTab} onPremium={onPremium} bottomInset={insets.bottom} />}

      <DpLayersSheet visible={dpSheet} onClose={() => setDpSheet(false)} />
      <ChatSheet visible={chat} parcel={m.selectedParcel} onClose={() => { setChat(false); m.setSelectedParcel(null); }} />
      <AccountPage visible={account} savedOpen={saved} onClose={() => setAccount(false)} onOpenSaved={() => setSaved(true)} />
      <SavedPlotsPage visible={saved} onBack={() => setSaved(false)} onSelect={selectBookmark} />

      <FeedbackPrompt bottom={navH} />
      <MapGuide visible={guide} onClose={() => setGuide(false)} />
      <PaymentModal visible={payment} onClose={() => setPayment(false)} />
      <FeedbackModal />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#eef5fd' },
  search: { position: 'absolute', left: 12, right: 12, zIndex: 45 },
  legendBtn: {
    position: 'absolute', left: 8, zIndex: 40, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 12, borderWidth: 1, borderColor: '#e5e7eb', elevation: 6,
  },
  legendText: { fontSize: 12, fontFamily: fonts.semibold, color: '#374151' },
});
