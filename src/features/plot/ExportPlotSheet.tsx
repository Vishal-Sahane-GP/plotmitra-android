import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, Lock } from 'lucide-react-native';
import { C, CloseButton, Handle, Sheet } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { isLockError } from '@/lib/planRequest';
import { isPlanActive } from '@/lib/plans';
import type { Parcel } from '@/lib/types';
import { useAuth } from '@/auth/AuthContext';
import { usePlotDownload, type FileKind } from './usePlotDownload';

const OPTIONS: { id: FileKind; icon: string; title: string; desc: string; button: string }[] = [
  { id: 'pdf', icon: 'PDF', title: 'Property report', desc: 'Zoning, owners, rates, map — client-ready', button: 'Download PDF' },
  { id: 'dppdf', icon: 'DP', title: 'DP plan PDF', desc: 'Plot on the Development Plan map', button: 'Download DP PDF' },
  { id: 'kml', icon: 'KML', title: 'Boundary for Google Earth', desc: 'Plot polygon with gut attributes', button: 'Download KML' },
];

export function ExportPlotSheet({ visible, parcel, bottom, onClose }: {
  visible: boolean; parcel: Parcel | null; bottom: number; onClose: () => void;
}) {
  return (
    <Sheet visible={visible && !!parcel} onClose={onClose} bottom={bottom} maxHeight="80%" zIndex={54}>
      {parcel && visible && <Body parcel={parcel} onClose={onClose} />}
    </Sheet>
  );
}

// Mounted per open, so each open starts with fresh download state
function Body({ parcel, onClose }: { parcel: Parcel; onClose: () => void }) {
  const { user } = useAuth();
  const planKnown = !!user;
  // Exports work on Basic and Pro; expired plans count as Free
  const included = planKnown && ['Basic', 'Pro'].includes(user!.plan_name) && isPlanActive(user);
  const isFree = planKnown && !included;

  const [selected, setSelected] = useState<FileKind>('pdf');
  const downloads = {
    pdf: usePlotDownload(parcel, 'pdf'),
    dppdf: usePlotDownload(parcel, 'dppdf'),
    kml: usePlotDownload(parcel, 'kml'),
  };
  const current = downloads[selected];
  const option = OPTIONS.find((o) => o.id === selected)!;
  const [doneId, setDoneId] = useState<FileKind | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const done = doneId === selected;
  const upgrade = () => events.openPayment.emit();

  const go = async () => {
    if (isFree) { upgrade(); return; }
    if (current.loading || done) return;
    const id = selected;
    if (await current.download()) {
      setDoneId(id);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setDoneId(null), 3000);
    }
  };

  const place = parcel.villageEn || parcel.village;
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 18 }}>
      <Handle />
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Export plot</Text>
          <Text style={s.sub} numberOfLines={1}>Gut {parcel.gut || '—'}{place ? ` · ${place}` : ''}</Text>
        </View>
        <CloseButton onPress={onClose} />
      </View>

      <View style={{ marginTop: 14, gap: 8 }}>
        {OPTIONS.map((o) => {
          const active = selected === o.id;
          const locked = isLockError(downloads[o.id].error);
          return (
            <Pressable key={o.id} onPress={() => { if (o.id !== selected) setDoneId(null); setSelected(o.id); }}
              style={[s.option, active && s.optionActive]}>
              <View style={[s.icon, active && { backgroundColor: C.blue }]}>
                <Text style={[s.iconText, active && { color: '#fff' }]}>{o.icon}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.optTitle}>{o.title}</Text>
                <Text style={s.optDesc}>{o.desc}</Text>
              </View>
              {locked ? <Lock size={16} color={C.red} strokeWidth={2.6} /> : planKnown && (
                <Text style={[s.badge, included ? s.badgeIn : s.badgeOut]}>{included ? 'INCLUDED' : 'BASIC'}</Text>
              )}
            </Pressable>
          );
        })}
      </View>

      <Pressable onPress={go} disabled={current.loading}
        style={[s.cta, { backgroundColor: done ? C.green : C.blue }, current.loading && { opacity: 0.7 }]}>
        {current.loading && <ActivityIndicator color="#fff" />}
        {done && <Check size={18} color="#fff" strokeWidth={2.6} />}
        <Text style={s.ctaText}>
          {isFree ? 'Upgrade to Basic to export' : done ? 'Downloaded' : current.loading ? 'Generating…' : option.button}
        </Text>
      </Pressable>

      {current.error && (isLockError(current.error) ? (
        <View style={s.lockRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Lock size={14} color="#b3161c" strokeWidth={2.6} />
            <Text style={s.lockText}>
              {current.error === 'FREE_TRIAL_EXPIRED' ? 'Your free trial has ended' : "Your plan doesn't include this download"}
            </Text>
          </View>
          <Pressable onPress={upgrade} style={s.plansBtn}><Text style={s.plansText}>See plans</Text></Pressable>
        </View>
      ) : <Text style={s.err}>Download failed. Try again.</Text>)}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  sub: { marginTop: 2, fontSize: 13, color: C.muted, fontFamily: fonts.regular },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff' },
  optionActive: { borderColor: C.blue, backgroundColor: '#f5f8fd' },
  icon: { width: 44, height: 44, borderRadius: 10, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 11, fontFamily: fonts.extrabold, color: C.muted },
  optTitle: { fontSize: 15, fontFamily: fonts.bold, color: C.dark },
  optDesc: { fontSize: 12, color: C.muted, fontFamily: fonts.regular },
  badge: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 0.4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
  badgeIn: { backgroundColor: '#e7f6ec', color: C.green },
  badgeOut: { backgroundColor: '#fdecec', color: '#b3161c' },
  cta: { marginTop: 14, height: 52, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctaText: { color: '#fff', fontSize: 15, fontFamily: fonts.bold },
  lockRow: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, backgroundColor: '#fdecec', padding: 10, paddingHorizontal: 12 },
  lockText: { flex: 1, fontSize: 13, fontFamily: fonts.semibold, color: '#b3161c' },
  plansBtn: { height: 36, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.blue, justifyContent: 'center' },
  plansText: { color: '#fff', fontSize: 13, fontFamily: fonts.bold },
  err: { marginTop: 10, textAlign: 'center', fontSize: 12, color: '#b3161c', fontFamily: fonts.regular },
});
