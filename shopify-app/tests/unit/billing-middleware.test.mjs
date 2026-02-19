/**
 * Tests for billing middleware (billing/middleware.mjs).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { loadBillingContext, requireFeature, withBilling } from '../../src/billing/middleware.mjs';
import { storeSubscription } from '../../src/billing/subscription.mjs';
import { createMockEnv, TEST_SHOP } from '../helpers/fixtures.mjs';

describe('Billing Middleware', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
  });

  describe('loadBillingContext', () => {
    it('defaults to starter when no subscription', async () => {
      const auth = { shop: TEST_SHOP, session: {} };
      const billing = await loadBillingContext(auth, env);

      expect(billing.planId).toBe('starter');
      expect(billing.isActive).toBe(false);
      expect(billing.inTrial).toBe(false);
      expect(billing.features.healthScore).toBe(true);
      expect(billing.features.improvementRecords).toBe(false);
    });

    it('returns active plan features for active subscription', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'growth',
        status: 'active',
        chargeId: 1234,
        trialEndsAt: null,
      }, env);

      const auth = { shop: TEST_SHOP, session: {} };
      const billing = await loadBillingContext(auth, env);

      expect(billing.planId).toBe('growth');
      expect(billing.isActive).toBe(true);
      expect(billing.features.improvementRecords).toBe(true);
      expect(billing.features.patternDetection).toBe(true);
      expect(billing.features.predictiveTemplates).toBe(false);
    });

    it('treats trial as active', async () => {
      const future = new Date();
      future.setDate(future.getDate() + 10);

      await storeSubscription(TEST_SHOP, {
        planId: 'pro',
        status: 'active',
        chargeId: 5678,
        trialEndsAt: future.toISOString(),
      }, env);

      const auth = { shop: TEST_SHOP, session: {} };
      const billing = await loadBillingContext(auth, env);

      expect(billing.planId).toBe('pro');
      expect(billing.isActive).toBe(true);
      expect(billing.inTrial).toBe(true);
      expect(billing.features.predictiveTemplates).toBe(true);
    });

    it('defaults to starter for declined subscription', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'growth',
        status: 'declined',
        chargeId: 9999,
      }, env);

      const auth = { shop: TEST_SHOP, session: {} };
      const billing = await loadBillingContext(auth, env);

      expect(billing.planId).toBe('starter');
      expect(billing.isActive).toBe(false);
    });

    it('defaults to starter for cancelled subscription', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'pro',
        status: 'cancelled',
        chargeId: 1111,
      }, env);

      const auth = { shop: TEST_SHOP, session: {} };
      const billing = await loadBillingContext(auth, env);

      expect(billing.planId).toBe('starter');
      expect(billing.isActive).toBe(false);
    });
  });

  describe('requireFeature', () => {
    it('allows access when feature is available', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'growth', status: 'active', chargeId: 2222,
      }, env);

      const handler = async (req, env, ctx, auth) => {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      };

      const guarded = requireFeature('improvementRecords', handler);
      const auth = { shop: TEST_SHOP, session: {} };
      const response = await guarded({}, env, {}, auth);

      expect(response.status).toBe(200);
    });

    it('blocks access with 403 when feature not available', async () => {
      // No subscription — starter plan
      const handler = async () => new Response('ok');
      const guarded = requireFeature('improvementRecords', handler);
      const auth = { shop: TEST_SHOP, session: {} };
      const response = await guarded({}, env, {}, auth);

      expect(response.status).toBe(403);

      const body = await response.json();
      expect(body.error).toContain('not available');
      expect(body.feature).toBe('improvementRecords');
      expect(body.requiredPlan).toBe('growth');
    });

    it('includes upgrade URL in 403 response', async () => {
      const handler = async () => new Response('ok');
      const guarded = requireFeature('predictiveTemplates', handler);
      const auth = { shop: TEST_SHOP, session: {} };
      const response = await guarded({}, env, {}, auth);
      const body = await response.json();

      expect(body.upgradeUrl).toContain('pro');
    });

    it('enriches auth with billing context', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'pro', status: 'active', chargeId: 3333,
      }, env);

      let capturedAuth;
      const handler = async (req, env, ctx, auth) => {
        capturedAuth = auth;
        return new Response('ok');
      };

      const guarded = requireFeature('healthScore', handler);
      await guarded({}, env, {}, { shop: TEST_SHOP, session: {} });

      expect(capturedAuth.billing).toBeDefined();
      expect(capturedAuth.billing.planId).toBe('pro');
      expect(capturedAuth.billing.isActive).toBe(true);
    });
  });

  describe('withBilling', () => {
    it('adds billing context without enforcement', async () => {
      let capturedAuth;
      const handler = async (req, env, ctx, auth) => {
        capturedAuth = auth;
        return new Response('ok');
      };

      const wrapped = withBilling(handler);
      await wrapped({}, env, {}, { shop: TEST_SHOP, session: {} });

      expect(capturedAuth.billing).toBeDefined();
      expect(capturedAuth.billing.planId).toBe('starter');
    });

    it('passes through to handler', async () => {
      const handler = async () => new Response('success', { status: 200 });
      const wrapped = withBilling(handler);
      const response = await wrapped({}, env, {}, { shop: TEST_SHOP, session: {} });

      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toBe('success');
    });
  });
});
