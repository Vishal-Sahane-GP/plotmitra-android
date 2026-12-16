import { useEffect, useState } from 'react';
import {
  ActivityIndicator, Animated, Dimensions, Easing, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Application from 'expo-application';
import Svg, { Circle, Path } from 'react-native-svg';
import { X } from 'lucide-react-native';
import { usePresence, useSheetSwipe } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events, openFeedback } from '@/lib/events';
import { getValidAccessToken, refreshAccessToken } from '@/lib/api';
import { loadMobile } from '@/lib/storage';
import { isActivePro } from '@/lib/plans';
import { canShowPrompt, markFeedbackSubmitted, markPromptDismissed, markPromptShown } from '@/lib/feedbackRules';
import { useAuth } from '@/auth/AuthContext';

// Help & feedback (PlotMitra Prototype v2): pick a type, then its short form.
// "Rate PlotMitra" goes to the existing POST v1/feedback; the other three to POST v1/feedback/report.

const FEEDBACK_API = 'https://plotmitra.geopulsea.com/api/api/v1/feedback';
const REPORT_API = 'https://plotmitra.geopulsea.com/api/api/v1/feedback/report';
const ACCENT = '#004aad';
const ACCENT_BG = '#eef3fb';
const MAX_DETAILS = 500;
// "Need help now?" box. TEST number: replace with the real support numbers
const SUPPORT_WHATSAPP = '918767432963';   // country code + number, digits only (wa.me format)
const SUPPORT_PHONE = '8767432963';
const RATINGS = [
  { value: 'excellent', label: 'Excellent', emoji: '😍' },
  { value: 'good', label: 'Good', emoji: '🙂' },
  { value: 'average', label: 'Average', emoji: '😐' },
  { value: 'poor', label: 'Poor', emoji: '😞' },
];

type Kind = 'problem' | 'data' | 'idea' | 'rate';
const TYPES: Record<Kind, { label: string; c: string; bg: string; d: string; chipQ?: string; chips?: string[]; textQ: string; hint: string }> = {
  problem: {
    label: 'Report a problem', c: '#b01010', bg: '#fdeaea', d: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
    chipQ: 'Where is the problem?', chips: ['Map', 'Insights', 'Reports', 'Payments', 'Login'], textQ: 'What went wrong?', hint: 'Tell us what happened',
  },
  data: {
    label: 'Land details are wrong', c: '#92400e', bg: '#fff6e6', d: 'M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0M9.5 7.5l5 5M14.5 7.5l-5 5',
    chipQ: 'Which detail is wrong?', chips: ['Owner', 'Boundary', 'Rates', 'Restrictions', 'Layouts', 'DP maps'], textQ: 'What should it be?', hint: 'Village, gut number and the correct detail',
  },
  idea: {
    label: 'Suggest an idea', c: '#004aad', bg: '#eef3fb', d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4',
    textQ: 'What should we add?', hint: 'Tell us your idea',
  },
  rate: {
    label: 'Rate PlotMitra', c: '#0f766e', bg: '#e3f6f4', d: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z',
    textQ: 'Anything to add? (optional)', hint: 'What do you like or not like?',
  },
};
const KINDS = Object.keys(TYPES) as Kind[];

type Status = 'idle' | 'login' | 'sending' | 'success' | 'error' | 'expired';

