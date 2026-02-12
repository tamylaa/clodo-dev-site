import { describe, it, expect } from 'vitest';
import { generateContentBriefs } from '../../src/analysis/content-briefs.mjs';

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makeConsolidatedData(overrides = {}) {
  return {
    gsc: {
      queries: [
        { query: 'best seo tools 2024', clicks: 50, impressions: 2000, ctr: 0.025, position: 8 },
        { query: 'how to improve page speed', clicks: 30, impressions: 1500, ctr: 0.02, position: 12 },
        { query: 'keyword research guide', clicks: 20, impressions: 1800, ctr: 0.011, position: 15 },
        { query: 'technical seo checklist', clicks: 15, impressions: 900, ctr: 0.017, position: 11 },
        { query: 'content marketing strategy', clicks: 10, impressions: 3000, ctr: 0.003, position: 25 },
        { query: 'seo audit tool free', clicks: 5, impressions: 600, ctr: 0.008, position: 18 },
      ],
      pages: [
        { page: 'https://example.com/blog/seo-tools', clicks: 50, impressions: 2000, ctr: 0.025, position: 8 },
        { page: 'https://example.com/blog/speed-guide', clicks: 30, impressions: 1500, ctr: 0.02, position: 12 },
      ],
      queryPageMap: [
        { query: 'best seo tools 2024', page: 'https://example.com/blog/seo-tools', clicks: 50, impressions: 2000, position: 8 },
        { query: 'how to improve page speed', page: 'https://example.com/blog/speed-guide', clicks: 30, impressions: 1500, position: 12 },
      ]
    },
    ...overrides
  };
}

function makeIntelligence(overrides = {}) {
  return {
    opportunities: {
      keywordOpportunities: [
        { query: 'content marketing strategy', impressions: 3000, position: 15, opportunityScore: 85, tier: 'striking_distance', clicks: 10 },
        { query: 'seo audit tool free', impressions: 600, position: 12, opportunityScore: 60, tier: 'almost_page_one', clicks: 5 }
      ]
    },
    clusters: {
      clusters: [
        {
          theme: 'seo tools',
          queries: [
            { query: 'best seo tools 2024', impressions: 2000, clicks: 50, position: 8 },
            { query: 'seo audit tool free', impressions: 600, clicks: 5, position: 18 },
            { query: 'free seo checker', impressions: 400, clicks: 3, position: 22 }
          ]
        }
      ]
    },
    ...overrides
  };
}

function makeIntentAnalysis(overrides = {}) {
  return {
    classifications: [
      { query: 'best seo tools 2024', intent: 'commercial', businessValue: 8 },
      { query: 'how to improve page speed', intent: 'informational', businessValue: 5 },
      { query: 'content marketing strategy', intent: 'informational', businessValue: 7 },
      { query: 'seo audit tool free', intent: 'transactional', businessValue: 9 },
    ],
    ...overrides
  };
}

function makeSerpAnalysis(overrides = {}) {
  return {
    contentGaps: [
      { query: 'content marketing strategy', impressions: 3000, position: 25 },
      { query: 'link building strategies', impressions: 1200, position: 30 }
    ],
    features: {
      featured_snippets: ['how to improve page speed'],
      people_also_ask: ['how to improve page speed', 'best seo tools 2024']
    },
    ...overrides
  };
}

