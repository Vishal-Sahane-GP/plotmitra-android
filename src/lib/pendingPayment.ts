import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, ApiError } from './api';

/**
 * Razorpay payment proof the backend has not confirmed yet.
 *
 * After Razorpay takes the money the app must send this to /payments/verify-payment. If that call
 * fails (network, server error) the proof is kept on the phone and sent again: in the payment
 * screen (automatic retries + "Try again") and on the next app start / return to the app.
 * Sending it twice is safe: the backend locks the payment row and starts the plan only once.
 * (The Razorpay webhook also starts the plan on the server, independently of the app.)
 */
export type PaymentProof = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
export type VerifyResult = { ok: true } | { ok: false; retryable: boolean };

const KEY = 'pm_pending_payment';
const RETRY_WAITS_MS = [2000, 4000];

export const savePendingPayment = (p: PaymentProof) => AsyncStorage.setItem(KEY, JSON.stringify(p)).catch(() => {});
const clearPendingPayment = () => AsyncStorage.removeItem(KEY).catch(() => {});

/**
 * Worth sending again: network error, server error, 401 (session ended: kept for the next login)
 * and 429 (too many requests). 400 (bad signature) / 404 (unknown order) are final.
 */
const isRetryable = (e: unknown) =>
  !(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.status === 401 || e.status === 429;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Told when a payment is confirmed (order id), so the payment screen can drop its "Try again"
const confirmedListeners = new Set<(orderId: string) => void>();
export const onPaymentConfirmed = (fn: (orderId: string) => void) => {
  confirmedListeners.add(fn);
  return () => { confirmedListeners.delete(fn); };
};

/** One send; clears the saved proof once the answer is final (confirmed or rejected) */
async function sendOnce(p: PaymentProof): Promise<VerifyResult> {
  try {
    await api('/payments/verify-payment', { body: p });
    await clearPendingPayment();
    confirmedListeners.forEach((l) => l(p.razorpay_order_id));
    return { ok: true };
  } catch (e) {
    const retryable = isRetryable(e);
    if (!retryable) await clearPendingPayment();
    return { ok: false, retryable };
  }
}

/** Payment screen: first try plus two automatic retries (after ~2s and ~4s) */
export async function verifyPayment(p: PaymentProof): Promise<VerifyResult> {
  let res = await sendOnce(p);
  for (const ms of RETRY_WAITS_MS) {
    if (res.ok || !res.retryable) break;
    await wait(ms);
    res = await sendOnce(p);
  }
  return res;
}

let inFlight: Promise<boolean> | null = null;

/** App start / return: sends a saved proof once, in the background. True if it was just confirmed. */
export function retryPendingPayment(): Promise<boolean> {
  inFlight ??= (async () => {
    const raw = await AsyncStorage.getItem(KEY).catch(() => null);
    if (!raw) return false;
    let p: PaymentProof;
    try { p = JSON.parse(raw); } catch { await clearPendingPayment(); return false; }
    return (await sendOnce(p)).ok;
  })().finally(() => { inFlight = null; });
  return inFlight;
}
