import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// ChevronDown is only used by the "Select Dropdown" mode (off): add it back here when turning it on
import { ChevronLeft, ChevronRight, MapPin, MousePointer2, MousePointerClick, X } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { Handle, Sheet } from '@/components/ui';
import { LoginGate } from '@/features/insights/LandInsightsSheet';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { errorCode } from '@/lib/planRequest';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
import { downloadPlotFile, FILE_TYPES, type FileKind } from '@/features/plot/usePlotDownload';

const BLUE = '#0b4aa2';
const MUTED = '#6b7380';

const LOOKUP = 'https://plotmitra.geopulsea.com/api/api/features/lookup';
type Plot = { district: string; taluka: string; village: string; gut: string };

const lookup = async (q: Record<string, string>) => {
  const res = await fetch(`${LOOKUP}?${new URLSearchParams(q)}`);
  return res.json();
};

/** Center of a (Multi)Polygon's bounding box */
function bboxCenter(geometry: any): [number, number] | null {
  const flat: number[] = (geometry?.coordinates ?? []).flat(4);
  if (flat.length < 2) return null;
  const lngs = flat.filter((_, i) => i % 2 === 0);
  const lats = flat.filter((_, i) => i % 2 === 1);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

/** Mobile panel of the web app: covers the nav bar from the bottom of the screen (fixed bottom-0, max 85% high) */
export function DownloadPanel() {
  const m = useMapState();
  const insets = useSafeAreaInsets();
  const { isLoggedIn } = useAuth();
  const open = m.tool === 'download';
  const [mode, setMode] = useState<'map' | 'dropdown'>('map');
  const [step, setStep] = useState<1 | 2>(1);
  const [plot, setPlot] = useState<Plot>({ district: '', taluka: '', village: '', gut: '' });
  // "Select Dropdown" mode is turned off (user's choice, 2026-12-01); its code is kept below in comments.
  // const [lists, setLists] = useState<{ districts: string[]; talukas: string[]; villages: string[]; guts: string[] }>(
  //   { districts: [], talukas: [], villages: [], guts: [] });
  // const [loadingList, setLoadingList] = useState<string | null>(null);
  const [proceeding, setProceeding] = useState(false);
  const [files, setFiles] = useState<FileKind[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A map tap that found no plot (zoomed out too far, or outside the plot boundaries)
  const [missed, setMissed] = useState(false);
  // Panel height, to place the map label just above it
  const [sheetH, setSheetH] = useState(0);

  // The panel's own state back to the start
  const resetPanel = () => {
    setStep(1); setMode('map'); setPlot({ district: '', taluka: '', village: '', gut: '' });
    // setLists((l) => ({ ...l, talukas: [], villages: [], guts: [] }));   // "Select Dropdown" (off)
    setFiles([]); setError(null); setProceeding(false); setDownloading(false); setMissed(false);
  };
  // The map: remove the selected plot's highlight and the search marker
  const clearMap = () => {
    m.setSearchMarker(null);
    m.setHighlightPlot(null);
  };
  // Back button: both
  const reset = () => { resetPanel(); clearMap(); };

  // On close, reset the panel in the same render (no extra render from an effect)
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) resetPanel();
  }
  // On close, clear the map (it belongs to the map screen, so it stays in an effect)
  useEffect(() => {
    if (!open) clearMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Select from map: a tap picks the plot (blue outline + dot on the map, "… selected" in the panel);
  // "Proceed to Export" then opens step 2. Another tap picks another plot. (PlotMitra Prototype v2)
  useEffect(() => {
    if (!open || mode !== 'map' || !isLoggedIn || step !== 1) return;
    return m.claimPress(async ({ point, lngLat }) => {
      const feats = await m.queryAt(point, ['all_features_fill']);
      const f = feats?.[0];
      if (!f) { setMissed(true); return; }
      const p = f.properties as Record<string, unknown>;
      const sel = { district: String(p.districts ?? '').trim(), taluka: String(p.talukas ?? '').trim(),
        village: String(p.villages ?? '').trim(), gut: String(p.guts ?? '').trim() };
      if (!sel.district || !sel.taluka || !sel.village || !sel.gut) { setMissed(true); return; }
      setMissed(false); setPlot(sel); setFiles([]);
      const c = bboxCenter(f.geometry) ?? lngLat;
      m.flyTo(c, 16, 1200);
      m.setHighlightPlot({ guts: p.guts, villages: p.villages, talukas: p.talukas, districts: p.districts, coord: c });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, isLoggedIn, step]);

  // ── "Select Dropdown" mode (off): District → Taluka → Village → Gut lists from /features/lookup ──
  // // Dropdown cascade
  // useEffect(() => {
  //   if (!open || !isLoggedIn || mode !== 'dropdown' || lists.districts.length) return;
  //   setLoadingList('district');
  //   lookup({}).then((d) => setLists((l) => ({ ...l, districts: d.districts || [] }))).catch(() => {}).finally(() => setLoadingList(null));
  // }, [open, isLoggedIn, mode, lists.districts.length]);
  //
  // const pick = async (level: keyof Plot, value: string) => {
  //   if (level === 'district') {
  //     setPlot({ district: value, taluka: '', village: '', gut: '' });
  //     setLists((l) => ({ ...l, talukas: [], villages: [], guts: [] }));
  //     setLoadingList('taluka');
  //     const d = await lookup({ district: value }).catch(() => ({}));
  //     setLists((l) => ({ ...l, talukas: d.talukas || [] }));
  //   } else if (level === 'taluka') {
  //     setPlot((p) => ({ ...p, taluka: value, village: '', gut: '' }));
  //     setLists((l) => ({ ...l, villages: [], guts: [] }));
  //     setLoadingList('village');
  //     const d = await lookup({ district: plot.district, taluka: value }).catch(() => ({}));
  //     setLists((l) => ({ ...l, villages: d.villages || [] }));
  //   } else if (level === 'village') {
  //     setPlot((p) => ({ ...p, village: value, gut: '' }));
  //     setLists((l) => ({ ...l, guts: [] }));
  //     setLoadingList('gut');
  //     const d = await lookup({ district: plot.district, taluka: plot.taluka, village: value }).catch(() => ({}));
  //     setLists((l) => ({ ...l, guts: (d.guts || []).map(String) }));
  //   } else {
  //     setPlot((p) => ({ ...p, gut: value }));
  //   }
  //   setLoadingList(null);
  // };

  const canProceed = !!(plot.district && plot.taluka && plot.village && plot.gut);
  const proceed = async () => {
    if (!canProceed) return;
    // Picked on the map: the map is already there
    if (mode === 'map') { setStep(2); return; }
    setProceeding(true);
    try {
      const geo = await lookup({ ...plot });
      const c = bboxCenter(geo?.features?.[0]?.geometry);
      if (c) {
        m.flyTo(c, 16, 1800);
        m.setSearchMarker({ coord: c, color: BLUE, title: `Gut ${plot.gut}`, subtitle: plot.village, pin: true });
      }
    } catch { /* still allow export */ }
    setProceeding(false);
    setStep(2);
  };

  const exportAll = async () => {
    if (!files.length) return;
    setError(null); setDownloading(true);
    try {
      for (const kind of files) await downloadPlotFile(plot, kind);
    } catch (e) {
      const code = errorCode(e);
      setError(code === 'REQUIRES_PLAN' || code === 'FREE_TRIAL_EXPIRED' ? code : 'DOWNLOAD_FAILED');
    } finally {
      setDownloading(false);
    }
  };

  const close = () => m.setTool('none');
  const upgrade = () => events.openPayment.emit();

  // "Tap a parcel to select it" on the map, above the panel, in both steps (design screenshots)
  const showMapLabel = open && isLoggedIn && mode === 'map';

  return (
    <>
      {showMapLabel && sheetH > 0 && (
        <View pointerEvents="none" style={[s.mapLabelWrap, { bottom: sheetH + 14 }]}>
          <Text style={s.mapLabel}>Tap a parcel to select it</Text>
        </View>
      )}
    <Sheet visible={open} onClose={close} bottom={0} backdrop={false} maxHeight="85%" zIndex={60} elevation={20} onHeight={setSheetH}
      style={{ borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: 1, borderColor: '#eef0f3', backgroundColor: '#fff' }}>
      {/* White header with step dots (PlotMitra Prototype v2) */}
      <Handle />
      <View style={s.header}>
        <View style={s.headLeft}>
          {step === 2 && isLoggedIn && (
            <Pressable onPress={reset} hitSlop={10} accessibilityLabel="Back"><ChevronLeft size={18} color={MUTED} /></Pressable>
          )}
          {/* Same download drawing as the nav bar's Download tab (design) */}
          <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
            <Path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" stroke={BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
          <Text style={s.headTitle}>{step === 1 ? 'Export Land Data' : 'Choose Format'}</Text>
        </View>
        <View style={s.headRight}>
          <View style={s.dots}>
            <View style={[s.dot, { backgroundColor: step === 1 ? BLUE : '#cfdcf0' }]} />
            <View style={[s.dot, { backgroundColor: step === 2 ? BLUE : '#cfdcf0' }]} />
          </View>
          <Pressable onPress={close} hitSlop={10} accessibilityLabel="Close"><X size={18} color={MUTED} strokeWidth={2.2} /></Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 16 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        {!isLoggedIn ? (
          <LoginGate text="Please login to download land data" items={['Download PDF reports', 'Export KML files', 'CAD file export']}
            onLogin={() => { close(); events.openLogin.emit(); }} />
        ) : step === 1 ? (
          <>
            {/* "Select Dropdown" button hidden: ['dropdown', 'Select Dropdown', ChevronDown] */}
            {([['map', 'Select from Map', MousePointerClick]] as const).map(([id, label, Icon]) => {
              const active = mode === id;
              return (
                <Pressable key={id} onPress={() => setMode(id)} style={[s.mode, active && s.modeActive]}>
                  <Icon size={14} color={active ? '#fff' : MUTED} />
                  <Text style={[s.modeText, active && { color: '#fff' }]}>{label}</Text>
                </Pressable>
              );
            })}
            {mode === 'map' && (
              <View style={s.mapHint}>
                <MousePointer2 size={30} color="#5b84c4" />
                <Text style={s.mapHintTitle}>{canProceed ? `Gut ${plot.gut}, ${plot.village} selected` : 'Click on any parcel on the map'}</Text>
                <Text style={s.mapHintText}>{canProceed ? 'Tap Proceed to choose formats' : 'The parcel will be selected automatically'}</Text>
              </View>
            )}
            {mode === 'map' && missed && (
              <Text style={s.missed}>No plot found there. Zoom in until the red plot boundaries show, then tap inside one.</Text>
            )}
            {/* "Select Dropdown" mode (off):
            {mode === 'dropdown' && (
              <View style={{ gap: 10 }}>
                <Select label="District" value={plot.district} options={lists.districts} loading={loadingList === 'district'} onPick={(v) => pick('district', v)} />
                <Select label="Taluka" value={plot.taluka} options={lists.talukas} disabled={!plot.district} loading={loadingList === 'taluka'} onPick={(v) => pick('taluka', v)} />
                <Select label="Village" value={plot.village} options={lists.villages} disabled={!plot.taluka} loading={loadingList === 'village'} onPick={(v) => pick('village', v)} />
                <Select label="Gut Number" value={plot.gut} options={lists.guts} disabled={!plot.village} loading={loadingList === 'gut'} onPick={(v) => pick('gut', v)} />
              </View>
            )} */}
            {(() => {
              const live = canProceed && !proceeding;
              const fg = live ? '#fff' : '#9aa1ab';
              return (
                <Pressable onPress={proceed} disabled={!live}
                  style={({ pressed }) => [s.dlBtn, { backgroundColor: live ? BLUE : '#f1f3f6' }, pressed && { transform: [{ scale: 0.97 }] }]}>
                  {proceeding && <ActivityIndicator size="small" color={fg} />}
                  <Text style={[s.dlText, { color: fg }]}>{proceeding ? 'Flying to location...' : 'Proceed to Export'}</Text>
                  {!proceeding && <ChevronRight size={16} color={fg} />}
                </Pressable>
              );
            })()}
          </>
        ) : (
          <>
            <View style={s.summary}>
              <MapPin size={14} color={BLUE} />
              <Text style={s.summaryText} numberOfLines={1}>
                <Text style={{ fontFamily: fonts.semibold, color: '#14181f' }}>{plot.village}</Text>
                <Text style={{ color: '#9aa1ab' }}> · {plot.taluka} · {plot.district}</Text>
                <Text style={{ color: BLUE, fontFamily: fonts.bold }}> · Gut {plot.gut}</Text>
              </Text>
            </View>
            <Text style={s.formatLabel}>Select File Format</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: -6 }}>
              {(Object.keys(FILE_TYPES) as FileKind[]).map((k) => {
                const on = files.includes(k);
                return (
                  <Pressable key={k} onPress={() => setFiles((f) => (on ? f.filter((x) => x !== k) : [...f, k]))}
                    style={[s.file, on && s.fileOn]}>
                    {/* Design: a solid blue square when ticked */}
                    <View style={[s.check, on && { backgroundColor: BLUE, borderColor: BLUE }]} />
                    <Text style={[s.fileText, on && { color: BLUE }]}>{FILE_TYPES[k].label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {(error === 'FREE_TRIAL_EXPIRED' || error === 'REQUIRES_PLAN') && (
              <View style={s.locked}>
                <Text style={s.lockedTitle}>Unlock downloads</Text>
                <Text style={s.lockedText}>PDF, KML and DP PDF for this plot</Text>
                <Pressable onPress={upgrade} style={({ pressed }) => [s.upgradeBtn, pressed && { opacity: 0.9 }]}>
                  <Text style={s.upgradeText}>Upgrade to Basic</Text>
                </Pressable>
              </View>
            )}
            {error === 'DOWNLOAD_FAILED' && (
              <View style={s.failBox}>
                <Text style={s.failTitle}>Download failed</Text>
                <Text style={s.lockedText}>Something went wrong. Please try again.</Text>
              </View>
            )}
            {/* Grey while nothing is selected or downloading, then brand blue */}
            {(() => {
              const live = files.length > 0 && !downloading;
              const fg = live ? '#fff' : '#9aa1ab';
              return (
                <Pressable onPress={exportAll} disabled={!live}
                  style={({ pressed }) => [s.dlBtn, { backgroundColor: live ? BLUE : '#f1f3f6' }, pressed && { transform: [{ scale: 0.97 }] }]}>
                  {/* Text only (design); the spinner still shows while downloading */}
                  {downloading && <ActivityIndicator size="small" color={fg} />}
                  <Text style={[s.dlText, { color: fg }]}>
                    {downloading ? 'Downloading...' : `Download Selected (${files.length})`}
                  </Text>
                </Pressable>
              );
            })()}
          </>
        )}
      </ScrollView>
    </Sheet>
    </>
  );
}

// "Select Dropdown" mode (off): web FloatingSelect, a field with an inline list (max 180 high) opening under it
/*
function Select({ label, value, options, onPick, disabled, loading }: {
  label: string; value: string; options: string[]; onPick: (v: string) => void; disabled?: boolean; loading?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ zIndex: open ? 10 : 1 }}>
      <Pressable onPress={() => { if (!disabled && !loading) setOpen((o) => !o); }}
        style={[s.select, { borderColor: open ? '#a855f7' : value ? '#d8b4fe' : '#e5e7eb' }, disabled && { opacity: 0.5 }]}>
        <Text style={[s.selectText, !value && { color: '#9ca3af', fontFamily: fonts.semibold }]} numberOfLines={1}>{value || label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 8 }}>
          {loading && <ActivityIndicator size="small" color="#c084fc" />}
          <ChevronDown size={16} color="#9ca3af" style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
        </View>
      </Pressable>
      {open && options.length > 0 && (
        <View style={s.dropdown}>
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {options.map((o, i) => (
              <Pressable key={o} onPress={() => { onPick(o); setOpen(false); }}
                style={({ pressed }) => [s.option, i !== options.length - 1 && s.optionSep, (o === value || pressed) && { backgroundColor: '#faf5ff' }]}>
                <Text style={[s.optionText, o === value && { color: '#7e22ce', fontFamily: fonts.semibold }]}>{o}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
*/

const s = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 2, paddingBottom: 10,
    borderBottomWidth: 1, borderBottomColor: '#eef0f3',
  },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headTitle: { color: '#14181f', fontSize: 16, fontFamily: fonts.bold },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  missed: { fontSize: 12, color: '#dc2626', fontFamily: fonts.semibold, textAlign: 'center' },
  body: { padding: 14, gap: 12 },
  mode: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: '#e6e9ee' },
  modeActive: { backgroundColor: BLUE, borderColor: BLUE },
  modeText: { fontSize: 13, fontFamily: fonts.semibold, color: MUTED },
  mapHint: { alignItems: 'center', gap: 6, paddingVertical: 28, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#cfdcf0', backgroundColor: '#f1f6fd' },
  mapHintTitle: { fontSize: 14, fontFamily: fonts.semibold, color: BLUE, textAlign: 'center', marginTop: 4 },
  mapHintText: { fontSize: 12, color: '#6b93cf', fontFamily: fonts.regular, textAlign: 'center' },
  // "Tap a parcel to select it" on the map (same style as the Measure tool's map label)
  mapLabelWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 59, elevation: 19 },
  mapLabel: {
    fontSize: 11, fontFamily: 'monospace', fontWeight: '500', color: '#4b5a45', backgroundColor: 'rgba(255,255,255,0.75)',
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden', textAlign: 'center',
  },
  dropdown: {
    position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, maxHeight: 180, backgroundColor: '#fff',
    borderRadius: 12, borderWidth: 1, borderColor: '#f3f4f6', elevation: 12, overflow: 'hidden',
  },
  option: { paddingHorizontal: 12, paddingVertical: 8 },
  optionSep: { borderBottomWidth: 1, borderBottomColor: '#f9fafb' },
  optionText: { fontSize: 14, color: '#374151', fontFamily: fonts.regular },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 2, borderColor: '#e5e7eb', backgroundColor: '#fff' },
  selectText: { flex: 1, fontSize: 14, color: '#1f2937', fontFamily: fonts.semibold },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: '#f1f6fd', borderWidth: 1, borderColor: '#cfdcf0' },
  summaryText: { flex: 1, fontSize: 13, color: '#4a5260', fontFamily: fonts.regular },
  formatLabel: { fontSize: 10, fontFamily: fonts.bold, color: '#9aa1ab', textTransform: 'uppercase', letterSpacing: 0.8 },
  file: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#f5f6f8' },
  fileOn: { borderColor: BLUE, backgroundColor: 'rgba(11,74,162,0.06)' },
  check: { width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: '#d9dde3', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  fileText: { fontSize: 12, fontFamily: fonts.semibold, color: '#4a5260' },
  dlBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 10 },
  dlText: { fontSize: 14, fontFamily: fonts.bold },
  locked: { alignItems: 'center', paddingVertical: 18, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#f7f9fc' },
  lockedTitle: { fontSize: 15, fontFamily: fonts.bold, color: '#14181f' },
  lockedText: { fontSize: 12, color: MUTED, fontFamily: fonts.regular, marginTop: 4, textAlign: 'center' },
  upgradeBtn: { marginTop: 12, backgroundColor: '#e3262d', borderRadius: 10, paddingHorizontal: 26, paddingVertical: 10 },
  upgradeText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  failBox: { alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#fdf3f3' },
  failTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#c01010' },
});
