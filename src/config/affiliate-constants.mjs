/**
 * Affiliate Constants — Configuration for the affiliate/referral program.
 *
 * All commission tiers, cookie windows, review timelines, and route paths
 * are centralised here. Frozen for immutability, following the same
 * pattern as share-constants.mjs.
 *
 * @module config/affiliate-constants
 */

// ── Commission Tiers ──────────────────────────────────────────────────
// Each tier defines a name, minimum conversions required, and commission rate.

export const AFFILIATE_TIERS = Object.freeze([
  Object.freeze({ name: 'Starter',  minConversions: 0,   rate: 0.20, highlight: true  }),
  Object.freeze({ name: 'Silver',   minConversions: 10,  rate: 0.25, highlight: false }),
  Object.freeze({ name: 'Gold',     minConversions: 50,  rate: 0.30, highlight: false }),
  Object.freeze({ name: 'Platinum', minConversions: 200, rate: 0.35, highlight: false }),
]);

/** Maximum commission rate (highest tier). */
export const MAX_COMMISSION_RATE = AFFILIATE_TIERS[AFFILIATE_TIERS.length - 1].rate;

/** Minimum commission rate (entry tier). */
export const MIN_COMMISSION_RATE = AFFILIATE_TIERS[0].rate;

// ── Cookie & Attribution ──────────────────────────────────────────────

/** Referral cookie window in days. */
export const AFFILIATE_COOKIE_DAYS = 30;

/** Application review time (business hours, displayed to applicants). */
export const AFFILIATE_REVIEW_HOURS = 48;

// ── Route Paths ───────────────────────────────────────────────────────

export const AFFILIATE_ROUTES = Object.freeze({
  /** Public affiliate application / landing page. */
  APPLY:    '/affiliate',
  /** Self-service portal (dashboard). */
  PORTAL:   '/affiliate/portal',
  /** Referral click tracking. */
  REF:      '/ref',
  /** Self-service API. */
  API_ME:   '/api/affiliate/me',
});

// ── How It Works Steps ────────────────────────────────────────────────

export const AFFILIATE_STEPS = Object.freeze([
  Object.freeze({
    num: 1,
    title: 'Apply',
    description: `Fill out the form below. We review applications within ${AFFILIATE_REVIEW_HOURS} hours.`,
  }),
  Object.freeze({
    num: 2,
    title: 'Share',
    description: 'Get your unique referral link and share it with your audience.',
  }),
  Object.freeze({
    num: 3,
    title: 'Earn',
    description: `Earn recurring commission on every paying customer you refer. ${AFFILIATE_COOKIE_DAYS}-day cookie window.`,
  }),
]);

// ── Benefits ──────────────────────────────────────────────────────────

export const AFFILIATE_BENEFITS = Object.freeze([
  Object.freeze({
    icon: '💰',
    title: 'Recurring Revenue',
    description: 'Earn commission every month your referral stays subscribed — not just on the first sale.',
  }),
  Object.freeze({
    icon: '📈',
    title: 'Tiered Commission',
    description: `Start at ${(MIN_COMMISSION_RATE * 100).toFixed(0)}% and scale up to ${(MAX_COMMISSION_RATE * 100).toFixed(0)}% as you refer more customers. No ceiling.`,
  }),
  Object.freeze({
    icon: '🔗',
    title: `${AFFILIATE_COOKIE_DAYS}-Day Cookie`,
    description: `Visitors who click your link have ${AFFILIATE_COOKIE_DAYS} days to convert and you still get credit.`,
  }),
  Object.freeze({
    icon: '📊',
    title: 'Real-Time Dashboard',
    description: 'Track clicks, conversions, and earnings in your self-service affiliate portal.',
  }),
]);

// ── Marketing API Paths ───────────────────────────────────────────────

export const MARKETING_API = Object.freeze({
  APPLY:  '/api/affiliate/apply',
  PORTAL: '/api/affiliate/portal',
});
