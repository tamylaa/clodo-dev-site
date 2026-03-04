import { describe, it, expect, vi, beforeEach } from 'vitest'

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

// ── Mock KV (still needed for non-credit KV usage) ──────────────────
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

function createMockEnv() {
  return {
    DB: createMockD1(),
    KV_ANALYTICS: createMockKV(),
    KV_HISTORY: createMockKV(),
    EMAIL_PROVIDER: 'brevo',
    BREVO_API_KEY: 'xkeysib-test-123',
    APP_URL: 'https://app.clodo.dev',
  };
}


// ═════════════════════════════════════════════════════════════════════
// AUTO-TRIAL ACTIVATION (unit-tests the logic flow)
// ═════════════════════════════════════════════════════════════════════

describe('Auto-Trial Activation Flow', () => {
  let fulfillPurchase, getSubscription;

  beforeEach(async () => {
    vi.resetModules();
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    const mod = await import('../../src/workers/payment-handler.mjs');
    fulfillPurchase = mod.fulfillPurchase;
    getSubscription = mod.getSubscription;
  });

  it('should activate trial for a brand-new user', async () => {
    const env = createMockEnv();
    const email = 'new@test.com';

    // Simulate the OAuth handler auto-trial logic
    const existingSub = await getSubscription(env, email);
    expect(existingSub).toBeNull();

    // Guard passes: no existing sub
    if (!existingSub || (!existingSub.trialUsed && existingSub.plan !== 'base')) {
      await fulfillPurchase(env, email, {
        purchaseType: 'trial',
        durationDays: 14,
        gateway: 'auto',
        paymentId: `auto-trial-${Date.now()}`,
        amount: 0,
        currency: 'USD',
        method: 'auto',
        coupon: 'FREETRIAL',
      });
    }

    const sub = await getSubscription(env, email);
    expect(sub.plan).toBe('trial');
    expect(sub.trialUsed).toBe(true);
    expect(sub.status).toBe('active');
  });

  it('should skip trial for user who already used trial', async () => {
    const env = createMockEnv();
    const email = 'used@test.com';

    // First trial
    await fulfillPurchase(env, email, {
      purchaseType: 'trial',
      durationDays: 14,
      gateway: 'auto',
      paymentId: 'trial-1',
      amount: 0,
      currency: 'USD',
      coupon: 'FREETRIAL',
    });

    // Now simulate the guard check
    const existingSub = await getSubscription(env, email);
    expect(existingSub.trialUsed).toBe(true);

    // Guard should fail: trialUsed is true
    const shouldActivate = !existingSub || (!existingSub.trialUsed && existingSub.plan !== 'base');
    expect(shouldActivate).toBe(false);
  });

  it('should skip trial for user on base plan', async () => {
    const env = createMockEnv();
    const email = 'pro@test.com';

    // Activate base plan
    await fulfillPurchase(env, email, {
      purchaseType: 'base',
      period: 'monthly',
      gateway: 'stripe',
      paymentId: 'pay_123',
      amount: 500,
      currency: 'USD',
    });

    const existingSub = await getSubscription(env, email);
    expect(existingSub.plan).toBe('base');

    // Guard: plan is 'base' so trial should be skipped
    const shouldActivate = !existingSub || (!existingSub.trialUsed && existingSub.plan !== 'base');
    expect(shouldActivate).toBe(false);
  });

  it('FREETRIAL coupon makes trial completely free ($0)', async () => {
    const env = createMockEnv();
    const email = 'free@test.com';

    await fulfillPurchase(env, email, {
      purchaseType: 'trial',
      durationDays: 14,
      gateway: 'auto',
      paymentId: `auto-trial-${Date.now()}`,
      amount: 0,
      currency: 'USD',
      method: 'auto',
      coupon: 'FREETRIAL',
    });

    const sub = await getSubscription(env, email);
    expect(sub.lastPayment.amount).toBe(0);
    expect(sub.couponUsed).toBe('FREETRIAL');
  });
});


// ═════════════════════════════════════════════════════════════════════
// AI CREDIT GATE (unit-tests credit consumption logic)
// ═════════════════════════════════════════════════════════════════════

describe('AI Credit Gate', () => {
  let fulfillPurchase, getSubscription, getCredits;

  beforeEach(async () => {
    vi.resetModules();
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    const mod = await import('../../src/workers/payment-handler.mjs');
    fulfillPurchase = mod.fulfillPurchase;
    getSubscription = mod.getSubscription;
    // consumeCredits and addCredits are not exported, but fulfillPurchase adds credits
    // We test the credit balance impact through fulfillPurchase
  });

  it('should have 20 credits after trial activation', async () => {
    const env = createMockEnv();
    const email = 'trial@test.com';

    await fulfillPurchase(env, email, {
      purchaseType: 'trial',
      durationDays: 14,
      gateway: 'auto',
      paymentId: 'trial-1',
      amount: 0,
      currency: 'USD',
      coupon: 'FREETRIAL',
    });

    // D1-backed: check balance through the mock's internal state
    const balance = env.DB._data.credit_balance.get(email);
    expect(balance).toBeDefined();
    expect(balance.balance).toBe(20);
  });

  it('should accumulate credits from pack purchase', async () => {
    const env = createMockEnv();
    const email = 'buyer@test.com';

    // Trial gives 20 bonus credits
    await fulfillPurchase(env, email, {
      purchaseType: 'trial',
      durationDays: 14,
      gateway: 'auto',
      paymentId: 'trial-1',
      amount: 0,
      currency: 'USD',
      coupon: 'FREETRIAL',
    });

    // Buy 50 more credits
    await fulfillPurchase(env, email, {
      purchaseType: 'credits',
      credits: 50,
      gateway: 'stripe',
      paymentId: 'pay_c1',
      amount: 200,
      currency: 'USD',
    });

    const balance = env.DB._data.credit_balance.get(email);
    expect(balance.balance).toBe(70); // 20 bonus + 50 purchased
  });

  it('should track credit history in D1', async () => {
    const env = createMockEnv();
    const email = 'hist@test.com';

    await fulfillPurchase(env, email, {
      purchaseType: 'trial',
      durationDays: 14,
      gateway: 'auto',
      paymentId: 'trial-1',
      amount: 0,
      currency: 'USD',
      coupon: 'FREETRIAL',
    });

    // D1 credits table should have a transaction record
    const txns = env.DB._data.credits.filter(c => c.userId === email);
    expect(txns.length).toBeGreaterThan(0);
    expect(txns[0].amount).toBe(20);
  });
});
