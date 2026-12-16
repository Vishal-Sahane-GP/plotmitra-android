import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthContext';
import { OtpInput, type OtpInputHandle } from '@/components/OtpInput';
import { useBackClose } from '@/components/ui';
import { ConsentForm } from '@/features/consent/TermsConsentCard';
import { ApiError, authApi } from '@/lib/api';
import { OTP_LENGTH, OTP_RESEND_SECONDS } from '@/lib/config';
import { acceptConsent, getConsent } from '@/lib/consentApi';
import { events } from '@/lib/events';
import { fonts } from '@/lib/fonts';
import { saveTokens } from '@/lib/storage';

// Design colors for this screen
const BLUE = '#004aad';
const RED = '#e3262d';

const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

type Tokens = { access: string; refresh: string };

export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

export default function Login() {
  const insets = useSafeAreaInsets();
  const { completeLogin } = useAuth();
  // ?next=account: opened from the profile button, so the Account page opens after login
  const { next } = useLocalSearchParams<{ next?: string }>();

  // mobile → otp → terms (only when the server says this user hasn't accepted yet) → map
  const [step, setStep] = useState<'mobile' | 'otp' | 'terms'>('mobile');
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [timer, setTimer] = useState(0);
  const [resent, setResent] = useState(false);
  // Verified login waiting for the Terms step, and the user's earlier offers choice from the server
  const [pendingLogin, setPendingLogin] = useState<Tokens | null>(null);
  const [marketing, setMarketing] = useState(false);

  const mobileRef = useRef<TextInputInstance>(null);
  const otpRef = useRef<OtpInputHandle>(null);
  const verifying = useRef(false);

  // Countdown for resend
  useEffect(() => {
    if (timer <= 0) return;
    const t = setTimeout(() => setTimer((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [timer]);

  // Open the keyboard after the fade-in so the animation doesn't stutter
  useEffect(() => {
    if (step === 'terms') return;
    const t = setTimeout(() => step === 'mobile' ? mobileRef.current?.focus() : otpRef.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [step]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/map'));

  // Terms step cannot be skipped: Android back does nothing there
  useBackClose(step === 'terms', () => {});

  const sendOtp = async () => {
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError('Enter a valid 10-digit mobile number');
      return;
    }
    setError(''); setLoading(true);
    try {
      await authApi.sendOtp(mobile);
      setOtp('');
      setStep('otp');
      setTimer(OTP_RESEND_SECONDS);
    } catch (e) {
      setError(msg(e, 'Could not send OTP. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  // web: handleResend → clears the boxes and calls send-otp again
  // Its own spinner ("Sending…" in the link's place), so the Verify button doesn't look busy meanwhile
  const [resending, setResending] = useState(false);
  const resend = async () => {
    if (timer > 0 || loading || resending) return;
    setError(''); setOtp(''); setResending(true);
    try {
      await authApi.sendOtp(mobile);
      setTimer(OTP_RESEND_SECONDS);
      otpRef.current?.focus();
      setResent(true);
      setTimeout(() => setResent(false), 2000);
    } catch (e) {
      setError(msg(e, 'Could not resend OTP. Try again.'));
    } finally {
      setResending(false);
    }
  };

  const verify = async (code = otp) => {
    if (code.length !== OTP_LENGTH || verifying.current) return;
    verifying.current = true;
    setError(''); setLoading(true);
    try {
      const data = await authApi.verifyOtp(mobile, code);
      const tokens = { access: data.access_token, refresh: data.refresh_token };
      // Store the token first: /users/consent needs it. The app switches to logged-in only after
      // the Terms step; if the app is closed there, the map's consent card asks at the next open.
      await saveTokens(tokens.access, tokens.refresh);
      let consent: { accepted: boolean; marketing_opt_in: boolean } | null = null;
      try { consent = await getConsent(); } catch { /* unreachable: show the Terms step to be safe */ }
      if (consent?.accepted) {
        await finishLogin(tokens);
        return;
      }
      Keyboard.dismiss();
      setMarketing(!!consent?.marketing_opt_in);
      setPendingLogin(tokens);
      setStep('terms');
    } catch (e) {
      setError(msg(e, 'Invalid OTP. Please try again.'));
      setOtp('');
      otpRef.current?.focus();
    } finally {
      verifying.current = false;
      setLoading(false);
    }
  };

  const back = () => {
    setStep('mobile'); setOtp(''); setError(''); setTimer(0);
  };

  const finishLogin = async (tokens: Tokens) => {
    await completeLogin(mobile, tokens.access, tokens.refresh);
    close();
    events.loggedIn.emit({ mobile, account: next === 'account' });
  };

  /** Terms step → Continue: sent to the server (or kept on the phone and sent at the next app open), then the map */
  const acceptTerms = async (offers: boolean) => {
    if (!pendingLogin) return;
    setError('');
    try {
      await acceptConsent(mobile, offers);
      await finishLogin(pendingLogin);
    } catch {
      // Saving the login on the phone failed: say so, Continue can be tapped again
      setError('Could not complete login. Please try again.');
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 76, paddingBottom: insets.bottom + 20 }]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        {/* Design: no ✕, a tap on the dimmed map closes login (not on the Terms step, which can't be skipped) */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={step === 'terms' || loading ? undefined : close}
          accessibilityLabel="Close login"
        />
        <View style={styles.card}>
          {step === 'mobile' ? (
            <View style={styles.section}>
              {/* Pin only, without the "Sky is the Limit" line (user's choice); pin drawn at the web's size */}
              <Image source={require('../../assets/images/splash-logo.png')} style={styles.logo} resizeMode="contain" />

              <View style={{ gap: 6 }}>
                <View style={[styles.field, !!error && styles.fieldError]}>
                  <Text style={styles.prefix}>+91</Text>
                  <View style={styles.divider} />
                  <TextInput
                    ref={mobileRef}
                    value={mobile}
                    onChangeText={(t) => { setMobile(t.replace(/\D/g, '').slice(0, 10)); setError(''); }}
                    onSubmitEditing={sendOtp}
                    keyboardType="phone-pad"
                    autoComplete="tel-national"
                    textContentType="telephoneNumber"
                    returnKeyType="done"
                    maxLength={10}
                    placeholder="Mobile number"
                    placeholderTextColor="#9ca3af"
                    accessibilityLabel="Mobile number"
                    style={styles.input}
                    selectionColor={BLUE}
                  />
                </View>
                {!!error && <ErrorLine error={error} />}
              </View>

              <PrimaryButton label="Get OTP" loading={loading} onPress={sendOtp} />
            </View>
          ) : step === 'otp' ? (
            <View style={styles.section}>
              <View style={styles.header}>
                <Pressable onPress={back} hitSlop={10} style={styles.backBtn} accessibilityLabel="Change number">
                  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
                    <Path d="M19 12H5" stroke="#6b7380" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    <Path d="m11 18-6-6 6-6" stroke="#6b7380" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </Svg>
                </Pressable>
                <View style={{ gap: 4 }}>
                  <Text style={styles.title}>Verify code</Text>
                  <Text style={styles.sub}>Sent to +91 {mobile.slice(0, 5)} {mobile.slice(5)}</Text>
                </View>
              </View>

              <OtpInput ref={otpRef} value={otp} onChange={(v) => { setOtp(v); setError(''); }} onComplete={verify} error={!!error} />

              {!!error && <ErrorLine error={error} center />}
              {resent && !error && <Text style={styles.resent}>OTP sent again</Text>}

              <PrimaryButton label="Verify" loading={loading} disabled={otp.length !== OTP_LENGTH} onPress={() => verify()} />

              {timer > 0 ? (
                <Text style={styles.muted}>Resend in 0:{String(timer).padStart(2, '0')}</Text>
              ) : (
                <View style={styles.resendRow}>
                  {resending ? (
                    <View style={styles.sending} accessibilityRole="progressbar" accessibilityLabel="Sending OTP">
                      <ActivityIndicator size="small" color={BLUE} />
                      <Text style={styles.link}>Sending…</Text>
                    </View>
                  ) : (
                    <Pressable onPress={resend} hitSlop={8}>
                      <Text style={styles.link}>Resend OTP</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          ) : (
            // After a correct OTP, before the map: same form as the map's consent card, no way back
            <View style={styles.section}>
              <ConsentForm initialMarketing={marketing} onAccept={acceptTerms} />
              {!!error && <ErrorLine error={error} center />}
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Red message with a ! icon (web ErrorLine) */
function ErrorLine({ error, center }: { error: string; center?: boolean }) {
  return (
    <View style={[styles.errorRow, center && { justifyContent: 'center' }]}>
      <Svg width={14} height={14} viewBox="0 0 20 20">
        <Path fill={RED} fillRule="evenodd" clipRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" />
      </Svg>
      <Text style={styles.error}>{error}</Text>
    </View>
  );
}

function PrimaryButton({ label, loading, disabled, onPress }: { label: string; loading: boolean; disabled?: boolean; onPress: () => void }) {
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
  // Design: the map still shows through
  overlay: { flex: 1, backgroundColor: 'rgba(10,6,22,0.85)' },
  scroll: { flexGrow: 1, paddingHorizontal: 16, alignItems: 'center' },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    boxShadow: '0px 12px 24px rgba(0,0,0,0.3)',
  },
  section: { padding: 24, gap: 20 },
  // splash-logo.png has space around the pin: a 130 box shows it ~63×98, as the web's 170px-wide sky-logo
  logo: { alignSelf: 'center', width: 130, height: 130 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: 13,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: BLUE,   // design: blue always, red on error
  },
  fieldError: { borderColor: RED },
  prefix: { fontSize: 16, fontFamily: fonts.semibold, color: '#6b7380' },
  divider: { width: 1, height: 20, backgroundColor: '#e6e9ee' },
  input: { flex: 1, fontSize: 16, fontFamily: fonts.semibold, color: '#14181f', paddingVertical: 0 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  error: { fontSize: 12, fontFamily: fonts.semibold, color: RED },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  backBtn: { width: 36, height: 36, marginLeft: -8, marginTop: -4, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  title: { fontSize: 20, fontFamily: fonts.semibold, color: '#14181f' },
  sub: { fontSize: 14, fontFamily: fonts.regular, color: '#6b7380' },
  button: { height: 48, borderRadius: 12, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  buttonText: { color: '#fff', fontSize: 15, fontFamily: fonts.bold },
  muted: { fontSize: 14, fontFamily: fonts.regular, color: '#9aa1ab', textAlign: 'center' },
  resendRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  sending: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  resent: { fontSize: 13, fontFamily: fonts.semibold, color: '#16a34a', textAlign: 'center' },
  link: { fontSize: 14, fontFamily: fonts.semibold, color: BLUE },
});
