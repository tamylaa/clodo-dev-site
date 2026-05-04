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

    it('has catalog entries for all required outbound email lifecycle events', () => {
        const required = [
            'outbound.email_sent',
            'outbound.email_opened',
            'outbound.email_clicked',
            'outbound.email_replied',
            'outbound.email_bounced',
            'outbound.email_complained',
            'outbound.unsubscribed',
        ];
        for (const event of required) {
            expect(MARKETING_EVENT_CATALOG[event]).toBeDefined();
        }
    });
});
