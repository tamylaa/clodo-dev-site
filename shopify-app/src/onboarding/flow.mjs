/**
 * Onboarding flow — 5-step wizard that gets merchants to first insight in < 5 minutes.
 *
 * Steps:
 *   1. welcome        → What the app does (30 seconds)
 *   2. plan           → Choose billing plan (Starter/Growth/Pro)
 *   3. connect-gsc    → Connect Google Search Console (optional, but recommended)
 *   4. first-extract  → First data extraction (show progress, then results)
 *   5. complete       → Show first recommendations + notification preferences
 *
 * State stored in KV: shop:{shop}:onboarding → { step, completedSteps[], startedAt, completedAt }
 */

import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL } from '../config/constants.mjs';

const ONBOARDING_STEPS = ['welcome', 'plan', 'connect-gsc', 'first-extract', 'complete'];

/**
 * Get onboarding state for a shop.
 * @returns {{ step: string, completedSteps: string[], startedAt: string, completedAt: string|null, isComplete: boolean }}
 */
export async function getOnboardingState(shop, env) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'onboarding'));
  if (!raw) {
    return {
      step: 'welcome',
      completedSteps: [],
      startedAt: new Date().toISOString(),
      completedAt: null,
      isComplete: false,
    };
  }

  try {
    const state = JSON.parse(raw);
    return {
      ...state,
      isComplete: state.completedAt !== null && state.completedAt !== undefined,
    };
  } catch {
    return {
      step: 'welcome',
      completedSteps: [],
      startedAt: new Date().toISOString(),
      completedAt: null,
      isComplete: false,
    };
  }
}

/**
 * Advance onboarding to the next step.
 * @param {string} shop
 * @param {string} completedStep - The step that was just completed
 * @param {{ KV_SHOP_DATA: KVNamespace }} env
 * @returns {{ step: string, completedSteps: string[], isComplete: boolean }}
 */
export async function advanceOnboarding(shop, completedStep, env) {
  const state = await getOnboardingState(shop, env);

  // Add to completed if not already there
  if (!state.completedSteps.includes(completedStep)) {
    state.completedSteps.push(completedStep);
  }

  // Find next incomplete step
  const nextStep = ONBOARDING_STEPS.find(s => !state.completedSteps.includes(s));

  if (!nextStep) {
    // All steps complete
    state.step = 'complete';
    state.completedAt = new Date().toISOString();
  } else {
    state.step = nextStep;
  }

  await saveOnboardingState(shop, state, env);
  return { step: state.step, completedSteps: state.completedSteps, isComplete: !!state.completedAt };
}

/**
 * Skip a step (e.g., GSC connection is optional).
 */
export async function skipOnboardingStep(shop, stepToSkip, env) {
  return advanceOnboarding(shop, stepToSkip, env);
}

/**
 * Reset onboarding (for testing or re-onboarding).
 */
export async function resetOnboarding(shop, env) {
  const state = {
    step: 'welcome',
    completedSteps: [],
    startedAt: new Date().toISOString(),
    completedAt: null,
  };
  await saveOnboardingState(shop, state, env);
  return state;
}

/**
 * Check if onboarding is complete.
 */
export async function isOnboardingComplete(shop, env) {
  const state = await getOnboardingState(shop, env);
  return state.isComplete;
}

/* ─── Storage ─────────────────────────────────────────────── */

async function saveOnboardingState(shop, state, env) {
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'onboarding'),
    JSON.stringify(state),
    { expirationTtl: KV_TTL.PERSISTENT }
  );
}

export { ONBOARDING_STEPS };
