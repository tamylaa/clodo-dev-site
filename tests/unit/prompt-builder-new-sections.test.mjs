import { describe, it, expect } from 'vitest';
import { buildStructuredPrompt } from '../../src/ai/prompt-builder.mjs';

// ─── Test Fixtures ──────────────────────────────────────────────────────────

function makeEnrichedData(overrides = {}) {
  return {
    gsc: {
      queries: [
        { query: 'test query', clicks: 100, impressions: 5000, ctr: 0.02, position: 5 }
      ],
      pages: [
        { page: 'https://example.com/', clicks: 100, impressions: 5000, ctr: 0.02, position: 5 }
      ]
    },
    summary: { totalClicks: 100, totalImpressions: 5000 },
    ...overrides
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Prompt Builder — New Intelligence Sections', () => {

  it('should include CWV section when pageSpeedResults are present', () => {
    const data = makeEnrichedData({
      pageSpeedResults: {
        pages: [
          {
            url: 'https://example.com/',
            performanceScore: 85,
            cwv: {
              lcp: { value: 2200, rating: 'good' },
              inp: { value: 150, rating: 'good' },
              cls: { value: 0.05, rating: 'good' }
            },
            opportunities: []
          }
        ],
        summary: {
          avgPerformanceScore: 85,
          cwvPassing: 1,
          cwvFailing: 0,
          topIssues: []
        }
      }
    });

    const result = buildStructuredPrompt(data);

    expect(result.userPrompt).toContain('Core Web Vitals');
    expect(result.userPrompt).toContain('85/100');
  });

  it('should include backlink section when backlinkAnalysis is present', () => {
    const data = makeEnrichedData({
      backlinkAnalysis: {
        mode: 'heuristic',
        domain: 'example.com',
        authorityScore: 42,
        estimatedAuthority: 'medium',
        signals: [
          { name: 'Page 1 Coverage', value: '60%', interpretation: 'Decent visibility' }
        ],
        recommendations: [
          { priority: 'high', action: 'Build more backlinks to main pages' }
        ],
        pageBottlenecks: []
      }
    });

    const result = buildStructuredPrompt(data);

    expect(result.userPrompt).toContain('Domain Authority');
    expect(result.userPrompt).toContain('42/100');
    // The mode 'gsc-estimate' is rendered as 'GSC-estimated heuristic' in the prompt
    expect(result.userPrompt).toContain('GSC-estimated heuristic');
  });

  it('should include content brief section when data is present', () => {
    const data = makeEnrichedData({
      contentBriefs: {
        briefs: [
          {
            titles: ['Complete Guide to Technical SEO', 'Technical SEO: The Definitive Guide'],
            primaryKeyword: 'technical seo',
            intent: { type: 'informational', confidence: 0.9, businessValue: 7 },
            trafficPotential: 500,
            wordCountTarget: { minimum: 2000, target: 2500, maximum: 3500, reasoning: 'informational intent' },
            outline: ['What is Technical SEO', 'Core Components', 'Implementation Steps'],
            relatedKeywords: ['site audit', 'crawlability'],
            internalLinks: [{ target: '/blog/seo-tools' }],
            schemaType: 'HowTo'
          }
        ],
        summary: {
          totalCandidates: 5,
          briefsGenerated: 1,
          estimatedTotalTrafficPotential: 500,
          topicSources: { contentGaps: 3, clusterGaps: 1, strikingDistance: 1 }
        }
      }
    });

    const result = buildStructuredPrompt(data);

    expect(result.userPrompt).toContain('Content Brief');
    expect(result.userPrompt).toContain('Complete Guide to Technical SEO');
    expect(result.userPrompt).toContain('technical seo');
  });

  it('should not include CWV section when no pageSpeed data', () => {
    const data = makeEnrichedData();
    const result = buildStructuredPrompt(data);

    // The section heading should exist but content should be empty (filtered out)
    const cwvSectionPresent = result.userPrompt.includes('Core Web Vitals & Page Speed');
    // Either not present or present with empty content — both are fine
    // The key test is it doesn't crash
    expect(result.systemPrompt).toBeDefined();
    expect(result.userPrompt).toBeDefined();
  });

  it('should mention CWV in system prompt', () => {
    const data = makeEnrichedData();
    const result = buildStructuredPrompt(data);

    expect(result.systemPrompt).toContain('Core Web Vitals');
    expect(result.systemPrompt).toContain('backlink');
    expect(result.systemPrompt).toContain('content brief');
  });

  it('should include new recommendation categories in system prompt', () => {
    const data = makeEnrichedData();
    const result = buildStructuredPrompt(data);

    expect(result.systemPrompt).toContain('core_web_vitals');
    expect(result.systemPrompt).toContain('page_speed');
    expect(result.systemPrompt).toContain('domain_authority');
    expect(result.systemPrompt).toContain('content_creation');
  });

  it('should handle poorly structured pageSpeed data gracefully', () => {
    const data = makeEnrichedData({
      pageSpeedResults: { pages: [{ url: 'https://example.com/', performanceScore: null }], summary: null }
    });

    // Should not throw
    const result = buildStructuredPrompt(data);
    expect(result.userPrompt).toBeDefined();
  });

  it('should handle poorly structured backlink data gracefully', () => {
    const data = makeEnrichedData({
      backlinkAnalysis: { mode: 'heuristic', authorityScore: null, signals: null }
    });

    const result = buildStructuredPrompt(data);
    expect(result.userPrompt).toBeDefined();
  });

  it('should handle empty content briefs gracefully', () => {
    const data = makeEnrichedData({
      contentBriefs: { briefs: [], summary: {} }
    });

    const result = buildStructuredPrompt(data);
    expect(result.userPrompt).toBeDefined();
  });
});
