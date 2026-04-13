import { describe, it, expect } from 'vitest';
import { buildBillingResellerSummary } from '../../src/tenancy/billing-reseller-service.mjs';

describe('billing-reseller-service', () => {
    it('defaults to direct platform billing with reseller gaps flagged', () => {
        const summary = buildBillingResellerSummary({});

        expect(summary.billingReseller.mode).toBe('direct');
        expect(summary.portal.whiteLabeled).toBe(false);
        expect(summary.margins.enabled).toBe(false);
        expect(summary.usageReporting.enabled).toBe(false);
    });

    it('summarizes partner-hosted billing controls and estimates reseller margin', () => {
        const summary = buildBillingResellerSummary({
            mode: 'reseller',
            vendorVisibility: 'hidden',
            portalMode: 'external',
            partnerPortalUrl: 'https://billing.clientbrand.com',
            partnerSupportEmail: 'billing@clientbrand.com',
            resellerMarginMode: 'fixed_pct',
            defaultMarkupPercent: 30,
            usageReportingEnabled: true,
            downstreamInvoiceFormat: 'csv',
            usagePricing: {
                baseMonthlyCents: 1500,
                aiCallCents: 25,
                ai1kTokenCents: 8,
            },
        }, {
            productName: 'ClientBrand',
        }, {
            calls: 42,
            tokens: 10000,
        });

        expect(summary.portal.whiteLabeled).toBe(true);
        expect(summary.margins.enabled).toBe(true);
        expect(summary.usageReporting.enabled).toBe(true);
        expect(summary.usageReporting.estimatedRetailCents).toBeGreaterThan(0);
        expect(summary.usageReporting.estimatedMarginCents).toBeGreaterThanOrEqual(0);
    });
});
