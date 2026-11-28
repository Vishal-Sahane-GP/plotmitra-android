import type { UserProfile } from './api';

// Same plans as plotmitrafront/src/3dcomponents/planconfig.js
export type Plan = {
  id: string;
  plan_id: number;
  name: 'Free' | 'Basic' | 'Pro';
  price: number;            // charged amount incl. GST (₹)
  priceLabel: string;
  priceLabel1?: string;
  originalPriceLabel?: string;
  period: string;
  emoji: string;
  color: string;
  recommended?: boolean;
  disabled?: boolean;
  purpose?: string;
  remark?: string;
  isPro?: boolean;
  isOffer?: boolean;
  features: string[];
};

const FREE_FEATURES = [
  'Basic map view',
  'Google map overlay Development plan',
  'Google map overlay Plot boundaries',
  'Basemap switching',
];
export const BASIC_PLAN_FEATURES = [
  ...FREE_FEATURES,
  'Land owner details',
  'Elevation profile/Slope tool',
  'Last 10 yrs historical images',
];
const PRO_FEATURES = [
  ...BASIC_PLAN_FEATURES,
  'Download property reports',
  'Restriction layers',
  'NOC trigger layers',
  'InfraStructure layers',
  'Priority support',
];

const FREE: Plan = {
  id: 'free', plan_id: 1, name: 'Free', price: 0, priceLabel: '₹0', period: 'forever',
  emoji: '🌱', color: '#6b7280', disabled: true, features: FREE_FEATURES,
};

export const PLANS: { monthly: Plan[]; yearly: Plan[] } = {
  monthly: [
    FREE,
    {
      id: 'basic-monthly', plan_id: 2, name: 'Basic', price: 352.82, priceLabel: '₹299', priceLabel1: '(excl GST)',
      period: '30 days', emoji: '⚡', color: '#a855f7', recommended: true,
      purpose: 'Basic Monthly Subscription', remark: 'Basic monthly purchase', features: BASIC_PLAN_FEATURES,
    },
    {
      id: 'pro-monthly', plan_id: 3, name: 'Pro', price: 942.82, priceLabel: '₹799', priceLabel1: '(excl GST)',
      period: '30 days', emoji: '👑', color: '#f59e0b', isPro: true,
      purpose: 'Pro Monthly Subscription', remark: 'Pro monthly purchase', features: PRO_FEATURES,
    },
  ],
  yearly: [
    FREE,
    {
      id: 'basic-yearly', plan_id: 4, name: 'Basic', price: 3528.2, priceLabel: '₹2990', priceLabel1: '(excl GST)',
      period: '365 days', emoji: '⚡', color: '#7c3aed', recommended: true,
      purpose: 'Basic Yearly Subscription', remark: 'Basic yearly purchase', features: BASIC_PLAN_FEATURES,
    },
    {
      id: 'pro-yearly', plan_id: 5, name: 'Pro', price: 9428.2, priceLabel: '₹7990', priceLabel1: '(excl GST)',
      period: '365 days', emoji: '👑', color: '#d97706', isPro: true,
      purpose: 'Pro Yearly Subscription', remark: 'Pro yearly purchase', features: PRO_FEATURES,
    },
  ],
};

export const OFFER_PRO_YEARLY: Plan = {
  id: 'pro-yearly-offer', plan_id: 6, name: 'Pro', price: 5657.92, priceLabel: '₹4,794', priceLabel1: '(excl GST)',
  originalPriceLabel: '₹9,588', period: '365 days', emoji: '👑', color: '#d97706',
  purpose: 'Pro Yearly Independence Offer', remark: 'Independence Day 50% off - Pro yearly (vs monthly x12)',
  isPro: true, isOffer: true, features: PRO_FEATURES,
};

// Offer valid until Aug 15, 11:59 PM IST
export const OFFER_END_DATE = new Date('2026-08-15T23:59:59+05:30');
export const isOfferActive = () => new Date() <= OFFER_END_DATE;

/** Paid tier with a future expiry */
export const isPlanActive = (p: UserProfile | null | undefined) =>
  !!p && p.tier !== 0 && !!p.expires_at && new Date(p.expires_at) > new Date();

export const isPro = (p: UserProfile | null | undefined) => p?.plan_name === 'Pro';
