/**
 * Shopify App Constants
 *
 * Single source of truth for ALL magic numbers, strings, and thresholds
 * used across the shopify-app worker. No more scattered literals.
 *
 * Categories:
 *   - APP_IDENTITY: Names, URLs, branding
 *   - KV_TTL: All KV expiration values (seconds)
 *   - SEO_THRESHOLDS: Content length/quality thresholds
 *   - SCORING: Health score weights and grade cutoffs
 *   - PAGINATION: Default page sizes and limits
 *   - RATE_LIMIT: Rate-limiting configuration
 *   - CRON: Scheduled extraction intervals
 *   - TEMPLATE: Template-generator defaults
 *
 * Design principles:
 *   1. Every number that appears in more than one place belongs here
 *   2. Grouped by domain, not by file
 *   3. Comments explain WHY the value is what it is
 *   4. Plans/prices stay in plans.mjs (they ARE the source of truth)
 *
 * @module config/constants
 */

import { PLANS } from '../billing/plans.mjs';

/* ─── App Identity ────────────────────────────────────────── */

/** Display name shown in titles, privacy/TOS pages, subscription charges. */
export const APP_NAME = 'AXEO';

/** Static privacy policy / TOS date — update on actual policy changes, not every request. */
export const POLICY_LAST_UPDATED = '2026-03-01';

/** Default Shopify API version — keep current (within 1 year of release). */
export const DEFAULT_API_VERSION = '2025-01';

/** Used in HTML <title> tags and onboarding. */
export const APP_TITLE_SETUP = `Setup — ${APP_NAME}`;

/**
 * Require APP_URL from env — never silently fall back.
 * In dev this is set in wrangler.toml [vars]; in prod it's a secret or var.
 *
 * @param {{ APP_URL?: string }} env
 * @returns {string}
 * @throws {Error} if APP_URL is missing
 */
export function requireAppUrl(env) {
  if (!env?.APP_URL) {
    throw new Error(
      'APP_URL environment variable is required. Set it in wrangler.toml [vars] or via wrangler secret.'
    );
  }
  return env.APP_URL;
}

/**
 * Build a dynamic subscription charge name from plan data.
 * Replaces hardcoded `SEO Visibility Analytics — Starter` strings.
 *
 * @param {{ name: string }} plan
 * @returns {string}
 */
export function subscriptionChargeName(plan) {
  return `${APP_NAME} — ${plan.name}`;
}

/**
 * Build a billing summary line for TOS from the PLANS source of truth.
 * e.g. "Starter ($9/mo), Growth ($19/mo), and Pro ($49/mo)"
 *
 * @returns {string}
 */
export function planPricingSummary() {
  const entries = Object.values(PLANS);
  if (entries.length === 0) return '';
  if (entries.length === 1) return `${entries[0].name} ($${entries[0].price}/mo)`;
  const last = entries[entries.length - 1];
  const rest = entries.slice(0, -1).map(p => `${p.name} ($${p.price}/mo)`).join(', ');
  return `${rest}, and ${last.name} ($${last.price}/mo)`;
}

/**
 * Trial days (derived from plans — all plans share the same trial length).
 */
export const TRIAL_DAYS = Object.values(PLANS)[0]?.trialDays ?? 5;

/* ─── KV TTL Values (seconds) ─────────────────────────────── */

/**
 * Named TTL constants — every `expirationTtl` in the codebase must
 * reference one of these instead of a bare `86400 * N`.
 */
export const KV_TTL = Object.freeze({
  /** OAuth nonce / GSC CSRF state: short-lived, 10 minutes. */
  NONCE: 600,

  /** Extraction status while running: auto-expire in 1 hour (crash recovery). */
  EXTRACTION_RUNNING: 3600,

  /** Extraction status after completion: kept for 1 day. */
  EXTRACTION_COMPLETE: 86400,

  /** Extraction error status: kept for 1 hour then retryable. */
  EXTRACTION_ERROR: 3600,

  /** Data-stale flag set by webhooks: expire in 1 day. */
  DATA_STALE: 86400,

  /** Shopify data cache (products/pages/collections): 30 days. */
  SHOPIFY_DATA: 86400 * 30,

  /** AI analysis results: 7 days. */
  ANALYTICS_DATA: 86400 * 7,

  /** Long-lived data (sessions, settings, subscriptions, tokens, onboarding): 1 year. */
  PERSISTENT: 86400 * 365,

  /** Webhook change-log entries: 90 days. */
  CHANGE_LOG: 86400 * 90,

  /** GDPR: uninstall record kept for 60 days per Shopify requirements. */
  GDPR_UNINSTALL: 86400 * 60,

  /** Template generator cache: 30 days (re-generated weekly). */
  TEMPLATE_CACHE: 86400 * 30,
});

