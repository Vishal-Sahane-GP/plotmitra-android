import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { C, usePresence, useBackClose } from '@/components/ui';
import { fonts } from '@/lib/fonts';

/**
 * "Account settings" (Account page row, user's choice 2026-12-23; not in the design, so it uses the Account page's look).
 * Shown over the Account page rather than as its own route, so Delete account opens and closes exactly as before:
 * back from the delete page comes back here, and a deleted account still ends on the Welcome screen.
 */
export function AccountSettingsPage({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { mounted, anim } = usePresence(visible);
  useBackClose(visible, onClose);

  if (!mounted) return null;
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });

  return (
    <Animated.View style={[s.page, { opacity: anim, transform: [{ translateX }] }]}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }}>
        <View style={s.head}>
          <Pressable onPress={onClose} style={s.back} accessibilityLabel="Back"><ChevronLeft size={16} color={C.dark} /></Pressable>
          <Text style={s.title}>Account settings</Text>
        </View>

        {/* Moved here from the Account page, unchanged */}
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
      </ScrollView>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#eef3fb' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  delete: { backgroundColor: '#fff', borderWidth: 1, borderStyle: 'dashed', borderColor: '#f3a6a9', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  deleteTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  deleteTitle: { fontSize: 13.5, fontFamily: fonts.semibold, color: C.red },
  deleteSub: { marginTop: 2, fontSize: 11.5, color: C.faint, fontFamily: fonts.regular },
});
