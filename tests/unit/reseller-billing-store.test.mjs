import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createD1HarnessWithFallback } from '../helpers/d1-harness.mjs';
import {
    ensureResellerBillingTables,
    getActiveResellerPriceBook,
    listDownstreamInvoiceExports,
    recordDownstreamInvoiceExport,
    upsertResellerPriceBook,
} from '../../src/database/reseller-billing-store.mjs';

describe('reseller-billing-store', () => {
    let harness;
    let db;

    beforeEach(async () => {
        harness = await createD1HarnessWithFallback({
            bindingName: 'DB',
            databaseIdSuffix: `reseller-${Date.now()}`,
        });
        db = harness.db;
        await ensureResellerBillingTables(db);
    });

    afterEach(async () => {
        await harness?.dispose?.();
        harness = null;
        db = null;
    });

    it('stores and retrieves an active reseller price book with line items', async () => {
        const saved = await upsertResellerPriceBook(
            db,
            'site-1',
            {
                name: 'Partner Gold Book',
                currency: 'USD',
                status: 'active',
                lineItems: [
                    { metricCode: 'base_monthly', unitPriceCents: 1800, billingUnit: 'month' },
                    { metricCode: 'ai_call', unitPriceCents: 12, includedUnits: 25, billingUnit: 'call' },
                    { metricCode: 'ai_1k_token', unitPriceCents: 7, billingUnit: '1k_tokens' },
                ],
            },
            { updatedBy: 'ops@test.com' }
        );

        const active = await getActiveResellerPriceBook(db, 'site-1');

        expect(saved.id).toBeTruthy();
        expect(active.id).toBe(saved.id);
        expect(active.name).toBe('Partner Gold Book');
        expect(active.lineItems).toHaveLength(3);
        expect(active.lineItems.some((item) => item.metricCode === 'base_monthly')).toBe(true);
    });

    it('records downstream invoice export rows against the active price book', async () => {
        const priceBook = await upsertResellerPriceBook(
            db,
            'site-1',
            {
                name: 'Partner Gold Book',
                currency: 'USD',
                status: 'active',
                lineItems: [
                    { metricCode: 'base_monthly', unitPriceCents: 1800, billingUnit: 'month' },
                    { metricCode: 'ai_call', unitPriceCents: 12, includedUnits: 10, billingUnit: 'call' },
                ],
            },
            { updatedBy: 'ops@test.com' }
        );

        const record = await recordDownstreamInvoiceExport(
            db,
            'site-1',
            {
                priceBookId: priceBook.id,
                invoiceFormat: 'json',
                periodStart: '2026-04-01',
                periodEnd: '2026-04-30',
                estimatedWholesaleCents: 1800,
                estimatedRetailCents: 2250,
                estimatedMarginCents: 450,
                usageSnapshot: { calls: 42, tokens: 10000 },
                exportPayload: { invoiceNumber: 'INV-2026-04-site-1' },
            },
            { createdBy: 'ops@test.com' }
        );

        const recent = await listDownstreamInvoiceExports(db, 'site-1');

        expect(record.id).toBeTruthy();
        expect(record.status).toBe('generated');
        expect(record.estimatedRetailCents).toBe(2250);
        expect(recent).toHaveLength(1);
        expect(recent[0].priceBookId).toBe(priceBook.id);
        expect(recent[0].exportPayload.invoiceNumber).toBe('INV-2026-04-site-1');
    });

    it('drops cross-tenant priceBookId references when recording invoice exports', async () => {
        const siteOnePriceBook = await upsertResellerPriceBook(
            db,
            'site-1',
            {
                name: 'Site One',
                currency: 'USD',
                status: 'active',
                lineItems: [{ metricCode: 'base_monthly', unitPriceCents: 1000, billingUnit: 'month' }],
            },
            { updatedBy: 'ops@test.com' }
        );

        const record = await recordDownstreamInvoiceExport(
            db,
            'site-2',
            {
                priceBookId: siteOnePriceBook.id,
                invoiceFormat: 'json',
                periodStart: '2026-04-01',
                periodEnd: '2026-04-30',
                estimatedWholesaleCents: 1000,
                estimatedRetailCents: 1400,
                estimatedMarginCents: 400,
                usageSnapshot: { calls: 12 },
                exportPayload: { invoiceNumber: 'INV-2026-04-site-2' },
            },
            { createdBy: 'ops@test.com' }
        );

        expect(record.priceBookId).toBe(null);
    });

    it('prevents duplicate downstream invoice exports for the same site and period', async () => {
        const priceBook = await upsertResellerPriceBook(
            db,
            'site-1',
            {
                name: 'Partner Gold Book',
                currency: 'USD',
                status: 'active',
                lineItems: [
                    { metricCode: 'base_monthly', unitPriceCents: 1800, billingUnit: 'month' },
                ],
            },
            { updatedBy: 'ops@test.com' }
        );

        const first = await recordDownstreamInvoiceExport(
            db,
            'site-1',
            {
                priceBookId: priceBook.id,
                invoiceFormat: 'json',
                periodStart: '2026-05-01',
                periodEnd: '2026-05-31',
                estimatedWholesaleCents: 1800,
                estimatedRetailCents: 2200,
                estimatedMarginCents: 400,
                usageSnapshot: { calls: 20, tokens: 5000 },
                exportPayload: { invoiceNumber: 'INV-2026-05-site-1-A' },
            },
            { createdBy: 'ops@test.com' }
        );

        const second = await recordDownstreamInvoiceExport(
            db,
            'site-1',
            {
                priceBookId: priceBook.id,
                invoiceFormat: 'json',
                periodStart: '2026-05-01',
                periodEnd: '2026-05-31',
                estimatedWholesaleCents: 1900,
                estimatedRetailCents: 2400,
                estimatedMarginCents: 500,
                usageSnapshot: { calls: 30, tokens: 9000 },
                exportPayload: { invoiceNumber: 'INV-2026-05-site-1-B' },
            },
            { createdBy: 'ops@test.com' }
        );

        const recent = await listDownstreamInvoiceExports(db, 'site-1');

        expect(second.id).toBe(first.id);
        expect(recent).toHaveLength(1);
        expect(recent[0].id).toBe(first.id);
    });
});
