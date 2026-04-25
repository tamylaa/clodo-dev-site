import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the external dependencies before importing the module under test
vi.mock('../../src/analysis/schema-generator.mjs', () => ({
  inferSchemaTypes: vi.fn(() => ({ primary: 'Article', secondary: ['BreadcrumbList'] })),
  generateSchemaMarkup: vi.fn((type) => `<script type="application/ld+json">{"@type":"${type}"}</script>`),
  detectPlatform: vi.fn(() => 'custom'),
  getCMSInstructions: vi.fn(() => ['Step 1: paste into header']),
}));

vi.mock('../../src/visualization/shared/insight-helpers.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getPageGSCData: vi.fn(() => ({
      keywords: [{ query: 'test keyword', impressions: 100, clicks: 10, position: 5.0, ctr: 0.1 }],
      totalImpressions: 100,
      totalClicks: 10,
      avgPosition: 5.0,
    })),
  };
});

import {
  buildSchemaOpportunityInsight,
  buildImageSEOInsight,
  buildContentDepthInsight,
  buildInternalLinkingInsight,
  buildTechnicalSEOInsight,
} from '../../src/visualization/shared/insight-site-wide.mjs';

// ── Helpers ─────────────────────────────────────────────────────────────

const makeLookups = () => ({
  qpMap: [
    { query: 'test', page: 'https://example.com/page1', clicks: 10, impressions: 100, position: 3 },
  ],
  queryToPages: {},
  getPageContent: () => null,
  getBestPageForQuery: () => null,
});

// ── buildSchemaOpportunityInsight ──────────────────────────────────────

describe('buildSchemaOpportunityInsight', () => {
  const noSchemaPages = [
    { url: 'https://example.com/page1', path: '/page1', el: { title: 'Page 1', metaDescription: 'Desc', h2s: ['H2 one'], wordCount: 500 } },
    { url: 'https://example.com/page2', path: '/page2', el: { title: 'Page 2' } },
  ];

  it('returns correct insight id and severity', () => {
    const result = buildSchemaOpportunityInsight(noSchemaPages, 5000, makeLookups());
    expect(result.id).toBe('insight-schema-opportunities');
    expect(result.severity).toBe('high');
  });

  it('includes page count in the title', () => {
    const result = buildSchemaOpportunityInsight(noSchemaPages, 5000, makeLookups());
    expect(result.title).toContain('2');
  });

  it('limits pageDetails to 5 pages', () => {
    const manyPages = Array.from({ length: 10 }, (_, i) => ({
      url: `https://example.com/p${i}`, path: `/p${i}`, el: {}
    }));
    const result = buildSchemaOpportunityInsight(manyPages, 5000, makeLookups());
    expect(result.pageDetails).toHaveLength(5);
  });

  it('calculates estimated extra clicks from totalImpressions', () => {
    const result = buildSchemaOpportunityInsight(noSchemaPages, 10000, makeLookups());
    // 10000 * 0.03 = 300
    expect(result.projectedOutcome).toContain('300');
  });

  it('sets effort to low for each page', () => {
    const result = buildSchemaOpportunityInsight(noSchemaPages, 5000, makeLookups());
    result.pageDetails.forEach(pd => {
      expect(pd.effort).toBe('low');
    });
  });

  it('includes expected schema types in pageDetails', () => {
    const result = buildSchemaOpportunityInsight(noSchemaPages, 5000, makeLookups());
    expect(result.pageDetails[0].expectedSchemaTypes).toContain('Article');
    expect(result.pageDetails[0].expectedSchemaTypes).toContain('BreadcrumbList');
  });
});

// ── buildImageSEOInsight ──────────────────────────────────────────────

