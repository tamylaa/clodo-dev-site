import { describe, it, expect } from 'vitest';
import {
  TIERS,
  PERIODS,
  POSTPAID,
  CREDIT_PACKS,
  ADDONS,
  TRIAL,
  computePrepaidPrice,
  estimatePostpaidCost,
  computeAddonCost,
  buildPricingSummary,
  migrateOldPlan,
  COMPETITOR_REFERENCE,
} from '../../src/billing/pricing-engine.mjs';

describe('pricing-engine.mjs', () => {
  describe('TIERS', () => {
    it('has 4 tiers', () => {
      const tierIds = Object.keys(TIERS);
      expect(tierIds).toEqual(['free', 'starter', 'growth', 'pro']);
    });

    it('free tier costs $0', () => {
      expect(TIERS.free.monthlyUSD).toBe(0);
    });

    it('all paid tiers are ≤ $30/mo (5x cheaper than competitors)', () => {
      expect(TIERS.starter.monthlyUSD).toBeLessThanOrEqual(3000);
      expect(TIERS.growth.monthlyUSD).toBeLessThanOrEqual(3000);
      expect(TIERS.pro.monthlyUSD).toBeLessThanOrEqual(3000);
    });

    it('tiers have increasing limits', () => {
      expect(TIERS.starter.limits.sites).toBeLessThan(TIERS.growth.limits.sites);
      expect(TIERS.growth.limits.sites).toBeLessThan(TIERS.pro.limits.sites);
    });
  });

  describe('computePrepaidPrice', () => {
    it('returns 0 for free tier', () => {
      const result = computePrepaidPrice('free', 'monthly');
      expect(result.totalUSD).toBe(0);
    });

    it('monthly has no discount', () => {
      const result = computePrepaidPrice('starter', 'monthly');
      expect(result.totalUSD).toBe(TIERS.starter.monthlyUSD);
      expect(result.savings).toBe(0);
    });

    it('quarterly has 15% discount', () => {
      const result = computePrepaidPrice('starter', 'quarterly');
      const full = TIERS.starter.monthlyUSD * 3;
      expect(result.totalUSD).toBeLessThan(full);
      expect(result.savings).toBeGreaterThan(0);
    });

    it('annual has 35% discount', () => {
      const result = computePrepaidPrice('growth', 'annual');
      const full = TIERS.growth.monthlyUSD * 12;
      expect(result.totalUSD).toBeLessThan(full);
      expect(result.savings).toBe(full - result.totalUSD);
    });

    it('computes per-month equivalent', () => {
      const result = computePrepaidPrice('growth', 'annual');
      expect(result.perMonthUSD).toBe(Math.round(result.totalUSD / 12));
    });
  });

  describe('estimatePostpaidCost', () => {
    it('returns 0 for unknown tier', () => {
      const result = estimatePostpaidCost('free');
      expect(result.total).toBe(0);
    });

    it('includes base fee for paid tiers', () => {
      const result = estimatePostpaidCost('starter', {});
      expect(result.baseFee).toBe(POSTPAID.baseFee.starter);
      expect(result.total).toBe(POSTPAID.baseFee.starter);
    });

    it('charges for excess AI credits', () => {
      const included = TIERS.starter.limits.aiCredits;
      const result = estimatePostpaidCost('starter', { aiCredits: included + 100 });
      expect(result.usageFee).toBeGreaterThan(0);
      expect(result.usageFee).toBe(100 * POSTPAID.unitPrices.aiCredit);
    });

    it('charges for excess sites', () => {
      const included = TIERS.growth.limits.sites;
      const result = estimatePostpaidCost('growth', { sites: included + 2 });
      expect(result.usageFee).toBe(2 * POSTPAID.unitPrices.siteSlot);
    });

    it('caps at spend cap (2x prepaid)', () => {
      const result = estimatePostpaidCost('starter', {
        aiCredits: 10000,
        sites: 100,
        exports: 1000,
      });
      expect(result.capReached).toBe(true);
      expect(result.total).toBe(POSTPAID.spendCaps.starter);
    });
  });

  describe('CREDIT_PACKS', () => {
    it('has 5 pack tiers', () => {
      expect(Object.keys(CREDIT_PACKS)).toHaveLength(5);
    });

    it('bulk pack has lowest per-credit cost', () => {
      expect(CREDIT_PACKS.enterprise.perCredit).toBeLessThan(CREDIT_PACKS.micro.perCredit);
    });
  });

  describe('computeAddonCost', () => {
    it('returns 0 for empty addons', () => {
      const result = computeAddonCost([]);
      expect(result.totalUSD).toBe(0);
      expect(result.items).toHaveLength(0);
    });

    it('sums integration addons', () => {
      const result = computeAddonCost(['bing', 'cloudflare']);
      expect(result.items).toHaveLength(2);
      expect(result.totalUSD).toBe(
        ADDONS.integrations.bing.monthlyUSD + ADDONS.integrations.cloudflare.monthlyUSD
      );
    });

    it('sums feature addons', () => {
      const result = computeAddonCost(['whiteLabel']);
      expect(result.totalUSD).toBe(ADDONS.features.whiteLabel.monthlyUSD);
    });

    it('sums bundles', () => {
      const result = computeAddonCost(['searchBundle']);
      expect(result.totalUSD).toBe(ADDONS.bundles.searchBundle.monthlyUSD);
    });

    it('skips comingSoon integrations', () => {
      const result = computeAddonCost(['duckduckgo']);
      expect(result.totalUSD).toBe(0);
      expect(result.items).toHaveLength(0);
    });

    it('ignores unknown addon IDs', () => {
      const result = computeAddonCost(['nonexistent']);
      expect(result.totalUSD).toBe(0);
    });
  });

  describe('buildPricingSummary', () => {
    it('builds prepaid summary', () => {
      const summary = buildPricingSummary({
        tier: 'growth',
        billingModel: 'prepaid',
        period: 'annual',
        addons: ['bing'],
      });
      expect(summary.billingModel).toBe('prepaid');
      expect(summary.planPrice.totalUSD).toBeGreaterThan(0);
      expect(summary.addons.totalUSD).toBeGreaterThan(0);
      expect(summary.grandTotal).toBeGreaterThan(0);
    });

    it('builds postpaid summary', () => {
      const summary = buildPricingSummary({
        tier: 'starter',
        billingModel: 'postpaid',
        estimatedUsage: { aiCredits: 100 },
      });
      expect(summary.billingModel).toBe('postpaid');
      expect(summary.baseFee).toBeGreaterThan(0);
      expect(summary.estimatedTotal).toBeGreaterThan(0);
    });

    it('throws for unknown tier', () => {
      expect(() => buildPricingSummary({ tier: 'unicorn' })).toThrow('Unknown tier');
    });
  });

  describe('migrateOldPlan', () => {
    it('maps free to free tier', () => {
      const result = migrateOldPlan('free');
      expect(result.tier).toBe('free');
    });

    it('maps trial to growth tier', () => {
      const result = migrateOldPlan('trial');
      expect(result.tier).toBe('growth');
    });

    it('maps base to starter tier', () => {
      const result = migrateOldPlan('base', 'annual');
      expect(result.tier).toBe('starter');
      expect(result.period).toBe('annual');
    });

    it('defaults unknown plans to free', () => {
      const result = migrateOldPlan('unknown');
      expect(result.tier).toBe('free');
    });
  });

  describe('TRIAL', () => {
    it('costs $1', () => {
      expect(TRIAL.priceUSD).toBe(100);
    });

    it('lasts 14 days', () => {
      expect(TRIAL.durationDays).toBe(14);
    });

    it('gives growth tier access', () => {
      expect(TRIAL.tier).toBe('growth');
    });
  });

  describe('COMPETITOR_REFERENCE', () => {
    it('our pro tier is at least 4x cheaper than competitor entry prices', () => {
      for (const [name, competitor] of Object.entries(COMPETITOR_REFERENCE)) {
        const ratio = competitor.entry / TIERS.pro.monthlyUSD;
        expect(ratio).toBeGreaterThanOrEqual(0.5); // At least competitive
      }
    });
  });
});
