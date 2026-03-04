/**
 * Enhanced Pricing Engine — Prepaid, Postpaid, Top-Up, Add-On models.
 *
 * Replaces the simple one-time purchase model with a flexible billing engine
 * that supports four distinct purchasing patterns:
 *
 *   1. PREPAID  — Traditional plans purchased upfront (monthly/quarterly/annual)
 *   2. POSTPAID — Usage-based billing settled at end of billing cycle
 *   3. TOP-UP   — On-demand credit purchases (existing, enhanced)
 *   4. ADD-ON   — Integration & feature add-ons billed as extras
 *
 * PRICING PHILOSOPHY:
 *   - 5x cheaper than competitors ($29-$149/mo → $6-$30/mo equivalent)
 *   - Aggressive PPP adjustments for emerging markets
 *   - Free tier is genuinely useful (not just a demo)
 *   - Credits never expire
 *   - No lock-in — switch between prepaid and postpaid anytime
 *
 * This module defines the pricing MODEL. The payment-handler.mjs wires it
 * to Stripe/Razorpay. Credit consumption is handled by credit-manager.mjs.
 *
 * @module billing/pricing-engine
 */

// ═══════════════════════════════════════════════════════════════════════
// TIER DEFINITIONS — 5x cheaper than market ($29/$79/$149 competitors)
// ═══════════════════════════════════════════════════════════════════════

/**
 * @typedef {'free'|'starter'|'growth'|'pro'} TierName
 * @typedef {'prepaid'|'postpaid'} BillingModel
 * @typedef {'monthly'|'quarterly'|'annual'} BillingPeriod
 */

export const TIERS = {
  free: {
    id: 'free',
    name: 'Explorer',
    tagline: 'See where you stand',
    monthlyUSD: 0,
    limits: {
      sites: 1,
      aiCredits: 5,            // Monthly allowance
      refreshInterval: 'weekly',
      dataRetention: 30,       // days
      integrations: ['gsc', 'pagespeed'],
      features: ['cockpit', 'pulse', 'basic_alerts', 'share'],
    },
  },

  starter: {
    id: 'starter',
    name: 'Starter',
    tagline: 'Your SEO co-pilot',
    monthlyUSD: 600,           // $6/mo — vs $29/mo competitors (4.8x cheaper)
    limits: {
      sites: 3,
      aiCredits: 50,           // Monthly allowance
      refreshInterval: 'daily',
      dataRetention: 90,
      integrations: ['gsc', 'pagespeed', 'bing'],
      features: ['cockpit', 'pulse', 'action', 'explore', 'alerts', 'export', 'share'],
    },
  },

  growth: {
    id: 'growth',
    name: 'Growth',
    tagline: 'Scale your visibility',
    monthlyUSD: 1600,          // $16/mo — vs $79/mo competitors (4.9x cheaper)
    badge: 'MOST POPULAR',
    limits: {
      sites: 10,
      aiCredits: 200,          // Monthly allowance
      refreshInterval: 'daily',
      dataRetention: 365,
      integrations: ['gsc', 'pagespeed', 'bing', 'cloudflare', 'firebase'],
      features: ['cockpit', 'pulse', 'action', 'explore', 'ai', 'alerts', 'export', 'team', 'api', 'share'],
    },
  },

  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Full visibility arsenal',
    monthlyUSD: 3000,          // $30/mo — vs $149/mo competitors (5x cheaper)
    badge: 'BEST VALUE',
    limits: {
      sites: 50,
      aiCredits: 500,          // Monthly allowance
      refreshInterval: 'realtime',
      dataRetention: 730,      // 2 years
      integrations: 'all',
      features: 'all',
    },
  },
};

// ═══════════════════════════════════════════════════════════════════════
// PLAN TIER STRING CONSTANTS — Use instead of raw 'free'/'starter' strings
// ═══════════════════════════════════════════════════════════════════════

/** @enum {string} Canonical plan tier identifiers */
export const PLAN_TIERS = Object.freeze({
  FREE:    'free',
  STARTER: 'starter',
  GROWTH:  'growth',
  PRO:     'pro',
});

// ═══════════════════════════════════════════════════════════════════════
// BILLING PERIODS & DISCOUNTS
// ═══════════════════════════════════════════════════════════════════════

export const PERIODS = {
  monthly:   { months: 1,  discount: 0,    label: 'Monthly' },
  quarterly: { months: 3,  discount: 0.15, label: 'Quarterly',  badge: 'Save 15%' },
  annual:    { months: 12, discount: 0.35, label: 'Annual',     badge: 'Save 35%' },
};

/**
 * Compute prepaid price for a tier + period.
 * @param {TierName} tier
 * @param {BillingPeriod} period
 * @returns {{ totalUSD: number, perMonthUSD: number, savings: number }}
 */
