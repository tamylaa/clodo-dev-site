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
  APOLLO: 'apollo',
  PRODUCT_HUNT: 'producthunt',
  HACKER_NEWS: 'hackernews',
  REDDIT: 'reddit',
  GITHUB: 'github',
  MANUAL: 'manual',
});

/** Human-readable source labels for admin UI. */
export const SOURCE_LABELS = Object.freeze({
  [OUTBOUND_SOURCES.APOLLO]: 'Apollo.io',
  [OUTBOUND_SOURCES.PRODUCT_HUNT]: 'Product Hunt',
  [OUTBOUND_SOURCES.HACKER_NEWS]: 'Hacker News',
  [OUTBOUND_SOURCES.REDDIT]: 'Reddit',
  [OUTBOUND_SOURCES.GITHUB]: 'GitHub',
  [OUTBOUND_SOURCES.MANUAL]: 'Manual Import',
});

// ── Prospect Status Lifecycle ───────────────────────────────────────────

/**
 * Status values for lead_sources.status column.
 *
 * Lifecycle: new → enriched → qualified → sent → engaged → converted
 *                                                       └→ rejected
 */
export const PROSPECT_STATUS = Object.freeze({
  NEW: 'new', // Just discovered, not yet enriched
  ENRICHED: 'enriched', // Enrichment pipeline ran (tech stack, traffic)
  QUALIFIED: 'qualified', // Passed score threshold, ready for outreach
  SENT: 'sent', // First outbound email sent
  ENGAGED: 'engaged', // Opened/clicked an email
  CONVERTED: 'converted', // Became a lead/trial/customer
  REJECTED: 'rejected', // Bounced, unsubscribed, or below threshold
});

/** Rejection reasons for PROSPECT_STATUS.REJECTED. */
export const REJECTION_REASONS = Object.freeze({
  BOUNCED: 'bounced',
  UNSUBSCRIBED: 'unsubscribed',
  COMPLAINED: 'complained',
  LOW_SCORE: 'low_score',
  DUPLICATE: 'duplicate',
  PERSONAL_EMAIL: 'personal_email',
  NO_WEBSITE: 'no_website',
});

// ── Discovery Rate Limits ───────────────────────────────────────────────

