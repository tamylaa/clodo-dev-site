import { describe, expect, it } from 'vitest';
import { buildInvoiceExportArtifactBundle } from '../../src/tenancy/invoice-artifact-service.mjs';

describe('invoice-artifact-service', () => {
    it('builds downloadable CSV and PDF artifacts from an invoice export record', () => {
        const bundle = buildInvoiceExportArtifactBundle(
            {
                id: 'invexp_site-1_demo',
                siteId: 'site-1',
                periodStart: '2026-04-01',
                periodEnd: '2026-04-30',
                currency: 'USD',
                estimatedWholesaleCents: 1800,
                estimatedRetailCents: 2250,
                estimatedMarginCents: 450,
                exportPayload: {
                    invoiceNumber: 'INV-SITE-1-20260401',
                    lineItems: [
                        {
                            metricCode: 'base_monthly',
                            label: 'Base monthly wholesale fee',
                            billingUnit: 'month',
                            unitPriceCents: 1800,
                            includedUnits: 1,
                        },
                    ],
                    usage: {
                        calls: 42,
                        tokens: 10000,
                        extraCalls: 32,
                        extraTokenThousands: 10,
                    },
                },
            },
            {
                siteName: 'Site 1',
                brandName: 'Client Brand',
                partnerSupportEmail: 'billing@clientbrand.com',
            }
        );

        expect(bundle.csv.fileName).toContain('site-1');
        expect(bundle.csv.contentType).toContain('text/csv');
        expect(bundle.csv.body).toContain('Invoice Number,Site ID,Site Name,Period Start,Period End,Currency');
        expect(bundle.csv.body).toContain('INV-SITE-1-20260401');
        expect(bundle.pdf.contentType).toBe('application/pdf');
        expect(bundle.pdf.body).toBeInstanceOf(Uint8Array);
        expect(new TextDecoder().decode(bundle.pdf.body.slice(0, 8))).toContain('%PDF-1.');
    });
});
