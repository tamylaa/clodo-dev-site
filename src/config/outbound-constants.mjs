/**
 * Outbound Constants — Configuration for prospect discovery & cold outreach.
 *
 * Centralises source definitions, status lifecycles, rate limits,
 * scoring criteria, event names, warmup schedules, and compliance
 * thresholds used by the outbound campaign system.
 *
 * Used by:
 *   `src/outbound/prospect-discovery.mjs`  (discovery engine)
 *   `src/outbound/enrichment.mjs`          (enrichment pipeline, Phase 4)
 *   `src/workers/scheduled-handler.mjs`    (cron integration)
 *   `src/workers/index-notification.mjs`   (admin endpoints)
 *   `src/platform/event-bus.mjs`           (event definitions)
 *
 * @module config/outbound-constants
 */

// ── Data Sources ────────────────────────────────────────────────────────

/** All supported prospect discovery sources. */
export const OUTBOUND_SOURCES = Object.freeze({
  APOLLO:       'apollo',
  PRODUCT_HUNT: 'producthunt',
  HACKER_NEWS:  'hackernews',
  REDDIT:       'reddit',
  GITHUB:       'github',
  MANUAL:       'manual',
});

/** Human-readable source labels for admin UI. */
export const SOURCE_LABELS = Object.freeze({
  [OUTBOUND_SOURCES.APOLLO]:       'Apollo.io',
  [OUTBOUND_SOURCES.PRODUCT_HUNT]: 'Product Hunt',
  [OUTBOUND_SOURCES.HACKER_NEWS]:  'Hacker News',
  [OUTBOUND_SOURCES.REDDIT]:       'Reddit',
  [OUTBOUND_SOURCES.GITHUB]:       'GitHub',
  [OUTBOUND_SOURCES.MANUAL]:       'Manual Import',
});

// ── Prospect Status Lifecycle ───────────────────────────────────────────

/**
 * Status values for lead_sources.status column.
 *
 * Lifecycle: new → enriched → qualified → sent → engaged → converted
 *                                                       └→ rejected
 */
export const PROSPECT_STATUS = Object.freeze({
  NEW:        'new',        // Just discovered, not yet enriched
  ENRICHED:   'enriched',   // Enrichment pipeline ran (tech stack, traffic)
  QUALIFIED:  'qualified',  // Passed score threshold, ready for outreach
  SENT:       'sent',       // First outbound email sent
  ENGAGED:    'engaged',    // Opened/clicked an email
  CONVERTED:  'converted',  // Became a lead/trial/customer
  REJECTED:   'rejected',   // Bounced, unsubscribed, or below threshold
});

/** Rejection reasons for PROSPECT_STATUS.REJECTED. */
export const REJECTION_REASONS = Object.freeze({
  BOUNCED:       'bounced',
  UNSUBSCRIBED:  'unsubscribed',
  LOW_SCORE:     'low_score',
  DUPLICATE:     'duplicate',
  PERSONAL_EMAIL:'personal_email',
  NO_WEBSITE:    'no_website',
});

// ── Discovery Rate Limits ───────────────────────────────────────────────

/** Per-source daily discovery limits. Conservative to stay within free tiers. */
export const DISCOVERY_LIMITS = Object.freeze({
  /** Apollo free tier: 10k records/month ≈ 333/day. Leave 10% margin. */
  APOLLO_DAILY:     300,
  /** Product Hunt: API rate-limited, small batches. */
  PH_DAILY:          50,
  /** HN Algolia: generous limits, but quality filtering reduces volume. */
  HN_DAILY:         100,
  /** Reddit: moderate limits, targeted subreddits only. */
  REDDIT_DAILY:      50,
  /** GitHub: moderate limits. */
  GITHUB_DAILY:      50,
  /** Max total prospects stored per cron run (across all sources). */
  MAX_PER_BATCH:    200,
  /** Minimum prospect score to store (below this = noise). */
  MIN_SCORE:         40,
  /** Max raw_data field size in bytes (truncate API response). */
  MAX_RAW_DATA:    2048,
  /** Max description field length in characters. */
  MAX_DESCRIPTION:  500,
});

// ── Prospect Scoring ────────────────────────────────────────────────────

/**
 * Scoring criteria for prospect quality assessment.
 * Total max: 100. Threshold for qualification: 50+.
 *
 * Each criterion has a weight that's additive.
 */
export const SCORING_CRITERIA = Object.freeze({
  /** Has a real website with content (not parked/empty). */
  HAS_WEBSITE:          20,
  /** Company is in SaaS/tech/digital vertical. */
  IS_SAAS_TECH:         15,
  /** Employee count in sweet spot (1-200). */
  SWEET_SPOT_SIZE:      10,
  /** Has a discoverable contact email. */
  HAS_CONTACT_EMAIL:    15,
  /** Recently launched or recently active. */
  RECENTLY_ACTIVE:      10,
  /** Domain not already in audit_leads (net-new prospect). */
  NOT_EXISTING_LEAD:    10,
  /** Has a blog or content section (SEO-relevant). */
  HAS_CONTENT:          10,
  /** Uses SEO-relevant tech (WordPress, Shopify, etc.). */
  SEO_TECH_STACK:       10,
});

