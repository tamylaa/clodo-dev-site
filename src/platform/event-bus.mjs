/**
 * Platform Event Bus — Unified event emission, persistence, and identity
 * resolution across all nodes (Shopify app, Cockpit, future interfaces).
 *
 * PROBLEM SOLVED:
 *   Before this module, the codebase had:
 *   - Two duplicate emitter implementations (affiliate-handler, share-events)
 *   - Zero event emission from the Shopify app node
 *   - No event persistence (fire-and-forget to a non-existent marketing worker)
 *   - No unified user identity (Shopify = shop domain, Cockpit = email)
 *   - Journey tracker disconnected from marketing pipeline
 *
 * THIS MODULE PROVIDES:
 *   1. emitPlatformEvent()  — Single emission point with KV persistence + service binding forwarding
 *   2. resolveIdentity()    — Links shop domains ↔ emails for cross-node identity
 *   3. getEventJournal()    — Cursor-based event replay for downstream consumers
 *   4. getLeadProfile()     — Aggregated PQL score + event history for a lead
 *   5. NODE_REGISTRY        — Declares all known nodes and their identity models
 *
 * EVENT LIFECYCLE:
 *   1. Any node calls emitPlatformEvent() with its native identity
 *   2. Event is persisted to KV (`evt:{timestamp}:{uuid}`) — survives marketing worker downtime
 *   3. Identity resolver attempts to cross-reference shop ↔ email
 *   4. PQL score is accumulated on the lead profile
 *   5. Event is forwarded to env.MARKETING if available (non-blocking)
 *   6. Event is appended to the recent event stream for admin visibility
 *
 * IDENTITY RESOLUTION:
 *   - KV `identity:shop:{domain}` → { email, linkedAt, source }
 *   - KV `identity:email:{email}` → { shops: [domain], linkedAt }
 *   - Linking happens on: Shopify app install (shop+email from Shopify API),
 *     OAuth callback (email known), explicit linking calls
 *
 * @module platform/event-bus
 */

import { SB_HEADERS } from '../../shared/contracts.mjs';
import { hashKVKey, hashEmail, encryptObjectPII, decryptObjectPII } from '../shared/pii-safe.mjs';
import { createLogger } from './logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { resolvePublicEventName } from '../config/communications.mjs';
import {
  CORE_EVENT_SCHEMA_VERSION,
  CORE_EVENT_SOURCE_WORKERS,
  inferCoreEventChannel,
  normalizeCoreEventInput,
} from '../contracts/analytics-data.mjs';
import {
  archiveTelemetryEvent,
  mirrorTelemetryEventToR2,
  publishTelemetryToQueue,
  recordDlqEvent,
  recordEventRetry,
  validateTelemetryTenant,
} from './telemetry-store.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'event-bus' });

// ── Node Registry ─────────────────────────────────────────────────────

/**
 * All known platform nodes that can emit events.
 * Each node has a canonical name, identity model, and header signature.
 */
export const NODE_REGISTRY = Object.freeze({
  'shopify-app': {
    name: 'Shopify App',
    identityField: 'shop', // primary key: shop domain
    headerSignature: SB_HEADERS.SHOP_DOMAIN,
    planHeader: SB_HEADERS.SHOP_PLAN,
  },
  'visibility-cockpit': {
    name: 'Visibility Engine',
    identityField: 'email', // primary key: OAuth email
    headerSignature: null, // identified by session cookie
    planHeader: null, // plan resolved from D1
  },
  'visibility-analytics': {
    name: 'Analytics Engine',
    identityField: 'siteId', // primary key: tenant site ID
    headerSignature: 'cf-worker',
    planHeader: null,
  },
  'visibility-marketing': {
    name: 'Marketing Engine',
    identityField: 'tenantId',
    headerSignature: 'cf-worker',
    planHeader: null,
  },
  skrip: {
    name: 'Execution Engine',
    identityField: 'tenantId',
    headerSignature: 'cf-worker',
    planHeader: null,
  },
  matrikz: {
    name: 'Decision Engine',
    identityField: 'tenantId',
    headerSignature: 'cf-worker',
    planHeader: null,
  },
});

// ── Event Schema ──────────────────────────────────────────────────────

/**
 * All canonical internal event types emitted across the platform.
 * Organized by lifecycle stage for clarity.
 *
 * Contract note:
 * - Keep these names stable for storage, replay, and analytics joins.
 * - Public webhook/event labels may be remapped via `resolvePublicEventName()`.
 * - Prefer additive versioning over in-place renames for downstream consumers.
 */
