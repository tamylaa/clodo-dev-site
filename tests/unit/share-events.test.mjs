/**
 * Tests for share-events.mjs — PLG/PQL event emission, CTA tracking, attribution.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  emitShareEvent,
  handleShareCTATracking,
  getShareAttribution,
  clearShareAttributionCookie,
} from '../../src/sharing/share-events.mjs';
import { SHARE_EVENTS } from '../../src/sharing/share-constants.mjs';

function createEnv(overrides = {}) {
  return {
    MARKETING: { fetch: vi.fn(async () => new Response('ok', { status: 200 })) },
    ...overrides,
  };
}

function makeRequest(path, options = {}) {
  return new Request(`https://visibility.clodo.dev${path}`, {
    method: options.method || 'GET',
    headers: new Headers(options.headers || {}),
    body: options.body || undefined,
  });
}

const mockCtx = { waitUntil: vi.fn(p => p?.catch?.(() => {})) };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('share-events.mjs', () => {

  // ── emitShareEvent ──────────────────────────────────────────────────

  describe('emitShareEvent()', () => {
    it('calls MARKETING.fetch with correct event payload', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.CREATED, { owner: 'u@t.com', token: 'vs_abc' });

      expect(env.MARKETING.fetch).toHaveBeenCalledTimes(1);
      const [request] = env.MARKETING.fetch.mock.calls[0];
      expect(request.url).toBe('https://internal/events');
      expect(request.method).toBe('POST');

      const body = await request.json();
      expect(body.event).toBe('share.created');
      expect(body.source).toBe('visibility-analytics');
      expect(body.data.category).toBe('share');
      expect(body.data.owner).toBe('u@t.com');
    });

    it('includes PLG stage in event payload', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.VIEWED, { token: 'vs_abc' });

      const [request] = env.MARKETING.fetch.mock.calls[0];
      const body = await request.json();
      expect(body.data.plgStage).toBe('activation');
    });

    it('maps all SHARE_EVENTS to PLG stages', async () => {
      const expectedStages = {
        [SHARE_EVENTS.CREATED]: 'awareness',
        [SHARE_EVENTS.VIEWED]: 'activation',
        [SHARE_EVENTS.ENGAGED]: 'engagement',
        [SHARE_EVENTS.CTA_CLICKED]: 'intent',
        [SHARE_EVENTS.CONVERTED]: 'conversion',
        [SHARE_EVENTS.REVOKED]: 'lifecycle',
      };

      for (const [event, expectedStage] of Object.entries(expectedStages)) {
        const env = createEnv();
        await emitShareEvent(env, event, {});
        const [request] = env.MARKETING.fetch.mock.calls[0];
        const body = await request.json();
        expect(body.data.plgStage).toBe(expectedStage);
      }
    });

    it('includes PQL score hint for share.viewed (first view)', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.VIEWED, { accessCount: 1 });

      const [request] = env.MARKETING.fetch.mock.calls[0];
      const body = await request.json();
      expect(body.data.pqlScoreHint).toBe(5);
    });

    it('includes higher PQL score for repeat views', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.VIEWED, { accessCount: 3 });

      const [request] = env.MARKETING.fetch.mock.calls[0];
      const body = await request.json();
      expect(body.data.pqlScoreHint).toBe(15);
    });

    it('scores engagement based on dwell time', async () => {
      const env1 = createEnv();
      await emitShareEvent(env1, SHARE_EVENTS.ENGAGED, { dwellSeconds: 30 });
      const body1 = await env1.MARKETING.fetch.mock.calls[0][0].json();
      expect(body1.data.pqlScoreHint).toBe(25);

      const env2 = createEnv();
      await emitShareEvent(env2, SHARE_EVENTS.ENGAGED, { dwellSeconds: 120 });
      const body2 = await env2.MARKETING.fetch.mock.calls[0][0].json();
      expect(body2.data.pqlScoreHint).toBe(35);
    });

    it('scores CTA click at 40', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.CTA_CLICKED, { token: 'vs_abc' });
      const body = await env.MARKETING.fetch.mock.calls[0][0].json();
      expect(body.data.pqlScoreHint).toBe(40);
    });

    it('scores conversion at 100', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.CONVERTED, { userId: 'u1' });
      const body = await env.MARKETING.fetch.mock.calls[0][0].json();
      expect(body.data.pqlScoreHint).toBe(100);
    });

    it('scores share.created at 0 (owner action, not recipient PQL)', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.CREATED, { owner: 'u@t.com' });
      const body = await env.MARKETING.fetch.mock.calls[0][0].json();
      expect(body.data.pqlScoreHint).toBe(0);
    });

    it('includes timestamp in ISO format', async () => {
      const env = createEnv();
      await emitShareEvent(env, SHARE_EVENTS.VIEWED, {});
      const body = await env.MARKETING.fetch.mock.calls[0][0].json();
      expect(body.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('succeeds silently when MARKETING binding is absent', async () => {
      const env = { MARKETING: null };
      await emitShareEvent(env, SHARE_EVENTS.VIEWED, {});
    });

    it('handles marketing service failure gracefully', async () => {
      const env = createEnv({
        MARKETING: { fetch: vi.fn(async () => new Response('error', { status: 500 })) },
      });
      await emitShareEvent(env, SHARE_EVENTS.VIEWED, {});
    });
  });

  // ── handleShareCTATracking ──────────────────────────────────────────

  describe('handleShareCTATracking()', () => {
    it('returns 200 for valid CTA tracking event', async () => {
      const env = createEnv();
      const req = makeRequest('/api/share-cta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'click', token: 'vs_abc' }),
      });

      const resp = await handleShareCTATracking(req, env, mockCtx);
      expect(resp.status).toBe(200);
    });

    it('sets __share_ref cookie on CTA click', async () => {
      const env = createEnv();
      const req = makeRequest('/api/share-cta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'click', token: 'vs_abc' }),
      });

      const resp = await handleShareCTATracking(req, env, mockCtx);
      const cookie = resp.headers.get('Set-Cookie');
      expect(cookie).toContain('__share_ref=vs_abc');
      expect(cookie).toContain('Max-Age=');
      expect(cookie).toContain('HttpOnly');
    });

    it('does NOT set cookie for engaged events', async () => {
      const env = createEnv();
      const req = makeRequest('/api/share-cta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'engaged', token: 'vs_abc', dwellSeconds: 30 }),
      });

      const resp = await handleShareCTATracking(req, env, mockCtx);
      const cookie = resp.headers.get('Set-Cookie');
      expect(cookie).toBeNull();
    });

    it('emits share.engaged event for engaged type', async () => {
      const env = createEnv();
      const req = makeRequest('/api/share-cta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'engaged', token: 'vs_abc', dwellSeconds: 60 }),
      });

      await handleShareCTATracking(req, env, mockCtx);
      expect(mockCtx.waitUntil).toHaveBeenCalled();
    });

    it('returns 400 for malformed body', async () => {
      const env = createEnv();
      const req = makeRequest('/api/share-cta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'not json',
      });

      const resp = await handleShareCTATracking(req, env, mockCtx);
      expect(resp.status).toBe(400);
    });
  });

  // ── getShareAttribution ─────────────────────────────────────────────

  describe('getShareAttribution()', () => {
    it('extracts __share_ref token from cookies', () => {
      const req = makeRequest('/', {
        headers: { Cookie: '__share_ref=vs_abc123; other=val' },
      });
      expect(getShareAttribution(req)).toBe('vs_abc123');
    });

    it('returns null when no __share_ref cookie', () => {
      const req = makeRequest('/', {
        headers: { Cookie: 'session=xyz' },
      });
      expect(getShareAttribution(req)).toBeNull();
    });

    it('returns null when no Cookie header', () => {
      const req = makeRequest('/');
      expect(getShareAttribution(req)).toBeNull();
    });

    it('handles __share_ref as first cookie', () => {
      const req = makeRequest('/', {
        headers: { Cookie: '__share_ref=vs_first' },
      });
      expect(getShareAttribution(req)).toBe('vs_first');
    });

    it('handles __share_ref as middle cookie', () => {
      const req = makeRequest('/', {
        headers: { Cookie: 'a=1; __share_ref=vs_mid; b=2' },
      });
      expect(getShareAttribution(req)).toBe('vs_mid');
    });
  });

  // ── clearShareAttributionCookie ─────────────────────────────────────

  describe('clearShareAttributionCookie()', () => {
    it('returns Set-Cookie header that expires the __share_ref cookie', () => {
      const header = clearShareAttributionCookie();
      expect(header).toContain('__share_ref=');
      expect(header).toContain('Max-Age=0');
      expect(header).toContain('HttpOnly');
    });

    it('includes Path=/', () => {
      const header = clearShareAttributionCookie();
      expect(header).toContain('Path=/');
    });
  });
});
