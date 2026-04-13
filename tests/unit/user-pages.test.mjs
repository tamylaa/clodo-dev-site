/**
 * Tests — User Pages (site picker + enterprise inquiry)
 *
 * Two functions: serveSitePickerPage (pure HTML) and handleEnterpriseInquiry (POST).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/utils/sanitize.mjs', () => ({
  escapeHtml: vi.fn((s) => s),
  sanitizeUrl: vi.fn((s) => s),
}));

vi.mock('@internal/cloudflare-wl-platform/brand', () => ({
  PLATFORM_DEFAULTS: { productName: 'TestProduct' },
}));

vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: { OAUTH_TOKEN: 86400 },
}));

import { serveSitePickerPage, handleEnterpriseInquiry } from '../../src/workers/user-pages.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeRequest(path = '/my/pick-site', options = {}) {
  return new Request(`https://visibility.clodo.dev${path}`, options);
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
  };
}

function makeEnv(overrides = {}) {
  return { KV_ANALYTICS: makeKV(), ...overrides };
}

// ═══════════════════════════════════════════════════════════════════════
// serveSitePickerPage
// ═══════════════════════════════════════════════════════════════════════

describe('serveSitePickerPage', () => {
  const sites = [
    { siteUrl: 'https://example.com/', permissionLevel: 'siteOwner' },
    { siteUrl: 'sc-domain:example.org', permissionLevel: 'siteFullUser' },
  ];

  it('returns HTML response', () => {
    const resp = serveSitePickerPage(makeRequest(), {}, sites);
    expect(resp.status).toBe(200);
    expect(resp.headers.get('Content-Type')).toBe('text/html');
    expect(resp.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('renders one card per site', async () => {
    const resp = serveSitePickerPage(makeRequest(), {}, sites);
    const html = await resp.text();
    expect(html).toContain('example.com');
    expect(html).toContain('example.org');
  });

  it('strips protocol from siteUrl for display', async () => {
    const resp = serveSitePickerPage(makeRequest(), {}, sites);
    const html = await resp.text();
    // sc-domain: prefix should be stripped
    expect(html).toContain('example.org');
    // https:// prefix and trailing slash should be stripped
    expect(html).toContain('example.com');
  });

  it('uses globe icon for sc-domain: and link icon for https', async () => {
    const resp = serveSitePickerPage(makeRequest(), {}, sites);
    const html = await resp.text();
    expect(html).toContain('🌐'); // sc-domain
    expect(html).toContain('🔗'); // https
  });

  it('renders links to /my?site=<encoded>', async () => {
    const resp = serveSitePickerPage(makeRequest(), {}, sites);
    const html = await resp.text();
    expect(html).toContain(`/my?site=${encodeURIComponent('https://example.com/')}`);
    expect(html).toContain(`/my?site=${encodeURIComponent('sc-domain:example.org')}`);
  });

  it('renders permission level', async () => {
    const resp = serveSitePickerPage(makeRequest(), {}, sites);
    const html = await resp.text();
    expect(html).toContain('siteOwner');
    expect(html).toContain('siteFullUser');
  });

  it('marks selected site when selectedSiteUrl is provided', async () => {
    const resp = serveSitePickerPage(makeRequest(), {}, sites, undefined, 'https://example.com/');
    const html = await resp.text();
    expect(html).toContain('site-card-selected');
    expect(html).toContain('site-active-pill');
    expect(html).toContain('Current');
  });

  it('uses custom brand productName in title', async () => {
    const brand = { productName: 'MyBrand' };
    const resp = serveSitePickerPage(makeRequest(), {}, sites, brand);
    const html = await resp.text();
    expect(html).toContain('MyBrand');
  });

  it('handles empty sites array', async () => {
    const resp = serveSitePickerPage(makeRequest(), {}, []);
    const html = await resp.text();
    expect(html).toContain('Select a Site');
    // No <a class="site-card"> elements rendered (CSS class definition still present)
    expect(html).not.toContain('<a href');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// handleEnterpriseInquiry
// ═══════════════════════════════════════════════════════════════════════

describe('handleEnterpriseInquiry', () => {
  let kv;
  let env;
  const tenant = { siteId: 'test' };

  beforeEach(() => {
    vi.clearAllMocks();
    kv = makeKV();
    env = makeEnv({ KV_ANALYTICS: kv });
  });

  it('returns 400 for invalid JSON body', async () => {
    const req = makeRequest('/my/enterprise', {
      method: 'POST',
      body: 'not json',
      headers: { 'Content-Type': 'text/plain' },
    });
    const resp = await handleEnterpriseInquiry(req, env, tenant);
    expect(resp.status).toBe(400);
    const body = await resp.json();
    expect(body.error).toContain('Invalid JSON');
  });

  it('returns 400 when required fields missing', async () => {
    const req = makeRequest('/my/enterprise', {
      method: 'POST',
      body: JSON.stringify({ name: 'Test' }), // missing email and phone
      headers: { 'Content-Type': 'application/json' },
    });
    const resp = await handleEnterpriseInquiry(req, env, tenant);
    expect(resp.status).toBe(400);
    const body = await resp.json();
    expect(body.error).toContain('Missing required fields');
  });

  it('stores inquiry successfully and returns id', async () => {
    const req = makeRequest('/my/enterprise', {
      method: 'POST',
      body: JSON.stringify({ name: 'John', email: 'john@test.com', phone: '1234567890', company: 'TestCo', countryCode: '+1' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resp = await handleEnterpriseInquiry(req, env, tenant);
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.success).toBe(true);
    expect(body.id).toBeTruthy();
    // Should have stored in KV
    expect(kv.put).toHaveBeenCalledTimes(2); // once for list, once for individual
  });

  it('appends to existing inquiry list', async () => {
    const existing = [{ id: 'old', name: 'Old', email: 'old@test.com' }];
    // The handler calls .get(key, 'json') — our mock needs to return parsed JSON
    kv.get.mockResolvedValueOnce(existing);

    const req = makeRequest('/my/enterprise', {
      method: 'POST',
      body: JSON.stringify({ name: 'New', email: 'new@test.com', phone: '999' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resp = await handleEnterpriseInquiry(req, env, tenant);
    expect(resp.status).toBe(200);

    // Check the list was updated with new inquiry prepended
    const putCall = kv.put.mock.calls.find(c => c[0] === 'enterprise-inquiries');
    const stored = JSON.parse(putCall[1]);
    expect(stored.length).toBe(2);
    expect(stored[0].name).toBe('New');
    expect(stored[1].name).toBe('Old');
  });

  it('handles missing countryCode and company gracefully', async () => {
    const req = makeRequest('/my/enterprise', {
      method: 'POST',
      body: JSON.stringify({ name: 'Jane', email: 'jane@test.com', phone: '555' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resp = await handleEnterpriseInquiry(req, env, tenant);
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.success).toBe(true);
  });

  it('returns 500 on unexpected errors', async () => {
    kv.get.mockRejectedValue(new Error('KV down'));
    kv.put.mockRejectedValue(new Error('KV down'));

    const req = makeRequest('/my/enterprise', {
      method: 'POST',
      body: JSON.stringify({ name: 'Err', email: 'err@test.com', phone: '000' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resp = await handleEnterpriseInquiry(req, env, tenant);
    expect(resp.status).toBe(500);
  });

  it('handles KV.get returning non-array gracefully', async () => {
    kv.get.mockResolvedValueOnce('not-an-array');

    const req = makeRequest('/my/enterprise', {
      method: 'POST',
      body: JSON.stringify({ name: 'Test', email: 'test@test.com', phone: '111' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resp = await handleEnterpriseInquiry(req, env, tenant);
    expect(resp.status).toBe(200);
  });
});
