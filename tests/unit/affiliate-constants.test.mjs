/**
 * Affiliate Constants — unit tests
 *
 * Validates that the frozen constants module exports correct values,
 * maintains immutability, and derived values are consistent.
 */

import { describe, it, expect } from 'vitest';
import {
  AFFILIATE_TIERS,
  MAX_COMMISSION_RATE,
  MIN_COMMISSION_RATE,
  AFFILIATE_COOKIE_DAYS,
  AFFILIATE_REVIEW_HOURS,
  AFFILIATE_ROUTES,
  AFFILIATE_STEPS,
  AFFILIATE_BENEFITS,
  MARKETING_API,
} from '../../src/config/affiliate-constants.mjs';

describe('affiliate-constants', () => {

  // ── Tier Definitions ──────────────────────────────────────────────

  describe('AFFILIATE_TIERS', () => {
    it('exports exactly 4 tiers', () => {
      expect(AFFILIATE_TIERS).toHaveLength(4);
    });

    it('tiers are ordered by ascending minConversions', () => {
      for (let i = 1; i < AFFILIATE_TIERS.length; i++) {
        expect(AFFILIATE_TIERS[i].minConversions).toBeGreaterThan(
          AFFILIATE_TIERS[i - 1].minConversions
        );
      }
    });

    it('tiers are ordered by ascending rate', () => {
      for (let i = 1; i < AFFILIATE_TIERS.length; i++) {
        expect(AFFILIATE_TIERS[i].rate).toBeGreaterThan(AFFILIATE_TIERS[i - 1].rate);
      }
    });

    it('first tier starts at 0 conversions', () => {
      expect(AFFILIATE_TIERS[0].minConversions).toBe(0);
    });

    it('all rates are between 0 and 1 (fractional)', () => {
      for (const tier of AFFILIATE_TIERS) {
        expect(tier.rate).toBeGreaterThan(0);
        expect(tier.rate).toBeLessThanOrEqual(1);
      }
    });

    it('each tier has name, minConversions, rate, highlight', () => {
      for (const tier of AFFILIATE_TIERS) {
        expect(tier).toHaveProperty('name');
        expect(tier).toHaveProperty('minConversions');
        expect(tier).toHaveProperty('rate');
        expect(tier).toHaveProperty('highlight');
        expect(typeof tier.name).toBe('string');
        expect(typeof tier.minConversions).toBe('number');
        expect(typeof tier.rate).toBe('number');
        expect(typeof tier.highlight).toBe('boolean');
      }
    });

    it('exactly one tier has highlight=true', () => {
      const highlighted = AFFILIATE_TIERS.filter(t => t.highlight);
      expect(highlighted).toHaveLength(1);
      expect(highlighted[0]).toBe(AFFILIATE_TIERS[0]); // Starter highlighted
    });

    it('is frozen / immutable', () => {
      expect(Object.isFrozen(AFFILIATE_TIERS)).toBe(true);
      for (const tier of AFFILIATE_TIERS) {
        expect(Object.isFrozen(tier)).toBe(true);
      }
    });

    it('contains the expected tier names', () => {
      const names = AFFILIATE_TIERS.map(t => t.name);
      expect(names).toEqual(['Starter', 'Silver', 'Gold', 'Platinum']);
    });
  });

  // ── Derived Values ────────────────────────────────────────────────

  describe('derived rates', () => {
    it('MAX_COMMISSION_RATE equals last tier rate', () => {
      expect(MAX_COMMISSION_RATE).toBe(AFFILIATE_TIERS[AFFILIATE_TIERS.length - 1].rate);
    });

    it('MIN_COMMISSION_RATE equals first tier rate', () => {
      expect(MIN_COMMISSION_RATE).toBe(AFFILIATE_TIERS[0].rate);
    });

    it('MIN < MAX', () => {
      expect(MIN_COMMISSION_RATE).toBeLessThan(MAX_COMMISSION_RATE);
    });
  });

  // ── Cookie & Review ───────────────────────────────────────────────

  describe('cookie & review constants', () => {
    it('AFFILIATE_COOKIE_DAYS is a positive integer', () => {
      expect(AFFILIATE_COOKIE_DAYS).toBeGreaterThan(0);
      expect(Number.isInteger(AFFILIATE_COOKIE_DAYS)).toBe(true);
    });

    it('AFFILIATE_REVIEW_HOURS is a positive integer', () => {
      expect(AFFILIATE_REVIEW_HOURS).toBeGreaterThan(0);
      expect(Number.isInteger(AFFILIATE_REVIEW_HOURS)).toBe(true);
    });
  });

  // ── Steps ─────────────────────────────────────────────────────────

  describe('AFFILIATE_STEPS', () => {
    it('exports exactly 3 steps', () => {
      expect(AFFILIATE_STEPS).toHaveLength(3);
    });

    it('steps are numbered 1-3', () => {
      expect(AFFILIATE_STEPS.map(s => s.num)).toEqual([1, 2, 3]);
    });

    it('each step has num, title, description', () => {
      for (const step of AFFILIATE_STEPS) {
        expect(typeof step.num).toBe('number');
        expect(typeof step.title).toBe('string');
        expect(typeof step.description).toBe('string');
        expect(step.title.length).toBeGreaterThan(0);
        expect(step.description.length).toBeGreaterThan(0);
      }
    });

    it('step descriptions reference review hours and cookie days', () => {
      const allText = AFFILIATE_STEPS.map(s => s.description).join(' ');
      expect(allText).toContain(String(AFFILIATE_REVIEW_HOURS));
      expect(allText).toContain(String(AFFILIATE_COOKIE_DAYS));
    });

    it('is frozen', () => {
      expect(Object.isFrozen(AFFILIATE_STEPS)).toBe(true);
    });
  });

  // ── Benefits ──────────────────────────────────────────────────────

  describe('AFFILIATE_BENEFITS', () => {
    it('exports exactly 4 benefits', () => {
      expect(AFFILIATE_BENEFITS).toHaveLength(4);
    });

    it('each benefit has icon, title, description', () => {
      for (const b of AFFILIATE_BENEFITS) {
        expect(typeof b.icon).toBe('string');
        expect(typeof b.title).toBe('string');
        expect(typeof b.description).toBe('string');
        expect(b.icon.length).toBeGreaterThan(0);
      }
    });

    it('benefit descriptions reference commission rates', () => {
      const allText = AFFILIATE_BENEFITS.map(b => b.description).join(' ');
      expect(allText).toContain(String((MIN_COMMISSION_RATE * 100).toFixed(0)));
      expect(allText).toContain(String((MAX_COMMISSION_RATE * 100).toFixed(0)));
    });

    it('is frozen', () => {
      expect(Object.isFrozen(AFFILIATE_BENEFITS)).toBe(true);
    });
  });

  // ── Routes ────────────────────────────────────────────────────────

  describe('AFFILIATE_ROUTES', () => {
    it('has required route paths', () => {
      expect(AFFILIATE_ROUTES.APPLY).toBe('/affiliate');
      expect(AFFILIATE_ROUTES.PORTAL).toBe('/affiliate/portal');
      expect(AFFILIATE_ROUTES.REF).toBe('/ref');
      expect(AFFILIATE_ROUTES.API_ME).toBe('/api/affiliate/me');
    });

    it('all routes start with /', () => {
      for (const path of Object.values(AFFILIATE_ROUTES)) {
        expect(path).toMatch(/^\//);
      }
    });

    it('is frozen', () => {
      expect(Object.isFrozen(AFFILIATE_ROUTES)).toBe(true);
    });
  });

  // ── Marketing API Paths ───────────────────────────────────────────

  describe('MARKETING_API', () => {
    it('has APPLY and PORTAL paths', () => {
      expect(MARKETING_API.APPLY).toBe('/api/affiliate/apply');
      expect(MARKETING_API.PORTAL).toBe('/api/affiliate/portal');
    });

    it('is frozen', () => {
      expect(Object.isFrozen(MARKETING_API)).toBe(true);
    });
  });
});
