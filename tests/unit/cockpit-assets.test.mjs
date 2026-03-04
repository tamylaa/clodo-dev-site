/**
 * Cockpit Assets — Tests
 *
 * Validates static asset serving with ETag-based caching.
 *
 * Key risks tested:
 * - CSS and JS responses have correct content-type
 * - ETag is deterministic (same content = same ETag)
 * - If-None-Match returns 304
 * - Cache-Control headers set for immutable caching
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/visualization/cockpit/cockpit-styles.mjs', () => ({
  getCockpitCSS: vi.fn(() => 'body { color: #000; }'),
}));

vi.mock('../../src/visualization/cockpit/cockpit-scripts.mjs', () => ({
  getCockpitJS: vi.fn(() => 'console.log("cockpit");'),
}));

vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: { STATIC_ASSET: 86400 },
}));

const { handleCockpitCSS, handleCockpitJS } = await import('../../src/workers/cockpit-assets.mjs');

// ── CSS ──────────────────────────────────────────────────────────────────────

describe('handleCockpitCSS', () => {
  it('returns CSS with correct content-type', () => {
    const req = new Request('https://app.test/cockpit.css');
    const resp = handleCockpitCSS(req);
    expect(resp.status).toBe(200);
    expect(resp.headers.get('Content-Type')).toContain('text/css');
  });

  it('includes ETag header', () => {
    const req = new Request('https://app.test/cockpit.css');
    const resp = handleCockpitCSS(req);
    expect(resp.headers.get('ETag')).toBeTruthy();
  });

  it('returns deterministic ETag', () => {
    const r1 = handleCockpitCSS(new Request('https://app.test/cockpit.css'));
    const r2 = handleCockpitCSS(new Request('https://app.test/cockpit.css'));
    expect(r1.headers.get('ETag')).toBe(r2.headers.get('ETag'));
  });

  it('returns 304 for matching If-None-Match', () => {
    const first = handleCockpitCSS(new Request('https://app.test/cockpit.css'));
    const etag = first.headers.get('ETag');

    const second = handleCockpitCSS(new Request('https://app.test/cockpit.css', {
      headers: { 'If-None-Match': etag },
    }));
    expect(second.status).toBe(304);
  });

  it('sets immutable cache-control', () => {
    const resp = handleCockpitCSS(new Request('https://app.test/cockpit.css'));
    const cc = resp.headers.get('Cache-Control');
    expect(cc).toContain('immutable');
    expect(cc).toContain('max-age=');
  });
});

// ── JS ───────────────────────────────────────────────────────────────────────

describe('handleCockpitJS', () => {
  it('returns JS with correct content-type', () => {
    const req = new Request('https://app.test/cockpit.js');
    const resp = handleCockpitJS(req);
    expect(resp.status).toBe(200);
    expect(resp.headers.get('Content-Type')).toContain('javascript');
  });

  it('includes ETag header', () => {
    const resp = handleCockpitJS(new Request('https://app.test/cockpit.js'));
    expect(resp.headers.get('ETag')).toBeTruthy();
  });

  it('returns 304 for matching If-None-Match', () => {
    const first = handleCockpitJS(new Request('https://app.test/cockpit.js'));
    const etag = first.headers.get('ETag');

    const second = handleCockpitJS(new Request('https://app.test/cockpit.js', {
      headers: { 'If-None-Match': etag },
    }));
    expect(second.status).toBe(304);
  });

  it('CSS and JS ETags are different', () => {
    const cssEtag = handleCockpitCSS(new Request('https://app.test/cockpit.css')).headers.get('ETag');
    const jsEtag = handleCockpitJS(new Request('https://app.test/cockpit.js')).headers.get('ETag');
    expect(cssEtag).not.toBe(jsEtag);
  });
});