export const PLATFORM_EVENTS = Object.freeze({
  // ── Acquisition ──
  USER_SIGNUP: 'user.signup',
  USER_APP_INSTALLED: 'user.app_installed',
  AFFILIATE_CLICK: 'affiliate.click',

  // ── Activation ──
  USER_ONBOARDED: 'user.onboarded',
  FIRST_ANALYSIS_RUN: 'user.first_analysis',
  SHARE_VIEWED: 'share.viewed',

  // ── Engagement ──
  ANALYSIS_COMPLETED: 'analysis.completed',
  AI_CHAT_USED: 'ai.chat_used',
  CONTENT_AUDIT_RUN: 'content.audit_run',
  PATTERN_DETECTED: 'pattern.detected',
  BROKEN_LINK_FOUND: 'broken_link.found',
  SHARE_ENGAGED: 'share.engaged',
  SHARE_CTA_CLICKED: 'share.cta_clicked',
  BACKLINK_ADDED: 'backlink.added',
  BACKLINK_LOST: 'backlink.lost',

  // ── Conversion ──
  USER_CONVERTED: 'user.converted',
  AFFILIATE_CONVERSION: 'affiliate.conversion',
  SHARE_CONVERTED: 'share.converted',
  PLAN_UPGRADED: 'plan.upgraded',

  // ── Retention ──
  USER_MILESTONE: 'user.milestone',
  WEEKLY_DIGEST_SENT: 'digest.sent',
  FLOW_TRIGGERED: 'flow.triggered',

  // ── Churn ──
  USER_CHURNED: 'user.churned',
  PLAN_DOWNGRADED: 'plan.downgraded',
  APP_UNINSTALLED: 'user.app_uninstalled',

  // ── Lifecycle ──
  SHARE_CREATED: 'share.created',
  SHARE_REVOKED: 'share.revoked',

  // ── Marketing Worker events (defined by visibility-marketing) ──
  INSIGHT_GENERATED: 'insight.generated',
  TRIAL_EXPIRING: 'trial.expiring',

  // ── Free Audit Funnel ──
  AUDIT_COMPLETED: 'audit.completed',
  LEAD_CAPTURED: 'lead.captured',
  TRIAL_INVITED: 'trial.invited',
  AUDIT_RERUN: 'audit.rerun',

  // ── Outbound Campaign System ──
  OUTBOUND_PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
  OUTBOUND_PROSPECT_ENRICHED: 'outbound.prospect_enriched',
  OUTBOUND_EMAIL_SENT: 'outbound.email_sent',
  OUTBOUND_EMAIL_OPENED: 'outbound.email_opened',
  OUTBOUND_EMAIL_CLICKED: 'outbound.email_clicked',
  OUTBOUND_EMAIL_REPLIED: 'outbound.email_replied',
  OUTBOUND_EMAIL_BOUNCED: 'outbound.email_bounced',
  OUTBOUND_EMAIL_COMPLAINED: 'outbound.email_complained',
  OUTBOUND_UNSUBSCRIBED: 'outbound.unsubscribed',
  OUTBOUND_PUSH_SENT: 'outbound.push_sent',
  OUTBOUND_PUSH_OPENED: 'outbound.push_opened',
  OUTBOUND_PUSH_CLICKED: 'outbound.push_clicked',
  OUTBOUND_PUSH_FAILED: 'outbound.push_failed',
  OUTBOUND_WHATSAPP_SENT: 'outbound.whatsapp_sent',
  OUTBOUND_WHATSAPP_DELIVERED: 'outbound.whatsapp_delivered',
  OUTBOUND_WHATSAPP_READ: 'outbound.whatsapp_read',
  OUTBOUND_WHATSAPP_REPLIED: 'outbound.whatsapp_replied',
  OUTBOUND_WHATSAPP_FAILED: 'outbound.whatsapp_failed',
  /** Cold-email prospect completed OAuth signup — close the attribution loop. */
  OUTBOUND_PROSPECT_CONVERTED: 'outbound.prospect_converted',

  // ── Attribution Model Surface ──
  ATTRIBUTION_TOUCH_OBSERVED: 'attribution.touch_observed',
  ATTRIBUTION_CONVERSION_OBSERVED: 'attribution.conversion_observed',
  ATTRIBUTION_CREDIT_COMPUTED: 'attribution.credit_computed',
});

// ── PLG Stage Mapping ─────────────────────────────────────────────────

const PLG_STAGE_MAP = Object.freeze({
  [PLATFORM_EVENTS.USER_SIGNUP]: 'acquisition',
  [PLATFORM_EVENTS.USER_APP_INSTALLED]: 'acquisition',
  [PLATFORM_EVENTS.AFFILIATE_CLICK]: 'acquisition',
  [PLATFORM_EVENTS.USER_ONBOARDED]: 'activation',
  [PLATFORM_EVENTS.FIRST_ANALYSIS_RUN]: 'activation',
  [PLATFORM_EVENTS.SHARE_VIEWED]: 'activation',
  [PLATFORM_EVENTS.ANALYSIS_COMPLETED]: 'engagement',
  [PLATFORM_EVENTS.AI_CHAT_USED]: 'engagement',
  [PLATFORM_EVENTS.CONTENT_AUDIT_RUN]: 'engagement',
  [PLATFORM_EVENTS.SHARE_ENGAGED]: 'engagement',
  [PLATFORM_EVENTS.SHARE_CTA_CLICKED]: 'intent',
  [PLATFORM_EVENTS.BACKLINK_ADDED]: 'engagement',
  [PLATFORM_EVENTS.BACKLINK_LOST]: 'lifecycle',
  [PLATFORM_EVENTS.USER_CONVERTED]: 'conversion',
  [PLATFORM_EVENTS.AFFILIATE_CONVERSION]: 'conversion',
  [PLATFORM_EVENTS.SHARE_CONVERTED]: 'conversion',
  [PLATFORM_EVENTS.PLAN_UPGRADED]: 'expansion',
  [PLATFORM_EVENTS.INSIGHT_GENERATED]: 'engagement',
  [PLATFORM_EVENTS.TRIAL_EXPIRING]: 'retention',
  [PLATFORM_EVENTS.USER_MILESTONE]: 'retention',
  [PLATFORM_EVENTS.USER_CHURNED]: 'churn',
  [PLATFORM_EVENTS.APP_UNINSTALLED]: 'churn',
  [PLATFORM_EVENTS.AUDIT_COMPLETED]: 'acquisition',
  [PLATFORM_EVENTS.LEAD_CAPTURED]: 'acquisition',
  [PLATFORM_EVENTS.TRIAL_INVITED]: 'activation',
  [PLATFORM_EVENTS.AUDIT_RERUN]: 'engagement',

  // Outbound campaign stages
  [PLATFORM_EVENTS.OUTBOUND_PROSPECT_DISCOVERED]: 'acquisition',
  [PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED]: 'acquisition',
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_SENT]: 'outreach',
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_OPENED]: 'engagement',
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_CLICKED]: 'intent',
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_REPLIED]: 'intent',
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_BOUNCED]: 'lifecycle',
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_COMPLAINED]: 'lifecycle',
  [PLATFORM_EVENTS.OUTBOUND_UNSUBSCRIBED]: 'lifecycle',
  [PLATFORM_EVENTS.OUTBOUND_PUSH_SENT]: 'outreach',
  [PLATFORM_EVENTS.OUTBOUND_PUSH_OPENED]: 'engagement',
  [PLATFORM_EVENTS.OUTBOUND_PUSH_CLICKED]: 'intent',
  [PLATFORM_EVENTS.OUTBOUND_PUSH_FAILED]: 'lifecycle',
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_SENT]: 'outreach',
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_DELIVERED]: 'engagement',
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_READ]: 'engagement',
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_REPLIED]: 'intent',
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_FAILED]: 'lifecycle',
  [PLATFORM_EVENTS.OUTBOUND_PROSPECT_CONVERTED]: 'conversion',
  [PLATFORM_EVENTS.ATTRIBUTION_TOUCH_OBSERVED]: 'analytics',
  [PLATFORM_EVENTS.ATTRIBUTION_CONVERSION_OBSERVED]: 'analytics',
  [PLATFORM_EVENTS.ATTRIBUTION_CREDIT_COMPUTED]: 'analytics',
});

