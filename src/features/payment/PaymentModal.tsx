import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { X } from 'lucide-react-native';
import { usePresence, useSheetSwipe } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { api, ApiError, authApi } from '@/lib/api';
import { onPaymentConfirmed, savePendingPayment, verifyPayment, type PaymentProof } from '@/lib/pendingPayment';
import { loadMobile } from '@/lib/storage';
import { BASIC_EXTRA, FREE_FEATURES, isPlanActive, PLANS, PRO_EXTRA, type Plan } from '@/lib/plans';
import { useAuth } from '@/auth/AuthContext';
import type { PlanPick } from '@/lib/events';
import { analytics } from '@/lib/analytics';
import { RazorpayCheckout, type RazorpayOptions } from './RazorpayCheckout';

// plotmitrafront PaymentModal.jsx + ProPlanCard.jsx; look: PlotMitra Prototype v2 (design1) — a bottom sheet

// design pmRise: 0.36 s rise; closing slides down in 0.25 s
const PRESENCE = { outDuration: 250, inEasing: Easing.bezier(0.2, 0.8, 0.2, 1), outEasing: Easing.bezier(0.4, 0, 1, 1) };
const RANK: Record<Plan['name'], number> = { Free: 0, Basic: 1, Pro: 2 };

type Order = { key_id: string; amount: number; currency: string; order_id: string };
const UNCONFIRMED_MSG = "Your payment was received but we couldn't confirm it yet. Tap Try again.";

// Analytics only (nothing else changes), as the web app (DesktopPaymentModal): plans opened, plan picked, Pay, the result.
// The app has no offer screen, so `offer` is always false.
const cycleOf = (p: Plan | null | undefined) => (p && PLANS.yearly.some((y) => y.id === p.id) ? 'yearly' : 'monthly');
const planData = (p: Plan | null | undefined) => ({ plan: p?.name ?? null, cycle: cycleOf(p), price: p?.priceLabel ?? null });
const trackPay = (type: string, name: string, data: object) => analytics.trackEvent(type, 'payment', name, data);

// Plan card wording, as the web app (plotmitrafront DesktopPaymentModal.jsx)
// Shown on the Free card only, under "Try free · 5 times each": paid features a free account can try, 5 times in
// total each (the server counts them): what the backend gives a free account (user's choice, 2026-12-24)
const FREE_TRIES = ['Owner details', 'Historical satellite images', 'Slope and elevation', 'Restrictions and advantages check', 'Property reports and downloads'];
const FREE_TRY_COUNT = 5;
// Each card's headline, and the line over what the picked plan adds
const HEADLINE: Record<Plan['name'], string> = { Free: 'Explore the map', Basic: 'Check the basics before you visit', Pro: 'Know everything before you buy land' };
const ADDS: Record<Plan['name'], string> = { Free: '', Basic: 'Free features, plus these plot basics:', Pro: 'All Basic features, plus the full plot check:' };