/** Per-source daily discovery limits. Conservative to stay within free tiers. */
export const DISCOVERY_LIMITS = Object.freeze({
  /** Apollo free tier: 10k records/month ≈ 333/day. Leave 10% margin. */
  APOLLO_DAILY: 300,
  /** Product Hunt: API rate-limited, small batches. */
  PH_DAILY: 50,
  /** HN Algolia: generous limits, but quality filtering reduces volume. */
  HN_DAILY: 100,
  /** Reddit: moderate limits, targeted subreddits only. */
  REDDIT_DAILY: 50,
  /** GitHub: moderate limits. */
  GITHUB_DAILY: 50,
  /** Max total prospects stored per cron run (across all sources). */
  MAX_PER_BATCH: 200,
  /** Minimum prospect score to store (below this = noise). */
  MIN_SCORE: 40,
  /** Max raw_data field size in bytes (truncate API response). */
  MAX_RAW_DATA: 2048,
  /** Max description field length in characters. */
  MAX_DESCRIPTION: 500,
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
  HAS_WEBSITE: 20,
  /** Company is in SaaS/tech/digital vertical. */
  IS_SAAS_TECH: 15,
  /** Employee count in sweet spot (1-200). */
  SWEET_SPOT_SIZE: 10,
  /** Has a discoverable contact email. */
  HAS_CONTACT_EMAIL: 15,
  /** Recently launched or recently active. */
  RECENTLY_ACTIVE: 10,
  /** Domain not already in audit_leads (net-new prospect). */
  NOT_EXISTING_LEAD: 10,
  /** Has a blog or content section (SEO-relevant). */
  HAS_CONTENT: 10,
  /** Uses SEO-relevant tech (WordPress, Shopify, etc.). */
  SEO_TECH_STACK: 10,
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
  PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
  PROSPECT_ENRICHED: 'outbound.prospect_enriched',

  // Marketing → Analytics (via reverse service binding)
  EMAIL_SENT: 'outbound.email_sent',
  EMAIL_OPENED: 'outbound.email_opened',
  EMAIL_CLICKED: 'outbound.email_clicked',
  EMAIL_REPLIED: 'outbound.email_replied',
  EMAIL_BOUNCED: 'outbound.email_bounced',
  EMAIL_COMPLAINED: 'outbound.email_complained',
  UNSUBSCRIBED: 'outbound.unsubscribed',
  PUSH_SENT: 'outbound.push_sent',
  PUSH_OPENED: 'outbound.push_opened',
  PUSH_CLICKED: 'outbound.push_clicked',
  PUSH_FAILED: 'outbound.push_failed',
  WHATSAPP_SENT: 'outbound.whatsapp_sent',
  WHATSAPP_DELIVERED: 'outbound.whatsapp_delivered',
  WHATSAPP_READ: 'outbound.whatsapp_read',
  WHATSAPP_REPLIED: 'outbound.whatsapp_replied',
  WHATSAPP_FAILED: 'outbound.whatsapp_failed',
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
  { day: 1, dailyLimit: 10 },
  { day: 3, dailyLimit: 20 },
  { day: 7, dailyLimit: 35 },
  { day: 14, dailyLimit: 50 },
  { day: 21, dailyLimit: 75 },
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
  MAX_SEQUENCE_STEPS: 3,
  /** Auto-pause campaign if bounce rate exceeds this. */
  MAX_BOUNCE_RATE: 0.05, // 5%
  /** Auto-pause campaign if complaint rate exceeds this. */
  MAX_COMPLAINT_RATE: 0.001, // 0.1%
  /** Minimum hours between emails to same domain. */
  MIN_DOMAIN_GAP_HOURS: 72,
  /**
   * Personal / freemail domains to never send cold emails to.
   * Keep in sync with visibility-marketing PERSONAL_EMAIL_DOMAINS (constants.ts).
   */
  BLOCKED_DOMAINS: Object.freeze([
    'gmail.com',
    'yahoo.com',
    'hotmail.com',
    'outlook.com',
    'aol.com',
    'icloud.com',
    'mail.com',
    'protonmail.com',
    'zoho.com',
    'yandex.com',
    'gmx.com',
    'gmx.de',
    'live.com',
    'msn.com',
    'me.com',
    'hey.com',
    'fastmail.com',
    'inbox.com',
    'web.de',
    'mail.ru',
    'qq.com',
    'yahoo.co.uk',
    'yahoo.co.jp',
    'outlook.de',
    'outlook.fr',
    'pm.me',
    'tutanota.com',
    'cock.li',
    'riseup.net',
  ]),
});

/**
 * Check if an email domain is personal (blocked for cold outreach).
 * Mirrors visibility-marketing isPersonalEmail() for consistency.
 * @param {string} email
 * @returns {boolean}
 */
const _blockedSet = new Set(COMPLIANCE.BLOCKED_DOMAINS);
export function isPersonalEmail(email) {
  if (!email || typeof email !== 'string') {
    return true;
  }
  const domain = email.split('@')[1]?.toLowerCase();
  if (!domain) {
    return true;
  }
  return _blockedSet.has(domain);
}

// ── Industry Keywords ───────────────────────────────────────────────────

/** Keywords that suggest a prospect is in our target market (SaaS/tech/digital). */
export const TARGET_INDUSTRIES = Object.freeze([
  'saas',
  'software',
  'tech',
  'digital',
  'ecommerce',
  'e-commerce',
  'marketing',
  'seo',
  'content',
  'analytics',
  'data',
  'ai',
  'startup',
  'fintech',
  'edtech',
  'healthtech',
  'martech',
  'devtools',
  'developer',
  'cloud',
  'automation',
  'platform',
  'agency',
  'consulting',
  'design',
  'web',
  'mobile',
  'app',
]);

// ── Discovery Rotation — Query pools, subreddit pools, keyword rotation ──

/**
 * HN Algolia query pool. Each cron run advances through this list
 * using KV state. Diversity avoids re-fetching the same results.
 */
