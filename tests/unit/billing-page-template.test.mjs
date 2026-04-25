import { describe, it, expect, vi } from 'vitest';
import { buildBillingPage } from '../../src/render/marketing/billing-entry.mjs';

// ── Minimal pricing fixture matching getLocalPricing() / buildUSDPricing() shape ──
function makePricing() {
  return {
    currency: 'USD',
    currencyConfig: { code: 'USD', symbol: '$', subunits: 100 },
    fxRate: 1,
    pppFactor: 1,
    countryCode: 'US',
    trial: { amount: 100, currency: 'usd', display: '$1.00' },
    tiers: {
      free: {
        name: 'Free', monthlyUSD: 0, tagline: 'Get started',
        prices: {
          monthly: { amount: 0, display: '$0', months: 1, days: 30, discount: 0, perMonth: null, savedPercent: null },
          quarterly: { amount: 0, display: '$0', months: 3, days: 90, discount: 0.15, perMonth: null, savedPercent: '15%' },
          annual: { amount: 0, display: '$0', months: 12, days: 360, discount: 0.35, perMonth: null, savedPercent: '35%' }
        }
      },
      starter: {
        name: 'Starter', monthlyUSD: 600, tagline: 'For hobbyists',
        prices: {
          monthly: { amount: 600, display: '$6.00', months: 1, days: 30, discount: 0, perMonth: '$6.00/mo', savedPercent: null },
          quarterly: { amount: 1530, display: '$15.30', months: 3, days: 90, discount: 0.15, perMonth: '$5.10/mo', savedPercent: '15%' },
          annual: { amount: 4680, display: '$46.80', months: 12, days: 360, discount: 0.35, perMonth: '$3.90/mo', savedPercent: '35%' }
        }
      },
      growth: {
        name: 'Growth', monthlyUSD: 1600, tagline: 'For growing sites',
        prices: {
          monthly: { amount: 1600, display: '$16.00', months: 1, days: 30, discount: 0, perMonth: '$16.00/mo', savedPercent: null },
          quarterly: { amount: 4080, display: '$40.80', months: 3, days: 90, discount: 0.15, perMonth: '$13.60/mo', savedPercent: '15%' },
          annual: { amount: 12480, display: '$124.80', months: 12, days: 360, discount: 0.35, perMonth: '$10.40/mo', savedPercent: '35%' }
        }
      },
      pro: {
        name: 'Pro', monthlyUSD: 3000, tagline: 'Full power',
        prices: {
          monthly: { amount: 3000, display: '$30.00', months: 1, days: 30, discount: 0, perMonth: '$30.00/mo', savedPercent: null },
          quarterly: { amount: 7650, display: '$76.50', months: 3, days: 90, discount: 0.15, perMonth: '$25.50/mo', savedPercent: '15%' },
          annual: { amount: 23400, display: '$234.00', months: 12, days: 360, discount: 0.35, perMonth: '$19.50/mo', savedPercent: '35%' }
        }
      },
    },
    periods: {
      monthly: { amount: 500, months: 1, days: 30, discount: 0 },
      quarterly: { amount: 1300, months: 3, days: 90, discount: 0.15 },
      annual: { amount: 4200, months: 12, days: 360, discount: 0.35 },
    },
    creditPacks: {
      micro: { credits: 5, pricing: { amount: 100, display: '$1.00' } },
    },
    integrations: {},
    addons: {
      integrations: {
        cloudflare: { name: 'Cloudflare Analytics', monthlyUSD: 200, pricing: { amount: 200, display: '$2.00' } },
      },
      features: {},
    },
    fxInfo: { rate: 1, ppp: 1, effective: 1, cached: false },
  };
}

function buildDefault(overrides = {}) {
  return buildBillingPage({
    workerUrl: 'https://visibility.clodo.dev',
    email: 'user@test.com',
    pricing: makePricing(),
    gateways: ['razorpay'],
    subStatus: null,
    siteUrl: 'sc-domain:clodo.dev',
    paymentResult: null,
    ...overrides,
  });
}

