import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Application from 'expo-application';
import { fonts } from '@/lib/fonts';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Pin layers fill their box; without explicit size Android draws them at their pixel size
const MARK = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' } as const;

// Same splash as plotmitrafront/index.html (+ src/splash.js)
const BG = '#eef5fd';
const BLUE = '#004aad';
const RED = '#e81515';
const MUTED = '#4a6580';
const TRACK = '#d3e4f8';
const LOGO_SIZE = 148;
const LOGO_SCALE = LOGO_SIZE / 148;
// The native splash centres the logo alone; once ours takes over, logo + titles + typing slide up
// by this much so the whole block sits in the middle (design: spLift118 for the "Flight path" tagline)
const LIFT = 118;

const MIN_DURATION = 1900;   // intro sequence ends at 1.4s, then a 0.5s hold
// Design exit: fades out while rising 12px, over 0.6s on cubic-bezier(.4,0,.2,1)
const FADE = 600;
const EASE_EXIT = Easing.bezier(0.4, 0, 0.2, 1);
const EXIT_SHIFT = 12;
const PHRASES = ['DP Maps', 'Land Parcels', 'Satellite Imagery'];
// Typing plays all phrases once (~6.6s in all) and the splash waits for it before leaving
const TYPE_START = 1500;     // first phrase stays on screen until here
const TYPE_HOLD = 1000;      // pause on a fully typed phrase
const TYPE_LAST_HOLD = 600;  // pause on the last phrase before the splash fades
const TYPE_MS = 80;          // typing one letter (design: fixed 80 ms)
const DELETE_MS = 35;        // deleting one letter
const NEXT_WORD_MS = 250;    // pause before typing the next phrase
const CLOUD = 'M20 50h110a20 20 0 0 0 0-40 28 28 0 0 0-52-6 22 22 0 0 0-38 12A17 17 0 0 0 20 50z';


// ── "Sky is the Limit" flight path (PlotMitra Prototype v2, taglineStyle "Flight path") ──
// A line draws itself through 4 points with a red dot leading it; each word fades up as the dot passes
const FW = 260;
const FH = 92;
const FP: [number, number][] = [[18, 74], [96, 46], [150, 60], [236, 12]];
const F_START = 600;    // ms after the splash starts
const F_DUR = 5300;
const F_EASE: [number, number, number, number] = [0.45, 0.05, 0.35, 1];
const F_WORDS: { w: string; above: boolean }[] = [
  { w: 'Sky', above: false }, { w: 'is', above: true }, { w: 'the', above: false }, { w: 'Limit', above: true },
];

type Pt = [number, number];
// Catmull-Rom through FP as 3 cubic segments (same curve as the design)
const F_SEGS: [Pt, Pt, Pt, Pt][] = [0, 1, 2].map((i) => {
  const p0 = FP[Math.max(0, i - 1)], p1 = FP[i], p2 = FP[i + 1], p3 = FP[Math.min(3, i + 2)];
  return [p1, [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], p2];
});
const F_D = 'M' + FP[0].join(',') + F_SEGS.map((g) => ` C${g[1].join(',')} ${g[2].join(',')} ${g[3].join(',')}`).join('');
const bez = (g: [Pt, Pt, Pt, Pt], t: number): Pt => {
  const m = 1 - t;
  return [0, 1].map((k) => m * m * m * g[0][k] + 3 * m * m * t * g[1][k] + 3 * m * t * t * g[2][k] + t * t * t * g[3][k]) as Pt;
};
// Points along the curve with their share of the total length (for the leading dot)
const F_SAMPLES = (() => {
  const pts: Pt[] = [FP[0]];
  const dist: number[] = [0];
  const segEnds: number[] = [];
  let L = 0;
  for (const g of F_SEGS) {
    let prev = g[0];
    for (let j = 1; j <= 40; j++) {   // design measures each segment with 40 steps
      const q = bez(g, j / 40);
      L += Math.hypot(q[0] - prev[0], q[1] - prev[1]);
      pts.push(q); dist.push(L); prev = q;
    }
    segEnds.push(L);
  }
  return { pts, frac: dist.map((d) => d / L), length: L, segFrac: segEnds.map((d) => d / L) };
})();
// When (ms) the dot reaches each word's point, with the design's ease; middle words show a little early
const F_WORD_AT = (() => {
  const cb = (u: number, a: number, b: number) => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
  const tAt = (f: number) => {
    if (f <= 0) return 0;
    for (let j = 0; j <= 1000; j++) { const u = j / 1000; if (cb(u, F_EASE[1], F_EASE[3]) >= f) return cb(u, F_EASE[0], F_EASE[2]); }
    return 1;
  };
  return [0, ...F_SAMPLES.segFrac].map((f) => F_START + tAt(f) * F_DUR - (f > 0 && f < 1 ? 150 : 0));
})();

