import { useEffect, useState, type ComponentRef, type RefObject } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useBackClose, usePresence } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { GuideMapDemo } from './GuideMapDemo';

// plotmitrafront MapGuideTooltip.jsx: "Zoom in to explore" card with the moving map (GuideMapDemo, as the web's;
// replaced the photo with the pinch hand and ring, user's choice 2026-12-23) and a Next button

const CARD_W = 290;

/** Android "Remove animations" (and iOS Reduce Motion) */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduce(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduce;
}

const loop = (v: Animated.Value, ms: number, delay = 0, ease = Easing.inOut(Easing.ease)) =>
  Animated.loop(Animated.sequence([Animated.delay(delay), Animated.timing(v, { toValue: 1, duration: ms, easing: ease, useNativeDriver: true })]));

/** blurTarget: ref of the BlurTargetView around the map screen (Android blurs only what is inside it) */
export function MapGuide({ visible, onClose, blurTarget }: { visible: boolean; onClose: () => void; blurTarget: RefObject<ComponentRef<typeof View> | null> }) {
  const { mounted, anim } = usePresence(visible);
  // Android back closes the guide, like Next (design: closeGuide)
  useBackClose(visible, onClose);
  const [shine] = useState(() => new Animated.Value(0));
  const [arrow] = useState(() => new Animated.Value(0));
  const reduceMotion = useReduceMotion();

  // The button's shine and arrow keep moving until Next: Android can stop native-driven loops while the app is in
  // the background (WhatsApp, home button), so they are restarted on return and whenever one ends early.
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setRun((n) => n + 1); });
    return () => sub.remove();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    [shine, arrow].forEach((v) => v.setValue(0));
    // Animations off on the phone: nothing loops (the moving map shows one still moment)
    if (reduceMotion) return;
    const all = [
      Animated.loop(Animated.sequence([Animated.timing(shine, { toValue: 1, duration: 1800, easing: Easing.linear, useNativeDriver: true }), Animated.delay(800)])),
      loop(arrow, 900),
    ];
    // A loop only ends when stopped; if that happens while the guide is still up, start again
    all.forEach((a) => a.start(() => {
      if (alive && !retry) retry = setTimeout(() => { if (alive) setRun((n) => n + 1); }, 300);
    }));
    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
      all.forEach((a) => a.stop());
    };
  }, [visible, run, reduceMotion, shine, arrow]);

  if (!mounted) return null;
  // 0 → 1 → 0 over one cycle
  const wave = (v: Animated.Value) => v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.overlay, { opacity: anim }]}>
      {/* version1 backdrop: light blur + dark dim. The dim sits on its own child: an elevated view
          with a see-through background shows its own Android shadow through it (dark side bands). */}
      {/* iOS only: Android's blur needs a BlurTargetView around the map, which stopped the compare
          slider's map copy from drawing, so it was removed (user's choice, 2026-12-11). Android shows the dim alone. */}
      {Platform.OS === 'ios' && (
        <BlurView pointerEvents="none" blurTarget={blurTarget} blurMethod="dimezisBlurView" intensity={12} style={StyleSheet.absoluteFill} />
      )}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.dim]} />
      <Animated.View style={[s.cardWrap, { transform: [
        { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
        { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) },
      ] }]}>
      <View style={s.card}>
        <View style={s.imageWrap}>
          {/* Design: linear-gradient(135deg, #eef3fb, #e6e9ee) — CSS 135deg line on a 290 × 170 box */}
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <LinearGradient id="mapGuideBg" gradientUnits="userSpaceOnUse" x1="30" y1="-30" x2="260" y2="200">
                <Stop offset="0" stopColor="#eef3fb" />
                <Stop offset="1" stopColor="#e6e9ee" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#mapGuideBg)" />
          </Svg>
          {/* Moving map: zooms in, then shows the opacity slider, like a video (web GuideMapDemo) */}
          <GuideMapDemo reduceMotion={reduceMotion} />
          {/* Fade into the white card. Transparency via stopOpacity: Android's SVG gradient ignores the
              alpha in an rgba() stopColor, which drew this strip as solid white (hard edge). */}
          <View style={s.fade}>
            <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
              <Defs>
                <LinearGradient id="mapGuideFade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#ffffff" stopOpacity={0} />
                  <Stop offset="1" stopColor="#ffffff" stopOpacity={1} />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#mapGuideFade)" />
            </Svg>
          </View>
        </View>
        <View style={s.body}>
          <View style={{ alignItems: 'center' }}>
            <Text style={s.title}>Zoom in to explore</Text>
            <Text style={s.text}>Pinch or scroll to zoom into the map</Text>
          </View>
          <Pressable onPress={onClose} style={({ pressed }) => [s.next, pressed && { transform: [{ scale: 0.97 }] }]}>
            <Animated.View pointerEvents="none" style={[s.shine, { transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-250, 250] }) }] }]} />
            <Text style={s.nextText}>Next</Text>
            <Animated.View style={{ transform: [{ translateX: wave(arrow).interpolate({ inputRange: [0, 1], outputRange: [0, 5] }) }] }}>
              <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                <Path d="M9 5l7 7-7 7" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </Animated.View>
          </Pressable>
        </View>
      </View>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  overlay: { alignItems: 'center', justifyContent: 'center', zIndex: 70, elevation: 30 },
  // version1: background rgba(0,0,0,0.55) + card boxShadow (user chose the web look, 2026-11-30)
  dim: { backgroundColor: 'rgba(0,0,0,0.55)' },
  // Shadow on this wrapper, because the card inside clips (overflow hidden)
  cardWrap: { width: CARD_W, borderRadius: 24, backgroundColor: '#fff', boxShadow: '0px 32px 80px rgba(0,0,0,0.28), 0px 4px 20px rgba(0,0,0,0.1)' },
  card: { borderRadius: 24, overflow: 'hidden' },
  imageWrap: { height: 170, overflow: 'hidden' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 40 },
  body: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, alignItems: 'center', gap: 12 },
  title: { fontSize: 16, fontFamily: fonts.bold, color: '#14181f' },
  text: { fontSize: 12, lineHeight: 20, color: '#9aa1ab', fontFamily: fonts.regular, marginTop: 4 },
  next: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    // Design: 48 high, radius 12, #004aad, box-shadow 0 6px 10px rgba(0,74,173,.4)
    height: 48, borderRadius: 12, overflow: 'hidden', backgroundColor: '#004aad',
    boxShadow: '0px 6px 10px rgba(0,74,173,0.4)',
  },
  shine: { position: 'absolute', top: 0, bottom: 0, width: 80, backgroundColor: 'rgba(255,255,255,0.25)' },
  nextText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
});
