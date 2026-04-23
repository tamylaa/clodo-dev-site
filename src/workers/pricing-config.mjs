/**
 * Pricing Configuration — single source of truth for all prices.
 *
 * ARCHITECTURE:
 *   • All prices defined in USD (smallest unit = cents).
 *   • Non-USD prices computed at checkout via live exchange rate + PPP factor.
 *   • Exchange rate cached in KV for 1 hour (avoids API calls per request).
 *   • PPP factors per country ensure local affordability.
 *   • Integration add-ons priced separately for progressive upsell.
 *
 * EXCHANGE RATE:
 *   Primary:  frankfurter.app (free, no key, ECB data)
 *   Fallback: exchangerate.host
 *   Cache:    KV key `fx:USD:INR` with 1-hour TTL
 */

import { TTL } from '../config/ttl.mjs';
import { EXTERNAL_URLS, FX_FALLBACK_RATES } from '../config/api-constants.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import {
  TIERS as ENGINE_TIERS,
  PERIODS as ENGINE_PERIODS,
  ADDONS as ENGINE_ADDONS,
  TRIAL as ENGINE_TRIAL,
  computePrepaidPrice,
} from '../billing/pricing-engine.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'pricing-config' });

// =====================================================================
// BASE PRICES (USD cents — the only source of truth)
// =====================================================================

const BASE_PRICES_USD = {
  trial: 100, // $1
  monthly: 500, // $5/mo
  quarterly: 1300, // $13/qtr  (save 12%)
  annual: 4200, // $42/yr   (save 30%)
  credits_50: 200, // $2
  credits_200: 700, // $7
  credits_500: 1500, // $15
};

// =====================================================================
// PURCHASING POWER PARITY FACTORS
//
// These are NOT exchange rates — they're affordability multipliers.
// A factor of 0.40 means "charge 40% of the USD-equivalent in local
// currency" to match local purchasing power.
//
// Sources: World Bank ICP data, BigMac Index, Netflix/Spotify regional pricing.
// =====================================================================

const PPP_FACTORS = {
  IN: 0.4, // India       — ₹35 BigMac vs $5.69 → 0.37, rounded up
  BR: 0.45, // Brazil
  MX: 0.45, // Mexico
  ID: 0.35, // Indonesia
  PH: 0.4, // Philippines
  VN: 0.35, // Vietnam
  PK: 0.3, // Pakistan
  BD: 0.3, // Bangladesh
  LK: 0.35, // Sri Lanka
  NG: 0.3, // Nigeria
  EG: 0.35, // Egypt
  TR: 0.4, // Turkey
  ZA: 0.45, // South Africa
  CO: 0.4, // Colombia
  AR: 0.35, // Argentina
  TH: 0.45, // Thailand
  MY: 0.55, // Malaysia
  AE: 0.9, // UAE — high income, near-parity
  SG: 0.85, // Singapore
  HK: 0.8, // Hong Kong
  GB: 0.95, // UK
  DE: 0.95, // Germany
  FR: 0.95, // France
  JP: 0.7, // Japan
  KR: 0.65, // South Korea
  AU: 0.9, // Australia
  CA: 0.9, // Canada
  // Default for unlisted countries
  _default: 1.0,
};

// Razorpay-supported currency for each country (only INR for now)
// Countries that don't map here get Stripe in their local or USD
const COUNTRY_CURRENCY = {
  IN: 'INR',
  // Future: AE: 'AED', SG: 'SGD', etc.
};

// Minimum charge amounts per currency (gateway minimums)
const MIN_AMOUNTS = {
  USD: 50, // $0.50
  INR: 100, // ₹1
};

// Currency display config
const CURRENCY_CONFIG = {
  USD: { symbol: '$', code: 'USD', locale: 'en-US', subunits: 100 },
  INR: { symbol: '\u20B9', code: 'INR', locale: 'en-IN', subunits: 100 },
};

// =====================================================================
// ADMIN PRICING CONTROLS
//
// Stored in KV and applied at read-time so operations teams can tune
// pricing by launch stage, geography, and segment without redeploying.
// =====================================================================

const PRICING_CONTROL_KV_KEY = 'pricing:controls:v1';
const PRICING_CONTROL_SCHEMA_VERSION = 1;

const DEFAULT_PRICING_CONTROL_POLICY = Object.freeze({
  discountLabelMode: 'exact', // exact | up_to
  creditPerUnitDecimals: 3, // precision shown on per-credit labels
  competitorPricingMode: 'usd_benchmark', // usd_benchmark | localized_estimate
});

// =====================================================================
// PLANS, PACKS, INTEGRATIONS
// =====================================================================

