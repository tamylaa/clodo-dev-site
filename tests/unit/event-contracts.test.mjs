import { describe, it, expect } from 'vitest';
import {
    EVENT_SCHEMA,
    MARKETING_EVENT_CATALOG,
    getEventContractSnapshot,
    validateIncomingPlatformEvent,
} from '../../src/platform/event-contracts.mjs';

describe('event-contracts', () => {
    it('exposes a stable, sorted contract snapshot', () => {
        const snapshot = getEventContractSnapshot();
        expect(snapshot.length).toBeGreaterThan(10);
        const names = snapshot.map((r) => r.event);
        const sorted = [...names].sort();
        expect(names).toEqual(sorted);
        expect(snapshot[0]).toHaveProperty('schemaVersion', EVENT_SCHEMA.CURRENT_VERSION);
    });

    it('accepts a valid payload', () => {
        const result = validateIncomingPlatformEvent({
            event: 'user.signup',
            schemaVersion: EVENT_SCHEMA.CURRENT_VERSION,
            data: { email: 'owner@example.com' },
            identity: { email: 'owner@example.com' },
            sourceEventId: 'src-123',
            occurredAt: new Date().toISOString(),
        });
        expect(result.ok).toBe(true);
        expect(result.errors).toEqual([]);
        expect(result.normalized.event).toBe('user.signup');
        expect(result.normalized.schemaVersion).toBe(EVENT_SCHEMA.CURRENT_VERSION);
    });

    it('accepts a strict CoreEvent payload', () => {
        const result = validateIncomingPlatformEvent({
            event: 'outbound.push_sent',
            event_id: crypto.randomUUID(),
            correlation_id: crypto.randomUUID(),
            tenant_id: 'tenant-a',
            source_worker: 'visibility-marketing',
            timestamp: new Date().toISOString(),
            ingestion_timestamp: new Date().toISOString(),
            schema_version: 'v1',
            channel: 'push',
            data: { campaignId: 'cmp_1', deviceToken: 'token-1' },
        }, { enforceCoreEvent: true });

        expect(result.ok).toBe(true);
        expect(result.normalized.coreEvent.event_type).toBe('outbound.push_sent');
        expect(result.normalized.coreEvent.channel).toBe('push');
    });

    it('rejects strict CoreEvent payloads with invalid lineage', () => {
        const result = validateIncomingPlatformEvent({
            event: 'user.signup',
            event_id: 'not-a-uuid',
            correlation_id: crypto.randomUUID(),
            tenant_id: 'tenant-a',
            source_worker: 'unknown-worker',
            timestamp: new Date().toISOString(),
            ingestion_timestamp: new Date().toISOString(),
            schema_version: 'v1',
            channel: 'web',
            data: {},
        }, { enforceCoreEvent: true });

        expect(result.ok).toBe(false);
        expect(result.errors.join(' ')).toContain('event_id must be a UUID');
        expect(result.errors.join(' ')).toContain('Unsupported source_worker');
    });

    it('rejects unknown events', () => {
        const result = validateIncomingPlatformEvent({ event: 'nope.unknown', data: {} });
        expect(result.ok).toBe(false);
        expect(result.errors.join(' ')).toContain('Unknown event type');
    });

    it('rejects required field gaps', () => {
        const result = validateIncomingPlatformEvent({
            event: 'lead.captured',
            schemaVersion: EVENT_SCHEMA.CURRENT_VERSION,
            data: { siteUrl: 'https://example.com' },
        });
        expect(result.ok).toBe(false);
        expect(result.errors.join(' ')).toContain('Missing required data field for lead.captured: email');
    });

    it('rejects schema versions lower than minimum supported', () => {
        const result = validateIncomingPlatformEvent({
            event: 'user.signup',
            schemaVersion: EVENT_SCHEMA.MIN_SUPPORTED_VERSION - 1,
            data: {},
        });
        expect(result.ok).toBe(false);
        expect(result.errors.join(' ')).toContain('deprecated');
    });

    it('rejects schema versions higher than current', () => {
        const result = validateIncomingPlatformEvent({
            event: 'user.signup',
            schemaVersion: EVENT_SCHEMA.CURRENT_VERSION + 1,
            data: {},
        });
        expect(result.ok).toBe(false);
        expect(result.errors.join(' ')).toContain('not supported');
    });

    it('has catalog entries for all required outbound lifecycle events', () => {
        const required = [
            'outbound.email_sent',
            'outbound.email_opened',
            'outbound.email_clicked',
            'outbound.email_replied',
            'outbound.email_bounced',
            'outbound.email_complained',
            'outbound.unsubscribed',
            'outbound.push_sent',
            'outbound.push_opened',
            'outbound.push_clicked',
            'outbound.push_failed',
            'outbound.whatsapp_sent',
            'outbound.whatsapp_delivered',
            'outbound.whatsapp_read',
            'outbound.whatsapp_replied',
            'outbound.whatsapp_failed',
            'attribution.touch_observed',
            'attribution.conversion_observed',
            'attribution.credit_computed',
        ];
        for (const event of required) {
            expect(MARKETING_EVENT_CATALOG[event]).toBeDefined();
        }
    });

    it('rejects missing required attribution fields', () => {
        const touchResult = validateIncomingPlatformEvent({
            event: 'attribution.touch_observed',
            schemaVersion: EVENT_SCHEMA.CURRENT_VERSION,
            data: {
                tenantId: 'tenant-a',
                contactKey: 'key_1',
                source: 'campaign_redirect',
                touchTs: new Date().toISOString(),
            },
        });

        expect(touchResult.ok).toBe(false);
        expect(touchResult.errors.join(' ')).toContain('Missing required data field for attribution.touch_observed: touchId');
        expect(touchResult.errors.join(' ')).toContain('Missing required data field for attribution.touch_observed: channel');
    });
});
