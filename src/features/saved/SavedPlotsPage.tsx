import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bookmark as BookmarkIcon, Check, ChevronLeft, Pencil, Search, Trash2 } from 'lucide-react-native';
import { C, usePresence, useBackClose } from '@/components/ui';
import { SkGroup, SkLine, Skel } from '@/components/Skeleton';
import { useAuth } from '@/auth/AuthContext';
import { fetchBookmarks, removeBookmark, renameBookmark, type Bookmark } from '@/lib/bookmarks';
import { events } from '@/lib/events';
import { fonts } from '@/lib/fonts';
import { LoginGate } from '@/features/insights/LandInsightsSheet';

/**
 * Full-screen Saved plots page (plotmitrafront SavedPlotsPage.jsx), replacing the "My Bookmarks" sheet.
 * Opened from Account → Saved plots and from the map's bookmark button. Search, rename and delete;
 * tapping a plot flies to it.
 */

/** Same auto-name addBookmark gives a plot ("Gut 260, Pirangut"); a label that differs from it was set by the user */
const autoLabel = (b: Bookmark) => {
  const village = b.village_en || b.village || 'Unknown';
  return b.gut ? `Gut ${b.gut}, ${village}` : village;
};
/** Older web bookmarks were named "Gut 260 · Pirangut" */
const autoLabelOld = (b: Bookmark) => autoLabel(b).replace(', ', ' · ');

/** "18 Dec", only when the server sends a date */
const savedDate = (b: Bookmark) => {
  if (!b.created_at) return null;
  const d = new Date(b.created_at);
  return isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export function SavedPlotsPage({ visible, onBack, onSelect }: {
  visible: boolean; onBack: () => void; onSelect: (b: Bookmark) => void;
}) {
  const insets = useSafeAreaInsets();
  const { isLoggedIn } = useAuth();
  const { mounted, anim } = usePresence(visible);
  useBackClose(visible, onBack);

  const [list, setList] = useState<Bookmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [renaming, setRenaming] = useState(false);
  // Plots being removed: their bin turns into a spinner and the row dims until the server answers
  const [removing, setRemoving] = useState<ReadonlySet<number>>(() => new Set());

  // Fresh from the server every time the page opens; the page's state is reset in the same render
  const [was, setWas] = useState<{ visible: boolean; isLoggedIn: boolean } | null>(null);
  if (!was || visible !== was.visible || isLoggedIn !== was.isLoggedIn) {
    setWas({ visible, isLoggedIn });
    if (visible) { setLoading(isLoggedIn); setQuery(''); setEditingId(null); }
  }
  useEffect(() => {
    if (!visible || !isLoggedIn) return;
    let alive = true;
    fetchBookmarks().then((l) => { if (alive) { setList([...l]); setLoading(false); } });
    return () => { alive = false; };
  }, [visible, isLoggedIn]);

  const remove = async (id: number) => {
    if (removing.has(id)) return;
    setRemoving((r) => new Set(r).add(id));
    try { setList([...(await removeBookmark(id))]); } finally {
      setRemoving((r) => { const n = new Set(r); n.delete(id); return n; });
    }
  };
  const startRename = (b: Bookmark) => { setEditingId(b.id); setEditName(b.label); };
  const confirmRename = async (id: number) => {
    if (renaming) return;
    setRenaming(true);
    try { setList([...(await renameBookmark(id, editName))]); } finally {
      setRenaming(false); setEditingId(null); setEditName('');
    }
  };

  if (!mounted) return null;

  const q = query.trim().toLowerCase();
  const filtered = q
    ? list.filter((b) => [b.label, b.village, b.village_en, b.gut, b.taluka, b.district].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
    : list;
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });

  let body;
  if (!isLoggedIn) {
    body = (
      <View style={s.card}>
        <LoginGate text="Please login to save and view your plots"
          items={['Save plots for quick access', 'Fly back to saved locations', 'Access them anytime']}
          onLogin={() => { onBack(); events.openLogin.emit(); }} />
      </View>
    );
  } else if (loading) {
    body = <ListSkel />;
  } else if (list.length === 0) {
    body = (
      <View style={s.empty}>
        <Text style={s.emptyTitle}>No saved plots yet</Text>
        <Text style={s.emptyText}>Tap a plot on the map and use Save to add it here.</Text>
      </View>
    );
  } else if (filtered.length === 0) {
    body = <Text style={s.noMatch}>No plots match &quot;{query}&quot;</Text>;
  } else {
    body = (
      <View style={{ gap: 10 }}>
        {filtered.map((b) => {
          const editing = editingId === b.id;
          const busy = removing.has(b.id);
          const village = b.village_en || b.village;
          const place = [b.taluka_en || b.taluka, b.district_en || b.district].filter(Boolean).join(', ');
          const customName = b.label && b.label !== autoLabel(b) && b.label !== autoLabelOld(b) ? b.label : null;
          const date = savedDate(b);
          return (
            <Pressable key={b.id} onPress={() => onSelect(b)} disabled={editing || busy}
              style={({ pressed }) => [s.row, pressed && { borderColor: '#cfdcf0', backgroundColor: '#f8fbff' }, busy && { opacity: 0.5 }]}>
              <View style={s.rowIcon}><BookmarkIcon size={20} color={C.blue} strokeWidth={2.2} /></View>

              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={s.titleRow}>
                  <Text style={s.rowTitle} numberOfLines={1}>{b.gut ? `Gut ${b.gut}` : 'Plot'}{village ? ` · ${village}` : ''}</Text>
                  {!!date && <Text style={s.date}>{date}</Text>}
                </View>
                {!!place && <Text style={s.place} numberOfLines={1}>{place}</Text>}
                {editing ? (
                  <TextInput value={editName} onChangeText={setEditName} autoFocus selectTextOnFocus
                    onSubmitEditing={() => confirmRename(b.id)} returnKeyType="done" editable={!renaming}
                    style={s.renameInput} placeholder="Plot name" placeholderTextColor="#9aa1ab" />
                ) : !!customName && (
                  <Text style={s.custom} numberOfLines={1}>{customName}</Text>
                )}
              </View>

              <View style={s.actions}>
                {editing ? (
                  <Pressable onPress={() => confirmRename(b.id)} disabled={renaming} hitSlop={6} style={s.iconBtn} accessibilityLabel="Save name">
                    {renaming ? <ActivityIndicator size="small" color={C.green} /> : <Check size={16} color={C.green} strokeWidth={2.4} />}
                  </Pressable>
                ) : (
                  <Pressable onPress={() => startRename(b)} disabled={busy} hitSlop={6} style={s.iconBtn} accessibilityLabel="Rename">
                    <Pencil size={15} color={C.faint} strokeWidth={2.2} />
                  </Pressable>
                )}
                <Pressable onPress={() => remove(b.id)} disabled={busy} hitSlop={6} style={s.iconBtn}
                  accessibilityLabel={busy ? 'Deleting' : 'Delete'}>
                  {busy ? <ActivityIndicator size="small" color={C.red} /> : <Trash2 size={15} color={C.red} strokeWidth={2.2} />}
                </Pressable>
              </View>
            </Pressable>
          );
        })}
      </View>
    );
  }

  return (
    <Animated.View style={[s.page, { opacity: anim, transform: [{ translateY }] }]}>
      <ScrollView keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }}>
        <View style={s.head}>
          <Pressable onPress={onBack} style={s.back} accessibilityLabel="Back"><ChevronLeft size={16} color={C.dark} strokeWidth={2.2} /></Pressable>
          <Text style={s.title} numberOfLines={1}>Saved plots</Text>
          {isLoggedIn && !loading && <Text style={s.count}>{list.length} {list.length === 1 ? 'plot' : 'plots'}</Text>}
        </View>

        {isLoggedIn && (
          <View style={s.search}>
            <Search size={16} color={C.faint} strokeWidth={2.2} />
            <TextInput value={query} onChangeText={setQuery} placeholder="Search gut no. or name" placeholderTextColor={C.faint}
              style={s.searchInput} autoCorrect={false} returnKeyType="search" />
          </View>
        )}

        {body}
      </ScrollView>
    </Animated.View>
  );
}

