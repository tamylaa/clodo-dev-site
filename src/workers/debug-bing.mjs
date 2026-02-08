/**
 * Bing Webmaster API Diagnostic
 * Tests every assumption about the Bing API to find the real issue.
 *
 * Official Bing API docs say:
 *   Base URL: https://ssl.bing.com/webmaster/api.svc/json/
 *   Auth:     ?apikey=<key> (query parameter, NOT a header)
 *   Methods:  GetUserSites, GetQueryStats, GetRankAndTrafficStats, GetPageStats, etc.
 *
 * Our extractor was using a WRONG URL:
 *   https://www.bingwebmastertools.com/api/v1/sites/...
 *   with X-API-Key header — this is not a real Bing API.
 */

const BING_OFFICIAL_BASE = 'https://ssl.bing.com/webmaster/api.svc/json';

export async function handleBingDiagnostic(req, env) {
  const apiKey = env.BING_WEBMASTER_API_KEY;
  const siteUrl = env.SITE_URL || 'https://clodo.dev';

  const results = {
    timestamp: new Date().toISOString(),
    config: {
      hasApiKey: !!apiKey,
      apiKeyLength: apiKey ? apiKey.length : 0,
      apiKeyPrefix: apiKey ? apiKey.substring(0, 4) + '...' : null,
      siteUrl,
      officialBase: BING_OFFICIAL_BASE,
      wrongBase: 'https://www.bingwebmastertools.com/api/v1'
    },
    tests: []
  };

  if (!apiKey) {
    results.tests.push({
      name: 'API Key Check',
      status: 'FAIL',
      detail: 'BING_WEBMASTER_API_KEY secret is not set'
    });
    return jsonResponse(results);
  }

  // ── Test 1: The WRONG URL our code was using ─────────────────────────────
  await runTest(results, 'WRONG URL (old code)', async () => {
    const url = `https://www.bingwebmastertools.com/api/v1/sites/${encodeURIComponent(siteUrl)}/search-analytics/queries`;
    const resp = await fetch(url, {
      headers: { 'X-API-Key': apiKey }
    });
    return {
      url,
      authMethod: 'X-API-Key header',
      status: resp.status,
      statusText: resp.statusText,
      headers: Object.fromEntries([...resp.headers]),
      body: await safeBody(resp)
    };
  });

  // ── Test 2: Official API — GetUserSites (no siteUrl needed) ──────────────
  await runTest(results, 'Official API: GetUserSites', async () => {
    const url = `${BING_OFFICIAL_BASE}/GetUserSites?apikey=${apiKey}`;
    const resp = await fetch(url, {
      headers: { 'Content-Type': 'application/json' }
    });
    return {
      url: url.replace(apiKey, '<REDACTED>'),
      authMethod: 'apikey query param',
      status: resp.status,
      statusText: resp.statusText,
      body: await safeBody(resp)
    };
  });

  // ── Test 3: Official API — GetQueryStats ─────────────────────────────────
  await runTest(results, 'Official API: GetQueryStats', async () => {
    const url = `${BING_OFFICIAL_BASE}/GetQueryStats?siteUrl=${encodeURIComponent(siteUrl)}&apikey=${apiKey}`;
    const resp = await fetch(url, {
      headers: { 'Content-Type': 'application/json' }
    });
    return {
      url: url.replace(apiKey, '<REDACTED>'),
      status: resp.status,
      statusText: resp.statusText,
      body: await safeBody(resp)
    };
  });

  // ── Test 4: Official API — GetRankAndTrafficStats ────────────────────────
  await runTest(results, 'Official API: GetRankAndTrafficStats', async () => {
    const url = `${BING_OFFICIAL_BASE}/GetRankAndTrafficStats?siteUrl=${encodeURIComponent(siteUrl)}&apikey=${apiKey}`;
    const resp = await fetch(url, {
      headers: { 'Content-Type': 'application/json' }
    });
    return {
      url: url.replace(apiKey, '<REDACTED>'),
      status: resp.status,
      statusText: resp.statusText,
      body: await safeBody(resp)
    };
  });

  // ── Test 5: Official API — GetPageStats ──────────────────────────────────
  await runTest(results, 'Official API: GetPageStats', async () => {
    const url = `${BING_OFFICIAL_BASE}/GetPageStats?siteUrl=${encodeURIComponent(siteUrl)}&apikey=${apiKey}`;
    const resp = await fetch(url, {
      headers: { 'Content-Type': 'application/json' }
    });
    return {
      url: url.replace(apiKey, '<REDACTED>'),
      status: resp.status,
      statusText: resp.statusText,
      body: await safeBody(resp)
    };
  });

  // ── Test 6: Official API — GetCrawlStats ─────────────────────────────────
  await runTest(results, 'Official API: GetCrawlStats', async () => {
    const url = `${BING_OFFICIAL_BASE}/GetCrawlStats?siteUrl=${encodeURIComponent(siteUrl)}&apikey=${apiKey}`;
    const resp = await fetch(url, {
      headers: { 'Content-Type': 'application/json' }
    });
    return {
      url: url.replace(apiKey, '<REDACTED>'),
      status: resp.status,
      statusText: resp.statusText,
      body: await safeBody(resp)
    };
  });

  // ── Test 7: Try site URL variations (http, no trailing slash, etc.) ──────
  const siteVariations = [
    siteUrl,
    siteUrl.replace('https://', 'http://'),
    siteUrl.endsWith('/') ? siteUrl.slice(0, -1) : siteUrl + '/',
    siteUrl.replace('https://', 'http://').replace(/\/$/, '') + '/',
  ];
  // Deduplicate
  const uniqueVariations = [...new Set(siteVariations)];

  for (const variant of uniqueVariations) {
    await runTest(results, `GetQueryStats with siteUrl="${variant}"`, async () => {
      const url = `${BING_OFFICIAL_BASE}/GetQueryStats?siteUrl=${encodeURIComponent(variant)}&apikey=${apiKey}`;
      const resp = await fetch(url, {
        headers: { 'Content-Type': 'application/json' }
      });
      return {
        url: url.replace(apiKey, '<REDACTED>'),
        siteUrlVariant: variant,
        status: resp.status,
        statusText: resp.statusText,
        body: await safeBody(resp)
      };
    });
  }

  // ── Summary ──────────────────────────────────────────────────────────────
  const passed = results.tests.filter(t => t.status === 'OK').length;
  const failed = results.tests.filter(t => t.status === 'FAIL').length;
  const errored = results.tests.filter(t => t.status === 'ERROR').length;
  results.summary = {
    total: results.tests.length,
    passed,
    failed,
    errored,
    verdict: passed > 0
      ? `${passed} tests passed — Bing API is reachable`
      : 'All tests failed — check API key, site verification, or Bing service status'
  };

  return jsonResponse(results);
}

// ── Helpers ────────────────────────────────────────────────────────────────────

async function runTest(results, name, fn) {
  try {
    const detail = await fn();
    const isOk = detail.status >= 200 && detail.status < 300;
    results.tests.push({
      name,
      status: isOk ? 'OK' : 'FAIL',
      detail
    });
  } catch (err) {
    results.tests.push({
      name,
      status: 'ERROR',
      detail: { error: err.message, stack: err.stack?.split('\n').slice(0, 3) }
    });
  }
}

async function safeBody(resp) {
  try {
    const text = await resp.text();
    // Try to parse as JSON for cleaner output
    try { return JSON.parse(text); } catch { /* not JSON */ }
    // Truncate very long HTML responses
    return text.length > 1000 ? text.substring(0, 1000) + '...[truncated]' : text;
  } catch {
    return '<could not read body>';
  }
}

function jsonResponse(data) {
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    }
  });
}
