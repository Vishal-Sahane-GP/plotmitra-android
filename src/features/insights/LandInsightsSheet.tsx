import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Bookmark, Check, ChevronDown, Copy, Lock, MapPin, Share2, Upload, X } from 'lucide-react-native';
import { Button, C, Handle, Sheet, SheetHeader } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import type { Parcel } from '@/lib/types';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';
import { ShareLocationCard } from '@/features/plot/ShareLocationCard';
import { useSaveParcel } from '@/features/plot/useSaveParcel';
import { parcelInfo } from '@/features/plot/PlotInsightsPage';
import { OwnersPanel, RatesPanel, RisksPanel, ZonePanel } from './Panels';
import { pointGeometry, type Geometry, type ParcelInfo } from './requests';
import { parseKml, type KmlFeature } from './kml';

type DrawMode = 'point' | 'line' | 'polygon' | null;

/** "Land Insights" (lightbulb tab): selected plot, uploaded KML, or a shape drawn on the map */
export function LandInsightsSheet({ visible, onClose, bottom }: { visible: boolean; onClose: () => void; bottom: number }) {
  const { isLoggedIn } = useAuth();
  const m = useMapState();
  const parcel = m.selectedParcel;

  return (
    <Sheet visible={visible} onClose={onClose} bottom={bottom} maxHeight="70%" backdrop={false} zIndex={55}>
      <Handle />
      <SheetHeader title="💡 Land Insights" onClose={onClose} />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }} keyboardShouldPersistTaps="handled">
        {!isLoggedIn ? (
          <View style={s.gate}>
            <View style={s.gateIcon}><Lock size={28} color={C.purple} /></View>
            <Text style={s.gateTitle}>Login Required</Text>
            <Text style={s.gateText}>Please login to view land insights</Text>
            {['Owner Info', 'Ready Reckoner Rate', 'Affected Layer'].map((t) => <Text key={t} style={s.tick}>✓  {t}</Text>)}
            <Button label="Login to Continue" color={C.purple} style={{ paddingHorizontal: 24 }}
              onPress={() => { onClose(); events.openLogin.emit(); }} />
          </View>
        ) : parcel ? <ParcelView parcel={parcel} /> : <ToolsView active={visible} />}
      </ScrollView>
    </Sheet>
  );
}

function Accordion({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={s.acc}>
      <Pressable onPress={() => setOpen(!open)} style={s.accHead}>
        <Text style={s.accTitle}>{icon}  {title}</Text>
        <ChevronDown size={16} color="#9ca3af" style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open && <View style={{ padding: 8 }}>{children}</View>}
    </View>
  );
}

function InsightBlocks({ info, geometry }: { info: ParcelInfo | null; geometry: Geometry | null }) {
  const upgrade = () => events.openPayment.emit();
  return (
    <View style={{ gap: 8 }}>
      <ZonePanel geometry={geometry} onUpgrade={upgrade} />
      <Accordion title="Owner Info" icon="👤"><OwnersPanel info={info} onUpgrade={upgrade} /></Accordion>
      <Accordion title="Ready Reckoner Rate" icon="📊"><RatesPanel info={info} onUpgrade={upgrade} /></Accordion>
      <Accordion title="Affected Layer" icon="🗂️"><RisksPanel geometry={geometry} onUpgrade={upgrade} /></Accordion>
    </View>
  );
}

