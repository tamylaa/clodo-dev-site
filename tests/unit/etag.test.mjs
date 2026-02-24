import { describe, it, expect } from 'vitest';
import { fnv1a, withETag, etagMiddleware } from '../../src/utils/etag.mjs';

describe('etag.mjs', () => {
  describe('fnv1a', () => {
    it('produces a non-empty string', () => {
      expect(fnv1a('hello')).toBeTruthy();
      expect(typeof fnv1a('hello')).toBe('string');
    });

    it('is deterministic', () => {
      expect(fnv1a('test')).toBe(fnv1a('test'));
    });

    it('produces different hashes for different input', () => {
      expect(fnv1a('abc')).not.toBe(fnv1a('xyz'));
    });
  });

  describe('withETag', () => {
    it('adds ETag header to HTML response', async () => {
      const response = new Response('<html>hello</html>', {
        headers: { 'Content-Type': 'text/html' },
      });
      const result = await withETag(response);
      expect(result.headers.get('ETag')).toBeTruthy();
    });

    it('returns 304 when If-None-Match matches', async () => {
      const body = '<html>same</html>';
      const response = new Response(body, {
        headers: { 'Content-Type': 'text/html' },
      });
      // First pass to get the ETag
      const first = await withETag(response);
      const etag = first.headers.get('ETag');

      // Second pass with matching If-None-Match
      const response2 = new Response(body, {
        headers: { 'Content-Type': 'text/html' },
      });
      const request = { headers: { get: (k) => k === 'If-None-Match' ? etag : null } };
      const second = await withETag(response2, request);
      expect(second.status).toBe(304);
    });

    it('does not add ETag to no-store responses', async () => {
      const response = new Response('data', {
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
      });
      const result = await withETag(response);
      expect(result.headers.get('ETag')).toBeNull();
    });

    it('does not add ETag to non-text responses', async () => {
      const response = new Response(new ArrayBuffer(10), {
        headers: { 'Content-Type': 'image/png' },
      });
      const result = await withETag(response);
      expect(result.headers.get('ETag')).toBeNull();
    });

    it('does not add ETag to error responses', async () => {
      const response = new Response('error', {
        status: 500,
        headers: { 'Content-Type': 'text/plain' },
      });
      const result = await withETag(response);
      expect(result.headers.get('ETag')).toBeNull();
    });

    it('supports custom prefix', async () => {
      const response = new Response('test', {
        headers: { 'Content-Type': 'text/html' },
      });
      const result = await withETag(response, null, { prefix: 'ck' });
      expect(result.headers.get('ETag')).toContain('ck-');
    });

    it('supports weak ETags', async () => {
      const response = new Response('test', {
        headers: { 'Content-Type': 'text/html' },
      });
      const result = await withETag(response, null, { weak: true });
      expect(result.headers.get('ETag')).toMatch(/^W\//);
    });
  });

  describe('etagMiddleware', () => {
    it('returns a function', () => {
      const mw = etagMiddleware();
      expect(typeof mw).toBe('function');
    });

    it('adds ETag to response via Hono context', async () => {
      const mw = etagMiddleware({ prefix: 'test' });

      // Simulate Hono context
      const c = {
        req: { raw: { headers: { get: () => null } } },
        res: new Response('<html>content</html>', {
          headers: { 'Content-Type': 'text/html' },
        }),
      };

      let nextCalled = false;
      await mw(c, async () => { nextCalled = true; });
      expect(nextCalled).toBe(true);
      expect(c.res.headers.get('ETag')).toBeTruthy();
    });

    it('skips if response already has ETag', async () => {
      const mw = etagMiddleware();
      const c = {
        req: { raw: { headers: { get: () => null } } },
        res: new Response('content', {
          headers: { 'Content-Type': 'text/html', 'ETag': '"existing"' },
        }),
      };

      await mw(c, async () => {});
      expect(c.res.headers.get('ETag')).toBe('"existing"'); // unchanged
    });
  });
});
