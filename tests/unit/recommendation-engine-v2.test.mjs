import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateRecommendations, createTrackedRecommendations } from '../../src/ai/recommendation-engine-v2.mjs';

// ── Helpers ────────────────────────────────────────────────────────────

function makeConsolidatedData(overrides = {}) {
  return {
    summary: {
      totalImpressions: 50000,
      totalClicks: 2500,
      avgCTR: 0.05,
      avgPosition: 8.3,
      trafficTrend: 'stable',
      topQueries: ['seo tools']
    },
    period: {
      start: '2025-01-01T00:00:00Z',
      end: '2025-01-28T00:00:00Z'
    },
    metadata: { sourceCount: 2, dimensions: { gscQueries: 50, gscPages: 20 } },
    scoredOpportunities: {
      keywordOpportunities: [
        { keyword: 'seo tools', score: 85, category: 'ctr_optimization', position: 3.1, ctr: 0.04, expectedCTR: 0.186, ctrGap: 0.146, impressions: 5000, clicks: 200, bestPage: '/tools' }
      ],
      pageOpportunities: [],
      quickWins: [],
      stats: { scoredKeywords: 50 }
    },
    keywordClusters: {
      clusters: [],
      stats: { clusterCount: 0, clustered: 0, totalQueries: 50 }
    },
    trendAnalysis: {
      alerts: [],
      keywordTrends: [],
      seasonality: null,
      stats: { alertCount: 0 }
    },
    ...overrides
  };
}

function mockAIResponse(recommendations = [], summary = null) {
  return JSON.stringify({
    recommendations: recommendations.length ? recommendations : [
      {
        id: 'rec-1',
        priority: 'high',
        category: 'content_optimization',
        title: 'Optimize title for seo tools',
        description: 'Update title tag to improve CTR',
        affectedPages: ['/tools'],
        affectedKeywords: ['seo tools'],
        currentMetrics: { position: 3.1, ctr: 0.04, impressions: 5000 },
        specificChange: "Change title from 'Tools' to 'Best SEO Tools 2025'",
        projectedImpact: { metric: 'ctr', currentValue: 0.04, projectedValue: 0.12, confidence: 0.7 },
        evidence: 'Position 3.1 with only 4% CTR vs 18.6% expected',
        complexity: 'low',
        timeToImplement: '1 hour'
      }
    ],
    summary: summary || {
      totalOpportunityScore: 85,
      criticalIssues: 0,
      quickWins: 1,
      estimatedTotalImpact: '+200 clicks/month from CTR optimization'
    }
  });
}

// ── Tests ──────────────────────────────────────────────────────────────

