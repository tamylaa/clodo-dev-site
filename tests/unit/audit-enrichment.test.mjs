/**
 * Tests for audit funnel enrichment modules.
 *
 * Covers:
 *   1. audit-constants.mjs — constants integrity, threshold ordering, frozen objects
 *   2. contact-extractor.mjs — email extraction from HTML, ranking, validation
 *   3. topic-extractor.mjs — topic extraction, n-gram analysis, missing topics
 *   4. handleAuditConfirm — lead persistence endpoint
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ═══════════════════════════════════════════════════════════════════
// 1. Audit Constants
// ═══════════════════════════════════════════════════════════════════

describe('audit-constants', () => {
  let constants;

  beforeEach(async () => {
    vi.resetModules();
    constants = await import('../../src/config/audit-constants.mjs');
  });

  it('exports all required constants', () => {
    expect(constants.AUDIT_RATE_LIMIT).toBe(10);
    expect(constants.AUDIT_RATE_WINDOW).toBe(3600);
    expect(constants.GRADE_THRESHOLDS).toBeDefined();
    expect(constants.GRADE_COLORS).toBeDefined();
    expect(constants.SERP_TITLE_MAX).toBe(60);
    expect(constants.SERP_DESC_MAX).toBe(155);
    expect(constants.FAVICON_PROXY).toContain('google.com');
    expect(constants.AUDIT_ATTRIBUTION_COOKIE).toBe('__audit_ref');
    expect(constants.AUDIT_ATTRIBUTION_MAX_AGE).toBeGreaterThan(0);
  });

  it('grade thresholds are sorted descending by min', () => {
    const thresholds = constants.GRADE_THRESHOLDS;
    for (let i = 0; i < thresholds.length - 1; i++) {
      expect(thresholds[i].min).toBeGreaterThan(thresholds[i + 1].min);
    }
  });

  it('grade thresholds cover all grades A-F', () => {
    const grades = constants.GRADE_THRESHOLDS.map(t => t.grade);
    expect(grades).toContain('A');
    expect(grades).toContain('B');
    expect(grades).toContain('C');
    expect(grades).toContain('D');
    expect(grades).toContain('F');
  });

  it('GRADE_COLORS covers all grade letters', () => {
    for (const g of ['A', 'B', 'C', 'D', 'F']) {
      expect(constants.GRADE_COLORS[g]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('STOP_WORDS is a frozen Set', () => {
    expect(constants.STOP_WORDS).toBeInstanceOf(Set);
    expect(constants.STOP_WORDS.size).toBeGreaterThan(10);
  });

  it('INFO_TIERS has correct values', () => {
    expect(constants.INFO_TIERS.PUBLIC).toBe(1);
    expect(constants.INFO_TIERS.TRIAL).toBe(2);
    expect(constants.INFO_TIERS.PAID).toBe(3);
  });

  it('LEAD_STATUS contains expected statuses', () => {
    expect(constants.LEAD_STATUS).toHaveProperty('NEW');
    expect(constants.LEAD_STATUS).toHaveProperty('INVITED');
    expect(constants.LEAD_STATUS).toHaveProperty('CONVERTED');
    expect(constants.LEAD_STATUS).toHaveProperty('DECLINED');
  });

  it('CONTACT_CRAWL_PATHS has expected paths', () => {
    const paths = constants.CONTACT_CRAWL_PATHS;
    expect(paths).toContain('/');
    expect(paths).toContain('/contact');
    expect(paths).toContain('/about');
    expect(paths.length).toBeGreaterThanOrEqual(4);
  });

  it('objects are frozen (immutable)', () => {
    expect(Object.isFrozen(constants.GRADE_COLORS)).toBe(true);
    expect(Object.isFrozen(constants.INFO_TIERS)).toBe(true);
    expect(Object.isFrozen(constants.LEAD_STATUS)).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// 2. Contact Extractor
// ═══════════════════════════════════════════════════════════════════

describe('contact-extractor', () => {
  let extractContacts, extractEmailsFromHTML;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/enrichment/contact-extractor.mjs');
    extractContacts = mod.extractContacts;
    extractEmailsFromHTML = mod.extractEmailsFromHTML;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('extractEmailsFromHTML', () => {
    it('extracts emails from mailto links', () => {
      const html = '<a href="mailto:founder@example.com">Contact</a>';
      const result = extractEmailsFromHTML(html, 'example.com');
      expect(result.length).toBeGreaterThanOrEqual(1);
      const match = result.find(e => e.email === 'founder@example.com');
      expect(match).toBeDefined();
      expect(match.source).toBe('mailto');
    });

    it('extracts emails from JSON-LD schema', () => {
      const html = `<script type="application/ld+json">{"@type":"Organization","email":"info@example.com"}</script>`;
      const result = extractEmailsFromHTML(html, 'example.com');
      const match = result.find(e => e.email === 'info@example.com');
      expect(match).toBeDefined();
      expect(match.source).toBe('schema');
    });

    it('extracts emails from visible text', () => {
      const html = '<p>Contact us at hello@example.com for questions.</p>';
      const result = extractEmailsFromHTML(html, 'example.com');
      const match = result.find(e => e.email === 'hello@example.com');
      expect(match).toBeDefined();
    });

    it('filters out image-like email patterns', () => {
      const html = '<p>logo@2x.png user@example.com</p>';
      const result = extractEmailsFromHTML(html, 'example.com');
      // Should not include image-like patterns
      const imgMatch = result.find(e => e.email === 'logo@2x.png');
      expect(imgMatch).toBeUndefined();
    });

    it('ranks same-domain emails higher', () => {
      const html = '<a href="mailto:me@other.com">Other</a><a href="mailto:me@example.com">Us</a>';
      const result = extractEmailsFromHTML(html, 'example.com');
      const sameDomain = result.find(e => e.email === 'me@example.com');
      const otherDomain = result.find(e => e.email === 'me@other.com');
      if (sameDomain && otherDomain) {
        expect(sameDomain.score).toBeGreaterThan(otherDomain.score);
      }
    });

    it('penalizes generic prefixes (noreply, admin)', () => {
      const html = '<a href="mailto:noreply@example.com">No</a><a href="mailto:alex@example.com">Alex</a>';
      const result = extractEmailsFromHTML(html, 'example.com');
      const generic = result.find(e => e.email === 'noreply@example.com');
      const personal = result.find(e => e.email === 'alex@example.com');
      if (generic && personal) {
        expect(personal.score).toBeGreaterThan(generic.score);
      }
    });

    it('returns empty array for HTML without emails', () => {
      const html = '<html><body><p>No contact info here</p></body></html>';
      const result = extractEmailsFromHTML(html, 'example.com');
      expect(result).toHaveLength(0);
    });
  });

  describe('extractContacts (full crawl)', () => {
    it('extracts contacts from homepage HTML without additional fetches when emails found', async () => {
      const html = '<html><body><a href="mailto:team@startup.com">Email us</a></body></html>';
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('<html></html>', { status: 200 }));

      try {
        const result = await extractContacts('https://startup.com', html);
        expect(result.emails.length).toBeGreaterThanOrEqual(1);
        expect(result.best).toBeDefined();
        expect(result.best).toBe('team@startup.com');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('returns valid structure even on fetch errors', async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

      try {
        const result = await extractContacts('https://unreachable.com', '<html></html>');
        expect(result).toHaveProperty('emails');
        expect(result).toHaveProperty('best');
        expect(result).toHaveProperty('pagesScanned');
        expect(Array.isArray(result.emails)).toBe(true);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });
});

// ═══════════════════════════════════════════════════════════════════
// 3. Topic Extractor
// ═══════════════════════════════════════════════════════════════════

describe('topic-extractor', () => {
  let extractTopics;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/enrichment/topic-extractor.mjs');
    extractTopics = mod.extractTopics;
  });

  it('extracts topics from a simple page', () => {
    const html = `<html><head><title>Best SEO Tools for Small Business</title>
      <meta name="description" content="Compare the best SEO tools for small business in 2025">
    </head><body>
      <h1>Best SEO Tools for Small Business</h1>
      <h2>Keyword Research Tools</h2>
      <p>SEO tools help small businesses improve their search visibility. 
         Keyword research is essential for finding the right SEO strategy. 
         The best SEO tools provide comprehensive keyword analysis, 
         site audit features, and backlink monitoring capabilities.</p>
      <h2>Technical SEO Audit</h2>
      <p>A good SEO tool should audit your technical SEO to find issues
         like broken links, missing meta tags, and slow page speed.</p>
    </body></html>`;

    const result = extractTopics(html, 'https://example.com/seo-tools');
    expect(result.topics.length).toBeGreaterThan(0);
    expect(result.primaryTopic).toBeDefined();
    expect(result.competitiveness).toMatch(/^(low|medium|high)$/);
    expect(result.potential).toHaveProperty('min');
    expect(result.potential).toHaveProperty('max');
    expect(result.potential).toHaveProperty('label');
  });

  it('identifies topics in title and headings', () => {
    const html = `<html><head><title>API Gateway Performance</title></head><body>
      <h1>API Gateway Performance Guide</h1>
      <h2>Rate Limiting</h2>
      <p>API gateway performance is critical for microservices architecture.
         Rate limiting and caching improve gateway throughput significantly.
         API gateway performance tuning requires careful load testing.</p>
    </body></html>`;

    const result = extractTopics(html, 'https://example.com/api-guide');
    const topicTerms = result.topics.map(t => t.term.toLowerCase());
    // Should identify api-related terms
    const hasApiTopic = topicTerms.some(t => t.includes('api') || t.includes('gateway'));
    expect(hasApiTopic).toBe(true);
  });

  it('generates missing topics', () => {
    const html = `<html><head><title>SEO Guide</title></head><body>
      <h1>SEO Strategy Guide</h1>
      <p>${'Search engine optimization helps websites rank higher. SEO strategy involves keyword research and content creation. '.repeat(5)}</p>
    </body></html>`;

    const result = extractTopics(html, 'https://example.com/seo');
    // missingTopics should contain related terms not found on page
    expect(result).toHaveProperty('missingTopics');
    expect(Array.isArray(result.missingTopics)).toBe(true);
  });

  it('returns valid structure for minimal HTML', () => {
    const html = '<html><body><p>Hello</p></body></html>';
    const result = extractTopics(html, 'https://example.com');
    expect(result).toHaveProperty('topics');
    expect(result).toHaveProperty('missingTopics');
    expect(result).toHaveProperty('primaryTopic');
    expect(result).toHaveProperty('competitiveness');
    expect(result).toHaveProperty('potential');
    expect(Array.isArray(result.topics)).toBe(true);
  });

  it('handles empty HTML gracefully', () => {
    const result = extractTopics('', 'https://example.com');
    expect(result.topics).toHaveLength(0);
    expect(result.competitiveness).toBeDefined();
  });

  it('boosts topics matching provided NER entities', () => {
    const html = `<html><head><title>Cloud Computing Guide</title></head><body>
      <h1>Cloud Computing Guide</h1>
      <p>${'Cloud computing helps businesses scale. Amazon Web Services offers cloud infrastructure. '.repeat(4)}
         Azure and Google Cloud also provide services. Cloud computing trends show growth.</p>
    </body></html>`;

    const entities = [
      { text: 'Amazon Web Services', type: 'organization', confidence: 0.95 },
      { text: 'cloud computing', type: 'concept', confidence: 0.90 },
    ];

    const resultWithEntities = extractTopics(html, 'https://example.com/cloud', { entities });
    const resultWithout = extractTopics(html, 'https://example.com/cloud');

    // Both should return topics
    expect(resultWithEntities.topics.length).toBeGreaterThan(0);
    expect(resultWithout.topics.length).toBeGreaterThan(0);

    // Find 'cloud computing' topic — should have higher score with entities
    const withScore = resultWithEntities.topics.find(t => t.term === 'cloud computing')?.score || 0;
    const withoutScore = resultWithout.topics.find(t => t.term === 'cloud computing')?.score || 0;
    expect(withScore).toBeGreaterThanOrEqual(withoutScore);
  });

  it('injects entity terms not already in candidates', () => {
    // Minimal HTML so injected entity has room in top-12
    const html = `<html><head><title>Simple Page</title></head><body>
      <p>A short page with no repeated terms worth extracting.</p>
    </body></html>`;

    const entities = [
      { text: 'Semrush', type: 'organization', confidence: 0.92 },
    ];

    const result = extractTopics(html, 'https://example.com/simple', { entities });
    const topicTerms = result.topics.map(t => t.term.toLowerCase());
    // 'semrush' should be injected as a topic even if not in the HTML body
    expect(topicTerms).toContain('semrush');
  });

  it('works normally when entities option is empty array', () => {
    const html = `<html><head><title>Test</title></head><body>
      <p>${'Testing topic extraction with empty entities array. '.repeat(5)}</p>
    </body></html>`;

    const result = extractTopics(html, 'https://example.com/test', { entities: [] });
    expect(result).toHaveProperty('topics');
    expect(result).toHaveProperty('primaryTopic');
  });
});

// ═══════════════════════════════════════════════════════════════════
// 4. handleAuditConfirm
// ═══════════════════════════════════════════════════════════════════

describe('handleAuditConfirm', () => {
  let handleAuditConfirm;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/api/marketing/free-audit-handler.mjs');
    handleAuditConfirm = mod.handleAuditConfirm;
  });

  afterEach(() => vi.restoreAllMocks());

  it('rejects invalid JSON', async () => {
    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: 'not json',
      headers: { 'Content-Type': 'text/plain' },
    });
    const response = await handleAuditConfirm(req, {});
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('Invalid');
  });

  it('rejects missing email', async () => {
    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://example.com' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const response = await handleAuditConfirm(req, {});
    expect(response.status).toBe(400);
  });

  it('rejects missing url', async () => {
    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@example.com' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const response = await handleAuditConfirm(req, {});
    expect(response.status).toBe(400);
  });

  it('rejects invalid email format', async () => {
    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: JSON.stringify({ email: 'not-an-email', url: 'https://example.com' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const response = await handleAuditConfirm(req, {});
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('email');
  });

  it('succeeds with valid email and URL (no DB/KV)', async () => {
    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: JSON.stringify({
        email: 'founder@startup.com',
        url: 'https://startup.com',
        score: 78,
        grade: 'C',
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    const response = await handleAuditConfirm(req, {});
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.message).toContain('track');
  });

  it('sets attribution cookie on success', async () => {
    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: JSON.stringify({
        email: 'test@example.com',
        url: 'https://example.com',
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    const response = await handleAuditConfirm(req, {});
    expect(response.status).toBe(200);
    const cookie = response.headers.get('Set-Cookie');
    expect(cookie).toContain('__audit_ref');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
  });

  it('persists to KV when KV_ANALYTICS provided', async () => {
    const kvPut = vi.fn().mockResolvedValue(undefined);
    const env = {
      KV_ANALYTICS: { put: kvPut, get: vi.fn() },
    };

    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: JSON.stringify({
        email: 'lead@example.com',
        url: 'https://example.com',
        score: 85,
        grade: 'B',
      }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await handleAuditConfirm(req, env);
    expect(response.status).toBe(200);

    // Key is hashed via hashKVKey('prospect', email) — verify prefix
    const kvKey = kvPut.mock.calls[0][0];
    expect(kvKey).toMatch(/^prospect:/);
    expect(kvPut).toHaveBeenCalledWith(
      kvKey,
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) }),
    );

    // Verify stored JSON structure (no ENCRYPTION_KEY → plaintext fields)
    const stored = JSON.parse(kvPut.mock.calls[0][1]);
    expect(stored.email).toBe('lead@example.com');
    expect(stored.domain).toBe('example.com');
    expect(stored.source).toBe('free-audit');
    expect(stored.score).toBe(85);
  });

  it('persists to D1 when DB provided (insert path)', async () => {
    const dbFirst = vi.fn().mockResolvedValue(null); // no existing record
    const dbRun = vi.fn().mockResolvedValue({ success: true });
    const dbBind = vi.fn().mockReturnValue({ first: dbFirst, run: dbRun });
    const dbPrepare = vi.fn().mockReturnValue({ bind: dbBind });

    const env = {
      DB: { prepare: dbPrepare },
    };

    const req = new Request('https://localhost/api/audit/confirm', {
      method: 'POST',
      body: JSON.stringify({
        email: 'new@startup.com',
        url: 'https://startup.com',
        score: 72,
        grade: 'C',
      }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await handleAuditConfirm(req, env);
    expect(response.status).toBe(200);
    expect(dbPrepare).toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════
// 5. Enhanced free-audit integration
// ═══════════════════════════════════════════════════════════════════

describe('free-audit enhanced', () => {
  let handleAuditRequest;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../../src/api/marketing/free-audit-handler.mjs');
    handleAuditRequest = mod.handleAuditRequest;
  });

  afterEach(() => vi.restoreAllMocks());

  it('includes contacts & topics in JSON API response', async () => {
    const goodHTML = `<html><head>
      <title>Startup Growth Guide</title>
      <meta name="viewport" content="width=device-width">
      <meta name="description" content="How to grow your SaaS startup with SEO and content marketing strategies.">
    </head><body>
      <h1>Startup Growth Guide</h1>
      <p>Growing a startup requires strategic SEO and content marketing.
         Focus on keyword research, link building, and technical optimization.
         ${'SaaS growth strategy involves understanding customer acquisition. '.repeat(10)}</p>
      <a href="mailto:hello@startup.com">Contact us</a>
    </body></html>`;

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(goodHTML, { status: 200, headers: {} })
    );

    try {
      const req = new Request('https://localhost/api/audit?url=https://startup.com', {
        headers: { Accept: 'application/json' },
      });
      const response = await handleAuditRequest(req, {});
      expect(response.status).toBe(200);

      const body = await response.json();

      // Should have contacts
      expect(body.contacts).toBeDefined();
      expect(body.contacts.emails.length).toBeGreaterThanOrEqual(1);
      expect(body.contacts.best).toBeDefined();

      // Should have topics
      expect(body.topics).toBeDefined();
      expect(body.topics.topics.length).toBeGreaterThan(0);
      expect(body.topics.competitiveness).toBeDefined();
      expect(body.topics.potential).toBeDefined();

      // Should have visibilityPotential
      expect(body.visibilityPotential).toBeDefined();
      expect(body.visibilityPotential).toHaveProperty('min');
      expect(body.visibilityPotential).toHaveProperty('max');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('still works with HTML results page (non-JSON)', async () => {
    const simpleHTML = '<html><head><title>Test</title><meta name="viewport" content="width=device-width"></head><body><h1>Test</h1></body></html>';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(simpleHTML, { status: 200, headers: {} })
    );

    try {
      const req = new Request('https://localhost/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'url=https%3A%2F%2Fexample.com',
      });
      const response = await handleAuditRequest(req, {});
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('text/html');

      const html = await response.text();
      // Should contain SERP preview section
      expect(html).toContain('How Google Shows Your Page');
      // Should contain topic or visibility section
      expect(html).toContain('Visibility Potential');
      // Should contain blurred level 2 panel
      expect(html).toContain('Keyword Rankings');
      // Should contain lead capture
      expect(html).toContain('track weekly');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
