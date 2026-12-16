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
import Svg, { Path , Circle } from 'react-native-svg';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, ArrowLeft, Check, ChevronLeft } from 'lucide-react-native';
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
import { clearProfileDetails } from '@/features/account/ProfileCard';

/**
 * Delete account (Account page → "Delete account"). Full page, same look as the Account page.
 * warn (tick "I understand" → Continue sends the OTP to the user's own number, same send-otp as login)
 * → OTP popup over the warning (design) → DELETE /auth/account { otp } → done.
 */

const RED = C.red;
const FAILED = "Couldn't delete your account. Please try again.";

/** Server's own message for network problems and 4xx (e.g. wrong OTP); our text for 404 / 5xx */
const msg = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.status < 500 && e.status !== 404 ? e.message : fallback;

export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

export default function DeleteAccount() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();

  const [step, setStep] = useState<'warn' | 'otp' | 'done'>('warn');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [timer, setTimer] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const otpRef = useRef<OtpInputHandle>(null);

  // The backend stores "91XXXXXXXXXX"; send-otp takes the 10-digit number, as on the login screen
  const mobile10 = (user?.mobile ?? '').replace(/\D/g, '').slice(-10);
  const shown = mobile10 ? `+91 ${mobile10.slice(0, 5)} ${mobile10.slice(5)}` : 'your mobile number';
  const shownPlain = mobile10 ? `+91${mobile10}` : 'your account';
  // Design: dark note under the card when a paid plan is active
  const paidPlan = isPlanActive(user) && (user?.plan_name === 'Pro' || user?.plan_name === 'Basic') ? user.plan_name : null;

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
      if (user) clearProfileDetails(user.id);
      setStep('done');
    } catch (e) {
      setError(msg(e, FAILED));
      setOtp('');
      otpRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  // OTP popup: ←, Android back or a tap outside go back to the warning (never while deleting)
  const closeOtp = () => { if (!loading) goBackToWarn(); };
  const headerBack = () => {
    if (loading) return;
    if (step === 'otp') goBackToWarn();
    else close();
  };

  // Account deleted (design): full white page, no header
  if (step === 'done') {
    return (
      <View style={[styles.donePage, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.doneBody}>
          <View style={styles.doneIcon}>
            <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth={2} strokeLinecap="round">
              <Circle cx={12} cy={12} r={10} />
              <Path d="m9 12 2 2 4-4" />
            </Svg>
          </View>
          <Text style={styles.doneTitle}>Account deleted</Text>
          <Text style={styles.doneText}>
            Your profile, saved plots and history have been removed. You can sign up again anytime with your mobile number.
          </Text>
        </View>
        <Pressable onPress={finish} style={({ pressed }) => [styles.doneBtn, pressed && { transform: [{ scale: 0.98 }] }]}>
          <Text style={styles.doneBtnText}>Back to start</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.page, { paddingTop: insets.top + 12 }]}>
      <View style={styles.head}>
        <Pressable onPress={headerBack} disabled={loading} style={[styles.back, loading && { opacity: 0.4 }]} accessibilityLabel={step === 'otp' ? 'Back' : 'Cancel'}>
          <ChevronLeft size={16} color={C.dark} />
        </Pressable>
        <Text style={styles.headTitle}>Delete account</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bounces={false}>
        <View style={{ gap: 12 }}>
            <View style={styles.card}>
              <View style={styles.warnIcon}><AlertTriangle size={22} color={RED} strokeWidth={2} /></View>
              <Text style={styles.cardTitle}>This can&apos;t be undone</Text>
              <Text style={styles.cardSub}>Deleting {shownPlain} permanently removes:</Text>
              <View style={{ gap: 8 }}>
                <Bullet text="Profile and mobile number" />
                <Bullet text={savedCount != null ? `Saved plots (${savedCount})` : 'Saved plots'} />
                <Bullet text="Report and download history" />
              </View>
            </View>
            {paidPlan && (
              <Text style={styles.planNote}>
                <Text style={styles.planNoteStrong}>Your {paidPlan} plan ends immediately.</Text> Remaining days are not refunded.
              </Text>
            )}

            <Pressable
              onPress={() => setAgreed((v) => !v)}
              style={styles.checkCard}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
            >
              <View style={[styles.checkbox, agreed && styles.checkboxOn]}>
                {agreed && <Check size={12} color="#fff" strokeWidth={3.5} />}
              </View>
              <Text style={styles.checkLabel}>I understand my data will be deleted</Text>
            </Pressable>
            {step === 'warn' && !!error && <ErrorLine error={error} center />}
          </View>
      </ScrollView>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
        <RedButton label="Continue" loading={loading && step === 'warn'} disabled={!agreed} faint small onPress={sendOtp} />
        <Pressable onPress={close} style={({ pressed }) => [styles.button, styles.keepBtn, pressed && { backgroundColor: '#f1f6fd' }]}>
          <Text style={styles.keepText}>Keep my account</Text>
        </Pressable>
      </View>

      {/* OTP popup over the warning (design): ← back, red boxes, Delete my account */}
      <Modal visible={step === 'otp'} transparent animationType="fade" statusBarTranslucent onRequestClose={closeOtp}>
        <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeOtp} accessibilityLabel="Back" />
          <View style={styles.popup}>
            <View style={styles.popupHead}>
              <Pressable onPress={closeOtp} disabled={loading} hitSlop={10} style={[styles.popupBack, loading && { opacity: 0.4 }]} accessibilityLabel="Back">
                <ArrowLeft size={20} color="#6b7280" strokeWidth={2} />
              </Pressable>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.popupTitle}>Confirm it&apos;s you</Text>
                <Text style={styles.popupSub}>Sent to {shown}</Text>
              </View>
            </View>
            <OtpInput ref={otpRef} value={otp} onChange={(v) => { setOtp(v); setError(''); }} error={!!error} accent={RED} />
            {!!error && <ErrorLine error={error} center />}
            <RedButton label="Delete my account" loading={loading} disabled={otp.length !== OTP_LENGTH} onPress={confirmDelete} />
            {timer > 0 ? (
              <Text style={styles.muted}>Resend OTP in 0:{String(timer).padStart(2, '0')}</Text>
            ) : (
              <Pressable onPress={resend} disabled={loading} hitSlop={8} style={{ alignSelf: 'center' }}>
                <Text style={styles.link}>Resend OTP</Text>
              </Pressable>
            )}
            <Pressable onPress={closeOtp} disabled={loading} hitSlop={8} style={[{ alignSelf: 'center' }, loading && { opacity: 0.4 }]}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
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

