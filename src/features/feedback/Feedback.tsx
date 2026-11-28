import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Dimensions, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Application from 'expo-application';
import { CheckCircle2, X } from 'lucide-react-native';
import { Button, usePresence } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events, openFeedback } from '@/lib/events';
import { getValidAccessToken, refreshAccessToken } from '@/lib/api';
import { loadMobile } from '@/lib/storage';
import { canShowPrompt, markFeedbackSubmitted, markPromptDismissed, markPromptShown } from '@/lib/feedbackRules';
import { useAuth } from '@/auth/AuthContext';

const FEEDBACK_API = 'https://plotmitra.geopulsea.com/api/api/v1/feedback';
const ACCENT = '#7c3aed';
const MAX_DETAILS = 500;
const RATINGS = [
  { value: 'excellent', label: 'Excellent', emoji: '😍' },
  { value: 'good', label: 'Good', emoji: '🙂' },
  { value: 'average', label: 'Average', emoji: '😐' },
  { value: 'poor', label: 'Poor', emoji: '😞' },
];
const FEATURES = ['Maps & layers', 'Land Insights & reports', 'Search & saved plots', 'App speed', 'Other'];

type Status = 'idle' | 'login' | 'sending' | 'success' | 'error' | 'expired';

export function FeedbackModal() {
  const { isLoggedIn } = useAuth();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('profile');
  const [rating, setRating] = useState<string | null>(null);
  const [feature, setFeature] = useState('');
  const [details, setDetails] = useState('');
  const [ratingError, setRatingError] = useState(false);
  const [status, setStatus] = useState<Status>('idle');

  useEffect(() => events.openFeedback.on((d) => {
    setSource(d.source || 'profile');
    setRating(d.rating || null);
    setFeature(''); setDetails(''); setRatingError(false);
    setStatus(isLoggedIn ? 'idle' : 'login');
    setOpen(true);
  }), [isLoggedIn]);

  const close = () => { if (status !== 'sending') setOpen(false); };

  const submit = async () => {
    if (status === 'sending') return;
    if (!rating) { setRatingError(true); return; }
    let token = await getValidAccessToken();
    if (!token) { setStatus('login'); return; }
    setStatus('sending');
    try {
      const { width, height } = Dimensions.get('window');
      const body = JSON.stringify({
        rating,
        feature: feature || null,
        details: details.trim() || null,
        mobile: await loadMobile(),
        meta: {
          source,
          platform: Platform.OS,
          app_version: Application.nativeApplicationVersion,
          user_agent: `PlotMitra/${Application.nativeApplicationVersion} (${Platform.OS} ${Platform.Version})`,
          screen: `${Math.round(width)}x${Math.round(height)}`,
          language: Intl.DateTimeFormat().resolvedOptions().locale,
          submitted_at: new Date().toISOString(),
        },
      });
      const send = (t: string) => fetch(FEEDBACK_API, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body,
      });
      let res = await send(token);
      if (res.status === 401 || res.status === 403) {
        token = await refreshAccessToken();
        if (!token) { setStatus('expired'); return; }
        res = await send(token);
        if (res.status === 401 || res.status === 403) { setStatus('expired'); return; }
      }
      if (!res.ok) throw new Error(String(res.status));
      markFeedbackSubmitted();
      setStatus('success');
    } catch {
      setStatus('error');   // keep what the user typed
    }
  };

  const sending = status === 'sending';
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <View style={s.card}>
          <Pressable onPress={close} disabled={sending} style={s.close} accessibilityLabel="Close"><X size={20} color="#6b7280" /></Pressable>
          {status === 'login' || status === 'expired' ? (
            <View style={s.center}>
              <Text style={s.title}>{status === 'login' ? 'Please log in' : 'Session expired'}</Text>
              <Text style={s.text}>{status === 'login' ? 'Log in to send feedback.' : 'Please log in again to send feedback.'}</Text>
              <Button label="Close" variant="outline" onPress={close} style={{ paddingHorizontal: 24 }} />
            </View>
          ) : status === 'success' ? (
            <View style={s.center}>
              <CheckCircle2 size={44} color="#16a34a" />
              <Text style={s.title}>Thanks for your feedback!</Text>
              <Text style={s.text}>It helps us make PlotMitra better.</Text>
              <Button label="Done" color={ACCENT} onPress={close} style={{ paddingHorizontal: 32 }} />
            </View>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
              <Text style={s.title}>Share your feedback</Text>
              <View>
                <Text style={s.label}>How is PlotMitra working for you?</Text>
                <View style={s.ratings}>
                  {RATINGS.map((r) => {
                    const on = rating === r.value;
                    return (
                      <Pressable key={r.value} onPress={() => { setRating(r.value); setRatingError(false); }}
                        style={[s.rating, on && { borderColor: ACCENT, backgroundColor: '#f5f3ff' }]}>
                        <Text style={{ fontSize: 22 }}>{r.emoji}</Text>
                        <Text style={[s.ratingText, on && { color: ACCENT }]}>{r.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {ratingError && <Text style={s.err}>Please pick a rating</Text>}
              </View>
              <View>
                <Text style={s.label}>What is it about? <Text style={s.opt}>(optional)</Text></Text>
                <View style={s.features}>
                  {FEATURES.map((f) => {
                    const on = feature === f;
                    return (
                      <Pressable key={f} onPress={() => setFeature(on ? '' : f)} style={[s.feature, on && { borderColor: ACCENT, backgroundColor: '#f5f3ff' }]}>
                        <Text style={[s.featureText, on && { color: ACCENT }]}>{f}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <View>
                <Text style={s.label}>Tell us more <Text style={s.opt}>(optional)</Text></Text>
                <TextInput value={details} onChangeText={(t) => setDetails(t.slice(0, MAX_DETAILS))} multiline
                  placeholder="What worked, what didn't, what you'd like to see…" placeholderTextColor="#9ca3af" style={s.details} />
                <Text style={s.counter}>{details.length}/{MAX_DETAILS}</Text>
              </View>
              {status === 'error' && <Text style={s.err}>Couldn't send feedback. Check your connection and try again.</Text>}
              <Pressable onPress={submit} disabled={sending} style={[s.submit, sending && { opacity: 0.7 }]}>
                {sending ? <ActivityIndicator color="#fff" /> : <Text style={s.submitText}>Send feedback</Text>}
              </Pressable>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Small rating card after a "good moment" (report downloaded, plot saved…), rarely */
export function FeedbackPrompt({ bottom }: { bottom: number }) {
  const { isLoggedIn } = useAuth();
  const [visible, setVisible] = useState(false);
  const { mounted, anim } = usePresence(visible);

  useEffect(() => {
    let shown = false;
    let timer: ReturnType<typeof setTimeout>;
    const off = events.success.on(() => {
      if (shown || !canShowPrompt(isLoggedIn)) return;
      shown = true;
      timer = setTimeout(() => { markPromptShown(); setVisible(true); }, 1500);
    });
    return () => { off(); clearTimeout(timer); };
  }, [isLoggedIn]);

  if (!mounted) return null;
  return (
    <Animated.View style={[s.prompt, { bottom: bottom + 18, opacity: anim }]}>
      <View style={s.promptHead}>
        <Text style={s.promptTitle}>How is PlotMitra working for you?</Text>
        <Pressable onPress={() => { setVisible(false); markPromptDismissed(); }} hitSlop={8} accessibilityLabel="Not now">
          <X size={16} color="#6b7280" />
        </Pressable>
      </View>
      <View style={s.ratings}>
        {RATINGS.map((r) => (
          <Pressable key={r.value} onPress={() => { setVisible(false); openFeedback({ rating: r.value, source: 'prompt' }); }} style={s.rating}>
            <Text style={{ fontSize: 20 }}>{r.emoji}</Text>
            <Text style={s.ratingText}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 20, maxHeight: '90%' },
  close: { position: 'absolute', right: 10, top: 10, zIndex: 2, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', gap: 10, paddingVertical: 20 },
  title: { fontSize: 18, fontFamily: fonts.bold, color: '#111827' },
  text: { fontSize: 13, color: '#6b7280', fontFamily: fonts.regular, textAlign: 'center' },
  label: { fontSize: 13, fontFamily: fonts.semibold, color: '#374151', marginBottom: 8 },
  opt: { color: '#9ca3af', fontFamily: fonts.regular },
  ratings: { flexDirection: 'row', gap: 8 },
  rating: { flex: 1, height: 58, borderRadius: 10, borderWidth: 1, borderColor: '#d1d5db', alignItems: 'center', justifyContent: 'center', gap: 2 },
  ratingText: { fontSize: 11, fontFamily: fonts.semibold, color: '#374151' },
  features: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  feature: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: '#d1d5db' },
  featureText: { fontSize: 12, fontFamily: fonts.semibold, color: '#4b5563' },
  details: { minHeight: 90, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10, padding: 10, fontSize: 14, color: '#111827', textAlignVertical: 'top', fontFamily: fonts.regular },
  counter: { alignSelf: 'flex-end', fontSize: 11, color: '#9ca3af', marginTop: 4, fontFamily: fonts.regular },
  err: { fontSize: 12, color: '#dc2626', fontFamily: fonts.semibold, marginTop: 6 },
  submit: { height: 48, borderRadius: 12, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  submitText: { color: '#fff', fontSize: 15, fontFamily: fonts.bold },
  prompt: {
    position: 'absolute', left: 12, right: 12, zIndex: 80, backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 12,
    borderWidth: 1, borderColor: '#e5e7eb', elevation: 12,
  },
  promptHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  promptTitle: { flex: 1, fontSize: 14, fontFamily: fonts.semibold, color: '#111827' },
});

