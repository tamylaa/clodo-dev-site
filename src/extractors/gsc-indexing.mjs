/**
 * GSC URL Inspection Extractor
 * 
 * Uses the Google Search Console URL Inspection API to check:
 *   - Indexing status (INDEXED, NOT_INDEXED, BLOCKED, etc.)
 *   - Coverage state (submitted/indexed, crawled/not indexed, etc.)
 *   - Last crawl time and HTTP status
 *   - Mobile usability
 *   - Rich results (structured data)
 * 
 * Rate limit: 2,000 URL inspections per day per property.
 * Strategy: Prioritize pages that matter most —
 *   1. Pages with declining traffic (potential deindexing)
 *   2. New pages (verify indexing)
 *   3. Pages not inspected in 7+ days (rotation)
 *   4. Pages from sitemap but not seen in search data
 */
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { GSC_API } from '../config/api-constants.mjs';
// ─── Main Entry Point ───────────────────────────────────────────────────────

/**
 * Inspect a prioritized batch of URLs and return indexing health data.
 * 
 * @param {Object} env - Worker environment
 * @param {Object} options
 * @param {string[]} options.urls - Explicit list of URLs to inspect (optional)
 * @param {Object} options.consolidatedData - Latest consolidated data for prioritization
 * @param {number} options.budget - Max inspections this run (default: 50)
 * @returns {Promise<Object>} Indexing health report
 */
export async function inspectURLs(env, options = {}) {
  const { budget = 50 } = options;

  const authMethod = env.GOOGLE_SEARCH_CONSOLE_AUTH_METHOD || 'oauth';
  const siteUrl = env.SITE_URL;

  if (!siteUrl) {
    console.warn('[GSC-Indexing] Missing SITE_URL, skipping URL inspection');
    return { urls: [], summary: { total: 0 }, skipped: true };
  }

  // Get access token (reuse the same auth as the main GSC extractor)
  let accessToken;
  try {
    if (authMethod === 'service_account') {
      const keyData = JSON.parse(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY);
      const { getServiceAccountAccessToken } = await import('./gsc.mjs');
      accessToken = await getServiceAccountAccessToken(keyData);
    } else {
      const config = {
        clientId: env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID,
        clientSecret: env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET,
        refreshToken: env.GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN
      };
      if (!config.clientId || !config.clientSecret || !config.refreshToken) {
        console.warn('[GSC/Inspect] Missing OAuth credentials, skipping URL inspection');
        return null;
      }
      const { getGoogleAccessToken } = await import('./gsc.mjs');
      accessToken = await getGoogleAccessToken(config);
    }
  } catch (error) {
    console.error('[GSC/Inspect] Auth failed:', error.message);
    return null;
  }

  // Determine which URLs to inspect
  const urlsToInspect = options.urls
    ? options.urls.slice(0, budget)
    : await prioritizeURLs(env, options.consolidatedData, budget);

  if (urlsToInspect.length === 0) {
    console.log('[GSC/Inspect] No URLs to inspect');
    return { inspected: 0, results: [], timestamp: new Date().toISOString() };
  }

  console.log(`[GSC/Inspect] Inspecting ${urlsToInspect.length} URLs (budget: ${budget})...`);

  // Inspect in batches of 5 (parallel) to balance speed vs rate limits
  const results = [];
  const batchSize = 5;

  for (let i = 0; i < urlsToInspect.length; i += batchSize) {
    const batch = urlsToInspect.slice(i, i + batchSize);
    const batchResults = await Promise.allSettled(
      batch.map(url => inspectSingleURL(accessToken, siteUrl, url))
    );

    for (let j = 0; j < batchResults.length; j++) {
      const result = batchResults[j];
      if (result.status === 'fulfilled' && result.value) {
        results.push(result.value);
      } else {
        results.push({
          url: batch[j],
          error: result.reason?.message || 'Inspection failed',
          inspectedAt: new Date().toISOString()
        });
      }
    }
  }

  // Build summary
  const summary = buildIndexingSummary(results);

  const report = {
    timestamp: new Date().toISOString(),
    inspected: results.length,
    results,
    summary,
    budgetUsed: results.length,
    budgetRemaining: 2000 - results.length // Approximate — doesn't account for other calls today
  };

  // Store to R2
  if (env.R2_ANALYTICS) {
    const dateKey = new Date().toISOString().split('T')[0];
    await env.R2_ANALYTICS.put(
      `gsc/indexing/${dateKey}.json`,
      JSON.stringify(report),
      { httpMetadata: { contentType: 'application/json' } }
    );
  }

  // Store latest in KV for dashboard
  try {
    await env.KV_ANALYTICS.put('latest-indexing', JSON.stringify(report), {
      expirationTtl: TTL.CONSOLIDATED_DATA
    });
  } catch { /* non-critical */ }

  console.log(`[GSC/Inspect] ✓ ${results.length} URLs inspected — ${summary.indexed} indexed, ${summary.notIndexed} not indexed, ${summary.errors} errors`);

  return report;
}