export const HN_QUERY_POOL = Object.freeze([
  { query: 'Show HN', tag: 'show_hn' },
  { query: 'Launch HN', tag: 'show_hn' },
  { query: 'startup', tag: 'show_hn' },
  { query: 'open source', tag: 'show_hn' },
  { query: 'SaaS', tag: 'story' },
  { query: 'YC', tag: 'story' },
]);

/**
 * Reddit subreddit pool — pick REDDIT_SUBS_PER_RUN per cron cycle.
 * Avoids hitting the same 4 subs every hour.
 */
export const REDDIT_SUB_POOL = Object.freeze([
  'SaaS',
  'startups',
  'Entrepreneur',
  'sideproject',
  'indiehackers',
  'webdev',
  'InternetIsBeautiful',
  'AlphaandBetausers',
  'RoastMyStartup',
  'growmybusiness',
  'EntrepreneurRideAlong',
  'microsaas',
]);

/** Number of subreddits to scrape per cron run. */
export const REDDIT_SUBS_PER_RUN = 4;

/**
 * Apollo keyword tag groups — rotate one group per cron run.
 */
export const APOLLO_KEYWORD_GROUPS = Object.freeze([
  ['saas', 'software', 'marketing', 'analytics', 'seo', 'ecommerce'],
  ['startup', 'fintech', 'edtech', 'healthtech', 'ai', 'automation'],
  ['devtools', 'cloud', 'platform', 'mobile', 'app', 'data'],
  ['agency', 'consulting', 'design', 'web', 'content', 'martech'],
]);

/** Max pages to fetch from Apollo per run (rate-limit safe). */
export const APOLLO_MAX_PAGES = 3;

/**
 * Score decay — deduct points from prospects with no engagement after N days.
 * Applied during weekly cron. Prevents stale prospects from clogging pipeline.
 *
 * Freshness tiers (inspired by signal-based outbound best practices):
 *   0-7 days:  Immediate — no decay at all
 *   7-30 days: Hot — half decay rate
 *   30+ days:  Stale — full decay rate
 *
 * Engagement awareness: prospects with recent opens/clicks skip decay entirely.
 */
export const SCORE_DECAY = Object.freeze({
  /** Days after enrichment before any decay kicks in. */
  GRACE_PERIOD_DAYS: 7,
  /** Days threshold for "hot" tier — half decay rate. */
  HOT_PERIOD_DAYS: 30,
  /** Points deducted per decay cycle at full rate (weekly). */
  DECAY_POINTS: 5,
  /** Points deducted per cycle during hot period (half rate). */
  HOT_DECAY_POINTS: 2,
  /** Minimum score — below this the prospect is rejected. */
  FLOOR: 20,
  /** Days since last engagement that resets decay protection. */
  ENGAGEMENT_SHIELD_DAYS: 14,
});

/**
 * SEO-specific tools whose removal is a hot intent signal.
 * If a prospect had one of these and it disappears on re-enrichment,
 * it means they removed/replaced an SEO tool → evaluating alternatives.
 */
export const SEO_TOOLS = Object.freeze([
  // WordPress SEO plugins (detectable via HTML class/script patterns)
  'yoast',
  'rank-math',
  'all-in-one-seo',
  // Standalone SEO platforms (verification meta tags / scripts)
  'ahrefs',
  'semrush',
  'moz',
  // Schema / structured data tools
  'schema-pro',
  'json-ld',
  // Search console verification (meta tag removal)
  'google-search-console',
]);

/** Tech stack indicators that suggest SEO relevance. */
export const SEO_RELEVANT_TECH = Object.freeze([
  'wordpress',
  'shopify',
  'woocommerce',
  'magento',
  'squarespace',
  'wix',
  'webflow',
  'ghost',
  'hugo',
  'gatsby',
  'next.js',
  'nuxt',
  'drupal',
  'joomla',
  'contentful',
  'strapi',
  'sanity',
  'hubspot',
  'marketo',
  'mailchimp',
  'intercom',
]);

// ── Foundation Platforms (Backlink Starter Pack) ────────────────────────

