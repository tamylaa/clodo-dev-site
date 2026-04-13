import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createReadStream } from 'node:fs';

// Reset modules so each test suite gets a fresh circuit breaker registry
// (billing-adapter uses module-level getCircuitBreaker which is cached by name)

let createBillingAdapter;
let resetAllBreakers;

beforeEach(async () => {
  vi.resetModules();
  // Re-import after module reset so circuit breaker state is clean
  const adapterMod = await import('@internal/cloudflare-wl-platform/billing');
  createBillingAdapter = adapterMod.createBillingAdapter;
  const cbMod = await import('../../src/utils/circuit-breaker.mjs');
  resetAllBreakers = cbMod.resetAllBreakers;
  resetAllBreakers();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
  return {
    STRIPE_SECRET_KEY: 'sk_test_abc123',
    ...overrides,
  };
}

function makeStripeOkResponse(body) {
  return Promise.resolve({
    ok: true,
    json: () => Promise.resolve(body),
  });
}

function makeStripeErrorResponse(stripeErrorMessage) {
  return Promise.resolve({
    ok: false,
    json: () =>
      Promise.resolve({
        error: { message: stripeErrorMessage, type: 'card_error', code: 'card_declined' },
      }),
  });
}

function makeStripeEmptyErrorResponse() {
  return Promise.resolve({
    ok: false,
    json: () => Promise.reject(new Error('body not json')),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Factory — provider selection
// ─────────────────────────────────────────────────────────────────────────────

describe('createBillingAdapter — provider selection', () => {
  it('returns an adapter with createCheckoutSession and createPortalSession when BILLING_PROVIDER is stripe', () => {
    const adapter = createBillingAdapter(makeEnv({ BILLING_PROVIDER: 'stripe' }));
    expect(typeof adapter.createCheckoutSession).toBe('function');
    expect(typeof adapter.createPortalSession).toBe('function');
  });

  it('defaults to stripe when BILLING_PROVIDER is undefined', () => {
    const adapter = createBillingAdapter(makeEnv());
    expect(typeof adapter.createCheckoutSession).toBe('function');
    expect(typeof adapter.createPortalSession).toBe('function');
  });

  it('throws with a descriptive message for an unknown provider', () => {
    expect(() => createBillingAdapter(makeEnv({ BILLING_PROVIDER: 'paypal' }))).toThrow(
      'Unknown billing provider: paypal'
    );
  });

  it('throws for any non-stripe string provider', () => {
    expect(() => createBillingAdapter(makeEnv({ BILLING_PROVIDER: 'adyen' }))).toThrow(
      /Unknown billing provider/
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// createCheckoutSession
// ─────────────────────────────────────────────────────────────────────────────

describe('createBillingAdapter — createCheckoutSession', () => {
  it('calls the correct Stripe endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://checkout.stripe.com/pay/cs_test_123', id: 'cs_test_123' })
    );
    const adapter = createBillingAdapter(makeEnv());
    await adapter.createCheckoutSession({
      email: 'buyer@example.com',
      amount: 999,
      currency: 'usd',
      name: 'Growth Plan',
      description: '1 month Growth',
      metadata: { user_email: 'buyer@example.com', purchase_type: 'tier' },
      returnUrl: 'https://app.example.com/my/billing',
    });

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toContain('/checkout/sessions');
    expect(url).toContain('api.stripe.com');
  });

  it('sends Bearer Authorization header with the configured key', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://checkout.stripe.com/pay/cs_1', id: 'cs_1' })
    );
    const adapter = createBillingAdapter(makeEnv({ STRIPE_SECRET_KEY: 'sk_test_mykey' }));
    await adapter.createCheckoutSession({
      email: 'a@b.com',
      amount: 100,
      currency: 'usd',
      name: 'Test',
      description: 'Test',
      metadata: {},
      returnUrl: 'https://app.example.com/billing',
    });

    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers['Authorization']).toBe('Bearer sk_test_mykey');
    expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
  });

  it('encodes metadata fields in the request body', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://checkout.stripe.com/pay/cs_2', id: 'cs_2' })
    );
    const adapter = createBillingAdapter(makeEnv());
    await adapter.createCheckoutSession({
      email: 'meta@test.com',
      amount: 500,
      currency: 'usd',
      name: 'Starter',
      description: '30 days',
      metadata: {
        user_email: 'meta@test.com',
        purchase_type: 'tier',
        tier: 'starter',
        period: 'monthly',
        duration_days: '30',
        credits: '0',
        coupon: '',
      },
      returnUrl: 'https://app.test/billing',
    });

    const [, init] = fetchSpy.mock.calls[0];
    const body = init.body;
    expect(body).toContain('metadata[user_email]=meta%40test.com');
    expect(body).toContain('metadata[purchase_type]=tier');
    expect(body).toContain('metadata[tier]=starter');
    expect(body).toContain('metadata[period]=monthly');
  });

  it('returns the session url and id from the Stripe response', async () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://checkout.stripe.com/pay/cs_xyz', id: 'cs_xyz' })
    );
    const adapter = createBillingAdapter(makeEnv());
    const result = await adapter.createCheckoutSession({
      email: 'u@u.com',
      amount: 100,
      currency: 'usd',
      name: 'X',
      description: 'Y',
      metadata: {},
      returnUrl: 'https://app/billing',
    });

    expect(result.url).toBe('https://checkout.stripe.com/pay/cs_xyz');
    expect(result.id).toBe('cs_xyz');
  });

  it('throws when Stripe returns a non-2xx response with a message', async () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeErrorResponse('Your card was declined.')
    );
    const adapter = createBillingAdapter(makeEnv());
    await expect(
      adapter.createCheckoutSession({
        email: 'err@test.com',
        amount: 100,
        currency: 'usd',
        name: 'X',
        description: 'Y',
        metadata: {},
        returnUrl: 'https://app/billing',
      })
    ).rejects.toThrow('Your card was declined.');
  });

  it('throws a fallback message when non-2xx Stripe body is unparseable', async () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(makeStripeEmptyErrorResponse());
    const adapter = createBillingAdapter(makeEnv());
    await expect(
      adapter.createCheckoutSession({
        email: 'err2@test.com',
        amount: 100,
        currency: 'usd',
        name: 'X',
        description: 'Y',
        metadata: {},
        returnUrl: 'https://app/billing',
      })
    ).rejects.toThrow('Failed to create checkout session');
  });

  it('throws when STRIPE_SECRET_KEY is not configured', async () => {
    const adapter = createBillingAdapter(makeEnv({ STRIPE_SECRET_KEY: undefined }));
    await expect(
      adapter.createCheckoutSession({
        email: 'a@b.com',
        amount: 100,
        currency: 'usd',
        name: 'X',
        description: 'Y',
        metadata: {},
        returnUrl: 'https://app/billing',
      })
    ).rejects.toThrow('Stripe is not configured');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// createPortalSession
// ─────────────────────────────────────────────────────────────────────────────

describe('createBillingAdapter — createPortalSession', () => {
  it('calls the correct Stripe endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://billing.stripe.com/session/p_test_abc' })
    );
    const adapter = createBillingAdapter(makeEnv());
    await adapter.createPortalSession({
      customerId: 'cus_test123',
      returnUrl: 'https://app.example.com/my/billing',
    });

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toContain('/billing_portal/sessions');
    expect(url).toContain('api.stripe.com');
  });

  it('sends Bearer Authorization header with the configured key', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://billing.stripe.com/session/p_1' })
    );
    const adapter = createBillingAdapter(makeEnv({ STRIPE_SECRET_KEY: 'sk_test_portalkey' }));
    await adapter.createPortalSession({ customerId: 'cus_1', returnUrl: 'https://app/billing' });

    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers['Authorization']).toBe('Bearer sk_test_portalkey');
  });

  it('includes customerId and returnUrl in the request body', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://billing.stripe.com/session/p_2' })
    );
    const adapter = createBillingAdapter(makeEnv());
    await adapter.createPortalSession({
      customerId: 'cus_portal456',
      returnUrl: 'https://app.example.com/my/billing',
    });

    const [, init] = fetchSpy.mock.calls[0];
    expect(init.body).toContain('customer=cus_portal456');
    expect(init.body).toContain('return_url=');
  });

  it('returns the portal url from the Stripe response', async () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeOkResponse({ url: 'https://billing.stripe.com/session/p_live_xyz' })
    );
    const adapter = createBillingAdapter(makeEnv());
    const result = await adapter.createPortalSession({
      customerId: 'cus_abc',
      returnUrl: 'https://app/billing',
    });
    expect(result.url).toBe('https://billing.stripe.com/session/p_live_xyz');
  });

  it('throws when Stripe returns a non-2xx response', async () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      makeStripeErrorResponse('Customer not found.')
    );
    const adapter = createBillingAdapter(makeEnv());
    await expect(
      adapter.createPortalSession({ customerId: 'cus_bad', returnUrl: 'https://app/billing' })
    ).rejects.toThrow('Customer not found.');
  });

  it('throws a fallback message when non-2xx portal body is unparseable', async () => {
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(makeStripeEmptyErrorResponse());
    const adapter = createBillingAdapter(makeEnv());
    await expect(
      adapter.createPortalSession({ customerId: 'cus_x', returnUrl: 'https://app/billing' })
    ).rejects.toThrow('Failed to create portal session');
  });

  it('throws when STRIPE_SECRET_KEY is not configured', async () => {
    const adapter = createBillingAdapter(makeEnv({ STRIPE_SECRET_KEY: undefined }));
    await expect(
      adapter.createPortalSession({ customerId: 'cus_x', returnUrl: 'https://app/billing' })
    ).rejects.toThrow('Stripe is not configured');
  });
});
