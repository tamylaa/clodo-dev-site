/**
 * PageSpeed Insights Extractor — Core Web Vitals + Performance Scores
 *
 * Uses Google's free PageSpeed Insights API (no API key required for basic usage,
 * API key recommended for higher quotas — 25K requests/day with key).
 *
 * Fetches:
 *  - LCP (Largest Contentful Paint) — loading performance
 *  - FID/INP (First Input Delay / Interaction to Next Paint) — interactivity
 *  - CLS (Cumulative Layout Shift) — visual stability
 *  - Performance score (0-100)
 *  - Opportunities (render-blocking resources, image optimization, etc.)
 *
 * Results feed into:
 *  - Health score (performance dimension)
 *  - AI prompt (page-level performance bottlenecks)
 *  - Opportunity scorer (penalize slow pages)
 *  - Cockpit (CWV health cards)
 */

import { PAGESPEED_API } from '../config/api-constants.mjs';

const PSI_API = PAGESPEED_API.BASE_URL;

// CWV thresholds per Google's official guidelines
const CWV_THRESHOLDS = {
  LCP:  { good: 2500, poor: 4000 },   // ms
  FID:  { good: 100,  poor: 300 },     // ms
  INP:  { good: 200,  poor: 500 },     // ms
  CLS:  { good: 0.1,  poor: 0.25 },    // score
  TTFB: { good: 800,  poor: 1800 },    // ms
  FCP:  { good: 1800, poor: 3000 }     // ms
};

/**
 * Run PageSpeed Insights for a set of page URLs.
 *
 * @param {string[]} urls - Page URLs to audit (typically top pages from GSC)
 * @param {object} [options]
 * @param {string} [options.apiKey] - Google PageSpeed API key (optional but recommended)
 * @param {number} [options.concurrency=2] - Max concurrent requests (PSI API is rate-limited)
 * @param {number} [options.timeout=30000] - Per-request timeout
 * @param {string} [options.strategy='mobile'] - 'mobile' or 'desktop'
 * @returns {Promise<PageSpeedReport>}
 */
export async function runPageSpeedAudit(urls, options = {}) {
  if (!urls || !Array.isArray(urls)) {urls = [];}
  const {
    apiKey = null,
    concurrency = 2,
    timeout = 30000,
    strategy = 'mobile'
  } = options;

  const results = [];
  const errors = [];

  // Process in small batches — PSI API is rate-limited
  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(
      batch.map(url => fetchPageSpeed(url, { apiKey, timeout, strategy }))
    );

    for (let j = 0; j < batchResults.length; j++) {
      if (batchResults[j].status === 'fulfilled' && batchResults[j].value) {
        results.push(batchResults[j].value);
      } else {
        errors.push({
          url: batch[j],
          error: batchResults[j].reason?.message || 'Unknown error'
        });
      }
    }

    // Rate limit: wait between batches to avoid 429s
    if (i + concurrency < urls.length) {
      await new Promise(r => setTimeout(r, 1500));
    }
  }

  const summary = buildPageSpeedSummary(results);

  return {
    pages: results,
    errors,
    summary,
    auditedAt: new Date().toISOString(),
    strategy,
    totalPages: urls.length,
    successfulPages: results.length,
    failedPages: errors.length
  };
}

/**
 * Fetch PageSpeed Insights for a single URL with retry on 429.
 */
async function fetchPageSpeed(url, { apiKey, timeout, strategy }) {
  const params = new URLSearchParams({
    url,
    strategy,
    category: 'performance'
  });
  if (apiKey) {params.set('key', apiKey);}

  const maxRetries = 3;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(`${PSI_API}?${params}`, {
        signal: controller.signal,
        headers: { 'Accept': 'application/json' }
      });

      if (response.status === 429 && attempt < maxRetries) {
        clearTimeout(timer);
        const backoff = (attempt + 1) * 10000; // 10s, 20s, 30s
        console.log(`[PageSpeed] 429 rate limited for ${url} — retrying in ${backoff / 1000}s (attempt ${attempt + 1}/${maxRetries})`);
        await new Promise(r => setTimeout(r, backoff));
        continue;
      }

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`PSI API ${response.status}: ${errBody.substring(0, 200)}`);
      }

      const data = await response.json();
      return parsePageSpeedResult(url, data);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Parse the raw PSI API response into a structured result.
 */
