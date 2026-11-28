import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { Button } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { api, ApiError } from '@/lib/api';
import { loadMobile } from '@/lib/storage';
import { isPlanActive, PLANS, type Plan } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import { RazorpayCheckout, type RazorpayOptions } from './RazorpayCheckout';

type Order = { key_id: string; amount: number; currency: string; order_id: string };

export function PaymentModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { user, refreshUser } = useAuth();
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('yearly');
  const [selected, setSelected] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [checkout, setCheckout] = useState<RazorpayOptions | null>(null);
  const active = isPlanActive(user);

  useEffect(() => { if (visible) { setSelected(null); setError(null); setSuccess(false); setLoading(false); } }, [visible]);

  const plans = PLANS[cycle].map((p) =>
    p.name === 'Free' || (user?.plan_name === 'Basic' && p.name === 'Basic') ? { ...p, disabled: true } : p);

  const pay = async () => {
    const plan = selected;
    if (!plan || plan.disabled) return;
    setLoading(true); setError(null);
    try {
      const order = await api<Order>('/payments/create-order', {
        body: { plan_id: plan.plan_id, purpose: plan.purpose, remark: plan.remark },
      });
      setCheckout({
        key: order.key_id,
        amount: order.amount * 100,
        currency: order.currency,
        order_id: order.order_id,
        name: 'PlotMitra',
        description: `${plan.name} Plan`,
        theme: { color: plan.color },
        prefill: { contact: (await loadMobile()) || '' },
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Order creation failed');
      setLoading(false);
    }
  };

  const onResult: Parameters<typeof RazorpayCheckout>[0]['onResult'] = async (r) => {
    setCheckout(null);
    if (!r.ok) {
      setLoading(false);
      if (!r.cancelled) setError(r.error || 'Payment failed. Please try again.');
      return;
    }
    try {
      await api('/payments/verify-payment', { body: r.data });
      setSuccess(true);
      refreshUser();
    } catch {
      setError('Payment verification failed. Contact support.');
    } finally {
      setLoading(false);
    }
  };

  const close = () => { if (!loading || success) onClose(); };

  return (
    <>
      <Modal visible={visible && !checkout} transparent animationType="fade" onRequestClose={close}>
        <View style={s.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <View style={s.card}>
            <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Text style={{ fontSize: 36 }}>👑</Text>
                <Text style={s.title}>{active ? 'Your Plan' : 'Choose Your Plan'}</Text>
                <Text style={s.sub}>{active ? 'Your subscription is active' : 'Unlock the full power of PlotMitra'}</Text>
              </View>

              {active && user && (
                <View style={s.activeBox}>
                  <Text style={s.activeName}>{user.plan_name === 'Basic' ? '⚡' : '👑'} {user.plan_name} Plan</Text>
                  {user.expires_at && (
                    <Text style={s.activeUntil}>
                      Active until {new Date(user.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </Text>
                  )}
                  {(PLANS.yearly.find((p) => p.name === user.plan_name)?.features ?? []).map((f) => (
                    <Text key={f} style={s.feat}>✓  {f}</Text>
                  ))}
                </View>
              )}

              {(!active || user?.plan_name === 'Basic') && (
                <>
                  <View style={s.cycle}>
                    {(['monthly', 'yearly'] as const).map((c) => (
                      <Pressable key={c} onPress={() => { setCycle(c); setSelected(null); }} style={[s.cycleBtn, cycle === c && s.cycleOn]}>
                        <Text style={[s.cycleText, cycle === c && { color: '#7e22ce' }]}>{c === 'monthly' ? 'Monthly' : 'Yearly'}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {plans.map((p) => {
                    const on = selected?.id === p.id;
                    return (
                      <Pressable key={p.id} onPress={() => !p.disabled && setSelected(p)}
                        style={[s.plan, { borderColor: on ? p.color : '#e5e7eb' }, p.disabled && { opacity: 0.55 }]}>
                        {p.recommended && <Text style={[s.reco, { backgroundColor: p.color }]}>RECOMMENDED</Text>}
                        <View style={s.planTop}>
                          <View style={[s.radio, { borderColor: on ? p.color : '#d1d5db' }]}>
                            {on && <Check size={12} color={p.color} strokeWidth={3} />}
                          </View>
                          <Text style={{ fontSize: 16 }}>{p.emoji}</Text>
                          <Text style={s.planName}>{p.name}</Text>
                          {p.disabled && p.name !== 'Free' && <Text style={s.current}>Current</Text>}
                          <View style={{ flex: 1 }} />
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={[s.price, { color: p.color }]}>{p.priceLabel}</Text>
                            <Text style={s.period}>{p.priceLabel1 ? `${p.priceLabel1} ` : ''}/{p.period}</Text>
                          </View>
                        </View>
                        <Text style={s.featLine}>{p.features.join(' · ')}</Text>
                      </Pressable>
                    );
                  })}
                </>
              )}

              {!!error && <Text style={s.error}>{error}</Text>}
              {success && <Text style={s.success}>🎉 Payment successful! Welcome to {selected?.name}!</Text>}
              {selected && !selected.disabled && !success && (
                <Button label={loading ? 'Processing...' : `Pay ${selected.priceLabel} · ${selected.name} Plan`} loading={loading}
                  color={selected.color} onPress={pay} />
              )}
              <Pressable onPress={close} style={{ alignSelf: 'center', padding: 6 }}>
                <Text style={s.later}>{success ? 'Close' : 'Maybe later'}</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
      <RazorpayCheckout options={checkout} onResult={onResult} />
    </>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: '#fff', borderRadius: 24, maxHeight: '90%', overflow: 'hidden' },
  title: { fontSize: 20, fontFamily: fonts.extrabold, color: '#111827' },
  sub: { fontSize: 13, color: '#6b7280', fontFamily: fonts.regular },
  activeBox: { borderRadius: 16, padding: 14, backgroundColor: 'rgba(168,85,247,0.06)', borderWidth: 1, borderColor: 'rgba(168,85,247,0.2)', gap: 4 },
  activeName: { fontSize: 15, fontFamily: fonts.bold, color: '#7e22ce' },
  activeUntil: { fontSize: 12, color: '#6b7280', marginBottom: 4, fontFamily: fonts.regular },
  feat: { fontSize: 12, color: '#4b5563', fontFamily: fonts.regular },
  cycle: { flexDirection: 'row', backgroundColor: '#f3f4f6', borderRadius: 12, padding: 4 },
  cycleBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  cycleOn: { backgroundColor: '#fff', elevation: 2 },
  cycleText: { fontSize: 13, fontFamily: fonts.bold, color: '#6b7280' },
  plan: { borderWidth: 2, borderRadius: 16, padding: 14, gap: 6 },
  reco: { position: 'absolute', top: -9, right: 12, color: '#fff', fontSize: 9, fontFamily: fonts.bold, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  planTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  planName: { fontSize: 14, fontFamily: fonts.bold, color: '#1f2937' },
  current: { fontSize: 9, fontFamily: fonts.bold, color: '#6b7280', backgroundColor: '#f3f4f6', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  price: { fontSize: 18, fontFamily: fonts.extrabold },
  period: { fontSize: 10, color: '#6b7280', fontFamily: fonts.regular },
  featLine: { fontSize: 10.5, color: '#6b7280', lineHeight: 15, fontFamily: fonts.regular },
  error: { fontSize: 13, color: '#dc2626', textAlign: 'center', fontFamily: fonts.semibold },
  success: { fontSize: 14, color: '#16a34a', textAlign: 'center', fontFamily: fonts.bold },
  later: { fontSize: 13, color: '#6b7280', fontFamily: fonts.semibold },
});