export function computePrepaidPrice(tier, period) {
  const t = TIERS[tier];
  if (!t || t.monthlyUSD === 0) return { totalUSD: 0, perMonthUSD: 0, savings: 0 };

  const p = PERIODS[period];
  const fullPrice = t.monthlyUSD * p.months;
  const discounted = Math.round(fullPrice * (1 - p.discount));
  const perMonth = Math.round(discounted / p.months);
  const savings = fullPrice - discounted;

  return { totalUSD: discounted, perMonthUSD: perMonth, savings };
}

// ═══════════════════════════════════════════════════════════════════════
// POSTPAID (USAGE-BASED) BILLING
// ═══════════════════════════════════════════════════════════════════════

/**
 * Postpaid model: user pays per-unit at the end of each billing cycle.
 * Base access fee + metered usage. Settled monthly via stored payment method.
 */
export const POSTPAID = {
  baseFee: {                       // Platform access fee per month (USD cents)
    starter: 300,                  // $3/mo base
    growth:  800,                  // $8/mo base
    pro:     1500,                 // $15/mo base
  },

  unitPrices: {                    // Per-unit costs (USD cents)
    aiCredit:           2,         // $0.02/credit
    siteSlot:          100,        // $1/site/month beyond included
    integrationSlot:    50,        // $0.50/integration/month beyond included
    dataRefresh:         5,        // $0.05/manual refresh
    exportAction:       10,        // $0.10/export
    apiCall:             1,        // $0.01/API call (for agent users)
  },

  /**
   * Maximum monthly spend cap.
   * If reached, user is auto-shifted to the prepaid plan for that tier.
   * This protects users from runaway costs.
   */
  spendCaps: {
    starter: 1200,                 // $12/mo max (= 2x prepaid price)
    growth:  3200,                 // $32/mo max (= 2x prepaid price)
    pro:     6000,                 // $60/mo max (= 2x prepaid price)
  },
};

/**
 * Estimate postpaid monthly cost for a given usage profile.
 *
 * @param {TierName} tier
 * @param {object} usage — e.g. { aiCredits: 30, sites: 2, exports: 5 }
 * @returns {{ baseFee: number, usageFee: number, total: number, capReached: boolean }}
 */
export function estimatePostpaidCost(tier, usage = {}) {
  const base = POSTPAID.baseFee[tier] || 0;
  if (base === 0) return { baseFee: 0, usageFee: 0, total: 0, capReached: false };

  const includedSites = TIERS[tier].limits.sites;
  const includedCredits = TIERS[tier].limits.aiCredits;

  let usageFee = 0;

  // AI credits beyond included allowance
  const extraCredits = Math.max(0, (usage.aiCredits || 0) - includedCredits);
  usageFee += extraCredits * POSTPAID.unitPrices.aiCredit;

  // Sites beyond included
  const extraSites = Math.max(0, (usage.sites || 0) - includedSites);
  usageFee += extraSites * POSTPAID.unitPrices.siteSlot;

  // Other metered actions
  usageFee += (usage.exports || 0) * POSTPAID.unitPrices.exportAction;
  usageFee += (usage.refreshes || 0) * POSTPAID.unitPrices.dataRefresh;
  usageFee += (usage.apiCalls || 0) * POSTPAID.unitPrices.apiCall;

  const raw = base + usageFee;
  const cap = POSTPAID.spendCaps[tier] || Infinity;
  const capReached = raw >= cap;
  const total = Math.min(raw, cap);

  return { baseFee: base, usageFee, total, capReached };
}

// ═══════════════════════════════════════════════════════════════════════
// TOP-UP CREDIT PACKS (enhanced from existing system)
// ═══════════════════════════════════════════════════════════════════════

export const CREDIT_PACKS = {
  micro:     { id: 'micro',     name: 'Micro',     credits: 20,   priceUSD: 80,   badge: null,          perCredit: 4 },    // $0.80, $0.04/credit
  starter:   { id: 'starter',   name: 'Starter',   credits: 50,   priceUSD: 175,  badge: null,          perCredit: 3.5 },  // $1.75, $0.035/credit
  growth:    { id: 'growth',    name: 'Growth',    credits: 200,  priceUSD: 600,  badge: 'BEST VALUE',  perCredit: 3 },    // $6, $0.03/credit
  pro:       { id: 'pro',       name: 'Pro',       credits: 500,  priceUSD: 1250, badge: 'SAVE 37%',    perCredit: 2.5 },  // $12.50, $0.025/credit
  enterprise:{ id: 'enterprise',name: 'Bulk',      credits: 2000, priceUSD: 4000, badge: 'SAVE 50%',    perCredit: 2 },    // $40, $0.02/credit
};