/**
 * Curated high-DA platforms where any site can create a profile or listing
 * to build foundational backlinks. Categorised by vertical so prospect
 * reports can surface only the relevant subset.
 *
 * Each entry:
 *   name     — Human-readable platform name
 *   url      — Submission / profile URL
 *   da       — Approximate Domain Authority (for display only)
 *   category — 'developer' | 'startup' | 'design' | 'content' | 'directory' | 'social'
 *   linkType — 'dofollow' | 'nofollow' | 'profile' (most are nofollow/profile but still valuable for brand authority)
 *   effort   — 'low' | 'medium' | 'high' (time to create listing)
 *   tags     — Tech/industry keywords used by getRelevantPlatforms() to match
 */
export const FOUNDATION_PLATFORMS = Object.freeze([
  // ── Developer ──
  {
    name: 'GitHub',
    url: 'https://github.com',
    da: 96,
    category: 'developer',
    linkType: 'profile',
    effort: 'low',
    tags: ['developer', 'saas', 'tech', 'devtools', 'cloud', 'automation'],
  },
  {
    name: 'Dev.to',
    url: 'https://dev.to',
    da: 90,
    category: 'developer',
    linkType: 'dofollow',
    effort: 'medium',
    tags: ['developer', 'tech', 'devtools', 'saas', 'cloud'],
  },
  {
    name: 'Stack Overflow',
    url: 'https://stackoverflow.com',
    da: 94,
    category: 'developer',
    linkType: 'nofollow',
    effort: 'medium',
    tags: ['developer', 'tech', 'devtools'],
  },
  {
    name: 'HackerNoon',
    url: 'https://hackernoon.com',
    da: 82,
    category: 'developer',
    linkType: 'dofollow',
    effort: 'high',
    tags: ['developer', 'tech', 'startup', 'saas', 'ai'],
  },

  // ── Startup / Business ──
  {
    name: 'Crunchbase',
    url: 'https://www.crunchbase.com',
    da: 91,
    category: 'startup',
    linkType: 'nofollow',
    effort: 'low',
    tags: ['startup', 'saas', 'fintech', 'tech', 'ai'],
  },
  {
    name: 'Product Hunt',
    url: 'https://www.producthunt.com',
    da: 90,
    category: 'startup',
    linkType: 'dofollow',
    effort: 'medium',
    tags: ['startup', 'saas', 'tech', 'devtools', 'ai', 'app', 'mobile'],
  },
  {
    name: 'AngelList',
    url: 'https://angel.co',
    da: 88,
    category: 'startup',
    linkType: 'nofollow',
    effort: 'low',
    tags: ['startup', 'saas', 'fintech', 'tech'],
  },
  {
    name: 'F6S',
    url: 'https://www.f6s.com',
    da: 70,
    category: 'startup',
    linkType: 'dofollow',
    effort: 'low',
    tags: ['startup', 'saas', 'tech'],
  },
  {
    name: 'BetaList',
    url: 'https://betalist.com',
    da: 65,
    category: 'startup',
    linkType: 'dofollow',
    effort: 'low',
    tags: ['startup', 'saas', 'app', 'tech'],
  },

  // ── Content / Publishing ──
  {
    name: 'Medium',
    url: 'https://medium.com',
    da: 95,
    category: 'content',
    linkType: 'nofollow',
    effort: 'low',
    tags: ['content', 'marketing', 'startup', 'saas', 'tech', 'seo'],
  },
  {
    name: 'Blogger',
    url: 'https://www.blogger.com',
    da: 99,
    category: 'content',
    linkType: 'dofollow',
    effort: 'low',
    tags: ['content', 'marketing', 'web'],
  },
  {
    name: 'Substack',
    url: 'https://substack.com',
    da: 88,
    category: 'content',
    linkType: 'dofollow',
    effort: 'medium',
    tags: ['content', 'marketing', 'startup', 'seo'],
  },
  {
    name: 'Hashnode',
    url: 'https://hashnode.com',
    da: 78,
    category: 'content',
    linkType: 'dofollow',
    effort: 'low',
    tags: ['developer', 'tech', 'devtools', 'content'],
  },

  // ── Design / Creative ──
  {
    name: 'Dribbble',
    url: 'https://dribbble.com',
    da: 92,
    category: 'design',
    linkType: 'nofollow',
    effort: 'medium',
    tags: ['design', 'agency', 'web', 'app', 'mobile'],
  },
  {
    name: 'Behance',
    url: 'https://www.behance.net',
    da: 93,
    category: 'design',
    linkType: 'nofollow',
    effort: 'medium',
    tags: ['design', 'agency', 'web'],
  },
  {
    name: 'Pixabay',
    url: 'https://pixabay.com',
    da: 89,
    category: 'design',
    linkType: 'profile',
    effort: 'low',
    tags: ['design', 'content', 'web'],
  },
  {
    name: 'Pexels',
    url: 'https://www.pexels.com',
    da: 88,
    category: 'design',
    linkType: 'profile',
    effort: 'low',
    tags: ['design', 'content', 'web'],
  },

  // ── Directories ──
  {
    name: 'G2',
    url: 'https://www.g2.com',
    da: 89,
    category: 'directory',
    linkType: 'dofollow',
    effort: 'medium',
    tags: ['saas', 'software', 'tech', 'devtools'],
  },
  {
    name: 'Capterra',
    url: 'https://www.capterra.com',
    da: 88,
    category: 'directory',
    linkType: 'nofollow',
    effort: 'medium',
    tags: ['saas', 'software', 'tech'],
  },
  {
    name: 'AlternativeTo',
    url: 'https://alternativeto.net',
    da: 78,
    category: 'directory',
    linkType: 'dofollow',
    effort: 'low',
    tags: ['saas', 'software', 'tech', 'app'],
  },
  {
    name: 'SaaSHub',
    url: 'https://www.saashub.com',
    da: 59,
    category: 'directory',
    linkType: 'dofollow',
    effort: 'low',
    tags: ['saas', 'software', 'startup'],
  },

  // ── Social / Community ──
  {
    name: 'LinkedIn',
    url: 'https://www.linkedin.com',
    da: 98,
    category: 'social',
    linkType: 'nofollow',
    effort: 'low',
    tags: ['startup', 'saas', 'marketing', 'consulting', 'agency', 'tech'],
  },
  {
    name: 'Reddit',
    url: 'https://www.reddit.com',
    da: 97,
    category: 'social',
    linkType: 'nofollow',
    effort: 'medium',
    tags: ['developer', 'tech', 'saas', 'startup', 'marketing'],
  },
  {
    name: 'Quora',
    url: 'https://www.quora.com',
    da: 93,
    category: 'social',
    linkType: 'nofollow',
    effort: 'medium',
    tags: ['marketing', 'seo', 'content', 'tech', 'startup', 'consulting'],
  },
  {
    name: 'Indie Hackers',
    url: 'https://www.indiehackers.com',
    da: 72,
    category: 'social',
    linkType: 'dofollow',
    effort: 'medium',
    tags: ['startup', 'saas', 'developer', 'devtools'],
  },
]);

