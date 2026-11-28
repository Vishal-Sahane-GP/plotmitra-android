import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { Send } from 'lucide-react-native';
import { Button, C, Handle, Sheet, SheetHeader } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { events } from '@/lib/events';
import { getValidAccessToken } from '@/lib/api';
import { isPro } from '@/lib/plans';
import type { Parcel } from '@/lib/types';
import { useAuth } from '@/auth/AuthContext';
import { gatherParcelContext } from './chatContext';

const CHAT_URL = 'https://plotmitra.geopulsea.com/api/api/chat';
const SUGGESTIONS = ['Ready Reckoner Rate', 'Affected layers', 'Owner info', 'Area'];
type Msg = { from: 'user' | 'bot'; text: string };

export function ChatSheet({ visible, onClose, parcel }: { visible: boolean; onClose: () => void; parcel: Parcel | null }) {
  return (
    <Sheet visible={visible} onClose={onClose} height="62%" zIndex={60} backdrop={false}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Handle />
        <SheetHeader title="Land Assistant" onClose={onClose} />
        <Chat parcel={parcel} onClose={onClose} />
      </KeyboardAvoidingView>
    </Sheet>
  );
}

function Chat({ parcel, onClose }: { parcel: Parcel | null; onClose: () => void }) {
  const { isLoggedIn, user } = useAuth();
  const pro = isPro(user);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const ctxPromise = useRef<Promise<unknown> | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const place = parcel ? `${parcel.gut ? `Gut ${parcel.gut} · ` : ''}${parcel.villageEn || parcel.village || 'Selected parcel'}` : null;

  useEffect(() => {
    if (isLoggedIn && pro && messages.length === 0) {
      setMessages([{ from: 'bot', text: parcel
        ? `Hi! I can see you've selected ${place}. Ask me about its rate, owner, affected zones, or area.`
        : "Hi! Tap any parcel on the map and I'll tell you its rate, owner, affected zones, and area." }]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn, pro]);

  useEffect(() => {
    ctxPromise.current = parcel && pro ? gatherParcelContext(parcel).catch(() => null) : null;
  }, [parcel?.gut, parcel?.village, parcel?.coordinates?.lat, parcel?.coordinates?.lng, pro]);

  const send = async (text?: string) => {
    const q = (text ?? input).trim();
    if (!q || typing) return;
    const history = messages.map((m) => ({ role: m.from === 'user' ? 'user' : 'bot', text: m.text }));
    setMessages((p) => [...p, { from: 'user', text: q }]);
    setInput(''); setTyping(true);
    const context = ctxPromise.current ? await ctxPromise.current : null;
    let reply: string;
    try {
      const token = await getValidAccessToken();
      const res = await fetch(CHAT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ question: q, context, history }),
      });
      if (!res.ok) {
        reply = res.status === 403 ? 'The Land Assistant is available on the Pro plan.'
          : res.status === 401 ? 'Please log in again to continue.'
            : res.status === 502 ? 'The assistant is busy right now. Please try again in a moment.'
              : 'Sorry, something went wrong. Please try again.';
      } else {
        reply = (await res.json()).reply || 'No response.';
      }
    } catch {
      reply = 'Network error. Please check your connection and try again.';
    }
    setMessages((p) => [...p, { from: 'bot', text: reply }]);
    setTyping(false);
  };

  if (!isLoggedIn || !pro) {
    return (
      <ScrollView contentContainerStyle={s.gate}>
        <View style={s.crown}><Text style={{ fontSize: 30 }}>👑</Text></View>
        <Text style={s.gateTitle}>Unlock the Land Assistant</Text>
        <Text style={s.gateText}>
          {isLoggedIn ? 'Upgrade to Pro to chat about any parcel’s data.' : 'Login and upgrade to Pro to chat about any parcel’s data.'}
        </Text>
        {['Ask about ready reckoner rates', 'Check affected zones instantly', 'Get owner & area answers'].map((t) => (
          <Text key={t} style={s.tick}>✓  {t}</Text>
        ))}
        <Button label={isLoggedIn ? 'Upgrade to Pro 👑' : 'Login to Continue'} color={C.purple} style={{ paddingHorizontal: 24, marginTop: 4 }}
          onPress={() => { onClose(); (isLoggedIn ? events.openPayment : events.openLogin).emit(); }} />
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
        <View style={[s.chip, parcel ? s.chipOn : s.chipOff]}>
          <View style={[s.chipDot, { backgroundColor: parcel ? C.purple : '#fb923c' }]} />
          <Text style={[s.chipText, { color: parcel ? '#7e22ce' : '#c2410c' }]} numberOfLines={1}>
            {place ?? 'No parcel selected — tap one on the map'}
          </Text>
        </View>
      </View>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 10 }}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
        {messages.map((m, i) => (
          <View key={i} style={[s.bubble, m.from === 'user' ? s.user : s.bot]}>
            <Text style={[s.msg, m.from === 'user' && { color: '#fff' }]}>{m.text}</Text>
          </View>
        ))}
        {typing && <View style={[s.bubble, s.bot]}><Text style={s.msg}>• • •</Text></View>}
      </ScrollView>
      <View style={s.suggest}>
        {SUGGESTIONS.map((t) => (
          <Pressable key={t} onPress={() => send(t)} disabled={typing} style={[s.sugg, typing && { opacity: 0.5 }]}>
            <Text style={s.suggText}>{t}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.inputRow}>
        <TextInput value={input} onChangeText={setInput} onSubmitEditing={() => send()} returnKeyType="send"
          placeholder={parcel ? 'Ask about this parcel…' : 'Ask me anything…'} placeholderTextColor="#9ca3af" style={s.input} />
        <Pressable onPress={() => send()} disabled={typing || !input.trim()}
          style={[s.send, (typing || !input.trim()) && { opacity: 0.5 }]} accessibilityLabel="Send">
          <Send size={16} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  gate: { alignItems: 'center', gap: 8, padding: 24 },
  crown: { width: 64, height: 64, borderRadius: 16, backgroundColor: '#fefce8', alignItems: 'center', justifyContent: 'center' },
  gateTitle: { fontSize: 14, fontFamily: fonts.semibold, color: '#334155' },
  gateText: { fontSize: 12, color: '#94a3b8', textAlign: 'center', fontFamily: fonts.regular },
  tick: { fontSize: 12, color: '#4b5563', fontFamily: fonts.regular },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  chipOn: { backgroundColor: '#faf5ff', borderColor: '#f3e8ff' },
  chipOff: { backgroundColor: '#fff7ed', borderColor: '#ffedd5' },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { flex: 1, fontSize: 12, fontFamily: fonts.semibold },
  bubble: { maxWidth: '85%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  user: { alignSelf: 'flex-end', backgroundColor: C.purple, borderBottomRightRadius: 4 },
  bot: { alignSelf: 'flex-start', backgroundColor: '#f3f4f6', borderBottomLeftRadius: 4 },
  msg: { fontSize: 13, lineHeight: 18, color: '#1f2937', fontFamily: fonts.regular },
  suggest: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingBottom: 8 },
  sugg: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#e5e7eb', backgroundColor: '#fff' },
  suggText: { fontSize: 11.5, color: '#4b5563', fontFamily: fonts.regular },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#f3f4f6' },
  input: { flex: 1, height: 40, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, borderColor: '#e5e7eb', fontSize: 14, color: C.dark, fontFamily: fonts.regular },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.purple, alignItems: 'center', justifyContent: 'center' },
});
