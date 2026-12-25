import { useEffect, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { X } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { isLockError } from '@/lib/planRequest';
import { usePresence } from '@/components/ui';
import { FAB_RISE } from '@/features/map/NavBar';
import { reportJob, useReportJob, type ReportState } from './reportJob';

/**
 * Card above the nav bar for the "Get report" PDF: generating (Fetching records → Building PDF → Saving, Cancel),
 * saved (Open / Share, closes by itself after 9s), or failed (Retry / Upgrade to Pro).
 * It sits on the screen, not in the map popup: a map Marker takes only one tap for the whole card.
 */

const AUTO_CLOSE_MS = 9000;
const SWIPE_OUT = 90;

const ERROR_TEXT: Record<string, string> = {
  DOWNLOAD_FAILED: "Couldn't generate the report",
  REQUIRES_PLAN: 'Reports need the Pro plan',
  FREE_TRIAL_EXPIRED: 'Your free trial has ended',
  DAILY_LIMIT: "Today's limit of 20 PDFs reached",
};

/** Brand blue of the design's report cards (PlotMitra Prototype v2) */
const BLUE = '#004aad';

/**
 * `docked`: Land Insights is open, so the card sits at the very bottom over the sheet, full width
 * with rounded top corners, as in the design (its "Generate report" button is under it).
 * `dockBottom`: the plot's Insights page (on the nav bar) is open: docked on the nav bar instead, under it in
 * drawing order so the raised Premium button stays in front, with room for it (website design).
 */
export function ReportStatusCard({ bottom, docked, dockBottom }: { bottom: number; docked?: boolean; dockBottom?: number }) {
  const insets = useSafeAreaInsets();
  const job = useReportJob();
  const visible = job.status !== 'idle';
  const { mounted, anim } = usePresence(visible);
  // Keeps the last state on screen while the card fades out
  const [shown, setShown] = useState<ReportState>(job);
  if (visible && shown !== job) setShown(job);

  // Saved → closes by itself
  useEffect(() => {
    if (job.status !== 'done') return;
    const t = setTimeout(() => reportJob.dismiss(), AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [job]);

  // Swipe sideways to close (not while generating; Cancel does that)
  const [dx] = useState(() => new Animated.Value(0));
  const [pan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => {
      const st = reportJob.get().status;
      return (st === 'done' || st === 'error') && Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy);
    },
    onPanResponderMove: (_, g) => dx.setValue(g.dx),
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) > SWIPE_OUT) {
        Animated.timing(dx, { toValue: Math.sign(g.dx) * 400, duration: 160, useNativeDriver: true }).start(() => reportJob.dismiss());
      } else {
        Animated.spring(dx, { toValue: 0, useNativeDriver: true }).start();
      }
    },
  }));
  useEffect(() => { if (visible) dx.setValue(0); }, [visible, job.status, dx]);

  if (!mounted || shown.status === 'idle') return null;

  return (
    <Animated.View {...pan.panHandlers} style={[s.card, docked ? (dockBottom != null ? [s.docked, s.dockedOnNav, { bottom: dockBottom, paddingBottom: 12 + FAB_RISE }] : [s.docked, { paddingBottom: 12 + insets.bottom }]) : { bottom }, { opacity: anim, transform: [
      { translateX: dx },
      { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
    ] }]}>
      {shown.status === 'running' && <Running job={shown} />}
      {shown.status === 'needFolder' && <NeedFolder job={shown} />}
      {shown.status === 'done' && <Done job={shown} />}
      {shown.status === 'error' && <Failed job={shown} />}
    </Animated.View>
  );
}