/**
 * Return FOUNDATION_PLATFORMS entries relevant to a prospect's tech stack / industry.
 *
 * Matching logic:
 *   1. Lowercase each techStack entry and primaryTopic
 *   2. For each platform, check if any platform tag appears in the
 *      combined prospect signal set
 *   3. Platforms with at least one matching tag are included
 *   4. Sorted by DA descending, capped at `limit`
 *
 * @param {{ techStack?: string[], primaryTopic?: string }} prospectSignals
 * @param {number} [limit=8]
 * @returns {typeof FOUNDATION_PLATFORMS}
 */
export function getRelevantPlatforms(prospectSignals = {}, limit = 8) {
  const { techStack = [], primaryTopic = '' } = prospectSignals;

  // Build signal set from tech stack + primary topic + TARGET_INDUSTRIES overlap
  const signals = new Set();
  for (const t of techStack) {
    const lower = typeof t === 'string' ? t.toLowerCase() : '';
    if (lower) {
      signals.add(lower);
    }
    // Also map common tech to vertical tags
    for (const industry of TARGET_INDUSTRIES) {
      if (lower.includes(industry) || industry.includes(lower)) {
        signals.add(industry);
      }
    }
  }
  if (primaryTopic) {
    const topicLower = primaryTopic.toLowerCase();
    signals.add(topicLower);
    for (const industry of TARGET_INDUSTRIES) {
      if (topicLower.includes(industry) || industry.includes(topicLower)) {
        signals.add(industry);
      }
    }
  }

  // If no signals at all, return top platforms by DA (fallback)
  if (signals.size === 0) {
    return FOUNDATION_PLATFORMS.slice()
      .sort((a, b) => b.da - a.da)
      .slice(0, limit);
  }

  const matched = FOUNDATION_PLATFORMS.filter((p) => p.tags.some((tag) => signals.has(tag)));

  // Sort by DA descending
  matched.sort((a, b) => b.da - a.da);

  return matched.slice(0, limit);
}

