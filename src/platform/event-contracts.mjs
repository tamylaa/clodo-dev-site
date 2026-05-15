/**
 * Marketing Event Contracts
 *
 * Canonical catalog + validator for events that cross from visibility-analytics
 * into visibility-marketing. This is the executable contract surface.
 */

import {
    CORE_EVENT_CHANNELS,
    CORE_EVENT_REQUIRED_FIELDS,
    CORE_EVENT_SCHEMA_VERSION,
    CORE_EVENT_SOURCE_WORKERS,
    inferCoreEventChannel,
    normalizeCoreEventInput,
} from '../contracts/analytics-data.mjs';
import {
    ATTRIBUTION_EVENTS,
    ATTRIBUTION_REQUIRED_FIELDS,
} from '../contracts/attribution-data.mjs';

export const EVENT_SCHEMA = Object.freeze({
    CURRENT_VERSION: 1,
    MIN_SUPPORTED_VERSION: 1,
    CORE_VERSION: CORE_EVENT_SCHEMA_VERSION,
    CORE_REQUIRED_FIELDS: CORE_EVENT_REQUIRED_FIELDS,
    CORE_SOURCE_WORKERS: CORE_EVENT_SOURCE_WORKERS,
    CORE_CHANNELS: CORE_EVENT_CHANNELS,
    COMPATIBILITY: 'backward-additive-only',
});

/**
 * Canonical event contract catalog.
 *
 * Shape:
 * - requiredFields: required keys expected in body.data
 * - deprecated: optional deprecation metadata
 */