function parsePageSpeedResult(url, data) {
  const lighthouse = data.lighthouseResult || {};
  const fieldData = data.loadingExperience || {};

  // Lab data from Lighthouse
  const audits = lighthouse.audits || {};
  const labLCP = audits['largest-contentful-paint']?.numericValue || null;
  const labFCP = audits['first-contentful-paint']?.numericValue || null;
  const labCLS = audits['cumulative-layout-shift']?.numericValue || null;
  const labTBT = audits['total-blocking-time']?.numericValue || null; // proxy for FID/INP
  const labTTFB = audits['server-response-time']?.numericValue || null;
  const labSI = audits['speed-index']?.numericValue || null;

  // Performance score (0-1 from Lighthouse, display as 0-100)
  const perfScore = Math.round((lighthouse.categories?.performance?.score || 0) * 100);

  // Field data (CrUX — real-user metrics, may not be available for low-traffic sites)
  const fieldMetrics = fieldData.metrics || {};
  const fieldLCP = extractFieldMetric(fieldMetrics, 'LARGEST_CONTENTFUL_PAINT_MS');
  const fieldINP = extractFieldMetric(fieldMetrics, 'INTERACTION_TO_NEXT_PAINT');
  const fieldFID = extractFieldMetric(fieldMetrics, 'FIRST_INPUT_DELAY_MS');
  const fieldCLS = extractFieldMetric(fieldMetrics, 'CUMULATIVE_LAYOUT_SHIFT_SCORE');
  const fieldFCP = extractFieldMetric(fieldMetrics, 'FIRST_CONTENTFUL_PAINT_MS');
  const fieldTTFB = extractFieldMetric(fieldMetrics, 'EXPERIMENTAL_TIME_TO_FIRST_BYTE');

  const hasFieldData = fieldData.overall_category !== undefined;
  const fieldOverall = fieldData.overall_category || 'NONE'; // FAST, AVERAGE, SLOW

  // Core Web Vitals assessment — prefer field data, fallback to lab
  const cwv = {
    lcp: {
      value: fieldLCP?.p75 ?? labLCP,
      source: fieldLCP ? 'field' : 'lab',
      rating: rateCWV('LCP', fieldLCP?.p75 ?? labLCP),
      unit: 'ms'
    },
    inp: {
      value: fieldINP?.p75 ?? fieldFID?.p75 ?? labTBT,
      source: fieldINP ? 'field' : fieldFID ? 'field' : 'lab-tbt',
      rating: rateCWV('INP', fieldINP?.p75 ?? fieldFID?.p75 ?? (labTBT ? labTBT * 0.6 : null)),
      unit: 'ms'
    },
    cls: {
      value: fieldCLS?.p75 ?? labCLS,
      source: fieldCLS ? 'field' : 'lab',
      rating: rateCWV('CLS', fieldCLS?.p75 ?? labCLS),
      unit: ''
    },
    fcp: {
      value: fieldFCP?.p75 ?? labFCP,
      source: fieldFCP ? 'field' : 'lab',
      rating: rateCWV('FCP', fieldFCP?.p75 ?? labFCP),
      unit: 'ms'
    },
    ttfb: {
      value: fieldTTFB?.p75 ?? labTTFB,
      source: fieldTTFB ? 'field' : 'lab',
      rating: rateCWV('TTFB', fieldTTFB?.p75 ?? labTTFB),
      unit: 'ms'
    }
  };

  // Extract actionable opportunities from Lighthouse
  const opportunities = extractOpportunities(audits);

  // Diagnostics (informational audits)
  const diagnostics = extractDiagnostics(audits);

  return {
    url,
    performanceScore: perfScore,
    hasFieldData,
    fieldOverall,
    cwv,
    opportunities,
    diagnostics,
    labMetrics: {
      lcp: labLCP,
      fcp: labFCP,
      cls: labCLS,
      tbt: labTBT,
      ttfb: labTTFB,
      si: labSI
    }
  };
}

