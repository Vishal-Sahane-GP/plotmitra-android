import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Lock } from 'lucide-react-native';
import { Button, C, CloseButton, Handle, Sheet, SectionLabel, Switch } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { isPro } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import { OVERLAY_KEYS, type LayerVisibility } from '@/map/layers';
import { useMapState } from '@/map/MapContext';

const OVERLAYS: { key: keyof LayerVisibility; name: string; swatch: string | [string, string] }[] = [
  { key: 'redlineBlueline', name: 'Redline Blueline', swatch: ['#ef4444', '#3b82f6'] },
  { key: 'congestedArea', name: 'Congested Area', swatch: '#f97316' },
  { key: 'hillStation', name: 'Hill Station', swatch: '#22c55e' },
  { key: 'todZones', name: 'TOD Zones', swatch: '#f43f5e' },
  { key: 'riverMh', name: 'River MH', swatch: '#42A5F5' },
  { key: 'waterbody', name: 'Water Body', swatch: '#00897B' },
  { key: 'authorities', name: 'Maharashtra Authorities', swatch: '#7b2cbf' },
];

function Swatch({ color, size = 12 }: { color: string | [string, string]; size?: number }) {
  if (Array.isArray(color)) {
    return (
      <View style={[s.swatch, { width: size, height: size, flexDirection: 'row', overflow: 'hidden' }]}>
        <View style={{ flex: 1, backgroundColor: color[0] }} /><View style={{ flex: 1, backgroundColor: color[1] }} />
      </View>
    );
  }
  return <View style={[s.swatch, { width: size, height: size, backgroundColor: color }]} />;
}

function Row({ swatch, name, value, onChange, first }: {
  swatch: string | [string, string]; name: string; value: boolean; onChange: (v: boolean) => void; first?: boolean;
}) {
  return (
    <View style={[s.row, !first && s.rowSep]}>
      <Swatch color={swatch} />
      <Text style={s.name} numberOfLines={1}>{name}</Text>
      <Switch value={value} onChange={onChange} label={name} />
    </View>
  );
}

export function DpLayersSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { isLoggedIn, user } = useAuth();
  const m = useMapState();
  const pro = isPro(user);
  const allOn = OVERLAY_KEYS.every((k) => m.visibility[k]);

  return (
    <Sheet visible={visible} onClose={onClose} zIndex={60}>
      <Handle />
      <View style={s.header}>
        <Text style={s.title}>Development Plans</Text>
        <CloseButton onPress={onClose} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
        <SectionLabel style={{ paddingTop: 16, paddingBottom: 8 }}>Plans</SectionLabel>
        <Row first name="DP Layers" swatch={['#fdf02a', '#8fff36']} value={m.dpVisible} onChange={m.setDpVisible} />
        <Row name="Regional Plan" swatch={['#4ade80', '#60a5fa']} value={m.visibility.rp} onChange={(v) => m.setLayer('rp', v)} />
        <Row name="Contour Lines" swatch="#c17a3a" value={m.visibility.contour} onChange={(v) => m.setLayer('contour', v)} />
        <Row name="Admin Boundaries" swatch="#ff6600" value={m.visibility.allFeatures} onChange={(v) => m.setLayer('allFeatures', v)} />

        <View style={s.overlayHead}>
          <SectionLabel>Restriction overlays</SectionLabel>
          <Text style={s.pro}>PRO</Text>
          {pro && (
            <View style={s.master}>
              <Text style={s.masterText}>Overlay</Text>
              <Switch value={allOn} onChange={m.setOverlays} label="Overlay" />
            </View>
          )}
        </View>
        {pro ? (
          OVERLAYS.map((o, i) => (
            <Row key={o.key} first={i === 0} name={o.name} swatch={o.swatch} value={m.visibility[o.key]} onChange={(v) => m.setLayer(o.key, v)} />
          ))
        ) : (
          <View style={s.lock}>
            <View style={s.lockIcon}><Lock size={20} color={C.red} /></View>
            <Text style={s.lockTitle}>Upgrade to Pro to unlock Overlay layers</Text>
            <View style={{ alignSelf: 'stretch', gap: 6, paddingHorizontal: 8 }}>
              {OVERLAYS.map((o) => (
                <View key={o.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Swatch color={o.swatch} size={10} />
                  <Text style={s.lockItem}>{o.name}</Text>
                </View>
              ))}
            </View>
            <Button label={isLoggedIn ? 'Upgrade to Pro 👑' : 'Login to Continue'} style={{ marginTop: 4, paddingHorizontal: 20, height: 44 }}
              onPress={() => { if (!isLoggedIn) { onClose(); events.openLogin.emit(); } else events.openPayment.emit(); }} />
          </View>
        )}
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  title: { fontSize: 16, fontFamily: fonts.extrabold, color: C.dark },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 46 },
  rowSep: { borderTopWidth: 1, borderTopColor: C.line },
  name: { flex: 1, fontSize: 14, fontFamily: fonts.semibold, color: C.dark },
  swatch: { borderRadius: 3, borderWidth: 1, borderColor: 'rgba(20,24,31,0.08)' },
  overlayHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 16, paddingBottom: 8 },
  pro: { fontSize: 10, fontFamily: fonts.bold, color: '#b3161c', backgroundColor: '#fdecec', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, overflow: 'hidden' },
  master: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 8 },
  masterText: { fontSize: 12, fontFamily: fonts.semibold, color: C.muted },
  lock: { borderWidth: 1, borderColor: C.border, borderRadius: 16, alignItems: 'center', gap: 8, paddingVertical: 22, paddingHorizontal: 18 },
  lockIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fdecec', alignItems: 'center', justifyContent: 'center' },
  lockTitle: { fontSize: 16, fontFamily: fonts.bold, color: C.dark, textAlign: 'center' },
  lockItem: { fontSize: 13, color: C.muted, fontFamily: fonts.regular },
});
