/**
 * Tests for src/workers/extract.mjs
 * Covers: extractData, storeRawDataToR2 (internal), handleExtractRequest
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mock all extractor modules ──────────────────────────────────────────

vi.mock('../../src/extractors/gsc.mjs', () => ({
  extractGoogleSearchConsole: vi.fn(),
}));
vi.mock('../../src/extractors/bing.mjs', () => ({
  extractBingWebmaster: vi.fn(),
}));
vi.mock('../../src/extractors/cloudflare.mjs', () => ({
  extractCloudflareAnalytics: vi.fn(),
}));
vi.mock('../../src/extractors/shopify.mjs', () => ({
  extractShopifyData: vi.fn(),
}));
vi.mock('../../src/platforms/registry.mjs', () => ({
  createPlatformRegistry: vi.fn(),
}));

import { extractData, handleExtractRequest } from '../../src/workers/extract.mjs';
import { extractGoogleSearchConsole } from '../../src/extractors/gsc.mjs';
import { extractBingWebmaster } from '../../src/extractors/bing.mjs';
import { extractCloudflareAnalytics } from '../../src/extractors/cloudflare.mjs';
import { extractShopifyData } from '../../src/extractors/shopify.mjs';
import { createPlatformRegistry } from '../../src/platforms/registry.mjs';

// ── Helpers ─────────────────────────────────────────────────────────────

function makeR2Bucket() {
  return { put: vi.fn().mockResolvedValue(undefined) };
}

function makeKV(store = {}) {
  return {
    get: vi.fn((key, type) => {
      const val = store[key] ?? null;
      if (type === 'json' && typeof val === 'string') return Promise.resolve(JSON.parse(val));
      return Promise.resolve(val);
    }),
    put: vi.fn().mockResolvedValue(undefined),
  };
}

function makeEnv(overrides = {}) {
  return {
    SITE_ID: 'test-site',
    KV_ANALYTICS: makeKV(),
    R2_ANALYTICS: makeR2Bucket(),
    ...overrides,
  };
}

function makeTenant(overrides = {}) {
  return {
    siteId: 'tenant-site',
    kvGet: vi.fn().mockResolvedValue(null),
    kvPut: vi.fn().mockResolvedValue(undefined),
    r2Put: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function makeRequest(body = {}) {
  return {
    json: vi.fn().mockResolvedValue(body),
  };
}

function calledWithText(spy, text) {
  return spy.mock.calls.some((args) => String(args?.[0] || '').includes(text));
}

/** Sets up all extractors to resolve with sensible defaults. */
function setupHappyPath() {
  extractGoogleSearchConsole.mockResolvedValue({
    queries: [{ query: 'test', clicks: 10, impressions: 100, ctr: 0.1, position: 3 }],
    pages: [{ page: '/about', clicks: 5, impressions: 50, ctr: 0.1, position: 2 }],
    dailyTotals: [{ date: '2026-03-01', clicks: 10, impressions: 100, ctr: 0.1, position: 3 }],
    period: { startDate: '2026-01-01', endDate: '2026-03-07' },
    date: '2026-03-07',
    queryPageMap: [{ query: 'test', page: '/about', clicks: 5 }],
    queryCountryMap: [{ query: 'test', country: 'US', clicks: 5 }],
    queryDeviceMap: [{ query: 'test', device: 'DESKTOP', clicks: 5 }],
    pageCountryMap: [],
    pageDeviceMap: [],
    searchAppearance: [{ appearance: 'WEB_RESULT', clicks: 10 }],
  });
  extractBingWebmaster.mockResolvedValue({
    queries: [{ query: 'test', clicks: 2 }],
    pages: [{ page: '/about', clicks: 1 }],
    traffic: { totalClicks: 2 },
  });
  extractCloudflareAnalytics.mockResolvedValue({
    traffic: { totalRequests: 500 },
    dailyTraffic: [],
    topPages: [],
    topCountries: [],
    cacheStats: {},
  });
  extractShopifyData.mockResolvedValue({
    products: [{ id: 1, title: 'Widget' }],
    collections: [{ id: 1, title: 'All' }],
    pages: [],
    blogPosts: [],
    stats: {},
    shopDomain: 'test.myshopify.com',
  });
  createPlatformRegistry.mockReturnValue({
    extractConnected: vi.fn().mockResolvedValue(new Map()),
  });
}

