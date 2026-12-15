import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Crown } from 'lucide-react-native';
import { fonts } from '@/lib/fonts';
import { api, ApiError, authApi } from '@/lib/api';
import { onPaymentConfirmed, savePendingPayment, verifyPayment, type PaymentProof } from '@/lib/pendingPayment';
import { loadMobile } from '@/lib/storage';
import { isPlanActive, PLANS, type Plan } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import type { PlanPick } from '@/lib/events';
import { RazorpayCheckout, type RazorpayOptions } from './RazorpayCheckout';

// plotmitrafront PaymentModal.jsx + ProPlanCard.jsx

type Order = { key_id: string; amount: number; currency: string; order_id: string };
const UNCONFIRMED_MSG = "Your payment was received but we couldn't confirm it yet. Tap Try again.";

export function PaymentModal({ visible, initialPlan = 'pro', onClose, onPaid }: {
  visible: boolean;
  /** Plan selected on open: 'basic' from a Basic feature's Upgrade (owners, rates, Elevation, Satellite history) */
  initialPlan?: PlanPick;
  onClose: () => void;
  /** Payment confirmed: the map shows "🎉 Payment successful! Welcome to …!" */
  onPaid?: (planName: string) => void;
}) {
  const { user, isLoggedIn, refreshUser } = useAuth();
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('yearly');
  // Pro is listed first and picked by default (monthly and yearly); the user can still pick another
  const proOf = (c: 'monthly' | 'yearly') => PLANS[c].find((p) => p.isPro) ?? null;
  // Basic when asked for (and not already the user's plan), else Pro
  const pickOf = (c: 'monthly' | 'yearly') =>
    (initialPlan === 'basic' && user?.plan_name !== 'Basic' ? PLANS[c].find((p) => p.name === 'Basic') : null) ?? proOf(c);
  const [selected, setSelected] = useState<Plan | null>(() => pickOf('yearly'));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  // Plan just paid for: shown until (and even if never) the refreshed profile arrives
  const [bought, setBought] = useState<Plan | null>(null);
  const [checkout, setCheckout] = useState<RazorpayOptions | null>(null);
  // Paid, but the backend has not confirmed it yet (after the automatic retries): shows "Try again"
  // (kept when the screen is closed and opened again, so the user is not offered to pay a second time)
  const [unconfirmed, setUnconfirmed] = useState<{ proof: PaymentProof; plan: Plan | null } | null>(null);
  const active = isPlanActive(user);
  // Logout: the waiting payment belonged to that login, so the next user doesn't see its "Try again".
  // The saved proof stays on the phone: sending it later still starts the plan for the user who paid.
  const loggedIn = useRef(isLoggedIn);
  useEffect(() => { loggedIn.current = isLoggedIn; }, [isLoggedIn]);

  // State reset when `isLoggedIn` / `visible` change is done while rendering (React's "adjust state
  // when a prop changes" pattern), not in effects; same order as before: logout first, then open.
  const [prevLoggedIn, setPrevLoggedIn] = useState(isLoggedIn);
  const [prevVisible, setPrevVisible] = useState(visible);
  if (isLoggedIn !== prevLoggedIn) {
    setPrevLoggedIn(isLoggedIn);
    if (!isLoggedIn) { setUnconfirmed(null); setError(null); }
  }
  // Opened: fresh screen (a waiting payment keeps its "Try again" message)
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) { setSelected(pickOf(cycle)); setError(unconfirmed ? UNCONFIRMED_MSG : null); setSuccess(false); setBought(null); setLoading(false); }
  }

  // Shown in this order: Pro, Basic, Free
  const ORDER = { Pro: 0, Basic: 1, Free: 2 } as const;
  const plans = [...PLANS[cycle]].sort((a, b) => ORDER[a.name] - ORDER[b.name]).map((p) =>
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

  const confirmed = (plan: Plan | null) => {
    setUnconfirmed(null);
    setBought(plan);
    setSuccess(true);
    refreshUser();
    if (plan) onPaid?.(plan.name);
    // Design: Basic closes straight to the map (with the message); Pro shows "Your Plan"
    if (plan?.name === 'Basic') onClose();
  };

  // The background retry (app start / return) confirmed the waiting payment: drop "Try again".
  // Not while this screen is sending it itself (`loading`): confirm() handles that answer.
  useEffect(() => {
    if (!unconfirmed || loading) return;
    return onPaymentConfirmed((orderId) => {
      if (orderId !== unconfirmed.proof.razorpay_order_id) return;
      setError(null);
      confirmed(unconfirmed.plan);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unconfirmed, loading]);

  /** Sends the payment proof (with automatic retries); if it still fails, checks whether the plan is on anyway */
  const confirm = async (proof: PaymentProof, plan: Plan | null) => {
    setLoading(true); setError(null);
    const expiryBefore = user?.expires_at ?? null;
    try {
      const res = await verifyPayment(proof);
      if (res.ok) return confirmed(plan);
      if (!res.retryable) {
        setUnconfirmed(null);
        setError('Payment verification failed. Contact support.');
        return;
      }
      // The Razorpay webhook may have started the plan on the server already
      const me = await authApi.me().catch(() => null);
      if (me && plan && me.plan_name === plan.name && isPlanActive(me) && me.expires_at !== expiryBefore) return confirmed(plan);
      // Session ended during the retries (logged out): nothing to show; the saved proof is sent after the next login
      if (!loggedIn.current) return;
      setUnconfirmed({ proof, plan });
      setError(UNCONFIRMED_MSG);
    } finally {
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
    // Kept on the phone until the backend confirms it, so it is sent again even if the app is closed
    await savePendingPayment(r.data);
    await confirm(r.data, selected);
  };

  // Backdrop tap / Android back: not while paying, nor while a payment waits for confirmation
  const close = () => { if ((!loading && !unconfirmed) || success) onClose(); };
  const showActive = (active && user?.plan_name === 'Pro') || success;
  const shownPlan = bought?.name ?? user?.plan_name;
  // After paying, the saved date belongs to the old plan until the server sends the new one
  const shownExpiry = !bought || (active && user?.plan_name === bought.name) ? user?.expires_at : null;
  const activeFeatures = PLANS.monthly.find((p) => p.name === (shownPlan === 'Basic' ? 'Basic' : 'Pro'))?.features ?? [];

  return (
    <>
      <Modal visible={visible && !checkout} transparent animationType="fade" onRequestClose={close}>
        <View style={s.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <View style={s.card}>
            {/* Header */}
            <View style={s.header}>
              <SwingingCrown />
              <Text style={s.title}>{active || success ? 'Your Plan' : 'Choose Your Plan'}</Text>
              <Text style={s.sub}>{active || success ? 'Your subscription is active' : 'Unlock the full power of PlotMitra'}</Text>
            </View>

            {showActive ? (
              <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
                <View style={s.activeBox}>
                  <Text style={{ fontSize: 24, marginBottom: 4 }}>{shownPlan === 'Basic' ? '⚡' : '👑'}</Text>
                  <Text style={s.activeName}>{shownPlan} Plan</Text>
                  {!!shownExpiry && (
                    <Text style={s.activeUntil}>
                      Active until {new Date(shownExpiry).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </Text>
                  )}
                  <View style={s.activeBadge}><View style={s.activeDot} /><Text style={s.activeBadgeText}>Active</Text></View>
                </View>
                <View style={{ gap: 8 }}>
                  {activeFeatures.map((f) => (
                    <View key={f} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={s.featTick}>✓</Text><Text style={s.feat}>{f}</Text>
                    </View>
                  ))}
                </View>
                {/* Solid navy, like the Pay button (user's choice, 2026-12-11; was purple → pink) */}
                <Pressable onPress={onClose} style={s.bigBtn}>
                  <Text style={s.bigBtnText}>Continue Using PlotMitra</Text>
                </Pressable>
              </ScrollView>
            ) : (
              <>
                <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
                  <View style={s.cycle}>
                    {(['monthly', 'yearly'] as const).map((c) => (
                      <Pressable key={c} onPress={() => { setCycle(c); setSelected(proOf(c)); }} style={[s.cycleBtn, cycle === c && s.cycleOn]}>
                        <Text style={[s.cycleText, cycle === c && { color: '#111827' }]}>{c === 'monthly' ? 'Monthly' : 'Yearly'}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {plans.map((p) => <PlanCard key={p.id} plan={p} selected={selected?.id === p.id} yearly={cycle === 'yearly'} onSelect={setSelected} />)}
                </ScrollView>

                {!!error && <Text style={s.error}>{error}</Text>}
                {success && <Text style={s.success}>🎉 Payment successful! Welcome to {selected?.name}!</Text>}

                <View style={{ paddingHorizontal: 16, paddingBottom: 20 }}>
                  {unconfirmed && !success ? (
                    <Pressable onPress={() => confirm(unconfirmed.proof, unconfirmed.plan)} disabled={loading} style={({ pressed }) => [s.payBtn, loading && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.97 }] }]}>
                      <Text style={s.payText}>{loading ? 'Confirming payment...' : 'Try again'}</Text>
                    </Pressable>
                  ) : selected && !selected.disabled && !success && (
                    <Pressable onPress={pay} disabled={loading} style={({ pressed }) => [s.payBtn, loading && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.97 }] }]}>
                      {/* Solid navy for every plan (user's choice, 2026-12-11; was the plan's gradient) */}
                      <Text style={s.payText}>{loading ? 'Processing...' : `Pay ${selected.priceLabel} · ${selected.name} Plan`}</Text>
                    </Pressable>
                  )}
                  {/* While unconfirmed: an explicit Close still works (the proof is saved and sent again later) */}
                  <Pressable onPress={unconfirmed && !loading ? onClose : close} style={{ paddingVertical: 8 }}>
                    <Text style={s.later}>{success || unconfirmed ? 'Close' : 'Maybe later'}</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
      <RazorpayCheckout options={checkout} onResult={onResult} />
    </>
  );
}

/** Plan row (web: plan card / ProPlanCard) */
function PlanCard({ plan, selected, yearly, onSelect }: { plan: Plan; selected: boolean; yearly: boolean; onSelect: (p: Plan) => void }) {
  return (
    <Pressable onPress={() => !plan.disabled && onSelect(plan)}
      style={({ pressed }) => [s.plan, {
        borderColor: selected ? plan.color : '#e6e9ee',
        backgroundColor: selected ? plan.bgColor : '#f5f6f8',
        opacity: plan.disabled ? 0.6 : 1,
      }, plan.recommended && { marginTop: 6 }, pressed && !plan.disabled && { transform: [{ scale: 0.98 }] }]}>
      {plan.isPro && <Text style={s.proBadge}>PRO</Text>}
      {plan.recommended && (
        <View style={[s.reco, { backgroundColor: plan.color }]}>
          <Text style={s.recoText}>RECOMMENDED</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={[s.radio, { borderColor: selected ? plan.color : '#d1d5db', backgroundColor: selected ? plan.color : '#fff' }]}>
            {selected && <View style={s.radioDot} />}
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={s.planName}>{plan.name}</Text>
              {plan.disabled && <Text style={s.current}>CURRENT</Text>}
            </View>
            <Text style={s.featLine}>{plan.features.join(' · ')}</Text>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
          <Text style={[s.price, { color: plan.disabled ? '#9ca3af' : plan.color }]}>
            {plan.priceLabel}{!!plan.priceLabel1 && <Text style={s.priceNote}>{plan.priceLabel1}</Text>}
          </Text>
          <Text style={s.period}>/{plan.period}</Text>
          {yearly && plan.name !== 'Free' && <Text style={s.off}>17% OFF</Text>}
        </View>
      </View>
    </Pressable>
  );
}

/** White crown in a red rounded square, rocking 0 → -10° → 10° → 0 every 2s */
function SwingingCrown() {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 2000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={s.crownBox}>
      <Animated.View style={{ transform: [{ rotate: v.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: ['0deg', '-10deg', '10deg', '0deg'] }) }] }}>
        <Crown size={24} color="#fff" strokeWidth={2.2} />
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: '#fff', borderRadius: 24, maxHeight: '90%', overflow: 'hidden', elevation: 20 },
  // Navy header with the Premium red crown (navy, user's choice, 2026-12-11; was near-black / #dc2626)
  header: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 20, paddingBottom: 18, overflow: 'hidden', backgroundColor: '#0a2e66' },
  crownBox: { width: 48, height: 48, borderRadius: 14, backgroundColor: '#e81515', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontFamily: fonts.bold, color: '#fff', marginTop: 12 },
  sub: { fontSize: 12, color: '#cfdcf0', fontFamily: fonts.regular, marginTop: 4 },
  activeBox: { borderRadius: 16, padding: 16, alignItems: 'center', backgroundColor: 'rgba(227,38,45,0.06)', borderWidth: 1, borderColor: 'rgba(227,38,45,0.2)' },
  activeName: { fontSize: 18, fontFamily: fonts.bold, color: '#1f2937' },
  activeUntil: { fontSize: 12, color: '#9ca3af', marginTop: 4, fontFamily: fonts.regular },
  activeBadge: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f0fdf4', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999 },
  activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#22c55e' },
  activeBadgeText: { fontSize: 12, fontFamily: fonts.bold, color: '#16a34a' },
  featTick: { fontSize: 12, fontFamily: fonts.bold, color: '#22c55e' },
  feat: { fontSize: 12, color: '#4b5563', fontFamily: fonts.regular },
  bigBtn: { overflow: 'hidden', borderRadius: 16, paddingVertical: 12, alignItems: 'center', backgroundColor: '#0a2e66' },
  bigBtnText: { fontSize: 14, fontFamily: fonts.bold, color: '#fff' },
  cycle: { flexDirection: 'row', backgroundColor: '#f3f4f6', borderRadius: 16, padding: 4, marginBottom: 4 },
  cycleBtn: { flex: 1, paddingVertical: 8, borderRadius: 12, alignItems: 'center' },
  cycleOn: { backgroundColor: '#fff', elevation: 2, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
  cycleText: { fontSize: 14, fontFamily: fonts.semibold, color: '#6b7280' },
  plan: { borderWidth: 1, borderRadius: 16, padding: 16 },
  proBadge: { position: 'absolute', top: 8, right: 8, fontSize: 9, fontFamily: fonts.bold, color: '#ea580c', backgroundColor: '#fff7ed', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  reco: { position: 'absolute', top: -10, left: 16, borderRadius: 999, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 2, zIndex: 2 },
  recoText: { fontSize: 10, fontFamily: fonts.bold, color: '#fff', letterSpacing: 0.3 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff' },
  planName: { fontSize: 14, fontFamily: fonts.bold, color: '#1f2937' },
  current: { fontSize: 9, fontFamily: fonts.bold, color: '#6b7280', letterSpacing: 0.3 },
  featLine: { fontSize: 10, color: '#6b7280', lineHeight: 15, marginTop: 4, fontFamily: fonts.regular },
  price: { fontSize: 18, fontFamily: fonts.bold },
  priceNote: { fontSize: 8, color: '#1f2937', fontFamily: fonts.regular },
  period: { fontSize: 10, color: '#9ca3af', fontFamily: fonts.regular },
  off: { marginTop: 4, fontSize: 9, fontFamily: fonts.bold, color: '#16a34a', backgroundColor: '#f0fdf4', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  error: { marginHorizontal: 16, marginBottom: 12, backgroundColor: '#fef2f2', color: '#dc2626', fontSize: 12, padding: 12, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontFamily: fonts.regular },
  success: { marginHorizontal: 16, marginBottom: 12, backgroundColor: '#f0fdf4', color: '#16a34a', fontSize: 14, padding: 12, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontFamily: fonts.semibold },
  payBtn: { overflow: 'hidden', borderRadius: 16, paddingVertical: 16, alignItems: 'center', marginBottom: 8, elevation: 6, backgroundColor: '#0a2e66' },
  payText: { fontSize: 16, fontFamily: fonts.bold, color: '#fff' },
  later: { fontSize: 14, color: '#9ca3af', textAlign: 'center', fontFamily: fonts.regular },
});