const PLANS = {
  free: {
    id: 'free',
    name: 'Free Preview',
    features: ['View public demo cockpit', 'See what the product does'],
    limits: { aiCredits: 0, cockpitAccess: false },
  },
  trial: {
    id: 'trial',
    name: '14-Day Trial',
    features: [
      'Full cockpit with your GSC data',
      'All visualisations & metrics',
      'Geo analytics & Core Web Vitals',
      '20 AI credits included',
    ],
    limits: { aiCredits: 20, cockpitAccess: true, durationDays: 14 },
    baseUSD: BASE_PRICES_USD.trial,
  },
  base: {
    id: 'base',
    name: 'Cockpit Pro',
    features: [
      'Full cockpit with your GSC data',
      'Keyword rankings & traffic trends',
      'Core Web Vitals & Geo analytics',
      'Rule-based recommendations',
      'Daily data refresh',
      'Email alerts & notifications',
    ],
    limits: { aiCredits: 0, cockpitAccess: true },
    periods: {
      monthly: { months: 1, baseUSD: BASE_PRICES_USD.monthly, discount: 0 },
      quarterly: { months: 3, baseUSD: BASE_PRICES_USD.quarterly, discount: 0.12 },
      annual: { months: 12, baseUSD: BASE_PRICES_USD.annual, discount: 0.3 },
    },
  },
};

const CREDIT_PACKS = {
  starter: {
    id: 'starter',
    name: 'Starter',
    credits: 50,
    baseUSD: BASE_PRICES_USD.credits_50,
    badge: null,
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    credits: 200,
    baseUSD: BASE_PRICES_USD.credits_200,
    badge: 'BEST VALUE',
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    credits: 500,
    baseUSD: BASE_PRICES_USD.credits_500,
    badge: 'SAVE 25%',
  },
};

// Credit costs per AI operation
const CREDIT_COSTS = {
  ai_chat: 1,
  ai_query: 1,
  content_rewrite: 3,
  seo_forecast: 5,
  deep_analysis: 5,
  action_score: 1,
};

// Integration add-ons — priced per month, shown as in-product upsells
const INTEGRATIONS = {
  gsc: {
    id: 'gsc',
    name: 'Google Search Console',
    baseUSD: 0,
    included: true,
    description: 'Core visibility data',
  },
  bing: {
    id: 'bing',
    name: 'Bing Webmaster Tools',
    baseUSD: 200,
    included: false,
    description: 'Bing search visibility',
  },
  cloudflare: {
    id: 'cloudflare',
    name: 'Cloudflare Analytics',
    baseUSD: 150,
    included: false,
    description: 'Edge performance & traffic',
  },
  firebase: {
    id: 'firebase',
    name: 'Firebase / GA4',
    baseUSD: 200,
    included: false,
    description: 'User behaviour analytics',
  },
  pagespeed: {
    id: 'pagespeed',
    name: 'PageSpeed Insights',
    baseUSD: 0,
    included: true,
    description: 'Core Web Vitals audit',
  },
  ahrefs: {
    id: 'ahrefs',
    name: 'Ahrefs Backlinks',
    baseUSD: 300,
    included: false,
    description: 'Backlink profile & DR',
  },
  semrush: {
    id: 'semrush',
    name: 'Semrush Data',
    baseUSD: 300,
    included: false,
    description: 'Competitive intelligence',
  },
  // Future
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    baseUSD: 150,
    included: false,
    description: 'Privacy search visibility',
    comingSoon: true,
  },
  yandex: {
    id: 'yandex',
    name: 'Yandex Webmaster',
    baseUSD: 150,
    included: false,
    description: 'Russian search visibility',
    comingSoon: true,
  },
};

// =====================================================================
// COUPONS
// =====================================================================

const COUPONS = {
  LAUNCH50: {
    type: 'percent_off',
    value: 50,
    appliesTo: ['trial', 'base', 'tier'],
    maxUses: 500,
    active: true,
    expiresAt: '2026-04-30',
    description: '50% off (launch special)',
  },
  FREETRIAL: {
    type: 'percent_off',
    value: 100,
    appliesTo: ['trial'],
    maxUses: 200,
    active: true,
    expiresAt: '2026-06-30',
    description: 'Free 14-day trial',
  },
  PARTNER20: {
    type: 'percent_off',
    value: 20,
    appliesTo: ['base', 'tier'],
    maxUses: 1000,
    active: true,
    description: '20% off any plan',
  },
  BONUS50: {
    type: 'bonus_credits',
    value: 50,
    appliesTo: ['credits'],
    maxUses: 300,
    active: true,
    description: '50 bonus AI credits',
  },
  ANNUAL40: {
    type: 'percent_off',
    value: 40,
    appliesTo: ['base', 'tier'],
    periods: ['annual'],
    maxUses: 100,
    active: true,
    description: '40% off annual plan',
  },
  BING_FREE: {
    type: 'integration_unlock',
    value: 'bing',
    appliesTo: ['integration'],
    maxUses: 100,
    active: true,
    description: 'Unlock Bing integration free for 3 months',
  },
  CF_FREE: {
    type: 'integration_unlock',
    value: 'cloudflare',
    appliesTo: ['integration'],
    maxUses: 100,
    active: true,
    description: 'Unlock Cloudflare integration free for 3 months',
  },
};