/** The list while it loads: 4 rows sized like the real ones */
function ListSkel() {
  const rows: [string, string, number][] = [['62%', '40%', 0], ['50%', '34%', 0.1], ['68%', '44%', 0.2], ['44%', '30%', 0.3]];
  return (
    <SkGroup style={{ gap: 10 }}>
      {rows.map(([a, b, d], i) => (
        <View key={i} style={s.row}>
          <Skel w={44} h={44} r={12} d={d} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <SkLine h={19}><Skel w={a} h={10} r={5} d={d + 0.1} /></SkLine>
            <SkLine h={16}><Skel w={b} h={8} r={4} d={d + 0.2} /></SkLine>
          </View>
        </View>
      ))}
    </SkGroup>
  );
}

const s = StyleSheet.create({
  // Above the Account page (56), which opens it
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.page, zIndex: 57, elevation: 25 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  count: { fontSize: 12, fontFamily: fonts.semibold, color: C.faint },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, marginBottom: 12,
    borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff',
  },
  searchInput: { flex: 1, height: 44, fontSize: 14, color: C.dark, fontFamily: fonts.regular, paddingVertical: 0 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 14 },
  empty: { paddingVertical: 40, alignItems: 'center' },
  emptyTitle: { fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  emptyText: { marginTop: 4, fontSize: 12, color: C.faint, fontFamily: fonts.regular, textAlign: 'center' },
  noMatch: { paddingVertical: 40, textAlign: 'center', fontSize: 13, color: C.faint, fontFamily: fonts.regular },
  row: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12,
    backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 14,
  },
  rowIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#eaf0fa', alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  rowTitle: { flex: 1, minWidth: 0, fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  date: { marginTop: 2, fontSize: 11, color: C.faint, fontFamily: fonts.regular },
  place: { marginTop: 2, fontSize: 12, color: C.muted, fontFamily: fonts.regular },
  custom: { marginTop: 2, fontSize: 12, fontFamily: fonts.semibold, color: C.blue },
  renameInput: {
    marginTop: 6, height: 32, paddingHorizontal: 8, paddingVertical: 0, borderRadius: 8, borderWidth: 1, borderColor: C.blue,
    fontSize: 12, color: C.dark, fontFamily: fonts.regular,
  },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  iconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
