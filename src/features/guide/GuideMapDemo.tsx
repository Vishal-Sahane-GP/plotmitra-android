import { useEffect, useState } from 'react';
import { Animated, AppState, Easing, Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { fonts } from '@/lib/fonts';

// The moving map in the "Zoom in to explore" guide, as the web app (plotmitrafront GuideMapDemo.jsx): plays like a
// short video, in a loop. Two fingers spread and the map zooms in towards the Aundh plots (PG 50) and the DP colours
// appear on top; then an opacity slider appears: a finger drags it and the DP colours turn see-through, so the
// street map underneath shows. The base map changes to satellite and the slider comes back up to 50%. Then it fades
// back to the wide map and starts again.
// The pictures are the web's: screenshots of the app at the same spot and zoom (Aundh / Pune University), the street
// map alone and with the DP layer at 100%, cut to the same area so they lie exactly on top of each other; the
// satellite one is zoomed in a little more (scaled down to match and placed at SAT_AT; it only covers the close view).
// Everything follows one timeline, t = 0…1 of the loop, on the native animation thread; only the slider's "%" is
// written from JS.

const SECONDS = 8;
const STILL_AT = 0.88;  // the moment shown when animations are off on the phone (satellite, slider at 50%)

/** The picture area of the guide card */
const BOX_W = 290, BOX_H = 170;
const PIC_W = 1465, PIC_H = 691;
// Far: the whole picture, just covering the card. Close: 1 picture pixel = 1 screen pixel, centred on FOCUS.
const FAR = 0.26, CLOSE = 1;
const FOCUS = [470, 410];   // PG 50 and its plots, in picture pixels (inside the satellite picture)
const SAT_W = 1320, SAT_H = 549, SAT_AT = [322, 162];   // the satellite picture's size and place on the others
// The zoom keeps one point of the picture still, so going from the whole picture to FOCUS is one smooth zoom:
// FIXED is that point, FIXED_AT where it sits on screen (from the middle of the box)
const FIXED = [0, 1].map((i) => (FOCUS[i] * CLOSE - [PIC_W, PIC_H][i] / 2 * FAR) / (CLOSE - FAR));
const FIXED_AT = [0, 1].map((i) => (FIXED[i] - FOCUS[i]) * CLOSE);

const ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const smooth = (x: number) => x * x * (3 - 2 * x);
/** How far zoomed in: 0 (far) … 1 (close); it stays close until the loop starts again */
const zoomed = (t: number) => smooth(ramp(t, 0.05, 0.36));
/** The opacity slider's value: 100% → 30% → (base map changes to satellite) → 50% */
const level = (t: number) => 1 - 0.7 * smooth(ramp(t, 0.48, 0.64)) + 0.2 * smooth(ramp(t, 0.73, 0.82));
/** The satellite over the street map: comes in while the slider rests at 30% */
const satellite = (t: number) => smooth(ramp(t, 0.65, 0.71));
const RAIL = 44;   // how far the slider's knob travels, px
/** 1 while the opacity part is showing */
const barShown = (t: number) => Math.min(ramp(t, 0.39, 0.44), 1 - ramp(t, 0.92, 0.95));
/** 1 between a and b, with a short fade at both ends */
const during = (t: number, a: number, b: number, fade = 0.035) => Math.min(ramp(t, a, a + fade), 1 - ramp(t, b - fade, b));
const scaleAt = (t: number) => FAR * (CLOSE / FAR) ** zoomed(t);
/** A finger's offset: hidden while the slider is used; back together (9) by the time the loop starts again */
const fingerD = (dir: number) => (t: number) => dir * (9 + 27 * (t < 0.6 ? zoomed(t) : 0));
const fingerOpacity = (t: number) => Math.max(1 - ramp(t, 0.36, 0.4), ramp(t, 0.96, 1));

// Each moving value sampled 80 times over the loop (as the web's keyframes) and followed by interpolation
const STEPS = 80;
const INPUT = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
const track = (t: Animated.Value, f: (t: number) => number) =>
  t.interpolate({ inputRange: INPUT, outputRange: INPUT.map(f) });

/** The picture area, placed so FIXED sits at FIXED_AT and the zoom happens around it */
const MAP_BOX = {
  position: 'absolute' as const,
  left: BOX_W / 2 + FIXED_AT[0] - FIXED[0],
  top: BOX_H / 2 + FIXED_AT[1] - FIXED[1],
  width: PIC_W, height: PIC_H,
  transformOrigin: [FIXED[0], FIXED[1], 0],
};

const STREET = require('../../../assets/images/guide/guide-street.webp');
const DP = require('../../../assets/images/guide/guide-dp.webp');
const SAT = require('../../../assets/images/guide/guide-sat.webp');

export function GuideMapDemo({ reduceMotion }: { reduceMotion: boolean }) {
  const [t] = useState(() => new Animated.Value(reduceMotion ? STILL_AT : 0));
  const [playingPct, setPct] = useState(() => Math.round(level(0) * 100));
  // Animations off: the still moment's value (the phone's setting can arrive after the first draw)
  const pct = reduceMotion ? Math.round(level(STILL_AT) * 100) : playingPct;

  // Keeps playing: Android can stop native-driven loops while the app is in the background, so it starts again
  // on return and whenever the loop ends early (as MapGuide's own animations)
  const [run, setRun] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setRun((n) => n + 1); });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (reduceMotion) { t.setValue(STILL_AT); return; }
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    t.setValue(0);
    const anim = Animated.loop(Animated.timing(t, { toValue: 1, duration: SECONDS * 1000, easing: Easing.linear, useNativeDriver: true }));
    anim.start(() => { if (alive && !retry) retry = setTimeout(() => { if (alive) setRun((n) => n + 1); }, 300); });
    // The slider's number: only when it changes
    const id = t.addListener(({ value }) => {
      const n = Math.round(level(value) * 100);
      setPct((p) => (p === n ? p : n));
    });
    return () => { alive = false; if (retry) clearTimeout(retry); anim.stop(); t.removeListener(id); };
  }, [t, reduceMotion, run]);

  const lvl = track(t, level);
  const finger = (dir: number) => ({
    opacity: track(t, fingerOpacity),
    transform: [{ translateX: track(t, fingerD(dir)) }, { translateY: track(t, (x) => -fingerD(dir)(x)) }],
  });

  return (
    <View style={s.root} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {/* Street map (then satellite) with the DP colours on top; the slider makes the DP see-through */}
      <Animated.View style={[MAP_BOX, { transform: [{ scale: track(t, scaleAt) }] }]}>
        <Image source={STREET} style={s.pic} fadeDuration={0} />
        <Animated.Image source={SAT} fadeDuration={0}
          style={[s.sat, { opacity: track(t, satellite) }]} />
        <Animated.Image source={DP} fadeDuration={0}
          style={[s.pic, { opacity: track(t, (x) => ramp(zoomed(x), 0.6, 0.92) * level(x)) }]} />
      </Animated.View>

      {/* The wide map over everything at the end, so the loop starts again softly */}
      {!reduceMotion && (
        <Animated.View style={[MAP_BOX, { transform: [{ scale: FAR }], opacity: track(t, (x) => ramp(x, 0.93, 0.99)) }]}>
          <Image source={STREET} style={s.pic} fadeDuration={0} />
        </Animated.View>
      )}

      {/* "+" while zooming in */}
      <Animated.View style={[s.plus, { opacity: track(t, (x) => during(x, 0.05, 0.38)) }]}>
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
          <Path d="M12 5v14M5 12h14" stroke="#004aad" strokeWidth={3} strokeLinecap="round" />
        </Svg>
      </Animated.View>

      {/* Opacity slider on the right, as on the map (OpacityPill), with a finger dragging it */}
      <Animated.View style={[s.barWrap, {
        opacity: track(t, barShown),
        transform: [{ translateX: track(t, (x) => 10 * (1 - ramp(x, 0.39, 0.44))) }],
      }]}>
        <View style={s.bar}>
          <Text style={s.pct}>{pct}%</Text>
          <View style={s.slider}>
            <View style={s.rail} />
            <Animated.View style={[s.rail, s.railFill, { transform: [{ scaleY: lvl }] }]} />
            <Animated.View style={[s.knob, { transform: [{ translateY: Animated.multiply(lvl, -RAIL) }] }]} />
            {/* Points at the knob from the left */}
            <Animated.View style={[s.drag, {
              opacity: track(t, (x) => during(x, 0.43, 0.86)),
              transform: [{ translateY: Animated.multiply(lvl, -RAIL) }],
            }]}>
              <Text style={[s.emoji, s.dragHand]}>👆</Text>
            </Animated.View>
          </View>
        </View>
      </Animated.View>

      {/* Two fingers moving apart = zoom in */}
      {([[1, 34, '-15deg'], [-1, 30, '150deg']] as const).map(([dir, size, turn]) => (
        <Animated.View key={dir} style={[s.center, finger(dir)]}>
          <Text style={[s.emoji, { fontSize: size, lineHeight: size + 6, transform: [{ rotate: turn }] }]}>👆</Text>
        </Animated.View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden' },
  pic: { position: 'absolute', left: 0, top: 0, width: PIC_W, height: PIC_H },
  sat: { position: 'absolute', left: SAT_AT[0], top: SAT_AT[1], width: SAT_W, height: SAT_H },
  plus: {
    position: 'absolute', top: 12, right: 12, width: 30, height: 30, borderRadius: 15, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', boxShadow: '0px 2px 8px rgba(20,24,40,0.25)',
  },
  barWrap: { position: 'absolute', top: 43, right: 12 },
  bar: {
    width: 27, paddingTop: 6, paddingBottom: 5, gap: 4, alignItems: 'center', borderRadius: 16,
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6e9ee', boxShadow: '0px 4px 8px rgba(0,0,0,0.18)',
  },
  pct: { fontSize: 9, lineHeight: 11, color: '#004aad', fontFamily: fonts.extrabold, fontVariant: ['tabular-nums'] },
  slider: { width: 11, height: RAIL + 11 },
  rail: { position: 'absolute', left: 4, top: 5.5, width: 3, height: RAIL, borderRadius: 2, backgroundColor: '#e6e9ee' },
  // Grows from the bottom with the slider's value
  railFill: { backgroundColor: '#004aad', transformOrigin: [1.5, RAIL, 0] },
  knob: {
    position: 'absolute', left: 0, bottom: 0, width: 11, height: 11, borderRadius: 6, backgroundColor: '#fff',
    borderWidth: 2, borderColor: '#004aad', boxShadow: '0px 1px 3px rgba(0,0,0,0.25)',
  },
  drag: { position: 'absolute', right: 10, bottom: -5 },
  dragHand: { fontSize: 21, lineHeight: 26, transform: [{ rotate: '90deg' }] },
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  // web: drop-shadow(0 3px 6px rgba(0,0,0,0.3)); padding keeps the shadow from being clipped
  emoji: {
    padding: 4, textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.3)', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 6,
  },
});
