/**
 * Tests — Prospect Enrichment Module
 *
 * Tests batch enrichment orchestration, single-prospect enrichment,
 * personalisation angle generation, enriched scoring, industry refinement,
 * tech stack detection, and D1 update logic.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Module under test ────────────────────────────────────────────────────
// We re-export internal helpers via a barrel or test them indirectly through
// the public enrichBatch function.  The module mocks fetch + extractors
// so no real HTTP calls are made.

// ── Mock Setup ───────────────────────────────────────────────────────────

// Mock analyzeHTML
vi.mock('../../src/api/marketing/free-audit-handler.mjs', () => ({
  analyzeHTML: vi.fn(() => ({
    score: 45,
    grade: 'D',
    issues: [
      { issue: 'Missing meta description', severity: 'critical', category: 'SEO' },
      { issue: 'No Open Graph tags', severity: 'warning', category: 'Social' },
    ],
    passes: [{ check: 'Has <title> tag' }],
    title: 'Acme Corp — Landing Page',
    description: '',
    wordCount: 220,
    headings: { h1: 1, h2: 2, h3: 0 },
    schema: [],
    images: { total: 3, withAlt: 1, withoutAlt: 2 },
    links: { internal: 5, external: 2 },
    statusCode: 200,
  })),
}));

// Mock extractContacts + extractOutreachChannels
vi.mock('../../src/enrichment/contact-extractor.mjs', () => ({
  extractContacts: vi.fn(async () => ({
    emails: ['hello@acme.io', 'support@acme.io'],
    best: 'hello@acme.io',
    sources: ['mailto'],
    pagesScanned: 2,
  })),
  extractOutreachChannels: vi.fn(async () => ({
    contactForms: [],
    socialHandles: { twitter: null, linkedin: null, facebook: null, github: null, instagram: null },
  })),
}));

// Mock extractTopics
vi.mock('../../src/enrichment/topic-extractor.mjs', () => ({
  extractTopics: vi.fn(() => ({
    topics: [
      { term: 'project management', score: 0.9 },
      { term: 'team collaboration', score: 0.7 },
    ],
    missingTopics: [
      { term: 'agile methodology' },
      { term: 'sprint planning' },
      { term: 'kanban board' },
      { term: 'task tracking' },
    ],
    primaryTopic: 'project management',
    competitiveness: 'medium',
    potential: { label: 'Medium', min: 5000, max: 15000 },
  })),
}));

// Mock event-bus
vi.mock('../../src/platform/event-bus.mjs', () => ({
  PLATFORM_EVENTS: {
    OUTBOUND_PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
    OUTBOUND_PROSPECT_ENRICHED: 'outbound.prospect_enriched',
    PROSPECT_DISCOVERED: 'outbound.prospect_discovered',
  },
  emitPlatformEvent: vi.fn(async () => { }),
}));

vi.mock('../../src/governance/governance-client.mjs', () => ({
  requestGovernanceOutboundDecision: vi.fn(async () => null),
  mapGovernanceDecisionToLocalLog: vi.fn((decision, contract) => ({
    allowed: decision.allowed !== false,
    mode: decision.enforcement || 'observe',
    contract: { ...contract, decisionId: decision.decisionId || contract.decisionId },
    validation: { ok: true, errors: [] },
    enforcement: 'passed',
    reason: decision.reason || null,
  })),
}));

// Mock prospect-report (storeProspectReport)
vi.mock('../../src/outbound/prospect-report.mjs', () => ({
  storeProspectReport: vi.fn(async () => ({ reportUrl: 'https://visibility.clodo.dev/report/or_test123456', token: 'or_test123456' })),
}));

// Mock global fetch
const mockFetchResponse = {
  status: 200,
  headers: new Map([
    ['content-type', 'text/html'],
    ['server', 'cloudflare'],
  ]),
  text: async () => '<html><head><title>Acme Corp</title></head><body><p>We build project management tools for teams. wp-content analytics.js</p></body></html>',
};

// Convert Map.entries to Object.fromEntries compatible
mockFetchResponse.headers.entries = function () {
  return [...this].map(([k, v]) => [k, v]);
};

global.fetch = vi.fn(async () => mockFetchResponse);
global.AbortSignal = { timeout: vi.fn(() => ({})) };

// Now import the module under test
const { enrichBatch } = await import('../../src/outbound/prospect-enrichment.mjs');
const { analyzeHTML } = await import('../../src/api/marketing/free-audit-handler.mjs');
const { extractContacts } = await import('../../src/enrichment/contact-extractor.mjs');
const { extractTopics } = await import('../../src/enrichment/topic-extractor.mjs');
const { emitPlatformEvent } = await import('../../src/platform/event-bus.mjs');
const { requestGovernanceOutboundDecision } = await import('../../src/governance/governance-client.mjs');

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
  const runCalls = [];
  return {
    prepare: vi.fn(() => ({
      bind: vi.fn(function () { return this; }),
      run: vi.fn(async () => {
        runCalls.push(true);
        return { success: true, meta: { changes: 1 } };
      }),
      first: vi.fn(async () => null),
      all: vi.fn(async () => ({ results: rows })),
    })),
    _runCalls: runCalls,
  };
}

function createEnv(dbRows = []) {
  return {
    KV_ANALYTICS: createMockKV(),
    DB: createMockDB(dbRows),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// enrichBatch — Batch Orchestration
// ═══════════════════════════════════════════════════════════════════════

describe('enrichBatch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns empty result when DB is missing', async () => {
    const result = await enrichBatch({}, {});
    expect(result.total).toBe(0);
    expect(result.enriched).toBe(0);
    expect(result.batchId).toMatch(/^enrich-\d+$/);
  });

  it('returns empty result when no prospects to enrich', async () => {
    const env = createEnv([]);
    const result = await enrichBatch(env, { batchSize: 5 });
    expect(result.total).toBe(0);
    expect(result.enriched).toBe(0);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('enriches a single prospect successfully', async () => {
    const env = createEnv([
      { id: 1, domain: 'acme.io', source_url: 'https://acme.io', company_name: 'Acme Corp', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, { batchSize: 5 });

    expect(result.total).toBe(1);
    expect(result.enriched).toBe(1);
    expect(result.emailsFound).toBe(1);
    expect(result.errors).toBe(0);
    expect(result.prospects).toHaveLength(1);
    expect(result.prospects[0].domain).toBe('acme.io');
    expect(result.prospects[0].email).toBe('hello@acme.io');
    expect(result.prospects[0].auditGrade).toBe('D');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('enriches multiple prospects in parallel chunks', async () => {
    const env = createEnv([
      { id: 1, domain: 'one.com', company_name: 'One Inc', source: 'hackernews' },
      { id: 2, domain: 'two.com', company_name: 'Two Inc', source: 'producthunt' },
      { id: 3, domain: 'three.com', company_name: 'Three Inc', source: 'reddit' },
      { id: 4, domain: 'four.com', company_name: 'Four Inc', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, { batchSize: 10 });

    expect(result.total).toBe(4);
    expect(result.enriched).toBe(4);
    expect(result.prospects).toHaveLength(4);
  });

  it('saves batch metadata to KV', async () => {
    const env = createEnv([
      { id: 1, domain: 'test.com', company_name: 'Test', source: 'hackernews' },
    ]);

    await enrichBatch(env, {});

    expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
      'outbound:enrichment:last',
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) }),
    );
  });

  it('handles specific IDs when provided', async () => {
    const env = createEnv([
      { id: 42, domain: 'specific.io', company_name: 'Specific', source: 'manual' },
    ]);

    const result = await enrichBatch(env, { ids: [42] });

    expect(result.total).toBe(1);
    expect(env.DB.prepare).toHaveBeenCalled();
    // The query should include the placeholder for the ID
    const prepareCall = env.DB.prepare.mock.calls[0]?.[0] || '';
    expect(prepareCall).toContain('IN');
  });

  it('handles fetch failure gracefully', async () => {
    global.fetch.mockRejectedValueOnce(new Error('Connection refused'));

    const env = createEnv([
      { id: 1, domain: 'offline.test', company_name: 'Offline', source: 'hackernews' },
    ]);

    const result = await enrichBatch(env, {});

    expect(result.total).toBe(1);
    // Fetch failure returns null from _enrichSingleProspect,
    // which is treated as a non-enrichment
    expect(result.enriched + result.errors).toBe(1);
  });

  it('includes batchId in result', async () => {
    const env = createEnv([]);
    const result = await enrichBatch(env, {});
    expect(result.batchId).toMatch(/^enrich-\d+$/);
  });

  it('calls analyzeHTML, extractContacts, extractTopics for each prospect', async () => {
    const env = createEnv([
      { id: 1, domain: 'analyzed.io', company_name: 'Analyzed', source: 'hackernews' },
    ]);

    await enrichBatch(env, {});

    expect(analyzeHTML).toHaveBeenCalledTimes(1);
    expect(extractContacts).toHaveBeenCalledTimes(1);
    expect(extractTopics).toHaveBeenCalledTimes(1);
  });

  it('emits PROSPECT_ENRICHED event for qualified prospects', async () => {
    const env = createEnv([
      { id: 1, domain: 'qualified.io', company_name: 'Qualified', source: 'hackernews' },
    ]);

    await enrichBatch(env, {});

    // Score should typically qualify (>= QUALIFICATION_THRESHOLD) with our mock data
    // Since mock gives: 15 (working site) + 15 (audit<40? no, 45→ 20 sweet spot) + 20 (business email) + 0 (220 words < 500) + 0 (no schema) + 3 (h2 >= 2) + 5 (primaryTopic) + 5 (medium competitiveness) + 3 (pagesScanned >= 2) + 5 (missing topics > 3) = 76
    // QUALIFICATION_THRESHOLD from outbound-constants is typically 40-50
    // So this should emit
    expect(emitPlatformEvent).toHaveBeenCalled();

    const payload = emitPlatformEvent.mock.calls[0]?.[2];
    expect(Array.isArray(payload?.auditedPages)).toBe(true);
    expect(payload.auditedPages.length).toBeGreaterThan(0);
    expect(payload.auditedPages[0]).toBe('/');
  });

  it('uses governance worker decision when available and propagates token metadata', async () => {
    requestGovernanceOutboundDecision.mockResolvedValueOnce({
      decisionId: 'gov-dec-1',
      allowed: true,
      enforcement: 'observe',
      reason: 'allowed',
      signedDecisionToken: 'signed-token-1',
      validation: [],
    });

    const env = createEnv([
      { id: 1, domain: 'qualified.io', company_name: 'Qualified', source: 'hackernews' },
    ]);

    await enrichBatch(env, {});

    const payload = emitPlatformEvent.mock.calls[0]?.[2];
    expect(requestGovernanceOutboundDecision).toHaveBeenCalledTimes(1);
    expect(payload.authorityContract.decisionId).toBe('gov-dec-1');
    expect(payload.authorityDecision.signedDecisionToken).toBe('signed-token-1');
  });

  it('skips KV persistence silently when KV is missing', async () => {
    const db = createMockDB([
      { id: 1, domain: 'test.io', company_name: 'Test', source: 'hackernews' },
    ]);

    const result = await enrichBatch({ DB: db }, {});

    // Should still succeed, just no KV write
    expect(result.total).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Personalisation Angles (tested indirectly via enrichBatch result)
// ═══════════════════════════════════════════════════════════════════════

describe('Personalisation Angles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates angles for low audit score', async () => {
    analyzeHTML.mockReturnValueOnce({
      score: 35, grade: 'F',
      issues: [
        { issue: 'Missing title', severity: 'critical', category: 'SEO' },
        { issue: 'Missing meta description', severity: 'critical', category: 'SEO' },
      ],
      passes: [], title: '', description: '', wordCount: 100,
      headings: { h1: 0, h2: 0 }, schema: [],
      images: { total: 0, withAlt: 0, withoutAlt: 0 },
      links: { internal: 0, external: 0 }, statusCode: 200,
    });

    const env = createEnv([{ id: 1, domain: 'low-score.test', company_name: 'LowScore', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
    expect(result.prospects[0].angles).toBeGreaterThan(0);
  });

  it('generates missing_schema angle when no schema present', async () => {
    analyzeHTML.mockReturnValueOnce({
      score: 60, grade: 'D',
      issues: [], passes: [],
      title: 'Test', description: 'Desc', wordCount: 500,
      headings: { h1: 1, h2: 3 }, schema: [],
      images: { total: 1, withAlt: 1, withoutAlt: 0 },
      links: { internal: 3, external: 1 }, statusCode: 200,
    });

    const env = createEnv([{ id: 1, domain: 'no-schema.test', company_name: 'NoSchema', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // The angles count should include missing_schema
    expect(result.enriched).toBe(1);
    expect(result.prospects[0].angles).toBeGreaterThanOrEqual(1);
  });

  it('generates content_gaps angle when many missing topics', async () => {
    // Default mock has 4 missingTopics — should trigger content_gaps angle
    const env = createEnv([{ id: 1, domain: 'gaps.test', company_name: 'Gaps', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
    expect(result.prospects[0].angles).toBeGreaterThanOrEqual(1);
  });

  it('generates thin_content angle for low word count', async () => {
    analyzeHTML.mockReturnValueOnce({
      score: 50, grade: 'D',
      issues: [], passes: [],
      title: 'Test', description: '', wordCount: 80,
      headings: { h1: 1, h2: 0 }, schema: [],
      images: { total: 0, withAlt: 0, withoutAlt: 0 },
      links: { internal: 0, external: 0 }, statusCode: 200,
    });

    const env = createEnv([{ id: 1, domain: 'thin.test', company_name: 'Thin', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
    expect(result.prospects[0].angles).toBeGreaterThanOrEqual(1);
  });

  it('generates social_visibility angle for missing OG tags', async () => {
    analyzeHTML.mockReturnValueOnce({
      score: 55, grade: 'D',
      issues: [
        { issue: 'Missing Open Graph tags', severity: 'warning', category: 'Social' },
      ],
      passes: [], title: 'Test', description: '', wordCount: 400,
      headings: { h1: 1, h2: 2 }, schema: [],
      images: { total: 1, withAlt: 1, withoutAlt: 0 },
      links: { internal: 2, external: 1 }, statusCode: 200,
    });

    const env = createEnv([{ id: 1, domain: 'social.test', company_name: 'Social', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
    expect(result.prospects[0].angles).toBeGreaterThanOrEqual(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Enriched Score (tested indirectly via enrichBatch → prospect.score)
// ═══════════════════════════════════════════════════════════════════════

describe('Enriched Scoring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('assigns high score when audit is in sweet spot with business email', async () => {
    analyzeHTML.mockReturnValueOnce({
      score: 55, grade: 'D',
      issues: [{ issue: 'Test issue', severity: 'warning', category: 'SEO' }],
      passes: [{ check: 'Title present' }],
      title: 'Acme', description: 'Desc', wordCount: 800,
      headings: { h1: 1, h2: 3 }, schema: [{ '@type': 'Organization' }],
      images: { total: 2, withAlt: 2, withoutAlt: 0 },
      links: { internal: 5, external: 2 }, statusCode: 200,
    });

    const env = createEnv([{ id: 1, domain: 'sweet.io', company_name: 'Sweet', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // Working site(15) + sweet spot (20) + business email(20) + 500+ words(5) + schema(3) + h2>=2(3) + primaryTopic(5) + medium competitiveness(5) + pagesScanned>=2(3) + missingTopics>3(5) = 84
    expect(result.prospects[0].score).toBeGreaterThanOrEqual(70);
  });

  it('assigns lower score when no email found', async () => {
    extractContacts.mockResolvedValueOnce({
      emails: [],
      best: null,
      sources: [],
      pagesScanned: 1,
    });

    const env = createEnv([{ id: 1, domain: 'noemail.io', company_name: 'NoEmail', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // No email = missing the 20-point bump
    expect(result.prospects[0].score).toBeLessThan(70);
    expect(result.prospects[0].email).toBeNull();
  });

  it('assigns moderate score for very high audit score (hard to sell)', async () => {
    analyzeHTML.mockReturnValueOnce({
      score: 92, grade: 'A',
      issues: [], passes: [{ check: 'Everything passes' }],
      title: 'Perfect Site', description: 'Great', wordCount: 1500,
      headings: { h1: 1, h2: 5 }, schema: [{ '@type': 'WebSite' }],
      images: { total: 5, withAlt: 5, withoutAlt: 0 },
      links: { internal: 10, external: 5 }, statusCode: 200,
    });

    const env = createEnv([{ id: 1, domain: 'perfect.io', company_name: 'Perfect', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // High audit score = only 10 points instead of 20 (harder to sell)
    // But still a decent score due to other factors
    expect(result.prospects[0].score).toBeGreaterThan(40);
  });

  it('caps score at 100', async () => {
    // Max possible: all signals firing
    extractContacts.mockResolvedValueOnce({
      emails: ['info@test.com', 'sales@test.com'],
      best: 'info@test.com',
      sources: ['mailto', 'schema'],
      pagesScanned: 3,
    });
    analyzeHTML.mockReturnValueOnce({
      score: 55, grade: 'D',
      issues: [{ issue: 'X', severity: 'critical', category: 'SEO' }],
      passes: [], title: 'X', description: '', wordCount: 800,
      headings: { h1: 1, h2: 3 }, schema: [],
      images: { total: 0, withAlt: 0, withoutAlt: 0 },
      links: { internal: 0, external: 0 }, statusCode: 200,
    });

    const env = createEnv([{ id: 1, domain: 'maxed.io', company_name: 'Maxed', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.prospects[0].score).toBeLessThanOrEqual(100);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Tech Stack Detection (tested indirectly via D1 update)
// ═══════════════════════════════════════════════════════════════════════

describe('Tech Stack Detection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('detects wordpress from wp-content in HTML', async () => {
    const wpHeaders = new Map([['content-type', 'text/html'], ['server', 'nginx']]);
    wpHeaders.entries = function () { return [...this]; };
    global.fetch.mockResolvedValueOnce({
      status: 200,
      headers: wpHeaders,
      text: async () => '<html><head><title>WP Site</title></head><body><link href="/wp-content/themes/default/style.css" /></body></html>',
    });

    const env = createEnv([{ id: 1, domain: 'wpsite.com', company_name: 'WP', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // Tech stack is written to D1 as JSON — we verify the DB was updated
    expect(env.DB.prepare).toHaveBeenCalled();
    expect(result.enriched).toBe(1);
  });

  it('detects cloudflare from server header', async () => {
    // Default mock has 'cloudflare' in server header and wp-content + analytics.js in body
    const env = createEnv([{ id: 1, domain: 'cf.io', company_name: 'CF', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Industry Refinement
// ═══════════════════════════════════════════════════════════════════════

describe('Industry Refinement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('detects SaaS industry from topics', async () => {
    extractTopics.mockReturnValueOnce({
      topics: [{ term: 'software as a service', score: 0.9 }],
      missingTopics: [],
      primaryTopic: 'saas platform',
      competitiveness: 'high',
      potential: null,
    });

    const env = createEnv([{ id: 1, domain: 'saas.io', company_name: 'SaaS Co', source: 'hackernews', industry: 'Tech' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
  });

  it('detects E-commerce from shop-related keywords', async () => {
    extractTopics.mockReturnValueOnce({
      topics: [{ term: 'online store', score: 0.9 }, { term: 'product catalog', score: 0.7 }],
      missingTopics: [],
      primaryTopic: 'e-commerce platform',
      competitiveness: 'high',
      potential: null,
    });

    const env = createEnv([{ id: 1, domain: 'shop.io', company_name: 'Shop Co', source: 'hackernews', industry: 'Tech' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
  });

  it('preserves existing non-Tech industry', async () => {
    const env = createEnv([{ id: 1, domain: 'known.io', company_name: 'Known', source: 'apollo', industry: 'HealthTech' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Edge Cases & Error Handling
// ═══════════════════════════════════════════════════════════════════════

describe('Edge Cases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('handles site returning minimal HTML', async () => {
    global.fetch.mockResolvedValueOnce({
      status: 200,
      headers: new Map([['content-type', 'text/html']]),
      text: async () => '<html></html>', // < 100 chars
    });

    const env = createEnv([{ id: 1, domain: 'empty.test', company_name: 'Empty', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // Should handle gracefully — null returned from _enrichSingleProspect
    expect(result.total).toBe(1);
  });

  it('handles extractContacts failure gracefully', async () => {
    extractContacts.mockRejectedValueOnce(new Error('Contact extraction failed'));

    const env = createEnv([{ id: 1, domain: 'contact-fail.test', company_name: 'ContactFail', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // Should still enrich — contacts failure is caught in the Promise.all
    expect(result.total).toBe(1);
    expect(result.enriched).toBe(1); // Other enrichment still succeeds
    expect(result.emailsFound).toBe(0);
  });

  it('filters personal emails via isPersonalEmail', async () => {
    extractContacts.mockResolvedValueOnce({
      emails: ['john@gmail.com'],
      best: 'john@gmail.com',
      sources: ['body'],
      pagesScanned: 1,
    });

    const env = createEnv([{ id: 1, domain: 'personal.test', company_name: 'Personal', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // gmail.com is a personal email — should be filtered out
    expect(result.enriched).toBe(1);
    expect(result.emailsFound).toBe(0);
    expect(result.prospects[0].email).toBeNull();
  });

  it('handles 404 status from fetch', async () => {
    global.fetch.mockResolvedValueOnce({
      status: 404,
      headers: new Map([['content-type', 'text/html']]),
      text: async () => '<html><body>404 Not Found</body></html>',
    });

    const env = createEnv([{ id: 1, domain: '404.test', company_name: '404Site', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    // Should still complete — 404 is not a fetch error
    expect(result.total).toBe(1);
  });

  it('uses domain as URL when source_url is missing', async () => {
    const env = createEnv([{ id: 1, domain: 'nosource.io', company_name: 'NoSource', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.enriched).toBe(1);
    // fetch should have been called with https://nosource.io
    expect(global.fetch).toHaveBeenCalledWith(
      'https://nosource.io',
      expect.any(Object),
    );
  });

  it('handles empty KV gracefully on batch save failure', async () => {
    const env = createEnv([{ id: 1, domain: 'kv-fail.io', company_name: 'KVFail', source: 'hackernews' }]);
    env.KV_ANALYTICS.put.mockRejectedValueOnce(new Error('KV write failed'));

    const result = await enrichBatch(env, {});

    // Should still return result even if KV save fails
    expect(result.enriched).toBe(1);
  });

  it('returns qualified flag correctly based on threshold', async () => {
    // With default mocks, score should be high enough to qualify
    const env = createEnv([{ id: 1, domain: 'qualify.io', company_name: 'Qualify', source: 'hackernews' }]);
    const result = await enrichBatch(env, {});

    expect(result.prospects[0]).toHaveProperty('qualified');
    expect(typeof result.prospects[0].qualified).toBe('boolean');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// D1 Update Verification
// ═══════════════════════════════════════════════════════════════════════

describe('D1 Updates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('writes enrichment data to D1', async () => {
    const env = createEnv([{ id: 1, domain: 'd1.test', company_name: 'D1Test', source: 'hackernews' }]);
    await enrichBatch(env, {});

    // DB.prepare: 1 SELECT (batch query) + 1 UPDATE (enrichment)
    // + 1 UPDATE (sibling propagation) + 1 governance decision dual-write
    expect(env.DB.prepare).toHaveBeenCalledTimes(4);
  });

  it('includes enriched_at timestamp in D1 update', async () => {
    const env = createEnv([{ id: 1, domain: 'ts.test', company_name: 'Timestamp', source: 'hackernews' }]);
    await enrichBatch(env, {});

    // At least one prepare call should be an UPDATE
    const calls = env.DB.prepare.mock.calls.map(c => c[0]);
    const updateCall = calls.find(c => c.includes('UPDATE'));
    expect(updateCall).toBeDefined();
    expect(updateCall).toContain('enriched_at');
  });

  it('includes contact_email in D1 update when found', async () => {
    const env = createEnv([{ id: 1, domain: 'email-update.test', company_name: 'EmailUpdate', source: 'hackernews' }]);
    await enrichBatch(env, {});

    const calls = env.DB.prepare.mock.calls.map(c => c[0]);
    const updateCall = calls.find(c => c.includes('UPDATE'));
    expect(updateCall).toContain('contact_email');
  });
});