const rupees = (label: string | undefined) => Number(String(label ?? '').replace(/[^\d]/g, '')) || 0;
/** ₹ with Indian digit grouping: 1598 → "₹1,598" (not relying on Intl, which Hermes may lack) */
const fmtRupees = (v: number) => {
  const d = String(Math.round(v));
  return `₹${d.length <= 3 ? d : `${d.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${d.slice(-3)}`}`;
};
/** Yearly plans: { month: "₹666", save: "₹1,598" } against twelve monthly payments; null for the others (web yearlyValue) */
function yearlyValue(plan: Plan) {
  const year = rupees(plan.priceLabel);
  const month = rupees(PLANS.monthly.find((p) => p.name === plan.name)?.priceLabel);
  if (!year || !month || !PLANS.yearly.some((p) => p.id === plan.id)) return null;
  const save = month * 12 - year;
  return { month: fmtRupees(year / 12), save: save > 0 ? fmtRupees(save) : null };
}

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
  // Always Pro on open, even from a Basic feature's Upgrade (user's choice, 2026-12-23: Pro is the default everywhere)
  const pickOf = (c: 'monthly' | 'yearly') => proOf(c);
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

  // Analytics: the plans screen opened
  useEffect(() => {
    if (visible) trackPay('plans_open', 'Plans opened', { current_plan: active ? user?.plan_name ?? 'Free' : 'Free', offer: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Shown in this order: Pro, Basic, Free. The user's plan and those below it can't be picked (design: RANK)
  const ORDER = { Pro: 0, Basic: 1, Free: 2 } as const;
  const myRank = active && (user?.plan_name === 'Basic' || user?.plan_name === 'Pro') ? RANK[user.plan_name] : 0;
  const plans = [...PLANS[cycle]].sort((a, b) => ORDER[a.name] - ORDER[b.name]).map((p) =>
    RANK[p.name] <= myRank ? { ...p, disabled: true } : p);

  const pay = async () => {
    const plan = selected;
    if (!plan || plan.disabled) return;
    trackPay('payment_start', `Pay ${plan.name}`, { ...planData(plan), offer: false });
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
      trackPay('payment_result', 'Payment failed', { ...planData(plan), result: 'failed', error: e instanceof Error ? e.message || null : null });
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
      // Confirmed later in the background (app start / return): still a success (app only; the web has no such path)
      trackPay('payment_result', 'Payment success', { ...planData(unconfirmed.plan), result: 'success' });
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
      if (res.ok) { trackPay('payment_result', 'Payment success', { ...planData(plan), result: 'success' }); return confirmed(plan); }
      if (!res.retryable) {
        trackPay('payment_result', 'Payment failed', { ...planData(plan), result: 'failed', error: 'verification refused' });
        setUnconfirmed(null);
        setError('Payment verification failed. Contact support.');
        return;
      }
      // The Razorpay webhook may have started the plan on the server already
      const me = await authApi.me().catch(() => null);
      if (me && plan && me.plan_name === plan.name && isPlanActive(me) && me.expires_at !== expiryBefore) {
        trackPay('payment_result', 'Payment success', { ...planData(plan), result: 'success' });
        return confirmed(plan);
      }
      // Session ended during the retries (logged out): nothing to show; the saved proof is sent after the next login
      if (!loggedIn.current) return;
      trackPay('payment_result', 'Payment unconfirmed', { ...planData(plan), result: 'unconfirmed' });
      setUnconfirmed({ proof, plan });
      setError(UNCONFIRMED_MSG);
    } finally {
      setLoading(false);
    }
  };

  const onResult: Parameters<typeof RazorpayCheckout>[0]['onResult'] = async (r) => {
    setCheckout(null);
    if (!r.ok) {
      trackPay('payment_result', r.cancelled ? 'Payment cancelled' : 'Payment failed',
        { ...planData(selected), result: r.cancelled ? 'cancelled' : 'failed', ...(r.cancelled ? {} : { error: r.error || null }) });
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
  // ✕ and a swipe down: also while a payment waits (its proof is saved and sent again later)
  const closeNow = unconfirmed && !loading ? onClose : close;
  const showActive = (active && user?.plan_name === 'Pro') || success;
  const shownPlan = bought?.name ?? user?.plan_name;
  // After paying, the saved date belongs to the old plan until the server sends the new one
  const shownExpiry = !bought || (active && user?.plan_name === bought.name) ? user?.expires_at : null;
  const activeFeatures = PLANS.monthly.find((p) => p.name === (shownPlan === 'Basic' ? 'Basic' : 'Pro'))?.features ?? [];

  // Bottom sheet: rises from below, slides down on close; swipe down closes, up fills the screen
  const insets = useSafeAreaInsets();
  const { mounted, anim } = usePresence(visible, 360, PRESENCE);
  const { height: windowH } = useWindowDimensions();
  const sw = useSheetSwipe({ enabled: !loading, active: visible, onClose: closeNow, fullHeight: windowH });
  const [sheetH, setSheetH] = useState(0);
  const rise = anim.interpolate({ inputRange: [0, 1], outputRange: [sw.full ? windowH : sheetH || 900, 0] });
  const title = active || success ? 'Your Plan' : 'Choose Your Plan';
  const sub = active || success ? 'Your subscription is active' : 'Unlock the full power of PlotMitra';

  return (
    <>
      <Modal visible={mounted && !checkout} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
        <View style={s.root}>
          <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, { opacity: anim }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
          </Animated.View>
          {/* Outer: moves (rise, the finger's pull; native driver). Inner: the sheet, sized by a swipe (JS driver) */}
          <Animated.View pointerEvents="box-none" style={[s.slot, { transform: [{ translateY: Animated.add(rise, sw.drag) }] }]}>
          <Animated.View accessibilityViewIsModal accessibilityLabel={title} {...sw.panHandlers}
            onLayout={(e) => { if (sw.sizing || sw.full) return; setSheetH(e.nativeEvent.layout.height); sw.setHeight(e.nativeEvent.layout.height); }}
            style={[s.sheet, sw.sizeStyle({ radius: 20, padTop: 10, topInset: insets.top })]}>
            <View style={s.handleWrap}><View style={s.handle} /></View>
            {/* Header: red crown tile, title over the line under it, round ✕ */}
            <View style={s.header}>
              <View style={s.crownBox}><CrownIcon color="#fff" size={20} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.title}>{title}</Text>
                <Text style={s.sub}>{sub}</Text>
              </View>
              <Pressable onPress={closeNow} hitSlop={8} accessibilityLabel="Close"
                style={({ pressed }) => [s.close, pressed && { backgroundColor: '#e6e9ee' }]}>
                <X size={14} color="#4a5260" strokeWidth={2.4} />
              </Pressable>
            </View>

            {showActive ? (
              <>
                <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={s.body}>
                  <View style={s.activeBox}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.activeName}>{shownPlan} Plan</Text>
                      {!!shownExpiry && (
                        <Text style={s.activeUntil}>
                          Active until {new Date(shownExpiry).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                        </Text>
                      )}
                    </View>
                    <Text style={s.activeBadge}>Active</Text>
                  </View>
                  <View style={{ gap: 8 }}>
                    {activeFeatures.map((f) => <Feature key={f} text={f} color="#004aad" />)}
                  </View>
                </ScrollView>
                <View style={[s.footer, { paddingBottom: 16 + insets.bottom }]}>
                  <Pressable onPress={onClose} style={({ pressed }) => [s.bigBtn, pressed && { opacity: 0.9 }]}>
                    <Text style={s.bigBtnText}>Continue Using PlotMitra</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={[s.body, { gap: 10 }]}>
                  <View style={s.cycle}>
                    {(['monthly', 'yearly'] as const).map((c) => (
                      <Pressable key={c} onPress={() => {
                        setCycle(c); setSelected(proOf(c));
                        if (c !== cycle) { const next = proOf(c); trackPay('plan_select', `${next?.name} ${c}`, planData(next)); }
                      }} accessibilityState={{ selected: cycle === c }}
                        style={[s.cycleBtn, cycle === c && s.cycleOn]}>
                        <Text style={[s.cycleText, cycle === c && { color: '#004aad' }]}>{c === 'monthly' ? 'Monthly' : 'Yearly · Save 17%'}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {plans.map((p) => (
                    <PlanCard key={p.id} plan={p} selected={selected?.id === p.id && !p.disabled}
                      current={p.name === 'Free' ? myRank === 0 : active && user?.plan_name === p.name} onSelect={(sel) => { setSelected(sel); if (sel.id !== selected?.id) trackPay('plan_select', `${sel.name} ${cycleOf(sel)}`, planData(sel)); }} />
                  ))}
                  {!!error && <Text style={s.error}>{error}</Text>}
                  {success && <Text style={s.success}>🎉 Payment successful! Welcome to {selected?.name}!</Text>}
                </ScrollView>

                {(unconfirmed && !success) || (selected && !selected.disabled && !success) ? (
                  <View style={[s.footer, { paddingBottom: 16 + insets.bottom }]}>
                    {unconfirmed && !success ? (
                      <Pressable onPress={() => confirm(unconfirmed.proof, unconfirmed.plan)} disabled={loading}
                        style={({ pressed }) => [s.bigBtn, loading && { opacity: 0.6 }, pressed && { opacity: 0.9 }]}>
                        <Text style={s.bigBtnText}>{loading ? 'Confirming payment...' : 'Try again'}</Text>
                      </Pressable>
                    ) : (
                      <Pressable onPress={pay} disabled={loading}
                        style={({ pressed }) => [s.bigBtn, { backgroundColor: selected!.color }, loading && { opacity: 0.6 }, pressed && { opacity: 0.9 }]}>
                        {/* Design: the plan's colour (Pro red, Basic blue); "Pay ₹7,990 + GST · Pro Plan" */}
                        <Text style={s.bigBtnText}>{loading ? 'Processing...' : `Pay ${selected!.priceLabel} + GST · ${selected!.name} Plan`}</Text>
                      </Pressable>
                    )}
                  </View>
                ) : <View style={{ height: insets.bottom }} />}
              </>
            )}
          </Animated.View>
          </Animated.View>
        </View>
      </Modal>
      <RazorpayCheckout options={checkout} onResult={onResult}
        summary={selected ? { title: `${selected.name} Plan`, amount: `${selected.priceLabel} + GST` } : undefined} />
    </>
  );
}

/** design check: a 14 tick in the plan's colour, then the text (13/18) */
function Feature({ text, color }: { text: string; color: string }) {
  return (
    <View style={s.featRow}>
      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" style={{ marginTop: 2 }}>
        <Path d="m5 12.5 4.5 4.5L19 7.5" />
      </Svg>
      <Text style={s.feat}>{text}</Text>
    </View>
  );
}

/**
 * Plan card (design1): radio, name with a "Current plan" / "Recommended" tag, price with "for 365 days + GST";
 * the headline, the price a month and yearly saving; then one line ("All Basic features, plus 9 more"), or for the
 * picked plan everything it adds, ticked. Wording as the web app (plotmitrafront DesktopPaymentModal.jsx PlanCard).
 */
function PlanCard({ plan, selected, current, onSelect }: { plan: Plan; selected: boolean; current: boolean; onSelect: (p: Plan) => void }) {
  const isFree = plan.name === 'Free';
  const extra = plan.name === 'Pro' ? PRO_EXTRA : plan.name === 'Basic' ? BASIC_EXTRA : FREE_FEATURES;
  const value = yearlyValue(plan);
  const tag = current ? 'Current plan' : plan.recommended && !plan.disabled ? 'Recommended' : '';
  const open = selected || (isFree && current);
  const plus = selected ? ADDS[plan.name]
    : isFree ? (current ? '' : `${FREE_FEATURES.length} features, plus ${FREE_TRIES.length} free tries`)
    : `${plan.name === 'Pro' ? 'All Basic features' : 'Free features'}, plus ${extra.length} more`;
  return (
    <Pressable onPress={() => !plan.disabled && onSelect(plan)} disabled={plan.disabled}
      accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: !!plan.disabled }}
      style={[s.plan, { borderColor: selected ? plan.color : '#e6e9ee', backgroundColor: selected ? plan.bgColor : '#fff' }]}>
      <View style={s.planTop}>
        <View style={[s.radio, { borderColor: selected ? plan.color : '#c3c8d0', backgroundColor: selected ? plan.color : '#fff' }]}>
          <View style={s.radioDot} />
        </View>
        <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 3 }}>
          <Text style={s.planName}>{plan.name}</Text>
          {!!tag && (
            <Text style={[s.tag, current ? { color: '#4a5260', backgroundColor: '#e6e9ee' } : { color: '#fff', backgroundColor: plan.color }]}>{tag}</Text>
          )}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[s.price, { color: plan.disabled ? '#4a5260' : plan.color }]}>{plan.priceLabel}</Text>
          <Text style={s.note}>{isFree ? 'forever' : `for ${plan.period} + GST`}</Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-start' }}>
        <Text style={s.headline}>{HEADLINE[plan.name]}</Text>
        {!!value && (
          <View style={s.valueRow}>
            {!!value.save && <Text style={s.saveTag}>Save {value.save} a year</Text>}
            <Text style={s.perMonth}>just {value.month} a month</Text>
          </View>
        )}
      </View>
      {(!!plus || open) && (
        <View style={{ gap: 6 }}>
          {!!plus && <Text style={s.plus}>{plus}</Text>}
          {open && extra.map((f) => <Feature key={f} text={f} color={plan.color} />)}
          {open && isFree && <FreeTries />}
        </View>
      )}
    </Pressable>
  );
}

/** Free card: what a free account can try, under one heading (lighter than the ticks: they are tries, not features) */
function FreeTries() {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.plus}>Try free · {FREE_TRY_COUNT} times each</Text>
      {FREE_TRIES.map((t) => (
        <View key={t} style={s.featRow}>
          <View style={s.tryDot} />
          <Text style={s.tryText}>{t}</Text>
        </View>
      ))}
    </View>
  );
}