function ParcelView({ parcel }: { parcel: Parcel }) {
  const { saved, saving, toggle } = useSaveParcel(parcel);
  const [copied, setCopied] = useState(false);
  const [share, setShare] = useState(false);
  const c = parcel.coordinates;
  const geometry = useMemo(() => pointGeometry(c.lng, c.lat), [c.lng, c.lat]);
  const info = useMemo(() => parcelInfo(parcel), [parcel]);
  useEffect(() => setShare(false), [parcel]);

  const copy = async () => {
    await Clipboard.setStringAsync(`${c.lng.toFixed(6)}, ${c.lat.toFixed(6)}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <Pressable onPress={toggle} disabled={saving} style={[s.save, saved && s.saveOn]}>
        <Bookmark size={16} color={saved ? '#fff' : C.purple} fill={saved ? '#fff' : 'none'} />
        <Text style={[s.saveText, saved && { color: '#fff' }]}>{saving ? 'Saving…' : saved ? 'Plot Saved' : 'Save Plot'}</Text>
      </Pressable>

      <View style={s.coordRow}>
        <Pressable onPress={copy} style={s.coordBtn}>
          <Text style={s.coord}>{c.lng.toFixed(6)}°, {c.lat.toFixed(6)}°</Text>
          {copied ? <Check size={14} color="#22c55e" /> : <Copy size={14} color="#cbd5e1" />}
        </Pressable>
        <Pressable onPress={() => setShare(!share)} style={[s.shareBtn, share && s.shareOn]}>
          <Share2 size={14} color={share ? '#9333ea' : '#475569'} />
          <Text style={[s.shareText, share && { color: '#9333ea' }]}>Share</Text>
        </Pressable>
      </View>

      {parcel.authority && (
        <View style={s.authority}>
          <Text style={s.authName}>{parcel.authority.name || '—'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            <View style={{ flex: 1 }}><Text style={s.small}>Category</Text><Text style={s.meta}>{parcel.authority.category || '—'}</Text></View>
            <View style={{ flex: 1 }}><Text style={s.small}>District</Text><Text style={s.meta}>{parcel.authority.district || '—'}</Text></View>
          </View>
        </View>
      )}

      {share && <ShareLocationCard lat={c.lat} lng={c.lng} onClose={() => setShare(false)} />}
      <InsightBlocks info={info} geometry={geometry} />
    </>
  );
}

const centerOf = (pts: [number, number][]): [number, number] => {
  const lngs = pts.map((p) => p[0]); const lats = pts.map((p) => p[1]);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
};

function ToolsView({ active }: { active: boolean }) {
  const m = useMapState();
  const [tab, setTab] = useState<'kml' | 'draw'>('kml');
  // KML
  const [kml, setKml] = useState<{ name: string; features: KmlFeature[] } | null>(null);
  const [kmlInfo, setKmlInfo] = useState<ParcelInfo | null>(null);
  const [kmlError, setKmlError] = useState<string | null>(null);
  // Draw
  const [mode, setMode] = useState<DrawMode>(null);
  const [pts, setPts] = useState<[number, number][]>([]);
  const [shape, setShape] = useState<{ type: Exclude<DrawMode, null>; pts: [number, number][] } | null>(null);
  const [drawInfo, setDrawInfo] = useState<ParcelInfo | null>(null);
  const ptsRef = useRef(pts);
  ptsRef.current = pts;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const infoAt = async (lngLat: [number, number]) => {
    const point = await m.project(lngLat);
    if (!point) return null;
    const p = await m.parcelAt(point, lngLat);
    return p?.gut ? parcelInfo(p) : null;
  };

  // Clean up the map when the sheet closes
  useEffect(() => {
    if (active) return;
    setMode(null); setPts([]); setShape(null); setDrawInfo(null);
    setKml(null); setKmlInfo(null);
    m.setOverlay('draw', null); m.setOverlay('kml', null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Drawing claims map taps
  useEffect(() => {
    if (!active || tab !== 'draw' || !mode) return;
    return m.claimPress(async ({ lngLat }) => {
      if (modeRef.current === 'point') {
        setShape({ type: 'point', pts: [lngLat] });
        setDrawInfo(await infoAt(lngLat));
      } else {
        setPts((p) => [...p, lngLat]);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, tab, mode]);

  // Draw overlay
  useEffect(() => {
    if (tab !== 'draw') { m.setOverlay('draw', null); return; }
    const color = (shape?.type ?? mode) === 'line' ? '#f97316' : (shape?.type ?? mode) === 'polygon' ? '#22c55e' : C.purple;
    const p = shape && shape.type !== 'point' ? shape.pts : shape?.pts ?? pts;
    const type = shape?.type ?? mode;
    m.setOverlay('draw', p.length ? {
      color, points: type === 'polygon' && shape ? [] : p, dashed: !shape,
      line: type !== 'point' && p.length >= 2 ? (type === 'polygon' && p.length >= 3 ? [...p, p[0]] : p) : null,
      polygon: type === 'polygon' && p.length >= 3 ? [...p, p[0]] : null,
    } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, shape, mode, tab]);

  const startMode = (next: DrawMode) => {
    setPts([]); setShape(null); setDrawInfo(null);
    setKml(null); setKmlInfo(null); m.setOverlay('kml', null);
    setMode(next);
  };

  const finish = async () => {
    const p = ptsRef.current;
    if (mode === 'line' && p.length < 2) return;
    if (mode === 'polygon' && p.length < 3) return;
    setShape({ type: mode!, pts: p });
    setMode(null); setPts([]);
    setDrawInfo(await infoAt(centerOf(p)));
  };

  const drawGeometry: Geometry | null = useMemo(() => {
    if (!shape) return null;
    if (shape.type === 'point') return pointGeometry(shape.pts[0][0], shape.pts[0][1]);
    if (shape.type === 'line') return { type: 'LineString', coordinates: shape.pts };
    return { type: 'Polygon', coordinates: [[...shape.pts, shape.pts[0]]] };
  }, [shape]);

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
      setShape(null); setDrawInfo(null); setMode(null); setPts([]);
      setKml({ name: asset.name, features });
      setKmlInfo(null);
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
      setTimeout(async () => setKmlInfo(await infoAt(centerOf(all))), 1800);
    } catch {
      setKmlError('Could not read this file');
    }
  };

  const removeKml = () => { setKml(null); setKmlInfo(null); m.setOverlay('kml', null); };

  return (
    <>
      <View style={s.tabs}>
        {([['kml', '📂 Upload KML'], ['draw', '🗺️ Draw on Map']] as const).map(([id, label]) => (
          <Pressable key={id} onPress={() => { setTab(id); if (id === 'draw' && !mode && !shape) startMode('point'); if (id === 'kml') startMode(null); }}
            style={[s.tab, tab === id && s.tabOn]}>
            <Text style={[s.tabText, tab === id && { color: '#7e22ce' }]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'kml' ? (
        <>
          {!kml ? (
            <Pressable onPress={upload} style={s.upload}>
              <Upload size={16} color={C.purple} />
              <Text style={s.uploadText}>Tap to Upload KML</Text>
            </Pressable>
          ) : (
            <View style={s.file}>
              <Text style={{ fontSize: 12 }}>📄</Text>
              <Text style={s.fileName} numberOfLines={1}>{kml.name}</Text>
              <Pressable onPress={upload} style={s.replace}><Text style={s.replaceText}>Replace</Text></Pressable>
              <Pressable onPress={removeKml} hitSlop={8}><X size={14} color="#f87171" /></Pressable>
            </View>
          )}
          {!!kmlError && <Text style={s.err}>{kmlError}</Text>}
          {kml ? <InsightBlocks info={kmlInfo} geometry={kmlGeometry} /> : <Text style={s.hint}>No KML files uploaded yet</Text>}
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([['point', 'Point', '#3b82f6'], ['line', 'Line', '#f97316'], ['polygon', 'Polygon', '#22c55e']] as const).map(([id, label, color]) => {
              const on = mode === id;
              return (
                <Pressable key={id} onPress={() => startMode(on ? null : id)} style={[s.draw, on && { borderColor: color, backgroundColor: `${color}14` }]}>
                  <MapPin size={18} color={color} />
                  <Text style={[s.drawText, { color: on ? color : '#4b5563' }]}>{on ? 'Cancel' : label}</Text>
                </Pressable>
              );
            })}
          </View>
          {mode && (
            <View style={s.drawing}>
              <Text style={s.drawingText}>
                {mode === 'point' ? 'Tap on map to place a point' : `Tap to add points (${pts.length} added)`}
              </Text>
              {mode !== 'point' && pts.length >= (mode === 'line' ? 2 : 3) && (
                <Pressable onPress={finish} style={s.finish}><Text style={s.finishText}>Finish</Text></Pressable>
              )}
            </View>
          )}
          {shape ? (
            <>
              <Text style={s.label}>Drawn Shape Data</Text>
              <InsightBlocks info={drawInfo} geometry={drawGeometry} />
            </>
          ) : !mode && <Text style={s.hint}>Select a draw tool above to begin</Text>}
        </>
      )}
    </>
  );
}

const s = StyleSheet.create({
  gate: { alignItems: 'center', gap: 8, paddingVertical: 20 },
  gateIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#faf5ff', alignItems: 'center', justifyContent: 'center' },
  gateTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#334155' },
  gateText: { fontSize: 12, color: '#94a3b8', fontFamily: fonts.regular },
  tick: { fontSize: 12, color: '#4b5563', fontFamily: fonts.regular },
  acc: { borderWidth: 1, borderColor: '#f1f5f9', borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  accHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: '#fafafa' },
  accTitle: { fontSize: 13, fontFamily: fonts.bold, color: '#374151' },
  save: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 40, borderRadius: 12, borderWidth: 1.5, borderColor: '#e9d5ff' },
  saveOn: { backgroundColor: C.purple, borderColor: C.purple },
  saveText: { fontSize: 13, fontFamily: fonts.bold, color: '#9333ea' },
  coordRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#f1f5f9', borderRadius: 12, paddingRight: 6 },
  coordBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  coord: { flex: 1, fontSize: 12, fontFamily: 'monospace', color: '#475569' },
  shareBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0' },
  shareOn: { borderColor: '#c084fc', backgroundColor: '#faf5ff' },
  shareText: { fontSize: 12, fontFamily: fonts.bold, color: '#475569' },
  authority: { borderWidth: 1, borderColor: '#f1f5f9', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  authName: { fontSize: 14, fontFamily: fonts.bold, color: '#334155' },
  small: { fontSize: 10, color: '#4b5563', fontFamily: fonts.regular },
  meta: { fontSize: 12, fontFamily: fonts.semibold, color: '#475569' },
  tabs: { flexDirection: 'row', backgroundColor: '#f3f4f6', borderRadius: 12, padding: 4, gap: 4 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  tabOn: { backgroundColor: '#fff', elevation: 2 },
  tabText: { fontSize: 12, fontFamily: fonts.bold, color: '#6b7280' },
  upload: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', borderColor: '#e9d5ff', backgroundColor: '#faf5ff' },
  uploadText: { fontSize: 14, fontFamily: fonts.bold, color: '#9333ea' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#f3e8ff', backgroundColor: '#faf5ff' },
  fileName: { flex: 1, fontSize: 12, fontFamily: fonts.semibold, color: '#374151' },
  replace: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: '#f3e8ff' },
  replaceText: { fontSize: 11, fontFamily: fonts.bold, color: '#9333ea' },
  err: { fontSize: 12, color: '#dc2626', fontFamily: fonts.semibold, textAlign: 'center' },
  hint: { fontSize: 12, color: '#9ca3af', textAlign: 'center', paddingVertical: 8, fontFamily: fonts.regular },
  draw: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: 12, borderWidth: 2, borderColor: '#e5e7eb' },
  drawText: { fontSize: 12, fontFamily: fonts.bold },
  drawing: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: 'rgba(168,85,247,0.08)', borderWidth: 1, borderColor: 'rgba(168,85,247,0.2)' },
  drawingText: { flex: 1, fontSize: 12, fontFamily: fonts.semibold, color: '#7e22ce' },
  finish: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: '#9333ea' },
  finishText: { color: '#fff', fontSize: 11, fontFamily: fonts.bold },
  label: { fontSize: 10, fontFamily: fonts.bold, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 1 },
});
