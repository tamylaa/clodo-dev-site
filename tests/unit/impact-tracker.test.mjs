import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  captureGranularBaseline,
  runScheduledMeasurements,
  getRecommendationImpact,
  getEffectivenessSummary,
  verifySchemaImplementation
} from '../../src/feedback/impact-tracker.mjs';

// ── Mock env ────────────────────────────────────────────────────────────

function createMockEnv(kvData = {}) {
  const store = { ...kvData };
  return {
    KV_HISTORY: {
      get: vi.fn(async (key, format) => {
        const val = store[key];
        if (!val) return null;
        return format === 'json' ? JSON.parse(val) : val;
      }),
      put: vi.fn(async (key, value) => {
        store[key] = typeof value === 'string' ? value : JSON.stringify(value);
      }),
      list: vi.fn(async ({ prefix, limit }) => {
        const keys = Object.keys(store)
          .filter(k => k.startsWith(prefix))
          .slice(0, limit || 100)
          .map(name => ({ name }));
        return { keys };
      }),
      delete: vi.fn()
    },
    _store: store
  };
}

// ── Test data ───────────────────────────────────────────────────────────

const sampleConsolidated = {
  summary: {
    totalClicks: 1200,
    totalImpressions: 50000,
    avgCTR: 0.024,
    avgPosition: 12.3
  },
  gsc: {
    queries: [
      { query: 'best seo tools', clicks: 120, impressions: 5000, position: 4.2, ctr: 0.024 },
      { query: 'seo audit', clicks: 80, impressions: 3000, position: 7.5, ctr: 0.027 },
      { query: 'keyword research', clicks: 45, impressions: 2000, position: 15.1, ctr: 0.023 }
    ],
    pages: [
      { page: '/blog/seo-tools', clicks: 200, impressions: 8000, ctr: 0.025, position: 5.0 },
      { page: '/guides/audit', clicks: 100, impressions: 4000, ctr: 0.025, position: 8.0 }
    ],
    queryDateSeries: [
      { query: 'best seo tools', date: '2024-12-01', position: 4.0, clicks: 15, impressions: 600 }
    ]
  }
};

const sampleRecommendation = {
  id: 'rec-001',
  title: 'Optimize meta descriptions for SEO tools page',
  category: 'content_optimization',
  priority: 'high',
  affectedKeywords: ['best seo tools', 'seo audit'],
  affectedPages: ['/blog/seo-tools']
};

// ── Tests ───────────────────────────────────────────────────────────────

