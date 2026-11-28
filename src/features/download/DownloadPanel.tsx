import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Download, Lock, MapPin, MousePointer } from 'lucide-react-native';
import { Button, C, CloseButton, Sheet } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { errorCode } from '@/lib/planRequest';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
import { downloadPlotFile, FILE_TYPES, type FileKind } from '@/features/plot/usePlotDownload';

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

export function DownloadPanel({ bottom }: { bottom: number }) {
  const m = useMapState();
  const { isLoggedIn } = useAuth();
  const open = m.tool === 'download';
  const [mode, setMode] = useState<'map' | 'dropdown'>('map');
  const [step, setStep] = useState<1 | 2>(1);
  const [plot, setPlot] = useState<Plot>({ district: '', taluka: '', village: '', gut: '' });
  const [lists, setLists] = useState<{ districts: string[]; talukas: string[]; villages: string[]; guts: string[] }>(
    { districts: [], talukas: [], villages: [], guts: [] });
  const [loadingList, setLoadingList] = useState<string | null>(null);
  const [proceeding, setProceeding] = useState(false);
  const [files, setFiles] = useState<FileKind[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const reset = () => {
    setStep(1); setMode('map'); setPlot({ district: '', taluka: '', village: '', gut: '' });
    setLists((l) => ({ ...l, talukas: [], villages: [], guts: [] }));
    setFiles([]); setError(null); setDone(false); setProceeding(false); setDownloading(false);
    m.setSearchMarker(null);
  };

  useEffect(() => {
    if (!open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Select from map: tap a plot
  useEffect(() => {
    if (!open || mode !== 'map' || !isLoggedIn || step !== 1) return;
    return m.claimPress(async ({ point, lngLat }) => {
      const feats = await m.mapRef.current?.queryRenderedFeatures(point, { layers: ['all_features_fill'] }).catch(() => []);
      const f = feats?.[0];
      if (!f) return;
      const p = f.properties as Record<string, unknown>;
      const sel = { district: String(p.districts ?? '').trim(), taluka: String(p.talukas ?? '').trim(),
        village: String(p.villages ?? '').trim(), gut: String(p.guts ?? '').trim() };
      if (!sel.district || !sel.taluka || !sel.village || !sel.gut) return;
      setPlot(sel); setFiles([]);
      const c = bboxCenter(f.geometry) ?? lngLat;
      m.flyTo(c, 16, 1200);
      m.setSearchMarker({ coord: c, color: C.purple, title: `Gut ${sel.gut}`, subtitle: sel.village });
      setStep(2);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, isLoggedIn, step]);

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

  const canProceed = !!(plot.district && plot.taluka && plot.village && plot.gut);
  const proceed = async () => {
    if (!canProceed) return;
    setProceeding(true);
    try {
      const geo = await lookup({ ...plot });
      const c = bboxCenter(geo?.features?.[0]?.geometry);
      if (c) {
        m.flyTo(c, 16, 1800);
        m.setSearchMarker({ coord: c, color: C.purple, title: `Gut ${plot.gut}`, subtitle: plot.village });
      }
    } catch { /* still allow export */ }
    setProceeding(false);
    setStep(2);
  };

  const exportAll = async () => {
    if (!files.length) return;
    setError(null); setDone(false); setDownloading(true);
    try {
      for (const kind of files) await downloadPlotFile(plot, kind);
      setDone(true);
    } catch (e) {
      const code = errorCode(e);
      setError(code === 'REQUIRES_PLAN' || code === 'FREE_TRIAL_EXPIRED' ? code : 'DOWNLOAD_FAILED');
    } finally {
      setDownloading(false);
    }
  };

  const close = () => m.setTool('none');
  const upgrade = () => events.openPayment.emit();

  return (
    <Sheet visible={open} onClose={close} bottom={bottom} backdrop={false} maxHeight="70%" zIndex={50}>
      <View style={s.header}>
        <View style={s.headLeft}>
          {step === 2 && isLoggedIn && (
            <Pressable onPress={reset} hitSlop={10}><ChevronLeft size={18} color="#fff" /></Pressable>
          )}
          <Download size={16} color="#fff" />
          <Text style={s.headTitle}>{step === 1 ? 'Export Land Data' : 'Choose Format'}</Text>
        </View>
        <CloseButton onPress={close} size={28} />
      </View>

      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {!isLoggedIn ? (
          <View style={s.gate}>
            <View style={s.gateIcon}><Lock size={28} color={C.purple} /></View>
            <Text style={s.gateTitle}>Login Required</Text>
            <Text style={s.gateText}>Please login to download land data</Text>
            {['Download PDF reports', 'Export KML files'].map((t) => (
              <Text key={t} style={s.tick}>✓  {t}</Text>
            ))}
            <Button label="Login to Continue" color={C.purple} style={{ paddingHorizontal: 24 }}
              onPress={() => { close(); events.openLogin.emit(); }} />
          </View>
        ) : step === 1 ? (
          <>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {([['map', 'Select from Map', MousePointer], ['dropdown', 'Select Dropdown', ChevronDown]] as const).map(([id, label, Icon]) => {
                const active = mode === id;
                return (
                  <Pressable key={id} onPress={() => setMode(id)} style={[s.mode, active && s.modeActive]}>
                    <Icon size={14} color={active ? '#fff' : '#6b7280'} />
                    <Text style={[s.modeText, active && { color: '#fff' }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {mode === 'map' ? (
              <View style={s.mapHint}>
                <MousePointer size={30} color="#c084fc" />
                <Text style={s.mapHintTitle}>Tap on any parcel on the map</Text>
                <Text style={s.mapHintText}>The parcel will be selected automatically</Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <Select label="District" value={plot.district} options={lists.districts} loading={loadingList === 'district'} onPick={(v) => pick('district', v)} />
                <Select label="Taluka" value={plot.taluka} options={lists.talukas} disabled={!plot.district} loading={loadingList === 'taluka'} onPick={(v) => pick('taluka', v)} />
                <Select label="Village" value={plot.village} options={lists.villages} disabled={!plot.taluka} loading={loadingList === 'village'} onPick={(v) => pick('village', v)} />
                <Select label="Gut Number" value={plot.gut} options={lists.guts} disabled={!plot.village} loading={loadingList === 'gut'} onPick={(v) => pick('gut', v)} />
              </View>
            )}
            {mode === 'dropdown' && (
              <Button label={proceeding ? 'Flying to location...' : 'Proceed to Export'} color={C.purple}
                icon={!proceeding ? <ChevronRight size={16} color="#fff" /> : undefined}
                loading={proceeding} disabled={!canProceed} onPress={proceed} />
            )}
          </>
        ) : (
          <>
            <View style={s.summary}>
              <MapPin size={14} color={C.purple} />
              <Text style={s.summaryText} numberOfLines={2}>
                <Text style={{ fontFamily: fonts.semibold }}>{plot.village}</Text> · {plot.taluka} · {plot.district}
                <Text style={{ color: C.purple, fontFamily: fonts.bold }}> · Gut {plot.gut}</Text>
              </Text>
            </View>
            <Text style={s.formatLabel}>Select File Format</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(Object.keys(FILE_TYPES) as FileKind[]).map((k) => {
                const on = files.includes(k);
                return (
                  <Pressable key={k} onPress={() => setFiles((f) => (on ? f.filter((x) => x !== k) : [...f, k]))}
                    style={[s.file, on && s.fileOn]}>
                    <View style={[s.check, on && { backgroundColor: C.purple, borderColor: C.purple }]}>
                      {on && <Check size={10} color="#fff" strokeWidth={3} />}
                    </View>
                    <Text style={[s.fileText, on && { color: '#7e22ce' }]}>{FILE_TYPES[k].label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {(error === 'FREE_TRIAL_EXPIRED' || error === 'REQUIRES_PLAN') && (
              <View style={s.errBox}>
                <Text style={{ fontSize: 22 }}>👑</Text>
                <Text style={s.gateTitle}>{error === 'FREE_TRIAL_EXPIRED' ? 'Free Trial Ended' : 'Premium Feature'}</Text>
                <Text style={s.gateText}>
                  {error === 'FREE_TRIAL_EXPIRED' ? "You've used your 5 free downloads. Upgrade to continue." : 'Upgrade to Basic plan to download land data'}
                </Text>
                <Button label="Upgrade Plan 👑" color="#d97706" style={{ alignSelf: 'stretch', height: 42 }} onPress={upgrade} />
              </View>
            )}
            {error === 'DOWNLOAD_FAILED' && (
              <View style={[s.errBox, { backgroundColor: '#fef2f2', borderColor: '#fee2e2' }]}>
                <Text style={s.gateTitle}>⚠️ Download Failed</Text>
                <Text style={s.gateText}>Something went wrong. Please try again.</Text>
              </View>
            )}
            <Button label={done ? 'Downloaded ✓' : downloading ? 'Downloading...' : `Download Selected (${files.length})`}
              color={done ? C.green : C.purple} loading={downloading} disabled={!files.length}
              icon={!downloading ? <Download size={16} color="#fff" /> : undefined} onPress={exportAll} />
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

function Select({ label, value, options, onPick, disabled, loading }: {
  label: string; value: string; options: string[]; onPick: (v: string) => void; disabled?: boolean; loading?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = q ? options.filter((o) => o.toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <>
      <Pressable onPress={() => !disabled && !loading && options.length && setOpen(true)}
        style={[s.select, !!value && { borderColor: '#d8b4fe' }, disabled && { opacity: 0.5 }]}>
        <Text style={[s.selectText, !value && { color: '#9ca3af', fontFamily: fonts.semibold }]} numberOfLines={1}>{value || label}</Text>
        {loading ? <ActivityIndicator size="small" color="#c084fc" /> : <ChevronDown size={16} color="#9ca3af" />}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={s.picker} onPress={() => {}}>
            <Text style={s.pickerTitle}>{label}</Text>
            {options.length > 8 && (
              <TextInput value={q} onChangeText={setQ} placeholder={`Search ${label.toLowerCase()}`} placeholderTextColor="#9ca3af"
                style={s.search} autoCorrect={false} />
            )}
            <FlatList data={list} keyExtractor={(o) => o} keyboardShouldPersistTaps="handled" initialNumToRender={30}
              renderItem={({ item }) => (
                <Pressable onPress={() => { onPick(item); setOpen(false); setQ(''); }}
                  style={[s.option, item === value && { backgroundColor: '#faf5ff' }]}>
                  <Text style={[s.optionText, item === value && { color: '#7e22ce', fontFamily: fonts.semibold }]}>{item}</Text>
                </Pressable>
              )} />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.purple },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headTitle: { color: '#fff', fontSize: 14, fontFamily: fonts.bold },
  body: { padding: 16, gap: 12 },
  gate: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  gateIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#faf5ff', alignItems: 'center', justifyContent: 'center' },
  gateTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#334155' },
  gateText: { fontSize: 12, color: '#94a3b8', textAlign: 'center', fontFamily: fonts.regular },
  tick: { fontSize: 12, color: '#4b5563', fontFamily: fonts.regular },
  mode: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 9, borderRadius: 12, borderWidth: 2, borderColor: '#e5e7eb' },
  modeActive: { backgroundColor: C.purple, borderColor: C.purple },
  modeText: { fontSize: 12, fontFamily: fonts.semibold, color: '#6b7280' },
  mapHint: { alignItems: 'center', gap: 6, paddingVertical: 28, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', borderColor: '#e9d5ff', backgroundColor: '#faf5ff' },
  mapHintTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#7e22ce' },
  mapHintText: { fontSize: 12, color: '#c084fc', fontFamily: fonts.regular },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 2, borderColor: '#e5e7eb', backgroundColor: '#fff' },
  selectText: { flex: 1, fontSize: 14, color: '#1f2937', fontFamily: fonts.semibold },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 10, backgroundColor: 'rgba(168,85,247,0.06)', borderWidth: 1, borderColor: 'rgba(168,85,247,0.15)' },
  summaryText: { flex: 1, fontSize: 12, color: '#4b5563', fontFamily: fonts.regular },
  formatLabel: { fontSize: 10, fontFamily: fonts.bold, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 1 },
  file: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 12, borderWidth: 2, borderColor: '#e5e7eb', backgroundColor: '#f9fafb' },
  fileOn: { borderColor: C.purple, backgroundColor: 'rgba(168,85,247,0.06)' },
  check: { width: 16, height: 16, borderRadius: 4, borderWidth: 2, borderColor: '#d1d5db', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  fileText: { fontSize: 12, fontFamily: fonts.semibold, color: '#4b5563' },
  errBox: { alignItems: 'center', gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#fef3c7', backgroundColor: '#fffbeb' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 24 },
  picker: { backgroundColor: '#fff', borderRadius: 16, maxHeight: '75%', paddingVertical: 10 },
  pickerTitle: { fontSize: 15, fontFamily: fonts.bold, color: C.dark, paddingHorizontal: 16, paddingBottom: 8 },
  search: { marginHorizontal: 12, marginBottom: 6, height: 42, borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 12, fontSize: 14, color: C.dark, fontFamily: fonts.regular },
  option: { paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#f9fafb' },
  optionText: { fontSize: 14, color: '#374151', fontFamily: fonts.regular },
});
