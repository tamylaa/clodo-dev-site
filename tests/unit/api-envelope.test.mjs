import { describe, it, expect } from 'vitest';
import {
  apiOk,
  apiCreated,
  apiNoContent,
  apiError,
  apiBadRequest,
  apiUnauthorized,
  apiForbidden,
  apiNotFound,
  apiRateLimited,
  apiPaymentRequired,
  apiPaginated,
} from '../../src/utils/api-envelope.mjs';

async function parseBody(response) {
  return JSON.parse(await response.text());
}

describe('api-envelope.mjs', () => {
  describe('apiOk', () => {
    it('returns 200 with correct envelope shape', async () => {
      const resp = apiOk({ id: 1 });
      expect(resp.status).toBe(200);
      const body = await parseBody(resp);
      expect(body.ok).toBe(true);
      expect(body.data).toEqual({ id: 1 });
      expect(body.error).toBeNull();
    });

    it('includes meta when provided', async () => {
      const resp = apiOk('data', { meta: { version: '1.0' } });
      const body = await parseBody(resp);
      expect(body.meta).toMatchObject({ version: '1.0' });
      expect(body.meta.requestId).toMatch(/^req_/);
    });

    it('sets Content-Type to application/json', () => {
      const resp = apiOk({});
      expect(resp.headers.get('Content-Type')).toBe('application/json');
    });

    it('sets Cache-Control header', () => {
      const resp = apiOk({});
      expect(resp.headers.get('Cache-Control')).toBeTruthy();
    });

    it('accepts custom status code', async () => {
      const resp = apiOk('data', { status: 202 });
      expect(resp.status).toBe(202);
    });

    it('includes CORS headers when request provided', () => {
      const request = { headers: { get: (k) => k === 'Origin' ? 'https://example.com' : null } };
      const resp = apiOk({}, { request });
      expect(resp.headers.get('Access-Control-Allow-Origin')).toBe('https://example.com');
    });
  });

  describe('apiCreated', () => {
    it('returns 201', async () => {
      const resp = apiCreated({ id: 42 });
      expect(resp.status).toBe(201);
      const body = await parseBody(resp);
      expect(body.ok).toBe(true);
      expect(body.data.id).toBe(42);
    });
  });

  describe('apiNoContent', () => {
    it('returns 204 with no body', async () => {
      const resp = apiNoContent();
      expect(resp.status).toBe(204);
      const text = await resp.text();
      expect(text).toBe('');
    });
  });

  describe('apiError', () => {
    it('returns error envelope', async () => {
      const resp = apiError('Something broke', 500);
      expect(resp.status).toBe(500);
      const body = await parseBody(resp);
      expect(body.ok).toBe(false);
      expect(body.data).toBeNull();
      expect(body.error).toBe('Something broke');
    });

    it('includes error code in meta when provided', async () => {
      const resp = apiError('fail', 400, null, { code: 'INVALID' });
      const body = await parseBody(resp);
      expect(body.meta.code).toBe('INVALID');
    });

    it('sets no-store cache header', () => {
      const resp = apiError('fail');
      expect(resp.headers.get('Cache-Control')).toContain('no-store');
    });
  });

  describe('convenience error aliases', () => {
    it('apiBadRequest returns 400', () => {
      expect(apiBadRequest('bad').status).toBe(400);
    });

    it('apiUnauthorized returns 401', () => {
      expect(apiUnauthorized().status).toBe(401);
    });

    it('apiForbidden returns 403', () => {
      expect(apiForbidden().status).toBe(403);
    });

    it('apiNotFound returns 404', () => {
      expect(apiNotFound().status).toBe(404);
    });

    it('apiRateLimited returns 429 with Retry-After header', () => {
      const resp = apiRateLimited(60);
      expect(resp.status).toBe(429);
      expect(resp.headers.get('Retry-After')).toBe('60');
    });

    it('apiRateLimited includes upgradeUrl in meta', async () => {
      const resp = apiRateLimited(30);
      const body = await parseBody(resp);
      expect(body.ok).toBe(false);
      expect(body.meta.code).toBe('RATE_LIMITED');
      expect(body.meta.retryAfter).toBe(30);
      expect(body.meta.upgradeUrl).toBe('/my/billing');
    });

    it('apiRateLimited accepts custom message and upgradeUrl via options', async () => {
      const resp = apiRateLimited(120, null, {
        message: 'Too many attempts.',
        upgradeUrl: '/my/plan',
      });
      const body = await parseBody(resp);
      expect(body.error).toBe('Too many attempts.');
      expect(body.meta.upgradeUrl).toBe('/my/plan');
      expect(resp.headers.get('Retry-After')).toBe('120');
    });

    it('apiRateLimited normalises non-finite retryAfter to 60', async () => {
      const resp = apiRateLimited(NaN);
      const body = await parseBody(resp);
      expect(body.meta.retryAfter).toBe(60);
      expect(resp.headers.get('Retry-After')).toBe('60');
    });

    it('apiPaymentRequired returns 402 with upgradeUrl', async () => {
      const resp = apiPaymentRequired('Upgrade needed', '/billing');
      expect(resp.status).toBe(402);
      const body = await parseBody(resp);
      expect(body.meta.upgradeUrl).toBe('/billing');
    });
  });

  describe('apiPaginated', () => {
    it('includes pagination meta', async () => {
      const items = [1, 2, 3];
      const resp = apiPaginated(items, { total: 30, page: 2, limit: 10 });
      const body = await parseBody(resp);
      expect(body.ok).toBe(true);
      expect(body.data).toEqual([1, 2, 3]);
      expect(body.meta.total).toBe(30);
      expect(body.meta.page).toBe(2);
      expect(body.meta.totalPages).toBe(3);
      expect(body.meta.hasMore).toBe(true);
    });

    it('hasMore is false on last page', async () => {
      const resp = apiPaginated([], { total: 10, page: 1, limit: 10 });
      const body = await parseBody(resp);
      expect(body.meta.hasMore).toBe(false);
    });
  });
});