function Running({ job }: { job: Extract<ReportState, { status: 'running' }> }) {
  return (
    <>
      <View style={s.row}>
        <Ring />
        <View style={s.texts}>
          <Text style={s.title}>{job.slow ? 'Still working…' : 'Generating report'}</Text>
          <Text style={s.sub} numberOfLines={1}>
            {job.slow ? 'This is taking longer than usual' : `${job.label} · usually 10–20 sec`}
          </Text>
        </View>
        {!job.slow && (
          <Pressable onPress={reportJob.cancel} hitSlop={6} style={({ pressed }) => [s.cancel, pressed && { opacity: 0.6 }]}>
            <Text style={s.cancelText}>Cancel</Text>
          </Pressable>
        )}
      </View>
      <SlideBar />
      {job.slow && (
        <View style={s.actions}>
          <TextButton label="Keep waiting" onPress={reportJob.keepWaiting} />
          <TextButton label="Cancel" onPress={reportJob.cancel} />
        </View>
      )}
    </>
  );
}

/**
 * Shown before Android's folder picker (first report, or the folder was deleted). Android 11+ does
 * not allow picking the Download folder itself, only a folder inside it — hence the tip.
 */
function NeedFolder({ job }: { job: Extract<ReportState, { status: 'needFolder' }> }) {
  return (
    <>
      <View style={s.row}>
        <View style={s.iconBox}>
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
            <Path d="M12 10v6m-3-3 3 3 3-3" />
          </Svg>
        </View>
        <View style={s.texts}>
          <Text style={s.title}>Choose where to save</Text>
          <Text style={s.sub}>Pick a folder once — reports save there next time</Text>
        </View>
      </View>
      <View style={s.actions}>
        <TextButton label="Skip" onPress={reportJob.skipFolder} disabled={job.picking} />
        <TextButton label={job.picking ? 'Choosing…' : 'Choose folder'} strong onPress={reportJob.chooseFolder} disabled={job.picking} />
      </View>
    </>
  );
}

function Done({ job }: { job: Extract<ReportState, { status: 'done' }> }) {
  const title = job.savedIn ? `Saved to ${job.savedIn}` : 'Report ready';

  const open = async () => {
    try {
      await (job.saved ?? job.cache).preview({ mimeType: 'application/pdf', title: job.fileName });
    } catch {
      // No PDF viewer on the phone: the share sheet still lets the user send or save it
      share();
    }
  };
  const share = () => {
    Sharing.shareAsync(job.cache.uri, { mimeType: 'application/pdf', dialogTitle: job.fileName }).catch(() => {});
  };

  return (
    <>
      <View style={s.row}>
        <View style={s.pdfIcon}><Text style={s.pdfText}>PDF</Text></View>
        <View style={s.texts}>
          <Text style={s.title} numberOfLines={1}>{title}</Text>
          <Text style={s.sub} numberOfLines={1}>{job.fileName}</Text>
        </View>
        <CloseButton />
      </View>
      <View style={s.actions}>
        <TextButton label="Open" onPress={open} strong />
        <TextButton label="Share" onPress={share} />
      </View>
    </>
  );
}

function Failed({ job }: { job: Extract<ReportState, { status: 'error' }> }) {
  // Only a plan answer is a lock; any other failure (no internet, server busy, today's PDF limit) offers Retry
  const locked = isLockError(job.code);
  // Free trial used up: Basic removes the limit on reports, so the plans open on Basic (user's choice, 2026-12-24)
  const trialEnded = job.code === 'FREE_TRIAL_EXPIRED';
  // Today's PDF limit: a retry would be refused again until tomorrow, so the button only closes the card
  const dailyLimit = job.code === 'DAILY_LIMIT';
  return (
    <>
      <View style={s.row}>
        <View style={s.errIcon}>
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#e81515" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <Rect x={3} y={11} width={18} height={11} rx={2} />
            <Path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </Svg>
        </View>
        <View style={s.texts}>
          <Text style={s.title}>{ERROR_TEXT[job.code] ?? ERROR_TEXT.DOWNLOAD_FAILED}</Text>
          <Text style={s.sub} numberOfLines={1}>{job.label}</Text>
        </View>
        <CloseButton />
      </View>
      <View style={s.actions}>
        {locked
          ? <TextButton label={trialEnded ? 'Upgrade to Basic' : 'Upgrade to Pro'} strong red
            onPress={() => { reportJob.dismiss(); events.openPayment.emit(trialEnded ? 'basic' : undefined); }} />
          : dailyLimit ? <TextButton label="Try again tomorrow" strong red onPress={reportJob.dismiss} />
          : <TextButton label="Retry" strong red onPress={reportJob.retry} />}
      </View>
    </>
  );
}