// ── One clock for the whole flight ──
// The clock runs 0 → F_TOTAL ms in real time, once. Every part (dot, words, pulse, line) reads its
// position from it, like the design's CSS animations that all count from the same moment. Separate
// timers with `delay` drift apart when the JS thread is busy (the app loads under the splash).
const F_TOTAL = 7000;          // last thing is the pulse: 5.95s + 1s
const F_PULSE_AT = 5950;
const F_PULSE_DUR = 1000;
const F_WORD_DUR = 600;
const EASE_FLIGHT = Easing.bezier(...F_EASE);
const EASE_OUT = Easing.out(Easing.ease);

/** Samples `ease` over [from, from + dur] ms as an interpolation range (native interpolation has no easing) */
function ramp(from: number, dur: number, ease: (t: number) => number, steps: number, out: (u: number) => number) {
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (let k = 0; k <= steps; k++) {
    inputRange.push(from + (dur * k) / steps);
    outputRange.push(out(ease(k / steps)));
  }
  return { inputRange, outputRange, extrapolate: 'clamp' as const };
}

/** Point on the curve at a share `e` (0..1) of its length */
function pointAt(e: number): Pt {
  const { frac, pts } = F_SAMPLES;
  let j = 1;
  while (j < frac.length - 1 && frac[j] < e) j++;
  const a = frac[j - 1], b = frac[j];
  const t = b > a ? Math.max(0, Math.min(1, (e - a) / (b - a))) : 0;
  return [pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * t, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * t];
}

const FlightWord = memo(function FlightWord({ text, at, x, y, above, limit, clock }: {
  text: string; at: number; x: number; y: number; above: boolean; limit: boolean; clock: Animated.Value;
}) {
  // Built once: a new interpolation on every render would re-attach the running native animation
  const anim = useMemo(() => ({
    opacity: clock.interpolate(ramp(at, F_WORD_DUR, EASE_OUT, 12, (u) => u)),
    transform: [{ translateY: clock.interpolate(ramp(at, F_WORD_DUR, EASE_OUT, 12, (u) => 5 * (1 - u))) }],
  }), [clock, at]);
  return (
    <Animated.Text style={[f.word, limit && f.limit, { left: x - 50, top: y + (above ? -28 : 8) }, anim]}>
      {text}
    </Animated.Text>
  );
});

