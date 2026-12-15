import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import { Check, Download, Lock, MousePointer2, X } from 'lucide-react-native';
import { Sheet, useToast } from '@/components/ui';
import { LoginGate } from '@/features/insights/LandInsightsSheet';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { hasSaveFolder, mimeOf, pickSaveFolder } from '@/lib/planRequest';
import { isActivePro } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
import type { FileKind } from '@/features/plot/usePlotDownload';
import { downloadJob, finishedText, isRunning, useDownloadJob, type DlPlot, type FileJob } from './downloadJob';

// Download sheet (PlotMitra Prototype v2, Download screens): one sheet, no steps.
// Select a plot → tick files → "Download N files" → each file Generating / Saved / Failed (Retry)
// → "Saved to Download/PlotMitra" with Open / Share / Done. Downloads are a Pro feature.
// The files are made by downloadJob, so they keep generating when the sheet is closed.

/** design.html's blue (dlVals: #004aad) */
const BLUE = '#004aad';
const MUTED = '#6b7380';
/** "Downloads are part of the Pro plan" banner (design) */
const PRO_RED = '#c01010';
const GREEN = '#15803d';

/** The three files, in the design's order and words */
const FILES: { kind: FileKind; title: string; ext: string; desc: string }[] = [
  { kind: 'pdf', title: 'Plot report', ext: 'PDF', desc: 'Owners, zone, rates & restrictions' },
  { kind: 'dppdf', title: 'DP map', ext: 'PDF', desc: 'Plot on the development plan, 20 m around' },
  { kind: 'kml', title: 'Boundary', ext: 'KML', desc: 'Opens in Google Earth & GIS apps' },
];

