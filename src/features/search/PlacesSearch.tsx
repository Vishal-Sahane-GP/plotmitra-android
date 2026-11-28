import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Menu, MapPin, Search, X } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import type { PlaceSelection } from '@/lib/types';
import { useLiveZoom } from '@/map/MapContext';

const API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';
const EXCLUDE_STATES = ['Gujarat', 'Madhya Pradesh', 'Chhattisgarh', 'Telangana', 'Andhra Pradesh', 'Karnataka', 'Goa'];
// Bias results to Maharashtra (same bounds as the web app)
const MH_CENTER = '18.85,76.75';
const MH_RADIUS = 450000;

type Prediction = { place_id: string; structured_formatting: { main_text: string; secondary_text?: string } };

/** "18.5204, 73.8567" → [lng, lat] when it's inside India-ish ranges */
function parseCoords(q: string): [number, number] | null {
  const m = q.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  let a = parseFloat(m[1]); let b = parseFloat(m[2]);
  if (a > 60 && b < 40) [a, b] = [b, a];   // typed lng,lat
  return a >= 5 && a <= 40 && b >= 65 && b <= 100 ? [b, a] : null;
}

export function GoogleIcon({ size = 12 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
      <Path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <Path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
      <Path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </Svg>
  );
}

/** Own component so only this badge re-renders while the map zooms */
function ZoomBadge() {
  const zoom = useLiveZoom();
  return <Text style={s.zoom}>z{zoom.toFixed(1)}</Text>;
}