/**
 * Extract a CrUX field metric's p75 and distribution.
 */
function extractFieldMetric(metrics, key) {
  const metric = metrics[key];
  if (!metric) {return null;}

  const percentile = metric.percentile;
  const distributions = metric.distributions || [];

  return {
    p75: percentile,
    good: distributions[0]?.proportion || 0,
    needsImprovement: distributions[1]?.proportion || 0,
    poor: distributions[2]?.proportion || 0
  };
}

/**
 * Rate a CWV metric value against Google's thresholds.
 * @returns {'good' | 'needs-improvement' | 'poor' | 'unknown'}
 */
function rateCWV(metric, value) {
  if (value == null) {return 'unknown';}
  const t = CWV_THRESHOLDS[metric];
  if (!t) {return 'unknown';}
  if (value <= t.good) {return 'good';}
  if (value <= t.poor) {return 'needs-improvement';}
  return 'poor';
}

/**
 * Extract actionable Lighthouse opportunities (things that can be fixed).
 */
function extractOpportunities(audits) {
  const opportunityKeys = [
    'render-blocking-resources',
    'unused-css-rules',
    'unused-javascript',
    'offscreen-images',
    'unminified-css',
    'unminified-javascript',
    'modern-image-formats',
    'uses-optimized-images',
    'uses-responsive-images',
    'uses-text-compression',
    'efficient-animated-content',
    'uses-rel-preconnect',
    'uses-rel-preload',
    'font-display',
    'third-party-summary',
    'lcp-lazy-loaded',
    'prioritize-lcp-image'
  ];

  return opportunityKeys
    .map(key => {
      const audit = audits[key];
      if (!audit || audit.score === 1 || audit.score === null) {return null;}

      return {
        id: key,
        title: audit.title,
        description: (audit.description || '').replace(/\[.*?\]\(.*?\)/g, '').trim().substring(0, 200),
        savings: audit.numericValue ? Math.round(audit.numericValue) : null,
        savingsUnit: audit.numericUnit || 'ms',
        score: audit.score,
        severity: audit.score <= 0.5 ? 'high' : 'medium'
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.score || 0) - (b.score || 0)); // worst-scoring first
}

/**
 * Extract diagnostic information (not directly fixable but informative).
 */
function extractDiagnostics(audits) {
  const diagKeys = [
    'dom-size',
    'mainthread-work-breakdown',
    'bootup-time',
    'critical-request-chains',
    'network-requests',
    'total-byte-weight'
  ];

  return diagKeys
    .map(key => {
      const audit = audits[key];
      if (!audit || audit.score === 1) {return null;}
      return {
        id: key,
        title: audit.title,
        value: audit.displayValue || null,
        score: audit.score
      };
    })
    .filter(Boolean);
}

/**
 * Build aggregate summary across all audited pages.
 */
function buildPageSpeedSummary(results) {
  if (results.length === 0) {
    return {
      avgPerformanceScore: 0,
      cwvPassing: 0,
      cwvFailing: 0,
      avgLCP: null,
      avgCLS: null,
      avgINP: null,
      topIssues: [],
      performanceTier: 'unknown'
    };
  }

  const scores = results.map(r => r.performanceScore);
  const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);

  // Count pages passing/failing CWV assessment
  let passing = 0, failing = 0;
  for (const r of results) {
    const lcpOk = r.cwv.lcp.rating !== 'poor';
    const inpOk = r.cwv.inp.rating !== 'poor';
    const clsOk = r.cwv.cls.rating !== 'poor';
    if (lcpOk && inpOk && clsOk) {passing++;}
    else {failing++;}
  }

  // Aggregate CWV averages
  const lcpValues = results.map(r => r.cwv.lcp.value).filter(v => v != null);
  const clsValues = results.map(r => r.cwv.cls.value).filter(v => v != null);
  const inpValues = results.map(r => r.cwv.inp.value).filter(v => v != null);

  const avgLCP = lcpValues.length ? Math.round(lcpValues.reduce((a, b) => a + b, 0) / lcpValues.length) : null;
  const avgCLS = clsValues.length ? Number((clsValues.reduce((a, b) => a + b, 0) / clsValues.length).toFixed(3)) : null;
  const avgINP = inpValues.length ? Math.round(inpValues.reduce((a, b) => a + b, 0) / inpValues.length) : null;

  // Aggregate top issues across all pages
  const issueCount = {};
  for (const r of results) {
    for (const opp of r.opportunities) {
      issueCount[opp.id] = (issueCount[opp.id] || { ...opp, count: 0 });
      issueCount[opp.id].count++;
    }
  }
  const topIssues = Object.values(issueCount)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
    .map(({ id, title, count, severity }) => ({ id, title, count, severity }));

  const performanceTier =
    avgScore >= 90 ? 'excellent' :
    avgScore >= 70 ? 'good' :
    avgScore >= 50 ? 'needs-work' : 'poor';

  return {
    avgPerformanceScore: avgScore,
    cwvPassing: passing,
    cwvFailing: failing,
    avgLCP,
    avgCLS,
    avgINP,
    topIssues,
    performanceTier,
    pagesAudited: results.length
  };
}