/** Center of a (Multi)Polygon's bounding box */
function bboxCenter(geometry: any): [number, number] | null {
  const flat: number[] = (geometry?.coordinates ?? []).flat(4);
  if (flat.length < 2) return null;
  const lngs = flat.filter((_, i) => i % 2 === 0);
  const lats = flat.filter((_, i) => i % 2 === 1);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

const plotLabel = (gut: string | null, village: string | null) => `Gut ${gut}${village ? `, ${village}` : ''}`;

/** Opens a saved file in a viewer app; without one, the share sheet still lets the user send or save it */
async function openFile(f: Extract<FileJob, { status: 'done' }>) {
  try {
    await (f.saved ?? f.cache).preview({ mimeType: mimeOf(f.name), title: f.name });
  } catch {
    shareFile(f);
  }
}
const shareFile = (f: Extract<FileJob, { status: 'done' }>) =>
  Sharing.shareAsync(f.cache.uri, { mimeType: mimeOf(f.name), dialogTitle: f.name }).catch(() => {});

export function DownloadPanel() {
  const m = useMapState();
  const insets = useSafeAreaInsets();
  const { isLoggedIn, user } = useAuth();
  const job = useDownloadJob();
  const toast = useToast();
  const open = m.tool === 'download';
  const pro = isActivePro(user);
  // The plot and files picked before "Download"; once started, the job's own plot and files are shown
  const [plot, setPlot] = useState<DlPlot | null>(null);
  const [files, setFiles] = useState<FileKind[]>([]);
  // A map tap that found no plot (zoomed out too far, or outside the plot boundaries)
  const [missed, setMissed] = useState(false);
  const [asking, setAsking] = useState(false);
  // Sheet height, to place the map label just above it
  const [sheetH, setSheetH] = useState(0);

  const active = job.status === 'active' ? job : null;
  const running = !!active && isRunning(active);
  const shownPlot = active?.plot ?? plot;

  const resetPanel = () => { setPlot(null); setFiles([]); setMissed(false); setAsking(false); };
  // The map: remove the picked plot's outline and the search marker
  const clearMap = () => { m.setSearchMarker(null); m.setHighlightPlot(null); };

  // Opened: start from the plot that is already selected (plot card / Land Insights), PDF ticked.
  // Closed: back to an empty sheet. Both in the same render (no extra render from an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    resetPanel();
    const p = m.selectedParcel;
    if (open && job.status === 'idle' && p?.gut && p.village && p.taluka && p.district) {
      setPlot({ gut: p.gut, village: p.village, taluka: p.taluka, district: p.district, label: plotLabel(p.gut, p.villageEn || p.village) });
      setFiles(['pdf']);
    }
  }
  // Closed: clear the map; files that are all finished are not shown again next time
  useEffect(() => {
    if (open) return;
    clearMap();
    if (downloadJob.get().status === 'active' && !isRunning()) downloadJob.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Files that finish while the sheet is closed: a short note instead ("Saved to Download/PlotMitra")
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; }, [open]);
  const showToast = toast.show;
  useEffect(() => {
    let was = isRunning();
    return downloadJob.subscribe(() => {
      const now = isRunning();
      const s = downloadJob.get();
      if (was && !now && !openRef.current && s.status === 'active') {
        showToast(finishedText(s), 3000);
        downloadJob.reset();
      }
      was = now;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A tap on the map picks the plot (blue outline + dot), until the files are started
  useEffect(() => {
    if (!open || !isLoggedIn || job.status !== 'idle') return;
    return m.claimPress(async ({ point, lngLat }) => {
      // The village layer at the same point gives the English village name for the header (design: "Gut 260,
      // Pirangut"); the plot layer's own names (often Marathi) are still the ones sent for the files
      const [feats, villages] = await Promise.all([m.queryAt(point, ['all_features_fill']), m.queryAt(point, ['villagesmh_fill'])]);
      const f = feats?.[0];
      if (!f) { setMissed(true); return; }
      const p = f.properties as Record<string, unknown>;
      const sel = { district: String(p.districts ?? '').trim(), taluka: String(p.talukas ?? '').trim(),
        village: String(p.villages ?? '').trim(), gut: String(p.guts ?? '').trim() };
      if (!sel.district || !sel.taluka || !sel.village || !sel.gut) { setMissed(true); return; }
      setMissed(false);
      const en = String((villages?.[0]?.properties as Record<string, unknown> | undefined)?.village ?? '').trim();
      setPlot({ ...sel, label: plotLabel(sel.gut, en || sel.village) });
      setFiles(['pdf']);
      const c = bboxCenter(f.geometry) ?? lngLat;
      m.flyTo(c, 16, 1200);
      m.setHighlightPlot({ guts: p.guts, villages: p.villages, talukas: p.talukas, districts: p.districts, coord: c });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isLoggedIn, job.status]);

  const close = () => m.setTool('none');
  const upgrade = () => events.openPayment.emit();
  const changePlot = () => { resetPanel(); clearMap(); m.setSelectedParcel(null); };
  const toggleFile = (k: FileKind) => {
    if (!pro) { upgrade(); return; }
    setFiles((f) => (f.includes(k) ? f.filter((x) => x !== k) : [...f, k]));
  };

  const startDownload = async () => {
    if (!pro) { upgrade(); return; }
    if (!plot || !files.length || asking) return;
    // First time (or the folder is gone): Android asks once where to save, before anything starts
    if (!hasSaveFolder()) {
      setAsking(true);
      const ok = await pickSaveFolder();
      setAsking(false);
      if (!ok) { toast.show('Choose a folder to save the files'); return; }
    }
    // Keep the design's order (Plot report, DP map, Boundary)
    downloadJob.start(plot, FILES.map((f) => f.kind).filter((k) => files.includes(k)));
  };

  const done = () => { downloadJob.reset(); close(); };
  // Open / Share: the Plot report when it was saved, else the first saved file
  const mainFile = (() => {
    if (!active) return null;
    const saved = active.kinds.map((k) => active.files[k]).filter((f): f is Extract<FileJob, { status: 'done' }> => f?.status === 'done');
    return (active.files.pdf?.status === 'done' ? active.files.pdf : saved[0]) ?? null;
  })();

  const title = !isLoggedIn ? 'Plot files' : shownPlot ? shownPlot.label : 'Select a plot';
  const cards = active ? FILES.filter((f) => active.kinds.includes(f.kind)) : FILES;

  return (
    <>
      {open && isLoggedIn && sheetH > 0 && (
        <View pointerEvents="none" style={[s.mapLabelWrap, { bottom: sheetH + 14 }]}>
          <Text style={s.mapLabel}>Tap a parcel to select it</Text>
        </View>
      )}
      <Sheet visible={open} onClose={close} bottom={0} backdrop={false} maxHeight="85%" zIndex={60} elevation={20} onHeight={setSheetH}
        style={s.sheet}>
        {/* "Download" over the plot name, Change plot pill, dark round × */}
        <View style={s.header}>
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>Download</Text>
            <Text style={s.title} numberOfLines={1}>{title}</Text>
          </View>
          {isLoggedIn && plot && !active && (
            <Pressable onPress={changePlot} style={({ pressed }) => [s.change, pressed && { backgroundColor: '#f1f6fd' }]}>
              <Text style={s.changeText}>Change plot</Text>
            </Pressable>
          )}
          <Pressable onPress={close} hitSlop={8} accessibilityLabel="Close" style={({ pressed }) => [s.close, pressed && { opacity: 0.85 }]}>
            <X size={16} color="#fff" strokeWidth={2.6} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 16 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          {!isLoggedIn ? (
            <LoginGate text="Please login to download land data" items={['Plot report (PDF)', 'DP map (PDF)', 'Boundary (KML)']}
              onLogin={() => { close(); events.openLogin.emit(); }} />
          ) : !shownPlot ? (
            <>
              <View style={s.hint}>
                <MousePointer2 size={15} color={BLUE} strokeWidth={2.2} />
                <Text style={s.hintText}>Tap a plot on the map to select it</Text>
              </View>
              {missed && <Text style={s.missed}>No plot found there. Zoom in until the red plot boundaries show, then tap inside one.</Text>}
            </>
          ) : (
            <>
              {/* Not on Pro: red banner above the files with its own Upgrade (design) */}
              {!pro && !active && (
                <View style={s.proBanner}>
                  <Lock size={13} color={PRO_RED} strokeWidth={2.4} />
                  <Text style={s.proBannerText} numberOfLines={2}>Downloads are part of the Pro plan</Text>
                  <Pressable onPress={upgrade} hitSlop={8} accessibilityRole="button" accessibilityLabel="Upgrade to Pro">
                    <Text style={s.proBannerLink}>Upgrade</Text>
                  </Pressable>
                </View>
              )}
              {cards.map((f) => {
                const fj = active?.files[f.kind];
                const on = active ? true : files.includes(f.kind);
                const lit = on && (pro || !!active);
                const doneFile = fj?.status === 'done' ? fj : null;
                return (
                  <Pressable key={f.kind} onPress={() => (active ? doneFile && openFile(doneFile) : toggleFile(f.kind))}
                    style={[s.card, lit && s.cardOn, !pro && !active && { opacity: 0.55 }]}
                    accessibilityRole={active ? 'button' : 'checkbox'} accessibilityState={{ checked: on }}>
                    <View style={[s.check, lit && s.checkOn]}>{lit && <Check size={12} color="#fff" strokeWidth={3.4} />}</View>
                    <View style={{ flex: 1 }}>
                      <View style={s.cardTitleRow}>
                        <Text style={s.cardTitle}>{f.title}</Text>
                        <Text style={s.ext}>{f.ext}</Text>
                      </View>
                      <Text style={s.cardDesc}>{f.desc}</Text>
                    </View>
                    {fj?.status === 'run' && (
                      <View style={s.status}><ActivityIndicator size="small" color={BLUE} /><Text style={[s.statusText, { color: BLUE }]}>Generating</Text></View>
                    )}
                    {fj?.status === 'done' && (
                      <View style={s.status}><Check size={14} color={GREEN} strokeWidth={3} /><Text style={[s.statusText, { color: GREEN }]}>Saved</Text></View>
                    )}
                    {fj?.status === 'fail' && (
                      <View style={{ alignItems: 'flex-end', gap: 2 }}>
                        <Text style={[s.statusText, { color: '#c01010' }]}>Failed</Text>
                        <Pressable onPress={() => (fj.locked ? upgrade() : downloadJob.retry(f.kind))} hitSlop={8}>
                          <Text style={s.retry}>{fj.locked ? 'Upgrade' : 'Retry'}</Text>
                        </Pressable>
                      </View>
                    )}
                  </Pressable>
                );
              })}

              {!active && (
                <>
                  {(() => {
                    const live = pro && files.length > 0 && !asking;
                    const fg = live ? '#fff' : '#9aa1ab';
                    const label = !pro ? 'Upgrade to download'
                      : asking ? 'Choose a folder…'
                      : files.length ? `Download ${files.length} file${files.length > 1 ? 's' : ''}` : 'Pick at least one file';
                    return (
                      <Pressable onPress={startDownload} disabled={pro && !live}
                        style={({ pressed }) => [s.dlBtn, { backgroundColor: live ? BLUE : '#eef0f3' }, pressed && { opacity: 0.9 }]}>
                        {pro ? <Download size={16} color={fg} strokeWidth={2.4} /> : <Lock size={14} color={fg} strokeWidth={2.4} />}
                        <Text style={[s.dlText, { color: fg }]}>{label}</Text>
                      </Pressable>
                    );
                  })()}
                </>
              )}

              {running && <Text style={s.foot}>You can close this — files keep generating</Text>}

              {active && !running && (
                <>
                  <Text style={s.foot}>{finishedText(active)}</Text>
                  <View style={s.actions}>
                    <Pressable onPress={() => mainFile && openFile(mainFile)} disabled={!mainFile}
                      style={({ pressed }) => [s.action, s.actionLine, !mainFile && { opacity: 0.5 }, pressed && { backgroundColor: '#f5f6f8' }]}>
                      <Text style={s.actionLineText}>Open</Text>
                    </Pressable>
                    <Pressable onPress={() => mainFile && shareFile(mainFile)} disabled={!mainFile}
                      style={({ pressed }) => [s.action, s.actionLine, !mainFile && { opacity: 0.5 }, pressed && { backgroundColor: '#f5f6f8' }]}>
                      <Text style={s.actionLineText}>Share</Text>
                    </Pressable>
                    <Pressable onPress={done} style={({ pressed }) => [s.action, { backgroundColor: BLUE }, pressed && { opacity: 0.9 }]}>
                      <Text style={s.actionDoneText}>Done</Text>
                    </Pressable>
                  </View>
                </>
              )}
            </>
          )}
        </ScrollView>
      </Sheet>
      {toast.node}
    </>
  );
}

/* "Select Dropdown" mode (off, user's choice 2026-12-01): District → Taluka → Village → Gut lists from
   https://plotmitra.geopulsea.com/api/api/features/lookup. Its code from the old two-step panel is kept here.
  ── "Select Dropdown" mode (off): District → Taluka → Village → Gut lists from /features/lookup ──
  // Dropdown cascade
  useEffect(() => {
    if (!open || !isLoggedIn || mode !== 'dropdown' || lists.districts.length) return;
    setLoadingList('district');
    lookup({}).then((d) => setLists((l) => ({ ...l, districts: d.districts || [] }))).catch(() => {}).finally(() => setLoadingList(null));
  }, [open, isLoggedIn, mode, lists.districts.length]);
  
  const pick = async (level: keyof Plot, value: string) => {
    if (level === 'district') {
      setPlot({ district: value, taluka: '', village: '', gut: '' });
      setLists((l) => ({ ...l, talukas: [], villages: [], guts: [] }));
      setLoadingList('taluka');
      const d = await lookup({ district: value }).catch(() => ({}));
      setLists((l) => ({ ...l, talukas: d.talukas || [] }));
    } else if (level === 'taluka') {
      setPlot((p) => ({ ...p, taluka: value, village: '', gut: '' }));
      setLists((l) => ({ ...l, villages: [], guts: [] }));
      setLoadingList('village');
      const d = await lookup({ district: plot.district, taluka: value }).catch(() => ({}));
      setLists((l) => ({ ...l, villages: d.villages || [] }));
    } else if (level === 'village') {
      setPlot((p) => ({ ...p, village: value, gut: '' }));
      setLists((l) => ({ ...l, guts: [] }));
      setLoadingList('gut');
      const d = await lookup({ district: plot.district, taluka: plot.taluka, village: value }).catch(() => ({}));
      setLists((l) => ({ ...l, guts: (d.guts || []).map(String) }));
    } else {
      setPlot((p) => ({ ...p, gut: value }));
    }
    setLoadingList(null);
  };

// "Select Dropdown" mode (off): web FloatingSelect, a field with an inline list (max 180 high) opening under it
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

// styles:
  dropdown: {
    position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, maxHeight: 180, backgroundColor: '#fff',
    borderRadius: 12, borderWidth: 1, borderColor: '#f3f4f6', elevation: 12, overflow: 'hidden',
  },
  option: { paddingHorizontal: 12, paddingVertical: 8 },
  optionSep: { borderBottomWidth: 1, borderBottomColor: '#f9fafb' },
  optionText: { fontSize: 14, color: '#374151', fontFamily: fonts.regular },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 2, borderColor: '#e5e7eb', backgroundColor: '#fff' },
  selectText: { flex: 1, fontSize: 14, color: '#1f2937', fontFamily: fonts.semibold },

*/

const s = StyleSheet.create({
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 1, borderColor: '#eef0f3', backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
  kicker: { fontSize: 11, color: MUTED, fontFamily: fonts.semibold },
  title: { fontSize: 17, color: '#14181f', fontFamily: fonts.extrabold, marginTop: 1 },
  change: { height: 32, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: '#cfdcf0', justifyContent: 'center' },
  changeText: { fontSize: 12.5, color: BLUE, fontFamily: fonts.bold },
  close: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#4a5260', alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 14, paddingTop: 2, gap: 8 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10, backgroundColor: '#f1f6fd' },
  hintText: { fontSize: 12.5, color: BLUE, fontFamily: fonts.semibold },
  missed: { fontSize: 12, color: '#dc2626', fontFamily: fonts.semibold, textAlign: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff' },
  cardOn: { borderColor: BLUE, backgroundColor: '#f5f8fd' },
  check: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: '#b8c0cc', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: BLUE, borderColor: BLUE },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontSize: 13.5, color: '#14181f', fontFamily: fonts.bold },
  ext: { fontSize: 9, color: MUTED, fontFamily: fonts.bold, backgroundColor: '#f1f3f6', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, overflow: 'hidden', letterSpacing: 0.3 },
  cardDesc: { fontSize: 11.5, color: MUTED, fontFamily: fonts.regular, marginTop: 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statusText: { fontSize: 12, fontFamily: fonts.bold },
  retry: { fontSize: 12, color: BLUE, fontFamily: fonts.bold, textDecorationLine: 'underline' },
  proBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, backgroundColor: '#fdeaea' },
  proBannerText: { flex: 1, fontSize: 12, fontFamily: fonts.bold, color: PRO_RED },
  proBannerLink: { fontSize: 12, fontFamily: fonts.extrabold, color: PRO_RED },
  dlBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 10, marginTop: 4 },
  dlText: { fontSize: 14, fontFamily: fonts.bold },
  foot: { fontSize: 12, color: MUTED, fontFamily: fonts.regular, textAlign: 'center', marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  action: { flex: 1, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  actionLine: { borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff' },
  actionLineText: { fontSize: 13.5, color: '#14181f', fontFamily: fonts.semibold },
  actionDoneText: { fontSize: 13.5, color: '#fff', fontFamily: fonts.bold },
  // "Tap a parcel to select it" on the map (same style as the Measure tool's map label)
  mapLabelWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 59, elevation: 19 },
  mapLabel: {
    fontSize: 11, fontFamily: 'monospace', fontWeight: '500', color: '#4b5a45', backgroundColor: 'rgba(255,255,255,0.75)',
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden', textAlign: 'center',
  },
});
