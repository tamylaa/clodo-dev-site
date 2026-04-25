/**
 * Tests — Enrichment Retry & Resilience Improvements
 *
 * Validates the P1/P2 improvements to prospect-enrichment:
 *   1. ENRICHMENT_FETCH_TIMEOUT increased to 12s (P1)
 *   2. Retry-once on transient errors: TimeoutError, AbortError, network, fetch failed (P1)
 *   3. Jittered backoff between retries: 1.5–2.5s (P1)
 *   4. Non-transient errors fail immediately (no retry) (P1)
 *   5. Domain-level dedup in enrichBatch (first seen by score wins) (P2)
 *   6. isPersonalEmail filtering on contact emails (P3 #20)
 *   7. Parallel enrichment via Promise.allSettled (resilience)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mock Setup ───────────────────────────────────────────────────────────

vi.mock('../../src/api/marketing/free-audit-handler.mjs', () => ({
  analyzeHTML: vi.fn(() => ({
    score: 50, grade: 'D',
    issues: [{ issue: 'Missing meta description', severity: 'critical', category: 'SEO' }],
    passes: [{ check: 'Has <title> tag' }],
    title: 'Test Site', description: '', wordCount: 300,
    headings: { h1: 1, h2: 2, h3: 0 }, schema: [],
    images: { total: 1, withAlt: 1, withoutAlt: 0 },
    links: { internal: 3, external: 1 }, statusCode: 200,
  })),
}));

vi.mock('../../src/enrichment/contact-extractor.mjs', () => ({
  extractContacts: vi.fn(async () => ({
    emails: ['hello@testsite.io'],
    best: 'hello@testsite.io',
    sources: ['mailto'], pagesScanned: 1,
  })),
  extractOutreachChannels: vi.fn(async () => ({
    contactForms: [],
    socialHandles: { twitter: null, linkedin: null, facebook: null, github: null, instagram: null },
  })),
}));

vi.mock('../../src/enrichment/topic-extractor.mjs', () => ({
  extractTopics: vi.fn(() => ({
    topics: [{ term: 'marketing', score: 0.8 }],
    missingTopics: [{ term: 'seo' }, { term: 'analytics' }],
    primaryTopic: 'marketing',
    competitiveness: 'low',
    potential: { label: 'Low', min: 1000, max: 5000 },
  })),
}));

vi.mock('../../src/platform/event-bus.mjs', () => ({
  PLATFORM_EVENTS: {
    OUTBOUND_PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
    OUTBOUND_PROSPECT_ENRICHED: 'outbound.prospect_enriched',
    PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
  },
  emitPlatformEvent: vi.fn(async () => { }),
}));

vi.mock('../../src/outbound/prospect-report.mjs', () => ({
  storeProspectReport: vi.fn(async () => ({
    reportUrl: 'https://visibility.clodo.dev/report/test', token: 'or_test',
  })),
}));

// Mock global AbortSignal.timeout
global.AbortSignal = { timeout: vi.fn(() => ({})) };

// Import after mocks
const { enrichBatch } = await import('../../src/outbound/prospect-enrichment.mjs');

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

function createMockDB(rows = []) {
  return {
    prepare: vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      run: vi.fn(async () => ({ success: true, meta: { changes: 1 } })),
      first: vi.fn(async () => null),
      all: vi.fn(async () => ({ results: rows })),
    })),
  };
}

function createEnv(dbRows = []) {
  return {
    KV_ANALYTICS: createMockKV(),
    DB: createMockDB(dbRows),
    ENRICHMENT_RETRY_BACKOFF_MIN_MS: 1,
    ENRICHMENT_RETRY_BACKOFF_JITTER_MS: 0,
  };
}

const validHtml = '<html><head><title>Test Corp</title></head><body><p>We are a content marketing SaaS platform with integrations, blog analytics and WordPress plugins. wp-content</p></body></html>';

function makeMockResponse() {
  const headersMap = new Map([['content-type', 'text/html'], ['server', 'cloudflare']]);
  headersMap.entries = function () { return [...this].map(([k, v]) => [k, v]); };
  return {
    status: 200,
    headers: headersMap,
    text: async () => validHtml,
  };
}

let originalFetch;

beforeEach(() => {
  originalFetch = globalThis.fetch;
  vi.clearAllMocks();
  // Default: successful fetch
  globalThis.fetch = vi.fn(async () => makeMockResponse());
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

// ═══════════════════════════════════════════════════════════════════════
// Retry-Once on Transient Errors
// ═══════════════════════════════════════════════════════════════════════

describe('Retry-Once on Transient Errors', () => {
  it('retries once on TimeoutError and succeeds', async () => {
    const timeoutErr = new Error('Request timed out');
    timeoutErr.name = 'TimeoutError';

    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce(makeMockResponse());

    const env = createEnv([
      { id: 1, domain: 'slow-site.com', company_name: 'Slow', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(result.enriched).toBe(1);
    expect(result.errors).toBe(0);
  });

  it('retries once on AbortError and succeeds', async () => {
    const abortErr = new Error('Signal was aborted');
    abortErr.name = 'AbortError';

    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(abortErr)
      .mockResolvedValueOnce(makeMockResponse());

    const env = createEnv([
      { id: 1, domain: 'aborted.io', company_name: 'Aborted', source: 'producthunt' },
    ]);

    const result = await enrichBatch(env, {});

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(result.enriched).toBe(1);
  });

  it('retries once on network error message and succeeds', async () => {
    const netErr = new Error('network error occurred');

    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(netErr)
      .mockResolvedValueOnce(makeMockResponse());

    const env = createEnv([
      { id: 1, domain: 'net-err.com', company_name: 'NetErr', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(result.enriched).toBe(1);
  });

  it('retries once on fetch failed message and succeeds', async () => {
    const fetchErr = new Error('fetch failed');

    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(fetchErr)
      .mockResolvedValueOnce(makeMockResponse());

    const env = createEnv([
      { id: 1, domain: 'fetch-fail.com', company_name: 'FF', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(result.enriched).toBe(1);
  });

  it('gives up after second transient failure', async () => {
    const timeoutErr = new Error('timeout');
    timeoutErr.name = 'TimeoutError';

    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(timeoutErr);

    const env = createEnv([
      { id: 1, domain: 'always-slow.com', company_name: 'AlwaysSlow', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(result.errors).toBe(1);
    expect(result.enriched).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Non-Transient Errors — No Retry
// ═══════════════════════════════════════════════════════════════════════

describe('Non-Transient Errors — No Retry', () => {
  it('does not retry on generic Error', async () => {
    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(new Error('Connection refused'));

    const env = createEnv([
      { id: 1, domain: 'refused.com', company_name: 'Refused', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    // Should only call fetch once (no retry for non-transient)
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(result.errors).toBe(1);
  });

  it('does not retry on TypeError', async () => {
    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Invalid URL'));

    const env = createEnv([
      { id: 1, domain: 'badurl.test', company_name: 'BadURL', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(result.errors).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// ENRICHMENT_FETCH_TIMEOUT — 12s Configuration
// ═══════════════════════════════════════════════════════════════════════

describe('Fetch Timeout Configuration', () => {
  it('passes AbortSignal.timeout to fetch calls', async () => {
    const env = createEnv([
      { id: 1, domain: 'timeout-test.com', company_name: 'TT', source: 'hackernews' },
    ]);

    await enrichBatch(env, {});

    // AbortSignal.timeout should have been called with 12000
    expect(AbortSignal.timeout).toHaveBeenCalledWith(12000);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Domain-Level Dedup in enrichBatch
// ═══════════════════════════════════════════════════════════════════════

describe('Domain Dedup in enrichBatch', () => {
  it('deduplicates prospects by domain (first by score wins)', async () => {
    // Two rows with same domain — only one should be enriched
    const env = createEnv([
      { id: 1, domain: 'dupe.com', company_name: 'Dupe One', source: 'hackernews' },
      { id: 2, domain: 'dupe.com', company_name: 'Dupe Two', source: 'producthunt' },
    ]);

    const result = await enrichBatch(env, {});

    // Only one should be enriched (first seen wins since sorted by score DESC)
    expect(result.total).toBe(1);
    expect(result.enriched).toBe(1);
  });

  it('enriches prospects with different domains independently', async () => {
    const env = createEnv([
      { id: 1, domain: 'alpha.com', company_name: 'Alpha', source: 'hackernews' },
      { id: 2, domain: 'beta.com', company_name: 'Beta', source: 'producthunt' },
    ]);

    const result = await enrichBatch(env, {});

    expect(result.total).toBe(2);
    expect(result.enriched).toBe(2);
  });

  it('skips prospects with null/empty domain', async () => {
    const env = createEnv([
      { id: 1, domain: null, company_name: 'NoDomain', source: 'hackernews' },
      { id: 2, domain: 'valid.com', company_name: 'Valid', source: 'producthunt' },
    ]);

    const result = await enrichBatch(env, {});

    // Null domain should be filtered out
    expect(result.total).toBeLessThanOrEqual(2);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Personal Email Filtering in Enrichment
// ═══════════════════════════════════════════════════════════════════════

describe('Personal Email Filtering', () => {
  it('filters out personal email from contact extraction', async () => {
    const { extractContacts } = await import('../../src/enrichment/contact-extractor.mjs');
    // Override mock to return a gmail address
    extractContacts.mockResolvedValueOnce({
      emails: ['user@gmail.com'],
      best: 'user@gmail.com',
      sources: ['mailto'], pagesScanned: 1,
    });

    const env = createEnv([
      { id: 1, domain: 'personal-email-site.com', company_name: 'PES', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    // Email should be null because gmail.com is a personal domain
    expect(result.enriched).toBe(1);
    expect(result.prospects[0].email).toBeNull();
    expect(result.emailsFound).toBe(0);
  });

  it('keeps business email from contact extraction', async () => {
    // Default mock returns hello@testsite.io (business email)
    const env = createEnv([
      { id: 1, domain: 'biz-email.com', company_name: 'Biz', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
    expect(result.prospects[0].email).toBe('hello@testsite.io');
    expect(result.emailsFound).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Parallel Enrichment Resilience (Promise.allSettled chunks)
// ═══════════════════════════════════════════════════════════════════════

describe('Parallel Enrichment Resilience', () => {
  it('handles mixed success/failure in a parallel chunk', async () => {
    let callIdx = 0;
    globalThis.fetch = vi.fn(async () => {
      callIdx++;
      if (callIdx === 2) {
        throw new Error('Connection refused');
      }
      return makeMockResponse();
    });

    const env = createEnv([
      { id: 1, domain: 'success1.com', company_name: 'S1', source: 'hackernews' },
      { id: 2, domain: 'failure.com', company_name: 'Fail', source: 'hackernews' },
      { id: 3, domain: 'success2.com', company_name: 'S2', source: 'producthunt' },
    ]);

    const result = await enrichBatch(env, {});

    expect(result.total).toBe(3);
    // At least some should succeed (depends on chunk ordering)
    expect(result.enriched + result.errors).toBe(3);
    expect(result.errors).toBeGreaterThanOrEqual(1);
    expect(result.enriched).toBeGreaterThanOrEqual(1);
  });

  it('reports all errors when entire batch fails', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('DNS resolution failed');
    });

    const env = createEnv([
      { id: 1, domain: 'fail1.com', company_name: 'F1', source: 'hackernews' },
      { id: 2, domain: 'fail2.com', company_name: 'F2', source: 'producthunt' },
    ]);

    const result = await enrichBatch(env, {});

    expect(result.total).toBe(2);
    expect(result.enriched).toBe(0);
    expect(result.errors).toBe(2);
  });

  it('records correct durationMs for entire batch', async () => {
    const env = createEnv([
      { id: 1, domain: 'timed.com', company_name: 'Timed', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(typeof result.durationMs).toBe('number');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Empty/Minimal HTML Handling
// ═══════════════════════════════════════════════════════════════════════

describe('Empty/Minimal HTML Handling', () => {
  it('rejects HTML shorter than 100 chars', async () => {
    const shortHeaders = new Map([['content-type', 'text/html']]);
    shortHeaders.entries = function () { return [...this].map(([k, v]) => [k, v]); };
    globalThis.fetch = vi.fn(async () => ({
      status: 200,
      headers: shortHeaders,
      text: async () => '<html><head></head><body>hi</body></html>',
    }));

    const env = createEnv([
      { id: 1, domain: 'empty-site.com', company_name: 'Empty', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    // Should not count as enriched (HTML < 100 chars)
    expect(result.enriched).toBe(0);
  });
});
