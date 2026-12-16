import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthContext';
import { useToast } from '@/components/ui';
import { BRAND_RED, TEXT_DARK } from '@/lib/config';
import { fonts } from '@/lib/fonts';
import { takeLoggedOutNote } from '@/lib/events';
import { useSplashLeft } from '@/lib/splashState';

// Pin layers fill their box; without explicit size Android draws them at their pixel size
const MARK = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' } as const;

// Design blue for this screen (#004aad)
const BLUE = '#004aad';

const POINTS: [string, string][] = [
  ['DP & Regional Plan overlays on satellite', BLUE],
  ['7/12 owner details in one tap', BLUE],
  ['Client-ready PDF reports', BRAND_RED],
  ['Export and share with others', BRAND_RED],
];

// Fade-in (PlotMitra Prototype v2 `wIn`): each part fades in while sliding up 8px, 0.5s, one after another
const FADE_DELAYS = [250, 330, 410, 490, 570]; // logo, title, description, points, button
const FADE_EASING = Easing.bezier(0.2, 0.8, 0.2, 1);

function useFadeIn() {
  const [values] = useState(() => FADE_DELAYS.map(() => new Animated.Value(0)));
  // Starts when the splash starts fading out (at once if it is already gone, e.g. after log-out)
  const splashLeft = useSplashLeft();
  useEffect(() => {
    if (!splashLeft) return;
    let anim: Animated.CompositeAnimation | null = null;
    let alive = true;
    // Android "Remove animations": show everything at once
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduce) => {
      if (!alive) return;
      if (reduce) { values.forEach((v) => v.setValue(1)); return; }
      anim = Animated.parallel(values.map((v, i) => Animated.timing(v, {
        toValue: 1, duration: 500, delay: FADE_DELAYS[i], easing: FADE_EASING, useNativeDriver: true,
      })));
      anim.start();
    });
    return () => { alive = false; anim?.stop(); };
  }, [values, splashLeft]);
  return values.map((v) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
  }));
}

export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

export default function Welcome() {
  const insets = useSafeAreaInsets();
  const { dismissWelcome } = useAuth();
  const fade = useFadeIn();
  // After Logout on the Account page (design): "Logged out" for 2s
  const toast = useToast();
  const [loggedOut] = useState(takeLoggedOutNote);
  useEffect(() => {
    if (loggedOut) toast.show('Logged out');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedOut]);

  const explore = () => {
    dismissWelcome();
    router.replace('/map');
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <View style={styles.body}>
        <Animated.View style={[styles.mark, fade[0]]} accessibilityLabel="PlotMitra logo">
          <Image source={require('../../assets/images/sky-mark-red.png')} style={MARK} resizeMode="contain" />
          <Image source={require('../../assets/images/sky-mark-blue.png')} style={MARK} resizeMode="contain" />
        </Animated.View>

        <Animated.Text style={[styles.title, fade[1]]}>
          <Text style={{ color: BLUE }}>Every plot,</Text>{'\n'}
          <Text style={{ color: BRAND_RED }}>decoded.</Text>
        </Animated.Text>
        <Animated.Text style={[styles.subtitle, fade[2]]}>
          DP Zoning, FSI, Challan Calculations, Survey Number boundaries, Ready Reckoner rates and many more layers for any location in Maharashtra.
        </Animated.Text>

        <Animated.View style={[styles.points, fade[3]]}>
          {POINTS.map(([text, color]) => (
            <View key={text} style={styles.point}>
              <View style={[styles.dot, { backgroundColor: color }]} />
              <Text style={[styles.pointText, { color }]}>{text}</Text>
            </View>
          ))}
        </Animated.View>
      </View>

      <Animated.View style={fade[4]}>
        <Pressable onPress={explore} style={({ pressed }) => [styles.button, pressed && { opacity: 0.9 }]}>
          <Text style={styles.buttonText}>Explore the map</Text>
        </Pressable>
      </Animated.View>
      {toast.node}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff', paddingHorizontal: 24 },
  body: { flex: 1, justifyContent: 'center', paddingBottom: '12%' },
  mark: { width: 40, height: 64 },
  title: { marginTop: 28, fontSize: 32, lineHeight: 37, fontFamily: fonts.extrabold, color: TEXT_DARK, maxWidth: 320 },
  // Design: 15 / 22, #3a4866
  subtitle: { marginTop: 12, fontSize: 15, lineHeight: 22, fontFamily: fonts.regular, color: '#3a4866' },
  points: { marginTop: 24, gap: 12 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pointText: { fontSize: 14, fontFamily: fonts.semibold, color: TEXT_DARK },
  button: { height: 52, borderRadius: 12, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontFamily: fonts.bold },
});