export function PlacesSearch({ onSelect, onMenu }: {
  onSelect: (p: PlaceSelection) => void; onMenu: () => void;
}) {
  const [query, setQuery] = useState('');
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [selected, setSelected] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqId = useRef(0);
  const input = useRef<TextInputInstance>(null);

  useEffect(() => () => { if (debounce.current) clearTimeout(debounce.current); }, []);

  const fetchPredictions = async (q: string) => {
    const id = ++reqId.current;
    setLoading(true); setError(null);
    try {
      const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(q)}`
        + `&components=country:in&location=${MH_CENTER}&radius=${MH_RADIUS}&key=${API_KEY}`;
      const data = await (await fetch(url)).json();
      if (id !== reqId.current) return;
      if (data.status === 'ZERO_RESULTS') { setPredictions([]); return; }
      if (data.status !== 'OK') {
        setPredictions([]);
        setError(data.status === 'REQUEST_DENIED' ? 'Places API not enabled' : `Error: ${data.status}`);
        return;
      }
      setPredictions((data.predictions as (Prediction & { description: string })[])
        .filter((p) => p.description.includes('Maharashtra') || !EXCLUDE_STATES.some((s) => p.description.includes(s))));
    } catch {
      if (id === reqId.current) setError('Network error');
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  };

  const change = (v: string) => {
    setQuery(v); setSelected(false); setError(null);
    if (debounce.current) clearTimeout(debounce.current);
    if (v.trim().length < 3 || parseCoords(v)) { setPredictions([]); return; }
    debounce.current = setTimeout(() => fetchPredictions(v.trim()), 280);
  };

  const pick = async (p: Prediction) => {
    Keyboard.dismiss();
    const name = p.structured_formatting.main_text;
    setQuery(name); setPredictions([]); setSelected(true);
    try {
      const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${p.place_id}&fields=geometry,name&key=${API_KEY}`;
      const data = await (await fetch(url)).json();
      const g = data.result?.geometry;
      if (!g?.location) return;
      const vp = g.viewport;
      onSelect({
        name: data.result.name || name,
        center: [g.location.lng, g.location.lat],
        bounds: vp ? [[vp.southwest.lng, vp.southwest.lat], [vp.northeast.lng, vp.northeast.lat]] : null,
        properties: { taluka: '', district: p.structured_formatting.secondary_text?.split(',')[0]?.trim() || '' },
      });
    } catch { /* ignore */ }
  };

  const submit = () => {
    const c = parseCoords(query);
    if (c) { Keyboard.dismiss(); setSelected(true); onSelect({ name: 'Location', center: c, isCoordinate: true }); return; }
    if (predictions.length === 1) pick(predictions[0]);
  };

  const clear = () => { setQuery(''); setPredictions([]); setError(null); input.current?.focus(); };
  const coords = parseCoords(query);
  const empty = focused && !selected && !loading && !error && !coords && query.trim().length >= 3 && predictions.length === 0;
  const showDrop = focused && !selected && (predictions.length > 0 || empty || !!error || !!coords);

  return (
    <View>
      <View style={s.bar}>
        <Pressable onPress={onMenu} hitSlop={8} style={s.menu} accessibilityLabel="Account">
          {loading ? <ActivityIndicator size="small" color="#3B82F6" /> : <Menu size={18} color="#6b7280" />}
        </Pressable>
        <TextInput
          ref={input}
          value={query}
          onChangeText={change}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={submit}
          placeholder="Search Maharashtra..."
          placeholderTextColor="#9ca3af"
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={s.input}
        />
        {!!query && (
          <Pressable onPress={clear} hitSlop={8} style={s.clear}><X size={12} color="#6b7280" strokeWidth={2.5} /></Pressable>
        )}
        <ZoomBadge />
      </View>

      {showDrop && (
        <View style={s.drop}>
          {coords && (
            <Pressable onPress={submit} style={s.item}>
              <View style={s.pinBox}><MapPin size={17} color="#10b981" /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.main}>Go to coordinates</Text>
                <Text style={s.sub}>{coords[1].toFixed(6)}, {coords[0].toFixed(6)}</Text>
              </View>
            </Pressable>
          )}
          {predictions.length > 0 && (
            <>
              <Text style={s.count}>{predictions.length} place{predictions.length !== 1 ? 's' : ''} in Maharashtra</Text>
              <ScrollView style={{ maxHeight: 320 }} keyboardShouldPersistTaps="handled">
                {predictions.map((p, i) => (
                  <Pressable key={p.place_id} onPress={() => pick(p)} style={[s.item, i > 0 && s.itemSep]}>
                    <View style={s.pinBox}><MapPin size={17} color="#9CA3AF" /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.main} numberOfLines={1}>{p.structured_formatting.main_text}</Text>
                      {!!p.structured_formatting.secondary_text && (
                        <Text style={s.sub} numberOfLines={1}>{p.structured_formatting.secondary_text}</Text>
                      )}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
              <View style={s.footer}><GoogleIcon /><Text style={s.footerText}>Powered by Google · Maharashtra</Text></View>
            </>
          )}
          {empty && (
            <View style={s.state}>
              <Search size={20} color="#9CA3AF" />
              <Text style={s.stateTitle}>No results found</Text>
              <Text style={s.sub}>Try a city, area, or landmark in Maharashtra</Text>
            </View>
          )}
          {!!error && (
            <View style={s.state}>
              <Text style={[s.stateTitle, { color: '#dc2626' }]}>{error}</Text>
              <Text style={s.sub}>Check the Google Places API key</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    height: 48, backgroundColor: '#fff', borderRadius: 16, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, gap: 10, elevation: 6, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)',
  },
  menu: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, fontSize: 16, color: '#374151', fontFamily: fonts.regular, paddingVertical: 0 },
  clear: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#e5e7eb', alignItems: 'center', justifyContent: 'center' },
  zoom: { fontSize: 10, fontFamily: 'monospace', fontWeight: '700', color: '#a855f7', backgroundColor: '#faf5ff', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  drop: { marginTop: 8, backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden', elevation: 10 },
  count: { paddingHorizontal: 16, paddingVertical: 10, fontSize: 11, fontFamily: fonts.semibold, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 0.5 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  itemSep: { borderTopWidth: 1, borderTopColor: '#f9fafb' },
  pinBox: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#f3f4f6', alignItems: 'center', justifyContent: 'center' },
  main: { fontSize: 14, fontFamily: fonts.semibold, color: '#111827' },
  sub: { fontSize: 12, color: '#9ca3af', fontFamily: fonts.regular, marginTop: 2 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, backgroundColor: '#f9fafb' },
  footerText: { fontSize: 11, color: '#9ca3af', fontFamily: fonts.semibold },
  state: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 24, gap: 4 },
  stateTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#374151', marginTop: 6 },
});

