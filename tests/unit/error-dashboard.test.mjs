/**
 * Error Dashboard — Tests
 *
 * Validates admin error viewer route handlers.
 *
 * Key risks tested:
 * - Admin auth enforcement on both endpoints
 * - JSON vs HTML format switch
 * - Limit query param respected
 * - Clear endpoint passes days param through
 * - HTML renderer escapes user-controlled strings (XSS)
 * - Zero-errors renders "healthy" message
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock dependencies
vi.mock('../../src/monitoring/error-monitor.mjs', () => ({
  getRecentErrors: vi.fn(async () => []),
  clearOldErrorLogs: vi.fn(async () => 3),
}));
vi.mock('../../src/workers/middleware.mjs', () => ({
  isServiceBindingOrAdmin: vi.fn(() => false),
}));

import { handleGetErrors, handleClearErrors } from '../../src/render/admin/error-entry.mjs';
import { getRecentErrors, clearOldErrorLogs } from '../../src/monitoring/error-monitor.mjs';
import { isServiceBindingOrAdmin } from '../../src/workers/middleware.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeContext(url = 'https://example.com/admin/errors', headers = {}) {
  const req = new Request(url, { headers });
  return {
    req: { raw: req, url },
    env: { ADMIN_TOKEN: 'secret-token-123' },
    json: (body, status) => ({ _type: 'json', body, status: status || 200 }),
    html: (body) => ({ _type: 'html', body }),
  };
}

// ── Auth ─────────────────────────────────────────────────────────────────────

describe('handleGetErrors — auth', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 401 without Authorization header', async () => {
    const c = makeContext();
    const res = await handleGetErrors(c);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Unauthorized');
  });

  it('returns 401 when admin access check fails', async () => {
    isServiceBindingOrAdmin.mockReturnValue(false);
    const c = makeContext('https://x.com/admin/errors', { Authorization: 'bad-token' });
    const res = await handleGetErrors(c);
    expect(res.status).toBe(401);
  });
});

describe('handleClearErrors — auth', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 401 without Authorization header', async () => {
    const c = makeContext();
    const res = await handleClearErrors(c);
    expect(res.status).toBe(401);
  });
});

// ── GET /admin/errors ────────────────────────────────────────────────────────

describe('handleGetErrors — data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isServiceBindingOrAdmin.mockReturnValue(true);
  });

  it('returns JSON when format=json', async () => {
    const errors = [{ severity: 'high', message: 'boom' }];
    getRecentErrors.mockResolvedValue(errors);

    const c = makeContext('https://x.com/admin/errors?format=json', { Authorization: 'tok' });
    const res = await handleGetErrors(c);
    expect(res._type).toBe('json');
    expect(res.body.errors).toEqual(errors);
    expect(res.body.count).toBe(1);
  });

  it('returns HTML by default', async () => {
    getRecentErrors.mockResolvedValue([]);
    const c = makeContext('https://x.com/admin/errors', { Authorization: 'tok' });
    const res = await handleGetErrors(c);
    expect(res._type).toBe('html');
    expect(res.body).toContain('Error Dashboard');
  });

  it('passes limit to getRecentErrors', async () => {
    getRecentErrors.mockResolvedValue([]);
    const c = makeContext('https://x.com/admin/errors?limit=10', { Authorization: 'tok' });
    await handleGetErrors(c);
    expect(getRecentErrors).toHaveBeenCalledWith(expect.anything(), 10);
  });

  it('defaults limit to 50', async () => {
    getRecentErrors.mockResolvedValue([]);
    const c = makeContext('https://x.com/admin/errors', { Authorization: 'tok' });
    await handleGetErrors(c);
    expect(getRecentErrors).toHaveBeenCalledWith(expect.anything(), 50);
  });

  it('renders "healthy" message when no errors', async () => {
    getRecentErrors.mockResolvedValue([]);
    const c = makeContext('https://x.com/admin/errors', { Authorization: 'tok' });
    const res = await handleGetErrors(c);
    expect(res.body).toContain('No errors recorded');
    expect(res.body).toContain('healthy');
  });

  it('escapes HTML in error messages (XSS protection)', async () => {
    getRecentErrors.mockResolvedValue([{
      severity: 'high',
      timestamp: '2024-01-01',
      context: '<script>xss</script>',
      message: '<img onerror=alert(1)>',
      requestId: 'r1',
      userId: 'u1',
    }]);
    const c = makeContext('https://x.com/admin/errors', { Authorization: 'tok' });
    const res = await handleGetErrors(c);
    expect(res.body).not.toContain('<script>');
    expect(res.body).toContain('&lt;script&gt;');
    expect(res.body).not.toContain('<img onerror');
    expect(res.body).toContain('&lt;img onerror');
  });

  it('singularizes "1 error" label', async () => {
    getRecentErrors.mockResolvedValue([{ severity: 'low', timestamp: 't', context: 'c', message: 'm', requestId: 'r', userId: 'u' }]);
    const c = makeContext('https://x.com/admin/errors', { Authorization: 'tok' });
    const res = await handleGetErrors(c);
    expect(res.body).toContain('1 error<');
  });
});

// ── POST /admin/errors/clear ─────────────────────────────────────────────────

describe('handleClearErrors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isServiceBindingOrAdmin.mockReturnValue(true);
  });

  it('returns deleted count and message', async () => {
    clearOldErrorLogs.mockResolvedValue(5);
    const c = makeContext('https://x.com/admin/errors/clear', { Authorization: 'tok' });
    const res = await handleClearErrors(c);
    expect(res.body.deleted).toBe(5);
    expect(res.body.message).toContain('5');
  });

  it('passes custom days parameter', async () => {
    clearOldErrorLogs.mockResolvedValue(0);
    const c = makeContext('https://x.com/admin/errors/clear?days=30', { Authorization: 'tok' });
    await handleClearErrors(c);
    expect(clearOldErrorLogs).toHaveBeenCalledWith(expect.anything(), 30);
  });

  it('defaults to 7 days', async () => {
    clearOldErrorLogs.mockResolvedValue(0);
    const c = makeContext('https://x.com/admin/errors/clear', { Authorization: 'tok' });
    await handleClearErrors(c);
    expect(clearOldErrorLogs).toHaveBeenCalledWith(expect.anything(), 7);
    expect(res => res.body.message).toBeDefined();
  });
});