describe('buildImageSEOInsight', () => {
  const missingAltPages = [
    { url: 'https://example.com/page1', path: '/page1', count: 3, el: { imagesWithoutAlt: 3, totalImages: 5 } },
  ];
  const noImagePages = [
    { url: 'https://example.com/page2', path: '/page2', el: { imagesWithoutAlt: 0, totalImages: 0 } },
  ];

  it('returns correct insight id', () => {
    const result = buildImageSEOInsight(missingAltPages, noImagePages, makeLookups());
    expect(result.id).toBe('insight-image-seo');
  });

  it('deduplicates pages that appear in both lists', () => {
    const overlap = [
      { url: 'https://example.com/page1', path: '/page1', count: 2, el: { imagesWithoutAlt: 2, totalImages: 3 } },
    ];
    const noImg = [
      { url: 'https://example.com/page1', path: '/page1', el: { totalImages: 0 } },
    ];
    const result = buildImageSEOInsight(overlap, noImg, makeLookups());
    // Should deduplicate — only 1 unique page
    expect(result.title).toContain('1');
  });

  it('returns medium severity', () => {
    const result = buildImageSEOInsight(missingAltPages, noImagePages, makeLookups());
    expect(result.severity).toBe('medium');
  });

  it('identifies missing alt text issues', () => {
    const result = buildImageSEOInsight(missingAltPages, [], makeLookups());
    expect(result.pageDetails[0].problem).toContain('missing alt text');
  });

  it('identifies no-image pages', () => {
    const result = buildImageSEOInsight([], noImagePages, makeLookups());
    expect(result.pageDetails[0].problem).toContain('no images');
  });

  it('sets effort to medium for pages with no images', () => {
    const result = buildImageSEOInsight([], noImagePages, makeLookups());
    expect(result.pageDetails[0].effort).toBe('medium');
  });

  it('handles empty arrays gracefully', () => {
    const result = buildImageSEOInsight([], [], makeLookups());
    expect(result.pageDetails).toHaveLength(0);
    expect(result.title).toContain('0');
  });
});

// ── buildContentDepthInsight ──────────────────────────────────────────

describe('buildContentDepthInsight', () => {
  const thinPages = [
    { url: 'https://example.com/thin', path: '/thin', words: 100, el: { wordCount: 100, h2Count: 1 } },
    { url: 'https://example.com/medium', path: '/medium', words: 250, el: { wordCount: 250, h2Count: 2 } },
  ];

  it('returns correct insight id and high severity', () => {
    const result = buildContentDepthInsight(thinPages, makeLookups());
    expect(result.id).toBe('insight-content-depth');
    expect(result.severity).toBe('high');
  });

  it('includes page count in title', () => {
    const result = buildContentDepthInsight(thinPages, makeLookups());
    expect(result.title).toContain('2');
  });

  it('calculates words needed (target 1200 for < 200 words)', () => {
    const result = buildContentDepthInsight(thinPages, makeLookups());
    // 100 words → target 1200, need 1100 more
    expect(result.pageDetails[0].problem).toContain('1100');
  });

  it('calculates words needed (target 800 for >= 200 words)', () => {
    const result = buildContentDepthInsight(thinPages, makeLookups());
    // 250 words → target 800, need 550 more
    expect(result.pageDetails[1].problem).toContain('550');
  });

  it('builds suggested H2 outlines from keywords', () => {
    const result = buildContentDepthInsight(thinPages, makeLookups());
    const whatToDo = result.pageDetails[0].whatToDo.join(' ');
    expect(whatToDo).toContain('<h2>');
  });

  it('sets effort to high', () => {
    const result = buildContentDepthInsight(thinPages, makeLookups());
    result.pageDetails.forEach(pd => {
      expect(pd.effort).toBe('high');
    });
  });

  it('limits pageDetails to 5', () => {
    const manyPages = Array.from({ length: 8 }, (_, i) => ({
      url: `https://example.com/p${i}`, path: `/p${i}`, words: 50, el: { wordCount: 50, h2Count: 0 }
    }));
    const result = buildContentDepthInsight(manyPages, makeLookups());
    expect(result.pageDetails).toHaveLength(5);
  });
});

// ── buildInternalLinkingInsight ────────────────────────────────────────

