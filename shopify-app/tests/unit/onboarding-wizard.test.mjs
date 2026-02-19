/**
 * Tests for onboarding wizard UI (onboarding/wizard.mjs).
 */
import { describe, it, expect } from 'vitest';
import { renderOnboarding } from '../../src/onboarding/wizard.mjs';
import { TEST_SHOP, TEST_API_KEY } from '../helpers/fixtures.mjs';

describe('Onboarding Wizard', () => {
  const env = { SHOPIFY_API_KEY: TEST_API_KEY };

  it('renders valid HTML', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome',
      completedSteps: [],
    }, env);

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('</html>');
    expect(html).toContain('<body>');
  });

  it('includes App Bridge script', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain('app-bridge.js');
  });

  it('includes API key meta tag', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain(`content="${TEST_API_KEY}"`);
  });

  it('embeds shop name in script', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain(TEST_SHOP);
  });

  it('embeds current step in script', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'connect-gsc', completedSteps: ['welcome', 'plan'],
    }, env);

    expect(html).toContain('"connect-gsc"');
  });

  it('embeds completed steps in script', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'plan', completedSteps: ['welcome'],
    }, env);

    expect(html).toContain('"welcome"');
  });

  it('includes progress bar', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain('progress-bar');
    expect(html).toContain('progress-fill');
  });

  it('includes plan data', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'plan', completedSteps: ['welcome'],
    }, env);

    expect(html).toContain('starter');
    expect(html).toContain('growth');
    expect(html).toContain('pro');
  });

  it('includes step content container', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain('step-content');
    expect(html).toContain('renderStep()');
  });

  it('includes CSS styles', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain('.onboarding');
    expect(html).toContain('.step-card');
    expect(html).toContain('.plan-grid');
    expect(html).toContain('.btn-primary');
  });

  it('includes all step definitions', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain('renderWelcome');
    expect(html).toContain('renderPlan');
    expect(html).toContain('renderGsc');
    expect(html).toContain('renderExtract');
    expect(html).toContain('renderComplete');
  });

  it('includes API call function', () => {
    const html = renderOnboarding(TEST_SHOP, {
      step: 'welcome', completedSteps: [],
    }, env);

    expect(html).toContain('async function api');
    expect(html).toContain('shopify.idToken()');
  });
});