// ── PQL Score Weights ─────────────────────────────────────────────────

const PQL_WEIGHTS = Object.freeze({
  [PLATFORM_EVENTS.USER_SIGNUP]: 10,
  [PLATFORM_EVENTS.USER_APP_INSTALLED]: 15,
  [PLATFORM_EVENTS.USER_ONBOARDED]: 10,
  [PLATFORM_EVENTS.FIRST_ANALYSIS_RUN]: 20,
  [PLATFORM_EVENTS.ANALYSIS_COMPLETED]: 5,
  [PLATFORM_EVENTS.AI_CHAT_USED]: 10,
  [PLATFORM_EVENTS.CONTENT_AUDIT_RUN]: 8,
  [PLATFORM_EVENTS.PATTERN_DETECTED]: 3,
  [PLATFORM_EVENTS.SHARE_VIEWED]: 5,
  [PLATFORM_EVENTS.SHARE_ENGAGED]: 15,
  [PLATFORM_EVENTS.SHARE_CTA_CLICKED]: 25,
  [PLATFORM_EVENTS.SHARE_CONVERTED]: 40,
  [PLATFORM_EVENTS.PLAN_UPGRADED]: 30,
  [PLATFORM_EVENTS.USER_MILESTONE]: 5,
  [PLATFORM_EVENTS.INSIGHT_GENERATED]: 8,
  [PLATFORM_EVENTS.BACKLINK_ADDED]: 5, // positive site growth signal
  [PLATFORM_EVENTS.BACKLINK_LOST]: -3, // minor negative — churn risk signal
  [PLATFORM_EVENTS.TRIAL_EXPIRING]: 0, // lifecycle signal, not engagement
  [PLATFORM_EVENTS.USER_CONVERTED]: 100, // max signal
  [PLATFORM_EVENTS.USER_CHURNED]: -50,
  [PLATFORM_EVENTS.APP_UNINSTALLED]: -30,
  [PLATFORM_EVENTS.AUDIT_COMPLETED]: 5, // first touch — low but meaningful
  [PLATFORM_EVENTS.LEAD_CAPTURED]: 15, // email captured — warm signal
  [PLATFORM_EVENTS.TRIAL_INVITED]: 0, // system action, not user engagement
  [PLATFORM_EVENTS.AUDIT_RERUN]: 8, // re-engagement signal

  // Outbound campaign weights
  [PLATFORM_EVENTS.OUTBOUND_PROSPECT_DISCOVERED]: 0, // system action, no engagement yet
  [PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED]: 0, // system action
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_SENT]: 0, // system action
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_OPENED]: 3, // passive engagement signal
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_CLICKED]: 10, // active intent signal
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_REPLIED]: 25, // high intent — warm lead
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_BOUNCED]: -5, // cleanup — reduce score
  [PLATFORM_EVENTS.OUTBOUND_EMAIL_COMPLAINED]: -15, // spam report — strong negative signal
  [PLATFORM_EVENTS.OUTBOUND_UNSUBSCRIBED]: -10, // opt-out — strong negative signal
  [PLATFORM_EVENTS.OUTBOUND_PUSH_SENT]: 0,
  [PLATFORM_EVENTS.OUTBOUND_PUSH_OPENED]: 2,
  [PLATFORM_EVENTS.OUTBOUND_PUSH_CLICKED]: 8,
  [PLATFORM_EVENTS.OUTBOUND_PUSH_FAILED]: -3,
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_SENT]: 0,
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_DELIVERED]: 2,
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_READ]: 5,
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_REPLIED]: 25,
  [PLATFORM_EVENTS.OUTBOUND_WHATSAPP_FAILED]: -5,
  [PLATFORM_EVENTS.OUTBOUND_PROSPECT_CONVERTED]: 100,
  [PLATFORM_EVENTS.ATTRIBUTION_TOUCH_OBSERVED]: 0,
  [PLATFORM_EVENTS.ATTRIBUTION_CONVERSION_OBSERVED]: 0,
  [PLATFORM_EVENTS.ATTRIBUTION_CREDIT_COMPUTED]: 0,
});

/** PQL thresholds for lead segmentation. */
export const PQL_THRESHOLDS = Object.freeze({
  COLD: 0,
  WARM: 20,
  HOT: 50,
  PQL: 80,
});

/**
 * Classify a PQL score into a segment.
 * @param {number} score
 * @returns {'cold' | 'warm' | 'hot' | 'pql'}
 */
export function classifyPQL(score) {
  if (score >= PQL_THRESHOLDS.PQL) {
    return 'pql';
  }
  if (score >= PQL_THRESHOLDS.HOT) {
    return 'hot';
  }
  if (score >= PQL_THRESHOLDS.WARM) {
    return 'warm';
  }
  return 'cold';
}

// ── Core: Platform Event Emission ─────────────────────────────────────

const SERVICE_BINDING_TIMEOUT = 5000;
const MAX_LEAD_EVENTS = 200;
const EVENT_JOURNAL_TTL = 90 * 24 * 3600; // 90 days

function _resolveRetryDelaysMs(env) {
  const configured = String(env?.TELEMETRY_RETRY_DELAYS_MS || '').trim();
  if (configured) {
    const parsed = configured
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((value) => Number.isFinite(value) && value >= 0);
    if (parsed.length > 0) {
      return parsed;
    }
  }
  return [500, 2000, 10000];
}

// Monotonic sequence counter for sub-millisecond event ordering within a single isolate.
let _eventSeq = 0;

/**
 * Emit a platform-wide event with persistence, identity resolution, and
 * optional forwarding to the marketing worker.
 *
 * This is the SINGLE entry point for all event emission across all nodes.
 *
 * @param {object} env — Worker env (KV_ANALYTICS, optionally MARKETING)
 * @param {string} eventType — One of PLATFORM_EVENTS values
 * @param {object} payload — Event-specific data
 * @param {object} [identity] — Caller identity context
 * @param {string} [identity.email] — User email (if known)
 * @param {string} [identity.shop] — Shopify shop domain (if known)
 * @param {string} [identity.node] — Source node name (defaults to 'visibility-analytics')
 * @param {string} [identity.planId] — User's current plan
 * @param {object} [options] — Emission options
 * @param {boolean} [options.kvPersist=true] — If false, skip KV journal/stream/profile writes (saves 3 KV ops per event). Marketing forwarding still runs.
 * @returns {Promise<{ eventId: string, persisted: boolean, forwarded: boolean, duplicateSuppressed?: boolean }>}
 */
