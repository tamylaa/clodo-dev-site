/**
 * Outbound Tracking — Receives reverse delivery events from the marketing worker.
 *
 * When the marketing worker processes Brevo webhooks (opens, bounces, etc.),
 * it emits normalised events back to analytics via the ANALYTICS service binding.
 * This module:
 *
 *   1. Receives POST /api/events with tracking payload
 *   2. Updates lead_sources status based on delivery signals
 *   3. Logs events for admin dashboard visibility
 *   4. Drives PQL scoring from engagement data
 *
 * Event types received (from marketing worker's webhooks.ts):
 *   - outbound.email_sent      → mark prospect as 'sent'
 *   - outbound.email_opened    → mark prospect as 'engaged'
 *   - outbound.email_clicked   → mark prospect as 'engaged', boost PQL
 *   - outbound.email_bounced   → mark prospect as 'rejected'
 *   - outbound.email_complained → mark prospect as 'rejected'
 *   - outbound.unsubscribed    → mark prospect as 'rejected'
 *
 * @module outbound/outbound-tracking
 */

import {
  OUTBOUND_EVENTS,
  PROSPECT_STATUS,
  REJECTION_REASONS,
} from '../config/outbound-constants.mjs';

// ── Event → Status Mapping ──────────────────────────────────────────────

const ENGAGEMENT_EVENTS = new Set([OUTBOUND_EVENTS.EMAIL_OPENED, OUTBOUND_EVENTS.EMAIL_CLICKED]);

const REJECTION_EVENTS = new Set([
  OUTBOUND_EVENTS.EMAIL_BOUNCED,
  OUTBOUND_EVENTS.EMAIL_COMPLAINED,
  OUTBOUND_EVENTS.UNSUBSCRIBED,
]);

const EVENT_TO_REJECTION_REASON = {
  [OUTBOUND_EVENTS.EMAIL_BOUNCED]: REJECTION_REASONS.BOUNCED,
  [OUTBOUND_EVENTS.EMAIL_COMPLAINED]: REJECTION_REASONS.COMPLAINED,
  [OUTBOUND_EVENTS.UNSUBSCRIBED]: REJECTION_REASONS.UNSUBSCRIBED,
};

/** All known tracking event types — reject anything not in this set. */
const KNOWN_TRACKING_EVENTS = new Set([
  OUTBOUND_EVENTS.EMAIL_SENT,
  OUTBOUND_EVENTS.EMAIL_OPENED,
  OUTBOUND_EVENTS.EMAIL_CLICKED,
  OUTBOUND_EVENTS.EMAIL_REPLIED,
  OUTBOUND_EVENTS.EMAIL_BOUNCED,
  OUTBOUND_EVENTS.EMAIL_COMPLAINED,
  OUTBOUND_EVENTS.UNSUBSCRIBED,
]);

function _extractTenantId(data = {}) {
  return String(
    data.tenantId || data.siteId || data.site_id || data.identity?.tenantId || ''
  ).trim();
}

// ── Handler ─────────────────────────────────────────────────────────────

/**
 * Process an inbound tracking event from the marketing worker.
 *
 * @param {Request} request
 * @param {object}  env — Worker env with DB_ANALYTICS, KV_ANALYTICS
 * @returns {Response}
 */