export const MARKETING_EVENT_CATALOG = Object.freeze({
    'user.signup': {
        requiredFields: [],
        example: { email: 'owner@example.com', plan: 'starter' },
    },
    'user.converted': {
        requiredFields: [],
        example: { email: 'owner@example.com', plan: 'growth', amount: 29 },
    },
    'user.churned': {
        requiredFields: [],
        example: { email: 'owner@example.com', reason: 'cancelled' },
    },
    'plan.upgraded': {
        requiredFields: [],
        example: { email: 'owner@example.com', fromPlan: 'starter', toPlan: 'growth' },
    },
    'plan.downgraded': {
        requiredFields: [],
        example: { email: 'owner@example.com', fromPlan: 'growth', toPlan: 'starter' },
    },
    'user.app_installed': {
        requiredFields: [],
        example: { shop: 'store.myshopify.com', email: 'owner@example.com' },
    },
    'user.app_uninstalled': {
        requiredFields: [],
        example: { shop: 'store.myshopify.com' },
    },
    'analysis.completed': {
        requiredFields: [],
        example: { shop: 'store.myshopify.com', issueCount: 12 },
    },
    'user.first_analysis': {
        requiredFields: [],
        example: { shop: 'store.myshopify.com' },
    },
    'content.audit_run': {
        requiredFields: [],
        example: { shop: 'store.myshopify.com', productCount: 42 },
    },
    'ai.chat_used': {
        requiredFields: [],
        example: { email: 'owner@example.com' },
    },
    'pattern.detected': {
        requiredFields: [],
        example: { shop: 'store.myshopify.com', pattern: 'duplicate_title' },
    },
    'broken_link.found': {
        requiredFields: [],
        example: { shop: 'store.myshopify.com', url: 'https://store.example/p/abc' },
    },
    'share.created': {
        requiredFields: [],
        example: { owner: 'owner@example.com', token: 'vs_xxx' },
    },
    'share.viewed': {
        requiredFields: [],
        example: { token: 'vs_xxx', viewerId: 'anonymous' },
    },
    'share.engaged': {
        requiredFields: [],
        example: { token: 'vs_xxx', dwellSeconds: 58 },
    },
    'share.cta_clicked': {
        requiredFields: [],
        example: { token: 'vs_xxx', cta: 'start_trial' },
    },
    'share.converted': {
        requiredFields: [],
        example: { token: 'vs_xxx', email: 'new-user@example.com' },
    },
    'share.revoked': {
        requiredFields: [],
        example: { token: 'vs_xxx' },
    },
    'affiliate.click': {
        requiredFields: [],
        example: { affiliateCode: 'clodo', path: '/my' },
    },
    'affiliate.conversion': {
        requiredFields: [],
        example: { affiliateCode: 'clodo', amount: 29 },
    },
    'digest.sent': {
        requiredFields: [],
        example: { email: 'owner@example.com' },
    },
    'flow.triggered': {
        requiredFields: [],
        example: { flow: 'weekly_audit' },
    },
    'insight.generated': {
        requiredFields: [],
        example: { siteId: 'example.com', insightId: 'ins_123' },
    },
    'trial.expiring': {
        requiredFields: [],
        example: { email: 'owner@example.com', daysRemaining: 3 },
    },
    'audit.completed': {
        requiredFields: [],
        example: { email: 'lead@example.com', siteUrl: 'https://example.com' },
    },
    'lead.captured': {
        requiredFields: ['email'],
        example: { email: 'lead@example.com', siteUrl: 'https://example.com' },
    },
    'trial.invited': {
        requiredFields: ['email'],
        example: { email: 'lead@example.com' },
    },
    'audit.rerun': {
        requiredFields: [],
        example: { email: 'lead@example.com' },
    },
    'outbound.prospect_discovered': {
        requiredFields: ['prospectId'],
        example: { prospectId: '123', domain: 'example.com' },
    },
    'outbound.prospect_enriched': {
        requiredFields: ['prospectId'],
        example: { prospectId: '123', contactEmail: 'lead@example.com' },
    },
    'outbound.email_sent': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', email: 'lead@example.com' },
    },
    'outbound.email_opened': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', email: 'lead@example.com' },
    },
    'outbound.email_clicked': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', email: 'lead@example.com' },
    },
    'outbound.email_replied': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', email: 'lead@example.com' },
    },
    'outbound.email_bounced': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', email: 'lead@example.com' },
    },
    'outbound.email_complained': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', email: 'lead@example.com' },
    },
    'outbound.unsubscribed': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', email: 'lead@example.com' },
    },
    'outbound.prospect_converted': {
        requiredFields: ['prospectId'],
        example: { prospectId: '123', email: 'lead@example.com' },
    },
    [ATTRIBUTION_EVENTS.TOUCH_OBSERVED]: {
        requiredFields: ATTRIBUTION_REQUIRED_FIELDS[ATTRIBUTION_EVENTS.TOUCH_OBSERVED],
        example: {
            touchId: 'touch_123',
            tenantId: 'tenant-a',
            contactKey: 'hash_email_abc',
            channel: 'email',
            source: 'campaign_redirect',
            touchTs: '2026-05-15T10:00:00.000Z',
        },
    },
    [ATTRIBUTION_EVENTS.CONVERSION_OBSERVED]: {
        requiredFields: ATTRIBUTION_REQUIRED_FIELDS[ATTRIBUTION_EVENTS.CONVERSION_OBSERVED],
        example: {
            conversionId: 'conv_123',
            tenantId: 'tenant-a',
            contactKey: 'hash_email_abc',
            conversionType: 'trial_started',
            conversionTs: '2026-05-15T10:05:00.000Z',
        },
    },
    [ATTRIBUTION_EVENTS.CREDIT_COMPUTED]: {
        requiredFields: ATTRIBUTION_REQUIRED_FIELDS[ATTRIBUTION_EVENTS.CREDIT_COMPUTED],
        example: {
            tenantId: 'tenant-a',
            conversionId: 'conv_123',
            touchId: 'touch_123',
            modelName: 'time_decay',
            creditWeight: 0.64,
        },
    },
    'outbound.push_sent': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', deviceToken: 'push-token', messageId: 'msg_1' },
    },
    'outbound.push_opened': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', deviceToken: 'push-token', messageId: 'msg_1' },
    },
    'outbound.push_clicked': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', deviceToken: 'push-token', messageId: 'msg_1' },
    },
    'outbound.push_failed': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', deviceToken: 'push-token', errorCode: 'invalid_token' },
    },
    'outbound.whatsapp_sent': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', phone: '+15555550123', messageId: 'wamid.1' },
    },
    'outbound.whatsapp_delivered': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', phone: '+15555550123', messageId: 'wamid.1' },
    },
    'outbound.whatsapp_read': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', phone: '+15555550123', messageId: 'wamid.1' },
    },
    'outbound.whatsapp_replied': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', phone: '+15555550123', messageId: 'wamid.1' },
    },
    'outbound.whatsapp_failed': {
        requiredFields: ['campaignId'],
        example: { campaignId: 'cmp_1', phone: '+15555550123', errorCode: 'undeliverable' },
    },
});