export async function emitPlatformEvent(env, eventType, payload, identity = {}, options = {}) {
  const timestamp = new Date().toISOString();
  const sourceEventId =
    options.sourceEventId || identity.sourceEventId || payload?._sourceEventId || null;
  const numericSchemaVersion = Number(options.schemaVersion || payload?._schemaVersion || 1) || 1;
  const stableSourcePart =
    typeof sourceEventId === 'string' && sourceEventId.trim()
      ? sourceEventId.trim().replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 80)
      : '';
  const node = identity.node || 'visibility-analytics';
  const tenantId = identity.tenantId || options.tenantId || '';
  const coreTenantId = tenantId || env?.SITE_ID || env?.TENANT_ID || 'default';
  const plgStage = PLG_STAGE_MAP[eventType] || 'unknown';
  const pqlDelta = PQL_WEIGHTS[eventType] || 0;
  const occurredAt = options.occurredAt || payload?.occurredAt || payload?.timestamp || timestamp;
  const publicEventName =
    options.publicEventName || resolvePublicEventName(eventType, options.communications || {});
  const decisionId =
    options.decisionId || payload?.authorityContract?.decisionId || payload?.decisionId || null;
  const decisionToken =
    options.decisionToken ||
    payload?.authorityDecision?.signedDecisionToken ||
    payload?.signedDecisionToken ||
    null;
  const actionType =
    options.actionType || payload?.actionType || payload?.action || payload?.type || eventType;
  const authorityHash = decisionId ? await hashKVKey('authority', decisionId) : null;
  const defaultSourceWorker = CORE_EVENT_SOURCE_WORKERS.includes(node)
    ? node
    : 'visibility-analytics';
  const coreValidation = normalizeCoreEventInput(
    {
      ...payload,
      event_id: options.eventId || payload?.event_id || payload?.eventId,
      correlation_id: options.correlationId || payload?.correlation_id || payload?.correlationId,
      tenant_id: coreTenantId,
      source_worker: options.sourceWorker || payload?.source_worker || payload?.sourceWorker,
      timestamp: occurredAt,
      ingestion_timestamp: timestamp,
      event_type: eventType,
      channel: options.channel || payload?.channel || inferCoreEventChannel(eventType, payload),
      schema_version:
        options.schema_version || payload?.schema_version || payload?.schemaVersion || CORE_EVENT_SCHEMA_VERSION,
      payload,
    },
    {
      allowGeneratedIds: options.enforceCoreEvent !== true,
      allowLegacySchemaVersion: true,
      allowSourceWorkerNormalization: true,
      defaultTenantId: coreTenantId,
      defaultSourceWorker,
      defaultChannel: inferCoreEventChannel(eventType, payload),
      maxLatencyMs: Number(env?.TELEMETRY_MAX_LATENCY_MS || 24 * 60 * 60 * 1000),
    }
  );

  if (!coreValidation.ok) {
    await recordDlqEvent(env, {
      rawEvent: { eventType, payload, identity, options },
      tenantId,
      eventType,
      sourceWorker: defaultSourceWorker,
      channel: inferCoreEventChannel(eventType, payload),
      dropReason: 'schema_violation',
      errorMessage: coreValidation.errors.join('; '),
      replayable: false,
    });
    return {
      eventId: null,
      persisted: false,
      forwarded: false,
      error: 'CORE_EVENT_VALIDATION_FAILED',
      validationErrors: coreValidation.errors,
    };
  }

  const coreEvent = coreValidation.normalized;
  const eventId = coreEvent.event_id;
  const schemaVersion = numericSchemaVersion;
  const freshnessMs = coreEvent.latency_ms;

  const tenantCheck = await validateTelemetryTenant(env, coreEvent.tenant_id);
  if (!tenantCheck.ok) {
    await recordDlqEvent(env, {
      rawEvent: { eventType, payload, identity, options },
      coreEvent,
      dropReason: tenantCheck.reason || 'tenant_validation_failed',
      errorMessage: tenantCheck.reason || 'tenant_validation_failed',
      replayable: false,
    });
    if (options.enforceCoreEvent === true) {
      return {
        eventId,
        persisted: false,
        forwarded: false,
        error: 'TENANT_VALIDATION_FAILED',
        validationErrors: [tenantCheck.reason || 'tenant_validation_failed'],
      };
    }
  }

  const event = {
    id: eventId,
    event: eventType,
    publicEvent: publicEventName,
    source: node,
    timestamp,
    plgStage,
    pqlDelta,
    identity: {
      email: identity.email || null,
      shop: identity.shop || null,
      planId: identity.planId || null,
    },
    data: payload,
    version: schemaVersion,
    schemaVersion,
    schema_version: CORE_EVENT_SCHEMA_VERSION,
    coreEvent,
    provenance: {
      sourceEventId: stableSourcePart || null,
      sourceOccurredAt: occurredAt || null,
      freshnessMs,
      decisionId: decisionId || null,
      authorityHash,
      actionType,
    },
  };

  let persisted = false;
  let forwarded = false;
  let duplicateSuppressed = false;

  // Accumulate metrics in-memory; flush at end to save KV ops
  const metrics = { emitted: 1 };
  const kvPersist = options.kvPersist !== false;

  if (freshnessMs !== null) {
    metrics.freshness_samples = 1;
    metrics.freshness_total_ms = freshnessMs;
  }

  // ── 1. Persist to KV event journal ──────────────────────────────
  // When kvPersist is false, skip all KV writes (saves 3+ KV ops per event).
  // Used by outbound pipeline events where D1 is the source of truth.
  if (kvPersist && env?.KV_ANALYTICS) {
    const kvPrefix = tenantId ? `${tenantId}:` : '';

    // Best-effort duplicate signal using upstream sourceEventId provenance.
    if (stableSourcePart) {
      try {
        const dedupeKey = `${kvPrefix}event-dedupe:${eventType}:${stableSourcePart}`;
        const seen = await env.KV_ANALYTICS.get(dedupeKey);
        if (seen) {
          metrics.duplicate_events = 1;
        } else {
          await env.KV_ANALYTICS.put(dedupeKey, timestamp, {
            expirationTtl: EVENT_JOURNAL_TTL,
          });
        }
      } catch {
        // Duplicate signal is observational only.
      }
    }

    // Suppress duplicate side effects by tenant + decisionId + actionType when available.
    if (decisionId) {
      try {
        const dedupeKey = `${kvPrefix}event-dedupe:decision:${decisionId}:${String(actionType).slice(0, 80)}`;
        const seen = await env.KV_ANALYTICS.get(dedupeKey);
        if (seen) {
          duplicateSuppressed = true;
          metrics.duplicate_events = 1;
        } else {
          await env.KV_ANALYTICS.put(dedupeKey, timestamp, {
            expirationTtl: EVENT_JOURNAL_TTL,
          });
        }
      } catch {
        // If duplicate suppression cannot be checked, continue fail-open for delivery.
      }
    }

    if (duplicateSuppressed) {
      _flushMetrics(env, metrics).catch(() => { });
      return { eventId, persisted: false, forwarded: false, duplicateSuppressed: true };
    }

    try {
      await Promise.all([
        // Individual event (for replay/audit) — tenant-scoped
        env.KV_ANALYTICS.put(`${kvPrefix}evt:${eventId}`, JSON.stringify(event), {
          expirationTtl: EVENT_JOURNAL_TTL,
        }),
        // Append to recent stream (for admin dashboard / polling consumers)
        _appendToRecentStream(env, event, tenantId),
        // Update lead profile with PQL accumulation
        _updateLeadProfile(env, event, tenantId),
      ]);
      persisted = true;
      metrics.persisted = 1;
    } catch (e) {
      logger.warn('[EventBus] KV persistence failed:', e.message);
      metrics.persist_failed = 1;
    }

    // ── 2. Attempt identity cross-reference ─────────────────────────
    if (kvPersist && identity.email && identity.shop) {
      try {
        await linkIdentity(env, identity.email, identity.shop, node, tenantId);
        metrics.identity_linked = 1;
      } catch (e) {
        logger.warn('[EventBus] Identity linking failed:', e.message);
      }
    }
  }

  const archiveResult = await archiveTelemetryEvent(env, coreEvent, event);
  if (archiveResult.ok) {
    persisted = true;
    metrics.d1_persisted = 1;
  } else if (!archiveResult.skipped) {
    metrics.d1_persist_failed = 1;
  }
  mirrorTelemetryEventToR2(env, coreEvent, event).catch(() => { });
  publishTelemetryToQueue(env, coreEvent, event).catch(() => { });

  // ── 3. Forward to marketing worker (with retry + DLQ) ────────────
  // The marketing worker ONLY accepts source='visibility-analytics' (its TRUSTED_SOURCE).
  // All events flow through this analytics engine, so we are always the source from
  // marketing's perspective. The originating node is preserved in data._sourceNode.
  if (env?.MARKETING) {
    // Build the authority context envelope (canonical shape)
    const authorityContext = decisionId
      ? {
        decisionId,
        source: 'visibility-analytics', // required by governance-ingress validateAuthorityContext
        allowed: true,                   // analytics only emits when the decision was approved
        actorTenantId: tenantId || null, // tenant analytics is acting on behalf of (audit trail)
        targetTenantId: tenantId || null,
        signedDecisionToken: decisionToken || null,
        actionType,
        hash: authorityHash,
        issuedAt: timestamp,
      }
      : null;

    // Build the envelope the marketing worker expects: { event, source, timestamp, data }
    const marketingEnvelope = {
      event: event.event,
      publicEvent: event.publicEvent,
      source: 'visibility-analytics', // MUST be exactly this — marketing rejects anything else
      timestamp: event.timestamp,
      data: {
        ...event.data,
        tenantId: tenantId || null, // guarantee always present for governance targetTenantId resolution
        _sourceNode: node, // preserve originating node for attribution
        _pqlDelta: event.pqlDelta,
        _plgStage: event.plgStage,
        _platformEventId: event.id,
        _publicEventName: event.publicEvent,
        _sourceEventId: stableSourcePart || null,
        _pipelineFreshnessMs: freshnessMs,
        _authorityDecisionId: decisionId || null,
        _authorityDecisionToken: decisionToken,
        _authorityHash: authorityHash,
        _actionType: actionType,
        // Canonical authority context (preferred shape for new code)
        authorityContext,
        event_id: coreEvent.event_id,
        correlation_id: coreEvent.correlation_id,
        tenant_id: coreEvent.tenant_id,
        source_worker: coreEvent.source_worker,
        channel: coreEvent.channel,
        schema_version: coreEvent.schema_version,
      },
      schemaVersion,
      schema_version: CORE_EVENT_SCHEMA_VERSION,
    };

    const retryDelaysMs = _resolveRetryDelaysMs(env);
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      const startedAtMs = Date.now();
      let timeoutId = null;
      try {
        const controller = new AbortController();
        timeoutId = setTimeout(() => controller.abort(), SERVICE_BINDING_TIMEOUT);
        const response = await env.MARKETING.fetch(
          new Request('https://internal/events', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
              'cf-worker': 'visibility-analytics', // required by marketing's service-binding gate
            },
            body: JSON.stringify(marketingEnvelope),
            signal: controller.signal,
          })
        );
        clearTimeout(timeoutId);
        timeoutId = null;
        forwarded = response.ok;
        const latencyMs = Math.max(0, Date.now() - startedAtMs);
        await recordEventRetry(env, {
          eventId,
          correlationId: coreEvent.correlation_id,
          tenantId: coreEvent.tenant_id,
          sourceWorker: coreEvent.source_worker,
          eventType,
          attempt: attempt + 1,
          status: forwarded ? 'success' : 'failed',
          latencyMs,
          errorMessage: forwarded ? null : `HTTP ${response.status}`,
          nextDelayMs: forwarded ? null : retryDelaysMs[attempt] || null,
        });
        if (forwarded) {
          metrics.forwarded = 1;
          break; // success — stop retrying
        }
        logger.warn(
          `[EventBus] Marketing forwarding attempt ${attempt + 1} failed: ${response.status}`
        );
      } catch (e) {
        logger.warn(`[EventBus] Marketing binding attempt ${attempt + 1} error:`, e.message);
        await recordEventRetry(env, {
          eventId,
          correlationId: coreEvent.correlation_id,
          tenantId: coreEvent.tenant_id,
          sourceWorker: coreEvent.source_worker,
          eventType,
          attempt: attempt + 1,
          status: 'failed',
          latencyMs: Math.max(0, Date.now() - startedAtMs),
          errorMessage: e.message,
          nextDelayMs: retryDelaysMs[attempt] || null,
        });
      } finally {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
      }
      if (attempt < retryDelaysMs.length) {
        const baseDelayMs = retryDelaysMs[attempt];
        const jitterMs = baseDelayMs > 0 ? Math.floor(Math.random() * 100) : 0;
        await new Promise((r) => setTimeout(r, baseDelayMs + jitterMs));
      }
    }

    // Dead-letter: persist failed events in KV for manual replay
    if (!forwarded) {
      metrics.fwd_failed = 1;
      await recordDlqEvent(env, {
        payload: marketingEnvelope,
        coreEvent,
        dropReason: 'marketing_forward_failed',
        errorMessage: 'Marketing service binding did not accept the event',
        retryCount: retryDelaysMs.length + 1,
      });
      if (env?.KV_ANALYTICS) {
        try {
          await env.KV_ANALYTICS.put(
            `dlq:marketing:${eventId}`,
            JSON.stringify(marketingEnvelope),
            { expirationTtl: 7 * 24 * 3600 } // 7-day retention for replay
          );
          logger.warn(`[EventBus] Event ${eventId} written to DLQ for manual replay`);
        } catch (dlqErr) {
          logger.error('[EventBus] DLQ write failed:', dlqErr.message);
        }
      }
    }
  }

  // ── 4. Flush accumulated metrics in a single KV write ──────────
  if (kvPersist) {
    _flushMetrics(env, metrics).catch(() => { });
  }

  return { eventId, persisted, forwarded };
}

