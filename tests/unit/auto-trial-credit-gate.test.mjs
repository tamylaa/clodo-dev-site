import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mock KV ──────────────────────────────────────────────────────────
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
  let fulfillPurchase, getSubscription;
  let consumeCredits, addCredits;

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

    const creds = await env.KV_ANALYTICS.get(`credits:${email}`, 'json');
    expect(creds.balance).toBe(20);
    expect(creds.totalBonuses).toBe(20);
    expect(creds.totalUsed).toBe(0);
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

    const creds = await env.KV_ANALYTICS.get(`credits:${email}`, 'json');
    expect(creds.balance).toBe(70); // 20 bonus + 50 purchased
    expect(creds.totalBonuses).toBe(20);
    expect(creds.totalPurchased).toBe(50);
  });

  it('should track credit history', async () => {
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

    const creds = await env.KV_ANALYTICS.get(`credits:${email}`, 'json');
    expect(creds.history).toBeDefined();
    expect(creds.history.length).toBeGreaterThan(0);
    expect(creds.history[0].type).toBe('credit');
    expect(creds.history[0].amount).toBe(20);
  });
});
