import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowUp, ChevronLeft } from 'lucide-react-native';
import { C, useBackClose } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { LegalDocument } from '@/features/legal/LegalDocument';
import { SkGroup, SkLine, Skel } from '@/components/Skeleton';
import { TERMS } from '@/features/legal/termsContent';
import { PRIVACY } from '@/features/legal/privacyContent';

/**
 * Terms & Conditions / Privacy Policy, built into the app (works offline).
 * Opened from the login checkboxes and the Account page: router.push('/legal?doc=terms' | '/legal?doc=privacy').
 */

const DOCS = {
  terms: { title: 'Terms & Conditions', data: TERMS },
  privacy: { title: 'Privacy Policy', data: PRIVACY },
};

/** "↑ Top" shows after scrolling this far */
const SHOW_TOP_AFTER = 900;

export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

export default function Legal() {
  const { doc } = useLocalSearchParams<{ doc?: string }>();
  const page = DOCS[doc === 'privacy' ? 'privacy' : 'terms'];
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  // y of each section inside the document (the document is the scroll content, so these are scroll offsets)
  const sectionY = useRef<Record<string, number>>({});
  const [showTop, setShowTop] = useState(false);
  // The long document is built after the page has appeared; a loader shows until then
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setReady(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/map'));
  // Own back handler: the Account page underneath also listens to the back button and would close itself instead
  useBackClose(true, close);

  const jump = (id: string) => {
    const y = sectionY.current[id];
    if (y != null) scroll.current?.scrollTo({ y: Math.max(0, y - 4), animated: true });
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.head}>
        <Pressable onPress={close} style={s.back} hitSlop={6} accessibilityLabel="Back">
          <ChevronLeft size={16} color={C.dark} />
        </Pressable>
        <Text style={s.title} numberOfLines={1}>{page.title}</Text>
      </View>

      {!ready ? (
        <DocSkel />
      ) : (
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        scrollEventThrottle={100}
        onScroll={(e) => {
          const far = e.nativeEvent.contentOffset.y > SHOW_TOP_AFTER;
          if (far !== showTop) setShowTop(far);
        }}
      >
        <LegalDocument
          doc={page.data}
          onSectionLayout={(id, y) => { sectionY.current[id] = y; }}
          onContentsPress={jump}
        />
      </ScrollView>
      )}

      {showTop && (
        <Pressable onPress={() => scroll.current?.scrollTo({ y: 0, animated: true })} accessibilityLabel="Back to top"
          style={({ pressed }) => [s.top, { bottom: insets.bottom + 20 }, pressed && { opacity: 0.8 }]}>
          <ArrowUp size={15} color="#fff" strokeWidth={2.5} />
          <Text style={s.topText}>Top</Text>
        </Pressable>
      )}
    </View>
  );
}

/** The document while it is built: its header (red line under it), the grey Contents box and two sections */
function DocSkel() {
  const para = (ws: string[], d: number) => ws.map((w, i) => <SkLine key={i} h={24}><Skel w={w as `${number}%`} h={9} r={4} d={(d + i * 0.1) % 0.4} /></SkLine>);
  return (
    <SkGroup style={s.skMain}>
      <View style={s.skHeader}>
        <SkLine h={20} style={{ marginBottom: 6 }}><Skel w={110} h={10} r={5} /></SkLine>
        <SkLine h={31} style={{ marginBottom: 12 }}><Skel w="72%" h={20} r={6} d={0.1} /></SkLine>
        <SkLine h={22}><Skel w="54%" h={11} r={5} d={0.2} /></SkLine>
        <SkLine h={24} style={{ marginTop: 4 }}><Skel w="40%" h={9} r={4} d={0.3} /></SkLine>
      </View>
      <View style={s.skNav}>
        <SkLine h={23} style={{ marginBottom: 10 }}><Skel w={90} h={12} r={6} /></SkLine>
        {['62%', '48%', '70%', '44%', '56%'].map((w, i) => (
          <SkLine key={i} h={26}><Skel w={w as `${number}%`} h={8} r={4} d={(i % 4) / 10} /></SkLine>
        ))}
      </View>
      {[0, 1].map((k) => (
        <View key={k} style={{ paddingTop: 28 }}>
          <SkLine h={23} style={{ marginBottom: 12 }}><Skel w={k ? '42%' : '52%'} h={12} r={6} d={0.1} /></SkLine>
          {para(['100%', '96%', '92%', '58%'], 0.2)}
        </View>
      ))}
    </SkGroup>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  // Same header as the Account page
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  top: {
    position: 'absolute', right: 16, flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 14, height: 38, borderRadius: 19, backgroundColor: C.dark, elevation: 6,
  },
  topText: { color: '#fff', fontSize: 13, fontFamily: fonts.bold },
  // The document's own spacing (LegalDocument: main, header, Contents box)
  skMain: { paddingHorizontal: 18, paddingTop: 20 },
  skHeader: { borderBottomWidth: 3, borderBottomColor: '#e3262d', paddingBottom: 12 },
  skNav: { marginTop: 24, padding: 16, backgroundColor: '#f5f6f8', borderRadius: 8 },
});