export function FeedbackModal() {
  const { isLoggedIn, user } = useAuth();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('profile');
  const [kind, setKind] = useState<Kind | null>(null);
  const [rating, setRating] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [details, setDetails] = useState('');
  const [formError, setFormError] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  // Rise from below (design: 0.25s ease-out)
  const [rise] = useState(() => new Animated.Value(0));

  useEffect(() => events.openFeedback.on((d) => {
    setSource(d.source || 'profile');
    // From the small rating card: straight to "Rate PlotMitra" with that rating
    setKind(d.rating ? 'rate' : null);
    setRating(d.rating || null);
    setTopic(''); setDetails(''); setFormError(false);
    setStatus(isLoggedIn ? 'idle' : 'login');
    setOpen(true);
  }), [isLoggedIn]);

  useEffect(() => {
    if (!open) return;
    rise.setValue(0);
    Animated.timing(rise, { toValue: 1, duration: 250, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [open, rise]);

  const sending = status === 'sending';
  const close = () => { if (!sending) setOpen(false); };
  // Swipe down to close, up for full screen (not while sending)
  const { height: windowH } = useWindowDimensions();
  const sw = useSheetSwipe({ enabled: !sending, active: open, onClose: close, fullHeight: windowH });
  const pick = (k: Kind) => { setKind(k); setTopic(''); setRating(null); setFormError(false); if (status !== 'login') setStatus('idle'); };
  const back = () => { if (!sending) { setKind(null); setFormError(false); if (status !== 'login') setStatus('idle'); } };

  const submit = async () => {
    if (sending || !kind) return;
    const text = details.trim();
    if (kind === 'rate' ? !rating : !text) { setFormError(true); return; }
    let token: string | null;
    try { token = await getValidAccessToken(); } catch { setStatus('error'); return; }
    if (!token) { setStatus('login'); return; }
    setStatus('sending');
    try {
      const { width, height: h } = Dimensions.get('window');
      const meta = {
        source,
        platform: Platform.OS,
        app_version: Application.nativeApplicationVersion,
        user_agent: `PlotMitra/${Application.nativeApplicationVersion} (${Platform.OS} ${Platform.Version})`,
        screen: `${Math.round(width)}x${Math.round(h)}`,
        language: Intl.DateTimeFormat().resolvedOptions().locale,
        submitted_at: new Date().toISOString(),
      };
      const [url, body] = kind === 'rate'
        ? [FEEDBACK_API, JSON.stringify({ rating, feature: null, details: text || null, mobile: await loadMobile(), meta })]
        : [REPORT_API, JSON.stringify({ type: kind, topic: topic || null, details: text, meta })];
      const send = (tk: string) => fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` }, body,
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

  const f = kind ? TYPES[kind] : null;
  const title = status === 'success' ? 'Thank you!' : status === 'login' ? 'Help & feedback' : f ? f.label : 'Help & feedback';
  const showBack = !!f && status !== 'success' && status !== 'login';

  return (
    <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={() => (showBack ? back() : close())}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        {/* Outer: moves (rise, the finger's pull; native driver). Inner: the sheet, sized by a swipe (JS driver) */}
        <Animated.View pointerEvents="box-none" style={[s.slot,
          { opacity: rise, transform: [{ translateY: Animated.add(rise.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }), sw.drag) }] }]}>
        <Animated.View accessibilityViewIsModal {...sw.panHandlers} onLayout={(e) => sw.setHeight(e.nativeEvent.layout.height)}
          style={[s.sheet, { paddingBottom: 16 + insets.bottom, maxHeight: '88%' },
          sw.sizeStyle({ radius: 20, padTop: 10, topInset: insets.top })]}>
          <View style={s.handle} />
          <View style={s.head}>
            {showBack && (
              <Pressable onPress={back} hitSlop={6} style={s.back} accessibilityLabel="Back">
                <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#4a5260" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M19 12H5" /><Path d="m11 18-6-6 6-6" />
                </Svg>
              </Pressable>
            )}
            <Text style={s.title} numberOfLines={1}>{title}</Text>
            <Pressable onPress={close} disabled={sending} hitSlop={6} accessibilityLabel="Close"
              style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }, sending && { opacity: 0.5 }]}>
              <X size={14} color="#4a5260" strokeWidth={2.4} />
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }} style={{ flexGrow: 0 }}>
            {status === 'login' ? (
              <View style={s.center}>
                <Text style={s.centerTitle}>Please log in</Text>
                <Text style={s.centerText}>Log in to send feedback.</Text>
                <Pressable onPress={close} style={s.bigBtn}><Text style={s.bigBtnText}>Close</Text></Pressable>
              </View>
            ) : status === 'success' ? (
              <View style={s.thanks}>
                <Svg width={48} height={48} viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <Circle cx={12} cy={12} r={10} /><Path d="m9 12 2 2 4-4" />
                </Svg>
                <Text style={s.thanksText}>Your feedback helps us improve PlotMitra.</Text>
                <Pressable onPress={close} style={({ pressed }) => [s.bigBtn, { marginTop: 6 }, pressed && { opacity: 0.9 }]}>
                  <Text style={s.bigBtnText}>Done</Text>
                </Pressable>
              </View>
            ) : !f ? (
              <>
                {/* Step 1: type */}
                <View style={{ gap: 8 }}>
                  {KINDS.map((k) => {
                    const x = TYPES[k];
                    return (
                      <Pressable key={k} onPress={() => pick(k)} accessibilityRole="button"
                        style={({ pressed }) => [s.type, { backgroundColor: x.bg }, pressed && { opacity: 0.85 }]}>
                        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={x.c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                          <Path d={x.d} />
                        </Svg>
                        <Text style={[s.typeText, { color: x.c }]}>{x.label}</Text>
                        <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={x.c} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                          <Path d="m9 18 6-6-6-6" />
                        </Svg>
                      </Pressable>
                    );
                  })}
                </View>
                {/* Need help now? */}
                <View style={s.help}>
                  <View style={{ gap: 2 }}>
                    <Text style={s.helpTitle}>Need help now?</Text>
                    <Text style={s.helpSub}>{isActivePro(user) ? 'Priority support is included in your Pro plan' : 'Talk to the PlotMitra team'}</Text>
                  </View>
                  <View style={s.helpRow}>
                    <Pressable onPress={() => Linking.openURL(`https://wa.me/${SUPPORT_WHATSAPP}`).catch(() => {})}
                      style={({ pressed }) => [s.helpBtn, pressed && { backgroundColor: '#f1f6fd' }]} accessibilityRole="button" accessibilityLabel="Chat on WhatsApp">
                      <Text style={s.helpBtnText}>WhatsApp</Text>
                    </Pressable>
                    <Pressable onPress={() => Linking.openURL(`tel:${SUPPORT_PHONE}`).catch(() => {})}
                      style={({ pressed }) => [s.helpBtn, pressed && { backgroundColor: '#f1f6fd' }]} accessibilityRole="button" accessibilityLabel="Call support">
                      <Text style={s.helpBtnText}>Call support</Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : (
              <>
                {/* Step 2: the type's form */}
                {kind === 'rate' && (
                  <View style={s.ratings}>
                    {RATINGS.map((r) => {
                      const on = rating === r.value;
                      return (
                        <Pressable key={r.value} onPress={() => { setRating(r.value); setFormError(false); }} accessibilityState={{ selected: on }}
                          style={[s.rating, on && { borderColor: ACCENT, backgroundColor: ACCENT_BG }]}>
                          <Text style={{ fontSize: 24 }}>{r.emoji}</Text>
                          <Text style={[s.ratingText, on && { color: ACCENT }]}>{r.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                {!!f.chips && (
                  <View style={{ gap: 8 }}>
                    <Text style={s.question}>{f.chipQ}</Text>
                    <View style={s.chips}>
                      {f.chips.map((c) => {
                        const on = topic === c;
                        return (
                          <Pressable key={c} onPress={() => setTopic(on ? '' : c)} accessibilityState={{ selected: on }}
                            style={[s.chip, on && { borderColor: ACCENT, backgroundColor: ACCENT_BG }]}>
                            <Text style={[s.chipText, on && { color: ACCENT }]}>{c}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}
                <View style={{ gap: 8 }}>
                  <Text style={s.question}>{f.textQ}</Text>
                  <TextInput value={details} onChangeText={(v) => { setDetails(v.slice(0, MAX_DETAILS)); setFormError(false); }}
                    multiline placeholder={f.hint} placeholderTextColor="#9aa1ab" style={s.details} />
                </View>
                {formError && (
                  <Text accessibilityRole="alert" style={s.err}>{kind === 'rate' ? 'Please choose a rating.' : 'Please write a few words.'}</Text>
                )}
                {(status === 'error' || status === 'expired') && (
                  <Text style={s.alert}>
                    {status === 'expired' ? 'Your session has expired. Please log in again.' : "Couldn't send your feedback. Please try again."}
                  </Text>
                )}
                <Pressable onPress={submit} disabled={sending} style={({ pressed }) => [s.bigBtn, sending && { opacity: 0.7 }, pressed && { opacity: 0.9 }]}>
                  {sending && <ActivityIndicator size="small" color="#fff" />}
                  <Text style={s.bigBtnText}>{sending ? 'Sending…' : 'Send'}</Text>
                </Pressable>
              </>
            )}
          </ScrollView>
        </Animated.View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Small rating card after a "good moment" (report downloaded, plot saved…), rarely */
export function FeedbackPrompt() {
  const { isLoggedIn } = useAuth();
  const insets = useSafeAreaInsets();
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
    <View pointerEvents="box-none" style={[s.promptWrap, { bottom: insets.bottom + 76 }]}>
      <Animated.View style={[s.prompt, { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }]}>
        <View style={s.promptHead}>
          <Text style={s.promptTitle}>How is PlotMitra working for you?</Text>
          <Pressable onPress={() => { setVisible(false); markPromptDismissed(); }} style={s.promptX} accessibilityLabel="Not now">
            <X size={16} color="#6b7280" />
          </Pressable>
        </View>
        <View style={s.ratings}>
          {RATINGS.map((r) => (
            <Pressable key={r.value} onPress={() => { setVisible(false); openFeedback({ rating: r.value, source: 'prompt' }); }}
              style={({ pressed }) => [s.promptRating, pressed && { borderColor: ACCENT }]}>
              <Text style={{ fontSize: 20, lineHeight: 22 }}>{r.emoji}</Text>
              <Text style={s.promptRatingText}>{r.label}</Text>
            </Pressable>
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(20,24,31,0.5)', justifyContent: 'flex-end' },
  // Fills the screen and holds the sheet at its foot (its percent heights are of this)
  slot: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingTop: 10, paddingHorizontal: 16, gap: 12,
  },
  handle: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#d5d9e0' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  back: { width: 44, height: 44, marginVertical: -6, marginLeft: -12, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, fontSize: 17, fontFamily: fonts.extrabold, color: '#14181f' },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  type: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  typeText: { flex: 1, minWidth: 0, fontSize: 14, fontFamily: fonts.bold },
  help: { gap: 8, borderTopWidth: 1, borderTopColor: '#eef0f3', paddingTop: 12 },
  helpTitle: { fontSize: 13, fontFamily: fonts.extrabold, color: '#14181f' },
  helpSub: { fontSize: 12, fontFamily: fonts.regular, color: '#4a5260' },
  helpRow: { flexDirection: 'row', gap: 8 },
  helpBtn: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  helpBtnText: { fontSize: 13, fontFamily: fonts.bold, color: ACCENT },
  ratings: { flexDirection: 'row', gap: 8 },
  rating: { flex: 1, minWidth: 0, height: 68, borderRadius: 10, borderWidth: 1, borderColor: '#d9dde3', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', gap: 4 },
  ratingText: { fontSize: 12, fontFamily: fonts.regular, color: '#4a5260' },
  question: { fontSize: 13, fontFamily: fonts.bold, color: '#4a5260' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 44, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: '#d9dde3', backgroundColor: '#fff', justifyContent: 'center' },
  chipText: { fontSize: 13, fontFamily: fonts.bold, color: '#4a5260' },
  details: {
    minHeight: 96, borderWidth: 1, borderColor: '#d9dde3', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, color: '#14181f', textAlignVertical: 'top', fontFamily: fonts.regular,
  },
  err: { fontSize: 12, color: '#c01010', fontFamily: fonts.semibold },
  alert: { fontSize: 13, color: '#b91c1c', backgroundColor: '#fef2f2', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, overflow: 'hidden', fontFamily: fonts.regular },
  bigBtn: { height: 48, alignSelf: 'stretch', borderRadius: 12, backgroundColor: ACCENT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  bigBtnText: { color: '#fff', fontSize: 15, fontFamily: fonts.bold },
  center: { alignItems: 'center', gap: 10, paddingTop: 8 },
  centerTitle: { fontSize: 15, fontFamily: fonts.bold, color: '#14181f' },
  centerText: { fontSize: 14, color: '#4a5260', fontFamily: fonts.regular, textAlign: 'center', marginBottom: 6 },
  thanks: { alignItems: 'center', gap: 10, paddingTop: 8 },
  thanksText: { fontSize: 14, color: '#4a5260', fontFamily: fonts.regular, textAlign: 'center' },
  promptWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 80, elevation: 30 },
  prompt: {
    width: '94%', maxWidth: 420, backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 12,
    borderWidth: 1, borderColor: '#e5e7eb', elevation: 12,
    shadowColor: '#141828', shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 8 },
  },
  promptHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  promptTitle: { flex: 1, fontSize: 14, fontFamily: fonts.semibold, color: '#111827' },
  promptX: { width: 32, height: 32, marginRight: -4, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  promptRating: { flex: 1, height: 56, borderRadius: 10, borderWidth: 1, borderColor: '#d9dde3', alignItems: 'center', justifyContent: 'center', gap: 2 },
  promptRatingText: { fontSize: 11, fontFamily: fonts.regular, color: '#4a5260' },
});