// =====================================================================
// EXCHANGE RATE (live, cached)
// =====================================================================

const FX_CACHE_TTL = TTL.RATE_LIMIT_WINDOW; // 1 hour

/**
 * Get live USD → target currency rate.
 * Fetches from frankfurter.app, caches in KV for 1 hour.
 * Returns null on failure (caller should use fallback).
 */
async function getLiveRate(env, targetCurrency) {
  if (targetCurrency === 'USD') {
    return 1;
  }

  const cacheKey = `fx:USD:${targetCurrency}`;

  // 1. Check KV cache
  try {
    const cached = await env.KV_ANALYTICS.get(cacheKey, 'json');
    if (cached && cached.rate && Date.now() - cached.fetchedAt < FX_CACHE_TTL * 1000) {
      return cached.rate;
    }
  } catch {} /* silent: FX cache miss is non-critical, proceed to live fetch */

  // 2. Fetch live rate — primary: frankfurter.app
  let rate = null;
  try {
    const resp = await fetch(`${EXTERNAL_URLS.FX_PRIMARY}?from=USD&to=${targetCurrency}`, {
      cf: { cacheTtl: TTL.CACHE_MEDIUM },
    });
    if (resp.ok) {
      const data = await resp.json();
      rate = data.rates?.[targetCurrency];
    }
  } catch (e) {
    logger.warn(`[FX] Primary API failed: ${e.message}`);
  }

  // 3. Fallback: exchangerate.host
  if (!rate) {
    try {
      const resp = await fetch(`${EXTERNAL_URLS.FX_FALLBACK}?symbols=${targetCurrency}`);
      if (resp.ok) {
        const data = await resp.json();
        rate = data.rates?.[targetCurrency];
      }
    } catch (e) {
      logger.warn(`[FX] Fallback API failed: ${e.message}`);
    }
  }

  // 4. Hardcoded emergency fallback (updated Feb 2026)
  if (!rate) {
    rate = FX_FALLBACK_RATES[targetCurrency] || null;
    if (rate) {
      logger.warn(`[FX] Using hardcoded fallback rate for ${targetCurrency}: ${rate}`);
    }
  }

  // 5. Cache the rate
  if (rate) {
    try {
      await env.KV_ANALYTICS.put(
        cacheKey,
        JSON.stringify({ rate, fetchedAt: Date.now(), source: 'live' }),
        { expirationTtl: FX_CACHE_TTL * 2 }
      );
    } catch {} /* silent: FX rate cache write failure is non-critical */
  }

  return rate;
}

// =====================================================================
// DYNAMIC PRICE COMPUTATION
// =====================================================================

/**
 * Compute a local price from a USD base price.
 *
 *   localPrice = usdCents × fxRate × pppFactor
 *
 * Then rounds to a "charm" price (e.g., ₹199 not ₹197.3).
 */
function computeLocalPrice(usdCents, fxRate, pppFactor) {
  const raw = usdCents * fxRate * pppFactor;
  return charmRound(raw);
}

/**
 * Round to psychologically attractive price points.
 * ₹197.3 → ₹199,  ₹412 → ₹399,  ₹1,237 → ₹1,199
 */
function charmRound(amount) {
  if (amount <= 0) {
    return 0;
  }
  if (amount < 50) {
    return Math.ceil(amount);
  } // tiny: round up
  if (amount < 200) {
    return roundTo(amount, 9, 10);
  } // ₹X9 → 29, 49, 79, 99
  if (amount < 1000) {
    return roundTo(amount, 99, 100);
  } // ₹X99 → 199, 299, 499
  if (amount < 5000) {
    return roundTo(amount, 99, 500);
  } // ₹X99 → 999, 1499, 1999
  if (amount < 20000) {
    return roundTo(amount, 99, 1000);
  } // ₹X,X99 → 2999, 4999
  return roundTo(amount, 99, 5000); // big: round to nearest 5K-99
}

function roundTo(amount, suffix, step) {
  const base = Math.round(amount / step) * step;
  const options = [base - step + suffix, base + suffix];
  // Pick the option closest to the raw amount
  return options.reduce((best, opt) =>
    Math.abs(opt - amount) < Math.abs(best - amount) ? opt : best
  );
}

function _num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function _clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function _normalizeToken(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return normalized.replace(/[^a-z0-9_-]/g, '');
}

function _normalizeCountryCode(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const cc = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cc) ? cc : null;
}

function _normalizeMultiplier(value, fallback = 1) {
  return _clamp(_num(value, fallback), 0.1, 3.0);
}

function _normalizeDiscount(value) {
  return _clamp(_num(value, 0), 0, 0.9);
}

function _normalizeMultiplierMap(raw) {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k === '_all' ? '_all' : _normalizeToken(k);
    if (!key) {
      continue;
    }
    out[key] = _normalizeMultiplier(v, 1);
  }
  return out;
}

function _normalizeDiscountMap(raw) {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out = {};
  for (const period of ['monthly', 'quarterly', 'annual']) {
    if (raw[period] == null) {
      continue;
    }
    out[period] = _normalizeDiscount(raw[period]);
  }
  return out;
}

