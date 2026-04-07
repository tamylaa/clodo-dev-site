/**
 * Audit Constants — Configuration for free audit funnel & lead capture.
 *
 * Centralises rate limits, scoring thresholds, contact extraction rules,
 * information-ladder tiers, and funnel attribution values used by
 * `free-audit.mjs`, `contact-extractor.mjs`, `topic-extractor.mjs`,
 * and the re-audit cron job in `scheduled-handler.mjs`.
 *
 * @module config/audit-constants
 */

// ── Rate Limits ─────────────────────────────────────────────────────────

/** Max audits per IP per window. */
export const AUDIT_RATE_LIMIT = 10;

/** Rate-limit window in seconds (1 hour). */
export const AUDIT_RATE_WINDOW = 3600;

// ── Scoring & Grading ───────────────────────────────────────────────────

/** Grade thresholds (score → letter). */
export const GRADE_THRESHOLDS = Object.freeze([
  { min: 90, grade: 'A', label: 'Excellent' },
  { min: 80, grade: 'B', label: 'Good' },
  { min: 70, grade: 'C', label: 'Needs work' },
  { min: 50, grade: 'D', label: 'Poor' },
  { min: 0, grade: 'F', label: 'Critical' },
]);

/** Grade colours used in UI and emails. */
export const GRADE_COLORS = Object.freeze({
  A: '#22c55e',
  B: '#84cc16',
  C: '#eab308',
  D: '#f97316',
  F: '#ef4444',
});

// ── Information Ladder ──────────────────────────────────────────────────

/**
 * Three-tier progressive disclosure model.
 *
 * Level 1 (Public audit)  — on-page HTML checks + topic extraction + SERP
 *                           preview + visibility-potential estimate.
 * Level 2 (GSC connected) — real keyword rankings, impressions, CTR, content
 *                           decay, AI recs, striking-distance keywords.
 * Level 3 (Paid plan)     — historical trend, AI rewrites, weekly missions,
 *                           backlink monitoring, multi-page deep audits.
 */
export const INFO_TIERS = Object.freeze({
  PUBLIC: 1,
  TRIAL: 2,
  PAID: 3,
});

/**
 * Sections shown per info tier.  Keys match UI panel IDs.
 * `true` = fully revealed, `'blurred'` = shown blurred with unlock CTA.
 */
export const TIER_SECTIONS = Object.freeze({
  // Level 1 — everyone sees these
  onPageChecks: { [INFO_TIERS.PUBLIC]: true, [INFO_TIERS.TRIAL]: true, [INFO_TIERS.PAID]: true },
  topicCoverage: { [INFO_TIERS.PUBLIC]: true, [INFO_TIERS.TRIAL]: true, [INFO_TIERS.PAID]: true },
  serpPreview: { [INFO_TIERS.PUBLIC]: true, [INFO_TIERS.TRIAL]: true, [INFO_TIERS.PAID]: true },
  visibilityPotential: {
    [INFO_TIERS.PUBLIC]: true,
    [INFO_TIERS.TRIAL]: true,
    [INFO_TIERS.PAID]: true,
  },
  // Level 2 — blurred teaser → unlocked with GSC
  keywordRankings: {
    [INFO_TIERS.PUBLIC]: 'blurred',
    [INFO_TIERS.TRIAL]: true,
    [INFO_TIERS.PAID]: true,
  },
  trafficTrends: {
    [INFO_TIERS.PUBLIC]: 'blurred',
    [INFO_TIERS.TRIAL]: true,
    [INFO_TIERS.PAID]: true,
  },
  contentDecay: {
    [INFO_TIERS.PUBLIC]: 'blurred',
    [INFO_TIERS.TRIAL]: true,
    [INFO_TIERS.PAID]: true,
  },
  aiRecommendations: {
    [INFO_TIERS.PUBLIC]: 'blurred',
    [INFO_TIERS.TRIAL]: true,
    [INFO_TIERS.PAID]: true,
  },
  // Level 3 — blurred teaser → unlocked with paid plan
  historicalTrends: {
    [INFO_TIERS.PUBLIC]: 'blurred',
    [INFO_TIERS.TRIAL]: 'blurred',
    [INFO_TIERS.PAID]: true,
  },
  aiContentRewrites: {
    [INFO_TIERS.PUBLIC]: 'blurred',
    [INFO_TIERS.TRIAL]: 'blurred',
    [INFO_TIERS.PAID]: true,
  },
  backlinkMonitor: {
    [INFO_TIERS.PUBLIC]: 'blurred',
    [INFO_TIERS.TRIAL]: 'blurred',
    [INFO_TIERS.PAID]: true,
  },
});

