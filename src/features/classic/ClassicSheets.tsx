import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { Handle, Sheet } from '@/components/ui';
import { SkGroup, SkLine, Skel } from '@/components/Skeleton';
import { useAuth } from '@/auth/AuthContext';
import { API_ROOT } from '@/lib/config';
import { api } from '@/lib/api';
import { fetchBookmarks, removeBookmark, type Bookmark } from '@/lib/bookmarks';
import { events } from '@/lib/events';
import { fonts } from '@/lib/fonts';
import { LoginGate } from '@/features/insights/LandInsightsSheet';

// The bottom sheets of the Play Store app (plotmitrafront `version1`, MobileInterface.jsx):
// "My Profile" (☰ in the search bar) and "My Bookmarks" (bookmark button).

const BLUE = '#004aad';

/** Shared shell: dimmed backdrop, white sheet up to 82% high, grey handle, white title bar with a divider (PlotMitra Prototype v2) */
function ClassicSheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Sheet visible={visible} onClose={onClose} swipe bottom={0} maxHeight="82%" zIndex={60} elevation={26} style={{ borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#fff' }}>
      <Handle />
      <View style={s.header}>
        <Text style={s.title}>{title}</Text>
        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"
          style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
          <X size={14} color="#4a5260" strokeWidth={2.4} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 8 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </Sheet>
  );
}

// ── My Properties (plotmitrafront UserProfile.jsx) — shown on the Account page ──────
type Property = {
  id: number; gid: string; district: string; taluka: string; village: string; created_at: string;
  email?: string; remark?: string; file_7_12?: string | null; file_mojni?: string | null; file_architecture?: string | null;
};

const formatDate = (d: string) => {
  try { return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return d; }
};