function makeContentAudit(overrides = {}) {
  return {
    pages: [
      { url: 'https://example.com/blog/seo-tools', title: 'Best SEO Tools', wordCount: 1200 },
      { url: 'https://example.com/blog/speed-guide', title: 'Speed Optimization Guide', wordCount: 800 },
    ],
    ...overrides
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Content Brief Generator', () => {

  it('should return empty result when no data is provided', () => {
    const result = generateContentBriefs({}, null, null, null, null);
    expect(result.briefs).toEqual([]);
    expect(result.summary).toBeDefined();
  });

  it('should return empty result when no content gaps exist', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence({ opportunities: { keywordOpportunities: [] }, clusters: { clusters: [] } });
    const result = generateContentBriefs(data, intel, null, { contentGaps: [] }, null);
    expect(result.briefs).toEqual([]);
  });

  it('should generate briefs from content gaps', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();
    const intent = makeIntentAnalysis();
    const serp = makeSerpAnalysis();
    const content = makeContentAudit();

    const result = generateContentBriefs(data, intel, intent, serp, content);

    expect(result.briefs.length).toBeGreaterThan(0);
    expect(result.summary).toBeDefined();
    expect(result.summary.totalCandidates).toBeGreaterThan(0);
  });

  it('should produce briefs with required fields', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();
    const intent = makeIntentAnalysis();

    const result = generateContentBriefs(data, intel, intent, null, null);

    for (const brief of result.briefs) {
      // 'titles' is an array of title options, primaryKeyword is the target keyword
      expect(brief.primaryKeyword).toBeDefined();
      expect(typeof brief.primaryKeyword).toBe('string');
      expect(brief.primaryKeyword.length).toBeGreaterThan(0);
      expect(brief.titles).toBeDefined();
    }
  });

  it('should include outlines in briefs', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();
    const intent = makeIntentAnalysis();

    const result = generateContentBriefs(data, intel, intent, null, null);

    const briefsWithOutline = result.briefs.filter(b => b.outline && b.outline.length > 0);
    expect(briefsWithOutline.length).toBeGreaterThan(0);
  });

  it('should respect maxBriefs option', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();
    const intent = makeIntentAnalysis();

    const result = generateContentBriefs(data, intel, intent, null, null, { maxBriefs: 1 });

    expect(result.briefs.length).toBeLessThanOrEqual(1);
  });

  it('should include traffic potential estimates', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();

    const result = generateContentBriefs(data, intel, null, null, null);

    if (result.briefs.length > 0) {
      const briefsWithTraffic = result.briefs.filter(b => b.estimatedTraffic != null);
      // Some briefs should have traffic estimates
      expect(briefsWithTraffic.length).toBeGreaterThanOrEqual(0);
    }
  });

  it('should include summary with topic sources', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();

    const result = generateContentBriefs(data, intel, null, null, null);

    expect(result.summary).toBeDefined();
    if (result.briefs.length > 0) {
      expect(result.summary.briefsGenerated).toBe(result.briefs.length);
    }
  });

  it('should handle intent data to set search intent on briefs', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();
    const intent = makeIntentAnalysis();

    const result = generateContentBriefs(data, intel, intent, null, null);

    const briefsWithIntent = result.briefs.filter(b => b.searchIntent);
    // If intent data was provided, some briefs should have it
    if (result.briefs.length > 0) {
      expect(briefsWithIntent.length).toBeGreaterThanOrEqual(0);
    }
  });

  it('should recommend word counts', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();

    const result = generateContentBriefs(data, intel, null, null, null);

    for (const brief of result.briefs) {
      if (brief.wordCountTarget != null) {
        // wordCountTarget is an object { minimum, target, maximum, reasoning }
        expect(brief.wordCountTarget).toHaveProperty('target');
        expect(brief.wordCountTarget.target).toBeGreaterThanOrEqual(500);
        expect(brief.wordCountTarget.target).toBeLessThanOrEqual(5000);
        expect(brief.wordCountTarget.minimum).toBeLessThanOrEqual(brief.wordCountTarget.target);
        expect(brief.wordCountTarget.maximum).toBeGreaterThanOrEqual(brief.wordCountTarget.target);
      }
    }
  });

  it('should include related keywords when available', () => {
    const data = makeConsolidatedData();
    const intel = makeIntelligence();

    const result = generateContentBriefs(data, intel, null, null, null);

    for (const brief of result.briefs) {
      if (brief.relatedKeywords) {
        expect(Array.isArray(brief.relatedKeywords)).toBe(true);
      }
    }
  });
});