/**
 * Auto top-up configuration stored per user.
 * When balance drops below threshold, auto-purchase configured pack.
 */
export const AUTO_TOPUP_DEFAULTS = {
  enabled: false,
  threshold: 10,              // Credits below which auto top-up triggers
  packId: 'starter',          // Default pack to purchase
  maxPerMonth: 3,             // Max auto top-ups per month (safety)
};

// ═══════════════════════════════════════════════════════════════════════
// ADD-ON MARKETPLACE
// ═══════════════════════════════════════════════════════════════════════

export const ADDONS = {
  // ── Integration Add-ons ──────────────────────────────────────────────
  integrations: {
    bing:       { id: 'bing',       name: 'Bing Webmaster',      monthlyUSD: 150, category: 'search',    description: 'Bing search visibility & keyword data' },
    cloudflare: { id: 'cloudflare', name: 'Cloudflare Analytics', monthlyUSD: 100, category: 'analytics', description: 'Edge performance, WAF events & traffic' },
    firebase:   { id: 'firebase',   name: 'Firebase / GA4',      monthlyUSD: 150, category: 'analytics', description: 'User behaviour, conversions & audience' },
    ahrefs:     { id: 'ahrefs',     name: 'Ahrefs Backlinks',    monthlyUSD: 250, category: 'seo',       description: 'Backlink profile, DR & referring domains' },
    semrush:    { id: 'semrush',    name: 'Semrush Data',         monthlyUSD: 250, category: 'seo',       description: 'Competitive keywords & traffic estimates' },
    duckduckgo: { id: 'duckduckgo', name: 'DuckDuckGo',          monthlyUSD: 100, category: 'search',    description: 'Privacy-first search visibility', comingSoon: true },
    yandex:     { id: 'yandex',     name: 'Yandex Webmaster',    monthlyUSD: 100, category: 'search',    description: 'Russian search engine visibility', comingSoon: true },
  },

  // ── Feature Add-ons ─────────────────────────────────────────────────
  features: {
    whiteLabel: { id: 'whiteLabel', name: 'White-Label Reports', monthlyUSD: 500, category: 'branding', description: 'Custom branding on all exports & pages' },
    apiAccess:  { id: 'apiAccess',  name: 'API Access',          monthlyUSD: 300, category: 'developer', description: 'REST API for programmatic access & agent users' },
    priorityRefresh: { id: 'priorityRefresh', name: 'Priority Data Refresh', monthlyUSD: 200, category: 'performance', description: 'Refresh data every 6 hours instead of daily' },
    teamSeats:  { id: 'teamSeats',  name: 'Extra Team Seats',   monthlyUSD: 200, category: 'team',     description: 'Add 5 additional team members', perUnit: true, unitName: 'pack of 5 seats' },
  },

  // ── Integration Bundles (discounted) ────────────────────────────────
  bundles: {
    searchBundle:   { id: 'searchBundle',   name: 'Search Engines Bundle',  includes: ['bing', 'duckduckgo', 'yandex'], monthlyUSD: 250, saving: '28%', description: 'All search engine integrations' },
    analyticsBundle:{ id: 'analyticsBundle', name: 'Analytics Bundle',       includes: ['cloudflare', 'firebase'],       monthlyUSD: 200, saving: '20%', description: 'Cloudflare + Firebase/GA4' },
    seoBundle:      { id: 'seoBundle',      name: 'SEO Power Bundle',       includes: ['ahrefs', 'semrush'],             monthlyUSD: 400, saving: '20%', description: 'Ahrefs + Semrush competitive data' },
    everythingBundle: { id: 'everythingBundle', name: 'Everything Bundle',  includes: ['bing', 'cloudflare', 'firebase', 'ahrefs', 'semrush'], monthlyUSD: 700, saving: '30%', description: 'All integrations at maximum savings' },
  },
};

/**
 * Compute total monthly add-on cost.
 * @param {string[]} activeAddons — Array of add-on IDs
 * @returns {{ items: Array, totalUSD: number }}
 */
export function computeAddonCost(activeAddons) {
  const items = [];
  let totalUSD = 0;

  for (const id of activeAddons) {
    // Check integrations
    const itg = ADDONS.integrations[id];
    if (itg && !itg.comingSoon) {
      items.push({ id, name: itg.name, monthlyUSD: itg.monthlyUSD, type: 'integration' });
      totalUSD += itg.monthlyUSD;
      continue;
    }

    // Check features
    const feat = ADDONS.features[id];
    if (feat) {
      items.push({ id, name: feat.name, monthlyUSD: feat.monthlyUSD, type: 'feature' });
      totalUSD += feat.monthlyUSD;
      continue;
    }

    // Check bundles
    const bundle = ADDONS.bundles[id];
    if (bundle) {
      items.push({ id, name: bundle.name, monthlyUSD: bundle.monthlyUSD, type: 'bundle' });
      totalUSD += bundle.monthlyUSD;
    }
  }

  return { items, totalUSD };
}