/* ─── SEO Thresholds ──────────────────────────────────────── */

/**
 * Content-quality thresholds used in scoring and opportunity detection.
 * Referenced by computeHealthScore(), scoreProduct(), extractTopOpportunities().
 */
export const SEO = Object.freeze({
  /** Minimum SEO title length to count as "present" (chars). */
  MIN_TITLE_LENGTH: 20,

  /** Minimum meta description length to count as "present" (chars). */
  MIN_DESCRIPTION_LENGTH: 50,

  /** Minimum body content to count as adequate (chars). */
  MIN_BODY_LENGTH: 100,

  /** Minimum URL handle length (chars). */
  MIN_HANDLE_LENGTH: 3,

  /** Ideal SEO title range (chars). */
  IDEAL_TITLE_MIN: 50,
  IDEAL_TITLE_MAX: 60,

  /** Ideal meta description range (chars). */
  IDEAL_DESC_MIN: 120,
  IDEAL_DESC_MAX: 160,
});

/* ─── Health Score Weights ────────────────────────────────── */

export const SCORING = Object.freeze({
  /** Baseline score when products exist. */
  BASELINE: 50,

  /** Points allocated to title optimization. */
  TITLE_WEIGHT: 20,

  /** Points allocated to description optimization. */
  DESCRIPTION_WEIGHT: 20,

  /** Points allocated to image alt text. */
  IMAGE_ALT_WEIGHT: 15,

  /** Bonus points when GSC is connected. */
  GSC_BONUS: 15,

  /** How many alt-text points to deduct from baseline for normalization. */
  IMAGE_ALT_BASELINE_DEDUCT: 7,

  /** Grade letter cutoffs: A ≥ 80, B ≥ 60, C ≥ 40, D ≥ 20, else F. */
  GRADE_A: 80,
  GRADE_B: 60,
  GRADE_C: 40,
  GRADE_D: 20,
});

/* ─── Product Score Deductions ────────────────────────────── */

export const PRODUCT_SCORE = Object.freeze({
  /** Perfect product starts at this score. */
  MAX: 100,

  /** Deducted for missing/short SEO title. */
  MISSING_TITLE: 25,

  /** Deducted for missing/short meta description. */
  MISSING_DESCRIPTION: 25,

  /** Deducted per missing alt text (capped). */
  MISSING_ALT_PER_IMAGE: 5,

  /** Maximum total deduction for missing alts. */
  MISSING_ALT_CAP: 25,

  /** Deducted for missing/short URL handle. */
  BAD_HANDLE: 10,

  /** Deducted for thin body content. */
  THIN_CONTENT: 15,
});

/* ─── Pagination ──────────────────────────────────────────── */

export const PAGINATION = Object.freeze({
  /** Default page size for list endpoints. */
  DEFAULT_LIMIT: 20,

  /** Maximum allowed page size. */
  MAX_LIMIT: 50,

  /** Maximum opportunities shown on dashboard. */
  MAX_OPPORTUNITIES: 20,

  /** Top opportunities shown in dashboard summary. */
  DASHBOARD_TOP_OPPORTUNITIES: 10,
});

/* ─── Rate Limiting ───────────────────────────────────────── */

export const RATE_LIMIT = Object.freeze({
  /** Window duration in seconds. */
  WINDOW_SECONDS: 60,

  /** Maximum requests per shop per window. */
  MAX_REQUESTS: 120,
});

/* ─── CORS ────────────────────────────────────────────────── */

export const CORS = Object.freeze({
  /** How long browsers cache preflight results (seconds). */
  MAX_AGE: 86400,

  /** Allowed origins for API responses. */
  ALLOWED_ORIGINS: [
    'https://admin.shopify.com',
    'https://*.myshopify.com',
  ],
});

/* ─── Shopify API Pacing ──────────────────────────────────── */