// Memoised so the typing line's ticks never re-render the flight while it plays
const FlightTagline = memo(function FlightTagline({ started }: { started: boolean }) {
  const clock = useState(() => new Animated.Value(0))[0];       // native driver: dot, words, pulse
  const lineClock = useState(() => new Animated.Value(0))[0];   // JS driver: the SVG line's dash offset
  useEffect(() => {
    if (!started) return;
    // Both clocks start in the same frame, with no delays; both run on real time, so a busy JS
    // thread can only make the line skip frames, never fall behind the dot
    const timing = (v: Animated.Value, useNativeDriver: boolean) =>
      Animated.timing(v, { toValue: F_TOTAL, duration: F_TOTAL, easing: Easing.linear, useNativeDriver });
    const a = Animated.parallel([timing(clock, true), timing(lineClock, false)]);
    a.start();
    return () => a.stop();
  }, [started, clock, lineClock]);

  const L = F_SAMPLES.length;
  const end = FP[3];
  // Interpolations built once (see FlightWord)
  const anim = useMemo(() => {
    // Dot: the design's ease over the flight, then the matching point along the curve
    const steps = 120;
    const times: number[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    for (let k = 0; k <= steps; k++) {
      const p = pointAt(EASE_FLIGHT(k / steps));
      times.push(F_START + (F_DUR * k) / steps); xs.push(p[0] - 8); ys.push(p[1] - 8);
    }
    return {
      dashOffset: lineClock.interpolate({
        inputRange: [F_START, F_START + F_DUR], outputRange: [L, 0], easing: EASE_FLIGHT, extrapolate: 'clamp',
      }),
      pulse: {
        // Hidden until it fires, then 0.5 → 0 while growing 1× → 3×
        opacity: clock.interpolate({
          inputRange: [0, F_PULSE_AT - 1, ...ramp(F_PULSE_AT, F_PULSE_DUR, EASE_OUT, 10, (u) => u).inputRange],
          outputRange: [0, 0, ...ramp(F_PULSE_AT, F_PULSE_DUR, EASE_OUT, 10, (u) => 0.5 * (1 - u)).outputRange],
          extrapolate: 'clamp',
        }),
        transform: [{ scale: clock.interpolate(ramp(F_PULSE_AT, F_PULSE_DUR, EASE_OUT, 10, (u) => 1 + 2 * u)) }],
      },
      lead: {
        transform: [
          { translateX: clock.interpolate({ inputRange: times, outputRange: xs, extrapolate: 'clamp' }) },
          { translateY: clock.interpolate({ inputRange: times, outputRange: ys, extrapolate: 'clamp' }) },
        ],
      },
    };
  }, [clock, lineClock, L]);
  return (
    <View style={f.box} accessible accessibilityLabel="Sky is the Limit">
      <Svg width={FW} height={FH} viewBox={`0 0 ${FW} ${FH}`} style={StyleSheet.absoluteFill}>
        <AnimatedPath d={F_D} fill="none" stroke={BLUE} strokeWidth={2.5} strokeLinecap="round"
          strokeDasharray={[L, L]} strokeDashoffset={anim.dashOffset} />
      </Svg>
      {/* One-off pulse where the flight ends */}
      <Animated.View style={[f.pulse, { left: end[0] - 5, top: end[1] - 5 }, anim.pulse]} />
      {/* Leading red dot with a soft halo; stays at the end */}
      <Animated.View style={[f.leadHalo, anim.lead]}>
        <View style={f.leadDot} />
      </Animated.View>
      {F_WORDS.map((w, i) => (
        <FlightWord key={w.w} text={w.w} at={F_WORD_AT[i]} x={FP[i][0]} y={FP[i][1]} above={w.above} limit={i === 3} clock={clock} />
      ))}
    </View>
  );
});

const loop = (v: Animated.Value, duration: number, easing = Easing.inOut(Easing.ease)) =>
  Animated.loop(Animated.timing(v, { toValue: 1, duration, easing, useNativeDriver: true }));

/** Fades in and slides up 6px, like pmFade */
function useFadeIn(delay: number, started: boolean) {
  const v = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    if (!started) return;
    const a = Animated.timing(v, { toValue: 1, duration: 600, delay, easing: Easing.out(Easing.ease), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [v, delay, started]);
  return { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] };
}

/**
 * "Explore <phrase>": deletes the shown phrase and types the next one, once through all phrases, then
 * calls `onDone`. Its own component, so each typed letter re-renders only this line, not the splash.
 */
const TypingLine = memo(function TypingLine({ started, onDone }: { started: boolean; onDone: () => void }) {
  const [text, setText] = useState(PHRASES[0]);
  const style = useFadeIn(800, started);
  const caret = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (!started) return;
    const a = Animated.loop(Animated.sequence([
      Animated.timing(caret, { toValue: 1, duration: 0, useNativeDriver: true }),
      Animated.delay(500),
      Animated.timing(caret, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.delay(500),
    ]));
    a.start();
    return () => a.stop();
  }, [started, caret]);
  useEffect(() => {
    if (!started) return;
    // The design's sequence as a timeline (ms from start → text), worked out once. Each step is shown at
    // its planned time from the start, so a busy JS thread (the map loading underneath) can't make the
    // delays add up: the typing stays in step with the "Sky is the Limit" line, as in the design.
    const last = PHRASES.length - 1;
    const steps: { at: number; text: string }[] = [];
    let t = TYPE_START; let idx = 0; let len = PHRASES[0].length; let del = true;
    for (;;) {
      const word = PHRASES[idx];
      let wait: number;
      if (!del && len < word.length) { len += 1; wait = TYPE_MS; }
      else if (!del) {
        if (idx === last) break;
        del = true; wait = TYPE_HOLD;
      }
      else if (len > 0) { len -= 1; wait = DELETE_MS; }
      else { idx += 1; del = false; wait = NEXT_WORD_MS; }
      steps.push({ at: t, text: PHRASES[idx].slice(0, len) });
      t += wait;
    }
    // t is when the last phrase finished typing (the design's 80 ms wait after its last letter included)
    const doneAt = t + TYPE_LAST_HOLD;
    const t0 = Date.now();
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      const now = Date.now() - t0;
      // Late? jump straight to the step that is due now
      while (i < steps.length && steps[i].at <= now) i += 1;
      if (i > 0) setText(steps[i - 1].text);
      if (i < steps.length) timer = setTimeout(run, Math.max(0, steps[i].at - now));
      else if (now >= doneAt) onDone();
      else timer = setTimeout(run, doneAt - now);
    };
    timer = setTimeout(run, TYPE_START);
    return () => clearTimeout(timer);
  }, [started, onDone]);
  return (
    <Animated.View style={[s.type, style]}>
      <Text style={s.explore}>Explore</Text>
      <Text style={s.typed}>{text}</Text>
      <Animated.View style={[s.caret, { opacity: caret }]} />
    </Animated.View>
  );
});

