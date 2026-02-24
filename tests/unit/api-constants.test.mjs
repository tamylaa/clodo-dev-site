import { describe, it, expect } from 'vitest';
import {
  GSC_API,
  PAGESPEED_API,
  AI_LIMITS,
  CACHE_HEADERS,
  EXTERNAL_URLS,
} from '../../src/config/api-constants.mjs';

describe('api-constants.mjs', () => {
  describe('GSC_API', () => {
    it('has a valid base URL', () => {
      expect(GSC_API.BASE_URL).toContain('googleapis.com/webmasters');
    });

    it('has row limits for all query types', () => {
      expect(GSC_API.ROW_LIMITS.QUERIES).toBeGreaterThan(0);
      expect(GSC_API.ROW_LIMITS.PAGES).toBeGreaterThan(0);
      expect(GSC_API.ROW_LIMITS.DATE_SERIES).toBeGreaterThan(0);
      expect(GSC_API.ROW_LIMITS.SEARCH_APPEARANCE).toBeGreaterThan(0);
    });

    it('has 9 dimension sets for the pipeline', () => {
      expect(GSC_API.DIMENSIONS).toHaveLength(9);
    });

    it('is frozen (immutable)', () => {
      expect(Object.isFrozen(GSC_API)).toBe(true);
      expect(Object.isFrozen(GSC_API.ROW_LIMITS)).toBe(true);
      expect(Object.isFrozen(GSC_API.DIMENSIONS)).toBe(true);
    });
  });

  describe('PAGESPEED_API', () => {
    it('has a valid base URL', () => {
      expect(PAGESPEED_API.BASE_URL).toContain('pagespeedonline');
    });

    it('includes mobile and desktop strategies', () => {
      expect(PAGESPEED_API.STRATEGIES).toContain('mobile');
      expect(PAGESPEED_API.STRATEGIES).toContain('desktop');
    });
  });

  describe('AI_LIMITS', () => {
    it('has token limits', () => {
      expect(AI_LIMITS.MAX_OUTPUT_TOKENS).toBeGreaterThan(0);
      expect(AI_LIMITS.MAX_PROMPT_TOKENS).toBeGreaterThan(AI_LIMITS.MAX_OUTPUT_TOKENS);
    });

    it('has temperature presets between 0 and 1', () => {
      expect(AI_LIMITS.TEMPERATURE.ANALYSIS).toBeGreaterThanOrEqual(0);
      expect(AI_LIMITS.TEMPERATURE.ANALYSIS).toBeLessThanOrEqual(1);
      expect(AI_LIMITS.TEMPERATURE.CREATIVE).toBeGreaterThan(AI_LIMITS.TEMPERATURE.ANALYSIS);
    });
  });

  describe('CACHE_HEADERS', () => {
    it('has all 6 presets', () => {
      const keys = ['IMMUTABLE', 'PRIVATE_SHORT', 'PUBLIC_LONG', 'API_DEFAULT', 'NO_STORE', 'NO_CACHE'];
      for (const key of keys) {
        expect(CACHE_HEADERS).toHaveProperty(key);
        expect(typeof CACHE_HEADERS[key]).toBe('string');
      }
    });

    it('IMMUTABLE includes immutable directive', () => {
      expect(CACHE_HEADERS.IMMUTABLE).toContain('immutable');
    });

    it('NO_STORE has no-store directive', () => {
      expect(CACHE_HEADERS.NO_STORE).toContain('no-store');
    });
  });

  describe('EXTERNAL_URLS', () => {
    it('has FX API URLs', () => {
      expect(EXTERNAL_URLS.FX_PRIMARY).toContain('http');
      expect(EXTERNAL_URLS.FX_FALLBACK).toContain('http');
    });
  });
});
