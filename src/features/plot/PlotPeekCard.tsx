import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Bookmark, Download, Share2 } from 'lucide-react-native';
import { C, CloseButton, Handle, Sheet } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { parcelPlace, type Parcel } from '@/lib/types';
import { useAuth } from '@/auth/AuthContext';
import { ShareLocationCard } from './ShareLocationCard';
import { useSaveParcel } from './useSaveParcel';

type Props = {
  visible: boolean;
  parcel: Parcel | null;
  bottom: number;
  onViewInsights: () => void;
  onExport: () => void;
  onClose: () => void;
};

/** "Plot peek" card shown after tapping a plot */
export function PlotPeekCard({ visible, parcel, bottom, onViewInsights, onExport, onClose }: Props) {
  const { isLoggedIn } = useAuth();
  const { saved, saving, toggle } = useSaveParcel(parcel);
  const [shareOpen, setShareOpen] = useState(false);
  useEffect(() => { setShareOpen(false); }, [parcel]);

  const report = () => (isLoggedIn ? onExport() : events.openLogin.emit());
  const coords = parcel?.coordinates;

  return (
    <Sheet visible={visible && !!parcel} onClose={onClose} bottom={bottom} backdrop={false} maxHeight="70%" zIndex={51}>
      {parcel && (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
          <Handle />
          <View style={s.head}>
            <View style={{ flex: 1 }}>
              <Text style={s.kicker}>Gut No.</Text>
              <Text style={s.gut}>{parcel.gut || '—'}</Text>
              {!!parcelPlace(parcel) && <Text style={s.place} numberOfLines={1}>{parcelPlace(parcel)}</Text>}
            </View>
            <CloseButton onPress={onClose} />
          </View>

          <View style={s.actions}>
            <Pressable onPress={onViewInsights} style={[s.primary, { flex: 1.6 }]}>
              <Text style={s.primaryText}>View insights</Text>
            </Pressable>
            <Action icon={<Download size={17} color={C.dark} />} label="Report" onPress={report} />
            <Action
              icon={<Bookmark size={17} color={saved ? C.blue : C.dark} fill={saved ? C.blue : 'none'} />}
              label={saving ? 'Saving' : saved ? 'Saved' : 'Save'} active={saved} onPress={toggle} disabled={saving} />
            {coords && (
              <Action icon={<Share2 size={17} color={shareOpen ? C.blue : C.dark} />} label="Share" active={shareOpen}
                onPress={() => setShareOpen(!shareOpen)} />
            )}
          </View>

          {coords && shareOpen && (
            <View style={{ marginTop: 12 }}>
              <ShareLocationCard lat={coords.lat} lng={coords.lng} onClose={() => setShareOpen(false)} />
            </View>
          )}
        </ScrollView>
      )}
    </Sheet>
  );
}

function Action({ icon, label, onPress, active, disabled }: {
  icon: React.ReactNode; label: string; onPress: () => void; active?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled}
      style={[s.action, active && { backgroundColor: '#eaf0fa', borderColor: '#eaf0fa' }, disabled && { opacity: 0.6 }]}>
      {icon}
      <Text style={[s.actionText, active && { color: C.blue }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  kicker: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 0.9, color: C.faint, textTransform: 'uppercase' },
  gut: { fontSize: 22, fontFamily: fonts.extrabold, color: C.dark, lineHeight: 26 },
  place: { marginTop: 2, fontSize: 13, color: C.muted, fontFamily: fonts.regular },
  actions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  primary: { height: 48, borderRadius: 12, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 14, fontFamily: fonts.bold },
  action: { flex: 1, height: 48, borderRadius: 12, borderWidth: 1, borderColor: '#d9dde3', alignItems: 'center', justifyContent: 'center', gap: 2 },
  actionText: { fontSize: 11, fontFamily: fonts.semibold, color: C.dark },
});
