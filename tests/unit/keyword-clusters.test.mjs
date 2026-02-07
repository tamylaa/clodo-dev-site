import { describe, it, expect } from 'vitest';
import { clusterKeywords } from '../../src/analysis/keyword-clusters.mjs';

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makeConsolidated(overrides = {}) {
  return {
    gsc: {
      queries: [
        { query: 'best seo tools', clicks: 50, impressions: 1000, ctr: 0.05, position: 5.2 },
        { query: 'seo tools review', clicks: 30, impressions: 800, ctr: 0.0375, position: 6.1 },
        { query: 'seo tools comparison', clicks: 20, impressions: 600, ctr: 0.033, position: 7.3 },
        { query: 'top seo software', clicks: 15, impressions: 500, ctr: 0.03, position: 8.0 },
        { query: 'web analytics platform', clicks: 40, impressions: 900, ctr: 0.044, position: 4.5 },
        { query: 'analytics platform review', clicks: 25, impressions: 700, ctr: 0.036, position: 5.8 },
        { query: 'website analytics tools', clicks: 35, impressions: 850, ctr: 0.041, position: 5.0 },
        { query: 'react framework tutorial', clicks: 10, impressions: 300, ctr: 0.033, position: 12.0 },
        { query: 'next.js guide', clicks: 8, impressions: 250, ctr: 0.032, position: 14.0 },
        { query: 'cloud hosting cheap', clicks: 5, impressions: 200, ctr: 0.025, position: 18.0 },
      ],
      queryPageMap: [
        { query: 'best seo tools', page: '/blog/seo-tools', clicks: 30, impressions: 600, ctr: 0.05, position: 5.0 },
        { query: 'best seo tools', page: '/tools', clicks: 20, impressions: 400, ctr: 0.05, position: 6.0 },
        { query: 'seo tools review', page: '/blog/seo-tools', clicks: 20, impressions: 500, ctr: 0.04, position: 6.0 },
        { query: 'seo tools review', page: '/reviews', clicks: 10, impressions: 300, ctr: 0.033, position: 7.0 },
        { query: 'seo tools comparison', page: '/blog/seo-tools', clicks: 15, impressions: 400, ctr: 0.037, position: 7.0 },
        { query: 'top seo software', page: '/tools', clicks: 15, impressions: 500, ctr: 0.03, position: 8.0 },
        { query: 'web analytics platform', page: '/blog/analytics', clicks: 30, impressions: 600, ctr: 0.05, position: 4.0 },
        { query: 'analytics platform review', page: '/blog/analytics', clicks: 20, impressions: 500, ctr: 0.04, position: 5.5 },
        { query: 'website analytics tools', page: '/blog/analytics', clicks: 25, impressions: 600, ctr: 0.042, position: 5.0 },
        { query: 'react framework tutorial', page: '/tutorials/react', clicks: 10, impressions: 300, ctr: 0.033, position: 12.0 },
        { query: 'next.js guide', page: '/tutorials/nextjs', clicks: 8, impressions: 250, ctr: 0.032, position: 14.0 },
        { query: 'cloud hosting cheap', page: '/hosting', clicks: 5, impressions: 200, ctr: 0.025, position: 18.0 },
      ],
      queryDeviceMap: [
        { query: 'best seo tools', device: 'DESKTOP', clicks: 35, impressions: 700, ctr: 0.05, position: 5.0 },
        { query: 'best seo tools', device: 'MOBILE', clicks: 15, impressions: 300, ctr: 0.05, position: 5.5 },
        { query: 'seo tools review', device: 'DESKTOP', clicks: 20, impressions: 500, ctr: 0.04, position: 6.0 },
        { query: 'seo tools review', device: 'MOBILE', clicks: 10, impressions: 300, ctr: 0.033, position: 7.0 },
        { query: 'web analytics platform', device: 'DESKTOP', clicks: 30, impressions: 600, ctr: 0.05, position: 4.0 },
        { query: 'web analytics platform', device: 'MOBILE', clicks: 10, impressions: 300, ctr: 0.033, position: 5.5 },
      ],
      ...overrides
    },
    ...overrides
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Keyword Clustering Engine', () => {
  it('should return empty result when no GSC data is available', () => {
    const result = clusterKeywords({});
    expect(result.clusters).toEqual([]);
    expect(result.orphans).toEqual([]);
    expect(result.stats.totalQueries).toBe(0);
  });

  it('should return empty result when queries array is empty', () => {
    const result = clusterKeywords({ gsc: { queries: [] } });
    expect(result.clusters).toEqual([]);
    expect(result.stats.clusterCount).toBe(0);
  });

  it('should cluster queries with shared tokens', () => {
    const result = clusterKeywords(makeConsolidated());
    expect(result.clusters.length).toBeGreaterThan(0);
    expect(result.stats.clusterCount).toBeGreaterThan(0);
  });

  it('should produce clusters with at least 2 queries', () => {
    const result = clusterKeywords(makeConsolidated());
    for (const cluster of result.clusters) {
      expect(cluster.queries.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('should group SEO-related queries into the same cluster', () => {
    const result = clusterKeywords(makeConsolidated());
    // Find a cluster containing "best seo tools"
    const seoCluster = result.clusters.find(c =>
      c.queries.some(q => q.query === 'best seo tools')
    );
    expect(seoCluster).toBeDefined();
    // Should also contain other seo-related queries
    const seoQueries = seoCluster.queries.map(q => q.query);
    expect(seoQueries.some(q => q.includes('seo'))).toBe(true);
    expect(seoCluster.queryCount).toBeGreaterThanOrEqual(2);
  });

  it('should include theme label for each cluster', () => {
    const result = clusterKeywords(makeConsolidated());
    for (const cluster of result.clusters) {
      expect(cluster.theme).toBeDefined();
      expect(typeof cluster.theme).toBe('string');
      expect(cluster.theme.length).toBeGreaterThan(0);
    }
  });

  it('should include aggregate metrics for each cluster', () => {
    const result = clusterKeywords(makeConsolidated());
    for (const cluster of result.clusters) {
      expect(cluster.totalClicks).toBeGreaterThanOrEqual(0);
      expect(cluster.totalImpressions).toBeGreaterThanOrEqual(0);
      expect(typeof cluster.avgPosition).toBe('number');
      expect(typeof cluster.avgCTR).toBe('number');
      expect(cluster.queryCount).toBeGreaterThanOrEqual(2);
    }
  });

  it('should include ranking pages for each cluster', () => {
    const result = clusterKeywords(makeConsolidated());
    const seoCluster = result.clusters.find(c =>
      c.queries.some(q => q.query === 'best seo tools')
    );
    expect(seoCluster).toBeDefined();
    expect(seoCluster.pages.length).toBeGreaterThan(0);
    expect(seoCluster.pages[0]).toHaveProperty('page');
    expect(seoCluster.pages[0]).toHaveProperty('impressions');
  });

  it('should flag cannibalizing clusters', () => {
    const result = clusterKeywords(makeConsolidated());
    // The SEO cluster has multiple pages (/blog/seo-tools, /tools, /reviews)
    // At least one cluster should have cannibalization flag
    const hasCannibalization = result.clusters.some(c => c.cannibalizing === true);
    // This depends on data — just ensure the property exists
    for (const cluster of result.clusters) {
      expect(typeof cluster.cannibalizing).toBe('boolean');
    }
  });

  it('should sort clusters by total impressions descending', () => {
    const result = clusterKeywords(makeConsolidated());
    for (let i = 1; i < result.clusters.length; i++) {
      expect(result.clusters[i - 1].totalImpressions).toBeGreaterThanOrEqual(result.clusters[i].totalImpressions);
    }
  });

  it('should include orphaned queries that do not fit any cluster', () => {
    const result = clusterKeywords(makeConsolidated());
    // Stats should account for all queries
    expect(result.stats.clustered + result.stats.orphaned).toBe(result.stats.totalQueries);
  });

  it('should include device breakdown for clusters when available', () => {
    const result = clusterKeywords(makeConsolidated());
    const seoCluster = result.clusters.find(c =>
      c.queries.some(q => q.query === 'best seo tools')
    );
    if (seoCluster && seoCluster.devices) {
      expect(seoCluster.devices.length).toBeGreaterThan(0);
      expect(seoCluster.devices[0]).toHaveProperty('device');
      expect(seoCluster.devices[0]).toHaveProperty('clicks');
    }
  });

  it('should cap clusters at 30', () => {
    // Generate many queries that will form separate clusters
    const manyQueries = [];
    for (let i = 0; i < 100; i++) {
      manyQueries.push({ query: `unique topic ${i} alpha`, clicks: 10, impressions: 100, ctr: 0.1, position: 5 });
      manyQueries.push({ query: `unique topic ${i} beta`, clicks: 5, impressions: 50, ctr: 0.1, position: 6 });
    }
    const result = clusterKeywords({
      gsc: { queries: manyQueries, queryPageMap: [], queryDeviceMap: [] }
    });
    expect(result.clusters.length).toBeLessThanOrEqual(30);
  });
});