function _normalizeBadgeLabel(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const label = value.trim().slice(0, 36);
  if (!label) {
    return null;
  }
  return label.replace(/[<>]/g, '');
}

function _normalizeBadgeMap(raw) {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k === '_all' ? '_all' : _normalizeToken(k);
    const label = _normalizeBadgeLabel(v);
    if (!key || !label) {
      continue;
    }
    out[key] = label;
  }
  return out;
}

function _normalizePricingRule(rawRule, index) {
  const rule = rawRule && typeof rawRule === 'object' ? rawRule : {};
  const when = rule.when && typeof rule.when === 'object' ? rule.when : {};
  const multipliers =
    rule.multipliers && typeof rule.multipliers === 'object' ? rule.multipliers : {};
  const badgeOverrides =
    rule.badgeOverrides && typeof rule.badgeOverrides === 'object' ? rule.badgeOverrides : {};

  return {
    id: _normalizeToken(rule.id) || `rule_${index + 1}`,
    enabled: rule.enabled !== false,
    when: {
      country: _normalizeCountryCode(when.country),
      stage: _normalizeToken(when.stage),
      segment: _normalizeToken(when.segment),
    },
    multipliers: {
      trial: _normalizeMultiplier(multipliers.trial, 1),
      tiers: _normalizeMultiplierMap(multipliers.tiers),
      credits: _normalizeMultiplierMap(multipliers.credits),
      addons: _normalizeMultiplierMap(multipliers.addons),
    },
    discountOverrides: _normalizeDiscountMap(rule.discountOverrides),
    badgeOverrides: {
      creditPacks: _normalizeBadgeMap(badgeOverrides.creditPacks),
      tiers: _normalizeBadgeMap(badgeOverrides.tiers),
    },
    notes:
      typeof rule.notes === 'string' ? rule.notes.trim().slice(0, 160).replace(/[<>]/g, '') : '',
  };
}

function sanitizePricingControls(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const policy =
    input.displayPolicy && typeof input.displayPolicy === 'object' ? input.displayPolicy : {};
  const rules = Array.isArray(input.rules) ? input.rules : [];

  return {
    version: PRICING_CONTROL_SCHEMA_VERSION,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : null,
    updatedBy: typeof input.updatedBy === 'string' ? input.updatedBy.slice(0, 80) : 'system',
    displayPolicy: {
      discountLabelMode:
        policy.discountLabelMode === 'up_to'
          ? 'up_to'
          : DEFAULT_PRICING_CONTROL_POLICY.discountLabelMode,
      creditPerUnitDecimals: Math.round(
        _clamp(
          _num(policy.creditPerUnitDecimals, DEFAULT_PRICING_CONTROL_POLICY.creditPerUnitDecimals),
          2,
          4
        )
      ),
      competitorPricingMode:
        policy.competitorPricingMode === 'localized_estimate'
          ? 'localized_estimate'
          : DEFAULT_PRICING_CONTROL_POLICY.competitorPricingMode,
    },
    rules: rules.slice(0, 75).map((rule, idx) => _normalizePricingRule(rule, idx)),
  };
}

async function getPricingControls(env) {
  if (!env?.KV_ANALYTICS) {
    return sanitizePricingControls(null);
  }
  try {
    const raw = await env.KV_ANALYTICS.get(PRICING_CONTROL_KV_KEY, 'json');
    return sanitizePricingControls(raw);
  } catch (error) {
    logger.warn(`[Pricing] Failed to load pricing controls: ${error.message}`);
    return sanitizePricingControls(null);
  }
}

async function savePricingControls(env, rawControls, updatedBy = 'admin') {
  if (!env?.KV_ANALYTICS) {
    throw new Error('KV_ANALYTICS is not configured');
  }
  const controls = sanitizePricingControls({
    ...rawControls,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });
  await env.KV_ANALYTICS.put(PRICING_CONTROL_KV_KEY, JSON.stringify(controls));
  return controls;
}

function _ruleMatchesContext(rule, context) {
  if (!rule.enabled) {
    return false;
  }
  const when = rule.when || {};
  if (when.country && when.country !== context.countryCode) {
    return false;
  }
  if (when.stage && when.stage !== context.stage) {
    return false;
  }
  if (when.segment && when.segment !== context.segment) {
    return false;
  }
  return true;
}

function _selectRule(controls, context) {
  const matching = (controls.rules || [])
    .filter((rule) => _ruleMatchesContext(rule, context))
    .map((rule, idx) => ({
      idx,
      rule,
      specificity:
        (rule.when?.country ? 1 : 0) + (rule.when?.stage ? 1 : 0) + (rule.when?.segment ? 1 : 0),
    }))
    .sort((a, b) => b.specificity - a.specificity || a.idx - b.idx);

  return matching[0]?.rule || null;
}

