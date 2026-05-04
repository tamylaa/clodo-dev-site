import { describe, it, expect, vi } from 'vitest';
import {
    buildAdoptionSummary,
    buildHealthBrief,
    buildSegmentExport,
} from '../../src/platform/growth-context.mjs';

vi.mock('../../src/platform/event-bus.mjs', () => ({
    getLeadProfile: vi.fn(async () => ({
        email: 'owner@example.com',
        shop: 'shop.example.com',
        pqlScore: 42,
        pqlSegment: 'warm',
        eventCount: 8,
        firstSeen: '2026-05-01T00:00:00.000Z',
        lastSeen: '2026-05-03T00:00:00.000Z',
        lastEvent: 'analysis.completed',
    })),
    getEventJournal: vi.fn(async () => ({
        events: [
            {
                id: '1',
                event: 'analysis.completed',
                timestamp: new Date().toISOString(),
                plgStage: 'engagement',
                identity: { email: 'owner@example.com', shop: 'shop.example.com' },
            },
            {
                id: '2',
                event: 'user.signup',
                timestamp: new Date().toISOString(),
                plgStage: 'acquisition',
                identity: { email: 'owner@example.com', shop: 'shop.example.com' },
            },
        ],
        cursor: null,
    })),
    resolveShopToEmail: vi.fn(async () => 'owner@example.com'),
    resolveEmailToShops: vi.fn(async () => ['shop.example.com']),
    getHealthStats: vi.fn(async () => ({
        forwardingSuccessRate: '99.0%',
        persistenceSuccessRate: '99.5%',
        avgFreshnessMs: 1234,
    })),
}));

function createEnv() {
    return {
        KV_ANALYTICS: {
            list: vi.fn(async () => ({
                keys: [{ name: 'lead:email:abc' }, { name: 'lead:email:def' }],
                cursor: null,
            })),
            get: vi.fn(async (key, type) => {
                if (type === 'json') {
                    if (key.includes('abc')) {
                        return {
                            email: 'a@example.com',
                            shop: 'a.example.com',
                            pqlScore: 80,
                            pqlSegment: 'pql',
                            eventCount: 10,
                            lastSeen: '2026-05-03T00:00:00.000Z',
                            lastEvent: 'user.converted',
                        };
                    }
                    return {
                        email: 'b@example.com',
                        shop: 'b.example.com',
                        pqlScore: 20,
                        pqlSegment: 'warm',
                        eventCount: 5,
                        lastSeen: '2026-05-02T00:00:00.000Z',
                        lastEvent: 'analysis.completed',
                    };
                }
                return null;
            }),
        },
    };
}

describe('growth-context', () => {
    it('builds adoption summary with redacted subject and deterministic event counts', async () => {
        const result = await buildAdoptionSummary(createEnv(), {
            email: 'owner@example.com',
            tenantId: 'tenant-1',
            windowDays: 30,
        });

        expect(result.totalEvents).toBe(2);
        expect(result.uniqueEvents).toBe(2);
        expect(result.subject.email).toMatch(/^email:/);
        expect(result.subject.shop).toMatch(/^shop:/);
    });

    it('builds health brief with pipeline freshness and lifecycle fields', async () => {
        const result = await buildHealthBrief(createEnv(), {
            email: 'owner@example.com',
            tenantId: 'tenant-1',
        });

        expect(result.segment).toBe('warm');
        expect(result.pqlScore).toBe(42);
        expect(result.pipeline.avgFreshnessMs).toBe(1234);
        expect(result.lifecycle.lastEvent).toBe('analysis.completed');
    });

    it('exports segment rows with redacted identities only', async () => {
        const result = await buildSegmentExport(createEnv(), {
            tenantId: 'tenant-1',
            segments: ['pql', 'warm'],
            limit: 10,
        });

        expect(result.count).toBe(2);
        expect(result.rows[0].email).toMatch(/^email:/);
        expect(result.rows[0].shop).toMatch(/^shop:/);
        expect(result.rows[0].email).not.toContain('@');
    });
});
