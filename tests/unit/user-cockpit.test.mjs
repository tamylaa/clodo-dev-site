import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock dependencies before importing handler ─────────────────────────
vi.mock('../../src/workers/session.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => null),
    getRememberedEmail: vi.fn(async () => null),
  };
});

vi.mock('../../src/render/shared/auth-gate-entry.mjs', () => ({
  serveAuthGatePage: vi.fn((req, opts) => {
    const body = opts?.rememberedEmail ? 'welcome-back' : 'auth-gate';
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html' } });
  })
}));

vi.mock('../../src/render/shared/loading-entry.mjs', () => ({
  serveLoadingPage: vi.fn((workerUrl, siteDomain, siteUrl) => {
    return new Response('loading-interstitial', { status: 200, headers: { 'Content-Type': 'text/html' } });
  })
}));

vi.mock('../../src/api/payment-handler.mjs', () => ({
  checkSubscriptionStatus: vi.fn(async () => ({ plan: 'trial', creditsRemaining: 20 }))
}));

vi.mock('../../src/assets/cockpit-ui-components.mjs', () => ({
  buildSetupStatusBanner: vi.fn(() => ''),
  buildCreditBadge: vi.fn(() => ''),
  buildSupportFooter: vi.fn(() => ''),
  buildUpgradeNudge: vi.fn(() => ''),
}));

vi.mock('../../src/render/shared/user-pages.mjs', () => ({
  serveSitePickerPage: vi.fn(),
}));

vi.mock('../../src/materialization/cockpit-precompute.mjs', () => ({
  precomputeAndCache: vi.fn(async () => { }),
  loadPrecomputed: vi.fn(async () => null),
  isPrecomputedCompatible: vi.fn(() => true),
}));

vi.mock('../../src/validation/schemas.mjs', () => ({
  CockpitQueryParamsSchema: {
    parse: (p) => p
  }
}));

import { handleUserCockpit } from '../../src/api/user-cockpit-handler.mjs';
import { getSessionUser, getRememberedEmail } from '../../src/workers/session.mjs';
import { serveAuthGatePage } from '../../src/render/shared/auth-gate-entry.mjs';
import { serveLoadingPage } from '../../src/render/shared/loading-entry.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeRequest(path = '/my', cookies = '') {
  return new Request(`https://visibility.clodo.dev${path}`, {
    headers: new Headers(cookies ? { Cookie: cookies } : {})
  });
}

function makeKV(store = new Map()) {
  return {
    get: vi.fn(async (key, type) => {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    }),
    put: vi.fn(async () => { }),
    delete: vi.fn(async () => { }),
    list: vi.fn(async () => ({ keys: [] }))
  };
}

function makeEnv(overrides = {}) {
  return {
    KV_ANALYTICS: makeKV(),
    SITE_URL: 'https://visibility.clodo.dev',
    ...overrides,
  };
}

const tenant = {
  siteId: 'test-site',
  getSiteUrl: () => 'https://test.com',
  getOAuthConfig: () => ({}),
};

const ctx = { waitUntil: vi.fn() };

// ── Tests ────────────────────────────────────────────────────────────────

describe('user-cockpit.mjs', () => {

  beforeEach(() => {
    vi.clearAllMocks();
    getSessionUser.mockResolvedValue(null);
    getRememberedEmail.mockResolvedValue(null);
  });

  describe('No session, no remember cookie → auth gate', () => {
    it('shows full auth gate page', async () => {
      const resp = await handleUserCockpit(makeRequest(), makeEnv(), tenant, ctx);
      const body = await resp.text();
      expect(body).toBe('auth-gate');
      expect(serveAuthGatePage).toHaveBeenCalledWith(
        expect.any(Request),
        expect.objectContaining({ rememberedEmail: null })
      );
    });
  });

  describe('No session, with remember cookie → welcome-back page', () => {
    it('passes rememberedEmail to serveAuthGatePage', async () => {
      getRememberedEmail.mockResolvedValue('user@example.com');

      const resp = await handleUserCockpit(makeRequest(), makeEnv(), tenant, ctx);
      const body = await resp.text();
      expect(body).toBe('welcome-back');
      expect(serveAuthGatePage).toHaveBeenCalledWith(
        expect.any(Request),
        expect.objectContaining({ rememberedEmail: 'user@example.com' })
      );
    });
  });
});
