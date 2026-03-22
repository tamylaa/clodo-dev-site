/**
 * Insights Engine — Core orchestrator
 *
 * Chains all insight detectors against consolidated analytics data and produces
 * a prioritized, actionable insights feed for the cockpit.
 *
 * Architecture:
 *   consolidatedData → [ detectors ] → InsightsFeed → KV cache → cockpit cards
 *
 * Each detector returns InsightResult[] with a standard shape:
 *   { type, severity, title, description, data, suggestedAction, projectedImpact, shareText }
 *
 * The engine:
 *   1. Runs all detectors in parallel (fail-safe per detector)
 *   2. Merges + deduplicates results
 *   3. Sorts by impact score (severity × projected gain)
 *   4. Marks each insight as shareable (with pre-built social text)
 *   5. Returns the full InsightsFeed for cockpit rendering + KV persistence
 */

import { detectCannibalization } from './cannibalization-detector.mjs';
import { detectContentDecay } from './content-decay-detector.mjs';
import { detectQuickWins } from './quick-wins-engine.mjs';
import { detectSearchAppearanceOpportunities } from './search-appearance-advisor.mjs';
import { classifyBrandKeywords } from './brand-classifier.mjs';
import { detectCrossSignals } from './cross-signal-detector.mjs';
import { detectEmdRisk } from './emd-risk-detector.mjs';
import { detectThinContentClusters } from './thin-content-detector.mjs';
import { detectDisappearingPages } from './disappearing-pages-detector.mjs';
import { detectSEOExperiments } from './seo-experiment-detector.mjs';
import { detectMigrationImpact } from './migration-tracker.mjs';

/**
 * @typedef {Object} InsightResult
 * @property {string} type - Detector ID (cannibalization, decay, quickwin, etc.)
 * @property {'critical'|'high'|'medium'|'low'|'info'} severity
 * @property {string} title - Short heading for the card
 * @property {string} description - 1-2 sentence explanation
 * @property {Object} data - Detector-specific payload
 * @property {string} suggestedAction - What the user should do
 * @property {number} projectedImpact - Estimated monthly click gain
 * @property {string} shareText - Pre-built text for social sharing
 * @property {string} [agentAction] - Action an agent could take autonomously
 */

/** Severity weights for sorting */
const SEVERITY_WEIGHT = { critical: 100, high: 75, medium: 50, low: 25, info: 10 };

/**
 * Run all insight detectors and produce a prioritized feed.
 *
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {string} [options.siteUrl] - The site URL for context
 * @param {string} [options.productName] - Brand name for share text
 * @param {Object} [options.indexingResults] - URL Inspection data
 * @param {Object} [options.contentAudit] - Content audit data
 * @param {Object} [options.serpAnalysis] - SERP competitor analysis
 * @returns {Promise<InsightsFeed>}
 */
export async function runInsightsEngine(consolidatedData, options = {}) {
  const { siteUrl = '', productName = 'Visibility Engine' } = options;
  const startMs = performance.now();

  // ── Run all primary detectors in parallel (each is fail-safe) ─────
  const detectorPromises = [
    _safeRun('cannibalization', () => detectCannibalization(consolidatedData)),
    _safeRun('content-decay', () => detectContentDecay(consolidatedData)),
    _safeRun('quick-wins', () => detectQuickWins(consolidatedData)),
    _safeRun('search-appearance', () => detectSearchAppearanceOpportunities(consolidatedData, options)),
    _safeRun('brand-split', () => classifyBrandKeywords(consolidatedData, options)),
    _safeRun('emd-risk', () => detectEmdRisk(consolidatedData, options)),
    _safeRun('thin-content', () => detectThinContentClusters(consolidatedData, options)),
    _safeRun('disappearing-pages', () => detectDisappearingPages(consolidatedData, options)),
    _safeRun('seo-experiment', () => detectSEOExperiments(consolidatedData, options)),
    _safeRun('migration-tracker', () => detectMigrationImpact(consolidatedData, options)),
  ];

  const detectorResults = await Promise.all(detectorPromises);

  // ── Merge all insights ────────────────────────────────────────────
  /** @type {InsightResult[]} */
  let allInsights = [];
  const detectorStats = {};

  for (const { name, insights, error } of detectorResults) {
    detectorStats[name] = { count: insights.length, error: error || null };
    allInsights = allInsights.concat(insights);
  }

  // ── Run second-pass cross-signal detector (needs primary results) ─
  const crossResult = await _safeRun('cross-signal', () => detectCrossSignals(allInsights, consolidatedData));
  detectorStats['cross-signal'] = { count: crossResult.insights.length, error: crossResult.error || null };
  allInsights = allInsights.concat(crossResult.insights);

  // ── Deduplicate by type+title ────────────────────────────────────
  const seen = new Set();
  allInsights = allInsights.filter(insight => {
    const key = `${insight.type}:${insight.title}`;
    if (seen.has(key)) { return false; }
    seen.add(key);
    return true;
  });

  // ── Sort by impact score (severity weight × projected impact) ────
  allInsights.sort((a, b) => {
    const scoreA = (SEVERITY_WEIGHT[a.severity] || 10) * Math.max(a.projectedImpact, 1);
    const scoreB = (SEVERITY_WEIGHT[b.severity] || 10) * Math.max(b.projectedImpact, 1);
    return scoreB - scoreA;
  });

  // ── Add share text to each insight ────────────────────────────────
  for (const insight of allInsights) {
    if (!insight.shareText) {
      insight.shareText = _buildShareText(insight, siteUrl, productName);
    }
  }

  const elapsedMs = Math.round(performance.now() - startMs);

  return {
    insights: allInsights,
    summary: {
      total: allInsights.length,
      bySeverity: _countBy(allInsights, 'severity'),
      byType: _countBy(allInsights, 'type'),
      detectors: detectorStats,
      generatedAt: new Date().toISOString(),
      elapsedMs,
    },
    // Top 3 for the Pulse view quick-access
    topInsights: allInsights.slice(0, 3),
    // Insights that agents can act on
    agentActionable: allInsights.filter(i => i.agentAction),
  };
}

