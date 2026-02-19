/**
 * Tests for onboarding flow (onboarding/flow.mjs).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  getOnboardingState, advanceOnboarding, skipOnboardingStep,
  resetOnboarding, isOnboardingComplete, ONBOARDING_STEPS,
} from '../../src/onboarding/flow.mjs';
import { createMockEnv, TEST_SHOP } from '../helpers/fixtures.mjs';

describe('Onboarding Flow', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  describe('ONBOARDING_STEPS', () => {
    it('has 5 steps in order', () => {
      expect(ONBOARDING_STEPS).toHaveLength(5);
      expect(ONBOARDING_STEPS[0]).toBe('welcome');
      expect(ONBOARDING_STEPS[1]).toBe('plan');
      expect(ONBOARDING_STEPS[2]).toBe('connect-gsc');
      expect(ONBOARDING_STEPS[3]).toBe('first-extract');
      expect(ONBOARDING_STEPS[4]).toBe('complete');
    });
  });

  describe('getOnboardingState', () => {
    it('returns default state for new shop', async () => {
      const state = await getOnboardingState(TEST_SHOP, env);

      expect(state.step).toBe('welcome');
      expect(state.completedSteps).toEqual([]);
      expect(state.startedAt).toBeTruthy();
      expect(state.completedAt).toBeNull();
      expect(state.isComplete).toBe(false);
    });

    it('returns stored state', async () => {
      const stored = {
        step: 'connect-gsc',
        completedSteps: ['welcome', 'plan'],
        startedAt: '2025-01-01T00:00:00Z',
        completedAt: null,
      };
      await env.KV_SHOP_DATA.put(
        `shop:${TEST_SHOP}:onboarding`,
        JSON.stringify(stored)
      );

      const state = await getOnboardingState(TEST_SHOP, env);
      expect(state.step).toBe('connect-gsc');
      expect(state.completedSteps).toEqual(['welcome', 'plan']);
      expect(state.isComplete).toBe(false);
    });

    it('returns complete state', async () => {
      const stored = {
        step: 'complete',
        completedSteps: ONBOARDING_STEPS.slice(),
        startedAt: '2025-01-01T00:00:00Z',
        completedAt: '2025-01-01T00:05:00Z',
      };
      await env.KV_SHOP_DATA.put(
        `shop:${TEST_SHOP}:onboarding`,
        JSON.stringify(stored)
      );

      const state = await getOnboardingState(TEST_SHOP, env);
      expect(state.isComplete).toBe(true);
    });

    it('handles corrupt data gracefully', async () => {
      await env.KV_SHOP_DATA.put(`shop:${TEST_SHOP}:onboarding`, 'not-json');
      const state = await getOnboardingState(TEST_SHOP, env);
      expect(state.step).toBe('welcome');
      expect(state.completedSteps).toEqual([]);
    });
  });

  describe('advanceOnboarding', () => {
    it('advances from welcome to plan', async () => {
      const result = await advanceOnboarding(TEST_SHOP, 'welcome', env);

      expect(result.step).toBe('plan');
      expect(result.completedSteps).toContain('welcome');
      expect(result.isComplete).toBe(false);
    });

    it('advances step by step through flow', async () => {
      let result;
      result = await advanceOnboarding(TEST_SHOP, 'welcome', env);
      expect(result.step).toBe('plan');

      result = await advanceOnboarding(TEST_SHOP, 'plan', env);
      expect(result.step).toBe('connect-gsc');

      result = await advanceOnboarding(TEST_SHOP, 'connect-gsc', env);
      expect(result.step).toBe('first-extract');

      result = await advanceOnboarding(TEST_SHOP, 'first-extract', env);
      expect(result.step).toBe('complete');

      result = await advanceOnboarding(TEST_SHOP, 'complete', env);
      expect(result.isComplete).toBe(true);
    });

    it('does not duplicate completed steps', async () => {
      await advanceOnboarding(TEST_SHOP, 'welcome', env);
      const result = await advanceOnboarding(TEST_SHOP, 'welcome', env);

      const welcomeCount = result.completedSteps.filter(s => s === 'welcome').length;
      expect(welcomeCount).toBe(1);
    });

    it('persists state to KV', async () => {
      await advanceOnboarding(TEST_SHOP, 'welcome', env);

      const state = await getOnboardingState(TEST_SHOP, env);
      expect(state.step).toBe('plan');
      expect(state.completedSteps).toContain('welcome');
    });
  });

  describe('skipOnboardingStep', () => {
    it('skips a step without requiring completion', async () => {
      // Advance to connect-gsc first
      await advanceOnboarding(TEST_SHOP, 'welcome', env);
      await advanceOnboarding(TEST_SHOP, 'plan', env);

      // Skip GSC connection
      const result = await skipOnboardingStep(TEST_SHOP, 'connect-gsc', env);

      expect(result.step).toBe('first-extract');
      expect(result.completedSteps).toContain('connect-gsc');
    });

    it('behaves like advance (marks step complete)', async () => {
      const result = await skipOnboardingStep(TEST_SHOP, 'welcome', env);
      expect(result.completedSteps).toContain('welcome');
    });
  });

  describe('resetOnboarding', () => {
    it('resets all progress', async () => {
      // Complete some steps first
      await advanceOnboarding(TEST_SHOP, 'welcome', env);
      await advanceOnboarding(TEST_SHOP, 'plan', env);

      // Reset
      const result = await resetOnboarding(TEST_SHOP, env);

      expect(result.step).toBe('welcome');
      expect(result.completedSteps).toEqual([]);
      expect(result.completedAt).toBeNull();
    });

    it('persists reset state', async () => {
      await advanceOnboarding(TEST_SHOP, 'welcome', env);
      await resetOnboarding(TEST_SHOP, env);

      const state = await getOnboardingState(TEST_SHOP, env);
      expect(state.step).toBe('welcome');
      expect(state.completedSteps).toEqual([]);
    });
  });

  describe('isOnboardingComplete', () => {
    it('returns false for new shop', async () => {
      const result = await isOnboardingComplete(TEST_SHOP, env);
      expect(result).toBe(false);
    });

    it('returns false for partially completed', async () => {
      await advanceOnboarding(TEST_SHOP, 'welcome', env);
      await advanceOnboarding(TEST_SHOP, 'plan', env);

      const result = await isOnboardingComplete(TEST_SHOP, env);
      expect(result).toBe(false);
    });

    it('returns true when all steps complete', async () => {
      for (const step of ONBOARDING_STEPS) {
        await advanceOnboarding(TEST_SHOP, step, env);
      }

      const result = await isOnboardingComplete(TEST_SHOP, env);
      expect(result).toBe(true);
    });
  });
});