// ── Identity Resolution ───────────────────────────────────────────────

const IDENTITY_TTL = 365 * 24 * 3600; // 1 year

/**
 * Link a shop domain to an email address (bidirectional).
 * Called when both identifiers are known (e.g., Shopify install callback,
 * or when a Cockpit user links their Shopify store).
 *
 * @param {object} env
 * @param {string} email
 * @param {string} shop — e.g. 'store.myshopify.com'
 * @param {string} source — which node established the link
 */
export async function linkIdentity(env, email, shop, source = 'unknown', tenantId = '') {
  if (!env?.KV_ANALYTICS || !email || !shop) {
    return;
  }

  const prefix = tenantId ? `${tenantId}:` : '';
  const now = new Date().toISOString();

  // Shop → Email mapping (tenant-scoped)
  const shopKey = `${prefix}identity:shop:${shop}`;
  const shopPayload = await encryptObjectPII({ email, linkedAt: now, source }, env.ENCRYPTION_KEY);
  await env.KV_ANALYTICS.put(shopKey, JSON.stringify(shopPayload), { expirationTtl: IDENTITY_TTL });

  // Email → Shops mapping (tenant-scoped, multiple shops possible)
  const emailKey = await hashKVKey(`${prefix}identity:email`, email);
  let emailRecord;
  try {
    emailRecord = (await env.KV_ANALYTICS.get(emailKey, 'json')) || {};
  } catch {
    emailRecord = {};
  }

  const shops = new Set(emailRecord.shops || []);
  shops.add(shop);
  emailRecord.shops = [...shops];
  emailRecord.linkedAt = now;

  await env.KV_ANALYTICS.put(emailKey, JSON.stringify(emailRecord), {
    expirationTtl: IDENTITY_TTL,
  });
}

