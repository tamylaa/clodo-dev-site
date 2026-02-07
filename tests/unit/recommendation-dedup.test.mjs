import { describe, it, expect } from 'vitest';
import { deduplicateRecommendations } from '../../src/ai/recommendation-dedup.mjs';

// ── Helpers ────────────────────────────────────────────────────────────

function makeRec(overrides = {}) {
  return {
    id: 'rec-new-1',
    priority: 'medium',
    category: 'content_optimization',
    title: 'Optimize title tag',
    description: 'Improve title for better CTR',
    affectedPages: ['/tools'],
    affectedKeywords: ['seo tools'],
    specificChange: "Change title to 'Best SEO Tools'",
    evidence: 'Low CTR at position 3',
    ...overrides
  };
}

function makeBatch(recs, overrides = {}) {
  return {
    id: `batch-${Date.now()}`,
    createdAt: new Date().toISOString(),
    recommendations: recs,
    ...overrides
  };
}

// ── Tests ──────────────────────────────────────────────────────────────

describe('Recommendation Deduplication', () => {

  describe('Basic dedup', () => {
    it('should keep all recommendations when no history', () => {
      const recs = [makeRec(), makeRec({ id: 'rec-2', affectedKeywords: ['keyword research'], affectedPages: ['/blog'] })];
      const result = deduplicateRecommendations(recs, []);

      expect(result.stats.total).toBe(2);
      expect(result.stats.kept).toBe(2);
      expect(result.stats.skipped).toBe(0);
      expect(result.stats.escalated).toBe(0);
    });

    it('should return empty for null input', () => {
      const result = deduplicateRecommendations(null, []);
      expect(result.recommendations).toHaveLength(0);
      expect(result.stats.total).toBe(0);
    });

    it('should return empty for empty array', () => {
      const result = deduplicateRecommendations([], []);
      expect(result.recommendations).toHaveLength(0);
    });
  });

  describe('Skip completed recommendations', () => {
    it('should skip recommendations that were already completed', () => {
      const newRecs = [makeRec()];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'completed' })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.stats.skipped).toBe(1);
      expect(result.stats.kept).toBe(0);
      expect(result.recommendations).toHaveLength(0);
    });

    it('should skip recommendations that were acted on', () => {
      const newRecs = [makeRec()];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'acted' })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.stats.skipped).toBe(1);
      expect(result.recommendations).toHaveLength(0);
    });

    it('should NOT skip if prior was only generated (not acted)', () => {
      const newRecs = [makeRec()];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'generated' })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.stats.skipped).toBe(0);
      // Should be escalated instead
      expect(result.stats.escalated).toBe(1);
    });
  });

  describe('Escalation', () => {
    it('should escalate priority when previously recommended but not acted on', () => {
      const newRecs = [makeRec({ priority: 'medium' })];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'generated', priority: 'medium' })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.recommendations[0].priority).toBe('high');
      expect(result.recommendations[0].escalated).toBe(true);
      expect(result.recommendations[0].escalationReason).toContain('Previously recommended');
    });

    it('should escalate from high to critical', () => {
      const newRecs = [makeRec({ priority: 'high' })];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'viewed', priority: 'high' })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.recommendations[0].priority).toBe('critical');
    });

    it('should not escalate beyond critical', () => {
      const newRecs = [makeRec({ priority: 'critical' })];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'generated', priority: 'critical' })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.recommendations[0].priority).toBe('critical');
    });

    it('should track times recommended count', () => {
      const newRecs = [makeRec()];
      const priorBatches = [
        makeBatch([makeRec({ status: 'generated' })]),
        makeBatch([makeRec({ status: 'generated' })])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.recommendations[0].timesRecommended).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Merge overlapping', () => {
    it('should merge recommendations with same category and primary page', () => {
      const newRecs = [
        makeRec({ id: 'r1', affectedKeywords: ['seo tools'], affectedPages: ['/tools'], evidence: 'Evidence A' }),
        makeRec({ id: 'r2', affectedKeywords: ['best seo tools'], affectedPages: ['/tools'], evidence: 'Evidence B' })
      ];

      const result = deduplicateRecommendations(newRecs, []);
      expect(result.stats.merged).toBeGreaterThan(0);
      // Should be merged into one recommendation
      expect(result.recommendations).toHaveLength(1);
      // Merged rec should have keywords from both
      expect(result.recommendations[0].affectedKeywords).toContain('seo tools');
      expect(result.recommendations[0].affectedKeywords).toContain('best seo tools');
      // Evidence should be combined
      expect(result.recommendations[0].evidence).toContain('Evidence A');
      expect(result.recommendations[0].evidence).toContain('Evidence B');
      expect(result.recommendations[0].mergedCount).toBe(2);
    });

    it('should NOT merge recommendations with different categories', () => {
      const newRecs = [
        makeRec({ id: 'r1', category: 'content_optimization', affectedPages: ['/tools'] }),
        makeRec({ id: 'r2', category: 'technical_seo', affectedPages: ['/tools'] })
      ];

      const result = deduplicateRecommendations(newRecs, []);
      expect(result.recommendations).toHaveLength(2);
      expect(result.stats.merged).toBe(0);
    });

    it('should NOT merge recommendations with different primary pages', () => {
      const newRecs = [
        makeRec({ id: 'r1', affectedPages: ['/tools'] }),
        makeRec({ id: 'r2', affectedPages: ['/blog'] })
      ];

      const result = deduplicateRecommendations(newRecs, []);
      expect(result.recommendations).toHaveLength(2);
      expect(result.stats.merged).toBe(0);
    });

    it('should keep highest priority when merging', () => {
      const newRecs = [
        makeRec({ id: 'r1', priority: 'low', affectedPages: ['/tools'] }),
        makeRec({ id: 'r2', priority: 'high', affectedPages: ['/tools'] })
      ];

      const result = deduplicateRecommendations(newRecs, []);
      expect(result.recommendations).toHaveLength(1);
      expect(result.recommendations[0].priority).toBe('high');
    });
  });

  describe('Key generation', () => {
    it('should match recs with same category, pages, and keywords', () => {
      const newRecs = [makeRec({ affectedPages: ['/tools'], affectedKeywords: ['seo tools'] })];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'completed', affectedPages: ['/tools'], affectedKeywords: ['seo tools'] })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.stats.skipped).toBe(1);
    });

    it('should NOT match recs with different keywords', () => {
      const newRecs = [makeRec({ affectedKeywords: ['different keyword'] })];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'completed', affectedKeywords: ['seo tools'] })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.stats.skipped).toBe(0);
      expect(result.stats.kept).toBe(1);
    });

    it('should fall back to title-based key when no pages or keywords', () => {
      const newRecs = [makeRec({ affectedPages: [], affectedKeywords: [], title: 'Generic advice' })];
      const priorBatches = [
        makeBatch([
          makeRec({ status: 'completed', affectedPages: [], affectedKeywords: [], title: 'Generic advice' })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);
      expect(result.stats.skipped).toBe(1);
    });
  });

  describe('Combined workflow', () => {
    it('should handle mixed skip, escalate, merge, and keep in one batch', () => {
      const newRecs = [
        // This one was completed → skip
        makeRec({ id: 'r1', affectedKeywords: ['completed keyword'], affectedPages: ['/done'] }),
        // This one was seen but not acted → escalate
        makeRec({ id: 'r2', priority: 'low', affectedKeywords: ['ignored keyword'], affectedPages: ['/ignored'] }),
        // These two share page+category → merge
        makeRec({ id: 'r3', affectedKeywords: ['kw-a'], affectedPages: ['/new-page'] }),
        makeRec({ id: 'r4', affectedKeywords: ['kw-b'], affectedPages: ['/new-page'] }),
        // Brand new → keep
        makeRec({ id: 'r5', category: 'technical_seo', affectedKeywords: ['brand new'], affectedPages: ['/unique'] })
      ];

      const priorBatches = [
        makeBatch([
          makeRec({ status: 'completed', affectedKeywords: ['completed keyword'], affectedPages: ['/done'] }),
          makeRec({ status: 'generated', affectedKeywords: ['ignored keyword'], affectedPages: ['/ignored'] })
        ])
      ];

      const result = deduplicateRecommendations(newRecs, priorBatches);

      expect(result.stats.total).toBe(5);
      expect(result.stats.skipped).toBe(1);    // r1 completed
      expect(result.stats.escalated).toBe(1);   // r2 escalated
      // r3 + r4 merged into 1, r2 (escalated) + r5 (new) + merged = 3 kept
      // merge count = 1 (two became one = 1 merge)
      expect(result.stats.merged).toBe(1);
      expect(result.stats.kept).toBe(3);

      // Verify escalated rec
      const escalatedRec = result.recommendations.find(r => r.affectedKeywords.includes('ignored keyword'));
      expect(escalatedRec).toBeDefined();
      expect(escalatedRec.priority).toBe('medium'); // escalated from low

      // Verify merged rec has both keywords
      const mergedRec = result.recommendations.find(r =>
        r.affectedKeywords.includes('kw-a') && r.affectedKeywords.includes('kw-b')
      );
      expect(mergedRec).toBeDefined();
    });
  });
});