// ── Qualification & Intent Bands (stable Matrikz contract dimensions) ──────

/**
 * Score → qualification band labels.
 * Used as the `qualificationBand` field on OUTBOUND_PROSPECT_ENRICHED events.
 * Marketer's materializeGrowthSignalsFromEvent() reads this to set signal evidence.
 */
export const QUALIFICATION_BANDS = Object.freeze({
  HOT: 'hot',             // score >= 80
  WARM: 'warm',           // score 60-79
  QUALIFIED: 'qualified', // score 40-59
  BELOW: 'below_threshold', // score < 40
});

/**
 * Intent strength band labels.
 * Derived from: tech-stack delta, recent launch signal, SEO engagement.
 * Used as the `intentBand` field on OUTBOUND_PROSPECT_ENRICHED events.
 */
export const INTENT_BANDS = Object.freeze({
  HIGH: 'high_intent',    // tool churn OR recent launch OR strong audit engagement
  MODERATE: 'moderate_intent', // SEO tech present, content site
  PASSIVE: 'passive',     // minimal signals detected
});

/**
 * Derive a qualification band label from a numeric prospect score.
 * @param {number|null|undefined} score
 * @returns {string}
 */
export function deriveQualificationBandFromScore(score) {
  const s = Number(score ?? 0);
  if (s >= 80) return QUALIFICATION_BANDS.HOT;
  if (s >= 60) return QUALIFICATION_BANDS.WARM;
  if (s >= 40) return QUALIFICATION_BANDS.QUALIFIED;
  return QUALIFICATION_BANDS.BELOW;
}

// ── ICP Pattern KV Keys (per-tenant) ─────────────────────────────────────────

/**
 * KV key prefix for per-tenant ICP pattern summaries.
 * Full key: `ICP_PATTERN_KV_PREFIX + siteId`
 * Written weekly by _computeIcpPatternSummary() in scheduled-handler.mjs.
 */
export const ICP_PATTERN_KV_PREFIX = 'outbound:icp:pattern:';

/**
 * KV key prefix for per-tenant conversion summaries.
 * Full key: `CONVERSION_SUMMARY_KV_PREFIX + siteId`
 * Replaces global `outbound:campaign:conversion-summary`.
 */
export const CONVERSION_SUMMARY_KV_PREFIX = 'outbound:campaign:conversion-summary:';

// ── Matrikz / Growth-Agent Output Contract Dimensions ────────────────────────

/**
 * Stable, versioned dimension names exposed on OUTBOUND_PROSPECT_ENRICHED payloads
 * for downstream growth-agent signal routing. Never add ML embeddings or raw vectors
 * here — only human-readable categorical labels.
 */
export const MATRIKZ_CONTRACT_DIMENSIONS = Object.freeze({
  CLUSTER_LABEL: 'cluster_label',
  SOURCE: 'source',
  QUALIFICATION_BAND: 'qualification_band',
  INTENT_BAND: 'intent_band',
  OUTCOME_STAGE: 'outcome_stage',
});

// ── Manual Suppression Reasons ────────────────────────────────────────────────

/**
 * Valid `reason` values for manual suppressions added via
 * POST /admin/outbound/suppression/import.
 * These extend the existing program-generated reasons
 * ('bounced', 'unsubscribed', 'complained') that live in suppression_list.
 */
export const MANUAL_SUPPRESSION_REASONS = Object.freeze({
  MANUAL_DNC: 'manual_dnc',             // Explicit do-not-contact from operator
  COMPETITOR_CUSTOMER: 'competitor_customer', // Currently a competitor's customer
  EXISTING_CUSTOMER: 'existing_customer', // Already a paying/active customer
});
