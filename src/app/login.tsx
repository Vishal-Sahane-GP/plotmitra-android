import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthContext';
import { OtpInput, type OtpInputHandle } from '@/components/OtpInput';
import { ApiError, authApi } from '@/lib/api';
import { BRAND_BLUE, OTP_LENGTH, OTP_RESEND_SECONDS } from '@/lib/config';
import { fonts } from '@/lib/fonts';

const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export default function Login() {
  const insets = useSafeAreaInsets();
  const { completeLogin } = useAuth();

  const [step, setStep] = useState<'mobile' | 'otp'>('mobile');
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [timer, setTimer] = useState(0);
  const [focused, setFocused] = useState(false);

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
    const t = setTimeout(() => step === 'mobile' ? mobileRef.current?.focus() : otpRef.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [step]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/map'));

  const sendOtp = async () => {
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError('Enter a valid 10-digit mobile number');
      return;
    }
    setError(''); setInfo(''); setLoading(true);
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

  const resend = async (type: 'text' | 'voice') => {
    if (timer > 0 || loading) return;
    setError(''); setInfo(''); setOtp(''); setLoading(true);
    try {
      await authApi.resendOtp(mobile, type);
      setInfo(type === 'voice' ? 'You will get a call with the code shortly.' : 'A new code has been sent.');
      setTimer(OTP_RESEND_SECONDS);
      otpRef.current?.focus();
    } catch (e) {
      setError(msg(e, 'Could not resend OTP. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  const verify = async (code = otp) => {
    if (code.length !== OTP_LENGTH || verifying.current) return;
    verifying.current = true;
    setError(''); setInfo(''); setLoading(true);
    try {
      const data = await authApi.verifyOtp(mobile, code);
      await completeLogin(mobile, data.access_token, data.refresh_token);
      close();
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
    setStep('mobile'); setOtp(''); setError(''); setInfo(''); setTimer(0);
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close login" />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 20 }]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View style={styles.card}>
          {step === 'mobile' ? (
            <View style={styles.section}>
              <Image source={require('../../assets/images/sky-logo.png')} style={styles.logo} resizeMode="contain" />

              <View style={{ gap: 6 }}>
                <View style={[styles.field, focused && styles.fieldFocused, !!error && styles.fieldError]}>
                  <Text style={styles.prefix}>+91</Text>
                  <View style={styles.divider} />
                  <TextInput
                    ref={mobileRef}
                    value={mobile}
                    onChangeText={(t) => { setMobile(t.replace(/\D/g, '').slice(0, 10)); setError(''); }}
                    onSubmitEditing={sendOtp}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    keyboardType="phone-pad"
                    autoComplete="tel-national"
                    textContentType="telephoneNumber"
                    returnKeyType="done"
                    maxLength={10}
                    placeholder="Mobile number"
                    placeholderTextColor="#9ca3af"
                    accessibilityLabel="Mobile number"
                    style={styles.input}
                    selectionColor={BRAND_BLUE}
                  />
                </View>
                {!!error && <Text style={styles.error}>{error}</Text>}
              </View>

              <PrimaryButton label="Get OTP" loading={loading} onPress={sendOtp} />
            </View>
          ) : (
            <View style={styles.section}>
              <View style={styles.header}>
                <Pressable onPress={back} hitSlop={10} style={styles.backBtn} accessibilityLabel="Change number">
                  <Text style={styles.backIcon}>←</Text>
                </Pressable>
                <View style={{ gap: 4 }}>
                  <Text style={styles.title}>Verify code</Text>
                  <Text style={styles.sub}>Sent to +91 {mobile.slice(0, 5)} {mobile.slice(5)}</Text>
                </View>
              </View>

              <OtpInput ref={otpRef} value={otp} onChange={(v) => { setOtp(v); setError(''); }} onComplete={verify} error={!!error} />

              {!!error && <Text style={[styles.error, { textAlign: 'center' }]}>{error}</Text>}
              {!!info && <Text style={styles.info}>{info}</Text>}

              <PrimaryButton label="Verify" loading={loading} disabled={otp.length !== OTP_LENGTH} onPress={() => verify()} />

              {timer > 0 ? (
                <Text style={styles.muted}>Resend in 0:{String(timer).padStart(2, '0')}</Text>
              ) : (
                <View style={styles.resendRow}>
                  <Pressable onPress={() => resend('text')} hitSlop={8}>
                    <Text style={styles.link}>Resend OTP</Text>
                  </Pressable>
                  <Text style={styles.muted}>·</Text>
                  <Pressable onPress={() => resend('voice')} hitSlop={8}>
                    <Text style={styles.link}>Get code on call</Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
  overlay: { flex: 1, backgroundColor: 'rgba(10,6,22,0.85)' },
  scroll: { flexGrow: 1, paddingHorizontal: 16, alignItems: 'center' },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    elevation: 12,
  },
  section: { padding: 24, gap: 20 },
  logo: { alignSelf: 'center', width: 170, height: 60 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  fieldFocused: { borderColor: BRAND_BLUE, borderWidth: 2 },
  fieldError: { borderColor: '#ef4444' },
  prefix: { fontSize: 16, fontFamily: fonts.semibold, color: '#6b7280' },
  divider: { width: 1, height: 20, backgroundColor: '#e5e7eb' },
  input: { flex: 1, fontSize: 16, fontFamily: fonts.semibold, color: '#111827', paddingVertical: 0 },
  error: { fontSize: 12, fontFamily: fonts.semibold, color: '#ef4444' },
  info: { fontSize: 13, fontFamily: fonts.semibold, color: '#15803d', textAlign: 'center' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  backBtn: { width: 36, height: 36, marginLeft: -8, marginTop: -4, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  backIcon: { fontSize: 22, color: '#6b7280' },
  title: { fontSize: 20, fontFamily: fonts.semibold, color: '#111827' },
  sub: { fontSize: 14, fontFamily: fonts.regular, color: '#6b7280' },
  button: { height: 48, borderRadius: 10, backgroundColor: BRAND_BLUE, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  buttonText: { color: '#fff', fontSize: 15, fontFamily: fonts.semibold },
  muted: { fontSize: 14, fontFamily: fonts.regular, color: '#9ca3af', textAlign: 'center' },
  resendRow: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  link: { fontSize: 14, fontFamily: fonts.semibold, color: BRAND_BLUE },
});