// ─── URL Inspection API Call ────────────────────────────────────────────────

/**
 * Inspect a single URL via the GSC URL Inspection API
 * https://developers.google.com/search-console/docs/url-inspection
 */
async function inspectSingleURL(accessToken, siteUrl, url) {
  const response = await fetch(
    GSC_API.INSPECTION_URL,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        inspectionUrl: url,
        siteUrl: siteUrl
      })
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`URL Inspection API error ${response.status}: ${errorText.slice(0, 200)}`);
  }

  const data = await response.json();
  const result = data.inspectionResult || {};

  return {
    url,
    inspectedAt: new Date().toISOString(),

    // Indexing status
    indexingState: result.indexStatusResult?.coverageState || 'UNKNOWN',
    verdict: result.indexStatusResult?.verdict || 'UNKNOWN',
    robotsTxtState: result.indexStatusResult?.robotsTxtState || null,
    pageFetchState: result.indexStatusResult?.pageFetchState || null,
    indexingAllowed: result.indexStatusResult?.indexingState || null,

    // Crawl info
    lastCrawlTime: result.indexStatusResult?.lastCrawlTime || null,
    crawlState: result.indexStatusResult?.crawledAs || null,
    googleCanonical: result.indexStatusResult?.googleCanonical || null,
    userCanonical: result.indexStatusResult?.userCanonical || null,
    sitemap: result.indexStatusResult?.sitemap || null,
    referringUrls: result.indexStatusResult?.referringUrls || [],

    // Mobile usability
    mobileUsability: result.mobileUsabilityResult?.verdict || null,
    mobileIssues: (result.mobileUsabilityResult?.issues || []).map(i => ({
      issueType: i.issueType,
      severity: i.severity,
      message: i.message
    })),

    // Rich results
    richResults: (result.richResultsResult?.detectedItems || []).map(item => ({
      type: item.richResultType,
      items: (item.items || []).map(i => ({
        name: i.name,
        issues: (i.issues || []).map(issue => ({
          issueMessage: issue.issueMessage,
          severity: issue.severity
        }))
      }))
    })),

    // AMP (if applicable)
    ampResult: result.ampResult ? {
      verdict: result.ampResult.verdict,
      issues: (result.ampResult.issues || []).map(i => ({
        issueMessage: i.issueMessage,
        severity: i.severity
      }))
    } : null
  };
}

// ─── URL Prioritization ────────────────────────────────────────────────────

/**
 * Determine which URLs to inspect based on priority criteria
 */
async function prioritizeURLs(env, consolidatedData, budget) {
  const urls = new Map(); // url → { priority, reason }

  // 1. High priority: Pages from consolidated data with impressions but declining
  if (consolidatedData?.gsc?.pages) {
    for (const page of consolidatedData.gsc.pages) {
      if (page.page) {
        const priority = page.impressions > 100 ? 10 : page.impressions > 10 ? 5 : 1;
        urls.set(page.page, { priority, reason: 'search-active' });
      }
    }
  }

  // 2. Check previously inspected data for pages that were NOT indexed
  try {
    const previousReport = await env.KV_ANALYTICS.get('latest-indexing', 'json');
    if (previousReport?.results) {
      for (const result of previousReport.results) {
        if (result.url && result.verdict !== 'PASS') {
          // Re-inspect non-indexed pages at high priority
          const existing = urls.get(result.url);
          const newPriority = Math.max(existing?.priority || 0, 15);
          urls.set(result.url, { priority: newPriority, reason: 'previously-not-indexed' });
        }
      }
    }
  } catch { /* no previous data */ }

  // 3. Lower priority: Pages from Cloudflare with traffic but not in GSC
  if (consolidatedData?.cloudflare?.topPages) {
    const siteUrl = env?.SITE_URL ? (env.SITE_URL.startsWith('sc-domain:') ? 'https://' + env.SITE_URL.replace('sc-domain:', '') : env.SITE_URL) : '';
    for (const page of consolidatedData.cloudflare.topPages) {
      if (page.path) {
        const fullUrl = `${siteUrl}${page.path}`;
        if (!urls.has(fullUrl)) {
          urls.set(fullUrl, { priority: 3, reason: 'has-traffic-no-search' });
        }
      }
    }
  }

  // Sort by priority (highest first) and take up to budget
  return [...urls.entries()]
    .sort((a, b) => b[1].priority - a[1].priority)
    .slice(0, budget)
    .map(([url]) => url);
}

