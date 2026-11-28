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
import { Lock, X } from 'lucide-react-native';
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
};

/** Bottom sheet with slide-up animation and optional dimmed backdrop */
export function Sheet({ visible, onClose, children, bottom = 0, maxHeight = '82%', height, backdrop = true,
  dismissOnBackdrop = true, style, zIndex = 60 }: SheetProps) {
  const { mounted, anim } = usePresence(visible);
  useBackClose(visible, onClose);
  if (!mounted) return null;
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [60, 0] });
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex }]} pointerEvents="box-none">
      {backdrop && (
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)', opacity: anim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={dismissOnBackdrop ? onClose : undefined} />
        </Animated.View>
      )}
      <Animated.View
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

export function SheetHeader({ title, onClose, right }: { title: string; onClose: () => void; right?: ReactNode }) {
  return (
    <View style={styles.sheetHeader}>
      <Text style={styles.sheetTitle}>{title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {right}
        <CloseButton onPress={onClose} />
      </View>
    </View>
  );
}

export function CloseButton({ onPress, size = 36 }: { onPress: () => void; size?: number }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityLabel="Close"
      style={[styles.round, { width: size, height: size, borderRadius: size / 2 }]}>
      <X size={16} color={C.muted} strokeWidth={2.2} />
    </Pressable>
  );
}

export function RoundButton({ onPress, children, active, size = 42, style, label }: {
  onPress: () => void; children: ReactNode; active?: boolean; size?: number; style?: StyleProp<ViewStyle>; label?: string;
}) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label}
      style={({ pressed }) => [styles.fab, { width: size, height: size, borderRadius: size / 2 },
        active && { backgroundColor: C.purple }, pressed && { transform: [{ scale: 0.92 }] }, style]}>
      {children}
    </Pressable>
  );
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

export function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: value ? 1 : 0, duration: 180, useNativeDriver: false }).start();
  }, [value, anim]);
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }}
      accessibilityLabel={label} hitSlop={8}>
      <Animated.View style={[styles.switch, { backgroundColor: anim.interpolate({ inputRange: [0, 1], outputRange: ['#d9dde3', C.blue] }) }]}>
        <Animated.View style={[styles.knob, { transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 16] }) }] }]} />
      </Animated.View>
    </Pressable>
  );
}

export function StateText({ children }: { children: ReactNode }) {
  return <Text style={styles.stateText}>{children}</Text>;
}

/** "Locked" card shown when the backend refuses a feature on the current plan */
export function LockCard({ title, text, onUpgrade, button = 'See plans' }: {
  title: string; text?: string; onUpgrade?: () => void; button?: string;
}) {
  return (
    <View style={styles.lockCard}>
      <View style={styles.lockIcon}><Lock size={20} color={C.red} strokeWidth={2.2} /></View>
      <Text style={styles.lockTitle}>{title}</Text>
      {!!text && <Text style={styles.lockText}>{text}</Text>}
      {onUpgrade && <Button label={button} onPress={onUpgrade} style={{ marginTop: 4, paddingHorizontal: 20, height: 44 }} />}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionLabel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <Text style={[styles.sectionLabel, style as any]}>{children}</Text>;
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
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  sheetTitle: { fontSize: 16, fontFamily: fonts.extrabold, color: C.dark },
  round: { backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  fab: { backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 6 },
  btn: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontSize: 14, fontFamily: fonts.bold },
  switch: { width: 36, height: 20, borderRadius: 10, padding: 2 },
  knob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff', elevation: 2 },
  stateText: { paddingVertical: 32, textAlign: 'center', fontSize: 13, fontFamily: fonts.regular, color: C.faint },
  lockCard: {
    backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 16,
    alignItems: 'center', gap: 8, paddingVertical: 22, paddingHorizontal: 18,
  },
  lockIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fdecec', alignItems: 'center', justifyContent: 'center' },
  lockTitle: { fontSize: 16, fontFamily: fonts.bold, color: C.dark, textAlign: 'center' },
  lockText: { fontSize: 13, lineHeight: 19, fontFamily: fonts.regular, color: C.muted, textAlign: 'center' },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 12 },
  sectionLabel: { fontSize: 11, fontFamily: fonts.bold, letterSpacing: 0.9, textTransform: 'uppercase', color: C.faint },
  toastWrap: { position: 'absolute', bottom: 90, left: 0, right: 0, alignItems: 'center', zIndex: 200 },
  toast: {
    backgroundColor: C.dark, color: '#fff', fontSize: 13, fontFamily: fonts.semibold,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, overflow: 'hidden',
  },
});