/** Per-detector timeout (5 seconds) to avoid blocking the pipeline */
const DETECTOR_TIMEOUT_MS = 5000;

/**
 * Run a single detector with error isolation and timeout.
 */
async function _safeRun(name, fn) {
  try {
    const result = await Promise.race([
      Promise.resolve(fn()),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Detector "${name}" timed out after ${DETECTOR_TIMEOUT_MS}ms`)), DETECTOR_TIMEOUT_MS)
      ),
    ]);
    const insights = Array.isArray(result) ? result : [];
    return { name, insights, error: null };
  } catch (err) {
    console.warn(`[InsightsEngine] Detector "${name}" failed: ${err.message}`);
    return { name, insights: [], error: err.message };
  }
}

/**
 * Build shareable text for an insight.
 */
function _buildShareText(insight, siteUrl, productName) {
  let domain = 'my site';
  try { if (siteUrl) { domain = new URL(siteUrl).hostname; } } catch { /* keep default */ }
  switch (insight.type) {
    case 'cannibalization':
      return `🔍 Found ${insight.data?.query ? `"${insight.data.query}"` : 'keywords'} ranking on multiple pages — cannibalizing my own rankings! Fixing this with ${productName}.`;
    case 'content-decay':
      return `📉 Detected ${insight.data?.pagesDecaying || 'several'} pages losing traffic on ${domain}. Time to refresh content! Spotted by ${productName}.`;
    case 'quick-win':
      return `⚡ Found ${insight.data?.projectedGain ? `+${insight.data.projectedGain} clicks/month` : 'quick wins'} hiding in ${domain}'s search data. Simple title/meta fixes could unlock them.`;
    case 'search-appearance':
      return `✨ ${domain} is missing ${insight.data?.missingType || 'rich results'} in search — could boost CTR by ${insight.data?.ctrLift || '15-30'}%. Found via ${productName}.`;
    case 'brand-split':
      return `📊 ${insight.data?.nonBrandPct ? `${insight.data.nonBrandPct}%` : 'Most'} of ${domain}'s search traffic comes from non-brand queries. Here's the growth playbook.`;
    case 'cross-signal':
      return `🔗 Found ${insight.data?.pagesAffected || 'pages'} on ${domain} hit by BOTH traffic decay AND keyword cannibalization — internal competition is accelerating the decline. Diagnosed by ${productName}.`;
    case 'emd-risk':
      return `⚠️ ${domain} shows EMD over-optimization: domain keyword repeated in title + H1 + meta across ${insight.data?.flaggedCount || 'multiple'} pages. Diversify before Google's algorithm catches on.`;
    case 'thin-content':
      return `📄 Found ${insight.data?.totalThinPages || 'multiple'} thin pages on ${domain} with < 300 words. Google's Helpful Content system penalizes sites with high proportions of low-quality pages.`;
    case 'disappearing-pages':
      return `👻 ${insight.data?.pagesDisappearing || 'Several'} pages on ${domain} silently disappeared from Google's index. Estimated loss: ${insight.data?.totalMonthlyLoss || insight.projectedImpact || '?'} clicks/month. Detected by ${productName}.`;
    case 'seo-experiment':
      return `🧪 ${insight.data?.totalExperiments || 'Multiple'} SEO experiments detected on ${domain}: ${insight.data?.improvements || 0} improvements, ${insight.data?.regressions || 0} regressions. Statistical proof that changes work. Via ${productName}.`;
    case 'migration-tracker':
      return `📦 Migration recovery for ${domain}: ${insight.data?.clickRecoveryPct || '?'}% of pre-migration traffic. ${insight.data?.pagesLost || 0} pages lost traffic, ${insight.data?.pagesGained || 0} gained. Tracked by ${productName}.`;
    default:
      return `🔎 New SEO insight discovered for ${domain}: ${insight.title}. Analyzed by ${productName}.`;
  }
}

function _countBy(arr, key) {
  const result = {};
  for (const item of arr) {
    const val = item[key] || 'unknown';
    result[val] = (result[val] || 0) + 1;
  }
  return result;
}
