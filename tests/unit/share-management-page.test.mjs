/**
 * Tests for share-management-page.mjs — authenticated owner UI for managing shares.
 *
 * Covers:
 *   - Auth gate (unauthenticated users get redirected)
 *   - Page rendering with correct tier info, quota display, scope/role options
 *   - Existing shares rendered with correct status badges
 *   - Tier-based UI constraints (disabled scopes/roles for lower tiers)
 *   - Empty state display
 *   - Copy, revoke, pause/resume button rendering
 *   - Access count display
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock dependencies ────────────────────────────────────────────────

vi.mock('../../src/workers/session.mjs', () => ({
  getSessionUser: vi.fn(),
}));

vi.mock('../../src/workers/payment-handler.mjs', () => ({
  checkSubscriptionStatus: vi.fn(async () => ({ active: true, plan: 'growth' })),
}));

vi.mock('../../src/workers/tier-gate.mjs', () => ({
  resolveEffectiveTier: vi.fn(() => 'growth'),
}));

vi.mock('../../src/workers/auth-gate-page.mjs', () => ({
  serveAuthGatePage: vi.fn(() => new Response('login-required', { status: 200 })),
}));

vi.mock('../../src/sharing/share-token-manager.mjs', () => ({
  listShares: vi.fn(async () => []),
}));

vi.mock('@internal/cloudflare-wl-platform/brand', () => ({
  resolveBrand: vi.fn(() => ({ productName: 'TestBrand', primaryColor: '#3b82f6' })),
  PLATFORM_DEFAULTS: {
    productName: 'Visibility Engine',
    primaryColor: '#3b82f6',
    accentHoverColor: '#2563eb',
  },
}));

vi.mock('../../src/config/page-nav.mjs', () => ({
  buildNavLinks: vi.fn(() => []),
}));

vi.mock('../../src/utils/sanitize.mjs', () => ({
  escapeHtml: vi.fn((s) => s || ''),
  escapeJsString: vi.fn((s) => s || ''),
}));

import { handleShareManagementPage } from '../../src/sharing/share-management-page.mjs';
import { getSessionUser } from '../../src/workers/session.mjs';
import { checkSubscriptionStatus } from '../../src/workers/payment-handler.mjs';
import { resolveEffectiveTier } from '../../src/workers/tier-gate.mjs';
import { serveAuthGatePage } from '../../src/workers/auth-gate-page.mjs';
import { listShares } from '../../src/sharing/share-token-manager.mjs';

// ── Helpers ───────────────────────────────────────────────────────────

function createEnv() {
  return {
    KV_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => { }),
    },
  };
}

function makeRequest(path = '/my/shares') {
  return new Request(`https://visibility.clodo.dev${path}`, {
    method: 'GET',
    headers: new Headers({ Cookie: 'session=test123' }),
  });
}

function makeTenant(overrides = {}) {
  return {
    siteId: 'test-site',
    domain: 'example.com',
    getBrand: () => ({ productName: 'Visibility Engine', primaryColor: '#3b82f6' }),
    getBranding: () => ({ productName: 'Visibility Engine', primaryColor: '#3b82f6' }),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('share-management-page.mjs', () => {

  // ─── Auth ──────────────────────────────────────────────────────────

  describe('authentication', () => {
    it('redirects unauthenticated users to auth gate', async () => {
      getSessionUser.mockResolvedValue(null);

      const req = makeRequest();
      const resp = await handleShareManagementPage(req, createEnv(), makeTenant());

      expect(serveAuthGatePage).toHaveBeenCalled();
    });

    it('proceeds for authenticated users', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const req = makeRequest();
      const resp = await handleShareManagementPage(req, createEnv(), makeTenant());

      expect(resp.status).toBe(200);
      expect(serveAuthGatePage).not.toHaveBeenCalled();
    });
  });

  // ─── Page rendering ────────────────────────────────────────────────

  describe('page rendering', () => {
    it('returns HTML with correct Content-Type', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());

      expect(resp.headers.get('Content-Type')).toContain('text/html');
      expect(resp.headers.get('Cache-Control')).toContain('no-store');
    });

    it('displays tier badge', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      resolveEffectiveTier.mockReturnValue('growth');
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('growth');
      expect(html).toContain('tier-badge');
    });

    it('shows quota usage (active/max)', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      resolveEffectiveTier.mockReturnValue('growth');
      listShares.mockResolvedValue([
        { status: 'active', token: 'vs_1', scopes: ['pulse'], role: 'viewer', label: 'A', createdAt: Date.now(), expiresAt: Date.now() + 1e6 },
        { status: 'active', token: 'vs_2', scopes: ['pulse'], role: 'viewer', label: 'B', createdAt: Date.now(), expiresAt: Date.now() + 1e6 },
        { status: 'revoked', token: 'vs_3', scopes: ['pulse'], role: 'viewer', label: 'C', createdAt: Date.now(), expiresAt: Date.now() + 1e6 },
      ]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      // 2 active out of 10 (growth tier limit)
      expect(html).toContain('2 of 10');
    });

    it('shows empty state when no shares exist', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('No share links yet');
    });

    it('renders share rows with status badges', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([
        {
          status: 'active', token: 'vs_active1', scopes: ['pulse', 'action'],
          role: 'viewer', label: 'SEO Writer', createdAt: Date.now() - 86400000,
          expiresAt: Date.now() + 86400000 * 7, accessCount: 5,
        },
        {
          status: 'paused', token: 'vs_paused1', scopes: ['pulse'],
          role: 'viewer', label: 'Paused Share', createdAt: Date.now() - 86400000 * 3,
          expiresAt: Date.now() + 86400000, accessCount: 0,
        },
        {
          status: 'expired', token: 'vs_expired1', scopes: ['explore'],
          role: 'collaborator', label: 'Old Share', createdAt: Date.now() - 86400000 * 60,
          expiresAt: Date.now() - 86400000, accessCount: 12,
        },
      ]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('SEO Writer');
      expect(html).toContain('status-active');
      expect(html).toContain('Paused Share');
      expect(html).toContain('status-paused');
      expect(html).toContain('Old Share');
      expect(html).toContain('status-expired');
      expect(html).toContain('5 views');
      expect(html).toContain('12 views');
    });

    it('shows copy/pause/revoke buttons for active shares', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([{
        status: 'active', token: 'vs_active1', scopes: ['pulse'],
        role: 'viewer', label: 'Active Share', createdAt: Date.now(),
        expiresAt: Date.now() + 86400000,
      }]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('Copy');
      expect(html).toContain('Pause');
      expect(html).toContain('Revoke');
    });

    it('shows resume button for paused shares', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([{
        status: 'paused', token: 'vs_paused1', scopes: ['pulse'],
        role: 'viewer', label: 'Paused', createdAt: Date.now(),
        expiresAt: Date.now() + 86400000,
      }]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('Resume');
    });

    it('hides action buttons for expired/revoked shares', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([{
        status: 'expired', token: 'vs_exp1', scopes: ['pulse'],
        role: 'viewer', label: 'Expired', createdAt: Date.now() - 86400000 * 30,
        expiresAt: Date.now() - 86400000,
      }]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      // For expired shares, no inline action buttons are rendered in the share row
      // (copyShareUrl function definition still exists globally in the script tag)
      expect(html).not.toContain("copyShareUrl('vs_exp1')");
      expect(html).not.toContain("revokeShareLink('vs_exp1')");
    });
  });

  // ─── Tier-based UI constraints ─────────────────────────────────────

  describe('tier-based constraints', () => {
    it('disables create button when quota reached', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      resolveEffectiveTier.mockReturnValue('free'); // free = 1 active
      listShares.mockResolvedValue([{
        status: 'active', token: 'vs_1', scopes: ['pulse'],
        role: 'viewer', label: 'One', createdAt: Date.now(),
        expiresAt: Date.now() + 86400000,
      }]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('disabled');
      expect(html).toContain('Share limit reached');
    });

    it('includes scope checkboxes with disabled for higher-tier scopes', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      resolveEffectiveTier.mockReturnValue('starter'); // starter = pulse + action only
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      // pulse and action should be enabled, explore/ai/report should be disabled
      expect(html).toContain('Pulse');
      expect(html).toContain('Action');
      expect(html).toContain('Explore');
      expect(html).toContain('AI');
      // Disabled options appear for higher scopes
      expect(html).toContain('disabled');
    });

    it('shows correct expiry options for tier', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      resolveEffectiveTier.mockReturnValue('free'); // free = SHORT (7 days) max
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('7 days');
      // Should NOT include 30/90/365 options
      expect(html).not.toContain('30 days');
      expect(html).not.toContain('90 days');
      expect(html).not.toContain('1 year');
    });
  });

  // ─── Client-side scripts ──────────────────────────────────────────

  describe('client-side functionality', () => {
    it('includes create share form handler', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('createShare');
      expect(html).toContain('create-share-form');
    });

    it('includes copy URL function', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('copyShareUrl');
      expect(html).toContain('clipboard');
    });

    it('includes revoke confirmation dialog', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('revokeShareLink');
      expect(html).toContain('confirm');
    });

    it('includes toast notification system', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('showToast');
      expect(html).toContain('toast');
    });
  });

  // ─── Navigation ───────────────────────────────────────────────────

  describe('navigation', () => {
    it('includes link back to cockpit', async () => {
      getSessionUser.mockResolvedValue({ email: 'alice@example.com' });
      listShares.mockResolvedValue([]);

      const resp = await handleShareManagementPage(makeRequest(), createEnv(), makeTenant());
      const html = await resp.text();

      expect(html).toContain('Cockpit');
      expect(html).toContain('/my');
    });
  });
});
