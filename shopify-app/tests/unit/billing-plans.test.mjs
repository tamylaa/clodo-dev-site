/**
 * Tests for billing plans module.
 */
import { describe, it, expect } from 'vitest';
import {
  PLANS, DEFAULT_PLAN, PLAN_IDS,
  getPlan, hasFeature, getLimit,
  FEATURE_MINIMUM_PLAN, getRequiredPlanForFeature,
} from '../../src/billing/plans.mjs';

describe('Billing Plans', () => {
  describe('plan definitions', () => {
    it('defines three plans', () => {
      expect(Object.keys(PLANS)).toHaveLength(3);
      expect(PLANS.starter).toBeDefined();
      expect(PLANS.growth).toBeDefined();
      expect(PLANS.pro).toBeDefined();
    });

    it('each plan has required fields', () => {
      for (const plan of Object.values(PLANS)) {
        expect(plan.id).toBeTruthy();
        expect(plan.name).toBeTruthy();
        expect(typeof plan.price).toBe('number');
        expect(plan.price).toBeGreaterThan(0);
        expect(plan.features).toBeDefined();
        expect(plan.limits).toBeDefined();
      }
    });

    it('plans have correct prices', () => {
      expect(PLANS.starter.price).toBe(29);
      expect(PLANS.growth.price).toBe(79);
      expect(PLANS.pro.price).toBe(149);
    });

    it('plans are ordered by price', () => {
      expect(PLANS.starter.price).toBeLessThan(PLANS.growth.price);
      expect(PLANS.growth.price).toBeLessThan(PLANS.pro.price);
    });

    it('PLAN_IDS has all plan identifiers', () => {
      expect(PLAN_IDS).toContain('starter');
      expect(PLAN_IDS).toContain('growth');
      expect(PLAN_IDS).toContain('pro');
      expect(PLAN_IDS).toHaveLength(3);
    });
  });

  describe('DEFAULT_PLAN', () => {
    it('is starter', () => {
      expect(DEFAULT_PLAN).toBe('starter');
    });

    it('exists in PLANS', () => {
      expect(PLANS[DEFAULT_PLAN]).toBeDefined();
    });
  });

  describe('feature flags', () => {
    it('starter has basic features', () => {
      expect(PLANS.starter.features.healthScore).toBe(true);
      expect(PLANS.starter.features.basicOpportunities).toBe(true);
      expect(PLANS.starter.features.productSeoScores).toBe(true);
    });

    it('starter lacks advanced features', () => {
      expect(PLANS.starter.features.improvementRecords).toBe(false);
      expect(PLANS.starter.features.patternDetection).toBe(false);
      expect(PLANS.starter.features.aiRecommendations).toBe(false);
      expect(PLANS.starter.features.predictiveTemplates).toBe(false);
      expect(PLANS.starter.features.contentAudit).toBe(false);
      expect(PLANS.starter.features.aiChat).toBe(false);
      expect(PLANS.starter.features.contentRewrites).toBe(false);
      expect(PLANS.starter.features.schemaGeneration).toBe(false);
      expect(PLANS.starter.features.impactMeasurement).toBe(false);
      expect(PLANS.starter.features.recommendationLifecycle).toBe(false);
    });

    it('starter has PageSpeed (available to all plans)', () => {
      expect(PLANS.starter.features.pageSpeed).toBe(true);
    });

    it('growth adds improvement tracking, AI, and Tier 1+2 features', () => {
      expect(PLANS.growth.features.improvementRecords).toBe(true);
      expect(PLANS.growth.features.patternDetection).toBe(true);
      expect(PLANS.growth.features.aiRecommendations).toBe(true);
      expect(PLANS.growth.features.contentAudit).toBe(true);
      expect(PLANS.growth.features.aiChat).toBe(true);
      expect(PLANS.growth.features.contentRewrites).toBe(true);
      expect(PLANS.growth.features.schemaGeneration).toBe(true);
    });

    it('growth lacks pro features', () => {
      expect(PLANS.growth.features.predictiveTemplates).toBe(false);
      expect(PLANS.growth.features.anomalyAlerts).toBe(false);
      expect(PLANS.growth.features.impactMeasurement).toBe(false);
      expect(PLANS.growth.features.recommendationLifecycle).toBe(false);
    });

    it('pro has all features', () => {
      for (const [key, val] of Object.entries(PLANS.pro.features)) {
        expect(val).toBe(true);
      }
    });

    it('higher plans include all lower plan features', () => {
      const starterFeatures = Object.entries(PLANS.starter.features)
        .filter(([, v]) => v).map(([k]) => k);
      const growthFeatures = Object.entries(PLANS.growth.features)
        .filter(([, v]) => v).map(([k]) => k);

      for (const f of starterFeatures) {
        expect(PLANS.growth.features[f]).toBe(true);
        expect(PLANS.pro.features[f]).toBe(true);
      }
      for (const f of growthFeatures) {
        expect(PLANS.pro.features[f]).toBe(true);
      }
    });
  });

  describe('limits', () => {
    it('each plan has productsTracked limit', () => {
      expect(PLANS.starter.limits.productsTracked).toBeGreaterThan(0);
      expect(PLANS.growth.limits.productsTracked).toBeGreaterThan(PLANS.starter.limits.productsTracked);
      expect(PLANS.pro.limits.productsTracked).toBeGreaterThan(PLANS.growth.limits.productsTracked);
    });

    it('each plan has rate limits', () => {
      for (const plan of Object.values(PLANS)) {
        expect(plan.limits.apiRequestsPerMin).toBeGreaterThan(0);
        expect(plan.limits.extractionsPerDay).toBeGreaterThan(0);
      }
    });

    it('each plan has pageSpeedTestsPerDay limit', () => {
      expect(PLANS.starter.limits.pageSpeedTestsPerDay).toBe(1);
      expect(PLANS.growth.limits.pageSpeedTestsPerDay).toBe(5);
      expect(PLANS.pro.limits.pageSpeedTestsPerDay).toBe(20);
    });
  });

  describe('getPlan', () => {
    it('returns plan by id', () => {
      expect(getPlan('starter')).toBe(PLANS.starter);
      expect(getPlan('growth')).toBe(PLANS.growth);
      expect(getPlan('pro')).toBe(PLANS.pro);
    });

    it('returns null for unknown plan', () => {
      expect(getPlan('enterprise')).toBeNull();
      expect(getPlan('')).toBeNull();
      expect(getPlan(null)).toBeNull();
    });
  });

  describe('hasFeature', () => {
    it('returns true when plan has feature', () => {
      expect(hasFeature('starter', 'healthScore')).toBe(true);
      expect(hasFeature('starter', 'pageSpeed')).toBe(true);
      expect(hasFeature('growth', 'improvementRecords')).toBe(true);
      expect(hasFeature('growth', 'contentAudit')).toBe(true);
      expect(hasFeature('growth', 'aiChat')).toBe(true);
      expect(hasFeature('growth', 'contentRewrites')).toBe(true);
      expect(hasFeature('growth', 'schemaGeneration')).toBe(true);
      expect(hasFeature('pro', 'predictiveTemplates')).toBe(true);
      expect(hasFeature('pro', 'impactMeasurement')).toBe(true);
      expect(hasFeature('pro', 'recommendationLifecycle')).toBe(true);
    });

    it('returns false when plan lacks feature', () => {
      expect(hasFeature('starter', 'improvementRecords')).toBe(false);
      expect(hasFeature('starter', 'contentAudit')).toBe(false);
      expect(hasFeature('starter', 'aiChat')).toBe(false);
      expect(hasFeature('growth', 'predictiveTemplates')).toBe(false);
      expect(hasFeature('growth', 'impactMeasurement')).toBe(false);
      expect(hasFeature('growth', 'recommendationLifecycle')).toBe(false);
    });

    it('returns false for unknown plan', () => {
      expect(hasFeature('enterprise', 'healthScore')).toBe(false);
    });

    it('returns false for unknown feature', () => {
      expect(hasFeature('pro', 'nonExistentFeature')).toBe(false);
    });
  });

  describe('getLimit', () => {
    it('returns limit value for valid plan and limit', () => {
      expect(getLimit('starter', 'productsTracked')).toBeGreaterThan(0);
      expect(getLimit('pro', 'productsTracked')).toBeGreaterThan(0);
    });

    it('returns 0 for unknown plan', () => {
      expect(getLimit('enterprise', 'productsTracked')).toBe(0);
    });

    it('returns 0 for unknown limit', () => {
      expect(getLimit('starter', 'unknownLimit')).toBe(0);
    });
  });

  describe('FEATURE_MINIMUM_PLAN', () => {
    it('maps features to minimum required plan', () => {
      expect(FEATURE_MINIMUM_PLAN.healthScore).toBe('starter');
      expect(FEATURE_MINIMUM_PLAN.pageSpeed).toBe('starter');
      expect(FEATURE_MINIMUM_PLAN.improvementRecords).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.aiRecommendations).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.contentAudit).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.aiChat).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.contentRewrites).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.schemaGeneration).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.anomalyAlerts).toBe('pro');
      expect(FEATURE_MINIMUM_PLAN.predictiveTemplates).toBe('pro');
      expect(FEATURE_MINIMUM_PLAN.impactMeasurement).toBe('pro');
      expect(FEATURE_MINIMUM_PLAN.recommendationLifecycle).toBe('pro');

      // Phase 0-3 features
      expect(FEATURE_MINIMUM_PLAN.weeklyEmail).toBe('starter');
      expect(FEATURE_MINIMUM_PLAN.shareLinks).toBe('starter');
      expect(FEATURE_MINIMUM_PLAN.insightCards).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.aiVisibilityReport).toBe('growth');
      expect(FEATURE_MINIMUM_PLAN.metafieldWrites).toBe('pro');
      expect(FEATURE_MINIMUM_PLAN.flowConnector).toBe('pro');
      expect(FEATURE_MINIMUM_PLAN.themeExtension).toBe('pro');
      expect(FEATURE_MINIMUM_PLAN.mcpServer).toBe('pro');
    });

    it('does not include unimplemented features', () => {
      // These were removed because they are not yet built
      expect(FEATURE_MINIMUM_PLAN.customScoring).toBeUndefined();
      expect(FEATURE_MINIMUM_PLAN.prioritySupport).toBeUndefined();
      expect(FEATURE_MINIMUM_PLAN.advancedExport).toBeUndefined();
    });

    it('contains all 24 implemented features', () => {
      expect(Object.keys(FEATURE_MINIMUM_PLAN)).toHaveLength(24);
    });
  });

  describe('getRequiredPlanForFeature', () => {
    it('returns minimum plan for a feature', () => {
      expect(getRequiredPlanForFeature('healthScore')).toBe('starter');
      expect(getRequiredPlanForFeature('improvementRecords')).toBe('growth');
      expect(getRequiredPlanForFeature('predictiveTemplates')).toBe('pro');
    });

    it('returns pro for unknown features', () => {
      expect(getRequiredPlanForFeature('unknownFeature')).toBe('pro');
    });
  });
});
