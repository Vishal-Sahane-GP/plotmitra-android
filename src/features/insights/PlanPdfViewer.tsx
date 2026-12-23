import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { FileText, X } from 'lucide-react-native';
import { Skel, SkGroup } from '@/components/Skeleton';
import { fonts } from '@/lib/fonts';
import { fetchPlanDocument, PlanDocumentError, sizeText, type PlanDocument } from './planDocuments';
import { VIEWER_BASE_URL, viewerHtml } from './viewerPage';

/**
 * A layout's plan documents, full screen, as the web app (plotmitrafront PlanPdfViewer): the title with
 * "1 of 3 · 2.4 MB" and ✕, the pages (scroll, pinch to zoom), one finger sideways for the next document, dots
 * for several. View only: no download or share (as on the web). The file is downloaded by the app (with the
 * login for PlotMitra's own files) and drawn by the bundled pdf.js in a WebView. Android Back closes it.
 */

const BLUE = '#004aad';
const INK = '#14181f';
const MUTED = '#5b6472';
const STAGE = '#dfe3e9';

// The web viewer's texts
const ERROR_TEXT: Record<string, string> = {
  OFFLINE: 'Could not load this PDF. Check your internet and try again.',
  LOGIN: 'Please log in again to see this PDF.',
  DENIED: 'Your account cannot open this PDF.',
  MISSING: 'This PDF is not available.',
  SERVER: 'The server could not send this PDF. Please try again in a few minutes.',
  DRAW: 'This PDF is too large to show here.',
  NOT_PDF: 'This file cannot be shown here.',
  VIEWER: 'This PDF cannot be shown on this phone.',
};
const CAN_RETRY = ['OFFLINE', 'SERVER', 'LIMIT'];   // not DAY_LIMIT: another try would only be refused again

/** Bytes per message to the page (a multiple of 3, so the base64 pieces join up) */
const PART = 3 * 256 * 1024;
/** pdf.js not loaded by then: the phone's WebView can't run it */
const READY_MS = 20_000;

const B64 = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', (c) => c.charCodeAt(0));
function toBase64(bytes: Uint8Array) {
  const out: string[] = [];
  const codes = new Array<number>(4 * 4096);
  for (let at = 0; at < bytes.length; at += 3 * 4096) {
    const end = Math.min(bytes.length, at + 3 * 4096);
    let k = 0;
    for (let i = at; i < end; i += 3) {
      const a = bytes[i], b = i + 1 < end ? bytes[i + 1] : 0, c = i + 2 < end ? bytes[i + 2] : 0;
      codes[k++] = B64[a >> 2];
      codes[k++] = B64[((a & 3) << 4) | (b >> 4)];
      codes[k++] = i + 1 < end ? B64[((b & 15) << 2) | (c >> 6)] : 61;
      codes[k++] = i + 2 < end ? B64[c & 63] : 61;
    }
    out.push(String.fromCharCode.apply(null, k === codes.length ? codes : codes.slice(0, k)));
  }
  return out.join('');
}

type Phase = { k: 'loading'; pct: number | null } | { k: 'error'; code: string; text: string | null } | { k: 'shown' };