/** Minimum score to promote from 'enriched' → 'qualified'. */
export const QUALIFICATION_THRESHOLD = 50;

// ── Event Names ─────────────────────────────────────────────────────────

/**
 * All outbound-specific event types emitted across the event bus.
 *
 * Direction: analytics → marketing (discovery/enrichment)
 *            marketing → analytics (delivery tracking)
 */
export const OUTBOUND_EVENTS = Object.freeze({
  // Analytics → Marketing
  PROSPECT_DISCOVERED:  'outbound.prospect_discovered',
  PROSPECT_ENRICHED:    'outbound.prospect_enriched',

  // Marketing → Analytics (via reverse service binding)
  EMAIL_SENT:           'outbound.email_sent',
  EMAIL_OPENED:         'outbound.email_opened',
  EMAIL_CLICKED:        'outbound.email_clicked',
  EMAIL_REPLIED:        'outbound.email_replied',
  EMAIL_BOUNCED:        'outbound.email_bounced',
  UNSUBSCRIBED:         'outbound.unsubscribed',
});

// ── Warmup Schedule (reference only — authoritative source is campaign DB) ──

/**
 * Default warmup schedule for reference / scoring / documentation.
 *
 * ⚠️  The AUTHORITATIVE warmup schedule lives on each campaign row
 *     in the marketing worker's D1 database (`outbound_campaigns.warmup_schedule`).
 *     This constant is only used by the analytics worker for prospect scoring
 *     and admin dashboard display.
 *
 * Each entry: { day, dailyLimit }
 * Between entries, use the most recent dailyLimit.
 */
export const WARMUP_SCHEDULE = Object.freeze([
  { day:  1, dailyLimit:  10 },
  { day:  3, dailyLimit:  20 },
  { day:  7, dailyLimit:  35 },
  { day: 14, dailyLimit:  50 },
  { day: 21, dailyLimit:  75 },
  { day: 30, dailyLimit: 100 },
]);

/**
 * Get the daily send limit for a given warmup day.
 * @param {number} currentDay — Days since campaign started
 * @param {Object[]} [schedule=WARMUP_SCHEDULE] — Warmup schedule to use
 * @returns {number} Maximum daily sends
 */
export function getWarmupLimit(currentDay, schedule = WARMUP_SCHEDULE) {
  let limit = schedule[0].dailyLimit;
  for (const step of schedule) {
    if (currentDay >= step.day) {
      limit = step.dailyLimit;
    } else {
      break;
    }
  }
  return limit;
}

// ── Compliance Thresholds ───────────────────────────────────────────────

export const COMPLIANCE = Object.freeze({
  /** Max cold emails per sequence (CAN-SPAM best practice). */
  MAX_SEQUENCE_STEPS:     3,
  /** Auto-pause campaign if bounce rate exceeds this. */
  MAX_BOUNCE_RATE:       0.05,    // 5%
  /** Auto-pause campaign if complaint rate exceeds this. */
  MAX_COMPLAINT_RATE:    0.001,   // 0.1%
  /** Minimum hours between emails to same domain. */
  MIN_DOMAIN_GAP_HOURS:  72,
  /** Personal email domains to never send cold emails to. */
  BLOCKED_DOMAINS: Object.freeze([
    'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com',
    'aol.com', 'icloud.com', 'mail.com', 'protonmail.com',
    'zoho.com', 'yandex.com', 'gmx.com', 'live.com',
    'me.com', 'msn.com', 'inbox.com', 'fastmail.com',
  ]),
});

/**
 * Check if an email domain is personal (blocked for cold outreach).
 * @param {string} email
 * @returns {boolean}
 */
export function isPersonalEmail(email) {
  if (!email || typeof email !== 'string') return true;
  const domain = email.split('@')[1]?.toLowerCase();
  if (!domain) return true;
  return COMPLIANCE.BLOCKED_DOMAINS.includes(domain);
}

// ── Industry Keywords ───────────────────────────────────────────────────

/** Keywords that suggest a prospect is in our target market (SaaS/tech/digital). */
export const TARGET_INDUSTRIES = Object.freeze([
  'saas', 'software', 'tech', 'digital', 'ecommerce', 'e-commerce',
  'marketing', 'seo', 'content', 'analytics', 'data', 'ai',
  'startup', 'fintech', 'edtech', 'healthtech', 'martech',
  'devtools', 'developer', 'cloud', 'automation', 'platform',
  'agency', 'consulting', 'design', 'web', 'mobile', 'app',
]);

/** Tech stack indicators that suggest SEO relevance. */
export const SEO_RELEVANT_TECH = Object.freeze([
  'wordpress', 'shopify', 'woocommerce', 'magento', 'squarespace',
  'wix', 'webflow', 'ghost', 'hugo', 'gatsby', 'next.js', 'nuxt',
  'drupal', 'joomla', 'contentful', 'strapi', 'sanity',
  'hubspot', 'marketo', 'mailchimp', 'intercom',
]);