function _getMapValue(map, key) {
  if (!map || typeof map !== 'object') {
    return null;
  }
  if (map[key] != null) {
    return map[key];
  }
  return map._all != null ? map._all : null;
}

function _formatPerCredit(amountMinor, credits, cc, decimals) {
  const safeCredits = Math.max(1, _num(credits, 1));
  const value = amountMinor / cc.subunits / safeCredits;
  const precision = Math.round(_clamp(decimals, 2, 4));
  try {
    const raw = new Intl.NumberFormat(cc.locale, {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    }).format(value);
    return `${cc.symbol}${raw}`;
  } catch {
    return `${cc.symbol}${value.toFixed(precision)}`;
  }
}

function _applyDiscountLabelMode(label, mode) {
  if (!label || typeof label !== 'string') {
    return label;
  }

  const match = label.match(/save\s+(?:up\s+to\s+)?(\d+%)/i);
  if (!match) {
    return label;
  }

  if (mode === 'up_to') {
    return `SAVE UP TO ${match[1]}`;
  }
  return `SAVE ${match[1]}`;
}

function _applyPricingControls(pricing, controls, countryCode, pricingContext = {}) {
  const policy = controls.displayPolicy || DEFAULT_PRICING_CONTROL_POLICY;
  const context = {
    countryCode: _normalizeCountryCode(countryCode) || 'US',
    stage: _normalizeToken(pricingContext.stage),
    segment: _normalizeToken(pricingContext.segment),
  };
  const rule = _selectRule(controls, context);
  const cc = pricing.currencyConfig || CURRENCY_CONFIG.USD;

  if (rule) {
    const trialMultiplier = _normalizeMultiplier(rule.multipliers?.trial, 1);
    pricing.trial.amount = Math.max(0, Math.round(pricing.trial.amount * trialMultiplier));
    pricing.trial.display = formatCurrency(pricing.trial.amount / cc.subunits, cc);

    for (const [tierId, tier] of Object.entries(pricing.tiers || {})) {
      const tierMultiplier = _normalizeMultiplier(_getMapValue(rule.multipliers?.tiers, tierId), 1);
      const prices = tier.prices || {};
      const monthly = prices.monthly;
      const monthlyAmount = monthly
        ? Math.max(0, Math.round(monthly.amount * tierMultiplier))
        : null;

      for (const [periodId, periodPricing] of Object.entries(prices)) {
        const overrideDiscount = rule.discountOverrides?.[periodId];
        let amount = Math.max(0, Math.round(periodPricing.amount * tierMultiplier));
        let discount = periodPricing.discount;

        if (periodId !== 'monthly' && overrideDiscount != null && monthlyAmount != null) {
          discount = _normalizeDiscount(overrideDiscount);
          amount = Math.max(0, Math.round(monthlyAmount * periodPricing.months * (1 - discount)));
        }

        periodPricing.amount = amount;
        periodPricing.display = formatCurrency(amount / cc.subunits, cc);
        periodPricing.discount = discount;
        periodPricing.savedPercent = discount > 0 ? `${Math.round(discount * 100)}%` : null;
        periodPricing.perMonth =
          periodPricing.months > 0
            ? `${formatCurrency(Math.round(amount / periodPricing.months) / cc.subunits, cc)}/mo`
            : null;
      }

      const badgeOverride = _getMapValue(rule.badgeOverrides?.tiers, tierId);
      if (badgeOverride) {
        tier.badge = badgeOverride;
      }
    }

    const legacyTierMultiplier =
      _normalizeMultiplier(_getMapValue(rule.multipliers?.tiers, 'base'), 1) || 1;
    for (const [periodId, periodPricing] of Object.entries(pricing.periods || {})) {
      const overrideDiscount = rule.discountOverrides?.[periodId];
      let amount = Math.max(0, Math.round(periodPricing.amount * legacyTierMultiplier));
      let discount = periodPricing.discount;

      if (periodId !== 'monthly' && overrideDiscount != null) {
        discount = _normalizeDiscount(overrideDiscount);
        const monthlyAmount = Math.round(
          (pricing.periods.monthly?.amount || amount) * legacyTierMultiplier
        );
        amount = Math.max(0, Math.round(monthlyAmount * periodPricing.months * (1 - discount)));
      }

      periodPricing.amount = amount;
      periodPricing.display = formatCurrency(amount / cc.subunits, cc);
      periodPricing.discount = discount;
      periodPricing.savedPercent = discount > 0 ? `${Math.round(discount * 100)}%` : null;
      periodPricing.perMonth =
        periodPricing.months > 0
          ? `${formatCurrency(Math.round(amount / periodPricing.months) / cc.subunits, cc)}/mo`
          : null;
    }

    for (const [packId, pack] of Object.entries(pricing.creditPacks || {})) {
      const packMultiplier = _normalizeMultiplier(
        _getMapValue(rule.multipliers?.credits, packId),
        1
      );
      const nextAmount = Math.max(0, Math.round(pack.pricing.amount * packMultiplier));
      pack.pricing.amount = nextAmount;
      pack.pricing.display = formatCurrency(nextAmount / cc.subunits, cc);

      const badgeOverride = _getMapValue(rule.badgeOverrides?.creditPacks, packId);
      if (badgeOverride) {
        pack.badge = badgeOverride;
      }
    }

    for (const [addonId, addon] of Object.entries(pricing.addons?.integrations || {})) {
      if (!addon.pricing || addon.pricing.amount <= 0) {
        continue;
      }
      const addonMultiplier = _normalizeMultiplier(
        _getMapValue(rule.multipliers?.addons, addonId),
        1
      );
      const nextAmount = Math.max(0, Math.round(addon.pricing.amount * addonMultiplier));
      addon.pricing.amount = nextAmount;
      addon.pricing.display = formatCurrency(nextAmount / cc.subunits, cc);
    }

    for (const [addonId, addon] of Object.entries(pricing.addons?.features || {})) {
      if (!addon.pricing || addon.pricing.amount <= 0) {
        continue;
      }
      const addonMultiplier = _normalizeMultiplier(
        _getMapValue(rule.multipliers?.addons, addonId),
        1
      );
      const nextAmount = Math.max(0, Math.round(addon.pricing.amount * addonMultiplier));
      addon.pricing.amount = nextAmount;
      addon.pricing.display = formatCurrency(nextAmount / cc.subunits, cc);
    }
  }

  for (const pack of Object.values(pricing.creditPacks || {})) {
    if (!pack?.pricing) {
      continue;
    }
    pack.perCredit = _formatPerCredit(
      pack.pricing.amount,
      pack.credits,
      cc,
      policy.creditPerUnitDecimals
    );
    pack.badge = _applyDiscountLabelMode(pack.badge, policy.discountLabelMode);
  }

  pricing.displayPolicy = {
    ...policy,
    matchedRuleId: rule?.id || null,
    context,
  };

  return pricing;
}

