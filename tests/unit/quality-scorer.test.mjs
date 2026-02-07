import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  computeQualityScores,
  storeLearningMemory,
  loadLearningMemory
} from '../../src/feedback/quality-scorer.mjs';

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
    KV_ANALYTICS: {
      get: vi.fn(async (key, format) => {
        const val = store[key];
        if (!val) return null;
        return format === 'json' ? JSON.parse(val) : val;
      }),
      put: vi.fn(async (key, value) => {
        store[key] = typeof value === 'string' ? value : JSON.stringify(value);
      }),
      delete: vi.fn()
    },
    _store: store
  };
}

// ── Test data ───────────────────────────────────────────────────────────

const now = new Date().toISOString();
const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString();

function makeBatch(id, recs) {
  return {
    id,
    createdAt: tenDaysAgo,
    status: 'active',
    recommendations: recs
  };
}

function makeImpact(id, recId, category, priority, success, summary = {}) {
  return {
    id,
    recommendationId: recId,
    category,
    priority,
    success,
    confidence: 0.8,
    daysAfter: 7,
    summary: { avgPositionDelta: 0, totalClicksDelta: 0, ...summary },
    narrative: success ? 'Improved' : 'Declined',
    measuredAt: now
  };
}

// ── Tests ───────────────────────────────────────────────────────────────

