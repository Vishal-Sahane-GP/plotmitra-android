import { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, usePresence } from '@/components/ui';
import { fonts } from '@/lib/fonts';

/** "Zoom in to explore" card with a pinch animation (MapGuideTooltip.jsx) */
export function MapGuide({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { mounted, anim } = usePresence(visible);
  const pinch = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pinch, { toValue: 1, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(pinch, { toValue: 0, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [visible, pinch]);

  if (!mounted) return null;
  const finger = (dx: number, dy: number) => ({
    transform: [
      { translateX: pinch.interpolate({ inputRange: [0, 1], outputRange: [0, dx] }) },
      { translateY: pinch.interpolate({ inputRange: [0, 1], outputRange: [0, dy] }) },
    ],
  });
  const ring = { opacity: pinch.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
    transform: [{ scale: pinch.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.6] }) }] };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.overlay, { opacity: anim }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={s.card}>
        <View style={s.imageWrap}>
          <Image source={require('../../../assets/images/map-guide.jpg')} style={s.image} resizeMode="cover" />
          <Animated.View style={[s.ring, ring]} />
          <Animated.Text style={[s.finger, finger(20, -20), { transform: [...finger(20, -20).transform, { rotate: '-15deg' }] }]}>👆</Animated.Text>
          <Animated.Text style={[s.finger, { fontSize: 26 }, { transform: [...finger(-18, 18).transform, { rotate: '150deg' }] }]}>👆</Animated.Text>
        </View>
        <View style={s.body}>
          <Text style={s.title}>Zoom in to explore</Text>
          <Text style={s.text}>Pinch to zoom into the map</Text>
          <Button label="Got it" color="#a855f7" onPress={onClose} style={{ alignSelf: 'stretch', height: 44 }} />
        </View>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  overlay: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', zIndex: 70 },
  card: { width: 290, backgroundColor: '#fff', borderRadius: 24, overflow: 'hidden', elevation: 20 },
  imageWrap: { height: 170, alignItems: 'center', justifyContent: 'center' },
  image: { ...StyleSheet.absoluteFill as object, width: '100%', height: '100%' },
  ring: { position: 'absolute', width: 90, height: 90, borderRadius: 45, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' },
  finger: { position: 'absolute', fontSize: 30 },
  body: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontFamily: fonts.bold, color: '#111827' },
  text: { fontSize: 12, color: '#9ca3af', fontFamily: fonts.regular, marginBottom: 4 },
});
