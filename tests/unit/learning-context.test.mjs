import { describe, it, expect } from 'vitest';
import {
  buildHistoricalEffectivenessSection,
  buildAdaptiveSystemRules,
  enrichWithLearningContext,
  enrichWithImprovementPatterns
} from '../../src/feedback/learning-context.mjs';

// ── Test data ───────────────────────────────────────────────────────────

const fullLearningMemory = {
  version: '1.0',
  periodDays: 90,
  totalRecommendationsAnalyzed: 45,
  actionabilityScore: 62.5,
  overallSuccessRate: 71.4,
  rankedCategories: [
    { category: 'content_optimization', successRate: 85, actionRate: 70, avgPositionGain: 3.2, avgClicksGain: 25, sampleSize: 8 },
    { category: 'keyword_targeting', successRate: 60, actionRate: 55, avgPositionGain: 1.5, avgClicksGain: 10, sampleSize: 5 },
    { category: 'technical_seo', successRate: 20, actionRate: 40, avgPositionGain: 0.3, avgClicksGain: 2, sampleSize: 4 }
  ],
  priorityInsights: [
    { priority: 'critical', successRate: 80, calibration: 'well_calibrated' },
    { priority: 'high', successRate: 65, calibration: 'well_calibrated' },
    { priority: 'medium', successRate: 75, calibration: 'under_prioritized' },
    { priority: 'low', successRate: 30, calibration: 'well_calibrated' }
  ],
  topInsight: '"Content optimization" recommendations have a 85% success rate (n=8).',
  generatedAt: new Date().toISOString()
};

const lowActionMemory = {
  version: '1.0',
  totalRecommendationsAnalyzed: 30,
  actionabilityScore: 15,
  overallSuccessRate: 50,
  rankedCategories: [
    { category: 'content_optimization', successRate: 70, actionRate: 20, avgPositionGain: 2, avgClicksGain: 10, sampleSize: 3 },
    { category: 'technical_seo', successRate: 10, actionRate: 10, avgPositionGain: 0, avgClicksGain: 0, sampleSize: 3 }
  ],
  priorityInsights: [
    { priority: 'critical', successRate: 30, calibration: 'over_prioritized' }
  ],
  topInsight: 'Low action rate.',
  generatedAt: new Date().toISOString()
};

// ── Tests ───────────────────────────────────────────────────────────────