/**
 * Resolve a shop domain to an email address (if linked).
 * @param {object} env
 * @param {string} shop
 * @returns {Promise<string|null>}
 */
export async function resolveShopToEmail(env, shop, tenantId = '') {
  if (!env?.KV_ANALYTICS || !shop) {
    return null;
  }
  try {
    const prefix = tenantId ? `${tenantId}:` : '';
    const record = await env.KV_ANALYTICS.get(`${prefix}identity:shop:${shop}`, 'json');
    // Backward compat: try unscoped key if tenant-scoped key not found
    const effectiveRecord =
      record || (tenantId ? await env.KV_ANALYTICS.get(`identity:shop:${shop}`, 'json') : null);
    if (!effectiveRecord) {
      return null;
    }
    const decrypted = await decryptObjectPII(effectiveRecord, env.ENCRYPTION_KEY);
    return decrypted?.email || null;
  } catch {
    return null;
  }
}

/**
 * Resolve an email to associated shop domains (if any).
 * @param {object} env
 * @param {string} email
 * @returns {Promise<string[]>}
 */
export async function resolveEmailToShops(env, email, tenantId = '') {
  if (!env?.KV_ANALYTICS || !email) {
    return [];
  }
  try {
    const prefix = tenantId ? `${tenantId}:` : '';
    const emailKey = await hashKVKey(`${prefix}identity:email`, email);
    let record = await env.KV_ANALYTICS.get(emailKey, 'json');
    // Backward compat: try unscoped key if tenant-scoped key not found
    if (!record && tenantId) {
      const unscopedKey = await hashKVKey('identity:email', email);
      record = await env.KV_ANALYTICS.get(unscopedKey, 'json');
    }
    return record?.shops || [];
  } catch {
    return [];
  }
}

// ── Lead Profile + PQL Accumulation ───────────────────────────────────

/**
 * Get or create a lead profile for a given identity.
 *
 * @param {object} env
 * @param {object} identity — { email?, shop? }
 * @returns {Promise<object|null>} Lead profile or null
 */
export async function getLeadProfile(env, identity, tenantId = '') {
  if (!env?.KV_ANALYTICS) {
    return null;
  }
  const key = await _leadKey(identity, tenantId);
  if (!key) {
    return null;
  }
  try {
    let profile = await env.KV_ANALYTICS.get(key, 'json');
    // Backward compat: try unscoped key if tenant-scoped not found
    if (!profile && tenantId) {
      const unscopedKey = await _leadKey(identity, '');
      profile = unscopedKey ? await env.KV_ANALYTICS.get(unscopedKey, 'json') : null;
    }
    return profile || _newLeadProfile(identity);
  } catch {
    return _newLeadProfile(identity);
  }
}

async function _leadKey(identity, tenantId = '') {
  const prefix = tenantId ? `${tenantId}:` : '';
  // Prefer email-based key (more stable across nodes) — email is hashed for GDPR-safe KV keys
  if (identity?.email) {
    const hashed = await hashEmail(identity.email);
    return `${prefix}lead:email:${hashed}`;
  }
  if (identity?.shop) {
    return `${prefix}lead:shop:${identity.shop}`;
  }
  return null;
}

