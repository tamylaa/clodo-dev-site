/**
 * AI Gate — Tests
 *
 * Validates subscription + credit gating logic for /api/ai/* routes.
 *
 * Key risks tested:
 * - Inactive subscription blocks AI requests
 * - Insufficient credits return 402
 * - Operation type classification from URL path
 * - User API key injection from settings
 * - Rate limiting for AI generation endpoints
 * - Billing warning header injection
 * - Service binding bypass (admin/service calls skip gating)
 * - POST auth enforcement
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockSessionUser = { email: 'user@test.com' };
let mockSubStatus = { active: true, remainingDays: 30 };
let mockCreditResult = { allowed: true, balance: 100, cost: 1 };
let mockRateLimitResult = { allowed: true, retryAfter: 0 };

vi.mock('../../src/workers/session.mjs', () => ({
  getSessionUser: vi.fn(async () => mockSessionUser),
  userSiteId: vi.fn((email) => `site-${email.replace('@', '-at-')}`),
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
  isServiceBindingOrAdmin: vi.fn(() => false),
  isAuthorizedAPIRequest: vi.fn(() => true),
  checkRateLimit: vi.fn(async () => mockRateLimitResult),
  corsHeaders: vi.fn(() => ({})),
  withCors: vi.fn((resp) => resp),
  jsonError: vi.fn((msg, status) => new Response(JSON.stringify({ error: msg }), { status })),
}));

vi.mock('../../src/workers/routes/api-routes.mjs', () => ({
  handleAIRoutes: vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })),
}));

vi.mock('../../src/api/payment-handler.mjs', () => ({
  checkSubscriptionStatus: vi.fn(async () => mockSubStatus),
  consumeCredits: vi.fn(async () => mockCreditResult),
}));

vi.mock('../../src/config/api-constants.mjs', () => ({
  AI_LIMITS: { RATE: { MAX_GENERATION_PER_HOUR: 5 } },
}));

vi.mock('../../src/utils/api-envelope.mjs', () => ({
  apiPaymentRequired: vi.fn((msg, url) => new Response(JSON.stringify({ error: msg, meta: { code: 'PAYMENT_REQUIRED' } }), { status: 402 })),
  apiForbidden: vi.fn((msg) => new Response(JSON.stringify({ error: msg }), { status: 403 })),
}));

const { handleAIRequest } = await import('../../src/auth/ai-gate.mjs');

// ── Helpers ──────────────────────────────────────────────────────────────────

function createRequest(path, options = {}) {
  const url = `https://app.example.com${path}`;
  const headers = new Headers(options.headers || {});
  if (!headers.has('referer')) {
    headers.set('referer', options.referer ?? 'https://app.example.com/my/cockpit');
  }
  return new Request(url, {
    method: options.method || 'GET',
    headers,
  });
}

function createEnv(overrides = {}) {
  return {
    KV_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
    },
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('handleAIRequest — Subscription Gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubStatus = { active: true, remainingDays: 30 };
    mockCreditResult = { allowed: true, balance: 100, cost: 1 };
    mockRateLimitResult = { allowed: true, retryAfter: 0 };
  });

  it('blocks requests when subscription is inactive', async () => {
    mockSubStatus = { active: false };
    const req = createRequest('/api/ai/chat');
    const resp = await handleAIRequest(req, createEnv(), null);

    expect(resp.status).toBe(402);
    const body = await resp.json();
    expect(body.meta?.code || body.error).toBeTruthy();
  });

  it('allows requests with active subscription + sufficient credits', async () => {
    const req = createRequest('/api/ai/chat');
    const resp = await handleAIRequest(req, createEnv(), null);

    expect(resp.status).toBe(200);
  });

  it('blocks when credits are insufficient', async () => {
    mockCreditResult = { allowed: false, balance: 0, cost: 1 };
    const req = createRequest('/api/ai/chat');
    const resp = await handleAIRequest(req, createEnv(), null);

    expect(resp.status).toBe(402);
    const body = await resp.json();
    expect(body.error).toContain('credit');
  });

  it('bypasses subscription and credit checks when FF_TEST_BILLING_BYPASS is true', async () => {
    mockSubStatus = { active: false, remainingDays: 0 };
    mockCreditResult = { allowed: false, balance: 0, cost: 1 };

    const { consumeCredits } = await import('../../src/api/payment-handler.mjs');
    const req = createRequest('/api/ai/chat');
    const resp = await handleAIRequest(
      req,
      createEnv({ FF_TEST_BILLING_BYPASS: 'true' }),
      null
    );

    expect(resp.status).toBe(200);
    expect(consumeCredits).not.toHaveBeenCalled();
  });

  it('supports scoped bypass using FF_TEST_BILLING_BYPASS_USERS allowlist', async () => {
    mockSubStatus = { active: false, remainingDays: 0 };
    mockCreditResult = { allowed: false, balance: 0, cost: 1 };

    const req = createRequest('/api/ai/chat');
    const resp = await handleAIRequest(
      req,
      createEnv({
        FF_TEST_BILLING_BYPASS: 'true',
        FF_TEST_BILLING_BYPASS_USERS: 'other@example.com,user@test.com',
      }),
      null
    );

    expect(resp.status).toBe(200);
  });
});

describe('handleAIRequest — Operation Classification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubStatus = { active: true, remainingDays: 30 };
    mockCreditResult = { allowed: true, balance: 100, cost: 1 };
  });

  it('classifies /api/ai/forecast as seo_forecast', async () => {
    const { consumeCredits } = await import('../../src/api/payment-handler.mjs');
    const req = createRequest('/api/ai/forecast');
    await handleAIRequest(req, createEnv(), null);

    expect(consumeCredits).toHaveBeenCalledWith(
      expect.anything(),
      'user@test.com',
      'seo_forecast',
      expect.objectContaining({
        requestId: expect.any(String),
        idempotencyKey: expect.stringContaining('ai:user@test.com:seo_forecast:'),
      })
    );
  });

  it('classifies /api/ai/rewrite as content_rewrite', async () => {
    const { consumeCredits } = await import('../../src/api/payment-handler.mjs');
    const req = createRequest('/api/ai/rewrite');
    await handleAIRequest(req, createEnv(), null);

    expect(consumeCredits).toHaveBeenCalledWith(
      expect.anything(),
      'user@test.com',
      'content_rewrite',
      expect.objectContaining({
        requestId: expect.any(String),
        idempotencyKey: expect.stringContaining('ai:user@test.com:content_rewrite:'),
      })
    );
  });

  it('classifies /api/ai/analysis as deep_analysis', async () => {
    const { consumeCredits } = await import('../../src/api/payment-handler.mjs');
    const req = createRequest('/api/ai/analysis');
    await handleAIRequest(req, createEnv(), null);

    expect(consumeCredits).toHaveBeenCalledWith(
      expect.anything(),
      'user@test.com',
      'deep_analysis',
      expect.objectContaining({
        requestId: expect.any(String),
        idempotencyKey: expect.stringContaining('ai:user@test.com:deep_analysis:'),
      })
    );
  });

  it('classifies /api/ai/analyze as deep_analysis', async () => {
    const { consumeCredits } = await import('../../src/api/payment-handler.mjs');
    const req = createRequest('/api/ai/analyze');
    await handleAIRequest(req, createEnv(), null);

    expect(consumeCredits).toHaveBeenCalledWith(
      expect.anything(),
      'user@test.com',
      'deep_analysis',
      expect.objectContaining({
        requestId: expect.any(String),
        idempotencyKey: expect.stringContaining('ai:user@test.com:deep_analysis:'),
      })
    );
  });

  it('classifies /api/ai/chat as ai_chat (default)', async () => {
    const { consumeCredits } = await import('../../src/api/payment-handler.mjs');
    const req = createRequest('/api/ai/chat');
    await handleAIRequest(req, createEnv(), null);

    expect(consumeCredits).toHaveBeenCalledWith(
      expect.anything(),
      'user@test.com',
      'ai_chat',
      expect.objectContaining({
        requestId: expect.any(String),
        idempotencyKey: expect.stringContaining('ai:user@test.com:ai_chat:'),
      })
    );
  });
});

describe('handleAIRequest — Billing Warnings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubStatus = { active: true, remainingDays: 30 };
    mockCreditResult = { allowed: true, balance: 100, cost: 1 };
  });

  it('sets billing warning when credits are low (1-5)', async () => {
    mockCreditResult = { allowed: true, balance: 3, cost: 1 };
    const req = createRequest('/api/ai/chat');
    await handleAIRequest(req, createEnv(), null);

    // The request object should have _billingWarnings attached
    expect(req._billingWarnings).toBeDefined();
    expect(req._billingWarnings.warnings).toContain('low_credits:3');
  });

  it('sets zero_credits warning when balance reaches 0', async () => {
    mockCreditResult = { allowed: true, balance: 0, cost: 1 };
    const req = createRequest('/api/ai/chat');
    await handleAIRequest(req, createEnv(), null);

    expect(req._billingWarnings.warnings).toContain('zero_credits');
  });

  it('sets expiring_soon warning when subscription expires within 3 days', async () => {
    mockSubStatus = { active: true, remainingDays: 2 };
    mockCreditResult = { allowed: true, balance: 100, cost: 1 };
    const req = createRequest('/api/ai/chat');
    await handleAIRequest(req, createEnv(), null);

    expect(req._billingWarnings.warnings).toContain('expiring_soon:2');
  });

  it('does not set warnings when credits and subscription are healthy', async () => {
    const req = createRequest('/api/ai/chat');
    await handleAIRequest(req, createEnv(), null);

    expect(req._billingWarnings).toBeUndefined();
  });
});

describe('handleAIRequest — Service Binding Bypass', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubStatus = { active: false }; // would block normal users
    mockCreditResult = { allowed: false, balance: 0, cost: 1 };
  });

  it('skips subscription check for service bindings', async () => {
    const { isServiceBindingOrAdmin } = await import('../../src/workers/middleware.mjs');
    isServiceBindingOrAdmin.mockReturnValue(true);

    const req = createRequest('/api/ai/chat', {
      referer: 'https://app.example.com/my/cockpit',
    });
    const resp = await handleAIRequest(req, createEnv(), null);

    // Should pass through to AI routes handler (200)
    expect(resp.status).toBe(200);
  });

  it('skips subscription check for non-cockpit referer', async () => {
    const req = createRequest('/api/ai/chat', {
      referer: 'https://app.example.com/admin/dashboard', // no /my
    });
    const resp = await handleAIRequest(req, createEnv(), null);

    // No cockpit referer = no subscription check
    expect(resp.status).toBe(200);
  });
});

describe('handleAIRequest — Rate Limiting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubStatus = { active: true, remainingDays: 30 };
    mockCreditResult = { allowed: true, balance: 100, cost: 1 };
  });

  it('rate limits /api/ai/generate-forecasts POST', async () => {
    mockRateLimitResult = { allowed: false, retryAfter: 600 };
    const { isAuthorizedAPIRequest } = await import('../../src/workers/middleware.mjs');
    isAuthorizedAPIRequest.mockReturnValue(true);

    const req = createRequest('/api/ai/generate-forecasts', { method: 'POST' });
    const resp = await handleAIRequest(req, createEnv(), null);

    expect(resp.status).toBe(429);
  });

  it('rate limits /api/ai/generate-rewrites POST', async () => {
    mockRateLimitResult = { allowed: false, retryAfter: 300 };
    const { isAuthorizedAPIRequest } = await import('../../src/workers/middleware.mjs');
    isAuthorizedAPIRequest.mockReturnValue(true);

    const req = createRequest('/api/ai/generate-rewrites', { method: 'POST' });
    const resp = await handleAIRequest(req, createEnv(), null);

    expect(resp.status).toBe(429);
  });

  it('rejects unauthorized POST requests', async () => {
    const { isAuthorizedAPIRequest, isServiceBindingOrAdmin } = await import('../../src/workers/middleware.mjs');
    isAuthorizedAPIRequest.mockReturnValue(false);
    isServiceBindingOrAdmin.mockReturnValue(false);

    const req = createRequest('/api/ai/chat', { method: 'POST' });
    const resp = await handleAIRequest(req, createEnv(), null);

    expect(resp.status).toBe(401);
  });
});

describe('handleAIRequest — User API Key Injection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubStatus = { active: true, remainingDays: 30 };
    mockCreditResult = { allowed: true, balance: 100, cost: 1 };
  });

  it('injects user AI API key from settings when present', async () => {
    const env = createEnv();
    env.KV_ANALYTICS.get.mockImplementation(async (key, type) => {
      if (key.startsWith('user-settings:') && type === 'json') {
        return { aiApiKey: 'sk-user-custom-key-123' };
      }
      return null;
    });

    const req = createRequest('/api/ai/chat');
    await handleAIRequest(req, env, null);

    expect(req._userAiApiKey).toBe('sk-user-custom-key-123');
  });

  it('does not inject key when user has no custom API key', async () => {
    const req = createRequest('/api/ai/chat');
    await handleAIRequest(req, createEnv(), null);

    expect(req._userAiApiKey).toBeUndefined();
  });
});
