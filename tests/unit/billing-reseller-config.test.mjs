import { describe, expect, it } from 'vitest';
import {
    USAGE_EVENT_TYPE,
    aggregateTenantUsage,
    buildDownstreamInvoiceRecord,
    computePartnerInvoiceAmount,
    computeResellerMargin,
    recordTenantUsageEvent,
    resolveBillingPortalDescriptor,
    resolvePartnerPricingPolicy,
} from '../../src/config/billing-reseller.mjs';

function createKvFixture() {
    const store = new Map();
    return {
        store,
        put: async (key, value) => {
            store.set(key, String(value));
        },
        get: async (key) => {
            if (!store.has(key)) {
                return null;
            }
            return store.get(key);
        },
        list: async ({ prefix = '', limit = 1000, cursor } = {}) => {
            const names = [...store.keys()].filter((key) => key.startsWith(prefix));
            const start = cursor ? Number(cursor) : 0;
            const nextChunk = names.slice(start, start + limit);
            const next = start + nextChunk.length;
            const listComplete = next >= names.length;

            return {
                keys: nextChunk.map((name) => ({ name })),
                list_complete: listComplete,
                cursor: listComplete ? undefined : String(next),
            };
        },
    };
}

describe('billing-reseller config helpers', () => {
    it('resolves partner pricing policy and computes per-seat invoice totals', () => {
        const policy = resolvePartnerPricingPolicy(
            {
                pricingModel: 'per_seat',
                seatPriceCents: 900,
                seatCount: 2,
                priceDisplayLabel: 'Seat license',
                billingCycleLabel: 'month',
            },
            { productName: 'PartnerApp' }
        );

        const quote = computePartnerInvoiceAmount(policy, { seats: 3 });

        expect(policy.pricingModel).toBe('per_seat');
        expect(quote.subtotalCents).toBe(2700);
        expect(quote.lineItems).toHaveLength(1);
        expect(quote.lineItems[0].label).toBe('Seat license');
    });

    it('builds portal descriptor readiness and vendor-leak warnings', () => {
        const descriptor = resolveBillingPortalDescriptor(
            {
                portalMode: 'external',
                billingSupportLabel: 'Stripe billing desk',
                partnerSupportEmail: 'support@partner.test',
            },
            {
                productName: 'Partner Console',
                logoUrl: 'https://assets.partner.test/logo.svg',
                primaryColor: '#0ea5a4',
            }
        );

        expect(descriptor.ready).toBe(false);
        expect(descriptor.supportEmail).toBe('support@partner.test');
        expect(descriptor.hasVendorLeaks).toBe(true);
        expect(descriptor.vendorLeaks).toContain('billingSupportLabel');
        expect(descriptor.logoUrl).toContain('assets.partner.test/logo.svg');
    });

    it('records and aggregates tenant usage events by period', async () => {
        const kv = createKvFixture();
        const env = { KV_ANALYTICS: kv };

        await recordTenantUsageEvent(env, 'tenant-a', {
            type: USAGE_EVENT_TYPE.AI_CALL,
            quantity: 3,
            nowMs: Date.UTC(2026, 4, 10),
        });
        await recordTenantUsageEvent(env, 'tenant-a', {
            type: USAGE_EVENT_TYPE.TOKEN_CONSUMED,
            quantity: 2400,
            nowMs: Date.UTC(2026, 4, 11),
        });

        const aggregate = await aggregateTenantUsage(env, 'tenant-a', { period: '2026-05' });

        expect(aggregate.period).toBe('2026-05');
        expect(aggregate.totals.ai_call).toBe(3);
        expect(aggregate.totals.token_consumed).toBe(2400);
        expect(aggregate.eventCount).toBe(2);
    });

    it('builds downstream invoice record with format hint and margin totals', () => {
        const usageAggregate = {
            siteId: 'tenant-a',
            period: '2026-05',
            totals: {
                [USAGE_EVENT_TYPE.AI_CALL]: 5,
                [USAGE_EVENT_TYPE.TOKEN_CONSUMED]: 3500,
            },
            eventCount: 2,
        };

        const record = buildDownstreamInvoiceRecord(
            usageAggregate,
            {
                resellerMarginMode: 'fixed_pct',
                defaultMarkupPercent: 25,
                downstreamInvoiceFormat: 'csv',
                usagePricing: {
                    baseMonthlyCents: 1000,
                    includedAiCalls: 2,
                    aiCallCents: 100,
                    includedTokens: 1000,
                    ai1kTokenCents: 200,
                },
            },
            { productName: 'PartnerApp' }
        );

        expect(record.subtotalCents).toBe(1900);
        expect(record.marginCents).toBe(475);
        expect(record.totalCents).toBe(2375);
        expect(record.format).toBe('csv');
        expect(record.lineItems.length).toBeGreaterThan(0);
    });

    it('computes reseller margin for fixed cents markup mode', () => {
        const result = computeResellerMargin(1200, {
            resellerMarginMode: 'fixed_cents',
            fixedMarkupCents: 350,
        });

        expect(result.wholesaleCents).toBe(1200);
        expect(result.marginCents).toBe(350);
        expect(result.endClientCents).toBe(1550);
    });
});