function Cloud({ width, style, halfCycle }: { width: number; style: object; halfCycle?: boolean }) {
  const v = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const a = loop(v, 6000, Easing.linear);
    a.start();
    return () => a.stop();
  }, [v]);
  // pmFloat: 0 → -6px → 0 over 6s; the second cloud is half a cycle ahead (animation-delay: -3s)
  const translateY = v.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: halfCycle ? [-6, -3, 0, -3, -6] : [0, -3, -6, -3, 0],
  });
  return (
    <Animated.View style={[{ position: 'absolute', width, height: width * (56 / 150), opacity: 0.9, transform: [{ translateY }] }, style]}>
      <Svg width="100%" height="100%" viewBox="0 0 150 56"><Path d={CLOUD} fill="#fff" /></Svg>
    </Animated.View>
  );
}

/**
 * Animated launch screen. The native splash shows the same logo card in the same place, so the
 * hand-over is seamless; this one stays until all typed phrases have shown (~6.6s) and the app is
 * `ready`, then fades out.
 */
export function AppSplash({ ready, onShown, onLeave, onDone }: {
  ready: boolean; onShown: () => void;
  /** The splash starts fading out (the screen under it should start its entrance now) */
  onLeave?: () => void;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const start = useRef(0);
  const fade = useState(() => new Animated.Value(1))[0];
  const shadow = useState(() => new Animated.Value(0))[0];
  const ripple = useState(() => new Animated.Value(1))[0];
  const [marksLoaded, setMarksLoaded] = useState(0);
  // Like `pm-start` on the web: the sequence starts only once this splash is really on screen
  const [started, setStarted] = useState(false);
  const bar = useState(() => new Animated.Value(0))[0];
  const lift = useState(() => new Animated.Value(0))[0];
  const liftStyle = useMemo(() => ({ transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -LIFT] }) }] }), [lift]);
  // Exit: fades out while rising 12px (fade runs 1 → 0)
  const exitStyle = useMemo(() => ({
    opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [-EXIT_SHIFT, 0] }) }],
  }), [fade]);
  const [typingDone, setTypingDone] = useState(false);
  const onTyped = useCallback(() => setTypingDone(true), []);
  // Design: a tap skips the rest of the sequence (once the saved login is loaded, so the next screen is right)
  const [skipped, setSkipped] = useState(false);
  const name = useFadeIn(300, started);
  const desc = useFadeIn(550, started);
  // Design: the "Sky is the Limit" block fades in and rises 6px at 0.55s (spFade), around its own animation
  const tagline = useFadeIn(550, started);
  const version = Application.nativeApplicationVersion;

  useEffect(() => {
    if (!started) return;
    Animated.timing(shadow, { toValue: 1, duration: 600, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
    Animated.timing(lift, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loops = [
      // pmRipple: 0.3s delay once, then 1.6s cycles back to back (ripple starts at 1 = invisible)
      Animated.sequence([
        Animated.delay(300),
        Animated.loop(Animated.sequence([
          Animated.timing(ripple, { toValue: 0, duration: 0, useNativeDriver: true }),
          Animated.timing(ripple, { toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        ])),
      ]),
      // pmbar: 1.4s CSS ease-in-out
      loop(bar, 1400, Easing.bezier(0.42, 0, 0.58, 1)),
    ];
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [started, shadow, lift, ripple, bar]);

  // Leave once the app is ready and the sequence (all typed phrases included) has played, or at once on a tap
  useEffect(() => {
    if (!ready || !started || !(typingDone || skipped)) return;
    const wait = skipped ? 0 : Math.max(0, start.current + MIN_DURATION - Date.now());
    const t = setTimeout(() => {
      setLeaving(true);   // like pm-leaving: taps go through to the app while fading
      onLeave?.();
      Animated.timing(fade, { toValue: 0, duration: FADE, easing: EASE_EXIT, useNativeDriver: true }).start(() => onDone());
    }, wait);
    return () => clearTimeout(t);
  }, [ready, started, typingDone, skipped, fade, onDone, onLeave]);

  const onLayout = (e: LayoutChangeEvent) => {
    if (!height) setHeight(e.nativeEvent.layout.height);
  };

  // Let the native splash go only once our pin is drawn (both layers loaded, 800ms at most, as on the web),
  // otherwise an empty card flashes between the two splashes
  const shownRef = useRef(false);
  useEffect(() => {
    if (!height || shownRef.current) return;
    const show = () => {
      if (shownRef.current) return;
      shownRef.current = true;
      requestAnimationFrame(() => {
        onShown();                   // native splash goes…
        start.current = Date.now();  // …and our sequence starts (minimum duration counts from here)
        setStarted(true);
      });
    };
    if (marksLoaded >= 2) { show(); return; }
    const t = setTimeout(show, 800);
    return () => clearTimeout(t);
  }, [height, marksLoaded, onShown]);
  const markLoaded = () => setMarksLoaded((n) => n + 1);

  const cy = height / 2;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.root, exitStyle]} onLayout={onLayout}
      pointerEvents={leaving ? 'none' : 'auto'}
      accessibilityRole="progressbar" accessibilityLabel="Loading PlotMitra">
      {height > 0 && (
        <>
          <Cloud width={150} style={{ top: height * 0.15, left: -30 }} />
          <Cloud width={110} halfCycle style={{ top: height * 0.25, right: -24 }} />

          {/* Logo card, starts where the native splash draws it, then lifts with the text */}
          <Animated.View style={[s.logoWrap, { top: cy - LOGO_SIZE / 2 }, liftStyle]}>
            <Animated.View style={[s.logoShadow, { opacity: shadow }]} />
            <View style={s.logo}>
              <View style={s.pin} accessibilityLabel="PlotMitra logo">
                <Animated.View style={[s.ripple, {
                  opacity: ripple.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
                  transform: [{ scale: ripple.interpolate({ inputRange: [0, 1], outputRange: [0.2, 2.4] }) }],
                }]} />
                <Image source={require('../../../assets/images/sky-mark-red.png')} style={MARK} resizeMode="contain"
                  onLoadEnd={markLoaded} fadeDuration={0} />
                <Image source={require('../../../assets/images/sky-mark-blue.png')} style={MARK} resizeMode="contain"
                  onLoadEnd={markLoaded} fadeDuration={0} />
              </View>
            </View>
          </Animated.View>

          <Animated.View style={[s.center, { top: cy + LOGO_SIZE / 2 + 24 }, liftStyle]}>
            <View style={s.titles}>
              <Animated.Text style={[s.name, name]}>Plot<Text style={{ color: RED }}>Mitra</Text></Animated.Text>
              <Animated.View style={tagline}><FlightTagline started={started} /></Animated.View>
            </View>
            <TypingLine started={started} onDone={onTyped} />
          </Animated.View>

          <View style={[s.bottom, { bottom: 56 + insets.bottom }]}>
            <Animated.Text style={[s.desc, desc]}>Land intelligence & geospatial mapping</Animated.Text>
            <View style={s.track}>
              <Animated.View style={[s.bar, {
                transform: [{ translateX: bar.interpolate({ inputRange: [0, 1], outputRange: [-48, 120] }) }],
              }]} />
            </View>
            <Text style={s.version}>{version ? `v${version}` : ' '}</Text>
          </View>

          {/* On top of everything: tap to skip (nothing to do before the login is loaded or while leaving) */}
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Skip"
            onPress={ready && started && !leaving ? () => setSkipped(true) : undefined} />
        </>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  root: { backgroundColor: BG, zIndex: 1000, elevation: 1000, overflow: 'hidden' },
  logoWrap: { position: 'absolute', left: '50%', marginLeft: -LOGO_SIZE / 2, width: LOGO_SIZE, height: LOGO_SIZE },
  logoShadow: {
    position: 'absolute', top: 0, left: 0, width: LOGO_SIZE, height: LOGO_SIZE, borderRadius: 40 * LOGO_SCALE, backgroundColor: '#fff',
    // Design: box-shadow 0 18px 20px rgba(0,74,173,0.18) — same blue shadow on iOS and Android
    boxShadow: `0 ${18 * LOGO_SCALE}px ${20 * LOGO_SCALE}px rgba(0,74,173,0.18)`,
  },
  logo: { width: LOGO_SIZE, height: LOGO_SIZE, borderRadius: 40 * LOGO_SCALE, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pin: { width: 70 * LOGO_SCALE, height: 111 * LOGO_SCALE },
  ripple: {
    position: 'absolute', left: 13 * LOGO_SCALE, bottom: -7 * LOGO_SCALE, width: 44 * LOGO_SCALE,
    height: 12 * LOGO_SCALE, borderRadius: 22 * LOGO_SCALE, borderWidth: 2 * LOGO_SCALE, borderColor: BLUE,
  },
  center: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 24 },
  // Design: 8 between the name and the tagline block, which has 14 more on top (22 in all)
  titles: { alignItems: 'center', gap: 8 },
  name: { fontSize: 38, lineHeight: 46, fontFamily: fonts.extrabold, letterSpacing: -0.76, color: BLUE },
  type: { height: 28, flexDirection: 'row', alignItems: 'center', gap: 6 },
  explore: { fontSize: 18, fontFamily: fonts.semibold, color: '#0a2540' },
  typed: { fontSize: 18, fontFamily: fonts.extrabold, color: RED },
  caret: { width: 2, height: 20, marginLeft: -4, borderRadius: 1, backgroundColor: RED },
  bottom: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 16 },
  desc: { marginBottom: 4, fontSize: 13, fontFamily: fonts.semibold, color: MUTED, textAlign: 'center' },
  track: { width: 120, height: 4, borderRadius: 4, backgroundColor: TRACK, overflow: 'hidden' },
  bar: { width: 48, height: 4, borderRadius: 4, backgroundColor: RED },
  version: { minHeight: 16, fontSize: 12, fontFamily: fonts.semibold, letterSpacing: 0.5, color: MUTED },
});

const f = StyleSheet.create({
  box: { width: FW, height: FH, marginTop: 14 },
  word: { position: 'absolute', width: 100, textAlign: 'center', fontSize: 15, fontFamily: fonts.bold, color: BLUE },
  limit: { fontSize: 20, fontFamily: fonts.extrabold, color: RED },
  pulse: { position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: RED },
  leadHalo: {
    position: 'absolute', left: 0, top: 0, width: 16, height: 16, borderRadius: 8,
    backgroundColor: 'rgba(232,21,21,0.18)', alignItems: 'center', justifyContent: 'center',
  },
  leadDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: RED },
});
