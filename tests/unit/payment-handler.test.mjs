import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// ── Mock D1 Database ─────────────────────────────────────────────────
function createMockD1() {
  const data = {
    credit_balance: new Map(),
    credits: [],
    subscriptions: new Map(),
    billing_events: [],
  };

  return {
    prepare: vi.fn((sql) => ({
      bind: vi.fn((...args) => ({
        run: vi.fn(async () => {
          if (sql.includes('credit_balance') && sql.includes('INSERT')) {
            const [userId, balance, updatedAt] = args;
            // INSERT OR IGNORE: only insert if not already present
            if (!data.credit_balance.has(userId)) {
              data.credit_balance.set(userId, { balance, updatedAt });
            }
            return { success: true };
          }
          if (sql.includes('INSERT INTO credits')) {
            const [id, userId, amount, type, reason, metadata, balanceAfter, status, createdAt, updatedAt] = args;
            data.credits.push({ id, userId, amount, type, reason, metadata, balanceAfter, status, createdAt, updatedAt });
            return { success: true };
          }
          if (sql.includes('UPDATE credit_balance')) {
            const [balance, updatedAt, txId, userId] = args;
            data.credit_balance.set(userId, { balance, updatedAt, txId });
            return { success: true };
          }
          if (sql.includes('INSERT OR REPLACE INTO subscriptions')) {
            const [id, userId, plan, creditLimit, activatedAt, expiresAt, status, stripeId, metadata, createdAt, updatedAt] = args;
            data.subscriptions.set(userId, { id, user_id: userId, plan, credit_limit: creditLimit, activated_at: activatedAt, expires_at: expiresAt, status, stripe_subscription_id: stripeId, metadata, created_at: createdAt, updated_at: updatedAt });
            return { success: true };
          }
          if (sql.includes('INSERT INTO billing_events')) {
            data.billing_events.push({ args });
            return { success: true };
          }
          return { success: true };
        }),
        first: vi.fn(async () => {
          if (sql.includes('SELECT balance FROM credit_balance')) {
            const [userId] = args;
            const record = data.credit_balance.get(userId);
            return record || null;
          }
          if (sql.includes('FROM subscriptions')) {
            const [userId] = args;
            return data.subscriptions.get(userId) || null;
          }
          return null;
        }),
      })),
    })),
    _data: data,
    batch: vi.fn(async (stmts) => {
      const results = [];
      for (const stmt of stmts) {
        results.push(await stmt.run());
      }
      return results;
    }),
  };
}

function createMockKV() {
  const store = new Map();
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, value) => {
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }),
    delete: vi.fn(async (key) => store.delete(key)),
    _store: store,
  };
}

function createMockEnv(kvOverrides = {}) {
  return {
    DB: createMockD1(),
    KV_ANALYTICS: createMockKV(),
    KV_HISTORY: createMockKV(),
    RAZORPAY_KEY_ID: 'rzp_test_123',
    RAZORPAY_KEY_SECRET: 'secret_123',
    STRIPE_SECRET_KEY: 'sk_test_123',
    ...kvOverrides,
  };
}

// ── Dynamic import so we can test exported internals ─────────────────
// payment-handler.mjs exports: fulfillPurchase, getSubscription, saveSubscription
// pricing-config.mjs exports: PLANS, CREDIT_PACKS, CREDIT_COSTS, validateCoupon, etc.

let fulfillPurchase, getSubscription, saveSubscription, getCredits;

beforeEach(async () => {
  vi.resetModules();
  const mod = await import('../../src/workers/payment-handler.mjs');
  fulfillPurchase = mod.fulfillPurchase;
  getSubscription = mod.getSubscription;
  saveSubscription = mod.saveSubscription;
  getCredits = mod.getCredits;
});


// ═════════════════════════════════════════════════════════════════════
// TESTS
// ═════════════════════════════════════════════════════════════════════