export function getEventContractSnapshot() {
    return Object.keys(MARKETING_EVENT_CATALOG)
        .sort()
        .map((event) => ({
            event,
            schemaVersion: EVENT_SCHEMA.CURRENT_VERSION,
            requiredFields: [...(MARKETING_EVENT_CATALOG[event].requiredFields || [])],
            deprecated: MARKETING_EVENT_CATALOG[event].deprecated || null,
            example: MARKETING_EVENT_CATALOG[event].example || {},
        }));
}

function _isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateIncomingPlatformEvent(payload, options = {}) {
    const errors = [];
    const warnings = [];

    if (!_isPlainObject(payload)) {
        return {
            ok: false,
            errors: ['Payload must be a JSON object'],
            warnings,
            normalized: null,
        };
    }

    const event = typeof payload.event === 'string' ? payload.event.trim() : '';
    if (!event) {
        errors.push('Missing required field: event');
    }

    const contract = MARKETING_EVENT_CATALOG[event];
    if (event && !contract) {
        errors.push(`Unknown event type: ${event}`);
    }

    const schemaVersionRaw = payload.schemaVersion ?? payload.schema_version ?? EVENT_SCHEMA.CURRENT_VERSION;
    const schemaVersion = Number(schemaVersionRaw);
    const schemaVersionString = typeof schemaVersionRaw === 'string' ? schemaVersionRaw.trim().toLowerCase() : '';
    const coreSchemaVersion = schemaVersionString === CORE_EVENT_SCHEMA_VERSION;
    if (!Number.isInteger(schemaVersion) && !coreSchemaVersion) {
        errors.push('schemaVersion must be an integer or schema_version must be v1');
    } else if (Number.isInteger(schemaVersion)) {
        if (schemaVersion < EVENT_SCHEMA.MIN_SUPPORTED_VERSION) {
            errors.push(
                `schemaVersion ${schemaVersion} is deprecated; minimum supported is ${EVENT_SCHEMA.MIN_SUPPORTED_VERSION}`
            );
        }
        if (schemaVersion > EVENT_SCHEMA.CURRENT_VERSION) {
            errors.push(
                `schemaVersion ${schemaVersion} is not supported by this worker (current ${EVENT_SCHEMA.CURRENT_VERSION})`
            );
        }
    }

    const data = payload.data ?? {};
    if (!_isPlainObject(data)) {
        errors.push('data must be an object');
    }

    if (contract && _isPlainObject(data)) {
        for (const field of contract.requiredFields || []) {
            const value = data[field];
            if (value === undefined || value === null || value === '') {
                errors.push(`Missing required data field for ${event}: ${field}`);
            }
        }
        if (contract.deprecated?.sunsetAfter) {
            warnings.push(`Event ${event} is deprecated and scheduled for sunset after ${contract.deprecated.sunsetAfter}`);
        }
    }

    let coreEvent = null;
    if (options.enforceCoreEvent === true) {
        const coreValidation = normalizeCoreEventInput(
            {
                ...payload,
                payload: data,
                event_type: payload.event_type || event,
                channel: payload.channel || inferCoreEventChannel(event, data),
            },
            {
                allowGeneratedIds: false,
                allowLegacySchemaVersion: true,
                ingestionTimestamp: payload.ingestion_timestamp || new Date().toISOString(),
            }
        );
        if (!coreValidation.ok) {
            errors.push(...coreValidation.errors);
        }
        warnings.push(...coreValidation.warnings);
        coreEvent = coreValidation.normalized;
    }

    if (errors.length > 0) {
        return { ok: false, errors, warnings, normalized: null };
    }

    return {
        ok: true,
        errors,
        warnings,
        normalized: {
            event,
            data: _isPlainObject(data) ? data : {},
            identity: _isPlainObject(payload.identity) ? payload.identity : {},
            schemaVersion: coreSchemaVersion ? 1 : schemaVersion,
            schema_version: CORE_EVENT_SCHEMA_VERSION,
            coreEvent,
            channel: payload.channel || inferCoreEventChannel(event, data),
            sourceWorker: payload.source_worker || payload.sourceWorker || null,
            eventId: payload.event_id || payload.eventId || null,
            correlationId: payload.correlation_id || payload.correlationId || null,
            sourceEventId:
                typeof payload.sourceEventId === 'string' && payload.sourceEventId.trim()
                    ? payload.sourceEventId.trim()
                    : null,
            occurredAt:
                typeof payload.occurredAt === 'string' && payload.occurredAt.trim()
                    ? payload.occurredAt.trim()
                    : null,
        },
    };
}