// ── Contact Extraction ──────────────────────────────────────────────────

/** Pages to crawl for contact emails (relative to site root). */
export const CONTACT_CRAWL_PATHS = Object.freeze([
  '/',
  '/about',
  '/about-us',
  '/contact',
  '/contact-us',
  '/imprint',
  '/impressum',
  '/team',
]);

/** Max pages to crawl for contacts per audit. */
export const CONTACT_CRAWL_LIMIT = 4;

/** Timeout per contact-crawl sub-fetch (ms). */
export const CONTACT_FETCH_TIMEOUT = 5000;

/** Email patterns to deprioritise (generic role addresses). */
export const GENERIC_EMAIL_PREFIXES = Object.freeze([
  'noreply',
  'no-reply',
  'mailer-daemon',
  'postmaster',
  'abuse',
  'webmaster',
  'hostmaster',
  'admin',
  'root',
  'support',
  'help',
  'info',
  'contact',
  'sales',
]);

/** Email patterns to prioritise (likely decision-makers). */
export const PRIORITY_EMAIL_PREFIXES = Object.freeze([
  'founder',
  'ceo',
  'cto',
  'hello',
  'me',
  'hi',
]);

// ── Topic Extraction ────────────────────────────────────────────────────

/** Min word frequency (relative to body word count) to qualify as a topic. */
export const TOPIC_MIN_FREQUENCY = 0.003;

/** Max topics to extract per audit. */
export const TOPIC_MAX_COUNT = 12;

/** English stop-words excluded from topic extraction. */
export const STOP_WORDS = Object.freeze(
  new Set([
    'a',
    'an',
    'the',
    'and',
    'or',
    'but',
    'in',
    'on',
    'at',
    'to',
    'for',
    'of',
    'with',
    'by',
    'from',
    'as',
    'is',
    'was',
    'are',
    'were',
    'be',
    'been',
    'being',
    'have',
    'has',
    'had',
    'do',
    'does',
    'did',
    'will',
    'would',
    'could',
    'should',
    'may',
    'might',
    'shall',
    'can',
    'that',
    'this',
    'these',
    'those',
    'it',
    'its',
    'i',
    'you',
    'he',
    'she',
    'we',
    'they',
    'me',
    'him',
    'her',
    'us',
    'them',
    'my',
    'your',
    'his',
    'our',
    'their',
    'what',
    'which',
    'who',
    'whom',
    'when',
    'where',
    'why',
    'how',
    'all',
    'each',
    'every',
    'both',
    'few',
    'more',
    'most',
    'other',
    'some',
    'such',
    'no',
    'nor',
    'not',
    'only',
    'own',
    'same',
    'so',
    'than',
    'too',
    'very',
    'just',
    'about',
    'above',
    'after',
    'again',
    'also',
    'any',
    'because',
    'before',
    'below',
    'between',
    'down',
    'during',
    'even',
    'get',
    'got',
    'here',
    'if',
    'into',
    'like',
    'make',
    'much',
    'new',
    'now',
    'off',
    'old',
    'one',
    'over',
    'still',
    'take',
    'then',
    'there',
    'through',
    'under',
    'up',
    'use',
    'used',
    'using',
    'well',
    'back',
    'first',
    'last',
    'long',
    'great',
    'good',
    'right',
    'way',
    'know',
    'come',
    'think',
    'look',
    'want',
    'give',
    'day',
    'find',
    'tell',
    'let',
    'put',
    'say',
    'said',
  ])
);