/**
 * Get the worst CWV issues for a specific page — for injection into AI prompt.
 * @param {object} pageResult - A single page's PSI result
 * @returns {string[]} Human-readable issue descriptions
 */
export function getPageCWVIssues(pageResult) {
  if (!pageResult) {return [];}
  const issues = [];
  const cwv = pageResult.cwv || {};
  const performanceScore = pageResult.performanceScore;
  const opportunities = pageResult.opportunities || [];

  if (cwv.lcp?.rating === 'poor') {
    issues.push(`LCP is ${(cwv.lcp.value / 1000).toFixed(1)}s (poor — Google threshold is 2.5s). This blocks ranking improvement.`);
  } else if (cwv.lcp?.rating === 'needs-improvement') {
    issues.push(`LCP is ${(cwv.lcp.value / 1000).toFixed(1)}s (needs improvement — aim for <2.5s)`);
  }

  if (cwv.cls?.rating === 'poor') {
    issues.push(`CLS is ${cwv.cls.value.toFixed(3)} (poor — Google threshold is 0.1). Layout shifts hurt user experience and rankings.`);
  }

  if (cwv.inp?.rating === 'poor') {
    issues.push(`INP is ${Math.round(cwv.inp.value)}ms (poor — Google threshold is 200ms). Page is slow to respond to interactions.`);
  }

  if (performanceScore != null && performanceScore < 50) {
    issues.push(`Lighthouse performance score is ${performanceScore}/100 — this page needs significant optimization.`);
  }

  // Top 3 fixable opportunities
  for (const opp of opportunities.slice(0, 3)) {
    if (opp.savings && opp.savingsUnit === 'ms' && opp.savings > 200) {
      issues.push(`${opp.title}: potential ${(opp.savings / 1000).toFixed(1)}s saving`);
    } else if (opp.savings && opp.savingsUnit === 'byte' && opp.savings > 50000) {
      issues.push(`${opp.title}: potential ${Math.round(opp.savings / 1024)}KB saving`);
    }
  }

  return issues;
}
