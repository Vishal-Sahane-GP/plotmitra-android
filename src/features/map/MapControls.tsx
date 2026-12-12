import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import * as Location from 'expo-location';
import { Bookmark, History, Minus, Plus, RulerDimensionLine } from 'lucide-react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { useAuth } from '@/auth/AuthContext';
import { fonts } from '@/lib/fonts';
import { useMapState, type Tool } from '@/map/MapContext';
import { NAV_H } from '@/features/map/NavBar';

// Map buttons laid out exactly like the Play Store app (plotmitrafront `version1`, MobileInterface.jsx +
// MeasureTool.jsx + MapLibre's controls). Positions are measured from the top / bottom of the safe area,
// as the web app's page starts below the status bar and ends above the gesture bar.
const POS = {
  basemap: 68,   // top-17
  measure: 115,  // 7.2rem
  satellite: 160, // 10rem (the web's Elevation profile button slot)
  bookmark: 208, // 13rem
  chat: 144,     // bottom 9rem
  zoom: 84,      // top left, 24px below the 48px search bar (which starts 12px from the top) (user's choice, 2026-12-11)
  zoomSat: 129,  // while Satellite is open: 24px below its date bar (top 64, about 41px tall)
};

/** The Land Assistant chat button stays in the code but is not shown */
const SHOW_CHAT = false;

/** Brand blue: side-button ring and active fill */
const FAB_BLUE = '#0b4aa2';

/** Where a long-pressed button is on screen (its left edge and vertical middle), for its name label */
type Tip = { label: string; x: number; y: number };

/**
 * Long-press: show the button's name (design: hover labels on desktop, long-press on phones). The button's
 * left edge / middle come from the touch: page position minus the touch's offset inside the button.
 */
const tipOnLongPress = (label: string, h: number, onTip?: (t: Tip) => void) => onTip
  ? (e: GestureResponderEvent) => {
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    onTip({ label, x: pageX - locationX, y: pageY - locationY + h / 2 });
  }
  : undefined;

/** 42px round white button with a brand-blue ring; `active` fills it brand blue; long-press shows `label` */
function Fab({ top, bottom, onPress, active, label, children, style, onTip }: {
  top?: number; bottom?: number; onPress: () => void; active?: boolean; label: string; children: ReactNode;
  style?: StyleProp<ViewStyle>; onTip?: (t: Tip) => void;
}) {
  return (
    <Pressable onPress={onPress} onLongPress={tipOnLongPress(label, 42, onTip)} delayLongPress={400} accessibilityLabel={label}
      style={({ pressed }) => [s.fab, top != null && { top }, bottom != null && { bottom }, active && { backgroundColor: FAB_BLUE }, pressed && { transform: [{ scale: 0.9 }] }, style]}>
      {/* Icon ignores touches, so the touch offset is always from the button's corner */}
      <View pointerEvents="none">{children}</View>
    </Pressable>
  );
}

const TIP_MS = 1500;

const stroke = (on?: boolean) => (on ? '#fff' : '#4a5260');

