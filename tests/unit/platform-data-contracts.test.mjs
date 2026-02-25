/**
 * Tests for updated data contracts and consolidator slots
 * Verifies firebase/vercel/netlify are properly defined
 */
import { describe, it, expect } from 'vitest';
import { defaultConsolidatedData } from '../../src/contracts/analytics-data.mjs';

describe('Analytics Data Contracts — Platform Slots', () => {
  it('defaultConsolidatedData includes firebase slot', () => {
    const data = defaultConsolidatedData();
    expect(data).toHaveProperty('firebase');
    expect(data.firebase).toBeNull();
  });

  it('defaultConsolidatedData includes vercel slot', () => {
    const data = defaultConsolidatedData();
    expect(data).toHaveProperty('vercel');
    expect(data.vercel).toBeNull();
  });

  it('defaultConsolidatedData includes netlify slot', () => {
    const data = defaultConsolidatedData();
    expect(data).toHaveProperty('netlify');
    expect(data.netlify).toBeNull();
  });

  it('all original slots still present', () => {
    const data = defaultConsolidatedData();
    expect(data).toHaveProperty('gsc');
    expect(data).toHaveProperty('bing');
    expect(data).toHaveProperty('cloudflare');
    expect(data).toHaveProperty('shopify');
  });

  it('cachedAt is initially null', () => {
    const data = defaultConsolidatedData();
    expect(data.cachedAt).toBeNull();
  });
});