/**
 * Get fully computed pricing for a given country/currency.
 * Returns everything the checkout and billing page need.
 *
 * Output shape:
 *   { currency, currencyConfig, fxRate, pppFactor, countryCode,
 *     trial, tiers, periods (legacy), creditPacks, addons, integrations (legacy) }
 *
 * The `tiers` object contains per-tier pricing for each period:
 *   tiers.starter.prices.monthly = { amount, display }
 *   tiers.starter.prices.quarterly = { amount, display, perMonth }
 */
async function getLocalPricing(env, countryCode, pricingContext = {}) {
  const controls = await getPricingControls(env);
  const currency = COUNTRY_CURRENCY[countryCode] || 'USD';
  const ppp = PPP_FACTORS[countryCode] || PPP_FACTORS._default;
  const cc = CURRENCY_CONFIG[currency] || CURRENCY_CONFIG.USD;

  if (currency === 'USD') {
    const usdPricing = buildUSDPricing(countryCode);
    return _applyPricingControls(usdPricing, controls, countryCode, pricingContext);
  }

  const fxRate = await getLiveRate(env, currency);
  if (!fxRate) {
    logger.warn(`[Pricing] No FX rate for ${currency}, falling back to USD`);
    const usdFallback = buildUSDPricing(countryCode);
    return _applyPricingControls(usdFallback, controls, countryCode, pricingContext);
  }

  const fmt = (cents) => {
    const local = computeLocalPrice(cents, fxRate, ppp);
    return {
      amount: Math.round(local),
      currency: currency.toLowerCase(),
      display: formatCurrency(local / cc.subunits, cc),
    };
  };

  const fmtPerCredit = (cents, credits) => {
    const local = computeLocalPrice(cents, fxRate, ppp);
    return _formatPerCredit(local, credits, cc, controls.displayPolicy.creditPerUnitDecimals);
  };

  // Trial (from pricing-engine TRIAL config)
  const trial = fmt(ENGINE_TRIAL.priceUSD);

  // ── Build tier pricing ──────────────────────────────────────────────
  const tiers = {};
  for (const [tierId, tier] of Object.entries(ENGINE_TIERS)) {
    const prices = {};
    for (const [periodId, period] of Object.entries(ENGINE_PERIODS)) {
      const computed = computePrepaidPrice(tierId, periodId);
      const priceFormatted = fmt(computed.totalUSD);
      const perMonthFormatted =
        computed.perMonthUSD > 0
          ? formatCurrency(computeLocalPrice(computed.perMonthUSD, fxRate, ppp) / cc.subunits, cc)
          : null;
      prices[periodId] = {
        ...priceFormatted,
        months: period.months,
        days: period.months * 30,
        discount: period.discount,
        perMonth: perMonthFormatted ? perMonthFormatted + '/mo' : null,
        savedPercent: period.discount > 0 ? `${Math.round(period.discount * 100)}%` : null,
      };
    }
    tiers[tierId] = {
      ...tier,
      prices,
    };
  }

  // Legacy periods (for backward-compat with old checkout flow)
  const periods = {};
  for (const [key, p] of Object.entries(PLANS.base.periods)) {
    const price = fmt(p.baseUSD);
    const perMonth = Math.round(price.amount / p.months);
    periods[key] = {
      ...price,
      months: p.months,
      days: p.months * 30,
      discount: p.discount,
      perMonth: formatCurrency(perMonth / cc.subunits, cc) + '/mo',
      savedPercent: p.discount > 0 ? `${Math.round(p.discount * 100)}%` : null,
    };
  }

  // Credit packs
  const creditPacks = {};
  for (const [key, pack] of Object.entries(CREDIT_PACKS)) {
    creditPacks[key] = {
      ...pack,
      pricing: fmt(pack.baseUSD),
      perCredit: fmtPerCredit(pack.baseUSD, pack.credits),
    };
  }

  // Integrations (legacy)
  const integrations = {};
  for (const [key, itg] of Object.entries(INTEGRATIONS)) {
    integrations[key] = {
      ...itg,
      pricing:
        itg.baseUSD > 0
          ? fmt(itg.baseUSD)
          : { amount: 0, currency: currency.toLowerCase(), display: 'Free' },
    };
  }

  // Add-ons (from pricing-engine)
  const addons = { integrations: {}, features: {} };
  for (const [key, addon] of Object.entries(ENGINE_ADDONS.integrations || {})) {
    addons.integrations[key] = {
      ...addon,
      pricing:
        addon.monthlyUSD > 0
          ? fmt(addon.monthlyUSD)
          : { amount: 0, currency: currency.toLowerCase(), display: 'Free' },
    };
  }
  for (const [key, addon] of Object.entries(ENGINE_ADDONS.features || {})) {
    addons.features[key] = {
      ...addon,
      pricing: fmt(addon.monthlyUSD),
    };
  }

  const pricing = {
    currency,
    currencyConfig: cc,
    fxRate,
    pppFactor: ppp,
    countryCode,
    trial,
    tiers,
    periods,
    creditPacks,
    integrations,
    addons,
    fxInfo: {
      rate: fxRate,
      ppp: ppp,
      effective: fxRate * ppp,
      cached: true,
    },
  };

  return _applyPricingControls(pricing, controls, countryCode, pricingContext);
}

