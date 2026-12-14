import type { UserProfile } from './api';

// Same plans as plotmitrafront/src/3dcomponents/planconfig.js
export type Plan = {
  id: string;
  plan_id: number;
  name: 'Free' | 'Basic' | 'Pro';
  price: number;            // charged amount incl. GST (₹)
  priceLabel: string;
  priceLabel1?: string;
  period: string;
  emoji: string;
  color: string;
  /** color: brand red (Pro) / brand blue (Basic) per the PlotMitra Prototype v2 design;
   *  bgColor: card background when selected; gradient: the Pay button (kept from planconfig.js) */
  bgColor: string;
  gradient?: [string, string];
  recommended?: boolean;
  disabled?: boolean;
  purpose?: string;
  remark?: string;
  isPro?: boolean;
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
  emoji: '🌱', color: '#6b7280', bgColor: '#f9fafb', disabled: true, features: FREE_FEATURES,
};

export const PLANS: { monthly: Plan[]; yearly: Plan[] } = {
  monthly: [
    FREE,
    {
      id: 'basic-monthly', plan_id: 2, name: 'Basic', price: 352.82, priceLabel: '₹299', priceLabel1: '(excl GST)',
      period: '30 days', emoji: '⚡', color: '#0b4aa2', bgColor: 'rgba(11,74,162,0.04)', gradient: ['#a855f7', '#ec4899'], recommended: true,
      purpose: 'Basic Monthly Subscription', remark: 'Basic monthly purchase', features: BASIC_PLAN_FEATURES,
    },
    {
      id: 'pro-monthly', plan_id: 3, name: 'Pro', price: 942.82, priceLabel: '₹799', priceLabel1: '(excl GST)',
      period: '30 days', emoji: '👑', color: '#e3262d', bgColor: 'rgba(227,38,45,0.04)', gradient: ['#f59e0b', '#ef4444'], isPro: true,
      purpose: 'Pro Monthly Subscription', remark: 'Pro monthly purchase', features: PRO_FEATURES,
    },
  ],
  yearly: [
    FREE,
    {
      id: 'basic-yearly', plan_id: 4, name: 'Basic', price: 3528.2, priceLabel: '₹2990', priceLabel1: '(excl GST)',
      period: '365 days', emoji: '⚡', color: '#0b4aa2', bgColor: 'rgba(11,74,162,0.04)', gradient: ['#7c3aed', '#db2777'], recommended: true,
      purpose: 'Basic Yearly Subscription', remark: 'Basic yearly purchase', features: BASIC_PLAN_FEATURES,
    },
    {
      id: 'pro-yearly', plan_id: 5, name: 'Pro', price: 9428.2, priceLabel: '₹7990', priceLabel1: '(excl GST)',
      period: '365 days', emoji: '👑', color: '#e3262d', bgColor: 'rgba(227,38,45,0.04)', gradient: ['#d97706', '#dc2626'], isPro: true,
      purpose: 'Pro Yearly Subscription', remark: 'Pro yearly purchase', features: PRO_FEATURES,
    },
  ],
};


/** Paid tier with a future expiry */
export const isPlanActive = (p: UserProfile | null | undefined) =>
  !!p && p.tier !== 0 && !!p.expires_at && new Date(p.expires_at) > new Date();

export const isPro = (p: UserProfile | null | undefined) => p?.plan_name === 'Pro';

/** Pro plan that has not expired: unlocks Downloads, reports and the Restrictions layers */
export const isActivePro = (p: UserProfile | null | undefined) => isPlanActive(p) && isPro(p);
