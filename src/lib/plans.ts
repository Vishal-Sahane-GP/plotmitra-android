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

// What each plan adds over the one below it (PlotMitra Prototype v2, design1), worded after what the backend
// allows each plan (user's choice, 2026-12-24): Free also has Measure; Basic has no limit on owners, history,
// elevation, reports and plot / KML files, and 5 restriction checks; Pro has no limit on those checks.
// "DP map PDF" is not listed for Free (user's choice, 2026-12-24), though the Download panel still gives it.
export const FREE_FEATURES = ['Map and satellite view', 'Layer views (DP, regional plan, contours)', 'Plot boundaries on map', 'Distance and area tools'];
export const BASIC_EXTRA = [
  'Ready Reckoner rates', 'Owner details', 'Historical satellite images', 'Slope and elevation', 'Property reports',
  'KML and plot PDF downloads', 'Restrictions and advantages check (5 tries)',
];
export const PRO_EXTRA = [
  'What can I build here? (coming soon)', 'Unlimited restrictions and advantages check (TOD, road frontage)', 'Restriction map layers',
  'Nearby sanctioned layouts', 'NOC trigger layers', 'Infrastructure layers', 'Land Assistant chat', 'Priority support',
];
export const BASIC_PLAN_FEATURES = [...FREE_FEATURES, ...BASIC_EXTRA];
const PRO_FEATURES = [...BASIC_PLAN_FEATURES, ...PRO_EXTRA];

const FREE: Plan = {
  id: 'free', plan_id: 1, name: 'Free', price: 0, priceLabel: '₹0', period: 'forever',
  emoji: '🌱', color: '#6b7380', bgColor: '#f5f6f8', disabled: true, features: FREE_FEATURES,
};

export const PLANS: { monthly: Plan[]; yearly: Plan[] } = {
  monthly: [
    FREE,
    {
      id: 'basic-monthly', plan_id: 2, name: 'Basic', price: 352.82, priceLabel: '₹299', priceLabel1: '(excl GST)',
      period: '30 days', emoji: '⚡', color: '#004aad', bgColor: 'rgba(0,74,173,0.05)', gradient: ['#a855f7', '#ec4899'],
      purpose: 'Basic Monthly Subscription', remark: 'Basic monthly purchase', features: BASIC_PLAN_FEATURES,
    },
    {
      id: 'pro-monthly', plan_id: 3, name: 'Pro', price: 942.82, priceLabel: '₹799', priceLabel1: '(excl GST)',
      period: '30 days', emoji: '👑', color: '#e3262d', bgColor: 'rgba(227,38,45,0.04)', gradient: ['#f59e0b', '#ef4444'], isPro: true, recommended: true,
      purpose: 'Pro Monthly Subscription', remark: 'Pro monthly purchase', features: PRO_FEATURES,
    },
  ],
  yearly: [
    FREE,
    {
      id: 'basic-yearly', plan_id: 4, name: 'Basic', price: 3528.2, priceLabel: '₹2,990', priceLabel1: '(excl GST)',
      period: '365 days', emoji: '⚡', color: '#004aad', bgColor: 'rgba(0,74,173,0.05)', gradient: ['#7c3aed', '#db2777'],
      purpose: 'Basic Yearly Subscription', remark: 'Basic yearly purchase', features: BASIC_PLAN_FEATURES,
    },
    {
      id: 'pro-yearly', plan_id: 5, name: 'Pro', price: 9428.2, priceLabel: '₹7,990', priceLabel1: '(excl GST)',
      period: '365 days', emoji: '👑', color: '#e3262d', bgColor: 'rgba(227,38,45,0.04)', gradient: ['#d97706', '#dc2626'], isPro: true, recommended: true,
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