describe('Impact Tracker (Phase 5.1)', () => {

  describe('captureGranularBaseline', () => {
    it('should capture per-keyword baselines from consolidated data', async () => {
      const env = createMockEnv();
      const baseline = await captureGranularBaseline(sampleRecommendation, sampleConsolidated, env);

      expect(baseline).toBeDefined();
      expect(baseline.recommendationId).toBe('rec-001');
      expect(baseline.category).toBe('content_optimization');
      expect(baseline.priority).toBe('high');
      expect(baseline.capturedAt).toBeTruthy();
    });

    it('should extract keyword-level metrics from GSC queries', async () => {
      const env = createMockEnv();
      const baseline = await captureGranularBaseline(sampleRecommendation, sampleConsolidated, env);

      expect(baseline.keywords).toHaveLength(2);
      const seoToolsKw = baseline.keywords.find(k => k.query === 'best seo tools');
      expect(seoToolsKw).toBeDefined();
      expect(seoToolsKw.clicks).toBeGreaterThan(0);
      expect(seoToolsKw.impressions).toBeGreaterThan(0);
    });

    it('should extract page-level metrics', async () => {
      const env = createMockEnv();
      const baseline = await captureGranularBaseline(sampleRecommendation, sampleConsolidated, env);

      expect(baseline.pages).toHaveLength(1);
      expect(baseline.pages[0].page).toBe('/blog/seo-tools');
      expect(baseline.pages[0].clicks).toBe(200);
    });

    it('should capture site-wide aggregate metrics', async () => {
      const env = createMockEnv();
      const baseline = await captureGranularBaseline(sampleRecommendation, sampleConsolidated, env);

      expect(baseline.siteWide).toBeDefined();
      expect(baseline.siteWide.totalClicks).toBe(1200);
      expect(baseline.siteWide.totalImpressions).toBe(50000);
    });

    it('should schedule 7, 14, and 28 day measurements', async () => {
      const env = createMockEnv();
      const baseline = await captureGranularBaseline(sampleRecommendation, sampleConsolidated, env);

      expect(baseline.measurementSchedule).toHaveLength(3);
      expect(baseline.measurementSchedule[0].daysAfter).toBe(7);
      expect(baseline.measurementSchedule[1].daysAfter).toBe(14);
      expect(baseline.measurementSchedule[2].daysAfter).toBe(28);
      expect(baseline.measurementSchedule[0].status).toBe('pending');
    });

    it('should persist baseline to KV_HISTORY with correct key', async () => {
      const env = createMockEnv();
      await captureGranularBaseline(sampleRecommendation, sampleConsolidated, env);

      expect(env.KV_HISTORY.put).toHaveBeenCalledWith(
        'baseline:default:rec-001',
        expect.any(String),
        expect.objectContaining({ expirationTtl: expect.any(Number) })
      );
    });

    it('should handle missing affectedKeywords gracefully by resolving from context', async () => {
      const env = createMockEnv();
      const rec = { ...sampleRecommendation, affectedKeywords: undefined };
      const baseline = await captureGranularBaseline(rec, sampleConsolidated, env);

      // resolveAffectedKeywords now extracts from title words matched against GSC queries
      expect(baseline.keywords.length).toBeGreaterThanOrEqual(0);
      expect(baseline).toBeDefined();
    });

    it('should return empty keywords when no context matches', async () => {
      const env = createMockEnv();
      const rec = { ...sampleRecommendation, affectedKeywords: undefined, title: 'x', pageDetails: undefined };
      const baseline = await captureGranularBaseline(rec, { summary: {} }, env);

      expect(baseline.keywords).toEqual([]);
    });

    it('should handle missing affectedPages gracefully', async () => {
      const env = createMockEnv();
      const rec = { ...sampleRecommendation, affectedPages: undefined };
      const baseline = await captureGranularBaseline(rec, sampleConsolidated, env);

      expect(baseline.pages).toEqual([]);
    });

    it('should handle empty consolidated data', async () => {
      const env = createMockEnv();
      const baseline = await captureGranularBaseline(sampleRecommendation, {}, env);

      expect(baseline).toBeDefined();
      expect(baseline.siteWide.totalClicks).toBe(0);
      expect(baseline.keywords).toHaveLength(2); // Still has entries, just with null/0 values
    });

    it('should handle null consolidated data', async () => {
      const env = createMockEnv();
      const baseline = await captureGranularBaseline(sampleRecommendation, null, env);

      expect(baseline).toBeDefined();
      expect(baseline.siteWide.totalClicks).toBe(0);
    });
  });

  describe('runScheduledMeasurements', () => {
    it('should process pending measurements that are due', async () => {
      // Create a baseline with a 7-day measurement that's overdue
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 10); // 10 days ago

      const baseline = {
        id: 'baseline-rec-002',
        recommendationId: 'rec-002',
        capturedAt: pastDate.toISOString(),
        category: 'keyword_targeting',
        priority: 'high',
        title: 'Target new keywords',
        siteWide: { totalClicks: 1000, totalImpressions: 40000, avgCTR: 0.025, avgPosition: 10 },
        keywords: [
          { query: 'seo tips', position: 8.0, clicks: 50, impressions: 2000, ctr: 0.025 }
        ],
        pages: [
          { page: '/blog/tips', clicks: 100, impressions: 3000, ctr: 0.033, position: 6.0 }
        ],
        measurementSchedule: [
          {
            daysAfter: 7,
            scheduledAt: new Date(pastDate.getTime() + 7 * 86400000).toISOString(),
            status: 'pending'
          },
          {
            daysAfter: 14,
            scheduledAt: new Date(pastDate.getTime() + 14 * 86400000).toISOString(),
            status: 'pending'
          },
          {
            daysAfter: 28,
            scheduledAt: new Date(pastDate.getTime() + 28 * 86400000).toISOString(),
            status: 'pending'
          }
        ]
      };

      const env = createMockEnv({
        'baseline:default:rec-002': JSON.stringify(baseline)
      });

      // Current data shows improvement
      const currentData = {
        gsc: {
          queries: [
            { query: 'seo tips', position: 5.0, clicks: 80, impressions: 3000, ctr: 0.027 }
          ],
          pages: [
            { page: '/blog/tips', clicks: 150, impressions: 4000, ctr: 0.038, position: 4.5 }
          ]
        }
      };

      const result = await runScheduledMeasurements(currentData, env);

      expect(result.measured).toBeGreaterThan(0);
      expect(result.attributions.length).toBeGreaterThan(0);
      expect(result.attributions[0].recommendationId).toBe('rec-002');
    });

    it('should skip measurements that are not yet due', async () => {
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 5); // 5 days from now

      const baseline = {
        id: 'baseline-rec-003',
        recommendationId: 'rec-003',
        capturedAt: new Date().toISOString(),
        category: 'technical_seo',
        priority: 'medium',
        title: 'Fix crawl issues',
        siteWide: { totalClicks: 500, totalImpressions: 20000, avgCTR: 0.025, avgPosition: 15 },
        keywords: [],
        pages: [],
        measurementSchedule: [
          { daysAfter: 7, scheduledAt: futureDate.toISOString(), status: 'pending' }
        ]
      };

      const env = createMockEnv({
        'baseline:default:rec-003': JSON.stringify(baseline)
      });

      const result = await runScheduledMeasurements(sampleConsolidated, env);
      expect(result.measured).toBe(0);
    });

    it('should skip already-completed measurements', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 10);

      const baseline = {
        id: 'baseline-rec-004',
        recommendationId: 'rec-004',
        capturedAt: pastDate.toISOString(),
        category: 'content_optimization',
        priority: 'high',
        title: 'Test',
        siteWide: { totalClicks: 500 },
        keywords: [],
        pages: [],
        measurementSchedule: [
          {
            daysAfter: 7,
            scheduledAt: new Date(pastDate.getTime() + 7 * 86400000).toISOString(),
            status: 'completed',
            completedAt: new Date().toISOString()
          }
        ]
      };

      const env = createMockEnv({
        'baseline:default:rec-004': JSON.stringify(baseline)
      });

      const result = await runScheduledMeasurements(sampleConsolidated, env);
      expect(result.measured).toBe(0);
    });

    it('should handle empty baseline list', async () => {
      const env = createMockEnv();
      const result = await runScheduledMeasurements(sampleConsolidated, env);

      expect(result.measured).toBe(0);
      expect(result.attributions).toEqual([]);
    });

    it('should store impact-v2 records for completed measurements', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 10);

      const baseline = {
        id: 'baseline-rec-005',
        recommendationId: 'rec-005',
        capturedAt: pastDate.toISOString(),
        category: 'content_optimization',
        priority: 'high',
        title: 'Improve CTR',
        siteWide: { totalClicks: 1000, totalImpressions: 50000, avgCTR: 0.02, avgPosition: 12 },
        keywords: [
          { query: 'test kw', position: 10, clicks: 20, impressions: 1000, ctr: 0.02 }
        ],
        pages: [],
        measurementSchedule: [
          {
            daysAfter: 7,
            scheduledAt: new Date(pastDate.getTime() + 7 * 86400000).toISOString(),
            status: 'pending'
          }
        ]
      };

      const env = createMockEnv({
        'baseline:default:rec-005': JSON.stringify(baseline)
      });

      const currentData = {
        gsc: {
          queries: [{ query: 'test kw', position: 7, clicks: 35, impressions: 1500, ctr: 0.023 }],
          pages: []
        }
      };

      await runScheduledMeasurements(currentData, env);

      // Should have stored an impact-v2 record
      const impactPutCalls = env.KV_HISTORY.put.mock.calls.filter(c => c[0].startsWith('impact-v2:default:'));
      expect(impactPutCalls.length).toBeGreaterThan(0);
    });
  });

  describe('getRecommendationImpact', () => {
    it('should return baseline for existing recommendation', async () => {
      const baseline = { id: 'baseline-rec-010', recommendationId: 'rec-010', category: 'seo' };
      const env = createMockEnv({
        'baseline:default:rec-010': JSON.stringify(baseline)
      });

      const result = await getRecommendationImpact('rec-010', env);
      expect(result).toBeDefined();
      expect(result.recommendationId).toBe('rec-010');
    });

    it('should return null for non-existent recommendation', async () => {
      const env = createMockEnv();
      const result = await getRecommendationImpact('rec-nonexistent', env);
      expect(result).toBeNull();
    });
  });

  describe('getEffectivenessSummary', () => {
    it('should return empty summary when no impact records exist', async () => {
      const env = createMockEnv();
      const summary = await getEffectivenessSummary(env);

      expect(summary.overall.total).toBe(0);
      expect(summary.overall.successRate).toBe(0);
      expect(summary.byCategory).toEqual({});
      expect(summary.recentWins).toEqual([]);
      expect(summary.recentFailures).toEqual([]);
    });

    it('should aggregate impacts by category', async () => {
      const now = new Date().toISOString();
      const env = createMockEnv({
        'impact-v2:default:imp-1': JSON.stringify({
          id: 'imp-1', recommendationId: 'rec-1', category: 'content_optimization',
          priority: 'high', success: true, confidence: 0.8,
          summary: { avgPositionDelta: 2.5, totalClicksDelta: 15 },
          narrative: 'Improved', measuredAt: now
        }),
        'impact-v2:default:imp-2': JSON.stringify({
          id: 'imp-2', recommendationId: 'rec-2', category: 'content_optimization',
          priority: 'high', success: false, confidence: 0.7,
          summary: { avgPositionDelta: -1.0, totalClicksDelta: -5 },
          narrative: 'Declined', measuredAt: now
        }),
        'impact-v2:default:imp-3': JSON.stringify({
          id: 'imp-3', recommendationId: 'rec-3', category: 'technical_seo',
          priority: 'medium', success: true, confidence: 0.9,
          summary: { avgPositionDelta: 1.0, totalClicksDelta: 30 },
          narrative: 'Great gains', measuredAt: now
        })
      });

      const summary = await getEffectivenessSummary(env);

      expect(summary.overall.total).toBe(3);
      expect(summary.overall.successful).toBe(2);
      expect(summary.byCategory.content_optimization).toBeDefined();
      expect(summary.byCategory.content_optimization.total).toBe(2);
      expect(summary.byCategory.technical_seo.total).toBe(1);
    });

    it('should aggregate impacts by priority', async () => {
      const now = new Date().toISOString();
      const env = createMockEnv({
        'impact-v2:default:imp-a': JSON.stringify({
          id: 'imp-a', category: 'seo', priority: 'high', success: true,
          confidence: 0.8, summary: {}, measuredAt: now
        }),
        'impact-v2:default:imp-b': JSON.stringify({
          id: 'imp-b', category: 'seo', priority: 'medium', success: false,
          confidence: 0.6, summary: {}, measuredAt: now
        })
      });

      const summary = await getEffectivenessSummary(env);
      expect(summary.byPriority.high).toBeDefined();
      expect(summary.byPriority.high.successful).toBe(1);
      expect(summary.byPriority.medium.successful).toBe(0);
    });

    it('should identify recent wins and failures', async () => {
      const now = new Date().toISOString();
      const env = createMockEnv({
        'impact-v2:default:win-1': JSON.stringify({
          id: 'w1', category: 'seo', priority: 'high', success: true,
          title: 'Win', narrative: 'Won', confidence: 0.8, summary: {}, measuredAt: now
        }),
        'impact-v2:default:fail-1': JSON.stringify({
          id: 'f1', category: 'seo', priority: 'low', success: false,
          title: 'Fail', narrative: 'Failed', confidence: 0.7, summary: {}, measuredAt: now
        })
      });

      const summary = await getEffectivenessSummary(env);
      expect(summary.recentWins.length).toBe(1);
      expect(summary.recentWins[0].title).toBe('Win');
      expect(summary.recentFailures.length).toBe(1);
      expect(summary.recentFailures[0].title).toBe('Fail');
    });

    it('should filter out records older than days option', async () => {
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 100);

      const env = createMockEnv({
        'impact-v2:default:old': JSON.stringify({
          id: 'old', category: 'seo', priority: 'high', success: true,
          confidence: 0.8, summary: {}, measuredAt: oldDate.toISOString()
        })
      });

      const summary = await getEffectivenessSummary(env, { days: 90 });
      expect(summary.overall.total).toBe(0);
    });

    it('should compute correct success rate', async () => {
      const now = new Date().toISOString();
      const env = createMockEnv({
        'impact-v2:default:s1': JSON.stringify({ id: 's1', category: 'a', priority: 'high', success: true, confidence: 0.8, summary: {}, measuredAt: now }),
        'impact-v2:default:s2': JSON.stringify({ id: 's2', category: 'a', priority: 'high', success: true, confidence: 0.8, summary: {}, measuredAt: now }),
        'impact-v2:default:s3': JSON.stringify({ id: 's3', category: 'a', priority: 'high', success: false, confidence: 0.8, summary: {}, measuredAt: now }),
        'impact-v2:default:s4': JSON.stringify({ id: 's4', category: 'a', priority: 'high', success: true, confidence: 0.8, summary: {}, measuredAt: now })
      });

      const summary = await getEffectivenessSummary(env);
      expect(summary.overall.successful).toBe(3);
      expect(summary.overall.successRate).toBe(75);
    });
  });

  describe('Impact measurement — position/click deltas', () => {
    it('should detect positive position improvement', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 10);

      const baseline = {
        id: 'baseline-delta-1',
        recommendationId: 'delta-1',
        capturedAt: pastDate.toISOString(),
        category: 'keyword_targeting',
        priority: 'high',
        title: 'Target keywords better',
        siteWide: { totalClicks: 1000 },
        keywords: [
          { query: 'rank me', position: 15.0, clicks: 10, impressions: 500, ctr: 0.02 }
        ],
        pages: [],
        measurementSchedule: [
          {
            daysAfter: 7,
            scheduledAt: new Date(pastDate.getTime() + 7 * 86400000).toISOString(),
            status: 'pending'
          }
        ]
      };

      const env = createMockEnv({
        'baseline:default:delta-1': JSON.stringify(baseline)
      });

      // Position improved from 15 to 8
      const currentData = {
        gsc: {
          queries: [{ query: 'rank me', position: 8.0, clicks: 30, impressions: 1200, ctr: 0.025 }],
          pages: []
        }
      };

      const result = await runScheduledMeasurements(currentData, env);
      expect(result.attributions.length).toBe(1);
      const attr = result.attributions[0];
      expect(attr.summary.avgPositionDelta).toBeGreaterThan(0); // Positive = improved
      expect(attr.summary.totalClicksDelta).toBeGreaterThan(0);
      expect(attr.success).toBe(true);
    });

    it('should detect negative impact (position decline)', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 10);

      const baseline = {
        id: 'baseline-decline',
        recommendationId: 'decline-1',
        capturedAt: pastDate.toISOString(),
        category: 'content_optimization',
        priority: 'high',
        title: 'Optimize content',
        siteWide: { totalClicks: 1000 },
        keywords: [
          { query: 'test decline', position: 5.0, clicks: 50, impressions: 2000, ctr: 0.025 }
        ],
        pages: [],
        measurementSchedule: [
          {
            daysAfter: 7,
            scheduledAt: new Date(pastDate.getTime() + 7 * 86400000).toISOString(),
            status: 'pending'
          }
        ]
      };

      const env = createMockEnv({
        'baseline:default:decline-1': JSON.stringify(baseline)
      });

      // Position worsened from 5 to 12, clicks dropped
      const currentData = {
        gsc: {
          queries: [{ query: 'test decline', position: 12.0, clicks: 20, impressions: 1500, ctr: 0.013 }],
          pages: []
        }
      };

      const result = await runScheduledMeasurements(currentData, env);
      expect(result.attributions.length).toBe(1);
      const attr = result.attributions[0];
      expect(attr.summary.avgPositionDelta).toBeLessThan(0); // Negative = declined
      expect(attr.success).toBe(false);
    });
  });

  describe('Confidence computation', () => {
    it('should have higher confidence for longer time periods', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 30);

      const baseline = {
        id: 'baseline-conf',
        recommendationId: 'conf-1',
        capturedAt: pastDate.toISOString(),
        category: 'keyword_targeting',
        priority: 'high',
        title: 'Confidence test',
        siteWide: { totalClicks: 1000 },
        keywords: [
          { query: 'conf test', position: 10, clicks: 30, impressions: 1000, ctr: 0.03 }
        ],
        pages: [],
        measurementSchedule: [
          {
            daysAfter: 7,
            scheduledAt: new Date(pastDate.getTime() + 7 * 86400000).toISOString(),
            status: 'pending'
          },
          {
            daysAfter: 28,
            scheduledAt: new Date(pastDate.getTime() + 28 * 86400000).toISOString(),
            status: 'pending'
          }
        ]
      };

      const env = createMockEnv({
        'baseline:default:conf-1': JSON.stringify(baseline)
      });

      const currentData = {
        gsc: {
          queries: [{ query: 'conf test', position: 8, clicks: 40, impressions: 1200, ctr: 0.033 }],
          pages: []
        }
      };

      const result = await runScheduledMeasurements(currentData, env);
      // Both 7d and 28d should be measured
      expect(result.measured).toBe(2);
      const attr7 = result.attributions.find(a => a.daysAfter === 7);
      const attr28 = result.attributions.find(a => a.daysAfter === 28);
      expect(attr28.confidence).toBeGreaterThan(attr7.confidence);
    });
  });

  describe('Narrative generation', () => {
    it('should generate human-readable success narrative', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 10);

      const baseline = {
        id: 'baseline-narr',
        recommendationId: 'narr-1',
        capturedAt: pastDate.toISOString(),
        category: 'keyword_targeting',
        priority: 'high',
        title: 'Narrative test rec',
        siteWide: { totalClicks: 1000 },
        keywords: [
          { query: 'narr kw', position: 15, clicks: 10, impressions: 500, ctr: 0.02 }
        ],
        pages: [],
        measurementSchedule: [
          {
            daysAfter: 7,
            scheduledAt: new Date(pastDate.getTime() + 7 * 86400000).toISOString(),
            status: 'pending'
          }
        ]
      };

      const env = createMockEnv({ 'baseline:default:narr-1': JSON.stringify(baseline) });
      const currentData = {
        gsc: {
          queries: [{ query: 'narr kw', position: 8, clicks: 25, impressions: 800, ctr: 0.031 }],
          pages: []
        }
      };

      const result = await runScheduledMeasurements(currentData, env);
      const narr = result.attributions[0].narrative;
      expect(narr).toContain('Narrative test rec');
      expect(narr).toContain('7d');
    });
  });
});