describe('Recommendation Engine v2', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateRecommendations', () => {
    it('should call Anthropic when provider is anthropic', async () => {
      const env = {
        AI_PROVIDER: 'anthropic',
        ANTHROPIC_API_KEY: 'test-key',
        SITE_URL: 'clodo.dev'
      };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: mockAIResponse() }],
          usage: { input_tokens: 1200, output_tokens: 800 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);

      expect(result.provider).toBe('anthropic');
      expect(result.version).toBe('2.0');
      expect(result.recommendations).toHaveLength(1);
      expect(result.recommendations[0].priority).toBe('high');
      expect(result.recommendations[0].affectedPages).toContain('/tools');

      // Verify fetch was called with correct Anthropic endpoint
      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.anthropic.com/v1/messages',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ 'x-api-key': 'test-key' })
        })
      );
    });

    it('should call OpenAI when provider is openai', async () => {
      const env = {
        AI_PROVIDER: 'openai',
        OPENAI_API_KEY: 'test-openai-key',
        SITE_URL: 'example.com'
      };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: mockAIResponse() } }],
          usage: { prompt_tokens: 1000, completion_tokens: 600 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);

      expect(result.provider).toBe('openai');
      expect(result.recommendations).toHaveLength(1);

      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.openai.com/v1/chat/completions',
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('should call Azure OpenAI when provider is azure', async () => {
      const env = {
        AI_PROVIDER: 'azure',
        AZURE_OPENAI_API_KEY: 'test-azure-key',
        AZURE_OPENAI_ENDPOINT: 'https://my-resource.openai.azure.com',
        AZURE_OPENAI_DEPLOYMENT: 'gpt-4',
        SITE_URL: 'example.com'
      };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { content: mockAIResponse() } }],
          usage: { prompt_tokens: 900, completion_tokens: 700 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);

      expect(result.provider).toBe('azure');
      expect(result.recommendations).toHaveLength(1);

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('my-resource.openai.azure.com'),
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('should throw on unknown provider', async () => {
      const env = { AI_PROVIDER: 'unknown-provider' };
      await expect(
        generateRecommendations(makeConsolidatedData(), env)
      ).rejects.toThrow('Unknown AI provider');
    });

    it('should throw when API key is missing', async () => {
      const env = { AI_PROVIDER: 'anthropic' }; // no ANTHROPIC_API_KEY
      await expect(
        generateRecommendations(makeConsolidatedData(), env)
      ).rejects.toThrow('ANTHROPIC_API_KEY not configured');
    });

    it('should throw on API error response', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'bad-key' };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        statusText: 'Unauthorized',
        json: () => Promise.resolve({ error: { message: 'Invalid API key' } })
      });

      await expect(
        generateRecommendations(makeConsolidatedData(), env)
      ).rejects.toThrow('Invalid API key');
    });

    it('should include metadata with token usage and timing', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: mockAIResponse() }],
          usage: { input_tokens: 1500, output_tokens: 900 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);

      expect(result.metadata).toBeDefined();
      expect(result.metadata.promptTokenEstimate).toBeGreaterThan(0);
      expect(result.metadata.tokensUsed.input).toBe(1500);
      expect(result.metadata.tokensUsed.output).toBe(900);
      expect(result.metadata.parseSuccess).toBe(true);
    });

    it('should derive insights from recommendations', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' };

      const recs = [
        { id: 'r1', priority: 'critical', category: 'cannibalization', title: 'Fix cannibalization' },
        { id: 'r2', priority: 'high', category: 'content_optimization', title: 'Optimize content' },
        { id: 'r3', priority: 'medium', category: 'technical_seo', title: 'Fix technical issue' }
      ];

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: mockAIResponse(recs) }],
          usage: { input_tokens: 1000, output_tokens: 500 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);

      expect(result.insights).toBeDefined();
      expect(result.insights.criticalCount).toBe(1);
      expect(result.insights.topOpportunities).toContain('Fix cannibalization');
      expect(result.insights.riskAreas).toContain('Fix cannibalization');
      expect(result.insights.riskAreas).toContain('Fix technical issue');
      expect(result.insights.categories.cannibalization).toBe(1);
      expect(result.insights.categories.content_optimization).toBe(1);
    });
  });

  describe('Response parsing', () => {
    it('should parse clean JSON response', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: mockAIResponse() }],
          usage: { input_tokens: 500, output_tokens: 300 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);
      expect(result.metadata.parseSuccess).toBe(true);
      expect(result.recommendations).toHaveLength(1);
    });

    it('should parse markdown-wrapped JSON response', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' };
      const wrapped = '```json\n' + mockAIResponse() + '\n```';

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: wrapped }],
          usage: { input_tokens: 500, output_tokens: 300 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);
      expect(result.metadata.parseSuccess).toBe(true);
      expect(result.recommendations).toHaveLength(1);
    });

    it('should handle empty AI response gracefully', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' };

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: '' }],
          usage: { input_tokens: 500, output_tokens: 0 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);
      expect(result.metadata.parseSuccess).toBe(false);
      expect(result.recommendations).toHaveLength(0);
    });

    it('should handle malformed JSON with embedded object', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' };
      const badJson = 'Here is my analysis:\n' + mockAIResponse() + '\n\nHope that helps!';

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: badJson }],
          usage: { input_tokens: 500, output_tokens: 400 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);
      expect(result.metadata.parseSuccess).toBe(true);
      expect(result.recommendations.length).toBeGreaterThan(0);
    });

    it('should validate recommendation fields with defaults', async () => {
      const env = { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' };

      // Response with minimal fields
      const minimalRecs = JSON.stringify({
        recommendations: [
          { title: 'Do something' },
          { priority: 'invalid', category: 'seo' }
        ]
      });

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          content: [{ text: minimalRecs }],
          usage: { input_tokens: 500, output_tokens: 200 }
        })
      });

      const result = await generateRecommendations(makeConsolidatedData(), env);
      expect(result.recommendations).toHaveLength(2);
      // First rec should get defaults
      expect(result.recommendations[0].priority).toBe('medium');
      expect(result.recommendations[0].affectedPages).toEqual([]);
      expect(result.recommendations[0].affectedKeywords).toEqual([]);
      // Second rec with invalid priority should default to medium
      expect(result.recommendations[1].priority).toBe('medium');
    });
  });

  describe('createTrackedRecommendations', () => {
    it('should add tracking metadata to each recommendation', () => {
      const recs = [
        { id: 'r1', title: 'Fix titles', priority: 'high', category: 'content_optimization' },
        { id: 'r2', title: 'Add schema', priority: 'medium', category: 'technical_seo' }
      ];

      const consolidatedData = {
        period: { end: '2025-01-28T00:00:00Z' },
        summary: { totalImpressions: 50000, totalClicks: 2500, avgCTR: 0.05, avgPosition: 8.3 }
      };

      const tracked = createTrackedRecommendations({ recommendations: recs }, consolidatedData);

      expect(tracked).toHaveLength(2);
      expect(tracked[0].tracking).toBeDefined();
      expect(tracked[0].tracking.sentAt).toBeNull();
      expect(tracked[0].tracking.viewedAt).toBeNull();
      expect(tracked[0].tracking.actedAt).toBeNull();
      expect(tracked[0].tracking.impactMeasured).toBe(false);
      expect(tracked[0].tracking.baselineMetrics.impressions).toBe(50000);
      expect(tracked[0].generatedAt).toBeDefined();
      expect(tracked[0].status).toBe('generated');
    });

    it('should handle array input (not wrapped in object)', () => {
      const recs = [{ title: 'Test' }];
      const tracked = createTrackedRecommendations(recs, { period: {}, summary: {} });
      expect(tracked).toHaveLength(1);
    });

    it('should preserve existing IDs or generate new ones', () => {
      const recs = [
        { id: 'existing-id', title: 'Has ID' },
        { title: 'No ID' }
      ];

      const tracked = createTrackedRecommendations({ recommendations: recs }, { period: {}, summary: {} });
      expect(tracked[0].id).toBe('existing-id');
      expect(tracked[1].id).toBeDefined();
      expect(tracked[1].id).not.toBe('');
    });

    it('should capture baseline metrics from consolidated data', () => {
      const consolidatedData = {
        period: { end: '2025-02-01' },
        summary: { totalImpressions: 100000, totalClicks: 5000, avgCTR: 0.05, avgPosition: 6.2 }
      };

      const tracked = createTrackedRecommendations({ recommendations: [{ title: 'test' }] }, consolidatedData);
      expect(tracked[0].tracking.baselineMetrics.impressions).toBe(100000);
      expect(tracked[0].tracking.baselineMetrics.clicks).toBe(5000);
      expect(tracked[0].tracking.baselineMetrics.position).toBe(6.2);
    });
  });
});
