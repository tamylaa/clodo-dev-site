/**
 * Integration test: pricing-config → billing-page-template data contract.
 *
 * Ensures `getLocalPricing()` / `buildUSDPricing()` produce data shapes
 * that `buildBillingPage()` can consume without errors.
 */
import { describe, it, expect, vi } from 'vitest';
import { buildBillingPage } from '../../src/render/marketing/billing-entry.mjs';

// We can't easily call getLocalPricing (needs env + fetch), but we can
// call the USD fallback directly and verify the contract.

// Use a dynamic import so we can intercept fetch
const { buildUSDPricing, getLocalPricing } = await import('../../src/workers/pricing-config.mjs');

describe('Pricing → Billing integration', () => {

  describe('buildUSDPricing() output', () => {
    const pricing = buildUSDPricing();

    it('contains tiers with expected tier IDs', () => {
      expect(pricing.tiers).toBeDefined();
      expect(Object.keys(pricing.tiers)).toEqual(
        expect.arrayContaining(['free', 'starter', 'growth', 'pro'])
      );
    });

    it('each tier has name, monthlyUSD, and prices', () => {
      for (const [id, tier] of Object.entries(pricing.tiers)) {
        expect(tier.name).toBeTruthy();
        expect(typeof tier.monthlyUSD).toBe('number');
        expect(tier.prices).toBeDefined();
      }
    });

    it('each tier has prices for monthly/quarterly/annual', () => {
      for (const [id, tier] of Object.entries(pricing.tiers)) {
        for (const period of ['monthly', 'quarterly', 'annual']) {
          const p = tier.prices[period];
          expect(p, `${id}.${period} missing`).toBeDefined();
          expect(typeof p.amount).toBe('number');
          expect(typeof p.display).toBe('string');
          expect(typeof p.months).toBe('number');
          expect(typeof p.days).toBe('number');
        }
      }
    });

    it('quarterly is cheaper per-month than monthly', () => {
      const starter = pricing.tiers.starter;
      const monthlyPerMonth = starter.prices.monthly.amount;
      const quarterlyPerMonth = starter.prices.quarterly.amount / 3;
      expect(quarterlyPerMonth).toBeLessThan(monthlyPerMonth);
    });

    it('annual is cheaper per-month than quarterly', () => {
      const growth = pricing.tiers.growth;
      const quarterlyPerMonth = growth.prices.quarterly.amount / 3;
      const annualPerMonth = growth.prices.annual.amount / 12;
      expect(annualPerMonth).toBeLessThan(quarterlyPerMonth);
    });

    it('free tier has $0 prices', () => {
      const free = pricing.tiers.free;
      expect(free.monthlyUSD).toBe(0);
      expect(free.prices.monthly.amount).toBe(0);
    });

    it('contains trial price', () => {
      expect(pricing.trial).toBeDefined();
      expect(pricing.trial.amount).toBe(100); // $1
    });

    it('contains addons with integrations and features', () => {
      expect(pricing.addons).toBeDefined();
      expect(pricing.addons.integrations).toBeDefined();
      expect(pricing.addons.features).toBeDefined();
    });

    it('contains creditPacks', () => {
      expect(pricing.creditPacks).toBeDefined();
      expect(Object.keys(pricing.creditPacks).length).toBeGreaterThan(0);
    });

    it('contains legacy periods for backward compat', () => {
      expect(pricing.periods).toBeDefined();
      expect(pricing.periods.monthly).toBeDefined();
    });
  });

  describe('buildBillingPage() with real pricing data', () => {
    const pricing = buildUSDPricing();

    it('renders successfully with buildUSDPricing() output', () => {
      const html = buildBillingPage({
        workerUrl: 'https://test.example.com',
        email: 'test@test.com',
        pricing,
        gateways: ['razorpay'],
        subStatus: null,
        siteUrl: 'sc-domain:test.com',
        paymentResult: null,
      });
      expect(typeof html).toBe('string');
      expect(html).toContain('<!DOCTYPE html>');
      expect(html.length).toBeGreaterThan(1000);
    });

    it('displays actual tier prices from pricing-engine', () => {
      const html = buildBillingPage({
        workerUrl: 'https://test.example.com',
        email: 'test@test.com',
        pricing,
        gateways: ['razorpay'],
        subStatus: null,
        siteUrl: 'sc-domain:test.com',
        paymentResult: null,
      });
      // Starter $6, Growth $16, Pro $30
      expect(html).toContain('$6');
      expect(html).toContain('$16');
      expect(html).toContain('$30');
    });

    it('displays all four tier names', () => {
      const html = buildBillingPage({
        workerUrl: 'https://test.example.com',
        email: 'test@test.com',
        pricing,
        gateways: ['razorpay'],
        subStatus: { active: true, subscription: { plan: 'growth', tierName: 'Growth', expiresAt: new Date(Date.now() + 86400000).toISOString() }, credits: 10, remainingDays: 30 },
        siteUrl: 'sc-domain:test.com',
        paymentResult: null,
      });
      expect(html).toContain('Free');
      expect(html).toContain('Starter');
      expect(html).toContain('Growth');
      expect(html).toContain('Pro');
    });

    it('includes competition comparison section', () => {
      const html = buildBillingPage({
        workerUrl: 'https://test.example.com',
        email: 'test@test.com',
        pricing,
        gateways: ['razorpay'],
        subStatus: null,
        siteUrl: 'sc-domain:test.com',
        paymentResult: null,
      });
      expect(html.toLowerCase()).toMatch(/ahrefs|semrush|moz/);
    });
  });
});