/** faint: 45% while disabled (design's Continue before the tick), else 55% */
function RedButton({ label, loading, disabled, faint, small, onPress }: {
  label: string; loading: boolean; disabled?: boolean; faint?: boolean; small?: boolean; onPress: () => void;
}) {
  const off = loading || disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      android_ripple={{ color: 'rgba(255,255,255,0.3)' }}
      style={({ pressed }) => [styles.button, off && { opacity: faint && disabled ? 0.45 : 0.55 }, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={[styles.buttonText, small && { fontSize: 14 }]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, marginBottom: 16 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  headTitle: { fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 16 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 16, gap: 12 },
  warnIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#fdf3f3', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 16, fontFamily: fonts.extrabold, color: C.dark },
  cardSub: { fontSize: 13, lineHeight: 19, fontFamily: fonts.regular, color: '#4a5260' },
  planNote: {
    borderRadius: 16, backgroundColor: '#14181f', paddingVertical: 14, paddingHorizontal: 16, overflow: 'hidden',
    fontSize: 12, lineHeight: 17, color: '#cfd3da', fontFamily: fonts.regular,
  },
  planNoteStrong: { color: '#fff', fontFamily: fonts.bold },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: RED },
  bulletText: { flex: 1, fontSize: 13, fontFamily: fonts.semibold, color: C.dark },
  checkCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: '#9aa1ab', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  checkboxOn: { backgroundColor: RED, borderColor: RED },
  checkLabel: { flex: 1, fontSize: 13, fontFamily: fonts.semibold, color: C.dark },
  donePage: { flex: 1, backgroundColor: '#fff', paddingHorizontal: 24 },
  doneBody: { flex: 1, justifyContent: 'center', paddingBottom: '12%' },
  doneIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#f0fdf4', alignItems: 'center', justifyContent: 'center' },
  doneTitle: { marginTop: 24, fontSize: 28, lineHeight: 34, fontFamily: fonts.extrabold, color: C.dark },
  doneText: { marginTop: 12, maxWidth: 300, fontSize: 16, lineHeight: 25, fontFamily: fonts.regular, color: '#4a5260' },
  doneBtn: { height: 52, borderRadius: 12, backgroundColor: '#004aad', alignItems: 'center', justifyContent: 'center' },
  doneBtnText: { color: '#fff', fontSize: 16, fontFamily: fonts.bold },
  bottom: { paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  error: { flexShrink: 1, fontSize: 12, fontFamily: fonts.semibold, color: '#ef4444' },
  button: { height: 48, borderRadius: 12, backgroundColor: RED, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  buttonText: { color: '#fff', fontSize: 15, fontFamily: fonts.bold },
  keepBtn: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#cfdcf0' },
  keepText: { color: '#004aad', fontSize: 14, fontFamily: fonts.bold },
  cancelText: { fontSize: 14, fontFamily: fonts.semibold, color: '#6b7380' },
  muted: { fontSize: 13.5, fontFamily: fonts.regular, color: '#9ca3af', textAlign: 'center' },
  link: { fontSize: 13.5, fontFamily: fonts.semibold, color: '#0b4aa2' },
  backdrop: { flex: 1, backgroundColor: 'rgba(10,6,22,0.85)', paddingTop: 100, paddingHorizontal: 16 },
  popup: { width: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 24, gap: 20, elevation: 12 },
  popupHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  popupBack: { width: 36, height: 36, marginLeft: -8, marginTop: -4, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  popupTitle: { fontSize: 20, fontFamily: fonts.semibold, color: C.dark },
  popupSub: { fontSize: 14, lineHeight: 20, fontFamily: fonts.regular, color: C.faint },
});