export function MapControls({ top, bottom, hideZoom, onChat, onToolToggle, onSatellite, onLocated, onBookmarks, onBasemapOpen }: {
  /** safe-area top / bottom */
  top: number; bottom: number;
  /** Search results (or the search's login card / notice) are showing below the search bar */
  hideZoom?: boolean;
  onChat: () => void; onToolToggle: (t: Tool) => void; onSatellite: () => void; onLocated: () => void; onBookmarks: () => void;
  /** The base map menu opened / closed (Compare hides its hint while it is open) */
  onBasemapOpen?: (open: boolean) => void;
}) {
  const m = useMapState();
  const { isLoggedIn } = useAuth();
  const [basemapOpen, setBasemapOpen] = useState(false);
  useEffect(() => { onBasemapOpen?.(basemapOpen); }, [basemapOpen, onBasemapOpen]);
  const showDpControls = m.atPlotZoom && (m.dpVisible || m.visibility.rp);
  const { width: winW } = useWindowDimensions();

  // Long-press name label (dark pill left of the button), gone after 1.5 s
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => setTip(null), TIP_MS);
    return () => clearTimeout(t);
  }, [tip]);

  // "For Satellite Image 👉" — once, the first time a logged-in user reaches plot zoom (2s)
  const [satTip, setSatTip] = useState(false);
  const satTipShown = useRef(false);
  useEffect(() => {
    if (!isLoggedIn || !m.atPlotZoom || satTipShown.current) return;
    satTipShown.current = true;
    setSatTip(true);
    const t = setTimeout(() => setSatTip(false), 2000);
    return () => clearTimeout(t);
  }, [isLoggedIn, m.atPlotZoom]);

  // MapLibre GeolocateControl (top-right): jumps to the position, zoom capped at 8 (fitBoundsOptions.maxZoom)
  const locate = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return;
    onLocated();
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null)
      ?? await Location.getLastKnownPositionAsync();
    if (pos) m.flyTo([pos.coords.longitude, pos.coords.latitude], 8, 0);
  };

  const zoomBy = (d: number) => {
    const z = Math.max(0, Math.min(22, m.getZoom() + d));
    m.cameraRef.current?.zoomTo(z, { duration: 300 });
  };

  return (
    <>
      {/* Geolocate — square control at the top right, beside the search bar */}
      <Pressable onPress={locate} onLongPress={tipOnLongPress('My location', 44, setTip)} delayLongPress={400} accessibilityLabel="My location"
        style={({ pressed }) => [s.ctrl, s.geolocate, { top: top + 16 }, pressed && { backgroundColor: '#f2f2f2' }]}>
        <View pointerEvents="none">
          <Svg width={26} height={26} viewBox="0 0 20 20">
            <Path fill="#333" d="M10 4C9 4 9 5 9 5v.1A5 5 0 0 0 5.1 9H5s-1 0-1 1 1 1 1 1h.1A5 5 0 0 0 9 14.9v.1s0 1 1 1 1-1 1-1v-.1a5 5 0 0 0 3.9-3.9h.1s1 0 1-1-1-1-1-1h-.1A5 5 0 0 0 11 5.1V5s0-1-1-1m0 2.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 1 1 0-7" />
            <Circle cx={10} cy={10} r={2} fill="#333" />
          </Svg>
        </View>
      </Pressable>

      <Fab top={top + POS.basemap} onPress={() => setBasemapOpen(!basemapOpen)} active={basemapOpen} label="Base map" onTip={setTip}>
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Path stroke={stroke(basemapOpen)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
            d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
        </Svg>
      </Fab>

      <Fab top={top + POS.measure} onPress={() => onToolToggle('measure')} active={m.tool === 'measure'} label="Measure distance & area" onTip={setTip}>
        <RulerDimensionLine size={16} color={stroke(m.tool === 'measure')} strokeWidth={2} />
      </Fab>

      {/* Satellite history (was the nav bar's Satellite tab; took the Elevation profile button's place) */}
      <Fab top={top + POS.satellite} onPress={onSatellite} active={m.tool === 'satellite'} label="Satellite history" onTip={setTip}>
        <History size={20} color={stroke(m.tool === 'satellite')} strokeWidth={2} />
      </Fab>

      <Fab top={top + POS.bookmark} onPress={onBookmarks} label="Saved plots" onTip={setTip}>
        <Bookmark size={20} color={stroke()} strokeWidth={2} />
      </Fab>

      {/* Opacity bar + Compare: centred between the Bookmark button and the nav bar (user's choice, 2026-12-11) */}
      {showDpControls && (
        <View pointerEvents="box-none" style={[s.dpColumn, { top: top + POS.bookmark + 42, bottom: bottom + NAV_H }]}>
          <OpacitySlider />
          {/* Design: thin grey ring (not blue) while off; brand blue when on */}
          <Fab onPress={() => onToolToggle('compare')} active={m.tool === 'compare'} label="Compare DP vs map" onTip={setTip}
            style={[s.fabInColumn, m.tool === 'compare' ? undefined : s.fabGrey]}>
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path d="M7 16l-4-4 4-4" stroke={stroke(m.tool === 'compare')} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M17 8l4 4-4 4" stroke={stroke(m.tool === 'compare')} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Line x1="3" y1="12" x2="21" y2="12" stroke={m.tool === 'compare' ? 'rgba(255,255,255,0.7)' : '#4a5260'} strokeWidth={2} strokeDasharray="3 2.5" strokeLinecap="round" />
            </Svg>
          </Fab>
        </View>
      )}

      {/* Land Assistant chat: hidden for now (user's choice); set SHOW_CHAT to true to bring it back */}
      {SHOW_CHAT && (
        <Fab bottom={bottom + POS.chat} onPress={onChat} label="Land Assistant">
          <ChatIcon />
        </Fab>
      )}

      {/* Zoom +/- (MapLibre NavigationControl look): top left below the search bar (user's choice, 2026-12-11).
          Hidden while search results show; below the date bar while Satellite is open. */}
      {!hideZoom && (
      <View style={[s.zoom, { top: top + (m.tool === 'satellite' ? POS.zoomSat : POS.zoom) }]}>
        <Pressable onPress={() => zoomBy(1)} accessibilityLabel="Zoom in" style={({ pressed }) => [s.zoomBtn, pressed && s.zoomPressed]}>
          <Plus size={20} color="#333" strokeWidth={2.5} />
        </Pressable>
        <View style={s.zoomDivider} />
        <Pressable onPress={() => zoomBy(-1)} accessibilityLabel="Zoom out" style={({ pressed }) => [s.zoomBtn, pressed && s.zoomPressed]}>
          <Minus size={20} color="#333" strokeWidth={2.5} />
        </Pressable>
      </View>
      )}

      {satTip && !basemapOpen && <SatelliteTip top={top + 72} />}

      {/* Long-pressed button's name, to its left */}
      {tip && (
        <View pointerEvents="none" style={[s.tip, { top: tip.y - 13, right: winW - tip.x + 8 }]}>
          <Text style={s.tipText} numberOfLines={1}>{tip.label}</Text>
        </View>
      )}

      {basemapOpen && (
        <>
          <Pressable style={[StyleSheet.absoluteFill, { zIndex: 40 }]} onPress={() => setBasemapOpen(false)} />
          <View style={[s.basemap, { top: top + 72 }]}>
            {/* Tail pointing at the button */}
            <View style={s.tail} />
            <Text style={s.basemapTitle}>Base Map</Text>
            {/* Radio rows (PlotMitra Prototype v2) */}
            {([['osm', 'Topo'], ['satellite', 'Satellite']] as const).map(([k, l]) => {
              const on = m.basemap === k;
              return (
                <Pressable key={k} onPress={() => { m.setBasemap(k); setBasemapOpen(false); }} style={[s.option, on && s.optionOn]}
                  accessibilityRole="radio" accessibilityState={{ checked: on }}>
                  <View style={[s.radio, on && s.radioOn]} />
                  <Text style={[s.optionText, on && { color: FAB_BLUE }]}>{l}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </>
  );
}

/** Chat bubble with three typing dots bouncing in turn */
function ChatIcon() {
  const [dots] = useState(() => [0, 1, 2].map(() => new Animated.Value(0)));
  useEffect(() => {
    const loops = dots.map((v, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 200),
      Animated.timing(v, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.delay((2 - i) * 200),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);
  return (
    <View style={{ width: 20, height: 20 }}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path stroke="#374151" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
          d="M21 12c0 4.418-4.03 8-9 8a9.8 9.8 0 01-4-.84L3 20l1.06-3.18A7.6 7.6 0 013 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </Svg>
      {dots.map((v, i) => (
        <Animated.View key={i} style={[s.dot, {
          left: (8 + i * 4) * (20 / 24) - 1,
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -1.25] }) }],
        }]} />
      ))}
    </View>
  );
}

function SatelliteTip({ top }: { top: number }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [t]);
  return (
    <View pointerEvents="none" style={[s.satTip, { top }]}>
      <Text style={s.satTipText}>For Satellite Image</Text>
      <Animated.Text style={{ fontSize: 13, transform: [{ translateX: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 6, 0] }) }] }}>👉</Animated.Text>
    </View>
  );
}