function _newLeadProfile(identity) {
  return {
    email: identity?.email || null,
    shop: identity?.shop || null,
    pqlScore: 0,
    pqlSegment: 'cold',
    eventCount: 0,
    firstSeen: new Date().toISOString(),
    lastSeen: new Date().toISOString(),
    lastEvent: null,
    plgStages: {},
    node: identity?.node || 'unknown',
    planId: identity?.planId || null,
    recentEvents: [],
  };
}

/**
 * Internal: Update lead profile with a new event and accumulate PQL score.
 * Uses optimistic concurrency: if another writer bumped the version between
 * our read and write, we re-read and retry once.
 */
async function _updateLeadProfile(env, event, tenantId = '') {
  const key = await _leadKey(event.identity, tenantId);
  if (!key || !env?.KV_ANALYTICS) {
    return;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    let profile;
    try {
      profile = (await env.KV_ANALYTICS.get(key, 'json')) || _newLeadProfile(event.identity);
    } catch {
      profile = _newLeadProfile(event.identity);
    }

    const readVersion = profile._version || 0;

    // Accumulate PQL score (floor at 0)
    profile.pqlScore = Math.max(0, (profile.pqlScore || 0) + (event.pqlDelta || 0));
    profile.pqlSegment = classifyPQL(profile.pqlScore);

    // Update metadata
    profile.eventCount = (profile.eventCount || 0) + 1;
    profile.lastSeen = event.timestamp;
    profile.lastEvent = event.event;

    // Track PLG stages reached
    if (event.plgStage && event.plgStage !== 'unknown') {
      profile.plgStages[event.plgStage] = event.timestamp;
    }

    // Update identity fields if newly available
    if (event.identity.email && !profile.email) {
      profile.email = event.identity.email;
    }
    if (event.identity.shop && !profile.shop) {
      profile.shop = event.identity.shop;
    }
    if (event.identity.planId) {
      profile.planId = event.identity.planId;
    }

    // Append event summary to recent list (capped)
    const recentEvents = profile.recentEvents || [];
    recentEvents.push({
      event: event.event,
      timestamp: event.timestamp,
      plgStage: event.plgStage,
      pqlDelta: event.pqlDelta,
    });
    if (recentEvents.length > MAX_LEAD_EVENTS) {
      profile.recentEvents = recentEvents.slice(-MAX_LEAD_EVENTS);
    } else {
      profile.recentEvents = recentEvents;
    }

    // Bump version for optimistic concurrency
    profile._version = readVersion + 1;

    await env.KV_ANALYTICS.put(key, JSON.stringify(profile), {
      expirationTtl: IDENTITY_TTL,
    });

    // Verify no concurrent write overwrote our read (best-effort check)
    if (attempt === 0) {
      try {
        const verify = await env.KV_ANALYTICS.get(key, 'json');
        if (verify && verify._version === profile._version) {
          break;
        } // Our write stuck
        // Version mismatch — another writer intervened; retry
        logger.warn(`[EventBus] Lead profile ${key} version conflict, retrying`);
      } catch {
        break;
      } // KV read error — accept the write
    }
  }
}

// ── Recent Event Stream ───────────────────────────────────────────────

/**
 * Internal: Append event to the recent global stream.
 * Uses append-only individual KV keys to eliminate the read-modify-write
 * race condition that existed when all events shared a single JSON array key.
 *
 * Key format: platform:evt:{timestamp_ms_padded}:{id}
 * Event data stored as KV metadata (< 1KB per event) for efficient list() reads.
 * TTL-based auto-cleanup replaces manual array slicing.
 */
async function _appendToRecentStream(env, event, tenantId = '') {
  if (!env?.KV_ANALYTICS) {
    return;
  }
  const prefix = tenantId ? `${tenantId}:` : '';
  const ts = new Date(event.timestamp).getTime();
  const paddedTs = String(ts).padStart(15, '0');
  const seq = String(++_eventSeq).padStart(6, '0');
  const key = `${prefix}platform:evt:${paddedTs}:${seq}:${event.id}`;

  const entry = {
    id: event.id,
    event: event.event,
    source: event.source,
    timestamp: event.timestamp,
    plgStage: event.plgStage,
    decisionId: event.provenance?.decisionId || null,
    authorityHash: event.provenance?.authorityHash || null,
    actionType: event.provenance?.actionType || null,
    identity: {
      email: event.identity.email,
      shop: event.identity.shop,
    },
  };

  await env.KV_ANALYTICS.put(key, '', {
    expirationTtl: EVENT_JOURNAL_TTL,
    metadata: entry,
  });
}

// ── Event Journal (cursor-based consumption) ──────────────────────────

/**
 * Get recent platform events from the journal.
 * Uses KV list() with prefix to enumerate individual event keys.
 * Event data is stored in key metadata for single-call retrieval.
 *
 * @param {object} env
 * @param {object} [options]
 * @param {number} [options.limit=50] — max events to return
 * @param {string} [options.afterId] — cursor: return events after this ID
 * @param {string} [options.source] — filter by source node
 * @param {string} [options.plgStage] — filter by PLG stage
 * @param {string} [options.decisionId] - filter by governance decision correlation id
 * @param {string} [options.actionType] - filter by action type
 * @returns {Promise<{ events: object[], cursor: string|null }>}
 */
