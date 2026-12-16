import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderHandlers,
  type PanResponderGestureState,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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

// Swipe: a 100 px pull or a quick flick down closes / leaves full screen; up past a third (or a quick flick) fills it
const swipeDown = (g: PanResponderGestureState) => g.dy > 100 || (g.vy > 0.5 && g.dy > 20);
// The finishing move after the finger lets go: a soft spring, no bounce (about 0.3 s)
const SETTLE = { bounciness: 0, speed: 14 };

/** Full-screen state kept outside the popup (Land Insights popups: the sheet around them follows it too) */
export type SwipeState = {
  progress: Animated.Value; full: boolean; setFull: (v: boolean) => void; sizing: boolean; setSizing: (v: boolean) => void;
};

/**
 * Swipes for a bottom popup, following the finger:
 * - drag down: the popup moves down with the finger; let go after 100 px (or a flick) and it slides away (onClose)
 * - drag up: it grows with the finger towards full screen; let go past a third (or a flick) and it springs to
 *   full screen, else back; from full screen a drag down shrinks it with the finger, back to its normal size
 * Caught anywhere a drag isn't taken by something else: a list being scrolled keeps scrolling, a tap still taps.
 * `drag` (moves, native driver) goes into the popup's translateY on an outer view; `sizeStyle` (height, corners,
 * status-bar room; JS driver) onto the popup itself; `panHandlers` onto the popup; `setHeight` with its height.
 * `progress`: 0 normal size → 1 full screen; `sizing`: the height is being driven (finger or settle).
 */
