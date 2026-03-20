/**
 * Tests — Prospect Discovery Module
 *
 * Tests scoring, domain extraction, deduplication, D1 persistence,
 * admin query helpers, and source adapter error handling.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  runDiscovery,
  getProspectPipeline,
  getDiscoveryHistory,
  getRecentProspects,
  _scoreProspect,
  _extractDomain,
} from '../../src/outbound/prospect-discovery.mjs';
import { PROSPECT_STATUS, DISCOVERY_LIMITS, SCORING_CRITERIA } from '../../src/config/outbound-constants.mjs';

// ── Mock Helpers ─────────────────────────────────────────────────────────

function createMockKV() {
  const store = {};
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (!val) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, val) => {
      store[key] = typeof val === 'string' ? val : JSON.stringify(val);
    }),
    list: vi.fn(async () => ({ keys: [] })),
    _store: store,
  };
}

function createMockDB() {
  const rows = [];
  return {
    prepare: vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      run: vi.fn(async () => {
        return { success: true, meta: { changes: 1 } };
      }),
      first: vi.fn(async () => ({ count: rows.length, avg: 65 })),
      all: vi.fn(async () => ({ results: rows })),
    })),
    _rows: rows,
  };
}

function createEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(),
    DB: createMockDB(),
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// _extractDomain
// ═══════════════════════════════════════════════════════════════════════

describe('_extractDomain', () => {
  it('extracts domain from full URL', () => {
    expect(_extractDomain('https://www.example.com/page')).toBe('example.com');
  });

  it('removes www prefix', () => {
    expect(_extractDomain('https://www.acme.io')).toBe('acme.io');
  });

  it('handles URL without protocol', () => {
    expect(_extractDomain('example.com')).toBe('example.com');
  });

  it('handles http URL', () => {
    expect(_extractDomain('http://saas-tool.com')).toBe('saas-tool.com');
  });

  it('lowercases domain', () => {
    expect(_extractDomain('https://MyDomain.COM')).toBe('mydomain.com');
  });

  it('returns null for null input', () => {
    expect(_extractDomain(null)).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(_extractDomain('')).toBeNull();
  });

  it('returns null for non-string input', () => {
    expect(_extractDomain(42)).toBeNull();
  });

  it('returns null for invalid domain (no dot)', () => {
    expect(_extractDomain('localhost')).toBeNull();
  });

  it('returns null for short domain', () => {
    expect(_extractDomain('a.b')).toBeNull();
  });

  it('handles domains with paths', () => {
    expect(_extractDomain('https://tool.co/pricing?plan=pro')).toBe('tool.co');
  });

  it('handles domains with subdomains', () => {
    expect(_extractDomain('https://app.my-saas.com')).toBe('app.my-saas.com');
  });

  it('strips www but not other subdomains', () => {
    expect(_extractDomain('https://www.blog.example.com')).toBe('blog.example.com');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// _scoreProspect
// ═══════════════════════════════════════════════════════════════════════

describe('_scoreProspect', () => {
  it('scores a well-matched SaaS prospect highly', () => {
    const prospect = {
      domain: 'acme-saas.com',
      company_name: 'Acme SaaS Analytics Platform',
      description: 'A content marketing dashboard with blog analytics and SEO tracking for WordPress sites',
      industry: 'SaaS',
      employee_range: '11-50',
      contact_email: 'ceo@acme-saas.com',
      source_url: 'https://www.producthunt.com/posts/acme',
    };
    const score = _scoreProspect(prospect);
    // Should score: HAS_WEBSITE(20) + IS_SAAS_TECH(15) + SWEET_SPOT_SIZE(10)
    // + HAS_CONTACT_EMAIL(15) + RECENTLY_ACTIVE(10) + HAS_CONTENT(10)
    // + SEO_TECH_STACK(10) = 90
    expect(score).toBeGreaterThanOrEqual(70);
  });

  it('scores an empty prospect at 0', () => {
    const prospect = {};
    const score = _scoreProspect(prospect);
    expect(score).toBe(0);
  });

  it('gives HAS_WEBSITE score for any non-blocked domain', () => {
    const prospect = { domain: 'some-site.com' };
    const score = _scoreProspect(prospect);
    expect(score).toBeGreaterThanOrEqual(SCORING_CRITERIA.HAS_WEBSITE);
  });

  it('gives 0 for blocked domains', () => {
    const prospect = { domain: 'google.com' };
    const score = _scoreProspect(prospect);
    expect(score).toBe(0);
  });

  it('gives IS_SAAS_TECH for SaaS keywords', () => {
    const base = { domain: 'test.com' };
    const withSaas = { ...base, company_name: 'Acme Software Platform' };
    const scoreBase = _scoreProspect(base);
    const scoreSaas = _scoreProspect(withSaas);
    expect(scoreSaas).toBeGreaterThan(scoreBase);
  });

  it('gives SWEET_SPOT_SIZE for 1-200 employees', () => {
    const p1 = { domain: 'test.com', employee_range: '11-50' };
    const p2 = { domain: 'test.com', employee_range: '500+' };
    expect(_scoreProspect(p1)).toBeGreaterThan(_scoreProspect(p2));
  });

  it('does not give HAS_CONTACT_EMAIL for personal emails', () => {
    const withBiz = { domain: 'test.com', contact_email: 'ceo@test.com' };
    const withGmail = { domain: 'test.com', contact_email: 'user@gmail.com' };
    expect(_scoreProspect(withBiz)).toBeGreaterThan(_scoreProspect(withGmail));
  });

  it('gives RECENTLY_ACTIVE for prospects with source_url', () => {
    const p1 = { domain: 'test.com', source_url: 'https://ph.com/test' };
    const p2 = { domain: 'test.com' };
    expect(_scoreProspect(p1)).toBeGreaterThan(_scoreProspect(p2));
  });

  it('gives HAS_CONTENT for blog-related keywords', () => {
    const withBlog = { domain: 'test.com', description: 'Our blog has great content' };
    const vanilla = { domain: 'test.com', description: 'A fintech payment processor' };
    expect(_scoreProspect(withBlog)).toBeGreaterThan(_scoreProspect(vanilla));
  });

  it('gives SEO_TECH_STACK for WordPress mentions', () => {
    const withWP = { domain: 'test.com', description: 'Built on WordPress' };
    const vanilla = { domain: 'test.com', description: 'Built in-house' };
    expect(_scoreProspect(withWP)).toBeGreaterThan(_scoreProspect(vanilla));
  });

  it('caps score at 100', () => {
    const maxProspect = {
      domain: 'perfect-saas.com',
      company_name: 'Perfect SaaS Software Content Platform',
      description: 'A blog marketing analytics dashboard with documentation and resource guides powered by WordPress and Shopify SEO tools for ecommerce',
      industry: 'SaaS',
      employee_range: '11-50',
      contact_email: 'founder@perfect-saas.com',
      source_url: 'https://ph.com/test',
    };
    expect(_scoreProspect(maxProspect)).toBeLessThanOrEqual(100);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// getProspectPipeline
// ═══════════════════════════════════════════════════════════════════════

describe('getProspectPipeline', () => {
  it('returns zero counts with no DB', async () => {
    const result = await getProspectPipeline({});
    expect(result.total).toBe(0);
    expect(result.bySource).toEqual({});
    expect(result.byStatus).toEqual({});
  });

  it('queries D1 and returns pipeline data', async () => {
    const env = createEnv();
    const result = await getProspectPipeline(env);

    // DB.prepare should have been called
    expect(env.DB.prepare).toHaveBeenCalled();
    expect(result).toHaveProperty('total');
    expect(result).toHaveProperty('bySource');
    expect(result).toHaveProperty('byStatus');
    expect(result).toHaveProperty('avgScore');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// getDiscoveryHistory
// ═══════════════════════════════════════════════════════════════════════

describe('getDiscoveryHistory', () => {
  it('returns empty array with no DB', async () => {
    const result = await getDiscoveryHistory({});
    expect(result).toEqual([]);
  });

  it('queries D1 for discovery runs', async () => {
    const env = createEnv();
    const result = await getDiscoveryHistory(env, 5);
    expect(env.DB.prepare).toHaveBeenCalled();
    expect(Array.isArray(result)).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// getRecentProspects
// ═══════════════════════════════════════════════════════════════════════

describe('getRecentProspects', () => {
  it('returns empty array with no DB', async () => {
    const result = await getRecentProspects({});
    expect(result).toEqual([]);
  });

  it('queries D1 for recent prospects', async () => {
    const env = createEnv();
    const result = await getRecentProspects(env, { limit: 10 });
    expect(env.DB.prepare).toHaveBeenCalled();
    expect(Array.isArray(result)).toBe(true);
  });

  it('applies status filter', async () => {
    const env = createEnv();
    await getRecentProspects(env, { status: 'qualified' });
    // The prepare was called — we can't easily assert the SQL but
    // at least verify it didn't throw
    expect(env.DB.prepare).toHaveBeenCalled();
  });

  it('applies source filter', async () => {
    const env = createEnv();
    await getRecentProspects(env, { source: 'producthunt' });
    expect(env.DB.prepare).toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// runDiscovery — Integration
// ═══════════════════════════════════════════════════════════════════════

describe('runDiscovery', () => {
  it('returns a valid DiscoveryResult structure', async () => {
    const env = createEnv();
    // Run with no sources enabled (no API keys) — PH and HN will be attempted
    // but mock fetch will fail gracefully
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
    }));

    try {
      const result = await runDiscovery(env, { sources: [] });
      expect(result).toHaveProperty('batchId');
      expect(result.batchId).toMatch(/^disc-\d+$/);
      expect(result).toHaveProperty('totalFound');
      expect(result).toHaveProperty('totalStored');
      expect(result).toHaveProperty('totalDuplicates');
      expect(result).toHaveProperty('totalErrors');
      expect(result).toHaveProperty('durationMs');
      expect(result).toHaveProperty('sources');
      expect(typeof result.durationMs).toBe('number');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles no DB gracefully', async () => {
    const env = { KV_ANALYTICS: createMockKV() };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
    }));

    try {
      const result = await runDiscovery(env, { sources: [] });
      expect(result.totalStored).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('saves last run to KV', async () => {
    const env = createEnv();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
    }));

    try {
      await runDiscovery(env, { sources: [] });
      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        'outbound:discovery:last',
        expect.any(String),
        expect.objectContaining({ expirationTtl: expect.any(Number) })
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('processes HN results when fetch succeeds', async () => {
    const env = createEnv();
    const originalFetch = globalThis.fetch;

    // Mock a successful HN API response
    globalThis.fetch = vi.fn(async (url) => {
      if (typeof url === 'string' && url.includes('hn.algolia.com')) {
        return {
          ok: true,
          json: async () => ({
            hits: [
              {
                objectID: '12345',
                title: 'Show HN: Acme SEO Tool – Analytics for WordPress blogs',
                url: 'https://acme-seo.com',
                points: 42,
                num_comments: 15,
                created_at: new Date().toISOString(),
              },
              {
                objectID: '12346',
                title: 'Show HN: My SaaS dashboard for content marketing',
                url: 'https://content-dash.io',
                points: 28,
                num_comments: 8,
                created_at: new Date().toISOString(),
              },
            ],
          }),
        };
      }
      // Other sources fail
      return { ok: false, status: 403, json: async () => ({}) };
    });

    try {
      const result = await runDiscovery(env, { sources: ['hackernews'] });
      expect(result.totalFound).toBeGreaterThanOrEqual(2);
      expect(result.sources.hackernews).toBeDefined();
      expect(result.sources.hackernews.found).toBeGreaterThanOrEqual(2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles API errors gracefully without crashing', async () => {
    const env = createEnv();
    const originalFetch = globalThis.fetch;

    globalThis.fetch = vi.fn(async () => {
      throw new Error('Network error');
    });

    try {
      const result = await runDiscovery(env, { sources: ['hackernews', 'producthunt'] });
      // Should not throw — errors are caught inside adapters and logged
      // Adapters return empty arrays on error, so totalFound stays 0
      expect(result.totalFound).toBe(0);
      expect(result.totalStored).toBe(0);
      expect(result.batchId).toMatch(/^disc-\d+$/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('respects maxPerBatch cap', async () => {
    const env = createEnv();
    const originalFetch = globalThis.fetch;

    // Create 10 fake HN results
    const hits = Array.from({ length: 10 }, (_, i) => ({
      objectID: `${i}`,
      title: `Show HN: Tool ${i} – SaaS Software`,
      url: `https://tool-${i}.com`,
      points: 10,
      num_comments: 5,
      created_at: new Date().toISOString(),
    }));

    globalThis.fetch = vi.fn(async (url) => {
      if (typeof url === 'string' && url.includes('hn.algolia.com')) {
        return { ok: true, json: async () => ({ hits }) };
      }
      return { ok: false, status: 403, json: async () => ({}) };
    });

    try {
      const result = await runDiscovery(env, {
        sources: ['hackernews'],
        maxPerBatch: 3,
      });
      // Should cap stored + dupes at maxPerBatch
      expect(result.totalStored + result.totalDuplicates).toBeLessThanOrEqual(3);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
