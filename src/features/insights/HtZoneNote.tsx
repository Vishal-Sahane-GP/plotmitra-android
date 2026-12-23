import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { ChevronDown, Zap } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import { ELECTRIC_NOTE, joinTypes, kilovolts, metres, type HtZone } from '@/map/electricInfo';

// "Electric line zone" on the plot card and in Land Insights, as the web app (plotmitrafront HtZoneNote.jsx): shown
// when the tapped point is inside an electric_layer buffer (parcel.htZones, from the tap lookup; only while the
// Electric Lines layer is on). Tap it for the details. As on the restriction card, the line and its towers are one
// block: Type ("Transmission line, tower"), Voltage, Buffer distance, each value once.

const INK = '#14181f';
const AMBER = '#92400e';

/** Every different value of one detail, in the order met */
const valuesOf = (zones: HtZone[], key: keyof HtZone, format: (v: string) => string) =>
  [...new Set(zones.map((z) => z[key]).filter((v): v is string => !!v).map(format))];

export function HtZoneNote({ zones, style }: { zones?: HtZone[] | null; style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState(false);
  if (!zones?.length) return null;
  const types = valuesOf(zones, 'type', String);
  const voltages = valuesOf(zones, 'voltage', kilovolts).join(', ');
  const buffers = valuesOf(zones, 'buffer', metres).join(', ');
  const rows = ([['Type', types.length ? joinTypes(types) : null], ['Voltage', voltages], ['Buffer distance', buffers]] as const)
    .filter(([, value]) => value);
  return (
    <View style={[s.card, style]}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={s.head}>
        <Zap size={16} color={AMBER} strokeWidth={2} />
        <Text style={s.title} numberOfLines={1}>Electric line zone</Text>
        {!!voltages && <Text style={s.volts} numberOfLines={1}>{voltages}</Text>}
        <ChevronDown size={14} color={AMBER} strokeWidth={2.4} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open && (
        <View style={s.body}>
          {rows.length > 0 && (
            <View style={s.rows}>
              {rows.map(([label, value]) => (
                <View key={label} style={s.row}>
                  <Text style={s.label}>{label}</Text>
                  <Text style={s.value}>{value}</Text>
                </View>
              ))}
            </View>
          )}
          <Text style={s.note}>The point you tapped is inside this zone. {ELECTRIC_NOTE}</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 12, backgroundColor: '#fef6d8' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 12 },
  title: { flex: 1, minWidth: 0, fontSize: 13, color: AMBER, fontFamily: fonts.bold },
  volts: { maxWidth: 110, fontSize: 11, color: AMBER, fontFamily: fonts.extrabold },
  body: { paddingHorizontal: 12, paddingBottom: 10 },
  rows: { borderTopWidth: 1, borderTopColor: 'rgba(146,64,14,0.18)', paddingVertical: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  label: { fontSize: 12, lineHeight: 20, color: '#6b7380', fontFamily: fonts.regular },
  value: { flexShrink: 1, textAlign: 'right', fontSize: 12, lineHeight: 20, color: INK, fontFamily: fonts.semibold },
  note: { fontSize: 11, lineHeight: 16, color: '#6b7380', fontFamily: fonts.regular },
});