// ── Visibility Potential ────────────────────────────────────────────────

/**
 * Estimated monthly impression ranges by topic competitiveness.
 * Used to generate the "Visibility Potential" teaser for anonymous audits.
 * These are *directional* — accuracy isn't the goal; curiosity gap is.
 */
export const VISIBILITY_POTENTIAL = Object.freeze({
  low: { min: 50, max: 500, label: 'Niche' },
  medium: { min: 500, max: 5000, label: 'Moderate' },
  high: { min: 5000, max: 50000, label: 'Competitive' },
});

// ── Lead Status ─────────────────────────────────────────────────────────

/** Audit lead lifecycle states (D1 `audit_leads.status`). */
export const LEAD_STATUS = Object.freeze({
  NEW: 'new', // Audit completed, contact found/given
  INVITED: 'invited', // Trial invite email sent
  CLICKED: 'clicked', // Clicked invite link (attribution cookie set)
  CONVERTED: 'converted', // Completed OAuth, started trial
  DECLINED: 'declined', // Unsubscribed from re-audit emails
  STALE: 'stale', // No engagement after 30 days
});

/** Max re-audit cycles before marking lead stale. */
export const MAX_REAUDIT_CYCLES = 4;

/** Days between re-audit emails. */
export const REAUDIT_INTERVAL_DAYS = 7;

// ── Attribution ─────────────────────────────────────────────────────────

/** Attribution cookie name (set on audit, read on OAuth callback). */
export const AUDIT_ATTRIBUTION_COOKIE = '__audit_ref';

/** Attribution cookie max-age in seconds (30 days). */
export const AUDIT_ATTRIBUTION_MAX_AGE = 86400 * 30;

/**
 * Visitor-ID cookie — a stable UUID assigned on first visit to any public
 * page.  Survives across sessions and devices on the same browser.
 * Used to stitch together anonymous sessions before and after OAuth.
 * SameSite=Lax so it is sent on top-level navigations (email link clicks).
 */
export const VISITOR_ID_COOKIE = '_vid';

/** Prefix prepended to every visitor UUID for quick validity checks. */
export const VISITOR_ID_PREFIX = 'vid_';

/** Max length of a visitor ID string (`vid_` + 16 hex chars = 20). */
export const VISITOR_ID_MAX_LENGTH = 20;

/** Visitor-ID cookie max-age in seconds (90 days). */
export const VISITOR_ID_MAX_AGE = 86400 * 90;

/**
 * Outbound-ref cookie — stores the `or_xxx` prospect report token from a
 * cold-email link click.  Lets the OAuth callback attribute the conversion
 * to the originating outbound email even if the user navigates away first.
 * SameSite=Lax — must survive the top-level Google OAuth redirect round-trip.
 */
export const OUTBOUND_REF_COOKIE = '_outbound_ref';

/** Prefix all outbound prospect report tokens must start with. */
export const OUTBOUND_TOKEN_PREFIX = 'or_';

/**
 * Max allowed length of an outbound prospect report token.
 * Format: "or_" (3) + 12 random hex chars = 15; cap at 24 for safety margin.
 */
export const OUTBOUND_TOKEN_MAX_LENGTH = 24;

/** Outbound-ref cookie max-age in seconds (30 days). */
export const OUTBOUND_REF_MAX_AGE = 86400 * 30;

// ── SERP Preview ────────────────────────────────────────────────────────

/** Max title length shown in SERP preview (Google truncates at ~60). */
export const SERP_TITLE_MAX = 60;

/** Max description length in SERP preview (Google truncates at ~155). */
export const SERP_DESC_MAX = 155;

/** Favicon proxy for SERP preview cards. */
export const FAVICON_PROXY = 'https://www.google.com/s2/favicons?sz=32&domain=';
