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
  useWindowDimensions,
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

const DEFAULT_EASING = Easing.out(Easing.cubic);

type PresenceOptions = {
  /** Closing duration (defaults to the opening one) */
  outDuration?: number;
  inEasing?: (t: number) => number;
  outEasing?: (t: number) => number;
};

/** Keeps children mounted while they animate out */
export function usePresence(visible: boolean, duration = 220, opts?: PresenceOptions) {
  const [mounted, setMounted] = useState(visible);
  const anim = useState(() => new Animated.Value(visible ? 1 : 0))[0];
  // Opening: mount in the same render (no extra render from an effect)
  if (visible && !mounted) setMounted(true);
  // Pass a module-level constant as opts, so these stay stable between renders
  const { outDuration = duration, inEasing = DEFAULT_EASING, outEasing = DEFAULT_EASING } = opts ?? {};
  useEffect(() => {
    // Starts from wherever the value is, so closing mid-open (or the reverse) never jumps
    Animated.timing(anim, {
      toValue: visible ? 1 : 0,
      duration: visible ? duration : outDuration,
      easing: visible ? inEasing : outEasing,
      useNativeDriver: true,
    }).start(({ finished }) => { if (finished && !visible) setMounted(false); });
  }, [visible, anim, duration, outDuration, inEasing, outEasing]);
  return { mounted, anim };
}

// Bottom sheets: an unhurried glide up that settles softly, and a smooth glide back down.
// In: the iOS sheet curve — an even, steady rise with a long soft landing (not a fast "shoot" then crawl).
// Out: ease-in-out, so it starts gently and is already easing off as it leaves the screen (no snap).
const SHEET_IN_MS = 480;
const SHEET_PRESENCE: PresenceOptions = {
  outDuration: 360,
  inEasing: Easing.bezier(0.32, 0.72, 0, 1),
  outEasing: Easing.bezier(0.4, 0, 0.6, 1),
};

/** Android back button closes the top-most open layer */
export function useBackClose(active: boolean, onClose: () => void) {
  // Latest onClose, updated after each render (before the back button can be pressed)
  const ref = useRef(onClose);
  useEffect(() => { ref.current = onClose; });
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
  const { mounted, anim } = usePresence(visible, SHEET_IN_MS, SHEET_PRESENCE);
  useBackClose(visible, onClose);
  const { height: windowH } = useWindowDimensions();
  // The sheet's own height: it slides in from fully below the screen edge. Until it is measured the
  // screen height is used, so the very first frame is already off-screen (no flash at the final spot).
  const [sheetH, setSheetH] = useState(0);
  if (!mounted) return null;
  const travel = (sheetH || windowH) + bottom;
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] });
  // Solid early in the rise (never see-through while it moves up); on closing it fades out over the
  // last part of the slide, as it reaches the screen edge
  const opacity = anim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] });
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex, ...(elevation ? { elevation } : {}) }]} pointerEvents="box-none">
      {backdrop && (
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)', opacity: anim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={dismissOnBackdrop ? onClose : undefined} />
        </Animated.View>
      )}
      <Animated.View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setSheetH(h);
          onHeight?.(h);
        }}
        style={[styles.sheet, { bottom, maxHeight, ...(height ? { height } : {}), opacity, transform: [{ translateY }] }, style]}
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
