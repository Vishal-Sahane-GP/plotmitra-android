import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View,
  type GestureResponderHandlers, type StyleProp, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBackClose, useSheetSwipe } from '@/components/ui';

/**
 * Land Insights popups (PlotMitra Prototype v2 secPop / govOpen): the section popups and "Who governs this land?"
 * open inside the Land Insights sheet, under its header, with no dark backdrop. The sheet holds a PopupStore
 * and draws its <PopupOutlet> over its body; a popup deeper in the sheet hands its card to the store with
 * usePopupSlot. Outside a host (no PopupProvider) usePopupSlot returns false and the popup shows itself.
 * Swipes on a popup's top bar (its <DragZone>: handle + title) follow the finger (useSheetSwipe): up grows it
 * (and the sheet) to the whole screen; down from there shrinks it back under the header, and down again closes
 * it. A closed popup slides down (0.25 s) before it goes.
 */
type Entry = { id: string; node: ReactNode; onClose: () => void; leaving?: boolean; fill?: boolean };

export class PopupStore {
  private entries = new Map<string, Entry>();
  private list: Entry[] = [];
  private listeners = new Set<() => void>();
  private full = false;
  private sizing = false;
  /** 0: under the header → 1: full screen (the popup, the sheet and the layer follow it while sizing) */
  readonly progress = new Animated.Value(0);
  private onOpenChange: ((open: boolean) => void) | null = null;
  private emit() { this.listeners.forEach((l) => l()); }
  private update() {
    const was = this.isOpen();
    this.list = [...this.entries.values()];
    // Every popup gone: the next one opens at its normal size again
    if (!this.list.length) { this.full = false; this.sizing = false; this.progress.stopAnimation(); this.progress.setValue(0); }
    const open = this.isOpen();
    // Before the new state is drawn (the sheet sets up its height change here)
    if (open !== was) this.onOpenChange?.(open);
    this.emit();
  }
  /** null: the popup closed. It stays, marked leaving, while it slides down; the outlet then calls remove */
  set(id: string, entry: Entry | null) {
    const cur = this.entries.get(id);
    if (!entry) {
      if (!cur || cur.leaving) return;
      this.entries.set(id, { ...cur, leaving: true });
    } else this.entries.set(id, entry);
    this.update();
  }
  remove = (id: string) => {
    if (!this.entries.get(id)?.leaving) return;
    this.entries.delete(id);
    this.update();
  };
  /** The outlet went away (sheet closed): popups still sliding down are dropped at once */
  dropLeaving = () => {
    let changed = false;
    this.entries.forEach((e, id) => { if (e.leaving) { this.entries.delete(id); changed = true; } });
    if (changed) this.update();
  };
  setOpenChange = (fn: ((open: boolean) => void) | null) => { this.onOpenChange = fn; };
  setFull = (full: boolean) => { if (this.full === full) return; this.full = full; this.emit(); };
  isFull = () => this.full;
  setSizing = (sizing: boolean) => { if (this.sizing === sizing) return; this.sizing = sizing; this.emit(); };
  isSizing = () => this.sizing;
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getEntries = () => this.list;
  /** Open = a popup that is not sliding away (the cards behind come back while it slides down) */
  isOpen = () => this.list.some((e) => !e.leaving);
}

const Ctx = createContext<PopupStore | null>(null);
export const PopupProvider = Ctx.Provider;

/**
 * Hands `node` (the popup card's contents) to the Land Insights sheet while visible; true when hosted there.
 * `fill`: the card opens at its full height (the most the sheet gives it) and keeps it, whatever is inside.
 */
export function usePopupSlot(visible: boolean, onClose: () => void, node: ReactNode, fill = false): boolean {
  const store = useContext(Ctx);
  const id = useId();
  // Every render: the latest contents (no deps on purpose)
  useLayoutEffect(() => { store?.set(id, visible ? { id, node, onClose, fill } : null); });
  useLayoutEffect(() => () => store?.set(id, null), [store, id]);
  // The Modal handled Back before; inside the sheet the popup closes first
  useBackClose(!!store && visible, onClose);
  return !!store;
}

/** True while any Land Insights popup is open (the sheet then fixes its height and tilts its cards back) */
export function usePopupOpen(store: PopupStore) {
  return useSyncExternalStore(store.subscribe, store.isOpen);
}

/** True while a popup fills the whole screen (the sheet then grows to the full screen height) */
export function usePopupFull(store: PopupStore) {
  return useSyncExternalStore(store.subscribe, store.isFull);
}

/** True while a swipe (or its settle) drives the popup's height between normal and full screen */
export function usePopupSizing(store: PopupStore) {
  return useSyncExternalStore(store.subscribe, store.isSizing);
}

/** False while the popup around it is still rising (heavy contents wait for it); true outside a popup */
const RisenCtx = createContext(true);
export function usePopupRisen() {
  return useContext(RisenCtx);
}


