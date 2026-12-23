import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import { DragZone, usePopupSlot } from './PopupHost';

/**
 * Land Insights section popup (design2 secPop): a row ("Any restrictions?", "Ready Reckoner rates", "Who owns it?")
 * opens its panel with the section's title and a round ✕. Inside Land Insights it opens in the sheet itself,
 * under the header, with no backdrop (PopupHost); tapping above it, ✕ and Back close it. Elsewhere it falls
 * back to a Modal over the dimmed screen.
 */
export function SectionSheet({ title, visible, onClose, children, scroll = true, fill = false, icon, value, initialScrollY, onScrollY, swipe = true }: {
  title: string; visible: boolean; onClose: () => void; children: ReactNode;
  /** false: the content scrolls itself (a fixed top over a scrolling list, e.g. Ready Reckoner rates) */
  scroll?: boolean;
  /** Opens at its full height and keeps it (only what is inside fills in), e.g. Ready Reckoner rates */
  fill?: boolean;
  /**
   * design3 header (e.g. "Who owns it?"): a white top with a line under it — the icon in a 40 tile, the title
   * small over `value` large ("4 owners"), ✕ — over a #f4f7fb body. Without `icon`, the plain secPop header.
   */
  icon?: ReactNode;
  value?: ReactNode;
  /** With `icon`: opens scrolled this far (e.g. the layouts list after Back from the map) */
  initialScrollY?: number;
  /** With `icon`: tells how far the body is scrolled */
  onScrollY?: (y: number) => void;
  /** false: no swipe on the top bar (up for full screen, down to close); closes with ✕, Back or a tap above */
  swipe?: boolean;
}) {
  // The top bar: draggable, or a plain view when the swipe is off
  const Top = swipe ? DragZone : View;
  const insets = useSafeAreaInsets();
  // The scroll to restore, applied once the content has its height
  const bodyRef = useRef<ScrollViewInstance>(null);
  const pendingY = useRef(initialScrollY ?? 0);
  if (icon) {
    const card = (
      <>
        {/* Swipe here (when on): up for full screen, down to close */}
        <Top style={c.top}>
          <View style={s.handleWrap}><View style={s.handle} /></View>
          <View style={c.head}>
            <View style={c.iconTile}>{icon}</View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={c.title}>{title}</Text>
              {value != null && <View style={c.valueRow}>{typeof value === 'string' ? <Text style={c.value}>{value}</Text> : value}</View>}
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"
              style={({ pressed }) => [s.close, c.close, pressed && { backgroundColor: '#e6e9ee' }]}>
              <X size={14} color="#4a5260" strokeWidth={2.4} />
            </Pressable>
          </View>
        </Top>
        {scroll ? (
          <ScrollView ref={bodyRef} style={c.body} contentContainerStyle={[c.bodyIn, { paddingBottom: 16 + insets.bottom }]} keyboardShouldPersistTaps="handled"
            scrollEventThrottle={64} onScroll={onScrollY && ((e) => onScrollY(e.nativeEvent.contentOffset.y))}
            onContentSizeChange={(_, h) => {
              // Rows may come in batches: scroll as the content grows, done once it reaches the place
              if (pendingY.current <= 0) return;
              bodyRef.current?.scrollTo({ y: pendingY.current, animated: false });
              if (h >= pendingY.current + 400) pendingY.current = 0;
            }}>
            {children}
          </ScrollView>
        ) : (
          // The content scrolls itself (Ready Reckoner rates: chips and tabs fixed, the rates scrolling)
          <View style={[c.body, c.bodyIn, { paddingBottom: 16 + insets.bottom }, fill && { flexGrow: 1 }]}>{children}</View>
        )}
      </>
    );
    return (
      <SectionHost visible={visible} onClose={onClose} fill={fill} hostStyle={[c.hostCard, fill && { flexGrow: 1 }]} sheetStyle={c.sheet}>
        {card}
      </SectionHost>
    );
  }
  // design secPop: handle, title row and content 12 apart, 10 above the handle, 16 at the sides and bottom
  const inner = (
    <>
      {/* Swipe here (when on): up for full screen, down to close */}
      <Top style={s.drag}>
        <View style={s.handleWrap}><View style={s.handle} /></View>
        <View style={s.head}>
          <Text style={s.title}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"
            style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
            <X size={14} color="#4a5260" strokeWidth={2.4} />
          </Pressable>
        </View>
      </Top>
      {scroll ? (
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 + insets.bottom }} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : <View style={[{ flexShrink: 1, paddingHorizontal: 16 }, fill && { flexGrow: 1 }]}>{children}</View>}
    </>
  );
  return (
    <SectionHost visible={visible} onClose={onClose} fill={fill} hostStyle={[s.hostCard, fill && { flexGrow: 1 }]} sheetStyle={s.sheet}>
      {inner}
    </SectionHost>
  );
}

/** Inside Land Insights: handed to its popup layer; elsewhere a Modal over the dimmed screen */
function SectionHost({ visible, onClose, fill = false, hostStyle, sheetStyle, children }: {
  visible: boolean; onClose: () => void; fill?: boolean; hostStyle: StyleProp<ViewStyle>; sheetStyle: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const inner = children;
  const hosted = usePopupSlot(visible, onClose, <View style={hostStyle}>{inner}</View>, fill);
  // Fallback (no Land Insights host): design pmPeek, rises 24 px and fades in over 0.25 s
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (hosted || !visible) return;
    rise.setValue(0);
    Animated.timing(rise, { toValue: 1, duration: 250, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [hosted, visible, rise]);
  if (hosted) return null;
  const translateY = rise.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });
  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <Animated.View style={[sheetStyle, { opacity: rise, transform: [{ translateY }] }]}>
          {inner}
        </Animated.View>
      </View>
    </Modal>
  );
}

// PlotMitra Prototype v2 secPop: 10 above the handle, handle / title row / content 12 apart, 16 at the sides and bottom
const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,24,31,0.4)' },
  sheet: { maxHeight: '78%', backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, gap: 12 },
  hostCard: { flexShrink: 1, paddingTop: 10, gap: 12 },
  drag: { gap: 12 },
  handleWrap: { alignItems: 'center' },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#d5d9e0' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16 },
  title: { fontSize: 13, fontFamily: fonts.bold, color: '#6b7380' },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f3f6' },
});

// design3 section card ("Who owns it?"): white top 10 / 16 / 12 with a #e3e8ef line under it, handle and head 8 apart;
// icon tile 40 (radius 12, #eef3fb), title 13/18 SemiBold #4a5260 over the value 19/26 ExtraBold; ✕ at the top;
// the body #f4f7fb, 12 above, 16 at the sides and bottom
const c = StyleSheet.create({
  hostCard: { flexShrink: 1 },
  sheet: { maxHeight: '78%', backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden' },
  // Its top corners rounded like the card's (20), else the white block's square corners show over them
  top: { borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e3e8ef', paddingTop: 10, paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconTile: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#eef3fb', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 13, lineHeight: 18, fontFamily: fonts.semibold, color: '#4a5260' },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, minHeight: 26 },
  value: { fontSize: 19, lineHeight: 26, fontFamily: fonts.extrabold, color: '#14181f' },
  close: { alignSelf: 'flex-start' },
  body: { flexShrink: 1, backgroundColor: '#f4f7fb' },
  bodyIn: { paddingTop: 12, paddingHorizontal: 16 },
});
