import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Loading placeholders in the design's style (PlotMitra Prototype v2 pmSkel): grey #e3e8ef bars whose opacity goes
 * 1 ⇄ 0.45 every 0.8 s, staggered by `d` seconds (0 / .1 / .2 / .3) so they don't pulse all at once. The fade runs
 * on the phone's animation thread. Used where the design has no skeleton of its own, shaped like the real content.
 */
export const SKEL = '#e3e8ef';

export function Skel({ w, h, r, d = 0, style }: { w?: DimensionValue; h: number; r: number; d?: number; style?: StyleProp<ViewStyle> }) {
  const [op] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const ease = Easing.inOut(Easing.ease);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(op, { toValue: 0.45, duration: 800, easing: ease, useNativeDriver: true }),
      Animated.timing(op, { toValue: 1, duration: 800, easing: ease, useNativeDriver: true }),
    ]));
    const t = setTimeout(() => loop.start(), d * 1000);
    return () => { clearTimeout(t); loop.stop(); };
  }, [op, d]);
  return <Animated.View style={[{ width: w, height: h, borderRadius: r, backgroundColor: SKEL, opacity: op, flexShrink: 0 }, style]} />;
}

/** A line as tall as the text it stands for (`h`), its bars centred and 8 apart */
export function SkLine({ h, children, style }: { h: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: h, flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>{children}</View>;
}

/** Wraps a skeleton so screen readers hear "Loading" once instead of nothing */
export function SkGroup({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={style}>{children}</View>;
}
