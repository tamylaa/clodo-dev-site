/**
 * Shared Platform Contracts — Single source of truth for cross-worker
 * constants, header names, service binding paths, event types, and plan IDs.
 *
 * This file is imported by BOTH the analytics worker and the Shopify worker.
 * Any string that crosses the service-binding boundary should be defined here.
 *
 * ⚠️  DO NOT add worker-specific logic here. Only constants and type shapes.
 *
 * @module shared/contracts
 */

// ═══════════════════════════════════════════════════════════════════════
// Plan IDs — Canonical tier identifiers used across all workers
// ═══════════════════════════════════════════════════════════════════════

/**
 * Valid plan IDs shared across all workers.
 * Prices differ by channel (Shopify: $9/$24/$49, Direct: $6/$16/$30)
 * but the plan ID strings are the single shared vocabulary.
 */
export const PLAN_IDS = Object.freeze({
  FREE:    'free',     // Direct channel only (Explorer tier)
  STARTER: 'starter',
  GROWTH:  'growth',
  PRO:     'pro',
});

/** Set of valid Shopify plan IDs (no free tier on Shopify channel). */
export const SHOPIFY_PLAN_ID_SET = new Set([PLAN_IDS.STARTER, PLAN_IDS.GROWTH, PLAN_IDS.PRO]);

/** All valid plan IDs including free (direct channel). */
export const ALL_PLAN_ID_SET = new Set([PLAN_IDS.FREE, PLAN_IDS.STARTER, PLAN_IDS.GROWTH, PLAN_IDS.PRO]);

// ═══════════════════════════════════════════════════════════════════════
// Service Binding Headers — Standardized header names
// ═══════════════════════════════════════════════════════════════════════

/**
 * Header names used in service-binding requests between workers.
 * Both the sender and receiver MUST use these constants.
 */
export const SB_HEADERS = Object.freeze({
  /** Merchant's subscription plan ID: 'starter' | 'growth' | 'pro' */
  SHOP_PLAN:   'X-Shop-Plan',
  /** Merchant's shop domain: 'mystore.myshopify.com' */
  SHOP_DOMAIN: 'X-Shop-Domain',
  /** Source worker identifier (set automatically by Cloudflare) */
  CF_WORKER:   'cf-worker',
});

// ═══════════════════════════════════════════════════════════════════════
// Service Binding Paths — Analytics engine endpoints
// ═══════════════════════════════════════════════════════════════════════

/**
 * All analytics engine paths called via ANALYTICS_ENGINE.fetch().
 * The base origin for service binding calls is 'https://internal'.
 */
export const ANALYTICS_PATHS = Object.freeze({
  // ── Core analysis ──
  ANALYZE:             '/api/analytics/analyze',
  TEMPLATES:           '/api/analytics/templates',

  // ── Platform events ──
  EVENTS:              '/platform/events',

  // ── Notifications ──
  NOTIFICATIONS_SEND:  '/api/notifications/send',

  // ── Dashboard proxies ──
  CRAWL_CONTENT:       '/dashboard/crawl-content',
  PAGESPEED_HISTORY:   '/dashboard/pagespeed-history',
  PAGESPEED_TEST:      '/dashboard/pagespeed-test',

  // ── AI ──
  AI_STATUS:           '/api/ai/status',
  AI_CHAT:             '/api/ai/chat',
  AI_REWRITES:         '/api/ai/generate-rewrites',
  AI_SCHEMA:           '/api/ai/generate-schema',

  // ── Actions ──
  /** Template: replace {action} and {recId} */
  ACTION:              '/api/actions',
});

/** Full service binding URL for a given path. */
export function internalUrl(path) {
  return `https://internal${path}`;
}

// ═══════════════════════════════════════════════════════════════════════
// Platform Event Types — Shared event vocabulary
// ═══════════════════════════════════════════════════════════════════════

/**
 * Event type strings emitted by the Shopify app and consumed by the
 * analytics engine's platform event bus.
 *
 * The analytics engine defines additional events (user.signup, share.*,
 * affiliate.*, etc.) in its own PLATFORM_EVENTS constant. Only the
 * events emitted from the Shopify node are listed here.
 */