// ─── Summary Builder ────────────────────────────────────────────────────────

function buildIndexingSummary(results) {
  const validResults = results.filter(r => !r.error);

  const indexed = validResults.filter(r =>
    r.verdict === 'PASS' || r.indexingState?.includes('Submitted and indexed')
  ).length;

  const notIndexed = validResults.filter(r =>
    r.verdict === 'FAIL' || r.verdict === 'NEUTRAL'
  ).length;

  const errors = results.filter(r => r.error).length;

  // Group by indexing state
  const byState = {};
  for (const r of validResults) {
    const state = r.indexingState || 'UNKNOWN';
    byState[state] = (byState[state] || 0) + 1;
  }

  // Mobile usability summary
  const mobileFriendly = validResults.filter(r => r.mobileUsability === 'VERDICT_PASS').length;
  const mobileIssueCount = validResults.reduce((sum, r) => sum + (r.mobileIssues?.length || 0), 0);

  // Rich results summary
  const withRichResults = validResults.filter(r => r.richResults && r.richResults.length > 0).length;

  // Crawl freshness
  const crawlTimes = validResults
    .filter(r => r.lastCrawlTime)
    .map(r => new Date(r.lastCrawlTime).getTime());
  const avgCrawlAge = crawlTimes.length > 0
    ? Math.round((Date.now() - crawlTimes.reduce((a, b) => a + b, 0) / crawlTimes.length) / TTL_MS.ONE_DAY)
    : null;

  return {
    total: results.length,
    indexed,
    notIndexed,
    errors,
    byState,
    mobileFriendly,
    mobileIssueCount,
    withRichResults,
    avgCrawlAgeDays: avgCrawlAge
  };
}

// ─── Load Historical Indexing Data ──────────────────────────────────────────

/**
 * Load indexing history to detect changes over time
 * (e.g., page was indexed last week but not indexed now = deindexed alert)
 */
export async function loadIndexingHistory(env, days = 7) {
  if (!env.R2_ANALYTICS) { return []; }

  const history = [];
  const today = new Date();

  for (let i = 0; i < days; i++) {
    const date = new Date(today);
    date.setDate(date.getDate() - i);
    const dateKey = date.toISOString().split('T')[0];

    try {
      const obj = await env.R2_ANALYTICS.get(`gsc/indexing/${dateKey}.json`);
      if (obj) {
        const data = await obj.json();
        history.push(data);
      }
    } catch { /* missing day is fine */ }
  }

  return history;
}

/**
 * Detect indexing changes by comparing current vs previous inspection reports
 */
export function detectIndexingChanges(currentReport, previousReports) {
  if (!currentReport?.results || previousReports.length === 0) { return []; }

  // Build map of previous states
  const previousStates = new Map();
  for (const report of previousReports) {
    for (const result of (report.results || [])) {
      if (result.url && !result.error) {
        previousStates.set(result.url, {
          verdict: result.verdict,
          indexingState: result.indexingState,
          date: report.timestamp
        });
      }
    }
  }

  const changes = [];
  for (const result of currentReport.results) {
    if (result.error) { continue; }
    const previous = previousStates.get(result.url);
    if (!previous) { continue; }

    if (previous.verdict !== result.verdict) {
      changes.push({
        url: result.url,
        change: `${previous.verdict} → ${result.verdict}`,
        previousState: previous.indexingState,
        currentState: result.indexingState,
        previousDate: previous.date,
        currentDate: currentReport.timestamp,
        severity: result.verdict === 'FAIL' ? 'critical' : 'info'
      });
    }
  }

  return changes;
}