/** 20px ring spinner (design: light blue ring, blue top, one turn every 0.8s) */
function Ring() {
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  return <Animated.View style={[s.ring, { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]} />;
}

/** Design progress: a 35% blue piece sliding across a light blue track (1.3s, ease-in-out) */
function SlideBar() {
  const [w, setW] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [x]);
  const piece = w * 0.35;
  return (
    <View style={s.track} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Animated.View style={[s.trackPiece, { width: piece, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-piece, piece * 3] }) }] }]} />
      )}
    </View>
  );
}

/** Design: two full-width buttons side by side, blue filled (`strong`, red with `red`) or white with a blue outline */
function TextButton({ label, onPress, strong, red, disabled }: { label: string; onPress: () => void; strong?: boolean; red?: boolean; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6}
      style={({ pressed }) => [s.btn, strong && s.btnStrong, red && s.btnRed, (pressed || disabled) && { opacity: 0.6 }]}>
      <Text style={[s.btnText, strong && s.btnTextStrong]}>{label}</Text>
    </Pressable>
  );
}

function CloseButton() {
  return (
    <Pressable onPress={reportJob.dismiss} hitSlop={8} accessibilityLabel="Close"
      style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
      <X size={15} color="#6b7380" strokeWidth={2.2} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    position: 'absolute', left: 12, right: 12, zIndex: 65, elevation: 22,
    backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, gap: 10,
    borderWidth: 1, borderColor: '#e6e9ee',
    boxShadow: '0px 8px 24px rgba(20,24,40,0.18)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  texts: { flex: 1, minWidth: 0 },
  docked: {
    left: 0, right: 0, bottom: 0, borderRadius: 0, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    boxShadow: '0px -4px 14px rgba(20,24,40,0.1)',
  },
  // Over the Insights page (48) and under the nav bar (50, elevation 18)
  dockedOnNav: { zIndex: 49, elevation: 17 },
  title: { fontSize: 14, fontFamily: fonts.bold, color: '#14181f' },
  sub: { fontSize: 12, fontFamily: fonts.regular, color: '#6b7380' },
  ring: { width: 20, height: 20, borderRadius: 10, borderWidth: 2.5, borderColor: '#dfe9f7', borderTopColor: BLUE },
  cancel: { paddingVertical: 6, paddingHorizontal: 4 },
  cancelText: { fontSize: 13, fontFamily: fonts.bold, color: '#6b7380' },
  track: { height: 4, borderRadius: 2, backgroundColor: '#dfe9f7', overflow: 'hidden' },
  trackPiece: { height: 4, borderRadius: 2, backgroundColor: BLUE },
  iconBox: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eef3fb' },
  errIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fdeaea' },
  pdfIcon: { width: 36, height: 42, borderRadius: 6, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6, backgroundColor: '#fdeaea' },
  pdfText: { fontSize: 10, fontFamily: fonts.extrabold, color: '#e81515', letterSpacing: 0.3, includeFontPadding: false },
  actions: { flexDirection: 'row', gap: 8 },
  btn: {
    flex: 1, height: 44, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff',
  },
  btnStrong: { backgroundColor: BLUE, borderColor: BLUE },
  btnRed: { backgroundColor: '#e3262d', borderColor: '#e3262d' },
  btnText: { fontSize: 13, fontFamily: fonts.bold, color: BLUE },
  btnTextStrong: { color: '#fff' },
  close: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
});