export async function getEventJournal(env, options = {}) {
  if (!env?.KV_ANALYTICS) {
    return { events: [], cursor: null };
  }

  const { limit = 50, afterId, source, plgStage, decisionId, actionType, tenantId = '' } = options;
  const kvPrefix = tenantId ? `${tenantId}:platform:evt:` : 'platform:evt:';

  // List all event keys — KV list returns keys in lexicographic order,
  // and our zero-padded timestamp prefix ensures chronological ordering.
  let listResult;
  try {
    listResult = await env.KV_ANALYTICS.list({ prefix: kvPrefix });
  } catch {
    /* silent: KV list failure */ return { events: [], cursor: null };
  }

  const keys = listResult?.keys || [];

  // Extract events from metadata when available; fall back to evt:<id> payloads
  // for backward compatibility with environments/tests that don't return metadata.
  const stream = (
    await Promise.all(
      keys.map(async (k) => {
        if (k.metadata) {
          return k.metadata;
        }
        const keyName = String(k.name || '');
        const eventId = keyName.split(':').pop();
        if (!eventId) {
          return null;
        }
        const evtKey = tenantId ? `${tenantId}:evt:${eventId}` : `evt:${eventId}`;
        const fullEvent = await env.KV_ANALYTICS.get(evtKey, 'json').catch(() => null);
        if (!fullEvent) {
          return null;
        }
        return {
          id: fullEvent.id,
          event: fullEvent.event,
          source: fullEvent.source,
          timestamp: fullEvent.timestamp,
          plgStage: fullEvent.plgStage,
          decisionId: fullEvent.provenance?.decisionId || null,
          authorityHash: fullEvent.provenance?.authorityHash || null,
          actionType: fullEvent.provenance?.actionType || null,
          identity: {
            email: fullEvent.identity?.email || null,
            shop: fullEvent.identity?.shop || null,
          },
        };
      })
    )
  ).filter(Boolean);

  // Apply cursor
  let filtered = stream;
  if (afterId) {
    const idx = filtered.findIndex((e) => e.id === afterId);
    if (idx >= 0) {
      filtered = filtered.slice(idx + 1);
    }
  }

  // Apply filters
  if (source) {
    filtered = filtered.filter((e) => e.source === source);
  }
  if (plgStage) {
    filtered = filtered.filter((e) => e.plgStage === plgStage);
  }
  if (decisionId) {
    filtered = filtered.filter((e) => e.decisionId === decisionId);
  }
  if (actionType) {
    filtered = filtered.filter((e) => e.actionType === actionType);
  }

  const page = filtered.slice(0, limit);
  const cursor = page.length > 0 ? page[page.length - 1].id : null;

  return { events: page, cursor };
}

// ── Convenience: Detect source node from request ──────────────────────

/**
 * Detect which platform node a request originated from.
 *
 * @param {Request} request
 * @returns {{ node: string, shop: string|null, planId: string|null }}
 */
export function detectSourceNode(request) {
  const shopPlan = request.headers.get('X-Shop-Plan');
  const shopDomain = request.headers.get('X-Shop-Domain');
  const cfWorker = request.headers.get('cf-worker');

  // Shopify app: has X-Shop-Plan or X-Shop-Domain headers
  if (shopPlan || shopDomain) {
    return {
      node: 'shopify-app',
      shop: shopDomain || null,
      planId: shopPlan || null,
    };
  }

  // Internal worker: has cf-worker header
  if (cfWorker) {
    return {
      node: cfWorker,
      shop: null,
      planId: null,
    };
  }

  // Default: cockpit/browser user
  return {
    node: 'visibility-cockpit',
    shop: null,
    planId: null,
  };
}

// ── Event Bus Monitoring ──────────────────────────────────────────────

// Append-only metric deltas eliminate the read-modify-write race condition.
// Each flush writes a single KV key with the delta; getHealthStats() aggregates on read.
const METRICS_PREFIX = 'metrics:delta:';
const METRICS_TTL = 30 * 24 * 3600; // 30 days

// Monotonic counter for sub-millisecond metric key ordering.
let _metricsSeq = 0;

/**
 * Increment an event bus counter in KV.
 * Uses append-only keys to avoid read-modify-write races.
 *
 * @param {object} env
 * @param {'emitted'|'persisted'|'forwarded'|'fwd_failed'|'persist_failed'|'identity_linked'} metric
 */
export async function trackMetric(env, metric) {
  if (!env?.KV_ANALYTICS) {
    return;
  }
  try {
    await _flushMetrics(env, { [metric]: 1 });
  } catch (e) {
    // Monitoring must never break the hot path
    logger.warn('[EventBus] Metric tracking failed:', e.message);
  }
}

/**
 * Flush accumulated metrics as a single append-only KV write (1 op, no read).
 * Each invocation writes a unique key; getHealthStats() aggregates all deltas.
 * Eliminates the read-modify-write race that existed when using a shared JSON blob.
 */
async function _flushMetrics(env, metrics) {
  if (!env?.KV_ANALYTICS || !metrics) {
    return;
  }
  try {
    const ts = String(Date.now()).padStart(15, '0');
    const seq = String(++_metricsSeq).padStart(6, '0');
    const key = `${METRICS_PREFIX}${ts}:${seq}`;
    await env.KV_ANALYTICS.put(key, '', {
      expirationTtl: METRICS_TTL,
      metadata: { ...metrics, ts: new Date().toISOString() },
    });
  } catch {
    // Monitoring must never break the hot path
  }
}

/**
 * Get event bus health stats for the admin dashboard.
 * Aggregates append-only metric delta keys on read.
 *
 * @param {object} env
 * @returns {Promise<object>}
 */
export async function getHealthStats(env) {
  if (!env?.KV_ANALYTICS) {
    return _emptyStats();
  }
  try {
    const stats = _emptyStats();

    // Aggregate all delta keys (metadata-only, no extra get() calls)
    const listResult = await env.KV_ANALYTICS.list({ prefix: METRICS_PREFIX });
    for (const key of listResult?.keys || []) {
      const delta = key.metadata;
      if (!delta) {
        continue;
      }
      for (const [metric, value] of Object.entries(delta)) {
        if (metric === 'ts') {
          // Track latest timestamp
          if (!stats.lastUpdated || delta.ts > stats.lastUpdated) {
            stats.lastUpdated = delta.ts;
          }
        } else if (typeof value === 'number') {
          stats[metric] = (stats[metric] || 0) + value;
        }
      }
    }

    // Derived metrics
    const total = stats.forwarded + stats.fwd_failed;
    stats.forwardingSuccessRate =
      total > 0 ? `${((stats.forwarded / total) * 100).toFixed(1)}%` : 'N/A';
    stats.persistenceSuccessRate =
      stats.emitted > 0
        ? `${(((stats.emitted - stats.persist_failed) / stats.emitted) * 100).toFixed(1)}%`
        : 'N/A';
    stats.avgFreshnessMs =
      stats.freshness_samples > 0
        ? Math.round(stats.freshness_total_ms / stats.freshness_samples)
        : 0;
    return stats;
  } catch (e) {
    return { ..._emptyStats(), error: e.message };
  }
}

function _emptyStats() {
  return {
    emitted: 0,
    persisted: 0,
    forwarded: 0,
    fwd_failed: 0,
    persist_failed: 0,
    identity_linked: 0,
    duplicate_events: 0,
    freshness_samples: 0,
    freshness_total_ms: 0,
    avgFreshnessMs: 0,
    lastUpdated: null,
  };
}