function buildUSDPricing(countryCode = 'US') {
  const cc = CURRENCY_CONFIG.USD;
  const fmt = (cents) => ({
    amount: cents,
    currency: 'usd',
    display: formatCurrency(cents / 100, cc),
  });

  const trial = fmt(ENGINE_TRIAL.priceUSD);

  // ── Build tier pricing (USD, no conversion) ─────────────────────────
  const tiers = {};
  for (const [tierId, tier] of Object.entries(ENGINE_TIERS)) {
    const prices = {};
    for (const [periodId, period] of Object.entries(ENGINE_PERIODS)) {
      const computed = computePrepaidPrice(tierId, periodId);
      prices[periodId] = {
        amount: computed.totalUSD,
        currency: 'usd',
        display: formatCurrency(computed.totalUSD / 100, cc),
        months: period.months,
        days: period.months * 30,
        discount: period.discount,
        perMonth:
          computed.perMonthUSD > 0 ? formatCurrency(computed.perMonthUSD / 100, cc) + '/mo' : null,
        savedPercent: period.discount > 0 ? `${Math.round(period.discount * 100)}%` : null,
      };
    }
    tiers[tierId] = { ...tier, prices };
  }

  // Legacy periods (backward compat)
  const periods = {};
  for (const [key, p] of Object.entries(PLANS.base.periods)) {
    const price = fmt(p.baseUSD);
    const perMonth = Math.round(price.amount / p.months);
    periods[key] = {
      ...price,
      months: p.months,
      days: p.months * 30,
      discount: p.discount,
      perMonth: formatCurrency(perMonth / 100, cc) + '/mo',
      savedPercent: p.discount > 0 ? `${Math.round(p.discount * 100)}%` : null,
    };
  }

  const creditPacks = {};
  for (const [key, pack] of Object.entries(CREDIT_PACKS)) {
    creditPacks[key] = {
      ...pack,
      pricing: fmt(pack.baseUSD),
      perCredit: _formatPerCredit(
        pack.baseUSD,
        pack.credits,
        cc,
        DEFAULT_PRICING_CONTROL_POLICY.creditPerUnitDecimals
      ),
    };
  }

  const integrations = {};
  for (const [key, itg] of Object.entries(INTEGRATIONS)) {
    integrations[key] = {
      ...itg,
      pricing: itg.baseUSD > 0 ? fmt(itg.baseUSD) : { amount: 0, currency: 'usd', display: 'Free' },
    };
  }

  // Add-ons (from pricing-engine)
  const addons = { integrations: {}, features: {} };
  for (const [key, addon] of Object.entries(ENGINE_ADDONS.integrations || {})) {
    addons.integrations[key] = {
      ...addon,
      pricing:
        addon.monthlyUSD > 0
          ? fmt(addon.monthlyUSD)
          : { amount: 0, currency: 'usd', display: 'Free' },
    };
  }
  for (const [key, addon] of Object.entries(ENGINE_ADDONS.features || {})) {
    addons.features[key] = {
      ...addon,
      pricing: fmt(addon.monthlyUSD),
    };
  }

  return {
    currency: 'USD',
    currencyConfig: cc,
    fxRate: 1,
    pppFactor: 1,
    countryCode,
    trial,
    tiers,
    periods,
    creditPacks,
    integrations,
    addons,
    fxInfo: { rate: 1, ppp: 1, effective: 1, cached: false },
  };
}