describe('buildInternalLinkingInsight', () => {
  const lowLinkPages = [
    { url: 'https://example.com/lonely', path: '/lonely', links: 1, el: { wordCount: 600 } },
    { url: 'https://example.com/island', path: '/island', links: 0, el: { wordCount: 200 } },
  ];

  it('returns correct insight id and medium severity', () => {
    const result = buildInternalLinkingInsight(lowLinkPages, makeLookups());
    expect(result.id).toBe('insight-internal-linking');
    expect(result.severity).toBe('medium');
  });

  it('includes link count in page problem description', () => {
    const result = buildInternalLinkingInsight(lowLinkPages, makeLookups());
    expect(result.pageDetails[0].problem).toContain('1 internal link');
    expect(result.pageDetails[1].problem).toContain('0 internal links');
  });

  it('sets effort to low', () => {
    const result = buildInternalLinkingInsight(lowLinkPages, makeLookups());
    result.pageDetails.forEach(pd => {
      expect(pd.effort).toBe('low');
    });
  });

  it('includes page count in title', () => {
    const result = buildInternalLinkingInsight(lowLinkPages, makeLookups());
    expect(result.title).toContain('2');
  });

  it('suggests "Related Reading" for pages with 500+ words', () => {
    const result = buildInternalLinkingInsight(lowLinkPages, makeLookups());
    const longPageActions = result.pageDetails[0].whatToDo.join(' ');
    expect(longPageActions).toContain('Related Reading');
  });
});

// ── buildTechnicalSEOInsight ──────────────────────────────────────────

describe('buildTechnicalSEOInsight', () => {
  const siteIssues = {
    noViewport: [{ url: 'https://example.com/a', path: '/a', el: {} }],
    noCanonical: [{ url: 'https://example.com/b', path: '/b', el: {} }],
    missingOG: [],
    noH1: [{ url: 'https://example.com/c', path: '/c', el: { h2Count: 3 } }],
    noCTA: [],
  };

  it('returns correct insight id', () => {
    const result = buildTechnicalSEOInsight(siteIssues, makeLookups());
    expect(result.id).toBe('insight-technical-seo');
  });

  it('sets severity to high when critical issues (noViewport) exist', () => {
    const result = buildTechnicalSEOInsight(siteIssues, makeLookups());
    expect(result.severity).toBe('high');
  });

  it('sets severity to medium when no critical issues exist', () => {
    const nonCritical = { noViewport: [], noCanonical: [], missingOG: [{ url: 'https://example.com/x', path: '/x', el: {} }], noH1: [], noCTA: [] };
    const result = buildTechnicalSEOInsight(nonCritical, makeLookups());
    expect(result.severity).toBe('medium');
  });

  it('generates per-page detail cards for each issue', () => {
    const result = buildTechnicalSEOInsight(siteIssues, makeLookups());
    // 1 viewport + 1 canonical + 1 H1 = 3 pageDetails
    expect(result.pageDetails).toHaveLength(3);
  });

  it('includes viewport fix instructions for Mobile issues', () => {
    const result = buildTechnicalSEOInsight(siteIssues, makeLookups());
    const viewportPage = result.pageDetails.find(pd => pd.problem.includes('viewport'));
    expect(viewportPage).toBeTruthy();
    expect(viewportPage.whatToDo.join(' ')).toContain('<meta name="viewport"');
  });

  it('includes canonical tag instructions for Canonical issues', () => {
    const result = buildTechnicalSEOInsight(siteIssues, makeLookups());
    const canonicalPage = result.pageDetails.find(pd => pd.problem.includes('canonical'));
    expect(canonicalPage).toBeTruthy();
    expect(canonicalPage.whatToDo.join(' ')).toContain('<link rel="canonical"');
  });

  it('handles all-empty issues gracefully', () => {
    const empty = { noViewport: [], noCanonical: [], missingOG: [], noH1: [], noCTA: [] };
    const result = buildTechnicalSEOInsight(empty, makeLookups());
    expect(result.pageDetails).toHaveLength(0);
    expect(result.title).toContain('0');
  });
});