export function PlanPdfViewer({ docs, onClose }: { docs: PlanDocument[]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const html = useMemo(() => viewerHtml(), []);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [viewerFailed, setViewerFailed] = useState(false);
  // What happened to one showing of a document (id: index:attempt); another id is still loading
  const [result, setResult] = useState<{ id: string; phase: Phase } | null>(null);
  // Sizes of the files downloaded (for the header when the server didn't say)
  const [sizes, setSizes] = useState<Record<string, number>>({});
  // Files already downloaded, kept while the viewer is open
  const files = useRef(new Map<string, { bytes: Uint8Array; isPdf: boolean }>());
  const sentId = useRef<string | null>(null);
  const doc = docs[index];
  const many = docs.length > 1;
  const id = `${index}:${attempt}`;
  const phase: Phase = viewerFailed && !ready ? { k: 'error', code: 'VIEWER', text: null }
    : result?.id === id ? result.phase : { k: 'loading', pct: null };

  const go = useCallback((step: number) => setIndex((i) => Math.min(docs.length - 1, Math.max(0, i + step))), [docs.length]);

  // pdf.js didn't start: an old WebView
  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => setViewerFailed(true), READY_MS);
    return () => clearTimeout(t);
  }, [ready]);

  // The document shown: downloaded (or from this viewer's files), then handed to the page in parts
  useEffect(() => {
    if (!ready || !doc) return;
    const ctrl = new AbortController();
    const set = (p: Phase) => { if (!ctrl.signal.aborted) setResult({ id, phase: p }); };
    sentId.current = null;
    (async () => {
      let file = files.current.get(doc.url);
      if (!file) {
        file = await fetchPlanDocument(doc, { signal: ctrl.signal, onProgress: (pct) => set({ k: 'loading', pct }) });
        files.current.set(doc.url, file);
        const size = file.bytes.length;
        setSizes((s) => ({ ...s, [doc.url]: size }));
      }
      if (ctrl.signal.aborted) return;
      if (!file.isPdf) { set({ k: 'error', code: 'NOT_PDF', text: null }); return; }
      const send = (m: object) => web.current?.postMessage(JSON.stringify(m));
      sentId.current = id;
      send({ t: 'open', id });
      for (let at = 0; at < file.bytes.length; at += PART) {
        if (ctrl.signal.aborted) return;
        send({ t: 'part', id, d: toBase64(file.bytes.subarray(at, at + PART)) });
        await new Promise((r) => setTimeout(r, 0));   // keeps the screen responsive between parts
      }
      if (!ctrl.signal.aborted) send({ t: 'end', id });
    })().catch((e) => {
      set(e instanceof PlanDocumentError
        ? { k: 'error', code: e.code, text: e.text }
        : { k: 'error', code: 'OFFLINE', text: null });
    });
    return () => ctrl.abort();
  }, [ready, doc, id]);

  const onMessage = (e: WebViewMessageEvent) => {
    let m: { t?: string; id?: string; code?: string; dir?: number };
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.t === 'ready') setReady(true);
    else if (m.t === 'shown' && m.id && m.id === sentId.current) setResult({ id: m.id, phase: { k: 'shown' } });
    else if (m.t === 'error' && m.code === 'VIEWER') setViewerFailed(true);
    else if (m.t === 'error' && m.id && m.id === sentId.current) {
      setResult({ id: m.id, phase: { k: 'error', code: m.code ?? 'DRAW', text: null } });
    } else if (m.t === 'swipe' && m.dir) go(m.dir);
  };

  // Sideways swipe over the loading / error screen too (the page only sees it once shown)
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_, g) => { if (Math.abs(g.dx) > 60) go(g.dx < 0 ? 1 : -1); },
  }), [go]);

  const meta = [many ? `${index + 1} of ${docs.length}` : null, sizeText(doc?.size ?? (doc ? sizes[doc.url] : null))].filter(Boolean).join(' · ');

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={s.head}>
          <View style={{ flex: 1, minWidth: 0 }} accessibilityLiveRegion="polite">
            <Text style={s.title} numberOfLines={1}>{doc?.title ?? 'Layout plan'}</Text>
            {!!meta && <Text style={s.meta}>{meta}</Text>}
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={4}
            style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
            <X size={17} color="#4a5260" strokeWidth={2.4} />
          </Pressable>
        </View>
        <View style={s.stage}>
          <WebView ref={web} source={{ html, baseUrl: VIEWER_BASE_URL }} originWhitelist={['*']} onMessage={onMessage}
            // Nothing leaves the page: no links, no other pages
            onShouldStartLoadWithRequest={(r) => r.url === VIEWER_BASE_URL || r.url.startsWith('about:')}
            setBuiltInZoomControls setDisplayZoomControls={false} scalesPageToFit bounces={false}
            allowsLinkPreview={false} textInteractionEnabled={false} cacheEnabled={false} incognito
            overScrollMode="never" style={{ backgroundColor: STAGE }} containerStyle={{ backgroundColor: STAGE }}
            accessibilityLabel={doc ? `${doc.title}, layout plan` : undefined} />
          {phase.k !== 'shown' && (
            <View style={s.cover} {...swipe.panHandlers}>
              {phase.k === 'loading' ? (
                <SkGroup style={s.center}>
                  {/* A page being drawn */}
                  <View style={s.skPage}>
                    <Skel w="70%" h={12} r={6} />
                    <Skel w="100%" h={90} r={6} d={0.1} />
                    <Skel w="85%" h={10} r={5} d={0.2} />
                    <Skel w="60%" h={10} r={5} d={0.3} />
                  </View>
                  <Text style={s.msg}>{`Opening…${phase.pct ? ` ${phase.pct}%` : ''}`}</Text>
                </SkGroup>
              ) : (
                <View style={s.center} accessibilityRole="alert">
                  <FileText size={30} color={MUTED} strokeWidth={1.8} />
                  <Text style={s.msg}>{phase.text ?? ERROR_TEXT[phase.code] ?? ERROR_TEXT.SERVER}</Text>
                  {CAN_RETRY.includes(phase.code) && (
                    <Pressable onPress={() => setAttempt((n) => n + 1)} accessibilityRole="button"
                      style={({ pressed }) => [s.retry, pressed && { backgroundColor: '#eef3fb' }]}>
                      <Text style={s.retryText}>Try again</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          )}
        </View>
        {/* Which document of several */}
        {many && docs.length <= 10 && (
          <View style={s.dots} importantForAccessibility="no-hide-descendants">
            {docs.map((_, i) => <View key={i} style={[s.dot, i === index && s.dotOn]} />)}
          </View>
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  head: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingLeft: 14, paddingRight: 8,
    borderBottomWidth: 1, borderBottomColor: '#e6e9ee',
  },
  title: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, color: INK },
  meta: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: MUTED },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f3f6' },
  stage: { flex: 1, backgroundColor: STAGE, overflow: 'hidden' },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: STAGE, padding: 20, justifyContent: 'center', alignItems: 'center' },
  center: { alignItems: 'center', gap: 12, maxWidth: 300 },
  skPage: {
    width: 170, height: 220, padding: 16, gap: 10, backgroundColor: '#fff', borderRadius: 4,
    shadowColor: '#141828', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 2,
  },
  msg: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: INK, textAlign: 'center' },
  retry: {
    height: 40, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
  },
  retryText: { fontFamily: fonts.bold, fontSize: 13, color: BLUE },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: '#e6e9ee' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#c3cad5' },
  dotOn: { width: 18, backgroundColor: BLUE },
});