describe('billing-page-template', () => {

  describe('buildBillingPage()', () => {

    it('returns valid HTML string', () => {
      const html = buildDefault();
      expect(typeof html).toBe('string');
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('</html>');
    });

    // ── Tier display ───────────────────────────────────────────────────

    it('renders all four tier names', () => {
      const html = buildDefault();
      expect(html).toContain('Free');
      expect(html).toContain('Starter');
      expect(html).toContain('Growth');
      expect(html).toContain('Pro');
    });

    it('displays tier monthly prices', () => {
      const html = buildDefault();
      expect(html).toContain('$6');
      expect(html).toContain('$16');
      expect(html).toContain('$30');
    });

    it('stays resilient when fxRate metadata is missing', () => {
      const pricing = makePricing();
      delete pricing.fxRate;
      const html = buildDefault({ pricing });

      expect(html).toContain('Pricing');
      expect(html).not.toContain('live rate');
    });

    it('marks Growth tier as popular / recommended', () => {
      const html = buildDefault();
      // Should have a "popular" or "recommended" badge/indicator on Growth
      const growthSection = html.substring(
        html.indexOf('Growth'),
        html.indexOf('Pro')
      );
      // The growth card should contain some indicator (popular, recommended, etc.)
      expect(growthSection.toLowerCase()).toMatch(/popular|recommended|best value/);
    });

    // ── Period toggle ──────────────────────────────────────────────────

    it('includes period toggle (monthly / quarterly / annual)', () => {
      const html = buildDefault();
      expect(html.toLowerCase()).toContain('monthly');
      expect(html.toLowerCase()).toContain('quarterly');
      expect(html.toLowerCase()).toContain('annual');
    });

    it('includes per-period price data attributes for dynamic switching', () => {
      const html = buildDefault();
      // Should have data-monthly, data-quarterly, data-annual attributes
      expect(html).toContain('data-monthly');
      expect(html).toContain('data-quarterly');
      expect(html).toContain('data-annual');
    });

    // ── Trial banner ───────────────────────────────────────────────────

    it('shows trial offer', () => {
      const html = buildDefault();
      expect(html).toMatch(/trial|\$1/i);
    });

    // ── Competitor comparison ──────────────────────────────────────────

    it('shows competitor comparison prices', () => {
      const html = buildDefault();
      // Should reference known competitors
      expect(html).toMatch(/ahrefs|semrush|moz/i);
    });

    // ── Add-ons ────────────────────────────────────────────────────────

    it('does not show add-on section inline (simplified billing page)', () => {
      const html = buildDefault();
      // Add-ons section was removed from inline view to simplify the billing page
      expect(html.toLowerCase()).not.toContain('integration add-ons');
    });

    // ── Security ───────────────────────────────────────────────────────

    it('accepts email parameter without error', () => {
      // Email param is accepted for the checkout flow (passed to Razorpay via server response)
      const html = buildDefault({ email: 'test@evil.com' });
      expect(typeof html).toBe('string');
      expect(html).toContain('<!DOCTYPE html>');
    });

    // ── Payment gateway ────────────────────────────────────────────────

    it('includes Razorpay checkout script when razorpay gateway', () => {
      const html = buildDefault({ gateways: ['razorpay'] });
      expect(html).toContain('razorpay');
    });

    it('includes checkout form and pay button', () => {
      const html = buildDefault();
      expect(html.toLowerCase()).toMatch(/checkout|pay|subscribe/);
    });

    // ── Subscription status ────────────────────────────────────────────

    it('shows active subscription status when provided', () => {
      const html = buildDefault({
        subStatus: { plan: 'growth', expiresAt: new Date(Date.now() + 86400000).toISOString(), credits: 15 },
      });
      // Should display current plan info
      expect(html.toLowerCase()).toContain('growth');
    });

    // ── Credit packs ───────────────────────────────────────────────────

    it('renders credit pack options', () => {
      const html = buildDefault();
      expect(html.toLowerCase()).toContain('credit');
    });

    // ── Payment result display ─────────────────────────────────────────

    it('shows success banner when paymentResult is success', () => {
      const html = buildDefault({ paymentResult: 'success' });
      expect(html).toContain('Payment successful');
    });

    it('shows cancelled banner when paymentResult is cancelled', () => {
      const html = buildDefault({ paymentResult: 'cancelled' });
      expect(html).toContain('cancelled');
    });

    it('shows no banner when paymentResult is null', () => {
      const html = buildDefault({ paymentResult: null });
      expect(html).not.toContain('Payment successful');
      expect(html).not.toContain('Payment was cancelled');
    });

    it('surfaces partner-managed billing portal and support contact when configured', () => {
      const html = buildDefault({
        billingResellerSummary: {
          portal: {
            mode: 'external',
            ready: true,
            whiteLabeled: true,
            partnerPortalUrl: 'https://partner.example.com/billing',
            partnerSupportEmail: 'billing@partner.test',
          },
          margins: { enabled: true },
          usageReporting: { enabled: true },
          riskFlags: [],
          nextSteps: [],
        },
      });

      expect(html).toContain('https://partner.example.com/billing');
      expect(html).toContain('billing@partner.test');
      expect(html).toMatch(/partner-managed billing|partner billing portal|manage billing/i);
    });

    it('shows portal configuration incomplete message when external partner portal is not ready', () => {
      const html = buildDefault({
        billingResellerSummary: {
          portal: {
            mode: 'external',
            ready: false,
            whiteLabeled: true,
            partnerPortalUrl: '',
            partnerSupportEmail: 'ops@partner.test',
          },
          margins: { enabled: false },
          usageReporting: { enabled: false },
          riskFlags: [],
          nextSteps: [],
        },
      });

      expect(html).toContain('Portal configuration incomplete');
      expect(html).toContain('ops@partner.test');
      expect(html).not.toContain('Open partner billing portal');
    });

    it('applies partner portal logo and primary color when provided', () => {
      const html = buildDefault({
        billingResellerSummary: {
          portal: {
            mode: 'external',
            ready: true,
            whiteLabeled: true,
            partnerPortalUrl: 'https://partner.example.com/billing',
            partnerSupportEmail: 'billing@partner.test',
            logoUrl: 'https://assets.partner.test/logo.svg',
            primaryColor: '#0ea5a4',
          },
          margins: { enabled: true },
          usageReporting: { enabled: true },
          riskFlags: [],
          nextSteps: [],
        },
      });

      expect(html).toContain('https://assets.partner.test/logo.svg');
      expect(html).toContain('--partner-accent:#0ea5a4');
    });

    // ── JavaScript state ───────────────────────────────────────────────

    it('initializes JS state with tier-based purchaseType', () => {
      const html = buildDefault();
      // The JavaScript should initialize state with purchaseType
      expect(html).toContain('purchaseType');
    });

    it('includes selectTier function', () => {
      const html = buildDefault();
      expect(html).toContain('selectTier');
    });

    it('includes setPeriod function', () => {
      const html = buildDefault();
      expect(html).toContain('setPeriod');
    });
  });
});