/** Crown drawing (design), white in the header tile */
function CrownIcon({ color, size = 24 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" />
      <Path d="M5 21h14" />
    </Svg>
  );
}

// PlotMitra Prototype v2 (design1) payment sheet
const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(20,24,31,0.5)' },
  // Fills the screen and holds the sheet at its foot (its percent heights are of this)
  slot: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%', backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, overflow: 'hidden',
    boxShadow: '0px -14px 34px rgba(20,24,40,0.3)',
  },
  handleWrap: { alignItems: 'center' },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#d5d9e0' },
  // Crown tile 36 (radius 10), title 17 ExtraBold over a 12 line, ✕ 32
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 },
  crownBox: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#e3262d', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontFamily: fonts.extrabold, color: '#14181f' },
  sub: { fontSize: 12, fontFamily: fonts.regular, color: '#4a5260' },
  close: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f3f6', alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#eef0f3' },
  // "Pro Plan / Active until …" and a green Active pill, on light blue
  activeBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, padding: 12, backgroundColor: '#eef3fb' },
  activeName: { fontSize: 15, fontFamily: fonts.extrabold, color: '#14181f' },
  activeUntil: { fontSize: 12, fontFamily: fonts.regular, color: '#4a5260' },
  activeBadge: { fontSize: 12, fontFamily: fonts.bold, color: '#15803d', backgroundColor: '#e9f8ee', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  featRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  feat: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: fonts.regular, color: '#14181f' },
  bigBtn: { borderRadius: 12, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: '#004aad' },
  bigBtnText: { fontSize: 15, fontFamily: fonts.bold, color: '#fff' },
  // Monthly / Yearly: 40 tall, radius 9, in a light blue bar (radius 12, 4 inside)
  cycle: { flexDirection: 'row', backgroundColor: '#eef3fb', borderRadius: 12, padding: 4 },
  cycleBtn: { flex: 1, height: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  cycleOn: { backgroundColor: '#fff' },
  cycleText: { fontSize: 13, fontFamily: fonts.bold, color: '#4a5260' },
  plan: { borderWidth: 2, borderRadius: 12, padding: 12, gap: 10 },
  planTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff' },
  planName: { fontSize: 16, fontFamily: fonts.extrabold, color: '#14181f' },
  tag: { fontSize: 11, fontFamily: fonts.bold, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  price: { fontSize: 18, fontFamily: fonts.extrabold },
  note: { fontSize: 12, fontFamily: fonts.regular, color: '#4a5260' },
  plus: { fontSize: 13, lineHeight: 18, fontFamily: fonts.bold, color: '#4a5260' },
  // Web app's plan card: headline, then "Save ₹598 a year" (green pill) and "just ₹249 a month"
  headline: { fontSize: 13, lineHeight: 18, fontFamily: fonts.bold, color: '#14181f' },
  valueRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  saveTag: { marginTop: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, overflow: 'hidden', fontSize: 12, fontFamily: fonts.extrabold, color: '#15803d', backgroundColor: '#e9f8ee' },
  perMonth: { marginTop: 6, fontSize: 12, fontFamily: fonts.regular, color: '#4a5260' },
  // Free card's tries: a 5 grey dot, then the text (13/19)
  tryDot: { width: 5, height: 5, borderRadius: 3, marginTop: 7, marginLeft: 4, marginRight: 5, backgroundColor: '#9aa1ab' },
  tryText: { flex: 1, fontSize: 13, lineHeight: 19, fontFamily: fonts.regular, color: '#4a5260' },
  error: { backgroundColor: '#fef2f2', color: '#dc2626', fontSize: 12, padding: 12, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontFamily: fonts.regular },
  success: { backgroundColor: '#f0fdf4', color: '#16a34a', fontSize: 14, padding: 12, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontFamily: fonts.semibold },
});
