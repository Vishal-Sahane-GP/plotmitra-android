import { useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { LogOut } from 'lucide-react-native';
import { C, usePresence, useBackClose } from '@/components/ui';
import { fonts } from '@/lib/fonts';

/**
 * "Log out?" confirmation over the Account page (user's request, 2026-12-11).
 * Cancel, a tap on the dimmed background or the back button closes it; "Log out" runs onConfirm,
 * with a spinner and both buttons disabled meanwhile, so it can't be tapped twice.
 */
export function LogoutConfirm({ visible, onCancel, onConfirm }: {
  visible: boolean; onCancel: () => void; onConfirm: () => Promise<void>;
}) {
  const { mounted, anim } = usePresence(visible);
  const [busy, setBusy] = useState(false);
  const cancel = () => { if (!busy) onCancel(); };
  useBackClose(visible, cancel);

  if (!mounted) return null;

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.wrap, { opacity: anim }]}>
      <Pressable style={[StyleSheet.absoluteFill, s.dim]} onPress={cancel} accessibilityLabel="Cancel" />
      <Animated.View accessibilityViewIsModal style={[s.card, { transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }]}>
        <View style={s.icon}><LogOut size={22} color={C.red} strokeWidth={2.2} /></View>
        <Text style={s.title}>Log out?</Text>
        <Text style={s.text}>You'll need your mobile number and OTP to log in again.</Text>
        <View style={s.buttons}>
          <Pressable onPress={cancel} disabled={busy}
            style={({ pressed }) => [s.btn, s.cancel, (pressed || busy) && { opacity: 0.6 }]}>
            <Text style={s.cancelText}>Cancel</Text>
          </Pressable>
          <Pressable onPress={confirm} disabled={busy} accessibilityLabel="Log out"
            style={({ pressed }) => [s.btn, s.logout, pressed && { opacity: 0.85 }]}>
            {busy && <ActivityIndicator size="small" color="#fff" />}
            <Text style={s.logoutText}>{busy ? 'Logging out…' : 'Log out'}</Text>
          </Pressable>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { zIndex: 70, elevation: 30, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  dim: { backgroundColor: 'rgba(20,24,31,0.45)' },
  card: {
    alignSelf: 'stretch', backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 20,
    alignItems: 'center', elevation: 12,
    shadowColor: '#141828', shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 10 },
  },
  icon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#fef2f2', alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 14, fontSize: 17, fontFamily: fonts.bold, color: C.dark },
  text: { marginTop: 6, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular, color: C.faint, textAlign: 'center' },
  buttons: { marginTop: 20, flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  btn: { flex: 1, height: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  cancel: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border },
  cancelText: { fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  logout: { backgroundColor: C.red },
  logoutText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
});