describe('Quality Scorer (Phase 5.2)', () => {

  describe('computeQualityScores', () => {
    it('should return structure with all expected fields', async () => {
      const env = createMockEnv();
      const result = await computeQualityScores(env);

      expect(result).toHaveProperty('computedAt');
      expect(result).toHaveProperty('periodDays');
      expect(result).toHaveProperty('lifecycle');
      expect(result).toHaveProperty('effectiveness');
      expect(result).toHaveProperty('calibration');
      expect(result).toHaveProperty('learningMemory');
    });

    it('should return empty lifecycle stats when no batches exist', async () => {
      const env = createMockEnv();
      const result = await computeQualityScores(env);

      expect(result.lifecycle.totalRecommendations).toBe(0);
      expect(result.lifecycle.viewRate).toBe(0);
      expect(result.lifecycle.actionRate).toBe(0);
    });
  });

  describe('Lifecycle stats', () => {
    it('should compute view/action/completion rates', async () => {
      const batch = makeBatch('batch-1', [
        { id: 'r1', category: 'seo', priority: 'high', status: 'completed', viewedAt: twoDaysAgo, actedAt: twoDaysAgo, completedAt: now, generatedAt: tenDaysAgo },
        { id: 'r2', category: 'seo', priority: 'medium', status: 'viewed', viewedAt: twoDaysAgo, generatedAt: tenDaysAgo },
        { id: 'r3', category: 'seo', priority: 'low', status: 'generated', generatedAt: tenDaysAgo },
        { id: 'r4', category: 'seo', priority: 'low', status: 'dismissed', generatedAt: tenDaysAgo }
      ]);

      const env = createMockEnv({
        'recommendations:batch-1': JSON.stringify(batch)
      });

      const result = await computeQualityScores(env);
      const lc = result.lifecycle;

      expect(lc.totalRecommendations).toBe(4);
      // r1 is completed (counted as viewed + acted + completed)
      // r2 is viewed
      // r3 is generated (ignored)
      // r4 is dismissed
      expect(lc.completed).toBe(1);
      expect(lc.dismissed).toBe(1);
      expect(lc.completionRate).toBeGreaterThan(0);
      expect(lc.dismissRate).toBeGreaterThan(0);
    });

    it('should compute average time to action', async () => {
      const gen = new Date(Date.now() - 5 * 86400000).toISOString();
      const act = new Date(Date.now() - 2 * 86400000).toISOString();

      const batch = makeBatch('batch-toa', [
        { id: 'toa-1', category: 'seo', priority: 'high', status: 'acted', generatedAt: gen, actedAt: act }
      ]);

      const env = createMockEnv({
        'recommendations:batch-toa': JSON.stringify(batch)
      });

      const result = await computeQualityScores(env);
      expect(result.lifecycle.avgTimeToAction).toBeCloseTo(3, 0); // ~3 days
    });

    it('should handle batch with all recommendations dismissed', async () => {
      const batch = makeBatch('batch-dismissed', [
        { id: 'd1', category: 'seo', priority: 'high', status: 'dismissed' },
        { id: 'd2', category: 'seo', priority: 'medium', status: 'dismissed' }
      ]);

      const env = createMockEnv({
        'recommendations:batch-dismissed': JSON.stringify(batch)
      });

      const result = await computeQualityScores(env);
      expect(result.lifecycle.dismissed).toBe(2);
      expect(result.lifecycle.dismissRate).toBe(100);
    });
  });

  describe('Effectiveness stats', () => {
    it('should compute per-category effectiveness when impacts exist', async () => {
      const batch = makeBatch('batch-eff', [
        { id: 'eff-1', category: 'content_optimization', priority: 'high', status: 'completed', actedAt: twoDaysAgo, completedAt: now },
        { id: 'eff-2', category: 'content_optimization', priority: 'high', status: 'completed', actedAt: twoDaysAgo, completedAt: now },
        { id: 'eff-3', category: 'technical_seo', priority: 'medium', status: 'completed', actedAt: twoDaysAgo, completedAt: now }
      ]);

      const env = createMockEnv({
        'recommendations:batch-eff': JSON.stringify(batch),
        'impact-v2:imp-eff-1': JSON.stringify(makeImpact('imp-eff-1', 'eff-1', 'content_optimization', 'high', true, { avgPositionDelta: 3.0, totalClicksDelta: 20 })),
        'impact-v2:imp-eff-2': JSON.stringify(makeImpact('imp-eff-2', 'eff-2', 'content_optimization', 'high', false, { avgPositionDelta: -1.0, totalClicksDelta: -5 })),
        'impact-v2:imp-eff-3': JSON.stringify(makeImpact('imp-eff-3', 'eff-3', 'technical_seo', 'medium', true, { avgPositionDelta: 1.5, totalClicksDelta: 10 }))
      });

      const result = await computeQualityScores(env);
      const eff = result.effectiveness;

      expect(eff.content_optimization).toBeDefined();
      expect(eff.content_optimization.total).toBe(2);
      expect(eff.content_optimization.measured).toBe(2);
      expect(eff.content_optimization.successful).toBe(1);
      expect(eff.content_optimization.successRate).toBe(50);

      expect(eff.technical_seo).toBeDefined();
      expect(eff.technical_seo.total).toBe(1);
      expect(eff.technical_seo.successful).toBe(1);
      expect(eff.technical_seo.successRate).toBe(100);
    });

    it('should compute average position and clicks gains by category', async () => {
      const batch = makeBatch('batch-gains', [
        { id: 'g1', category: 'keyword_targeting', priority: 'high', status: 'completed', actedAt: twoDaysAgo, completedAt: now }
      ]);

      const env = createMockEnv({
        'recommendations:batch-gains': JSON.stringify(batch),
        'impact-v2:imp-g1': JSON.stringify(makeImpact('imp-g1', 'g1', 'keyword_targeting', 'high', true, { avgPositionDelta: 5.0, totalClicksDelta: 50 }))
      });

      const result = await computeQualityScores(env);
      expect(result.effectiveness.keyword_targeting.avgPositionGain).toBe(5);
      expect(result.effectiveness.keyword_targeting.avgClicksGain).toBe(50);
    });
  });

  describe('Priority calibration', () => {
    it('should assess priority calibration correctly', async () => {
      const batch = makeBatch('batch-cal', [
        { id: 'c1', category: 'seo', priority: 'critical', status: 'completed', actedAt: twoDaysAgo },
        { id: 'c2', category: 'seo', priority: 'critical', status: 'completed', actedAt: twoDaysAgo },
        { id: 'c3', category: 'seo', priority: 'high', status: 'completed', actedAt: twoDaysAgo },
        { id: 'c4', category: 'seo', priority: 'high', status: 'completed', actedAt: twoDaysAgo }
      ]);

      const env = createMockEnv({
        'recommendations:batch-cal': JSON.stringify(batch),
        'impact-v2:cal-1': JSON.stringify(makeImpact('cal-1', 'c1', 'seo', 'critical', true)),
        'impact-v2:cal-2': JSON.stringify(makeImpact('cal-2', 'c2', 'seo', 'critical', true)),
        'impact-v2:cal-3': JSON.stringify(makeImpact('cal-3', 'c3', 'seo', 'high', false)),
        'impact-v2:cal-4': JSON.stringify(makeImpact('cal-4', 'c4', 'seo', 'high', true))
      });

      const result = await computeQualityScores(env);
      const cal = result.calibration;

      expect(cal.critical).toBeDefined();
      expect(cal.critical.total).toBe(2);
      expect(cal.critical.successRate).toBe(100);
      expect(cal.critical.calibrated).toBe('well_calibrated');
    });

    it('should detect over-prioritized critical items', async () => {
      const batch = makeBatch('batch-overcal', [
        { id: 'oc1', category: 'seo', priority: 'critical', status: 'completed', actedAt: twoDaysAgo },
        { id: 'oc2', category: 'seo', priority: 'critical', status: 'completed', actedAt: twoDaysAgo }
      ]);

      const env = createMockEnv({
        'recommendations:batch-overcal': JSON.stringify(batch),
        'impact-v2:oc-1': JSON.stringify(makeImpact('oc-1', 'oc1', 'seo', 'critical', false)),
        'impact-v2:oc-2': JSON.stringify(makeImpact('oc-2', 'oc2', 'seo', 'critical', false))
      });

      const result = await computeQualityScores(env);
      expect(result.calibration.critical.successRate).toBe(0);
      expect(result.calibration.critical.calibrated).toBe('over_prioritized');
    });

    it('should report insufficient data when no measurements exist', async () => {
      const env = createMockEnv();
      const result = await computeQualityScores(env);

      for (const pri of ['critical', 'high', 'medium', 'low']) {
        expect(result.calibration[pri].calibrated).toBe('insufficient_data');
      }
    });
  });

  describe('Learning memory', () => {
    it('should build learning memory with ranked categories', async () => {
      const batch = makeBatch('batch-lm', [
        { id: 'lm1', category: 'content_optimization', priority: 'high', status: 'completed', actedAt: twoDaysAgo },
        { id: 'lm2', category: 'content_optimization', priority: 'high', status: 'completed', actedAt: twoDaysAgo },
        { id: 'lm3', category: 'technical_seo', priority: 'medium', status: 'completed', actedAt: twoDaysAgo },
        { id: 'lm4', category: 'technical_seo', priority: 'medium', status: 'completed', actedAt: twoDaysAgo }
      ]);

      const env = createMockEnv({
        'recommendations:batch-lm': JSON.stringify(batch),
        'impact-v2:lm-1': JSON.stringify(makeImpact('lm-1', 'lm1', 'content_optimization', 'high', true, { avgPositionDelta: 3 })),
        'impact-v2:lm-2': JSON.stringify(makeImpact('lm-2', 'lm2', 'content_optimization', 'high', true, { avgPositionDelta: 2 })),
        'impact-v2:lm-3': JSON.stringify(makeImpact('lm-3', 'lm3', 'technical_seo', 'medium', true)),
        'impact-v2:lm-4': JSON.stringify(makeImpact('lm-4', 'lm4', 'technical_seo', 'medium', false))
      });

      const result = await computeQualityScores(env);
      const lm = result.learningMemory;

      expect(lm.version).toBe('1.0');
      expect(lm.totalRecommendationsAnalyzed).toBe(4);
      expect(lm.rankedCategories.length).toBeGreaterThan(0);
      expect(lm.rankedCategories[0].category).toBe('content_optimization');
      expect(lm.rankedCategories[0].successRate).toBe(100);
    });

    it('should generate a top insight', async () => {
      const batch = makeBatch('batch-insight', [
        { id: 'ins1', category: 'content_optimization', priority: 'high', status: 'completed', actedAt: twoDaysAgo },
        { id: 'ins2', category: 'content_optimization', priority: 'high', status: 'completed', actedAt: twoDaysAgo }
      ]);

      const env = createMockEnv({
        'recommendations:batch-insight': JSON.stringify(batch),
        'impact-v2:ins-1': JSON.stringify(makeImpact('ins-1', 'ins1', 'content_optimization', 'high', true)),
        'impact-v2:ins-2': JSON.stringify(makeImpact('ins-2', 'ins2', 'content_optimization', 'high', true))
      });

      const result = await computeQualityScores(env);
      expect(result.learningMemory.topInsight).toBeTruthy();
      expect(typeof result.learningMemory.topInsight).toBe('string');
    });

    it('should include actionability score', async () => {
      const batch = makeBatch('batch-act', [
        { id: 'act1', category: 'seo', priority: 'high', status: 'acted', actedAt: twoDaysAgo, generatedAt: tenDaysAgo },
        { id: 'act2', category: 'seo', priority: 'medium', status: 'generated', generatedAt: tenDaysAgo }
      ]);

      const env = createMockEnv({
        'recommendations:batch-act': JSON.stringify(batch)
      });

      const result = await computeQualityScores(env);
      expect(result.learningMemory.actionabilityScore).toBeDefined();
      expect(result.learningMemory.actionabilityScore).toBe(50); // 1 of 2 acted
    });
  });

  describe('storeLearningMemory', () => {
    it('should persist learning memory to KV_ANALYTICS', async () => {
      const env = createMockEnv();
      const memory = { version: '1.0', rankedCategories: [], topInsight: 'test' };

      await storeLearningMemory(memory, env);

      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        'learning-memory',
        expect.any(String),
        expect.objectContaining({ expirationTtl: expect.any(Number) })
      );
    });

    it('should add storedAt timestamp', async () => {
      const env = createMockEnv();
      const memory = { version: '1.0', rankedCategories: [] };

      await storeLearningMemory(memory, env);

      const storedJson = env.KV_ANALYTICS.put.mock.calls[0][1];
      const stored = JSON.parse(storedJson);
      expect(stored.storedAt).toBeTruthy();
    });
  });

  describe('loadLearningMemory', () => {
    it('should load stored learning memory', async () => {
      const memory = { version: '1.0', rankedCategories: [{ category: 'seo' }] };
      const env = createMockEnv({
        'learning-memory': JSON.stringify(memory)
      });

      const loaded = await loadLearningMemory(env);
      expect(loaded).toBeDefined();
      expect(loaded.version).toBe('1.0');
    });

    it('should return null when no memory stored', async () => {
      const env = createMockEnv();
      const loaded = await loadLearningMemory(env);
      expect(loaded).toBeNull();
    });
  });

  describe('Edge cases', () => {
    it('should handle batches with missing recommendations array', async () => {
      const env = createMockEnv({
        'recommendations:broken': JSON.stringify({ id: 'broken', createdAt: now })
      });

      const result = await computeQualityScores(env);
      expect(result.lifecycle.totalRecommendations).toBe(0);
    });

    it('should handle batches older than cutoff period', async () => {
      const oldDate = new Date(Date.now() - 200 * 86400000).toISOString();
      const batch = {
        id: 'old-batch',
        createdAt: oldDate,
        recommendations: [{ id: 'old-r1', category: 'seo', priority: 'high', status: 'completed' }]
      };

      const env = createMockEnv({
        'recommendations:old-batch': JSON.stringify(batch)
      });

      const result = await computeQualityScores(env, { days: 90 });
      expect(result.lifecycle.totalRecommendations).toBe(0);
    });

    it('should handle KV read errors gracefully', async () => {
      const env = createMockEnv();
      env.KV_HISTORY.list = vi.fn().mockRejectedValue(new Error('KV unavailable'));

      const result = await computeQualityScores(env);
      expect(result.lifecycle.totalRecommendations).toBe(0);
    });
  });
});
