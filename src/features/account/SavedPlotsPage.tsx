import { useEffect, useState } from 'react';
import { Animated, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bookmark, Check, ChevronLeft, Pencil, Search, Trash2 } from 'lucide-react-native';
import { C, usePresence, useBackClose } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { fetchBookmarks, removeBookmark, renameBookmark, type Bookmark as BM } from '@/lib/bookmarks';

const autoLabel = (b: BM) => {
  const v = b.village_en || b.village || 'Unknown';
  return b.gut ? `Gut ${b.gut} · ${v}` : v;
};
const savedDate = (b: BM & Record<string, any>) => {
  const raw = b.created_at || b.createdAt || b.saved_at || b.created;
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export function SavedPlotsPage({ visible, onBack, onSelect }: { visible: boolean; onBack: () => void; onSelect: (b: BM) => void }) {
  const insets = useSafeAreaInsets();
  const { mounted, anim } = usePresence(visible);
  useBackClose(visible, onBack);
  const [list, setList] = useState<BM[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState('');

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setLoading(true); setQ(''); setEditing(null);
    fetchBookmarks().then((l) => { if (alive) { setList([...l]); setLoading(false); } });
    return () => { alive = false; };
  }, [visible]);

  if (!mounted) return null;
  const query = q.trim().toLowerCase();
  const filtered = query
    ? list.filter((b) => [b.label, b.village, b.village_en, b.gut, b.taluka, b.district].filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(query)))
    : list;
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });

  const confirm = async (id: number) => {
    setList([...(await renameBookmark(id, name))]);
    setEditing(null); setName('');
  };

  return (
    <Animated.View style={[s.page, { paddingTop: insets.top + 12, opacity: anim, transform: [{ translateY }] }]}>
      <View style={s.head}>
        <Pressable onPress={onBack} style={s.back} accessibilityLabel="Back"><ChevronLeft size={16} color={C.dark} /></Pressable>
        <Text style={s.title}>Saved plots</Text>
        {!loading && <Text style={s.count}>{list.length} {list.length === 1 ? 'plot' : 'plots'}</Text>}
      </View>
      <View style={s.searchWrap}>
        <Search size={16} color={C.faint} style={s.searchIcon} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search gut no. or name" placeholderTextColor={C.faint} style={s.search} />
      </View>

      {loading ? <Text style={s.state}>Loading saved plots…</Text> : list.length === 0 ? (
        <View style={{ paddingVertical: 40, alignItems: 'center' }}>
          <Text style={s.emptyTitle}>No saved plots yet</Text>
          <Text style={s.emptyText}>Tap a plot on the map and use Save to add it here.</Text>
        </View>
      ) : filtered.length === 0 ? <Text style={s.state}>No plots match "{q}"</Text> : (
        <FlatList
          data={filtered}
          keyExtractor={(b) => String(b.id)}
          contentContainerStyle={{ gap: 10, paddingBottom: insets.bottom + 24 }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item: b }) => {
            const isEditing = editing === b.id;
            const village = b.village_en || b.village;
            const place = [b.taluka_en || b.taluka, b.district_en || b.district].filter(Boolean).join(', ');
            const custom = b.label && b.label !== autoLabel(b) ? b.label : null;
            const date = savedDate(b);
            return (
              <Pressable onPress={() => !isEditing && onSelect(b)} style={s.card}>
                <View style={s.icon}><Bookmark size={20} color={C.blue} /></View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Text style={s.name} numberOfLines={1}>{b.gut ? `Gut ${b.gut}` : 'Plot'}{village ? ` · ${village}` : ''}</Text>
                    {date && <Text style={s.date}>{date}</Text>}
                  </View>
                  {!!place && <Text style={s.place} numberOfLines={1}>{place}</Text>}
                  {isEditing ? (
                    <TextInput value={name} onChangeText={setName} autoFocus onSubmitEditing={() => confirm(b.id)} style={s.rename} />
                  ) : custom ? <Text style={s.custom} numberOfLines={1}>{custom}</Text> : null}
                </View>
                <View style={s.actions}>
                  {isEditing ? (
                    <Pressable onPress={() => confirm(b.id)} style={s.iconBtn} accessibilityLabel="Save name"><Check size={16} color={C.green} /></Pressable>
                  ) : (
                    <Pressable onPress={() => { setEditing(b.id); setName(b.label); }} style={s.iconBtn} accessibilityLabel="Rename">
                      <Pencil size={15} color={C.faint} />
                    </Pressable>
                  )}
                  <Pressable onPress={async () => setList([...(await removeBookmark(b.id))])} style={s.iconBtn} accessibilityLabel="Delete">
                    <Trash2 size={15} color={C.red} />
                  </Pressable>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.page, paddingHorizontal: 16, zIndex: 57, elevation: 26 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.chip, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 20, fontFamily: fonts.extrabold, color: C.dark },
  count: { fontSize: 12, fontFamily: fonts.semibold, color: C.faint },
  searchWrap: { marginBottom: 12, justifyContent: 'center' },
  searchIcon: { position: 'absolute', left: 12, zIndex: 1 },
  search: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff', paddingLeft: 36, paddingRight: 12, fontSize: 14, color: C.dark, fontFamily: fonts.regular },
  state: { paddingVertical: 40, textAlign: 'center', fontSize: 13, color: C.faint, fontFamily: fonts.regular },
  emptyTitle: { fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  emptyText: { fontSize: 12, color: C.faint, marginTop: 4, fontFamily: fonts.regular },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12 },
  icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#eaf0fa', alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: 14, fontFamily: fonts.bold, color: C.dark },
  date: { fontSize: 11, color: C.faint, marginTop: 2, fontFamily: fonts.regular },
  place: { fontSize: 12, color: C.muted, marginTop: 2, fontFamily: fonts.regular },
  custom: { fontSize: 12, fontFamily: fonts.semibold, color: C.blue, marginTop: 2 },
  rename: { marginTop: 6, height: 34, borderRadius: 8, borderWidth: 1, borderColor: C.blue, paddingHorizontal: 8, fontSize: 12, color: C.dark },
  actions: { flexDirection: 'row', marginTop: 6 },
  iconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