function formatCurrency(value, cc) {
  if (value === 0) {
    return `${cc.symbol}0`;
  }
  // Use Intl for proper locale formatting but strip the currency symbol (we add our own)
  try {
    const raw = new Intl.NumberFormat(cc.locale, {
      minimumFractionDigits: value < 1 ? 2 : 0,
      maximumFractionDigits: value < 1 ? 2 : 0,
    }).format(value);
    return `${cc.symbol}${raw}`;
  } catch {
    return `${cc.symbol}${Math.round(value)}`;
  }
}

// =====================================================================
// COUPON HELPERS
// =====================================================================

async function validateCoupon(env, code, purchaseType, period) {
  const coupon = COUPONS[code?.toUpperCase()];
  if (!coupon || !coupon.active) {
    return { valid: false, error: 'Invalid or expired coupon code' };
  }

  // Expiry check
  if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
    return { valid: false, error: 'This coupon has expired' };
  }

  if (!coupon.appliesTo.includes(purchaseType)) {
    return { valid: false, error: `This coupon doesn't apply to ${purchaseType} purchases` };
  }
  if (coupon.periods && period && !coupon.periods.includes(period)) {
    return {
      valid: false,
      error: `This coupon is only valid for ${coupon.periods.join('/')} plans`,
    };
  }

  const usageKey = `coupon-usage:${code.toUpperCase()}`;
  const used = parseInt((await env.KV_ANALYTICS.get(usageKey)) || '0', 10);
  if (coupon.maxUses && used >= coupon.maxUses) {
    return { valid: false, error: 'Coupon usage limit reached' };
  }

  return { valid: true, coupon };
}

async function recordCouponUsage(env, code, email) {
  const { hashKVKey } = await import('../shared/pii-safe.mjs');
  const usageKey = `coupon-usage:${code.toUpperCase()}`;
  const used = parseInt((await env.KV_ANALYTICS.get(usageKey)) || '0', 10);
  await env.KV_ANALYTICS.put(usageKey, String(used + 1));
  const userCouponKey = await hashKVKey(`coupon-user:${code.toUpperCase()}`, email);
  await env.KV_ANALYTICS.put(userCouponKey, new Date().toISOString(), {
    expirationTtl: TTL.COUPON_USAGE,
  });
}

function applyCouponToAmount(coupon, amount) {
  if (coupon.type === 'percent_off') {
    return Math.round(amount * (1 - coupon.value / 100));
  }
  return amount;
}

// =====================================================================
// EXPORTS
// =====================================================================

export {
  // Pricing data
  PLANS,
  CREDIT_PACKS,
  CREDIT_COSTS,
  INTEGRATIONS,
  COUPONS,
  BASE_PRICES_USD,
  PPP_FACTORS,
  COUNTRY_CURRENCY,
  MIN_AMOUNTS,
  CURRENCY_CONFIG,
  PRICING_CONTROL_KV_KEY,
  PRICING_CONTROL_SCHEMA_VERSION,
  DEFAULT_PRICING_CONTROL_POLICY,

  // Dynamic pricing
  getLocalPricing,
  buildUSDPricing,
  getLiveRate,
  computeLocalPrice,
  charmRound,
  getPricingControls,
  savePricingControls,
  sanitizePricingControls,

  // Coupon helpers
  validateCoupon,
  recordCouponUsage,
  applyCouponToAmount,
};

// =====================================================================
// RE-EXPORTS from pricing-engine.mjs (new tier model)
//
// The pricing engine defines the next-generation billing model:
//   - 4 tiers (free/starter/growth/pro) at 5x cheaper than market
//   - Prepaid + postpaid billing models
//   - Enhanced credit packs (5 tiers, micro→enterprise)
//   - Add-on marketplace (integrations, features, bundles)
//   - Trial config ($1/14 days)
//
// These are re-exported so callers can import from either module.
// =====================================================================

export {
  TIERS,
  PERIODS,
  POSTPAID,
  CREDIT_PACKS as ENGINE_CREDIT_PACKS,
  ADDONS,
  TRIAL,
  AUTO_TOPUP_DEFAULTS,
  COMPETITOR_REFERENCE,
  estimatePostpaidCost,
  computeAddonCost,
  buildPricingSummary,
  migrateOldPlan,
} from '../billing/pricing-engine.mjs';

// Also re-export computePrepaidPrice (already imported above for internal use)
export { computePrepaidPrice } from '../billing/pricing-engine.mjs';
