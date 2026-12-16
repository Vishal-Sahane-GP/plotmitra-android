import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import * as Location from 'expo-location';
import { History, Minus, Plus } from 'lucide-react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { fonts } from '@/lib/fonts';
import { useMapState, type Tool } from '@/map/MapContext';

// Map buttons laid out exactly like the Play Store app (plotmitrafront `version1`, MobileInterface.jsx +
// MeasureTool.jsx + MapLibre's controls). Positions are measured from the top / bottom of the safe area,
// as the web app's page starts below the status bar and ends above the gesture bar.
const POS = {
  // Design: My location at +16, then a button every 50px
  basemap: 66,
  measure: 116,
  satellite: 166,
  bookmark: 216,
  chat: 144,     // bottom 9rem
  zoom: 66,      // design: top left, level with the Base map button
};

/** The Land Assistant chat button stays in the code but is not shown */
const SHOW_CHAT = false;

/** Brand blue: side-button ring and active fill */
const FAB_BLUE = '#004aad';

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
      style={[s.fab, top != null && { top }, bottom != null && { bottom }, active && { backgroundColor: FAB_BLUE }, style]}>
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
  const [basemapOpen, setBasemapOpen] = useState(false);
  useEffect(() => { onBasemapOpen?.(basemapOpen); }, [basemapOpen, onBasemapOpen]);
  // design: the opacity slider and Compare from zoom 14 (showOpSlider)
  const showDpControls = m.atDpZoom && (m.dpVisible || m.visibility.rp);
  const { width: winW } = useWindowDimensions();

  // Long-press name label (dark pill left of the button), gone after 1.5 s
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => setTip(null), TIP_MS);
    return () => clearTimeout(t);
  }, [tip]);

  // MapLibre GeolocateControl (top-right): jumps to the position, zoom capped at 8 (fitBoundsOptions.maxZoom)
  // While the GPS fix is found (it can take a few seconds) the button shows a spinner and ignores taps
  const [locating, setLocating] = useState(false);
  const locate = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;
      onLocated();
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null)
        ?? await Location.getLastKnownPositionAsync().catch(() => null);
      if (pos) m.flyTo([pos.coords.longitude, pos.coords.latitude], 8, 0);
    } finally {
      setLocating(false);
    }
  };

  const zoomBy = (d: number) => {
    const z = Math.max(0, Math.min(22, m.getZoom() + d));
    m.cameraRef.current?.zoomTo(z, { duration: 300 });
  };

  return (
    <>
      {/* My location — round button like the others, at the top right beside the search bar (design) */}
      <Fab top={top + 16} onPress={locate} label="My location" onTip={setTip}>
          {locating ? <ActivityIndicator size="small" color="#004aad" accessibilityLabel="Finding your location" /> : (
          <Svg width={24} height={24} viewBox="0 0 20 20">
            <Path fill="#4a5260" d="M10 4C9 4 9 5 9 5v.1A5 5 0 0 0 5.1 9H5s-1 0-1 1 1 1 1 1h.1A5 5 0 0 0 9 14.9v.1s0 1 1 1 1-1 1-1v-.1a5 5 0 0 0 3.9-3.9h.1s1 0 1-1-1-1-1-1h-.1A5 5 0 0 0 11 5.1V5s0-1-1-1m0 2.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 1 1 0-7" />
            <Circle cx={10} cy={10} r={2} fill="#4a5260" />
          </Svg>
          )}
      </Fab>

      <Fab top={top + POS.basemap} onPress={() => setBasemapOpen(!basemapOpen)} active={basemapOpen} label="Base map" onTip={setTip}>
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Path stroke={stroke(basemapOpen)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
            d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
        </Svg>
      </Fab>

      <Fab top={top + POS.measure} onPress={() => onToolToggle('measure')} active={m.tool === 'measure'} label="Measure distance & area" onTip={setTip}>
        <MeasureIcon color={stroke(m.tool === 'measure')} />
      </Fab>

      {/* Satellite history (was the nav bar's Satellite tab; took the Elevation profile button's place) */}
      <Fab top={top + POS.satellite} onPress={onSatellite} active={m.tool === 'satellite'} label="Satellite history" onTip={setTip}>
        <History size={20} color={stroke(m.tool === 'satellite')} strokeWidth={2} />
      </Fab>

      <Fab top={top + POS.bookmark} onPress={onBookmarks} label="Saved plots" onTip={setTip}>
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" stroke={stroke()} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Fab>

      {/* Opacity bar + Compare (design1): the bar 8 under the Bookmark button, Compare 10 under the bar */}
      {showDpControls && (
        <View pointerEvents="box-none" style={[s.dpColumn, { top: top + POS.bookmark + 42 + 8 }]}>
          <OpacitySlider />
          {/* Design: blue ring like the other buttons; filled blue when on */}
          <Fab onPress={() => onToolToggle('compare')} active={m.tool === 'compare'} label="Compare DP vs map" onTip={setTip}
            style={s.fabInColumn}>
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path d="M7 16l-4-4 4-4" stroke={stroke(m.tool === 'compare')} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M17 8l4 4-4 4" stroke={stroke(m.tool === 'compare')} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Line x1="3" y1="12" x2="21" y2="12" stroke={stroke(m.tool === 'compare')} strokeWidth={2} strokeDasharray="3 2.5" strokeLinecap="round" />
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
          Hidden while search results show. (The Satellite card is at the bottom now, so they no longer move.) */}
      {!hideZoom && (
      <View style={[s.zoom, { top: top + POS.zoom }]}>
        <Pressable onPress={() => zoomBy(1)} accessibilityLabel="Zoom in" style={s.zoomBtn}>
          <Plus size={20} color="#4a5260" strokeWidth={2} />
        </Pressable>
        <View style={s.zoomDivider} />
        <Pressable onPress={() => zoomBy(-1)} accessibilityLabel="Zoom out" style={s.zoomBtn}>
          <Minus size={20} color="#4a5260" strokeWidth={2} />
        </Pressable>
      </View>
      )}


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

/** Design's measure icon: ruler with a double arrow above it */
function MeasureIcon({ color }: { color: string }) {
  const p = { stroke: color, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path d="M3 5v6M21 5v6" {...p} />
      <Path d="M3 8h18" {...p} />
      <Path d="m6 6-3 2 3 2M18 6l3 2-3 2" {...p} />
      <Rect x={3} y={14} width={18} height={6} rx={1} {...p} />
      <Path d="M7 14v2.5M11 14v3.5M15 14v2.5M19 14v1.5" {...p} />
    </Svg>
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
    position: 'absolute', right: 8, zIndex: 40, width: 42, height: 42, borderRadius: 21,
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderColor: FAB_BLUE,
    // Design: box-shadow 0 6px 12px rgba(0,0,0,.2)
    boxShadow: '0px 6px 12px rgba(0,0,0,0.2)',
  },
  dot: { position: 'absolute', top: 12 * (20 / 24) - 1, width: 2, height: 2, borderRadius: 1, backgroundColor: '#374151' },
  zoom: {
    // Design: 42 wide round capsule, blue ring and shadow like the side buttons
    position: 'absolute', left: 12, zIndex: 40, width: 42, backgroundColor: '#fff', borderRadius: 21,
    borderWidth: 1.5, borderColor: FAB_BLUE, overflow: 'hidden',
    boxShadow: '0px 6px 12px rgba(0,0,0,0.2)',
  },
  zoomBtn: { height: 42, alignItems: 'center', justifyContent: 'center' },
  // Design: 1px #e6e9ee line, 8px in from each side
  zoomDivider: { height: 1, marginHorizontal: 8, backgroundColor: '#e6e9ee' },
  // Long-press name label (design: dark pill, white bold text)
  tip: {
    position: 'absolute', zIndex: 60, height: 26, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8,
    backgroundColor: '#14181f', boxShadow: '0px 2px 6px rgba(0,0,0,0.25)',
  },
  tipText: { fontSize: 12, fontFamily: fonts.bold, color: '#fff' },
  basemap: {
    position: 'absolute', right: 54, zIndex: 50, backgroundColor: '#fff', borderRadius: 12, padding: 8, gap: 6,
    minWidth: 130, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', boxShadow: '0px 10px 20px rgba(0,0,0,0.2)',
  },
  tail: {
    position: 'absolute', top: 12, right: -7, width: 0, height: 0,
    borderTopWidth: 7, borderBottomWidth: 7, borderLeftWidth: 7,
    borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#fff',
  },
  basemapTitle: { fontSize: 10, fontFamily: fonts.bold, color: '#9aa1ab', textTransform: 'uppercase', letterSpacing: 0.25, paddingHorizontal: 4, paddingBottom: 2 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff' },
  optionOn: { borderColor: FAB_BLUE, backgroundColor: '#eef3fb' },
  optionText: { fontSize: 12, fontFamily: fonts.semibold, color: '#4a5260' },
  radio: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#4a5260', backgroundColor: '#fff' },
  radioOn: { borderColor: FAB_BLUE, backgroundColor: FAB_BLUE },
  // Column lined up with the 42px side buttons; centres the opacity bar + Compare vertically, 12px apart
  // design1: 42 wide at right 8, so the 32 bar sits 13 from the edge; Compare 10 below it
  dpColumn: { position: 'absolute', right: 8, zIndex: 40, width: 42, alignItems: 'center', gap: 10 },
  fabInColumn: { position: 'relative', right: 0 },
  // 32 wide, centred under the 42px buttons
  slider: {
    width: 32, alignItems: 'center', gap: 4,
    paddingTop: 8, paddingBottom: 6, borderRadius: 16, backgroundColor: '#fff',
    borderWidth: 1, borderColor: '#e6e9ee',
    boxShadow: '0px 4px 8px rgba(0,0,0,0.18)',
  },
  // Design: #004aad number / fill / knob ring, #e6e9ee track
  sliderValue: { fontSize: 10, lineHeight: 12, fontFamily: fonts.extrabold, color: '#004aad', includeFontPadding: false },
  track: { height: TRACK_H, width: 32, alignItems: 'center' },
  rail: { position: 'absolute', top: KNOB / 2, bottom: KNOB / 2, width: 4, borderRadius: 2, backgroundColor: '#e6e9ee' },
  fill: { position: 'absolute', bottom: 0, width: 4, borderRadius: 2, backgroundColor: '#004aad' },
  knob: {
    position: 'absolute', width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: '#fff',
    borderWidth: 2.5, borderColor: '#004aad',
    boxShadow: '0px 1px 3px rgba(0,0,0,0.25)',
  },
});