export function useSheetSwipe({ enabled, active, onClose, fullHeight, ext, capture = false }: {
  enabled: boolean; active: boolean; onClose: () => void; fullHeight: number; ext?: SwipeState;
  /** Take the drag before the children and keep it (a popup's top bar: its ✕ still gets a tap) */
  capture?: boolean;
}) {
  const [drag] = useState(() => new Animated.Value(0));
  const [ownProgress] = useState(() => new Animated.Value(0));
  const [ownFull, setOwnFull] = useState(false);
  const [ownSizing, setOwnSizing] = useState(false);
  const progress = ext?.progress ?? ownProgress;
  const full = ext ? ext.full : ownFull;
  const sizing = ext ? ext.sizing : ownSizing;
  // Closed: the next opening is at the normal size, with no pull left over
  if (!ext && !active && (ownFull || ownSizing)) { setOwnFull(false); setOwnSizing(false); }
  useEffect(() => {
    if (!active) return;
    drag.setValue(0);
    if (!ext) ownProgress.setValue(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, drag, ownProgress]);
  // Normal height (the popup's own, measured while not being sized) and the one the drag started from
  const [base, setBase] = useState(0);
  const height = useRef(0);
  const sizingNow = useRef(false);
  const baseNow = useRef(0);
  const setFull = ext?.setFull ?? setOwnFull;
  const setSizing = ext?.setSizing ?? setOwnSizing;
  const latest = useRef({ full, onClose, fullHeight, progress, setFull, setSizing });
  useEffect(() => { latest.current = { full, onClose, fullHeight, progress, setFull, setSizing }; });
  // The refs are read only inside the gesture callbacks (on a swipe), never while rendering
  const [pan] = useState(() => {
    let fromFull = false;
    const sizeOn = (on: boolean) => { sizingNow.current = on; latest.current.setSizing(on); };
    const range = () => Math.max(1, latest.current.fullHeight - baseNow.current);
    const toFull = () => {
      latest.current.setFull(true);
      Animated.spring(drag, { toValue: 0, ...SETTLE, useNativeDriver: true }).start();
      Animated.spring(latest.current.progress, { toValue: 1, ...SETTLE, useNativeDriver: false })
        .start(({ finished }) => { if (finished) sizeOn(false); });
    };
    const toNormal = () => {
      Animated.spring(drag, { toValue: 0, ...SETTLE, useNativeDriver: true }).start();
      Animated.spring(latest.current.progress, { toValue: 0, ...SETTLE, useNativeDriver: false })
        .start(({ finished }) => { if (finished) { latest.current.setFull(false); sizeOn(false); } });
    };
    const vertical = (_: unknown, g: PanResponderGestureState) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2;
    return PanResponder.create({
      // Only a clear vertical drag; asked after the children, so lists, sliders and buttons go first
      onMoveShouldSetPanResponder: vertical,
      ...(capture ? { onMoveShouldSetPanResponderCapture: vertical, onPanResponderTerminationRequest: () => false } : {}),
      onPanResponderGrant: () => {
        fromFull = latest.current.full;
        latest.current.progress.stopAnimation();
        drag.stopAnimation();
        if (!fromFull && !sizingNow.current) { baseNow.current = height.current; setBase(height.current); }
        if (fromFull) sizeOn(true);
      },
      onPanResponderMove: (_, g) => {
        const r = range();
        if (fromFull) {
          // Shrinks with the finger down to the normal size, then moves down
          const d = Math.max(0, g.dy);
          latest.current.progress.setValue(Math.max(0, 1 - d / r));
          drag.setValue(Math.max(0, d - r));
        } else if (g.dy < 0) {
          if (!sizingNow.current) sizeOn(true);
          latest.current.progress.setValue(Math.min(1, -g.dy / r));
          drag.setValue(0);
        } else {
          if (sizingNow.current) latest.current.progress.setValue(0);
          drag.setValue(g.dy);
        }
      },
      onPanResponderRelease: (_, g) => {
        if (fromFull) {
          if (swipeDown(g)) toNormal(); else toFull();
          return;
        }
        if (g.dy >= 0) {
          if (sizingNow.current) toNormal();
          if (swipeDown(g)) {
            Animated.timing(drag, { toValue: height.current + 40, duration: 220, easing: Easing.in(Easing.ease), useNativeDriver: true })
              .start(({ finished }) => { if (finished) latest.current.onClose(); });
          } else Animated.spring(drag, { toValue: 0, ...SETTLE, useNativeDriver: true }).start();
          return;
        }
        if (-g.dy / range() > 1 / 3 || (g.vy < -0.5 && g.dy < -20)) toFull(); else toNormal();
      },
      onPanResponderTerminate: () => { if (fromFull) toFull(); else toNormal(); },
    });
  });
  /** The popup's size while swiped: `radius` its normal top corners, `padTop` its normal top padding */
  const sizeStyle = (o: { radius: number; padTop: number; topInset: number }) => sizing ? {
    height: progress.interpolate({ inputRange: [0, 1], outputRange: [base, fullHeight] }),
    maxHeight: fullHeight, flexShrink: 0,
    borderTopLeftRadius: progress.interpolate({ inputRange: [0.85, 1], outputRange: [o.radius, 0], extrapolate: 'clamp' }),
    borderTopRightRadius: progress.interpolate({ inputRange: [0.85, 1], outputRange: [o.radius, 0], extrapolate: 'clamp' }),
    paddingTop: progress.interpolate({ inputRange: [0.7, 1], outputRange: [o.padTop, o.padTop + o.topInset], extrapolate: 'clamp' }),
  } : full ? {
    height: '100%' as const, maxHeight: '100%' as const, flexShrink: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0, paddingTop: o.padTop + o.topInset,
  } : null;
  return {
    drag, full, sizing, progress, sizeStyle,
    panHandlers: enabled ? pan.panHandlers : ({} as GestureResponderHandlers),
    /** The popup's laid-out height; ignored while it is being sized */
    setHeight: (h: number) => {
      if (sizingNow.current || full) return;
      height.current = h;
    },
  };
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
  /** Swipe down to close, up for full screen (useSheetSwipe) */
  swipe?: boolean;
  /** Size driven from outside (Land Insights while one of its popups grows to full screen) */
  sizeStyle?: object | null;
};

/** Bottom sheet with slide-up animation and optional dimmed backdrop */
export function Sheet({ visible, onClose, children, bottom = 0, maxHeight = '82%', height, backdrop = true,
  dismissOnBackdrop = true, style, zIndex = 60, elevation, onHeight, swipe = false, sizeStyle }: SheetProps) {
  const { mounted, anim } = usePresence(visible, SHEET_IN_MS, SHEET_PRESENCE);
  useBackClose(visible, onClose);
  const insets = useSafeAreaInsets();
  const { height: windowH } = useWindowDimensions();
  const sw = useSheetSwipe({ enabled: swipe, active: visible, onClose, fullHeight: windowH - bottom });
  const flat = StyleSheet.flatten(style) ?? {};
  const radius = typeof flat.borderTopLeftRadius === 'number' ? flat.borderTopLeftRadius : 22;
  const padTop = typeof flat.paddingTop === 'number' ? flat.paddingTop : 0;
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
      {/* Outer: moves (slide in / out, the finger's pull; native driver). Inner: the sheet, sized (JS driver) */}
      <Animated.View pointerEvents="box-none" style={[styles.sheetSlot, { bottom, opacity, transform: [{ translateY: Animated.add(translateY, sw.drag) }] }]}>
        <Animated.View
          {...sw.panHandlers}
          onLayout={(e) => {
            // Not on every frame while it is being sized by a swipe
            if (sw.sizing || sizeStyle) return;
            const h = e.nativeEvent.layout.height;
            setSheetH(h);
            sw.setHeight(h);
            onHeight?.(h);
          }}
          style={[styles.sheet, { maxHeight, ...(height ? { height } : {}) }, style,
            sw.sizeStyle({ radius, padTop, topInset: insets.top }), sizeStyle]}
        >
          {children}
        </Animated.View>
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

/**
 * Small centered toast at the bottom (design: #14181f, 13 SemiBold, 2s).
 * `bottom`: distance from the bottom of its parent (default 90); the map passes the height of whatever
 * is at the bottom (plot card, tool card, nav bar) so the toast sits just above it.
 */
export function useToast(bottom = 90) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const show = (m: string, ms = 2000) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg(m);
    timer.current = setTimeout(() => setMsg(null), ms);
  };
  const node = msg ? (
    <View pointerEvents="none" style={[styles.toastWrap, { bottom }]}><Text style={styles.toast}>{msg}</Text></View>
  ) : null;
  return { show, node };
}

export const styles = StyleSheet.create({
  // Fills the screen above `bottom` and holds the sheet at its foot (percent heights are of this)
  sheetSlot: { position: 'absolute', top: 0, left: 0, right: 0, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden', elevation: 16,
  },
  handleWrap: { alignItems: 'center', paddingTop: 10, paddingBottom: 6 },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#d5d9e0' },
  btn: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontSize: 14, fontFamily: fonts.bold },
  // Always on top (design z-index 600): elevation too, so Android draws it over cards and sheets
  toastWrap: { position: 'absolute', bottom: 90, left: 0, right: 0, alignItems: 'center', zIndex: 600, elevation: 40 },
  toast: {
    backgroundColor: C.dark, color: '#fff', fontSize: 13, fontFamily: fonts.semibold,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, overflow: 'hidden',
  },
});