/**
 * Vertical 0–100 slider for DP / RP opacity (web: top-70 right-2), redesigned on the user's request
 * (2026-11-30): a slim white capsule centred under the round buttons, % on top, thin rail, round knob.
 */
const TRACK_H = 92;
const KNOB = 14;
function OpacitySlider() {
  const m = useMapState();
  // The knob's centre runs from KNOB/2 to TRACK_H - KNOB/2, so it never leaves the capsule
  const run = TRACK_H - KNOB;
  const set = (y: number) => m.setOpacity(Math.round(Math.max(0, Math.min(1, 1 - (y - KNOB / 2) / run)) * 20) / 20);
  return (
    <View style={s.slider}>
      <Text style={s.sliderValue}>{Math.round(m.opacity * 100)}</Text>
      <View
        style={s.track}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => set(e.nativeEvent.locationY)}
        onResponderMove={(e) => set(e.nativeEvent.locationY)}
      >
        <View pointerEvents="none" style={s.rail} />
        <View pointerEvents="none" style={[s.fill, { height: KNOB / 2 + m.opacity * run }]} />
        <View pointerEvents="none" style={[s.knob, { bottom: m.opacity * run }]} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fab: {
    position: 'absolute', right: 8, zIndex: 40, width: 42, height: 42, borderRadius: 21, overflow: 'hidden',
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 8,
    borderWidth: 1.5, borderColor: FAB_BLUE,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 10 },
  },
  dot: { position: 'absolute', top: 12 * (20 / 24) - 1, width: 2, height: 2, borderRadius: 1, backgroundColor: '#374151' },
  // MapLibre control group look: white, 8px corners, 2px faint outline
  ctrl: {
    position: 'absolute', right: 10, zIndex: 40, backgroundColor: '#fff', borderRadius: 8,
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.1)', overflow: 'hidden',
  },
  geolocate: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: FAB_BLUE },
  zoom: {
    position: 'absolute', left: 12, zIndex: 40, width: 36 + 4, backgroundColor: '#fff', borderRadius: 8,
    // No border; same soft shadow as the Legend button (user's choice, 2026-12-11)
    overflow: 'hidden', elevation: 6,
    shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
  },
  zoomBtn: { height: 36, alignItems: 'center', justifyContent: 'center' },
  zoomPressed: { backgroundColor: '#f2f2f2' },
  zoomDivider: { height: 1, backgroundColor: '#ddd' },
  satTip: {
    position: 'absolute', right: 52, zIndex: 50, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#fff', borderRadius: 12, paddingVertical: 4, paddingLeft: 16, paddingRight: 12,
    borderWidth: 1, borderColor: '#bfdbfe', elevation: 10,
  },
  satTipText: { fontSize: 11, fontFamily: fonts.bold, color: '#1d4ed8' },
  // Long-press name label (design: dark pill, white bold text)
  tip: {
    position: 'absolute', zIndex: 60, elevation: 14, height: 26, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 6,
    backgroundColor: '#1f2329', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
  },
  tipText: { fontSize: 12, fontFamily: fonts.bold, color: '#fff' },
  basemap: {
    position: 'absolute', right: 54, zIndex: 50, backgroundColor: '#fff', borderRadius: 12, padding: 8, gap: 6,
    minWidth: 130, elevation: 10, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)',
  },
  tail: {
    position: 'absolute', top: 12, right: -7, width: 0, height: 0,
    borderTopWidth: 7, borderBottomWidth: 7, borderLeftWidth: 7,
    borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#fff',
  },
  basemapTitle: { fontSize: 10, fontFamily: fonts.bold, color: '#9aa1ab', textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: 4, paddingBottom: 2 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff' },
  optionOn: { borderColor: FAB_BLUE, backgroundColor: '#f1f6fd' },
  optionText: { fontSize: 13, fontFamily: fonts.semibold, color: '#4a5260' },
  radio: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: '#4a5260', backgroundColor: '#fff' },
  radioOn: { borderColor: FAB_BLUE, backgroundColor: FAB_BLUE },
  fabGrey: { borderWidth: 1, borderColor: '#e6e9ee' },
  // Column lined up with the 42px side buttons; centres the opacity bar + Compare vertically, 12px apart
  dpColumn: {
    position: 'absolute', right: 8, zIndex: 40, width: 42, alignItems: 'center', justifyContent: 'center', gap: 12,
    // Lifts the centred pair ~40px above the true middle (user's choice, 2026-12-11)
    paddingBottom: 80,
  },
  fabInColumn: { position: 'relative', right: 0 },
  // 32 wide, centred under the 42px buttons
  slider: {
    width: 32, alignItems: 'center', gap: 4,
    paddingTop: 8, paddingBottom: 6, borderRadius: 16, backgroundColor: '#fff',
    borderWidth: 1, borderColor: '#e6e9ee', elevation: 6,
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
  },
  // Design: #004aad number / fill / knob ring, #e6e9ee track
  sliderValue: { fontSize: 10, fontFamily: fonts.extrabold, color: '#004aad', includeFontPadding: false },
  track: { height: TRACK_H, width: 32, alignItems: 'center' },
  rail: { position: 'absolute', top: KNOB / 2, bottom: KNOB / 2, width: 4, borderRadius: 2, backgroundColor: '#e6e9ee' },
  fill: { position: 'absolute', bottom: 0, width: 4, borderRadius: 2, backgroundColor: '#004aad' },
  knob: {
    position: 'absolute', width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: '#fff',
    borderWidth: 2.5, borderColor: '#004aad', elevation: 2,
  },
});
