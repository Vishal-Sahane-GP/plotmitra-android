import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, Check, CheckCircle2, ChevronLeft, Smartphone } from 'lucide-react-native';
import { useAuth } from '@/auth/AuthContext';
import { OtpInput, type OtpInputHandle } from '@/components/OtpInput';
import { C, useBackClose } from '@/components/ui';
import { ApiError, authApi } from '@/lib/api';
import { OTP_LENGTH, OTP_RESEND_SECONDS } from '@/lib/config';
import { fonts } from '@/lib/fonts';
import { prefetchBookmarks } from '@/lib/bookmarks';
import { clearConsentPending } from '@/lib/consentApi';
import { isPlanActive } from '@/lib/plans';
import { clearAuth } from '@/lib/storage';

/**
 * Delete account (Account page → "Delete account"). Full page, same look as the Account page.
 * warn (tick "I understand" → Continue → "Verify it's you" popup → Send OTP)
 * → OTP sent to the user's own number (same send-otp as login) → DELETE /auth/account { otp } → done.
 */

const RED = C.red;
const FAILED = "Couldn't delete your account. Please try again.";

/** Server's own message for network problems and 4xx (e.g. wrong OTP); our text for 404 / 5xx */
const msg = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.status < 500 && e.status !== 404 ? e.message : fallback;

