import { describe, expect, it } from 'vitest';

import {
  buildTenantBillingInvoicePayload,
  decorateInvoiceExportForResponse,
} from '../../src/tenancy/tenant-api-billing-reseller.mjs';

describe('tenant-api-billing-reseller helpers', () => {
  it('builds invoice export payload from tenant, billing, and price-book context', () => {
    const payload = buildTenantBillingInvoicePayload({
      siteId: 'site-1',
      tenant: {
        config: {
          site: { name: 'Site 1' },
          branding: { productName: 'ClientBrand', supportEmail: 'support@clientbrand.com' },
        },
      },
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      priceBook: {
        id: 'pb_123',
        name: 'Partner Gold',
        currency: 'USD',
        lineItems: [
          {
            metricCode: 'base_monthly',
            displayName: 'Base monthly wholesale fee',
            billingUnit: 'month',
            unitPriceCents: 1800,
            includedUnits: 1,
          },
        ],
      },
      summary: {
        billingReseller: { partnerSupportEmail: 'billing@clientbrand.com' },
        usageReporting: {
          estimatedWholesaleCents: 1800,
          estimatedRetailCents: 2250,
          estimatedMarginCents: 450,
          calls: 42,
          tokens: 10000,
          extraCalls: 32,
          extraTokenThousands: 10,
        },
      },
    });

    expect(payload.invoiceNumber).toBe('INV-SITE-1-20260401');
    expect(payload.priceBookId).toBe('pb_123');
    expect(payload.partnerSupportEmail).toBe('billing@clientbrand.com');
    expect(payload.lineItems).toHaveLength(1);
  });

  it('decorates an invoice export with artifact download metadata', () => {
    const decorated = decorateInvoiceExportForResponse(
      {
        id: 'invexp_site-1_demo',
        siteId: 'site-1',
        periodStart: '2026-04-01',
        periodEnd: '2026-04-30',
        currency: 'USD',
        exportPayload: { invoiceNumber: 'INV-SITE-1-20260401' },
      },
      'site-1',
      {
        siteName: 'Site 1',
        brandName: 'ClientBrand',
      }
    );

    expect(decorated.artifacts).toBeDefined();
    expect(decorated.artifacts.downloadUrls.csv).toContain('/api/tenants/site-1/billing-reseller/invoice-exports/invexp_site-1_demo/download?format=csv');
  });
});