export function MyPropertiesSection({ visible }: { visible: boolean }) {
  const [items, setItems] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);

  // Fetches page n and shows it (the caller has already shown "loading")
  const fetchPage = (n: number) =>
    api<{ data: { properties: Property[]; total_pages: number; total: number } }>(
      `${API_ROOT}/property-documents/my-properties?page=${n}&limit=5`)
      .then((res) => {
        setItems(res.data?.properties || []);
        setPages(res.data?.total_pages || 1);
        setTotal(res.data?.total || 0);
      })
      .catch(() => { setError('Could not load uploads.'); })
      .finally(() => { setLoading(false); });
  const load = (n: number) => { setLoading(true); setError(null); fetchPage(n); };

  // Page 1 every time the page opens (web: fetchFiles(1) when the profile opens): the page number
  // and "loading" in the same render (no extra render from an effect), the fetch in the effect
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setPage(1); setLoading(true); setError(null); }
  }
  useEffect(() => {
    if (!visible) return;
    fetchPage(1);
  }, [visible]);

  const go = (n: number) => { setPage(n); load(n); };

  return (
    <View>
      <View style={[s.labelRow, { justifyContent: 'space-between', marginBottom: 8 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
            <Path stroke="#c084fc" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </Svg>
          <Text style={s.label}>My Properties</Text>
        </View>
        {total > 0 && <Text style={s.totalBadge}>{total} total</Text>}
      </View>

      {loading ? (
        <View style={{ gap: 8 }}>{[1, 2, 3].map((i) => <View key={i} style={s.skeleton} />)}</View>
      ) : error ? (
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 16 }}>
          <Svg width={32} height={32} viewBox="0 0 24 24" fill="none">
            <Path stroke="#fca5a5" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </Svg>
          <Text style={s.muted}>{error}</Text>
          <Pressable onPress={() => load(page)}><Text style={s.retry}>Try again</Text></Pressable>
        </View>
      ) : items.length === 0 ? (
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 24 }}>
          <Svg width={40} height={40} viewBox="0 0 24 24" fill="none">
            <Path stroke="#e5e7eb" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"
              d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </Svg>
          <Text style={s.muted}>No properties submitted yet</Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          {items.map((p) => {
            const open = expanded === p.id;
            return (
              <View key={p.id} style={s.prop}>
                <Pressable onPress={() => setExpanded(open ? null : p.id)} style={({ pressed }) => [s.propHead, pressed && { backgroundColor: '#faf5ff' }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.propId}>{p.gid}</Text>
                    <Text style={s.small}>{p.district} · {p.taluka} · {p.village}</Text>
                  </View>
                  <Text style={s.small}>{formatDate(p.created_at)}</Text>
                  <ChevronDown size={14} color="#9ca3af" style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
                </Pressable>
                {open && (
                  <View style={s.propBody}>
                    <Text style={s.small}>📧 <Text style={s.propValue}>{p.email}</Text></Text>
                    {!!p.remark && <Text style={s.small}>📝 <Text style={s.propValue}>{p.remark}</Text></Text>}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 }}>
                      {([['file_7_12', '7/12'], ['file_mojni', 'Mojni'], ['file_architecture', 'Architecture']] as const).map(([k, l]) => (
                        <Text key={k} style={[s.fileBadge, p[k] ? s.fileYes : s.fileNo]}>{p[k] ? '✓' : '—'} {l}</Text>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            );
          })}
          {pages > 1 && (
            <View style={s.pager}>
              <Pressable disabled={page === 1} onPress={() => go(page - 1)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: page === 1 ? 0.3 : 1 }}>
                <ChevronLeft size={14} color="#6b7280" /><Text style={s.pageBtn}>Prev</Text>
              </Pressable>
              <Text style={s.small}>{page} / {pages}</Text>
              <Pressable disabled={page === pages} onPress={() => go(page + 1)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: page === pages ? 0.3 : 1 }}>
                <Text style={s.pageBtn}>Next</Text><ChevronRight size={14} color="#6b7280" />
              </Pressable>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

// ── My Bookmarks (bookmark button) ───────────────────────────────────────────
export function ClassicBookmarksSheet({ visible, onClose, onSelect }: { visible: boolean; onClose: () => void; onSelect: (b: Bookmark) => void }) {
  const { isLoggedIn } = useAuth();
  const [list, setList] = useState<Bookmark[]>([]);
  // Bookmarks being removed: their bin turns into a spinner and the row dims until the server answers
  const [removing, setRemoving] = useState<ReadonlySet<number>>(() => new Set());
  const remove = async (id: number) => {
    if (removing.has(id)) return;
    setRemoving((r) => new Set(r).add(id));
    try { setList([...(await removeBookmark(id))]); } finally {
      setRemoving((r) => { const n = new Set(r); n.delete(id); return n; });
    }
  };
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  // Fresh from the server every time the sheet opens. "Loading" is set in the same render (no extra
  // render from an effect); null: also runs on the first render, as the effect did.
  const [was, setWas] = useState<{ visible: boolean; isLoggedIn: boolean } | null>(null);
  if (!was || visible !== was.visible || isLoggedIn !== was.isLoggedIn) {
    setWas({ visible, isLoggedIn });
    if (visible) setLoading(isLoggedIn);
  }
  useEffect(() => {
    if (!visible || !isLoggedIn) return;
    let alive = true;
    fetchBookmarks().then((l) => { if (alive) { setList([...l]); setLoading(false); } });
    return () => { alive = false; };
  }, [visible, isLoggedIn]);

  const q = query.trim().toLowerCase();
  const filtered = q
    ? list.filter((b) => [b.label, b.village, b.village_en, b.gut, b.taluka, b.district].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
    : list;

  let body: ReactNode;
  if (!isLoggedIn) {
    body = <LoginGate text="Please login to save and view your bookmarks"
      items={['Save parcels for quick access', 'Fly back to saved locations', 'Access bookmarks anytime']}
      onLogin={() => { onClose(); events.openLogin.emit(); }} />;
  } else if (loading) {
    body = <BookmarksSkel />;
  } else if (list.length === 0) {
    body = (
      <View style={{ alignItems: 'center', gap: 12, paddingVertical: 40, paddingHorizontal: 16 }}>
        <View style={s.emptyIcon}>
          <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
            <Path stroke="#a9c3e8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
          </Svg>
        </View>
        <View style={{ alignItems: 'center' }}>
          <Text style={s.emptyTitle}>No bookmarks yet</Text>
          <Text style={[s.bmMuted, { marginTop: 4, textAlign: 'center' }]}>Click a parcel and tap &quot;Save Plot&quot; to add one</Text>
        </View>
      </View>
    );
  } else {
    body = (
      <View style={{ padding: 8 }}>
        <View style={{ paddingHorizontal: 4, paddingBottom: 8 }}>
          <Text style={s.count}>{list.length} {list.length === 1 ? 'bookmark' : 'bookmarks'}</Text>
          <View style={s.searchBox}>
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
              <Path stroke="#9aa1ab" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
            </Svg>
            <TextInput value={query} onChangeText={setQuery} placeholder="Search bookmarks..." placeholderTextColor="#9aa1ab"
              style={s.searchInput} autoCorrect={false} />
          </View>
        </View>
        <View style={{ gap: 8 }}>
          {filtered.length === 0 ? (
            <Text style={[s.muted, { textAlign: 'center', paddingVertical: 24 }]}>No bookmarks match &quot;{query}&quot;</Text>
          ) : filtered.map((b) => (
            <Pressable key={b.id} onPress={() => { onSelect(b); onClose(); }}
              disabled={removing.has(b.id)}
              style={({ pressed }) => [s.bm, pressed && { borderColor: '#cfdcf0', backgroundColor: '#f8fbff' }, removing.has(b.id) && { opacity: 0.5 }]}>
              <View style={s.bmIcon}>
                <Svg width={16} height={16} viewBox="0 0 24 24"><Path fill={BLUE} d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" /></Svg>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.bmLabel} numberOfLines={1}>{b.label}</Text>
                {/* Design: village, district ("Pirangut, Pune"), English names when saved with them */}
                {!!(b.village_en || b.village || b.district_en || b.district) && (
                  <Text style={s.bmSub} numberOfLines={1}>
                    {[b.village_en || b.village, b.district_en || b.district].filter(Boolean).join(', ')}
                  </Text>
                )}
              </View>
              {/* No rename (design: the bin only; user's choice, 2026-12-15) */}
              <Pressable onPress={() => remove(b.id)} disabled={removing.has(b.id)} hitSlop={6} style={[s.iconBtn, { opacity: 0.6 }]}
                accessibilityLabel={removing.has(b.id) ? 'Removing bookmark' : 'Remove bookmark'}>
                {removing.has(b.id) ? <ActivityIndicator size="small" color="#e3262d" /> : (
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                  <Path stroke="#e3262d" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </Svg>
                )}
              </Pressable>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  return <ClassicSheet visible={visible} title="My Bookmarks" onClose={onClose}>{body}</ClassicSheet>;
}

/** The bookmarks list while it loads: the count, the search box and 4 bookmark rows, each sized like the real one */
function BookmarksSkel() {
  const rows: [string, string, number][] = [['58%', '40%', 0], ['46%', '34%', 0.1], ['64%', '42%', 0.2], ['40%', '30%', 0.3]];
  return (
    <SkGroup style={{ padding: 8 }}>
      <View style={{ paddingHorizontal: 4, paddingBottom: 8 }}>
        <SkLine h={16} style={{ marginBottom: 8 }}><Skel w={84} h={9} r={4} d={0.1} /></SkLine>
        <Skel h={40} r={8} d={0.2} />
      </View>
      <View style={{ gap: 8 }}>
        {rows.map(([a, b, d], i) => (
          <View key={i} style={s.bm}>
            <Skel w={32} h={32} r={8} d={d} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <SkLine h={19}><Skel w={a} h={10} r={5} d={d + 0.1} /></SkLine>
              <SkLine h={14}><Skel w={b} h={7} r={4} d={d + 0.2} /></SkLine>
            </View>
            <View style={s.iconBtn}><Skel w={16} h={16} r={4} d={d + 0.3} /></View>
          </View>
        ))}
      </View>
    </SkGroup>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: '#eef0f3',
  },
  title: { color: '#14181f', fontSize: 17, fontFamily: fonts.extrabold },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },


  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  label: { fontSize: 10, fontFamily: fonts.bold, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 2 },
  totalBadge: { fontSize: 10, fontFamily: fonts.bold, color: '#a21caf', backgroundColor: '#faf5ff', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  skeleton: { height: 56, borderRadius: 12, backgroundColor: '#f3f4f6' },
  muted: { fontSize: 12, color: '#9ca3af', fontFamily: fonts.regular },
  retry: { fontSize: 12, fontFamily: fonts.bold, color: '#a855f7' },
  prop: { borderRadius: 12, borderWidth: 1, borderColor: '#f3f4f6', overflow: 'hidden' },
  propHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#f9fafb' },
  propId: { fontSize: 12, fontFamily: fonts.bold, color: '#a21caf' },
  small: { fontSize: 10, color: '#9ca3af', fontFamily: fonts.regular },
  propBody: { paddingHorizontal: 12, paddingVertical: 12, gap: 4, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#f3f4f6' },
  propValue: { color: '#4b5563', fontFamily: fonts.semibold },
  fileBadge: { fontSize: 10, fontFamily: fonts.bold, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  fileYes: { backgroundColor: '#f0fdf4', color: '#16a34a' },
  fileNo: { backgroundColor: '#f3f4f6', color: '#9ca3af' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 },
  pageBtn: { fontSize: 12, fontFamily: fonts.semibold, color: '#6b7280' },

  count: { fontSize: 12, fontFamily: fonts.bold, color: '#6b7380', marginBottom: 8 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e6e9ee', backgroundColor: '#fff' },
  searchInput: { flex: 1, height: 38, fontSize: 14, color: '#111827', fontFamily: fonts.regular, paddingVertical: 0 },
  emptyIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#eef3fb', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#14181f' },
  bm: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#f1f3f6', backgroundColor: '#fff' },
  bmIcon: { width: 32, height: 32, borderRadius: 8, backgroundColor: '#eef3fb', alignItems: 'center', justifyContent: 'center' },
  bmLabel: { fontSize: 14, fontFamily: fonts.semibold, color: '#14181f' },
  bmSub: { fontSize: 10, color: '#9aa1ab', fontFamily: fonts.regular },
  bmMuted: { fontSize: 12, color: '#9aa1ab', fontFamily: fonts.regular },
  iconBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