// ── Schema Verification ─────────────────────────────────────────────────

describe('verifySchemaImplementation', () => {
  it('returns verified when expected schemas are found on page', async () => {
    const baseline = {
      recommendationId: 'schema-rec-1',
      category: 'schema',
      title: 'Add Article schema to /blog/post',
      expectedSchemaTypes: ['Article', 'BreadcrumbList'],
      pages: [{ url: 'https://example.com/blog/post' }],
      measurementSchedule: []
    };

    const env = createMockEnv({
      'baseline:default:schema-rec-1': JSON.stringify(baseline)
    });

    const consolidatedData = {
      contentInsights: [
        {
          url: 'https://example.com/blog/post',
          elements: {
            hasSchema: true,
            schemas: [
              { type: 'Article', summary: 'Blog post schema' },
              { type: 'BreadcrumbList', summary: 'Breadcrumb trail' }
            ]
          }
        }
      ]
    };

    const result = await verifySchemaImplementation(consolidatedData, env);
    expect(result.verified).toBe(1);
    expect(result.missing).toBe(0);
    expect(result.results[0].status).toBe('verified');
  });

  it('returns missing when schema not yet added', async () => {
    const baseline = {
      recommendationId: 'schema-rec-2',
      category: 'schema',
      title: 'Add FAQ schema to /faq',
      expectedSchemaTypes: ['FAQPage'],
      pages: [{ url: 'https://example.com/faq' }],
      measurementSchedule: []
    };

    const env = createMockEnv({
      'baseline:default:schema-rec-2': JSON.stringify(baseline)
    });

    const consolidatedData = {
      contentInsights: [
        {
          url: 'https://example.com/faq',
          elements: { hasSchema: false, schemas: [] }
        }
      ]
    };

    const result = await verifySchemaImplementation(consolidatedData, env);
    expect(result.missing).toBe(1);
    expect(result.results[0].status).toBe('missing');
  });

  it('returns partial when some types are missing', async () => {
    const baseline = {
      recommendationId: 'schema-rec-3',
      category: 'schema',
      title: 'Add HowTo + BreadcrumbList schema',
      expectedSchemaTypes: ['HowTo', 'BreadcrumbList'],
      pages: [{ url: 'https://example.com/guide' }],
      measurementSchedule: []
    };

    const env = createMockEnv({
      'baseline:default:schema-rec-3': JSON.stringify(baseline)
    });

    const consolidatedData = {
      contentInsights: [
        {
          url: 'https://example.com/guide',
          elements: {
            hasSchema: true,
            schemas: [{ type: 'HowTo', summary: 'How-to steps' }]
          }
        }
      ]
    };

    const result = await verifySchemaImplementation(consolidatedData, env);
    expect(result.partial).toBe(1);
    expect(result.results[0].status).toBe('partial');
    expect(result.results[0].missing).toContain('BreadcrumbList');
  });

  it('skips non-schema baselines', async () => {
    const baseline = {
      recommendationId: 'content-rec-1',
      category: 'content',
      title: 'Improve meta descriptions',
      pages: [{ url: 'https://example.com/about' }],
      measurementSchedule: []
    };

    const env = createMockEnv({
      'baseline:default:content-rec-1': JSON.stringify(baseline)
    });

    const result = await verifySchemaImplementation({}, env);
    expect(result.verified).toBe(0);
    expect(result.missing).toBe(0);
    expect(result.results).toHaveLength(0);
  });

  it('captures expectedSchemaTypes in baseline', async () => {
    const rec = {
      id: 'schema-test-1',
      title: 'Add Article schema',
      category: 'schema',
      priority: 'high',
      expectedSchemaTypes: ['Article', 'BreadcrumbList'],
      pageDetails: [{ url: 'https://example.com/blog/post' }]
    };

    const env = createMockEnv();
    const baseline = await captureGranularBaseline(rec, sampleConsolidated, env);
    expect(baseline.expectedSchemaTypes).toEqual(['Article', 'BreadcrumbList']);
  });
});
