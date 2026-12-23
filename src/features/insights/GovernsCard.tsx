import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Landmark } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import { governanceOf } from '@/lib/governance';
import type { Parcel } from '@/lib/types';
import { GovernsSheet } from './GovernsSheet';

/**
 * "Who governs this land?" card in Land Insights (PlotMitra Prototype v2): same look as the other summary cards
 * (icon box, grey question, bold answer), "Pirangut Gram Panc…  Rural area" and a › that opens its own sheet.
 * Hidden when the plot was not looked up on the map (e.g. opened from a bookmark): see governanceOf.
 */
export function GovernsCard({ parcel, banner = false, open: openProp, onOpenChange, onOpened }: {
  parcel: Parcel;
  /** design2's first Land Insights row: one line tinted in the area type's colour (icon, name, ›), no icon box */
  banner?: boolean;
  /** Controlled by the map screen when given (the plot card's chip opens it); otherwise the card's own state */
  open?: boolean; onOpenChange?: (open: boolean) => void;
  /** The sheet opened, from the card or the plot card's chip (analytics only) */
  onOpened?: () => void;
}) {
  const gov = useMemo(() => governanceOf(parcel), [parcel]);
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = !!onOpenChange;
  const open = controlled ? !!openProp : ownOpen;
  const setOpen = controlled ? onOpenChange : setOwnOpen;
  const openedRef = useRef(onOpened);
  useEffect(() => { openedRef.current = onOpened; });
  useEffect(() => { if (open && gov) openedRef.current?.(); }, [open, gov]);
  if (!gov) return null;
  const sheet = <GovernsSheet gov={gov} parcel={parcel} visible={open} onClose={() => setOpen(false)} />;
  if (banner) return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Who governs this land? ${gov.label}`}
        style={({ pressed }) => [b.wrap, { backgroundColor: gov.bg }, pressed && { opacity: 0.8 }]}>
        <Landmark size={18} color={gov.c} strokeWidth={2} />
        <Text style={b.value} numberOfLines={1}>{gov.label}</Text>
        <ChevronRight size={16} color={gov.c} strokeWidth={2.2} />
      </Pressable>
      {sheet}
    </>
  );
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Who governs this land? ${gov.name}, ${gov.type}`}
        style={({ pressed }) => [s.card, pressed && { backgroundColor: '#f7f9fc' }]}>
        <View style={s.icon}><Landmark size={16} color={BLUE} strokeWidth={2} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.label}>Who governs this land?</Text>
          <View style={s.row}>
            <Text style={s.value} numberOfLines={1}>{gov.name}</Text>
            <Text style={s.sub}>{gov.type}</Text>
          </View>
        </View>
        <ChevronRight size={18} color="#9aa1ab" strokeWidth={2.2} />
      </Pressable>
      {sheet}
    </>
  );
}

const BLUE = '#004aad';

// design2 row (dc-tpl 537): padding 9 12, radius 12, gap 8, no border; name 13 ExtraBold
const b = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12 },
  value: { flex: 1, minWidth: 0, fontSize: 13, fontFamily: fonts.extrabold, color: '#14181f' },
});

// design.html's "Who governs this land?" card (same values as LandInsightsSheet's card styles)
const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10,
    borderWidth: 1, borderColor: '#e6e9ee', borderRadius: 12, backgroundColor: '#fff',
  },
  icon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eef3fb' },
  label: { fontSize: 11, fontFamily: fonts.bold, color: '#6b7380' },
  // Name and area type on one baseline, 6 apart; the name is cut with "…", the type never
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 2 },
  value: { flexShrink: 1, fontSize: 15, fontFamily: fonts.extrabold, color: '#14181f' },
  sub: { flexShrink: 0, fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
});
