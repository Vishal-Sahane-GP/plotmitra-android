import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { C, usePresence, useBackClose, useToast } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events, noteLoggedOut, openFeedback } from '@/lib/events';
import { prefetchBookmarks, subscribeBookmarks } from '@/lib/bookmarks';
import { isPlanActive } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import { LogoutConfirm } from './LogoutConfirm';
import { ProfileCard } from './ProfileCard';

const PLAN_DESCRIPTIONS: Record<string, string> = {
  Free: 'Map, DP overlay and plot boundaries. Upgrade for owners, history and reports.',
  Basic: 'Owners, slope tool, 10 years of imagery and reports. Pro adds restriction & NOC layers.',
  Pro: 'Everything unlocked — reports, restriction & NOC layers, priority support.',
};

export function AccountPage({ visible, onClose, onOpenSaved, savedOpen }: {
  visible: boolean; onClose: () => void; onOpenSaved: () => void; savedOpen: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { mounted, anim } = usePresence(visible);
  // "Log out?" card; while it shows, the back button closes the card, not the page
  const [logoutAsk, setLogoutAsk] = useState(false);
  useBackClose(visible && !savedOpen && !logoutAsk, onClose);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const toast = useToast();
  // Terms / Privacy row tapped: a spinner on the row until the page has opened
  const [opening, setOpening] = useState<'terms' | 'privacy' | null>(null);
  useEffect(() => {
    if (!opening) return;
    const t = setTimeout(() => setOpening(null), 1500);
    return () => clearTimeout(t);
  }, [opening]);
  const openLegal = (doc: 'terms' | 'privacy') => {
    if (opening) return;
    setOpening(doc);
    // Next frame, so the spinner shows before the page starts building
    requestAnimationFrame(() => router.push(`/legal?doc=${doc}`));
  };

  useEffect(() => {
    if (!visible) return;
    prefetchBookmarks().then((l) => setSavedCount(l.length));
    return subscribeBookmarks((l) => setSavedCount(l.length));
  }, [visible]);

  if (!mounted) return null;
  const planName = !isPlanActive(user) ? 'Free' : user?.plan_name === 'Pro' || user?.plan_name === 'Basic' ? user.plan_name : 'Free';
  const mobile = user?.mobile ? `+${user.mobile}` : '-';
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });

  return (
    <Animated.View style={[s.page, { opacity: anim, transform: [{ translateY }] }]}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }}>
        <View style={s.head}>
          <Pressable onPress={onClose} style={s.back} accessibilityLabel="Back"><ChevronLeft size={16} color={C.dark} /></Pressable>
          <Text style={s.title}>Account</Text>
        </View>

        <View style={{ gap: 12 }}>
          <ProfileCard key={user?.id ?? 'guest'} user={user} mobile={mobile} onSaved={() => toast.show('Profile updated')} />

          {user && (
            <View style={s.plan}>
              <View style={s.planTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.planKicker}>Current plan</Text>
                  <Text style={s.planName}>{planName}</Text>
                </View>
                <Pressable onPress={() => events.openPayment.emit()} style={s.upgrade}>
                  <Text style={s.upgradeText}>{planName === 'Pro' ? 'Manage' : 'Upgrade'}</Text>
                </Pressable>
              </View>
              <Text style={s.planDesc}>{PLAN_DESCRIPTIONS[planName]}</Text>
            </View>
          )}

          <View style={s.menu}>
            <Row label="Saved plots" value={savedCount != null ? String(savedCount) : undefined} onPress={onOpenSaved} first />
            <Row label="Downloaded reports" onPress={() => toast.show('Coming soon')} />
            <Row label="Language" value="English" onPress={() => toast.show('Coming soon')} />
            <Row label="Help & feedback" onPress={() => openFeedback({ source: 'profile' })} />
            <Row label="Terms & Conditions" loading={opening === 'terms'} onPress={() => openLegal('terms')} />
            <Row label="Privacy Policy" loading={opening === 'privacy'} onPress={() => openLegal('privacy')} />
            <Row label="Log out" danger onPress={() => setLogoutAsk(true)} />
          </View>

          <Pressable onPress={() => router.push('/delete-account')} accessibilityRole="button" accessibilityLabel="Delete account"
            style={({ pressed }) => [s.delete, pressed && { backgroundColor: '#fdf3f3' }]}>
            <View style={{ flex: 1 }}>
              <View style={s.deleteTitleRow}>
                <Text style={s.deleteTitle}>Delete account</Text>
              </View>
              <Text style={s.deleteSub}>Permanently remove your account and data</Text>
            </View>
            <ChevronRight size={16} color="#9aa1ab" />
          </Pressable>
        </View>
        <Text style={s.foot}>PlotMitra · Sky is the Limit</Text>
      </ScrollView>
      {toast.node}
      <LogoutConfirm visible={logoutAsk} onCancel={() => setLogoutAsk(false)}
        onConfirm={async () => { noteLoggedOut(); await logout(); setLogoutAsk(false); onClose(); }} />
    </Animated.View>
  );
}

function Row({ label, value, onPress, danger, first, loading }: {
  label: string; value?: string; onPress: () => void; danger?: boolean; first?: boolean; loading?: boolean;
}) {
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => [s.row, !first && s.rowSep, pressed && { backgroundColor: danger ? '#fdf3f3' : '#f5f6f8' }]}>
      <Text style={[s.rowLabel, danger && { color: C.red }]}>{label}</Text>
      {value != null && <Text style={s.rowValue}>{value}</Text>}
      {loading ? <ActivityIndicator size="small" color={C.blue} /> : <ChevronRight size={16} color="#9aa1ab" />}
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#eef3fb', zIndex: 56, elevation: 24 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  plan: { borderRadius: 16, backgroundColor: C.blue, padding: 16 },
  planTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  planKicker: { fontSize: 10, fontFamily: fonts.bold, letterSpacing: 0.8, textTransform: 'uppercase', color: '#bcd3f0' },
  planName: { fontSize: 18, fontFamily: fonts.extrabold, color: '#fff', marginTop: 2 },
  upgrade: { height: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.red, justifyContent: 'center' },
  upgradeText: { color: '#fff', fontSize: 12.5, fontFamily: fonts.bold },
  planDesc: { marginTop: 10, fontSize: 12, lineHeight: 17, color: '#dbe7f7', fontFamily: fonts.regular },
  menu: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 16, overflow: 'hidden' },
  row: { height: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowSep: { borderTopWidth: 1, borderTopColor: C.line },
  rowLabel: { flex: 1, fontSize: 13.5, fontFamily: fonts.semibold, color: C.dark },
  rowValue: { fontSize: 12.5, color: C.faint, fontFamily: fonts.regular },
  delete: { backgroundColor: '#fff', borderWidth: 1, borderStyle: 'dashed', borderColor: '#f3a6a9', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  deleteTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  deleteTitle: { fontSize: 13.5, fontFamily: fonts.semibold, color: C.red },
  deleteSub: { marginTop: 2, fontSize: 11.5, color: C.faint, fontFamily: fonts.regular },
  foot: { marginTop: 16, fontSize: 11, color: C.faint, textAlign: 'center', fontFamily: fonts.regular },
});
