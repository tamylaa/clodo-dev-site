/**
 * User Journey Tracker — Logs key user events for admin observability.
 *
 * Records each meaningful step a user takes through the product funnel:
 *   auth_gate_viewed → oauth_started → oauth_completed → cockpit_loaded →
 *   ai_result_viewed → settings_changed → billing_viewed → etc.
 *
 * Also captures failure points (token_expired, gsc_fetch_failed, etc.)
 * so the admin dashboard can identify where users get stuck.
 *
 * Storage: KV key `journey:{email}` → array of events (capped at 100)
 *          KV key `journey:all:recent` → last 200 events across all users
 */

import { TTL } from '../config/ttl.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const MAX_USER_EVENTS = 100;
const MAX_GLOBAL_EVENTS = 200;
const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'journey-tracker' });

/**
 * Log a user journey event.
 *
 * @param {Object} env             — Worker env (needs KV_ANALYTICS)
 * @param {string} email           — User email (or 'anonymous')
 * @param {string} event           — Event name (see EVENT_TYPES)
 * @param {Object} [metadata]      — Extra context
 * @param {string} [metadata.page] — Page/route where event occurred
 * @param {string} [metadata.error] — Error message if failure event
 * @param {string} [metadata.detail] — Human-readable detail
 */
export async function logJourneyEvent(env, email, event, metadata = {}) {
  if (!env?.KV_ANALYTICS) {
    return;
  }

  const entry = {
    email: email || 'anonymous',
    event,
    timestamp: new Date().toISOString(),
    ts: Date.now(),
    ...metadata,
  };

  try {
    // 1. Append to user-specific event log
    const userKey = `journey:${email}`;
    let userEvents = [];
    try {
      const raw = await env.KV_ANALYTICS.get(userKey, 'json');
      if (Array.isArray(raw)) {
        userEvents = raw;
      }
    } catch (e) {
      logger.warn('journey_non_critical_read_error', { message: e?.message || String(e) });
    }
    userEvents.push(entry);
    if (userEvents.length > MAX_USER_EVENTS) {
      userEvents = userEvents.slice(-MAX_USER_EVENTS);
    }
    await env.KV_ANALYTICS.put(userKey, JSON.stringify(userEvents), {
      expirationTtl: TTL.OAUTH_TOKEN,
    });

    // 2. Append to global recent events
    const globalKey = 'journey:all:recent';
    let globalEvents = [];
    try {
      const raw = await env.KV_ANALYTICS.get(globalKey, 'json');
      if (Array.isArray(raw)) {
        globalEvents = raw;
      }
    } catch (e) {
      logger.warn('journey_non_critical_read_error', { message: e?.message || String(e) });
    }
    globalEvents.push(entry);
    if (globalEvents.length > MAX_GLOBAL_EVENTS) {
      globalEvents = globalEvents.slice(-MAX_GLOBAL_EVENTS);
    }
    await env.KV_ANALYTICS.put(globalKey, JSON.stringify(globalEvents), {
      expirationTtl: TTL.REMEMBER_ME,
    });
  } catch (err) {
    logger.warn('journey_log_event_failed_non_fatal', { message: err?.message || 'unknown error' });
  }
}

/**
 * Get a single user's journey events.
 * @param {Object} env
 * @param {string} email
 * @returns {Promise<Array>}
 */
export async function getUserJourney(env, email) {
  try {
    const raw = await env.KV_ANALYTICS.get(`journey:${email}`, 'json');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * Get recent events across all users (for admin dashboard).
 * @param {Object} env
 * @returns {Promise<Array>}
 */
export async function getRecentJourneyEvents(env) {
  try {
    const raw = await env.KV_ANALYTICS.get('journey:all:recent', 'json');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * Predefined event names for consistency.
 */
export const JOURNEY_EVENTS = {
  // Funnel steps
  AUTH_GATE_VIEWED: 'auth_gate_viewed',
  WELCOME_BACK_VIEWED: 'welcome_back_viewed',
  OAUTH_STARTED: 'oauth_started',
  OAUTH_COMPLETED: 'oauth_completed',
  OAUTH_FAILED: 'oauth_failed',
  QUICK_LOGIN: 'quick_login',
  QUICK_LOGIN_FAILED: 'quick_login_failed',
  SESSION_CREATED: 'session_created',
  SESSION_DESTROYED: 'session_destroyed',
  LOADING_PAGE_SHOWN: 'loading_page_shown',
  COCKPIT_LOADED: 'cockpit_loaded',
  COCKPIT_CACHE_HIT: 'cockpit_cache_hit',
  COCKPIT_CACHE_MISS: 'cockpit_cache_miss',
  // Errors / sticking points
  TOKEN_EXPIRED: 'token_expired',
  GSC_FETCH_FAILED: 'gsc_fetch_failed',
  GSC_NO_SITES: 'gsc_no_sites',
  GSC_TIMEOUT: 'gsc_timeout',
  // First-visit funnel
  SITE_PICKER_SHOWN: 'site_picker_shown', // user has multiple GSC sites; shown picker
  GSC_DATA_READY: 'gsc_data_ready', // background fetch wrote data to KV successfully
  COCKPIT_ERROR: 'cockpit_error', // unhandled error in cockpit render path
  AEO_NOT_VERIFIABLE_DIMENSION: 'aeo_not_verifiable_dimension',
  // Post-OAuth KV propagation observability
  KV_RETRY_SUCCESS: 'kv_retry_success',
  KV_RETRY_FAILED: 'kv_retry_failed',
  // Engagement
  AI_RESULT_VIEWED: 'ai_result_viewed',
  COCKPIT_NAV_CLICKED: 'cockpit_nav_clicked',
  COCKPIT_OVERFLOW_OPENED: 'cockpit_overflow_opened',
  LOOP_CONTROL_USED: 'loop_control_used',
  SETTINGS_VIEWED: 'settings_viewed',
  BILLING_VIEWED: 'billing_viewed',
  ENTERPRISE_INQUIRY: 'enterprise_inquiry',
  CONSENT_RECORDED: 'consent_recorded',
  DISCONNECT: 'disconnect',
  FORGET_ME: 'forget_me',
  // Outbound cold-email funnel
  OUTBOUND_REPORT_VIEWED: 'outbound_report_viewed', // user opened /report/:token from email
  OUTBOUND_CTA_CLICKED: 'outbound_cta_clicked', // user clicked CTA → /audit?ref=or_xxx
  OUTBOUND_CONVERTED: 'outbound_converted', // OAuth completed, attributed to outbound ref
  // Free-audit funnel
  LEAD_CAPTURED: 'lead_captured', // user submitted email at /api/audit/confirm
};

/**
 * Write a single funnel event to D1 `journey_events` for SQL-queryable analytics.
 *
 * Fire-and-forget — never throws. Always call with `.catch(()=>{})` or inside
 * `executionCtx.waitUntil()` so it doesn't block the response path.
 *
 * @param {object} env
 * @param {{ event: string, visitorId?: string|null, email?: string|null, token?: string|null, domain?: string|null }} payload
 * @returns {Promise<void>}
 */
export async function insertJourneyEvent(env, payload) {
  if (!env?.DB) {
    return;
  }
  try {
    await env.DB.prepare(
      `INSERT INTO journey_events (id, visitor_id, email, event, token, domain, created_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
    )
      .bind(
        crypto.randomUUID(),
        payload.visitorId || null,
        payload.email || null,
        payload.event,
        payload.token || null,
        payload.domain || null
      )
      .run();
  } catch {
    /* non-critical — analytics only */
  }
}