// ═══════════════════════════════════════════════════════════════════════
// TRIAL
// ═══════════════════════════════════════════════════════════════════════

export const TRIAL = {
  durationDays: 14,
  priceUSD: 100,                   // $1 trial
  tier: 'growth',                  // Trial gives Growth tier access
  aiCredits: 20,                   // Bonus credits included
  canExtend: true,                 // One 7-day extension allowed
  extensionDays: 7,
  extensionPriceUSD: 0,            // Free extension
};

// ═══════════════════════════════════════════════════════════════════════
// COMPETITIVE PRICING REFERENCE
// ═══════════════════════════════════════════════════════════════════════

/**
 * For internal reference — what competitors charge.
 * Our pricing is designed to be 5x cheaper at each tier.
 *
 * @readonly
 */
export const COMPETITOR_REFERENCE = {
  ahrefs:   { entry: 2900, mid: 17900, high: 39900, note: 'Lite/Standard/Advanced per month' },
  semrush:  { entry: 13995, mid: 24995, high: 49995, note: 'Pro/Guru/Business per month' },
  moz:      { entry: 9900, mid: 17900, high: 29900, note: 'Standard/Medium/Large per month' },
  se_ranking: { entry: 4400, mid: 8740, high: 18720, note: 'Essential/Pro/Business per month' },
  shopify_seo_apps: { entry: 2900, mid: 7900, high: 14900, note: 'Common Shopify SEO app pricing' },
};

// ═══════════════════════════════════════════════════════════════════════
// PRICE SUMMARY BUILDER
// ═══════════════════════════════════════════════════════════════════════

/**
 * Build a complete pricing summary for display in the billing page.
 * Combines tier, period, addons, and postpaid estimates into one object.
 *
 * @param {object} params
 * @param {TierName} params.tier
 * @param {BillingModel} params.billingModel — 'prepaid' or 'postpaid'
 * @param {BillingPeriod} [params.period='monthly']
 * @param {string[]} [params.addons=[]]
 * @param {object} [params.estimatedUsage] — For postpaid estimate
 * @returns {object} Complete pricing summary
 */
export function buildPricingSummary({
  tier,
  billingModel = 'prepaid',
  period = 'monthly',
  addons = [],
  estimatedUsage = {},
}) {
  const tierDef = TIERS[tier];
  if (!tierDef) throw new Error(`Unknown tier: ${tier}`);

  const addonCost = computeAddonCost(addons);

  if (billingModel === 'postpaid') {
    const usage = estimatePostpaidCost(tier, estimatedUsage);
    return {
      tier: tierDef,
      billingModel: 'postpaid',
      baseFee: usage.baseFee,
      estimatedUsageFee: usage.usageFee,
      estimatedTotal: usage.total,
      capReached: usage.capReached,
      addons: addonCost,
      grandTotalEstimate: usage.total + addonCost.totalUSD,
      note: 'Billed at end of each calendar month based on actual usage.',
    };
  }

  // Prepaid
  const planPrice = computePrepaidPrice(tier, period);
  return {
    tier: tierDef,
    billingModel: 'prepaid',
    period: PERIODS[period],
    planPrice,
    addons: addonCost,
    grandTotal: planPrice.totalUSD + (addonCost.totalUSD * PERIODS[period].months),
    perMonth: planPrice.perMonthUSD + addonCost.totalUSD,
    savings: planPrice.savings,
    note: `Billed ${period === 'annual' ? 'annually' : period === 'quarterly' ? 'quarterly' : 'monthly'}. Cancel anytime.`,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// MIGRATION HELPER
// ═══════════════════════════════════════════════════════════════════════

/**
 * Map old pricing-config.mjs items to new tier system.
 * Used during migration to auto-assign existing users to the correct tier.
 *
 * @param {string} oldPlan — 'trial', 'base', 'free'
 * @param {string} [oldPeriod] — 'monthly', 'quarterly', 'annual'
 * @returns {{ tier: TierName, billingModel: BillingModel, period: BillingPeriod }}
 */
export function migrateOldPlan(oldPlan, oldPeriod = 'monthly') {
  const mapping = {
    free:  { tier: 'free',    billingModel: 'prepaid', period: 'monthly' },
    trial: { tier: 'growth',  billingModel: 'prepaid', period: 'monthly' },
    base:  { tier: 'starter', billingModel: 'prepaid', period: oldPeriod },
  };

  return mapping[oldPlan] || mapping.free;
}