describe('Payment Handler', () => {
  describe('fulfillPurchase — trial', () => {
    it('should activate a trial with 14-day expiry and 20 bonus credits', async () => {
      const env = createMockEnv();
      const email = 'user@test.com';

      await fulfillPurchase(env, email, {
        purchaseType: 'trial',
        durationDays: 14,
        gateway: 'auto',
        paymentId: 'auto-trial-123',
        amount: 0,
        currency: 'USD',
        method: 'auto',
        coupon: 'FREETRIAL',
      });

      // Subscription should be saved
      const sub = await getSubscription(env, email);
      expect(sub).not.toBeNull();
      expect(sub.plan).toBe('trial');
      expect(sub.status).toBe('active');
      expect(sub.trialUsed).toBe(true);
      expect(sub.durationDays).toBe(14);
      expect(sub.couponUsed).toBe('FREETRIAL');

      // Expiry should be ~14 days from now
      const expiresAt = new Date(sub.expiresAt);
      const now = new Date();
      const daysDiff = (expiresAt - now) / (1000 * 60 * 60 * 24);
      expect(daysDiff).toBeGreaterThan(13);
      expect(daysDiff).toBeLessThanOrEqual(14.1);

      // Credits should be added (20 trial bonus)
      const credits = await getCredits(env, email);
      expect(credits).toBe(20);
    });

    it('should prevent double trial without coupon', async () => {
      const env = createMockEnv();
      const email = 'user@test.com';

      // First trial
      await fulfillPurchase(env, email, {
        purchaseType: 'trial',
        durationDays: 14,
        gateway: 'auto',
        paymentId: 'trial-1',
        amount: 0,
        currency: 'USD',
      });

      // Second trial (no coupon) — should be silently skipped
      await fulfillPurchase(env, email, {
        purchaseType: 'trial',
        durationDays: 14,
        gateway: 'auto',
        paymentId: 'trial-2',
        amount: 0,
        currency: 'USD',
      });

      // Credits should still be 20 (not 40)
      const credits = await getCredits(env, email);
      expect(credits).toBe(20);
    });
  });

  describe('fulfillPurchase — base plan', () => {
    it('should activate base plan with monthly period', async () => {
      const env = createMockEnv();
      const email = 'pro@test.com';

      await fulfillPurchase(env, email, {
        purchaseType: 'base',
        period: 'monthly',
        gateway: 'razorpay',
        paymentId: 'pay_123',
        orderId: 'order_123',
        amount: 500,
        currency: 'USD',
      });

      const sub = await getSubscription(env, email);
      expect(sub.plan).toBe('base');
      expect(sub.period).toBe('monthly');
      expect(sub.status).toBe('active');
      expect(sub.gateway).toBe('razorpay');
    });

    it('should stack time when renewing before expiry', async () => {
      const env = createMockEnv();
      const email = 'renew@test.com';

      // First month
      await fulfillPurchase(env, email, {
        purchaseType: 'base',
        period: 'monthly',
        gateway: 'stripe',
        paymentId: 'pay_1',
        amount: 500,
        currency: 'USD',
      });

      const sub1 = await getSubscription(env, email);
      const firstExpiry = new Date(sub1.expiresAt);

      // Renew immediately — should extend from existing expiry, not from now
      await fulfillPurchase(env, email, {
        purchaseType: 'base',
        period: 'monthly',
        gateway: 'stripe',
        paymentId: 'pay_2',
        amount: 500,
        currency: 'USD',
      });

      const sub2 = await getSubscription(env, email);
      const secondExpiry = new Date(sub2.expiresAt);
      // Should be ~30 days after the first expiry
      const daysDiff = (secondExpiry - firstExpiry) / (1000 * 60 * 60 * 24);
      expect(daysDiff).toBeGreaterThan(28);
      expect(daysDiff).toBeLessThan(32);
      expect(sub2.totalPayments).toBe(2);
    });
  });

  describe('fulfillPurchase — credits', () => {
    it('should add credit pack to balance', async () => {
      const env = createMockEnv();
      const email = 'credits@test.com';

      await fulfillPurchase(env, email, {
        purchaseType: 'credits',
        credits: 50,
        gateway: 'razorpay',
        paymentId: 'pay_c1',
        amount: 200,
        currency: 'USD',
      });

      const credits = await getCredits(env, email);
      expect(credits).toBe(50);
    });

    it('should accumulate credits across purchases', async () => {
      const env = createMockEnv();
      const email = 'multi@test.com';

      await fulfillPurchase(env, email, {
        purchaseType: 'credits',
        credits: 50,
        gateway: 'stripe',
        paymentId: 'pay_c1',
        amount: 200,
        currency: 'USD',
      });

      await fulfillPurchase(env, email, {
        purchaseType: 'credits',
        credits: 200,
        gateway: 'stripe',
        paymentId: 'pay_c2',
        amount: 700,
        currency: 'USD',
      });

      const credits = await getCredits(env, email);
      expect(credits).toBe(250);
    });
  });

  describe('getSubscription / saveSubscription', () => {
    it('should return null for non-existent subscription', async () => {
      const env = createMockEnv();
      const sub = await getSubscription(env, 'nobody@test.com');
      expect(sub).toBeNull();
    });

    it('should save and retrieve subscription', async () => {
      const env = createMockEnv();
      await saveSubscription(env, 'user@test.com', {
        plan: 'base',
        status: 'active',
        gateway: 'stripe',
      });
      const sub = await getSubscription(env, 'user@test.com');
      expect(sub.plan).toBe('base');
      expect(sub.gateway).toBe('stripe');
    });
  });
});

// ═════════════════════════════════════════════════════════════════════
// PROVIDER-LEAK GUARD — Stripe URLs must not appear in payment-handler
// ═════════════════════════════════════════════════════════════════════

describe('payment-handler source — provider isolation', () => {
  it('does not contain any direct api.stripe.com references', () => {
    const src = readFileSync(
      new URL('../../src/workers/payment-handler.mjs', import.meta.url),
      'utf-8'
    );
    expect(src).not.toContain('api.stripe.com');
  });
});