export default function DeleteAccount() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();

  const [step, setStep] = useState<'warn' | 'otp' | 'done'>('warn');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [timer, setTimer] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const otpRef = useRef<OtpInputHandle>(null);

  // The backend stores "91XXXXXXXXXX"; send-otp takes the 10-digit number, as on the login screen
  const mobile10 = (user?.mobile ?? '').replace(/\D/g, '').slice(-10);
  const shown = mobile10 ? `+91 ${mobile10.slice(0, 5)} ${mobile10.slice(5)}` : 'your mobile number';
  const shownPlain = mobile10 ? `+91${mobile10}` : 'your account';
  const paidPlan = isPlanActive(user) && user?.expires_at
    ? `${user.plan_name} plan (active until ${new Date(user.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })})`
    : null;

  // Only for the "Saved plots (n)" line on the warning
  useEffect(() => {
    prefetchBookmarks().then((l) => setSavedCount(l.length)).catch(() => {});
  }, []);

  useEffect(() => {
    if (timer <= 0) return;
    const t = setTimeout(() => setTimer((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [timer]);

  useEffect(() => {
    if (step !== 'otp') return;
    const t = setTimeout(() => otpRef.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [step]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/map'));

  /** Account is gone: close this screen, then log out (which returns to the Welcome screen) */
  const finish = () => {
    close();
    logout();
  };

  const goBackToWarn = () => { setStep('warn'); setOtp(''); setError(''); setTimer(0); };

  // Android back: never while deleting; OTP step goes back to the warning; done = OK
  useBackClose(true, () => {
    if (loading) return;
    if (step === 'done') finish();
    else if (step === 'otp') goBackToWarn();
    else close();
  });

  const sendOtp = async () => {
    if (!mobile10) { setError(FAILED); return; }
    setError(''); setLoading(true);
    try {
      await authApi.sendOtp(mobile10);
      setOtp('');
      setSendOpen(false);
      setStep('otp');
      setTimer(OTP_RESEND_SECONDS);
    } catch (e) {
      setError(msg(e, 'Could not send OTP. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (timer > 0 || loading) return;
    setError(''); setOtp(''); setLoading(true);
    try {
      await authApi.sendOtp(mobile10);
      setTimer(OTP_RESEND_SECONDS);
      otpRef.current?.focus();
    } catch (e) {
      setError(msg(e, 'Could not resend OTP. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  // Deletes only on the button tap (not automatically on the 4th digit): it cannot be undone
  const confirmDelete = async () => {
    if (otp.length !== OTP_LENGTH || loading) return;
    setError(''); setLoading(true);
    try {
      await authApi.deleteAccount(otp);
      // The tokens are dead now: drop them at once (even if the app is closed before "OK"),
      // plus any Terms acceptance still waiting to be sent for this account
      await clearAuth();
      clearConsentPending();
      setStep('done');
    } catch (e) {
      setError(msg(e, FAILED));
      setOtp('');
      otpRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  const openSend = () => { setError(''); setSendOpen(true); };
  const closeSend = () => { if (!loading) { setSendOpen(false); setError(''); } };
  const headerBack = () => {
    if (loading) return;
    if (step === 'otp') goBackToWarn();
    else close();
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.page, { paddingTop: insets.top + 12 }]}>
      <View style={styles.head}>
        {step !== 'done' && (
          <Pressable onPress={headerBack} disabled={loading} style={[styles.back, loading && { opacity: 0.4 }]} accessibilityLabel={step === 'otp' ? 'Back' : 'Cancel'}>
            <ChevronLeft size={16} color={C.dark} />
          </Pressable>
        )}
        <Text style={styles.headTitle}>Delete account</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bounces={false}>
        {step === 'warn' && (
          <View style={{ gap: 12 }}>
            <View style={styles.card}>
              <View style={styles.warnIcon}><AlertTriangle size={20} color={RED} strokeWidth={2.2} /></View>
              <Text style={styles.cardTitle}>This can&apos;t be undone</Text>
              <Text style={styles.cardSub}>Deleting {shownPlain} permanently removes:</Text>
              <View style={{ gap: 8, marginTop: 4 }}>
                <Bullet text="Profile and mobile number" />
                <Bullet text={savedCount != null ? `Saved plots (${savedCount})` : 'Saved plots'} />
                <Bullet text="My Properties uploads" />
                <Bullet text="Report and download history" />
                {paidPlan && <Bullet text={`Your ${paidPlan}`} />}
              </View>
            </View>

            <Pressable
              onPress={() => setAgreed((v) => !v)}
              style={styles.checkCard}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
            >
              <View style={[styles.checkbox, agreed && styles.checkboxOn]}>
                {agreed && <Check size={14} color="#fff" strokeWidth={3} />}
              </View>
              <Text style={styles.checkLabel}>I understand my data will be deleted</Text>
            </Pressable>
          </View>
        )}

        {step === 'otp' && (
          <View style={[styles.card, { gap: 16 }]}>
            <View style={{ gap: 4 }}>
              <Text style={styles.cardTitle}>Confirm deletion</Text>
              <Text style={styles.cardSub}>Code sent to {shown}</Text>
            </View>
            <OtpInput ref={otpRef} value={otp} onChange={(v) => { setOtp(v); setError(''); }} error={!!error} />
            {!!error && <ErrorLine error={error} center />}
            {timer > 0 ? (
              <Text style={styles.muted}>Resend OTP in 0:{String(timer).padStart(2, '0')}</Text>
            ) : (
              <Pressable onPress={resend} disabled={loading} hitSlop={8} style={{ alignSelf: 'center' }}>
                <Text style={styles.link}>Resend OTP</Text>
              </Pressable>
            )}
          </View>
        )}

        {step === 'done' && (
          <View style={[styles.card, { alignItems: 'center', gap: 10 }]}>
            <View style={[styles.doneIcon]}><CheckCircle2 size={28} color="#16a34a" strokeWidth={2} /></View>
            <Text style={[styles.cardTitle, { textAlign: 'center' }]}>Account deleted</Text>
            <Text style={[styles.body, { textAlign: 'center' }]}>
              Your PlotMitra account has been deleted. You can sign up again anytime with your mobile number.
            </Text>
          </View>
        )}
      </ScrollView>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
        {step === 'warn' && (
          <>
            <RedButton label="Continue" loading={false} disabled={!agreed} onPress={openSend} />
            <Pressable onPress={close} style={({ pressed }) => [styles.button, styles.keepBtn, pressed && { transform: [{ scale: 0.98 }] }]}>
              <Text style={styles.keepText}>Keep my account</Text>
            </Pressable>
          </>
        )}
        {step === 'otp' && (
          <RedButton label="Delete my account" loading={loading} disabled={otp.length !== OTP_LENGTH} onPress={confirmDelete} />
        )}
        {step === 'done' && (
          <Pressable onPress={finish} style={({ pressed }) => [styles.button, { backgroundColor: C.dark }, pressed && { transform: [{ scale: 0.98 }] }]}>
            <Text style={styles.buttonText}>OK</Text>
          </Pressable>
        )}
      </View>

      {/* "Verify it's you" popup: Continue → here → Send OTP */}
      <Modal visible={sendOpen} transparent animationType="fade" statusBarTranslucent onRequestClose={closeSend}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeSend} accessibilityLabel="Close" />
          <View style={styles.popup}>
            <View style={styles.popupIcon}><Smartphone size={24} color={RED} strokeWidth={2} /></View>
            <Text style={styles.popupTitle}>Verify it&apos;s you</Text>
            <Text style={styles.popupSub}>We&apos;ll send a {OTP_LENGTH}-digit OTP to confirm deletion</Text>
            <View style={styles.numberPill}><Text style={styles.numberText}>{shown}</Text></View>
            {!!error && <ErrorLine error={error} center />}
            <View style={{ alignSelf: 'stretch' }}>
              <RedButton label="Send OTP" loading={loading} onPress={sendOtp} />
            </View>
            <Pressable onPress={closeSend} disabled={loading} hitSlop={8}>
              <Text style={styles.cancel}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function Bullet({ text }: { text: string }) {
  return (
    <View style={styles.bulletRow}>
      <View style={styles.dot} />
      <Text style={styles.bulletText}>{text}</Text>
    </View>
  );
}

/** Same as the login ErrorLine */
function ErrorLine({ error, center }: { error: string; center?: boolean }) {
  return (
    <View style={[styles.errorRow, center && { justifyContent: 'center' }]}>
      <Svg width={14} height={14} viewBox="0 0 20 20">
        <Path fill="#ef4444" fillRule="evenodd" clipRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" />
      </Svg>
      <Text style={styles.error}>{error}</Text>
    </View>
  );
}

function RedButton({ label, loading, disabled, onPress }: { label: string; loading: boolean; disabled?: boolean; onPress: () => void }) {
  const off = loading || disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      android_ripple={{ color: 'rgba(255,255,255,0.3)' }}
      style={({ pressed }) => [styles.button, off && { opacity: 0.55 }, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, marginBottom: 16 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  headTitle: { fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 16 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 16 },
  warnIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#fdecec', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  cardTitle: { fontSize: 16, fontFamily: fonts.bold, color: C.dark },
  cardSub: { marginTop: 6, fontSize: 12.5, lineHeight: 18, fontFamily: fonts.regular, color: C.faint },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: RED },
  bulletText: { flex: 1, fontSize: 13, fontFamily: fonts.semibold, color: C.dark },
  checkCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: '#9aa1ab', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  checkboxOn: { backgroundColor: RED, borderColor: RED },
  checkLabel: { flex: 1, fontSize: 13, fontFamily: fonts.semibold, color: C.dark },
  doneIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#dcfce7', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  body: { fontSize: 13.5, lineHeight: 20, fontFamily: fonts.regular, color: '#4b5563' },
  bottom: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  error: { flexShrink: 1, fontSize: 12, fontFamily: fonts.semibold, color: '#ef4444' },
  button: { height: 48, borderRadius: 12, backgroundColor: RED, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  buttonText: { color: '#fff', fontSize: 15, fontFamily: fonts.bold },
  keepBtn: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border },
  keepText: { color: C.dark, fontSize: 14, fontFamily: fonts.bold },
  cancel: { fontSize: 14, fontFamily: fonts.semibold, color: C.faint },
  muted: { fontSize: 13.5, fontFamily: fonts.regular, color: '#9ca3af', textAlign: 'center' },
  link: { fontSize: 13.5, fontFamily: fonts.semibold, color: '#0b4aa2' },
  backdrop: { flex: 1, backgroundColor: 'rgba(10,6,22,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  popup: { width: '100%', maxWidth: 340, backgroundColor: '#fff', borderRadius: 20, padding: 24, alignItems: 'center', gap: 12, elevation: 12 },
  popupIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#fdecec', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  popupTitle: { fontSize: 18, fontFamily: fonts.extrabold, color: C.dark },
  popupSub: { fontSize: 13, lineHeight: 19, fontFamily: fonts.regular, color: C.faint, textAlign: 'center' },
  numberPill: { alignSelf: 'stretch', backgroundColor: C.chip, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginVertical: 4 },
  numberText: { fontSize: 15, fontFamily: fonts.bold, color: C.dark, letterSpacing: 0.4 },
});