export async function handleOutboundTrackingEvent(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { type, source, data } = body;

  // Validate source (only accept from marketing worker)
  if (source !== 'visibility-marketing') {
    return new Response(JSON.stringify({ error: 'Unknown source' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!type || !data?.email) {
    return new Response(JSON.stringify({ error: 'Missing type or email' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Only accept known tracking event types — reject unexpected payloads
  if (!KNOWN_TRACKING_EVENTS.has(type)) {
    return new Response(JSON.stringify({ error: 'Unknown tracking event type' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const email = data.email.trim().toLowerCase();
    const tenantId = _extractTenantId(data);

    // Update prospect status in lead_sources based on event type
    if (ENGAGEMENT_EVENTS.has(type)) {
      await updateProspectStatus(env, email, PROSPECT_STATUS.ENGAGED, type, data, tenantId);
      // Record engagement timestamp for decay protection
      await updateEngagementTimestamp(env, email, tenantId);
    } else if (REJECTION_EVENTS.has(type)) {
      const reason = EVENT_TO_REJECTION_REASON[type] || 'unknown';
      await rejectProspect(env, email, reason, data, tenantId);
    } else if (type === OUTBOUND_EVENTS.EMAIL_SENT) {
      await updateProspectStatus(env, email, PROSPECT_STATUS.SENT, type, data, tenantId);
    }

    // Log the tracking event for admin dashboard
    await logTrackingEvent(env, type, email, data);

    return new Response(JSON.stringify({ ok: true, type, email }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error(`[OutboundTracking] Error processing ${type}:`, err);
    return new Response(JSON.stringify({ error: 'Processing failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// ── Database Operations ─────────────────────────────────────────────────

/**
 * Update a prospect's status in lead_sources.
 * Only advances forward in the lifecycle (won't downgrade engaged → sent).
 */
async function updateProspectStatus(env, email, newStatus, eventType, data, tenantId = '') {
  if (!env.DB) {
    return;
  }

  // Status hierarchy for forward-only transitions
  const hierarchy = {
    [PROSPECT_STATUS.NEW]: 0,
    [PROSPECT_STATUS.ENRICHED]: 1,
    [PROSPECT_STATUS.QUALIFIED]: 2,
    [PROSPECT_STATUS.SENT]: 3,
    [PROSPECT_STATUS.ENGAGED]: 4,
    [PROSPECT_STATUS.CONVERTED]: 5,
  };

  try {
    // Get current status
    const row = tenantId
      ? await env.DB.prepare(
        `SELECT status FROM lead_sources WHERE contact_email = ? AND site_id = ? LIMIT 1`
      )
        .bind(email, tenantId)
        .first()
      : await env.DB.prepare(`SELECT status FROM lead_sources WHERE contact_email = ? LIMIT 1`)
        .bind(email)
        .first();

    if (!row) {
      return;
    } // Unknown prospect — skip

    const currentRank = hierarchy[row.status] ?? -1;
    const newRank = hierarchy[newStatus] ?? -1;

    // Only advance forward
    if (newRank > currentRank) {
      if (tenantId) {
        await env.DB.prepare(
          `UPDATE lead_sources SET status = ?, updated_at = datetime('now') WHERE contact_email = ? AND site_id = ?`
        )
          .bind(newStatus, email, tenantId)
          .run();
      } else {
        await env.DB.prepare(
          `UPDATE lead_sources SET status = ?, updated_at = datetime('now') WHERE contact_email = ?`
        )
          .bind(newStatus, email)
          .run();
      }
    }
  } catch (err) {
    console.error(`[OutboundTracking] DB update failed for ${email}:`, err);
  }
}

/**
 * Record when a prospect last engaged (opened/clicked).
 * Used by applyScoreDecay() to protect engaged prospects from decay.
 */
async function updateEngagementTimestamp(env, email, tenantId = '') {
  if (!env.DB) {
    return;
  }

  try {
    if (tenantId) {
      await env.DB.prepare(
        `UPDATE lead_sources SET last_engaged_at = datetime('now'), updated_at = datetime('now')
         WHERE contact_email = ? AND site_id = ?`
      )
        .bind(email, tenantId)
        .run();
    } else {
      await env.DB.prepare(
        `UPDATE lead_sources SET last_engaged_at = datetime('now'), updated_at = datetime('now')
         WHERE contact_email = ?`
      )
        .bind(email)
        .run();
    }
  } catch (err) {
    console.error(`[OutboundTracking] Engagement timestamp update failed for ${email}:`, err);
  }
}

/**
 * Mark a prospect as rejected (bounced, unsubscribed, complained).
 */
async function rejectProspect(env, email, reason, data, tenantId = '') {
  if (!env.DB) {
    return;
  }

  try {
    if (tenantId) {
      await env.DB.prepare(
        `UPDATE lead_sources SET status = ?, rejected_reason = ?, updated_at = datetime('now')
         WHERE contact_email = ? AND site_id = ? AND status != ?`
      )
        .bind(PROSPECT_STATUS.REJECTED, reason, email, tenantId, PROSPECT_STATUS.CONVERTED)
        .run();
    } else {
      await env.DB.prepare(
        `UPDATE lead_sources SET status = ?, rejected_reason = ?, updated_at = datetime('now')
         WHERE contact_email = ? AND status != ?`
      )
        .bind(PROSPECT_STATUS.REJECTED, reason, email, PROSPECT_STATUS.CONVERTED)
        .run();
    }
  } catch (err) {
    console.error(`[OutboundTracking] Rejection failed for ${email}:`, err);
  }
}

/**
 * Log a tracking event to KV for the admin outbound dashboard.
 * Key: outbound-tracking:{YYYY-MM-DD}:{eventType}
 * Value: array of { email, ts, ...details }
 */
async function logTrackingEvent(env, eventType, email, data) {
  if (!env.KV_ANALYTICS) {
    return;
  }

  const dateKey = new Date().toISOString().slice(0, 10);
  const logKey = `outbound-tracking:${dateKey}:${eventType}`;

  try {
    const existing = await env.KV_ANALYTICS.get(logKey, 'json').catch(() => null);
    const events = existing || [];

    events.push({
      email,
      ts: data.ts ?? Math.floor(Date.now() / 1000),
      reason: data.reason ?? null,
      messageId: data.messageId ?? null,
      tag: data.tag ?? null,
    });

    // Cap at 500 events per type per day to avoid KV size limits
    const capped = events.length > 500 ? events.slice(-500) : events;

    await env.KV_ANALYTICS.put(logKey, JSON.stringify(capped), {
      expirationTtl: 30 * 86400, // 30-day retention
    });
  } catch (err) {
    console.error(`[OutboundTracking] Log failed for ${eventType}:`, err);
  }
}
