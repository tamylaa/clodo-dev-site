/**
 * Outbound Tracking — Receives reverse delivery events from the marketing worker.
 *
 * When the marketing worker processes Brevo webhooks (opens, bounces, etc.),
 * it emits normalised events back to analytics via the ANALYTICS service binding.
 * This module:
 *
 *   1. Receives POST /api/events with tracking payload
 *   2. Updates lead_claims status based on delivery signals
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
import {
  buildAuthorityContract,
  evaluateAuthorityContract,
} from '../governance/authority-contract.mjs';
import { logAuthorityDecision } from '../governance/decision-log.mjs';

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

/**
 * Observe and optionally enforce authority contract forwarded with tracking events.
 *
 * Tracking events originate from Brevo webhooks via marketing and do not carry
 * authority contracts today.  This layer:
 *   1. Records presence/absence of forwarded authority context.
 *   2. Validates the contract if present.
 *   3. Enforces only when OUTBOUND_AUTHORITY_ENFORCEMENT_MODE=enforce AND contract
 *      is present but invalid (never blocks when contract is simply absent).
 *
 * This safe default prevents breaking existing Brevo webhook flows while providing
 * observability for the governance gap.
 *
 * @param {object} env
 * @param {object} data - Parsed event data from the tracking payload.
 * @returns {{ allowed: boolean, reason?: string }}
 */
async function _observeIngressAuthority(env, data = {}) {
  const forwarded = data.authorityContract;

  // No authority context in the event — observe the gap, never block.
  if (!forwarded || typeof forwarded !== 'object') {
    await logAuthorityDecision(
      env,
      {
        allowed: true,
        mode: 'observe',
        contract: null,
        validation: { ok: false, errors: ['no_authority_context'] },
        enforcement: 'observed_violation',
        reason: 'no_authority_context',
      },
      'tracking_ingress'
    );
    return { allowed: true };
  }

  // Authority context is present — validate and enforce per current mode.
  const authority = evaluateAuthorityContract(env, buildAuthorityContract(forwarded));
  await logAuthorityDecision(env, authority, 'tracking_ingress');

  if (!authority.allowed) {
    return { allowed: false, reason: authority.reason || 'authority_contract_invalid' };
  }
  return { allowed: true };
}

/**
 * Process an inbound tracking event from the marketing worker.
 *
 * @param {Request} request
 * @param {object}  env — Worker env with DB, KV_ANALYTICS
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

  // Authority observation layer.
  // Validates forwarded authority contracts (from outbound pipeline events).
  // Absent authority context is logged as an observed gap but never blocks
  // (Brevo webhook-originated tracking events won't carry contracts today).
  const authorityCheck = await _observeIngressAuthority(env, data || {});
  if (!authorityCheck.allowed) {
    return new Response(
      JSON.stringify({ error: 'Authority contract invalid', reason: authorityCheck.reason }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const email = data.email.trim().toLowerCase();
    const tenantId = _extractTenantId(data);

    // Update tenant claim status based on event type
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
 * Update a tenant claim's status in lead_claims.
 * Only advances forward in the lifecycle (won't downgrade engaged → sent).
 */
async function updateProspectStatus(env, email, newStatus, eventType, data, tenantId = '') {
  if (!env.DB) {
    return;
  }

  // Claim lifecycle states. Pool states remain on lead_sources and are never
  // mutated by tracking events.
  const claimStatuses = new Set([
    PROSPECT_STATUS.SENT,
    PROSPECT_STATUS.ENGAGED,
    PROSPECT_STATUS.CONVERTED,
    PROSPECT_STATUS.REJECTED,
  ]);
  if (!claimStatuses.has(newStatus)) {
    return;
  }

  if (!tenantId) {
    // Tracking events must be tenant-scoped. Avoid cross-tenant mutation.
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
    // Get the most recent claim status for this tenant+email.
    const row = await env.DB.prepare(
      `SELECT lc.id AS claim_id, lc.status
       FROM lead_claims lc
       JOIN lead_sources ls ON ls.id = lc.prospect_id
       WHERE lc.site_id = ?
         AND lower(ls.contact_email) = ?
       ORDER BY lc.id DESC
       LIMIT 1`
    )
      .bind(tenantId, email)
      .first();

    if (!row) {
      return;
    } // Unknown prospect — skip

    const currentRank = hierarchy[row.status] ?? -1;
    const newRank = hierarchy[newStatus] ?? -1;

    // Only advance forward
    if (newRank > currentRank) {
      const nowExpr = `strftime('%Y-%m-%dT%H:%M:%SZ','now')`;
      let timestampField = '';
      if (newStatus === PROSPECT_STATUS.SENT) timestampField = 'sent_at';
      else if (newStatus === PROSPECT_STATUS.ENGAGED) timestampField = 'engaged_at';
      else if (newStatus === PROSPECT_STATUS.CONVERTED) timestampField = 'converted_at';

      if (timestampField) {
        await env.DB.prepare(
          `UPDATE lead_claims
           SET status = ?, ${timestampField} = ${nowExpr}
           WHERE id = ?`
        )
          .bind(newStatus, row.claim_id)
          .run();
      } else {
        await env.DB.prepare(`UPDATE lead_claims SET status = ? WHERE id = ?`)
          .bind(newStatus, row.claim_id)
          .run();
      }
    }
  } catch (err) {
    console.error(`[OutboundTracking] DB update failed for ${email}:`, err);
  }
}

/**
 * Record when a tenant claim last engaged (opened/clicked).
 */
async function updateEngagementTimestamp(env, email, tenantId = '') {
  if (!env.DB) {
    return;
  }

  if (!tenantId) {
    return;
  }

  try {
    await env.DB.prepare(
      `UPDATE lead_claims
       SET engaged_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')
       WHERE id IN (
         SELECT lc.id
         FROM lead_claims lc
         JOIN lead_sources ls ON ls.id = lc.prospect_id
         WHERE lc.site_id = ?
           AND lower(ls.contact_email) = ?
       )`
    )
      .bind(tenantId, email)
      .run();
  } catch (err) {
    console.error(`[OutboundTracking] Engagement timestamp update failed for ${email}:`, err);
  }
}

/**
 * Mark a tenant claim as rejected (bounced, unsubscribed, complained).
 */
async function rejectProspect(env, email, reason, data, tenantId = '') {
  if (!env.DB) {
    return;
  }

  if (!tenantId) {
    return;
  }

  try {
    await env.DB.prepare(
      `UPDATE lead_claims
       SET status = ?,
           rejected_reason = ?,
           rejected_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')
       WHERE id IN (
         SELECT lc.id
         FROM lead_claims lc
         JOIN lead_sources ls ON ls.id = lc.prospect_id
         WHERE lc.site_id = ?
           AND lower(ls.contact_email) = ?
           AND lc.status != ?
       )`
    )
      .bind(PROSPECT_STATUS.REJECTED, reason, tenantId, email, PROSPECT_STATUS.CONVERTED)
      .run();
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
