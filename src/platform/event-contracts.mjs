/**
 * Marketing Event Contracts
 *
 * Canonical catalog + validator for events that cross from visibility-analytics
 * into visibility-marketing. This is the executable contract surface.
 */

export const EVENT_SCHEMA = Object.freeze({
    CURRENT_VERSION: 1,
    MIN_SUPPORTED_VERSION: 1,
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

export function validateIncomingPlatformEvent(payload) {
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

    const schemaVersionRaw = payload.schemaVersion ?? EVENT_SCHEMA.CURRENT_VERSION;
    const schemaVersion = Number(schemaVersionRaw);
    if (!Number.isInteger(schemaVersion)) {
        errors.push('schemaVersion must be an integer');
    } else {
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
            schemaVersion,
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