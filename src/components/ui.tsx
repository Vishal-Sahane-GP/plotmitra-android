import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BRAND_BLUE, TEXT_DARK, TEXT_MUTED } from '@/lib/config';
import { fonts } from '@/lib/fonts';

export const C = {
  blue: BRAND_BLUE,
  red: '#e3262d',
  dark: TEXT_DARK,
  muted: TEXT_MUTED,
  faint: '#6b7380',
  border: '#e6e9ee',
  line: '#eef0f3',
  chip: '#f1f3f6',
  page: '#f5f6f8',
  purple: '#a855f7',
  pink: '#ec4899',
  green: '#1f8a4c',
};

/** Keeps children mounted while they animate out */
export function usePresence(visible: boolean, duration = 220) {
  const [mounted, setMounted] = useState(visible);
  const anim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  useEffect(() => {
    if (visible) setMounted(true);
    Animated.timing(anim, {
      toValue: visible ? 1 : 0,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => { if (finished && !visible) setMounted(false); });
  }, [visible, anim, duration]);
  return { mounted, anim };
}

/** Android back button closes the top-most open layer */
export function useBackClose(active: boolean, onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { ref.current(); return true; });
    return () => sub.remove();
  }, [active]);
}

type SheetProps = {
  /** Android draws higher-elevation siblings on top regardless of zIndex; set above the nav bar (18) to cover it */
  elevation?: number;
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  bottom?: number;
  maxHeight?: number | `${number}%`;
  height?: number | `${number}%`;
  backdrop?: boolean;
  dismissOnBackdrop?: boolean;
  style?: StyleProp<ViewStyle>;
  zIndex?: number;
  /** Called with the sheet's laid-out height (it changes as the content grows) */
  onHeight?: (h: number) => void;
};

/** Bottom sheet with slide-up animation and optional dimmed backdrop */
export function Sheet({ visible, onClose, children, bottom = 0, maxHeight = '82%', height, backdrop = true,
  dismissOnBackdrop = true, style, zIndex = 60, elevation, onHeight }: SheetProps) {
  const { mounted, anim } = usePresence(visible);
  useBackClose(visible, onClose);
  if (!mounted) return null;
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [60, 0] });
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex, ...(elevation ? { elevation } : {}) }]} pointerEvents="box-none">
      {backdrop && (
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)', opacity: anim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={dismissOnBackdrop ? onClose : undefined} />
        </Animated.View>
      )}
      <Animated.View
        onLayout={onHeight ? (e) => onHeight(e.nativeEvent.layout.height) : undefined}
        style={[styles.sheet, { bottom, maxHeight, ...(height ? { height } : {}), opacity: anim, transform: [{ translateY }] }, style]}
      >
        {children}
      </Animated.View>
    </View>
  );
}

export function Handle() {
  return <View style={styles.handleWrap}><View style={styles.handle} /></View>;
}

export function Button({ label, onPress, loading, disabled, variant = 'primary', style, icon, color }: {
  label: string; onPress?: () => void; loading?: boolean; disabled?: boolean;
  variant?: 'primary' | 'outline' | 'ghost'; style?: StyleProp<ViewStyle>; icon?: ReactNode; color?: string;
}) {
  const off = disabled || loading;
  const bg = variant === 'primary' ? (color ?? C.blue) : '#fff';
  const fg = variant === 'primary' ? '#fff' : (color ?? C.dark);
  return (
    <Pressable onPress={onPress} disabled={off}
      style={({ pressed }) => [styles.btn, { backgroundColor: bg },
        variant === 'outline' && { borderWidth: 1, borderColor: '#d9dde3' },
        variant === 'ghost' && { backgroundColor: 'transparent' },
        off && { opacity: 0.55 }, pressed && { opacity: 0.85 }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon}
          <Text style={[styles.btnText, { color: fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Small centered toast at the bottom */
export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const show = (m: string, ms = 2000) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg(m);
    timer.current = setTimeout(() => setMsg(null), ms);
  };
  const node = msg ? (
    <View pointerEvents="none" style={styles.toastWrap}><Text style={styles.toast}>{msg}</Text></View>
  ) : null;
  return { show, node };
}

export const styles = StyleSheet.create({
  sheet: {
    position: 'absolute', left: 0, right: 0, backgroundColor: '#fff',
    borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden', elevation: 16,
  },
  handleWrap: { alignItems: 'center', paddingTop: 10, paddingBottom: 6 },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#d5d9e0' },
  btn: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontSize: 14, fontFamily: fonts.bold },
  toastWrap: { position: 'absolute', bottom: 90, left: 0, right: 0, alignItems: 'center', zIndex: 200 },
  toast: {
    backgroundColor: C.dark, color: '#fff', fontSize: 13, fontFamily: fonts.semibold,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, overflow: 'hidden',
  },
});
