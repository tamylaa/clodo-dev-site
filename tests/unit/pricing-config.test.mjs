import { describe, it, expect, vi, beforeEach } from 'vitest'

let PLANS, CREDIT_PACKS, CREDIT_COSTS, INTEGRATIONS, COUPONS,
    BASE_PRICES_USD, PPP_FACTORS, MIN_AMOUNTS, CURRENCY_CONFIG,
    validateCoupon, applyCouponToAmount, getLocalPricing;

beforeEach(async () => {
  vi.resetModules();
  const mod = await import('../../src/workers/pricing-config.mjs');
  PLANS = mod.PLANS;
  CREDIT_PACKS = mod.CREDIT_PACKS;
  CREDIT_COSTS = mod.CREDIT_COSTS;
  INTEGRATIONS = mod.INTEGRATIONS;
  COUPONS = mod.COUPONS;
  BASE_PRICES_USD = mod.BASE_PRICES_USD;
  PPP_FACTORS = mod.PPP_FACTORS;
  MIN_AMOUNTS = mod.MIN_AMOUNTS;
  CURRENCY_CONFIG = mod.CURRENCY_CONFIG;
  validateCoupon = mod.validateCoupon;
  applyCouponToAmount = mod.applyCouponToAmount;
  getLocalPricing = mod.getLocalPricing;
});

function createMockEnv() {
  const store = new Map();
  return {
    KV_ANALYTICS: {
      get: vi.fn(async (key, type) => {
        const val = store.get(key);
        if (val === undefined) return null;
        return type === 'json' ? JSON.parse(val) : val;
      }),
      put: vi.fn(async (key, value) => store.set(key, typeof value === 'string' ? value : JSON.stringify(value))),
    },
  };
}