/** A popup's draggable top bar (handle + title). Outside a host it is a plain View. */
const DragCtx = createContext<GestureResponderHandlers | null>(null);
export function DragZone({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const handlers = useContext(DragCtx);
  return <View style={style} {...(handlers ?? {})}>{children}</View>;
}

/** The phone's "Reduce motion" setting (design: prefers-reduced-motion, no tilt and no rise) */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduce(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduce;
}

/**
 * Drawn over the sheet: from `top` (the body, under the header) a clear tap-to-close area and the cards, at most
 * the body's height minus 30; full screen, from the very top with the status bar's room inside the card.
 */
export function PopupOutlet({ store, top, fullHeight }: { store: PopupStore; top: number; fullHeight: number }) {
  const entries = useSyncExternalStore(store.subscribe, store.getEntries);
  const full = usePopupFull(store);
  const sizing = usePopupSizing(store);
  const reduce = useReduceMotion();
  const insets = useSafeAreaInsets();
  useEffect(() => () => store.dropLeaving(), [store]);
  if (!entries.length) return null;
  const open = entries.filter((e) => !e.leaving);
  const last = open[open.length - 1];
  return (
    <Animated.View pointerEvents={last ? 'box-none' : 'none'}
      style={[s.layer, { top: sizing ? store.progress.interpolate({ inputRange: [0, 1], outputRange: [top, 0] }) : full ? 0 : top }]}>
      {!!last && <Pressable style={StyleSheet.absoluteFill} onPress={last.onClose} accessibilityLabel="Close" />}
      {entries.map((e, i) => (
        <Animated.View key={e.id} pointerEvents={e.leaving ? 'none' : 'box-none'}
          style={[s.place, { paddingTop: sizing ? store.progress.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) : full ? 0 : 30 }]}>
          <PopupCard store={store} reduce={reduce} full={full} sizing={sizing} fullHeight={fullHeight} topInset={insets.top}
            fill={!!e.fill} front={i === entries.length - 1}
            leaving={!!e.leaving} onGone={() => store.remove(e.id)} onClose={e.onClose}>{e.node}</PopupCard>
        </Animated.View>
      ))}
    </Animated.View>
  );
}

// design pmRise: from fully below to its place, 0.36 s, cubic-bezier(.2,.8,.2,1)
const RISE = Easing.bezier(0.2, 0.8, 0.2, 1);
function PopupCard({ store, reduce, full, sizing, fullHeight, topInset, fill, front, leaving, onGone, onClose, children }: {
  store: PopupStore; reduce: boolean; full: boolean; sizing: boolean; fullHeight: number; topInset: number;
  fill: boolean; front: boolean; leaving: boolean; onGone: () => void; onClose: () => void; children: ReactNode;
}) {
  // Off-screen (clipped by the sheet) until its height is known, then it rises by exactly that height.
  // `started`: the rise has begun (a ref, so it costs no redraw); `done`: it has ended (heavy contents show then)
  const [y] = useState(() => new Animated.Value(reduce ? 0 : 2000));
  const started = useRef(reduce);
  const [done, setDone] = useState(reduce);
  // Swipes on the top bar: the pull down (drag) and the size, shared with the sheet through the store
  const sw = useSheetSwipe({
    enabled: !leaving, active: !leaving, onClose, fullHeight, capture: true,
    ext: { progress: store.progress, full, setFull: store.setFull, sizing, setSizing: store.setSizing },
  });
  const [translateY] = useState(() => Animated.add(y, sw.drag));
  const height = useRef(0);
  // Closed (B1): slides down by its height over 0.25 s, then goes; opened again meanwhile: back up
  useEffect(() => {
    if (!leaving) {
      if (started.current) Animated.timing(y, { toValue: 0, duration: 250, easing: RISE, useNativeDriver: true }).start();
      return;
    }
    if (reduce || !started.current) { onGone(); return; }
    const a = Animated.timing(y, { toValue: height.current + 40, duration: 250, easing: Easing.bezier(0.4, 0, 1, 1), useNativeDriver: true });
    a.start(({ finished }) => { if (finished) onGone(); });
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);
  // Outer: moves (rise, pull, slide away; native driver). Inner: the card, sized by a swipe (JS driver);
  // settled at full screen it simply fills the layer
  return (
    <Animated.View style={[s.cardSlot, ((full && !sizing) || fill) && { flexGrow: 1 }, { transform: [{ translateY }] }]}>
      <Animated.View accessibilityViewIsModal
        style={[s.card, fill && { flexGrow: 1 }, full && !sizing
          ? { flexGrow: 1, paddingTop: topInset, borderTopLeftRadius: 0, borderTopRightRadius: 0 }
          : front ? sw.sizeStyle({ radius: 20, padTop: 0, topInset }) : null]}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          height.current = h;
          sw.setHeight(h);
          if (started.current) return;
          started.current = true;
          y.setValue(h);
          Animated.timing(y, { toValue: 0, duration: 360, easing: RISE, useNativeDriver: true })
            .start(({ finished }) => { if (finished) setDone(true); });
        }}>
        <RisenCtx.Provider value={done}>
          <DragCtx.Provider value={sw.panHandlers}>{children}</DragCtx.Provider>
        </RisenCtx.Provider>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5 },
  place: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, paddingTop: 30, justifyContent: 'flex-end' },
  cardSlot: { flexShrink: 1 },
  card: {
    flexShrink: 1, backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20,
    boxShadow: '0px -14px 34px rgba(20,24,40,0.3), 0px -2px 6px rgba(20,24,40,0.12)',
  },
});