export const SHOPIFY_API = Object.freeze({
  /** Delay between sequential Shopify API calls (ms) to respect rate limits. */
  FETCH_DELAY_MS: 250,

  /** Maximum retries on 429 Too Many Requests. */
  MAX_RETRIES: 3,

  /** Backoff base for retries (ms). */
  RETRY_BACKOFF_MS: 1000,
});

/* ─── GSC ─────────────────────────────────────────────────── */

export const GSC = Object.freeze({
  /** GSC data has a ~3-day processing delay. */
  DATA_DELAY_DAYS: 3,
});

/* ─── Webhook Deduplication ───────────────────────────────── */

export const WEBHOOK_DEDUP = Object.freeze({
  /** TTL for webhook dedup keys (seconds). */
  TTL: 300,
});

/* ─── Content Audit Limits (per plan) ─────────────────────── */

export const CONTENT_AUDIT = Object.freeze({
  STARTER_PRODUCTS: 10,
  STARTER_PAGES: 5,
  GROWTH_PRODUCTS: 30,
  GROWTH_PAGES: 15,
  PRO_PRODUCTS: 50,
  PRO_PAGES: 30,
});

/* ─── GDPR: All shop-scoped KV keys that must be deleted ─── */

export const GDPR_SHOP_KEYS = Object.freeze([
  'settings',
  'analytics-data',
  'shopify-data',
  'change-log',
  'improvements-index',
  'improvement-records',
  'patterns',
  'broken-links',
  'data-stale',
  'webhooks-registered',
  'uninstalled',
  'extraction-status',
  'content-audit',
  'pagespeed-data',
  'content-rewrites',
  'generated-schemas',
  'gsc-tokens',
  'recommendation-log',
  'onboarding',
  'seo-snapshot-latest',
  'seo-snapshot-previous',
  'ai-visibility-report',
  'flow-triggers',
  'seo-alerts',
  'seo-gen-queue',
  'launch-reports',
  'metafield-writes',
  'last-weekly-digest',
  'extraction-requested',
]);

/* ─── Extraction retry ────────────────────────────────────── */

export const EXTRACTION = Object.freeze({
  /** Maximum extraction retries before giving up. */
  MAX_RETRIES: 2,

  /** Retry backoff base (ms). */
  RETRY_BACKOFF_MS: 5000,
});

/* ─── Cron / Scheduled Extraction ─────────────────────────── */

export const CRON = Object.freeze({
  /** Minimum elapsed time before re-extracting a daily shop (ms). */
  DAILY_MIN_INTERVAL_MS: 23 * 3600 * 1000,

  /** Minimum elapsed time before re-extracting a weekly shop (ms). */
  WEEKLY_MIN_INTERVAL_MS: 6 * 24 * 3600 * 1000,

  /** UTC day-of-week for weekly extraction (0 = Sunday). */
  WEEKLY_DAY: 0,
});

/* ─── Template Generator ─────────────────────────────────── */

export const TEMPLATE = Object.freeze({
  /** Minimum improvement records needed to generate templates. */
  MIN_RECORDS: 5,

  /** How often templates are regenerated (ms). 7 days. */
  UPDATE_INTERVAL_MS: 7 * 24 * 3600 * 1000,

  /** Lookback window for loading impact summaries (days). */
  LOOKBACK_DAYS: 365,

  /** Default benchmarks when no store data is available. */
  DEFAULT_TITLE_LENGTH: 55,
  DEFAULT_DESCRIPTION_LENGTH: 140,
  DEFAULT_BODY_WORD_COUNT: 300,
  DEFAULT_IMAGE_COUNT: 3,
});

/* ─── Frontend (product score color thresholds) ───────────── */

export const UI = Object.freeze({
  /** Score >= this is green (success). */
  SCORE_GOOD: 75,

  /** Score >= this but < SCORE_GOOD is yellow (warning). */
  SCORE_OK: 50,

  /** Recent improvements shown on dashboard. */
  DASHBOARD_RECENT_IMPROVEMENTS: 5,

  /** Top patterns shown on dashboard. */
  DASHBOARD_TOP_PATTERNS: 3,
});

/* ─── Webhook Handler ─────────────────────────────────────── */

export const WEBHOOK = Object.freeze({
  /** Maximum entries in the change log per shop. */
  MAX_CHANGE_LOG: 100,
});