export const SHARED_EVENTS = Object.freeze({
  // ── Lifecycle ──
  APP_INSTALLED:       'user.app_installed',
  APP_UNINSTALLED:     'user.app_uninstalled',

  // ── Engagement ──
  ANALYSIS_COMPLETED:  'analysis.completed',
  FIRST_ANALYSIS:      'user.first_analysis',
  CONTENT_AUDIT_RUN:   'content.audit_run',
  AI_CHAT_USED:        'ai.chat_used',
  PATTERN_DETECTED:    'pattern.detected',
  BROKEN_LINK_FOUND:   'broken_link.found',

  // ── Conversion ──
  PLAN_UPGRADED:       'plan.upgraded',
  PLAN_DOWNGRADED:     'plan.downgraded',

  // ── Retention ──
  FLOW_TRIGGERED:      'flow.triggered',
  WEEKLY_DIGEST_SENT:  'digest.sent',

  // ── Lifecycle (analytics-emitted) ──
  INSIGHT_GENERATED:   'insight.generated',
  TRIAL_EXPIRING:      'trial.expiring',

  // ── Outbound Campaign System ──
  OUTBOUND_PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
  OUTBOUND_PROSPECT_ENRICHED:   'outbound.prospect_enriched',
  OUTBOUND_EMAIL_SENT:          'outbound.email_sent',
  OUTBOUND_EMAIL_OPENED:        'outbound.email_opened',
  OUTBOUND_EMAIL_CLICKED:       'outbound.email_clicked',
  OUTBOUND_EMAIL_REPLIED:       'outbound.email_replied',
  OUTBOUND_EMAIL_BOUNCED:       'outbound.email_bounced',
  OUTBOUND_UNSUBSCRIBED:        'outbound.unsubscribed',
});

// ═══════════════════════════════════════════════════════════════════════
// Resource Limits — Per-plan limits for cross-worker enforcement
// ═══════════════════════════════════════════════════════════════════════

/**
 * Analytics-side resource limits enforced on service-binding requests.
 * These are the authoritative safety-net caps — the Shopify app may
 * pre-filter to smaller amounts before sending.
 *
 * Two-layer enforcement:
 *   1. Shopify app applies CONTENT_AUDIT limits (smaller) before sending
 *   2. Analytics engine applies these limits (larger) as a safety net
 */
export const SHOPIFY_RESOURCE_LIMITS = Object.freeze({
  [PLAN_IDS.STARTER]: {
    analysisProducts: 50,
    crawlPages: 15,
    aiModelTier: 'standard',
    aiChatPerHour: 10,
    rewritesPerDay: 5,
  },
  [PLAN_IDS.GROWTH]: {
    analysisProducts: 100,
    crawlPages: 70,
    aiModelTier: 'standard',
    aiChatPerHour: 30,
    rewritesPerDay: 20,
  },
  [PLAN_IDS.PRO]: {
    analysisProducts: 200,
    crawlPages: 250,
    aiModelTier: 'advanced',
    aiChatPerHour: 100,
    rewritesPerDay: 50,
  },
});

// ═══════════════════════════════════════════════════════════════════════
// Cross-Worker Brand Identity — Single source of truth for product name
// ═══════════════════════════════════════════════════════════════════════

/**
 * Canonical brand strings shared across all workers (analytics, marketing, Shopify).
 * Individual workers can override via tenant config / env vars, but this is the
 * baseline. Keeps "AXEO" vs "Visibility Engine" confusion from creeping in.
 */
export const BRAND_IDENTITY = Object.freeze({
  /** The product name shown in UI headings, share text, and documentation. */
  PRODUCT_NAME:    'Visibility Engine',
  /** The "from" name on transactional and marketing emails. */
  EMAIL_FROM_NAME: 'AXEO',
  /** Short platform identifier for headers, logs, webhooks. */
  PLATFORM_TAG:    'visibility-analytics',
  /** Social handle for share/attribution text. */
  SOCIAL_HANDLE:   '@AskClodo',
  /** Copyright holder shown in footers. */
  COPYRIGHT:       'Clodo',
});