describe('Learning Context (Phase 5.3)', () => {

  describe('buildHistoricalEffectivenessSection', () => {
    it('should return heading and content', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result).toHaveProperty('heading');
      expect(result).toHaveProperty('content');
      expect(result.heading).toContain('Historical Effectiveness');
    });

    it('should include total recommendations analyzed', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result.content).toContain('45 past recommendations');
    });

    it('should include action rate', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result.content).toContain('62.5%');
    });

    it('should include overall success rate', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result.content).toContain('71.4%');
    });

    it('should list category rankings', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result.content).toContain('content optimization');
      expect(result.content).toContain('85% success');
      expect(result.content).toContain('keyword targeting');
    });

    it('should respect maxCategories option', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory, { maxCategories: 1 });
      // Should only contain the first category
      expect(result.content).toContain('content optimization');
      expect(result.content).not.toContain('keyword targeting');
    });

    it('should include priority calibration issues', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      // medium is under_prioritized
      expect(result.content).toContain('medium');
      expect(result.content).toContain('outperforms');
    });

    it('should include top insight', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result.content).toContain('KEY INSIGHT');
    });

    it('should handle null learning memory', () => {
      const result = buildHistoricalEffectivenessSection(null);
      expect(result.content).toContain('No historical effectiveness data');
    });

    it('should handle empty learning memory', () => {
      const result = buildHistoricalEffectivenessSection({});
      expect(result.content).toContain('No historical effectiveness data');
    });

    it('should handle memory with no recommendations analyzed', () => {
      const result = buildHistoricalEffectivenessSection({ totalRecommendationsAnalyzed: 0 });
      expect(result.content).toContain('No historical effectiveness data');
    });

    it('should show avg position gain for categories', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result.content).toContain('+3.2 positions');
    });

    it('should show avg clicks gain for categories', () => {
      const result = buildHistoricalEffectivenessSection(fullLearningMemory);
      expect(result.content).toContain('+25 clicks');
    });
  });

  describe('buildAdaptiveSystemRules', () => {
    it('should return empty string for null memory', () => {
      const result = buildAdaptiveSystemRules(null);
      expect(result).toBe('');
    });

    it('should return empty string for memory with no categories', () => {
      const result = buildAdaptiveSystemRules({ rankedCategories: [] });
      expect(result).toBe('');
    });

    it('should generate HISTORICAL LEARNING rule for high-success category', () => {
      const result = buildAdaptiveSystemRules(fullLearningMemory);
      expect(result).toContain('HISTORICAL LEARNING');
      expect(result).toContain('content optimization');
      expect(result).toContain('85%');
    });

    it('should generate CAUTION rule for low-success category', () => {
      const result = buildAdaptiveSystemRules(fullLearningMemory);
      expect(result).toContain('CAUTION');
      expect(result).toContain('technical seo');
      expect(result).toContain('20%');
    });

    it('should generate actionability note for low action rate', () => {
      const result = buildAdaptiveSystemRules(lowActionMemory);
      expect(result).toContain('low action rate');
      expect(result).toContain('more specific');
    });

    it('should generate calibration rule for over-prioritized items', () => {
      const result = buildAdaptiveSystemRules(lowActionMemory);
      expect(result).toContain('CALIBRATION');
      expect(result).toContain('critical');
    });

    it('should not generate calibration rule when priorities are well-calibrated', () => {
      const wellCalibrated = {
        ...fullLearningMemory,
        priorityInsights: [
          { priority: 'critical', successRate: 80, calibration: 'well_calibrated' }
        ]
      };
      const result = buildAdaptiveSystemRules(wellCalibrated);
      expect(result).not.toContain('CALIBRATION');
    });

    it('should not generate CAUTION rule for small sample sizes', () => {
      const smallSample = {
        rankedCategories: [
          { category: 'test', successRate: 10, sampleSize: 2 }
        ]
      };
      const result = buildAdaptiveSystemRules(smallSample);
      expect(result).not.toContain('CAUTION');
    });

    it('should start with double newline when rules exist', () => {
      const result = buildAdaptiveSystemRules(fullLearningMemory);
      expect(result.startsWith('\n\n')).toBe(true);
    });
  });

  describe('enrichWithLearningContext', () => {
    it('should attach historicalEffectiveness to enriched data', () => {
      const data = { summary: { totalClicks: 1000 } };
      const result = enrichWithLearningContext(data, fullLearningMemory);

      expect(result.historicalEffectiveness).toBeDefined();
      expect(result.historicalEffectiveness.version).toBe('1.0');
    });

    it('should preserve all existing data fields', () => {
      const data = {
        summary: { totalClicks: 1000 },
        gsc: { queries: [] },
        customField: 'preserved'
      };
      const result = enrichWithLearningContext(data, fullLearningMemory);

      expect(result.summary.totalClicks).toBe(1000);
      expect(result.gsc.queries).toEqual([]);
      expect(result.customField).toBe('preserved');
    });

    it('should return data unchanged if memory is null', () => {
      const data = { summary: { totalClicks: 500 } };
      const result = enrichWithLearningContext(data, null);

      expect(result).toEqual(data);
      expect(result.historicalEffectiveness).toBeUndefined();
    });

    it('should return data unchanged if memory is undefined', () => {
      const data = { summary: {} };
      const result = enrichWithLearningContext(data, undefined);
      expect(result).toEqual(data);
    });
  });

  describe('enrichWithImprovementPatterns', () => {
    it('should attach pattern section to enriched data', () => {
      const data = { summary: { totalClicks: 1000 } };
      const section = {
        heading: 'Content Change Impact Patterns',
        content: 'Title changes have 85% success rate',
      };
      const result = enrichWithImprovementPatterns(data, section);

      expect(result.improvementPatterns).toEqual(section);
      expect(result.summary.totalClicks).toBe(1000);
    });

    it('should return data unchanged for null section', () => {
      const data = { summary: {} };
      const result = enrichWithImprovementPatterns(data, null);
      expect(result).toEqual(data);
      expect(result.improvementPatterns).toBeUndefined();
    });

    it('should return data unchanged for empty content', () => {
      const data = { summary: {} };
      const result = enrichWithImprovementPatterns(data, { heading: 'test', content: '' });
      expect(result).toEqual(data);
    });
  });
});