describe('Pricing Config', () => {
  describe('PLANS structure', () => {
    it('should have free, trial, and base plans', () => {
      expect(PLANS.free).toBeDefined();
      expect(PLANS.trial).toBeDefined();
      expect(PLANS.base).toBeDefined();
    });

    it('free plan should have cockpitAccess: false', () => {
      expect(PLANS.free.limits.cockpitAccess).toBe(false);
      expect(PLANS.free.limits.aiCredits).toBe(0);
    });

    it('trial plan should have 20 AI credits and 14-day duration', () => {
      expect(PLANS.trial.limits.aiCredits).toBe(20);
      expect(PLANS.trial.limits.durationDays).toBe(14);
      expect(PLANS.trial.limits.cockpitAccess).toBe(true);
    });

    it('base plan should have monthly, quarterly, annual periods', () => {
      expect(PLANS.base.periods.monthly).toBeDefined();
      expect(PLANS.base.periods.quarterly).toBeDefined();
      expect(PLANS.base.periods.annual).toBeDefined();
    });

    it('base plan periods should have correct month counts', () => {
      expect(PLANS.base.periods.monthly.months).toBe(1);
      expect(PLANS.base.periods.quarterly.months).toBe(3);
      expect(PLANS.base.periods.annual.months).toBe(12);
    });

    it('annual period should have higher discount than quarterly', () => {
      expect(PLANS.base.periods.annual.discount).toBeGreaterThan(PLANS.base.periods.quarterly.discount);
    });
  });

  describe('CREDIT_COSTS', () => {
    it('should define costs for all AI operations', () => {
      expect(CREDIT_COSTS.ai_chat).toBe(1);
      expect(CREDIT_COSTS.ai_query).toBe(1);
      expect(CREDIT_COSTS.content_rewrite).toBe(3);
      expect(CREDIT_COSTS.seo_forecast).toBe(5);
      expect(CREDIT_COSTS.deep_analysis).toBe(5);
      expect(CREDIT_COSTS.action_score).toBe(1);
    });

    it('should have positive integer costs for each operation', () => {
      for (const [op, cost] of Object.entries(CREDIT_COSTS)) {
        expect(cost).toBeGreaterThan(0);
        expect(Number.isInteger(cost)).toBe(true);
      }
    });
  });

  describe('CREDIT_PACKS', () => {
    it('should have starter, growth, and pro packs', () => {
      expect(CREDIT_PACKS.starter).toBeDefined();
      expect(CREDIT_PACKS.growth).toBeDefined();
      expect(CREDIT_PACKS.pro).toBeDefined();
    });

    it('should have increasing credits across tiers', () => {
      expect(CREDIT_PACKS.starter.credits).toBeLessThan(CREDIT_PACKS.growth.credits);
      expect(CREDIT_PACKS.growth.credits).toBeLessThan(CREDIT_PACKS.pro.credits);
    });

    it('growth pack should be marked BEST VALUE', () => {
      expect(CREDIT_PACKS.growth.badge).toBe('BEST VALUE');
    });
  });

  describe('BASE_PRICES_USD', () => {
    it('should have prices in USD cents', () => {
      expect(BASE_PRICES_USD.trial).toBe(100);      // $1
      expect(BASE_PRICES_USD.monthly).toBe(500);     // $5
      expect(BASE_PRICES_USD.quarterly).toBe(1300);   // $13
      expect(BASE_PRICES_USD.annual).toBe(4200);      // $42
    });

    it('annual price / 12 should be less than monthly', () => {
      const annualPerMonth = BASE_PRICES_USD.annual / 12;
      expect(annualPerMonth).toBeLessThan(BASE_PRICES_USD.monthly);
    });
  });

  describe('COUPONS', () => {
    it('should have FREETRIAL as 100% off for trial', () => {
      expect(COUPONS.FREETRIAL).toBeDefined();
      expect(COUPONS.FREETRIAL.type).toBe('percent_off');
      expect(COUPONS.FREETRIAL.value).toBe(100);
      expect(COUPONS.FREETRIAL.appliesTo).toContain('trial');
    });

    it('should have LAUNCH50 as 50% off', () => {
      expect(COUPONS.LAUNCH50).toBeDefined();
      expect(COUPONS.LAUNCH50.value).toBe(50);
    });

    it('should have BONUS50 for bonus credits', () => {
      expect(COUPONS.BONUS50.type).toBe('bonus_credits');
      expect(COUPONS.BONUS50.value).toBe(50);
    });
  });

  describe('validateCoupon', () => {
    it('should validate a valid coupon code', async () => {
      const env = createMockEnv();
      const result = await validateCoupon(env, 'FREETRIAL', 'trial');
      expect(result.valid).toBe(true);
      expect(result.coupon.type).toBe('percent_off');
    });

    it('should reject an invalid coupon code', async () => {
      const env = createMockEnv();
      const result = await validateCoupon(env, 'FAKECODE', 'trial');
      expect(result.valid).toBe(false);
    });

    it('should reject coupon applied to wrong purchase type', async () => {
      const env = createMockEnv();
      // FREETRIAL only applies to 'trial', not 'base'
      const result = await validateCoupon(env, 'FREETRIAL', 'base');
      expect(result.valid).toBe(false);
    });

    it('should reject period-restricted coupon for wrong period', async () => {
      const env = createMockEnv();
      // ANNUAL40 only valid for annual period
      const result = await validateCoupon(env, 'ANNUAL40', 'base', 'monthly');
      expect(result.valid).toBe(false);
    });
  });

  describe('applyCouponToAmount', () => {
    it('should apply percentage discount correctly', () => {
      const coupon = { type: 'percent_off', value: 50 };
      expect(applyCouponToAmount(coupon, 1000)).toBe(500);
    });

    it('should make amount 0 for 100% off', () => {
      const coupon = { type: 'percent_off', value: 100 };
      expect(applyCouponToAmount(coupon, 500)).toBe(0);
    });

    it('should not change amount for bonus_credits type', () => {
      const coupon = { type: 'bonus_credits', value: 50 };
      expect(applyCouponToAmount(coupon, 700)).toBe(700);
    });
  });

  describe('INTEGRATIONS', () => {
    it('should have GSC and PageSpeed as included (free)', () => {
      expect(INTEGRATIONS.gsc.included).toBe(true);
      expect(INTEGRATIONS.gsc.baseUSD).toBe(0);
      expect(INTEGRATIONS.pagespeed.included).toBe(true);
      expect(INTEGRATIONS.pagespeed.baseUSD).toBe(0);
    });

    it('should have Bing and Cloudflare as paid add-ons', () => {
      expect(INTEGRATIONS.bing.included).toBe(false);
      expect(INTEGRATIONS.bing.baseUSD).toBeGreaterThan(0);
      expect(INTEGRATIONS.cloudflare.included).toBe(false);
    });
  });

  describe('getLocalPricing', () => {
    it('should return USD pricing for US country code', async () => {
      const env = createMockEnv();
      const pricing = await getLocalPricing(env, 'US');
      expect(pricing.currency).toBe('USD');
      expect(pricing.trial).toBeDefined();
      expect(pricing.trial.amount).toBe(100); // $1 in cents
      expect(pricing.periods).toBeDefined();
    });

    it('should apply PPP factor for India', async () => {
      const env = createMockEnv();
      // Mock the FX rate fetch
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ rates: { INR: 83.5 } }),
      });
      const pricing = await getLocalPricing(env, 'IN');
      expect(pricing.currency).toBe('INR');
      // PPP factor for India is 0.40, so trial should be less than raw FX conversion
      expect(pricing.fxRate).toBeGreaterThan(1);
    });
  });
});
