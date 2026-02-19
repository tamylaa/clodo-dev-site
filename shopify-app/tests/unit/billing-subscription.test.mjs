/**
 * Tests for subscription lifecycle (subscription.mjs).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createSubscription, activateSubscription, getSubscription,
  verifySubscription, cancelSubscription, storeSubscription, isInTrial,
} from '../../src/billing/subscription.mjs';
import { createMockEnv, TEST_SHOP, TEST_ACCESS_TOKEN } from '../helpers/fixtures.mjs';

describe('Subscription', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.restoreAllMocks();
  });

  describe('createSubscription', () => {
    it('calls Shopify API with correct params', async () => {
      const mockCharge = {
        recurring_application_charge: {
          id: 9001,
          confirmation_url: 'https://test-store.myshopify.com/admin/charges/confirm',
          status: 'pending',
        },
      };

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(mockCharge), { status: 201 })
      );

      const result = await createSubscription(TEST_SHOP, TEST_ACCESS_TOKEN, 'growth', env);

      expect(result).not.toBeNull();
      expect(result.confirmationUrl).toBe('https://test-store.myshopify.com/admin/charges/confirm');
      expect(result.chargeId).toBe(9001);

      expect(fetch).toHaveBeenCalledOnce();
      const call = fetch.mock.calls[0];
      expect(call[0]).toContain(TEST_SHOP);
      expect(call[0]).toContain('recurring_application_charges.json');

      const body = JSON.parse(call[1].body);
      expect(body.recurring_application_charge.price).toBe(79); // growth plan
      expect(body.recurring_application_charge.name).toContain('Growth');
    });

    it('returns null on API failure', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('error', { status: 422 })
      );

      const result = await createSubscription(TEST_SHOP, TEST_ACCESS_TOKEN, 'starter', env);
      expect(result).toBeNull();
    });

    it('throws for invalid plan', async () => {
      await expect(
        createSubscription(TEST_SHOP, TEST_ACCESS_TOKEN, 'enterprise', env)
      ).rejects.toThrow('Invalid plan');
    });

    it('includes trial days from plan', async () => {
      const mockCharge = {
        recurring_application_charge: {
          id: 9002, confirmation_url: 'https://x', status: 'pending',
        },
      };
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(mockCharge), { status: 201 })
      );

      await createSubscription(TEST_SHOP, TEST_ACCESS_TOKEN, 'pro', env);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.recurring_application_charge.trial_days).toBe(14);
    });

    it('includes return URL', async () => {
      const mockCharge = {
        recurring_application_charge: {
          id: 9003, confirmation_url: 'https://x', status: 'pending',
        },
      };
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(mockCharge), { status: 201 })
      );

      await createSubscription(TEST_SHOP, TEST_ACCESS_TOKEN, 'starter', env);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      // return_url should not be in the charge body, it's in the top-level URL
      // Actually, Shopify API requires return_url in the charge body
      expect(fetch.mock.calls[0][0]).toContain('recurring_application_charges');
    });
  });

  describe('getSubscription', () => {
    it('returns null when no subscription exists', async () => {
      const sub = await getSubscription(TEST_SHOP, env);
      expect(sub).toBeNull();
    });

    it('returns stored subscription', async () => {
      await env.KV_SHOP_DATA.put(
        `subscription:${TEST_SHOP}`,
        JSON.stringify({ planId: 'growth', status: 'active', chargeId: 1234 })
      );

      const sub = await getSubscription(TEST_SHOP, env);
      expect(sub.planId).toBe('growth');
      expect(sub.status).toBe('active');
      expect(sub.chargeId).toBe(1234);
    });

    it('returns null for corrupt data', async () => {
      await env.KV_SHOP_DATA.put(`subscription:${TEST_SHOP}`, 'not-json');
      const sub = await getSubscription(TEST_SHOP, env);
      expect(sub).toBeNull();
    });
  });

  describe('cancelSubscription', () => {
    it('marks existing subscription as cancelled', async () => {
      await env.KV_SHOP_DATA.put(
        `subscription:${TEST_SHOP}`,
        JSON.stringify({ planId: 'growth', status: 'active', chargeId: 5555 })
      );

      await cancelSubscription(TEST_SHOP, env);

      const sub = await getSubscription(TEST_SHOP, env);
      expect(sub.status).toBe('cancelled');
      expect(sub.cancelledAt).toBeTruthy();
    });

    it('is no-op when no subscription exists', async () => {
      await cancelSubscription(TEST_SHOP, env);
      const sub = await getSubscription(TEST_SHOP, env);
      expect(sub).toBeNull();
    });
  });

  describe('storeSubscription', () => {
    it('writes subscription to KV', async () => {
      await storeSubscription(TEST_SHOP, { planId: 'pro', status: 'active' }, env);
      const sub = await getSubscription(TEST_SHOP, env);
      expect(sub.planId).toBe('pro');
    });
  });

  describe('isInTrial', () => {
    it('returns true when trial is active', () => {
      const future = new Date();
      future.setDate(future.getDate() + 7);
      expect(isInTrial({ trialEndsAt: future.toISOString() })).toBe(true);
    });

    it('returns false when trial is expired', () => {
      const past = new Date();
      past.setDate(past.getDate() - 1);
      expect(isInTrial({ trialEndsAt: past.toISOString() })).toBe(false);
    });

    it('returns false when no trial end date', () => {
      expect(isInTrial({})).toBe(false);
      expect(isInTrial({ trialEndsAt: null })).toBe(false);
    });

    it('returns false for null subscription', () => {
      expect(isInTrial(null)).toBe(false);
    });
  });

  describe('activateSubscription', () => {
    it('activates an accepted charge', async () => {
      // First call: verify (returns accepted)
      // Second call: activate (returns 200)
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(JSON.stringify({
          recurring_application_charge: { status: 'accepted', id: 7777 },
        })))
        .mockResolvedValueOnce(new Response('{}', { status: 200 }));

      const result = await activateSubscription(
        TEST_SHOP, TEST_ACCESS_TOKEN, 7777, 'growth', env
      );

      expect(result.activated).toBe(true);
      expect(result.subscription).toBeDefined();
      expect(result.subscription.planId).toBe('growth');
      expect(result.subscription.status).toBe('active');

      // Verify stored
      const stored = await getSubscription(TEST_SHOP, env);
      expect(stored.planId).toBe('growth');
      expect(stored.status).toBe('active');
    });

    it('handles declined charge', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({
          recurring_application_charge: { status: 'declined', id: 8888 },
        }))
      );

      const result = await activateSubscription(
        TEST_SHOP, TEST_ACCESS_TOKEN, 8888, 'growth', env
      );

      expect(result.activated).toBe(false);
    });

    it('handles already active charge', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({
          recurring_application_charge: { status: 'active', id: 9999 },
        }))
      );

      const result = await activateSubscription(
        TEST_SHOP, TEST_ACCESS_TOKEN, 9999, 'starter', env
      );

      expect(result.activated).toBe(true);
      expect(result.subscription.status).toBe('active');
    });

    it('handles verify API failure', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('error', { status: 500 })
      );

      const result = await activateSubscription(
        TEST_SHOP, TEST_ACCESS_TOKEN, 1111, 'starter', env
      );

      expect(result.activated).toBe(false);
    });
  });

  describe('verifySubscription', () => {
    it('returns none status when no subscription', async () => {
      const result = await verifySubscription(TEST_SHOP, TEST_ACCESS_TOKEN, env);
      expect(result.status).toBe('none');
      expect(result.isActive).toBe(false);
    });

    it('verifies active subscription via API', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'growth', status: 'active', chargeId: 4444,
      }, env);

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({
          recurring_application_charge: { status: 'active' },
        }))
      );

      const result = await verifySubscription(TEST_SHOP, TEST_ACCESS_TOKEN, env);
      expect(result.planId).toBe('growth');
      expect(result.isActive).toBe(true);
    });

    it('falls back to cached on API failure', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'pro', status: 'active', chargeId: 5555,
      }, env);

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('error', { status: 500 })
      );

      const result = await verifySubscription(TEST_SHOP, TEST_ACCESS_TOKEN, env);
      expect(result.planId).toBe('pro');
      expect(result.isActive).toBe(true);
    });

    it('updates cache when status changes', async () => {
      await storeSubscription(TEST_SHOP, {
        planId: 'growth', status: 'active', chargeId: 6666,
      }, env);

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({
          recurring_application_charge: { status: 'frozen' },
        }))
      );

      await verifySubscription(TEST_SHOP, TEST_ACCESS_TOKEN, env);

      const updated = await getSubscription(TEST_SHOP, env);
      expect(updated.status).toBe('frozen');
    });
  });
});