// ─────────────────────────────────────────────────────────────────────────
// extractData
// ─────────────────────────────────────────────────────────────────────────

describe('extractData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupHappyPath();
  });

  // ── Branch #1: tenant ternary for tag ─────────────────────────────────

  it('uses [Extract] tag when no tenant supplied', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => { });
    const env = makeEnv({ R2_ANALYTICS: null });
    await extractData(env);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('[Extract]'));
    spy.mockRestore();
  });

  it('uses [Extract:<siteId>] tag when tenant supplied', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => { });
    const env = makeEnv({ R2_ANALYTICS: null });
    const tenant = makeTenant();
    await extractData(env, {}, tenant);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('[Extract:tenant-site]'));
    spy.mockRestore();
  });

  // ── Branch #2–6: try/catch for each extractor ────────────────────────

  it('returns successful GSC results', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.gsc.queries).toHaveLength(1);
  });

  it('catches GSC extraction error and stores error message', async () => {
    extractGoogleSearchConsole.mockRejectedValue(new Error('GSC auth failed'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.gsc).toEqual({ error: 'GSC auth failed' });
  });

  it('catches Bing extraction error', async () => {
    extractBingWebmaster.mockRejectedValue(new Error('Bing timeout'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.bing).toEqual({ error: 'Bing timeout' });
  });

  it('catches Cloudflare extraction error', async () => {
    extractCloudflareAnalytics.mockRejectedValue(new Error('CF 401'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.cloudflare).toEqual({ error: 'CF 401' });
  });

  it('catches Shopify extraction error', async () => {
    extractShopifyData.mockRejectedValue(new Error('Shop gone'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.shopify).toEqual({ error: 'Shop gone' });
  });

  // ── Branch #7: Shopify returns null (not configured) ──────────────────

  it('handles Shopify returning null (not configured)', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => { });
    extractShopifyData.mockResolvedValue(null);
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.shopify).toBeNull();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Shopify not configured'));
    spy.mockRestore();
  });

  // ── Branch #8: Platform adapter extraction ────────────────────────────

  it('processes successful platform adapter results', async () => {
    const adapterMap = new Map([
      ['firebase', { success: true, data: { sessions: 42 } }],
      ['vercel', { success: false, errors: [{ message: 'no credentials' }] }],
    ]);
    createPlatformRegistry.mockReturnValue({
      extractConnected: vi.fn().mockResolvedValue(adapterMap),
    });
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.firebase).toEqual({ sessions: 42 });
    expect(results.vercel).toEqual({ error: 'no credentials' });
  });

  it('handles adapter failure with no error message', async () => {
    const adapterMap = new Map([
      ['netlify', { success: false, errors: [] }],
    ]);
    createPlatformRegistry.mockReturnValue({
      extractConnected: vi.fn().mockResolvedValue(adapterMap),
    });
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    expect(results.netlify).toEqual({ error: 'Extraction failed' });
  });

  it('catches platform registry import/extraction failure', async () => {
    createPlatformRegistry.mockImplementation(() => {
      throw new Error('Registry broken');
    });
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => { });
    const env = makeEnv({ R2_ANALYTICS: null });
    const results = await extractData(env);
    // Should not crash — the error is logged as non-fatal
    expect(results.gsc).toBeDefined();
    expect(calledWithText(spy, 'Platform adapter extraction failed')).toBe(true);
    spy.mockRestore();
  });

  // ── Branch #9–12: siteId resolution & user settings KV lookup ─────────

  it('resolves siteId from tenant when tenant present', async () => {
    const kv = makeKV({ 'user-settings:tenant-site:admin': JSON.stringify({ platformCredentials: {} }) });
    const tenant = makeTenant({
      kvGet: vi.fn().mockResolvedValue(null),
    });
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null, SITE_ID: 'env-site' });
    // The code uses env.KV_ANALYTICS directly for settings, not tenant helpers
    await extractData(env, {}, tenant);
    expect(kv.get).toHaveBeenCalledWith('user-settings:tenant-site:admin', 'json');
  });

  it('resolves siteId from env.SITE_ID when no tenant', async () => {
    const kv = makeKV();
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null, SITE_ID: 'my-site' });
    await extractData(env);
    expect(kv.get).toHaveBeenCalledWith('user-settings:my-site:admin', 'json');
  });

  it('skips KV lookup when siteId is falsy', async () => {
    const kv = makeKV();
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null, SITE_ID: '' });
    await extractData(env, {}, null);
    // No KV get call for user settings
    expect(kv.get).not.toHaveBeenCalled();
  });

  it('skips KV lookup when KV_ANALYTICS is missing', async () => {
    const env = makeEnv({ KV_ANALYTICS: null, R2_ANALYTICS: null });
    // Should not throw
    const results = await extractData(env);
    expect(results.gsc).toBeDefined();
  });

  it('handles KV get throwing (empty catch)', async () => {
    const kv = makeKV();
    kv.get.mockRejectedValue(new Error('KV down'));
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    // empty catch → no crash
    const results = await extractData(env);
    expect(results.gsc).toBeDefined();
  });

  it('uses raw user settings when KV returns data', async () => {
    const settings = { platformCredentials: { firebase: { key: 'abc' } } };
    const kv = makeKV({ 'user-settings:test-site:admin': JSON.stringify(settings) });
    const registry = {
      extractConnected: vi.fn().mockResolvedValue(new Map()),
    };
    createPlatformRegistry.mockReturnValue(registry);
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    await extractData(env);
    // userSettings should be passed to extractConnected
    expect(registry.extractConnected).toHaveBeenCalledWith(
      env,
      settings,
      expect.objectContaining({ platforms: ['firebase', 'vercel', 'netlify'], days: 30 })
    );
  });

  // ── Branch #14: R2_ANALYTICS present → storeRawDataToR2 ──────────────

  it('stores raw data to R2 when R2_ANALYTICS is present', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    // Should have called r2.put at least once (GSC daily, queries, pages, etc.)
    expect(r2.put).toHaveBeenCalled();
  });

  it('skips R2 storage when R2_ANALYTICS is absent', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    // Should not throw
    const results = await extractData(env);
    expect(results.gsc).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// storeRawDataToR2 (exercised indirectly through extractData)
// ─────────────────────────────────────────────────────────────────────────

describe('storeRawDataToR2 (via extractData)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupHappyPath();
  });

  // ── Branch #15: tenant r2Put delegation ───────────────────────────────

  it('uses tenant.r2Put when tenant provided', async () => {
    const tenant = makeTenant();
    const env = makeEnv();
    await extractData(env, {}, tenant);
    expect(tenant.r2Put).toHaveBeenCalled();
    // env R2 should NOT be called directly
    expect(env.R2_ANALYTICS.put).not.toHaveBeenCalled();
  });

  // ── Branch #16: GSC data present vs error ─────────────────────────────

  it('stores GSC data when no error', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const gscDailyCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/daily/'));
    expect(gscDailyCalls.length).toBeGreaterThan(0);
  });

  it('skips GSC R2 storage when GSC has error', async () => {
    extractGoogleSearchConsole.mockRejectedValue(new Error('fail'));
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const gscCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/'));
    expect(gscCalls).toHaveLength(0);
  });

  // ── Branch #17: dailyTotals present vs fallback ───────────────────────

  it('writes per-day files when dailyTotals exists', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [],
      pages: [],
      dailyTotals: [
        { date: '2026-03-01', clicks: 5, impressions: 50, ctr: 0.1, position: 2 },
        { date: '2026-03-02', clicks: 8, impressions: 80, ctr: 0.1, position: 3 },
      ],
      period: { startDate: '2026-03-01', endDate: '2026-03-02' },
      date: '2026-03-02',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const dailyCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/daily/'));
    expect(dailyCalls.length).toBe(2);
  });

  it('uses fallback aggregate when dailyTotals is empty', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [{ query: 'a', clicks: 3, impressions: 30, ctr: 0.1, position: 4 }],
      pages: [{ page: '/', clicks: 3, impressions: 30, ctr: 0.1, position: 4 }],
      dailyTotals: [],
      period: { startDate: '2026-03-07', endDate: '2026-03-07' },
      date: '2026-03-07',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const dailyCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/daily/'));
    expect(dailyCalls.length).toBe(1);
    const stored = JSON.parse(dailyCalls[0][1]);
    expect(stored.clicks).toBe(3);
    expect(stored.queryCount).toBe(1);
    expect(stored.pageCount).toBe(1);
  });

  it('uses fallback aggregate when dailyTotals is undefined', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [],
      pages: [],
      date: '2026-03-07',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const dailyCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/daily/'));
    expect(dailyCalls.length).toBe(1);
    const stored = JSON.parse(dailyCalls[0][1]);
    expect(stored.clicks).toBe(0);
  });

  // ── Branch #18–19: CTR and position calculation with zero impressions ─

  it('calculates ctr=0 and position=0 when impressions are zero', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [{ query: 'x', clicks: 0, impressions: 0, ctr: 0, position: 0 }],
      pages: [],
      dailyTotals: [],
      date: '2026-03-07',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const dailyCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/daily/'));
    const stored = JSON.parse(dailyCalls[0][1]);
    expect(stored.ctr).toBe(0);
    expect(stored.position).toBe(0);
  });

  it('calculates weighted ctr and position when impressions > 0', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [
        { query: 'a', clicks: 10, impressions: 100, ctr: 0.1, position: 2 },
        { query: 'b', clicks: 5, impressions: 50, ctr: 0.1, position: 4 },
      ],
      pages: [],
      dailyTotals: [],
      date: '2026-03-07',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const dailyCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/daily/'));
    const stored = JSON.parse(dailyCalls[0][1]);
    expect(stored.ctr).toBe(15 / 150); // totalClk / totalImp
    expect(stored.position).toBeCloseTo((2 * 100 + 4 * 50) / 150);
  });

  // ── Branch #20: queries storage ───────────────────────────────────────

  it('stores query data when queries present', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const queryCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/queries/'));
    expect(queryCalls.length).toBe(1);
  });

  it('skips query storage when queries array is empty', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [],
      pages: [],
      dailyTotals: [{ date: '2026-03-01', clicks: 0 }],
      date: '2026-03-01',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const queryCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/queries/'));
    expect(queryCalls).toHaveLength(0);
  });

  // ── Branch #21: pages storage ─────────────────────────────────────────

  it('stores page data when pages present', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const pageCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/pages/'));
    expect(pageCalls.length).toBe(1);
  });

  it('skips page storage when pages array is empty', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [],
      pages: [],
      dailyTotals: [{ date: '2026-03-01', clicks: 0 }],
      date: '2026-03-01',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const pageCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/pages/'));
    expect(pageCalls).toHaveLength(0);
  });

  // ── Branch #22: multi-dimensional datasets ────────────────────────────

  it('stores multi-dimensional datasets when non-empty', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    // queryPageMap, queryCountryMap, queryDeviceMap, searchAppearance have data
    const multiCalls = r2.put.mock.calls.filter(c =>
      c[0].startsWith('gsc/query-page/') ||
      c[0].startsWith('gsc/query-country/') ||
      c[0].startsWith('gsc/query-device/') ||
      c[0].startsWith('gsc/search-appearance/')
    );
    expect(multiCalls.length).toBe(4);
  });

  it('skips multi-dimensional datasets when empty arrays', async () => {
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [],
      pages: [],
      dailyTotals: [{ date: '2026-03-01', clicks: 0 }],
      date: '2026-03-01',
      queryPageMap: [],
      queryCountryMap: [],
      queryDeviceMap: [],
      pageCountryMap: [],
      pageDeviceMap: [],
      searchAppearance: [],
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const multiCalls = r2.put.mock.calls.filter(c =>
      c[0].startsWith('gsc/query-page/') ||
      c[0].startsWith('gsc/query-country/')
    );
    expect(multiCalls).toHaveLength(0);
  });

  // ── Branch #23: Cloudflare data storage ───────────────────────────────

  it('stores Cloudflare data when no error', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const cfCalls = r2.put.mock.calls.filter(c => c[0].startsWith('cloudflare/'));
    expect(cfCalls.length).toBe(1);
  });

  it('skips Cloudflare R2 storage when CF has error', async () => {
    extractCloudflareAnalytics.mockRejectedValue(new Error('cf err'));
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const cfCalls = r2.put.mock.calls.filter(c => c[0].startsWith('cloudflare/'));
    expect(cfCalls).toHaveLength(0);
  });

  // ── Branch #24: Bing data storage ─────────────────────────────────────

  it('stores Bing data when no error', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const bingCalls = r2.put.mock.calls.filter(c => c[0].startsWith('bing/'));
    expect(bingCalls.length).toBe(1);
  });

  it('skips Bing R2 storage when Bing has error', async () => {
    extractBingWebmaster.mockRejectedValue(new Error('bing err'));
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const bingCalls = r2.put.mock.calls.filter(c => c[0].startsWith('bing/'));
    expect(bingCalls).toHaveLength(0);
  });

  // ── Branch #25: Shopify data storage ──────────────────────────────────

  it('stores Shopify data when no error', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const shopCalls = r2.put.mock.calls.filter(c => c[0].startsWith('shopify/'));
    expect(shopCalls.length).toBe(1);
  });

  it('skips Shopify R2 storage when Shopify has error', async () => {
    extractShopifyData.mockRejectedValue(new Error('shop err'));
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const shopCalls = r2.put.mock.calls.filter(c => c[0].startsWith('shopify/'));
    expect(shopCalls).toHaveLength(0);
  });

  it('skips Shopify R2 storage when Shopify returns null', async () => {
    extractShopifyData.mockResolvedValue(null);
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const shopCalls = r2.put.mock.calls.filter(c => c[0].startsWith('shopify/'));
    expect(shopCalls).toHaveLength(0);
  });

  // ── Branch #26: platform adapter R2 storage ───────────────────────────

  it('stores platform adapter data to R2 when successful', async () => {
    const adapterMap = new Map([
      ['firebase', { success: true, data: { sessions: 42 } }],
    ]);
    createPlatformRegistry.mockReturnValue({
      extractConnected: vi.fn().mockResolvedValue(adapterMap),
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const firebaseCalls = r2.put.mock.calls.filter(c => c[0].startsWith('firebase/'));
    expect(firebaseCalls.length).toBe(1);
  });

  it('skips platform adapter R2 storage when adapter had error', async () => {
    const adapterMap = new Map([
      ['vercel', { success: false, errors: [{ message: 'no creds' }] }],
    ]);
    createPlatformRegistry.mockReturnValue({
      extractConnected: vi.fn().mockResolvedValue(adapterMap),
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const vercelCalls = r2.put.mock.calls.filter(c => c[0].startsWith('vercel/'));
    expect(vercelCalls).toHaveLength(0);
  });

  // ── Branch #27: R2 storage failure (catch, non-throwing) ──────────────

  it('does not throw when R2 put fails', async () => {
    const r2 = makeR2Bucket();
    r2.put.mockRejectedValue(new Error('R2 down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const env = makeEnv({ R2_ANALYTICS: r2 });
    const results = await extractData(env);
    // Extraction still returns results
    expect(results.gsc).toBeDefined();
    expect(calledWithText(spy, 'Failed to store raw data to R2')).toBe(true);
    spy.mockRestore();
  });

  // ── Batch writing: > 10 daily totals triggers multiple batches ────────

  it('batches per-day R2 writes in groups of 10', async () => {
    const dailyTotals = Array.from({ length: 25 }, (_, i) => ({
      date: `2026-02-${String(i + 1).padStart(2, '0')}`,
      clicks: i,
      impressions: i * 10,
      ctr: 0.1,
      position: 3,
    }));
    extractGoogleSearchConsole.mockResolvedValue({
      queries: [],
      pages: [],
      dailyTotals,
      period: { startDate: '2026-02-01', endDate: '2026-02-25' },
      date: '2026-02-25',
    });
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    await extractData(env);
    const dailyCalls = r2.put.mock.calls.filter(c => c[0].startsWith('gsc/daily/'));
    expect(dailyCalls.length).toBe(25);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// handleExtractRequest
// ─────────────────────────────────────────────────────────────────────────

describe('handleExtractRequest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupHappyPath();
  });

  // ── Branch #28: tenant ternary for kvGet/kvPut ────────────────────────

  it('uses env KV when no tenant', async () => {
    const kv = makeKV();
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    expect(resp.status).toBe(200);
    expect(kv.put).toHaveBeenCalled();
  });

  it('uses tenant KV helpers when tenant provided', async () => {
    const tenant = makeTenant();
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    const resp = await handleExtractRequest(req, env, tenant);
    expect(resp.status).toBe(200);
    expect(tenant.kvPut).toHaveBeenCalled();
  });

  // ── Branch #29: request.json() failure ────────────────────────────────

  it('handles malformed JSON body gracefully', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = {
      json: vi.fn().mockRejectedValue(new SyntaxError('Unexpected token')),
    };
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.success).toBe(true);
    // defaults: source='all', forceRefresh=false
  });

  // ── Branch #30–31: default source + forceRefresh ──────────────────────

  it('defaults source to "all" when not specified', async () => {
    const kv = makeKV();
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({});
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.extraction.source).toBe('all');
  });

  it('defaults forceRefresh to false', async () => {
    const recentTime = new Date(Date.now() - 30 * 60 * 1000).toISOString(); // 30min ago
    const kv = makeKV({ 'last-extraction-time': recentTime });
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({});
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.fromCache).toBe(true);
  });

  // ── Branch #32–33: cache check (!forceRefresh && cached && hoursSince < 2)

  it('returns cached response when recent extraction exists (< 2 hours)', async () => {
    const recentTime = new Date(Date.now() - 60 * 60 * 1000).toISOString(); // 1 hour ago
    const kv = makeKV({ 'last-extraction-time': recentTime });
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({});
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.fromCache).toBe(true);
    expect(body.lastExtractionTime).toBe(recentTime);
  });

  it('re-extracts when cache is stale (> 2 hours)', async () => {
    const staleTime = new Date(Date.now() - 3 * 3600 * 1000).toISOString(); // 3 hours ago
    const kv = makeKV({ 'last-extraction-time': staleTime });
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({});
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.fromCache).toBeUndefined();
    expect(body.extraction).toBeDefined();
  });

  it('re-extracts when no cached time exists', async () => {
    const kv = makeKV(); // no 'last-extraction-time'
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({});
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.extraction).toBeDefined();
  });

  it('bypasses cache when forceRefresh is true', async () => {
    const recentTime = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const kv = makeKV({ 'last-extraction-time': recentTime });
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({ forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.fromCache).toBeUndefined();
    expect(body.extraction).toBeDefined();
  });

  // ── Branch #34–37: per-source extraction ──────────────────────────────

  it('extracts only GSC when source=gsc', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    await handleExtractRequest(req, env);
    expect(extractGoogleSearchConsole).toHaveBeenCalled();
    expect(extractBingWebmaster).not.toHaveBeenCalled();
    expect(extractCloudflareAnalytics).not.toHaveBeenCalled();
    expect(extractShopifyData).not.toHaveBeenCalled();
  });

  it('extracts only Bing when source=bing', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'bing', forceRefresh: true });
    await handleExtractRequest(req, env);
    expect(extractBingWebmaster).toHaveBeenCalled();
    expect(extractGoogleSearchConsole).not.toHaveBeenCalled();
  });

  it('extracts only Cloudflare when source=cloudflare', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'cloudflare', forceRefresh: true });
    await handleExtractRequest(req, env);
    expect(extractCloudflareAnalytics).toHaveBeenCalled();
    expect(extractGoogleSearchConsole).not.toHaveBeenCalled();
  });

  it('extracts only Shopify when source=shopify', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'shopify', forceRefresh: true });
    await handleExtractRequest(req, env);
    expect(extractShopifyData).toHaveBeenCalled();
    expect(extractGoogleSearchConsole).not.toHaveBeenCalled();
  });

  it('extracts all sources when source=all', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'all', forceRefresh: true });
    await handleExtractRequest(req, env);
    expect(extractGoogleSearchConsole).toHaveBeenCalled();
    expect(extractBingWebmaster).toHaveBeenCalled();
    expect(extractCloudflareAnalytics).toHaveBeenCalled();
    expect(extractShopifyData).toHaveBeenCalled();
  });

  // ── Branch #37 nested: Shopify null in handler ────────────────────────

  it('handles Shopify returning null in handler (not configured)', async () => {
    extractShopifyData.mockResolvedValue(null);
    const spy = vi.spyOn(console, 'log').mockImplementation(() => { });
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'shopify', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.success).toBe(true);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Shopify not configured'));
    spy.mockRestore();
  });

  // ── Catch branches for individual extractors inside handler ───────────

  it('catches GSC failure in handler without crashing', async () => {
    extractGoogleSearchConsole.mockRejectedValue(new Error('GSC fail in handler'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.success).toBe(true);
    expect(body.extraction.results.gsc.error).toBe('GSC fail in handler');
  });

  it('catches Bing failure in handler', async () => {
    extractBingWebmaster.mockRejectedValue(new Error('Bing fail'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'bing', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.extraction.results.bing.error).toBe('Bing fail');
  });

  it('catches Cloudflare failure in handler', async () => {
    extractCloudflareAnalytics.mockRejectedValue(new Error('CF fail'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'cloudflare', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.extraction.results.cloudflare.error).toBe('CF fail');
  });

  it('catches Shopify failure in handler', async () => {
    extractShopifyData.mockRejectedValue(new Error('Shopify fail'));
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'shopify', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(body.extraction.results.shopify.error).toBe('Shopify fail');
  });

  // ── Branch #38: R2 storage in handler ─────────────────────────────────

  it('stores to R2 from handler when R2_ANALYTICS present', async () => {
    const r2 = makeR2Bucket();
    const env = makeEnv({ R2_ANALYTICS: r2 });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    await handleExtractRequest(req, env);
    expect(r2.put).toHaveBeenCalled();
  });

  it('skips R2 from handler when R2_ANALYTICS absent', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    expect(resp.status).toBe(200);
  });

  // ── Branch #39: source=all stores last-full-extraction marker ─────────

  it('stores last-full-extraction when source=all', async () => {
    const kv = makeKV();
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({ source: 'all', forceRefresh: true });
    await handleExtractRequest(req, env);
    const fullExtractionCalls = kv.put.mock.calls.filter(c => c[0] === 'last-full-extraction');
    expect(fullExtractionCalls.length).toBe(1);
  });

  it('does NOT store last-full-extraction when source is specific', async () => {
    const kv = makeKV();
    const env = makeEnv({ KV_ANALYTICS: kv, R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    await handleExtractRequest(req, env);
    const fullExtractionCalls = kv.put.mock.calls.filter(c => c[0] === 'last-full-extraction');
    expect(fullExtractionCalls).toHaveLength(0);
  });

  // ── Branch #40: top-level catch returns 500 ───────────────────────────

  it('returns 500 when handler itself throws', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    // Make KV put throw to trigger the outer catch
    env.KV_ANALYTICS.put.mockRejectedValue(new Error('KV write fail'));
    const req = makeRequest({ forceRefresh: true });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const resp = await handleExtractRequest(req, env);
    expect(resp.status).toBe(500);
    const body = JSON.parse(await resp.text());
    expect(body.success).toBe(false);
    expect(body.error).toBe('KV write fail');
    spy.mockRestore();
  });

  // ── Response structure checks ─────────────────────────────────────────

  it('includes durationMs in successful extraction response', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    const body = JSON.parse(await resp.text());
    expect(typeof body.extraction.durationMs).toBe('number');
    expect(body.extraction.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('sets Content-Type to application/json on success', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    const req = makeRequest({ source: 'gsc', forceRefresh: true });
    const resp = await handleExtractRequest(req, env);
    expect(resp.headers.get('Content-Type')).toBe('application/json');
  });

  it('sets Content-Type to application/json on error', async () => {
    const env = makeEnv({ R2_ANALYTICS: null });
    env.KV_ANALYTICS.put.mockRejectedValue(new Error('fail'));
    const req = makeRequest({ forceRefresh: true });
    vi.spyOn(console, 'error').mockImplementation(() => { });
    const resp = await handleExtractRequest(req, env);
    expect(resp.headers.get('Content-Type')).toBe('application/json');
    vi.restoreAllMocks();
  });
});
