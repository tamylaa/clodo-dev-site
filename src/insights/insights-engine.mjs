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
import { detectSemanticCannibalization } from './semantic-cannibalization-detector.mjs';
import { detectContentDecay } from './content-decay-detector.mjs';
import { detectQuickWins } from './quick-wins-engine.mjs';
import { detectSearchAppearanceOpportunities } from './search-appearance-advisor.mjs';
import { classifyBrandKeywords } from './brand-classifier.mjs';
import { detectCrossSignals } from './cross-signal-detector.mjs';
import { detectEmdRisk } from './emd-risk-detector.mjs';
import { detectThinContentClusters } from './thin-content-detector.mjs';
import { detectDisappearingPages } from './disappearing-pages-detector.mjs';

import { resolveInsightCategory } from '../config/insight-constants.mjs';
import { detectSEOExperiments } from './seo-experiment-detector.mjs';
import { detectMigrationImpact } from './migration-tracker.mjs';
import { detectLinkGraphIssues } from './link-graph-detector.mjs';
import { detectTechnicalIntegrity } from './technical-integrity-detector.mjs';
import { detectIndexQuality } from './index-quality-detector.mjs';
import { detectSerpOwnershipDepth } from './serp-ownership-detector.mjs';
import { detectOwnershipDeterioration } from './ownership-deterioration-detector.mjs';
import { detectOwnershipMomentum } from './ownership-momentum-detector.mjs';
import { detectSitemapHealth } from './sitemap-health-detector.mjs';
import { detectPlatformReadiness } from './platform-readiness-detector.mjs';
import { detectRenderParity } from './render-parity-detector.mjs';
import { detectCWVRootCauses } from './cwv-root-cause-detector.mjs';
import { detectEntityAuthority } from './entity-authority-detector.mjs';
import { detectFactualContradictions } from './factual-contradiction-detector.mjs';
import { detectVernacularIntentGaps } from './vernacular-intent-detector.mjs';

// ── Phase 1: SEO Polish detectors ──────────────────────────────────
import { detectLocalSEOOpportunities } from './local-seo-detector.mjs';
import { detectImageSEOIssues } from './image-seo-detector.mjs';
import { detectHreflangIssues } from './hreflang-detector.mjs';
import { detectVoiceReadinessIssues } from './voice-readiness-detector.mjs';

// ── Phase 2: AEO detectors ─────────────────────────────────────────
import { trackPAAOpportunities } from './paa-extraction-tracker.mjs';
import { detectSnippetSteals } from './snippet-steal-detector.mjs';
import { scoreAnswerConciseness } from './answer-conciseness-scorer.mjs';
import { generateAnswerTemplates } from './answer-template-generator.mjs';
import { clusterPAATopics } from './paa-topic-clusterer.mjs';
import { scoreVoiceSearchOptimization } from './voice-search-scorer.mjs';
import { trackKnowledgePanelSignals } from './knowledge-panel-tracker.mjs';
import { generateSERPPreviews } from './serp-snippet-preview.mjs';

// ── Phase 3: AO Foundation detectors ────────────────────────────────
import { detectAICrawlCompliance } from './ai-crawl-compliance-detector.mjs';
import { scoreContentFreshness } from './content-freshness-scorer.mjs';
import { scoreTopicalAuthority } from './topical-authority-scorer.mjs';
import { auditAICitationProvenance } from './ai-citation-provenance-audit.mjs';

// ── Phase 4: AO Intelligence detectors ──────────────────────────────
import { monitorLLMCitations } from './llm-citation-monitor.mjs';
import { trackBrandMentions } from './brand-mention-tracker.mjs';
import { scoreEEAT } from './eeat-composite-scorer.mjs';
import { detectAIContent } from './ai-content-detector.mjs';
import { optimizeConversationalQueries } from './conversational-query-optimizer.mjs';
import { evaluateAIOverviewCitation } from './ai-overview-citation.mjs';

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
 * @param {Object} [options.ownershipTrendline] - Loaded ownership rollups contract
 * @param {Object} [options.r2Analytics] - R2 binding for rollup fallback reads
 * @param {string} [options.tenantId] - Tenant/site scope for rollup fallback reads
 * @param {string} [options.siteId] - Site scope for rollup fallback reads
 * @returns {Promise<InsightsFeed>}
 */
export async function runInsightsEngine(consolidatedData, options = {}) {
  const { siteUrl = '', productName = 'Visibility Engine' } = options;
  const startMs = performance.now();

  // ── Data freshness validation ─────────────────────────────────────
  const dataLagDays = consolidatedData?.metadata?.dataLagDays;
  const isStale = dataLagDays != null && dataLagDays > 7;
  const staleWarnings = [];
  if (isStale) {
    staleWarnings.push({
      type: 'data-freshness',
      severity: dataLagDays > 14 ? 'high' : 'medium',
      title: `Data is ${dataLagDays} days old — insights may be outdated`,
      description: `The latest GSC data is from ${dataLagDays} days ago. Detectors are running on stale data, which may produce misleading trends. Check that the scheduled analysis cron is running correctly.`,
      data: { dataLagDays, extractedAt: consolidatedData?.metadata?.extractedAt },
      suggestedAction: 'Verify the cron scheduler is running. Trigger a manual refresh if needed.',
      projectedImpact: 0,
    });
  }

  // ── Run all primary detectors in parallel (each is fail-safe) ─────
  const detectorPromises = [
    _safeRun('cannibalization', () => detectCannibalization(consolidatedData)),
    _safeRun('semantic-cannibalization', () =>
      detectSemanticCannibalization(consolidatedData, options)
    ),
    _safeRun('content-decay', () => detectContentDecay(consolidatedData)),
    _safeRun('quick-wins', () => detectQuickWins(consolidatedData)),
    _safeRun('search-appearance', () =>
      detectSearchAppearanceOpportunities(consolidatedData, options)
    ),
    _safeRun('brand-split', () => classifyBrandKeywords(consolidatedData, options)),
    _safeRun('emd-risk', () => detectEmdRisk(consolidatedData, options)),
    _safeRun('thin-content', () => detectThinContentClusters(consolidatedData, options)),
    _safeRun('disappearing-pages', () => detectDisappearingPages(consolidatedData, options)),
    _safeRun('seo-experiment', () => detectSEOExperiments(consolidatedData, options)),
    _safeRun('migration-tracker', () => detectMigrationImpact(consolidatedData, options)),
    _safeRun('link-graph', () => detectLinkGraphIssues(consolidatedData, options)),
    _safeRun('technical-integrity', () => detectTechnicalIntegrity(consolidatedData, options)),
    _safeRun('index-quality', () => detectIndexQuality(consolidatedData, options)),
    _safeRun('serp-ownership', () => detectSerpOwnershipDepth(consolidatedData, options)),
    _safeRun('ownership-deterioration', () =>
      detectOwnershipDeterioration(consolidatedData, options)
    ),
    _safeRun('ownership-momentum', () => detectOwnershipMomentum(consolidatedData, options)),
    _safeRun('sitemap-health', () => detectSitemapHealth(consolidatedData, options)),
    _safeRun('platform-readiness', () => detectPlatformReadiness(consolidatedData, options)),
    _safeRun('render-parity', () => detectRenderParity(consolidatedData, options)),
    _safeRun('cwv-root-cause', () => detectCWVRootCauses(consolidatedData, options)),
    _safeRun('entity-authority', () => detectEntityAuthority(consolidatedData, options)),
    _safeRun('factual-contradiction', () => detectFactualContradictions(consolidatedData, options)),
    _safeRun('vernacular-intent-gap', () => detectVernacularIntentGaps(consolidatedData, options)),

    // ── Phase 1: SEO Polish ──────────────────────────────────────────
    _safeRun('local-seo', () => detectLocalSEOOpportunities(consolidatedData, options)),
    _safeRun('image-seo', () => detectImageSEOIssues(consolidatedData, options)),
    _safeRun('hreflang', () => detectHreflangIssues(consolidatedData, options)),
    _safeRun('voice-readiness', () => detectVoiceReadinessIssues(consolidatedData, options)),

    // ── Phase 2: AEO ─────────────────────────────────────────────────
    _safeRun('paa-extraction', () => trackPAAOpportunities(consolidatedData, options)),
    _safeRun('snippet-steal', () => detectSnippetSteals(consolidatedData, options)),
    _safeRun('answer-conciseness', () => scoreAnswerConciseness(consolidatedData, options)),
    _safeRun('answer-templates', () => generateAnswerTemplates(consolidatedData, options)),
    _safeRun('paa-topic-clusters', () => clusterPAATopics(consolidatedData, options)),
    _safeRun('voice-search', () => scoreVoiceSearchOptimization(consolidatedData, options)),
    _safeRun('knowledge-panel', () => trackKnowledgePanelSignals(consolidatedData, options)),
    _safeRun('serp-preview', () => generateSERPPreviews(consolidatedData, options)),

    // ── Phase 3: AO Foundation ───────────────────────────────────────
    _safeRun('ai-crawl-compliance', () => detectAICrawlCompliance(consolidatedData, options)),
    _safeRun('content-freshness', () => scoreContentFreshness(consolidatedData, options)),
    _safeRun('topical-authority', () => scoreTopicalAuthority(consolidatedData, options)),
    _safeRun('ai-citation-provenance', () => auditAICitationProvenance(consolidatedData, options)),

    // ── Phase 4: AO Intelligence ─────────────────────────────────────
    _safeRun('llm-citation', () => monitorLLMCitations(consolidatedData, options)),
    _safeRun('brand-mentions', () => trackBrandMentions(consolidatedData, options)),
    _safeRun('eeat-score', () => scoreEEAT(consolidatedData, options)),
    _safeRun('ai-content-detection', () => detectAIContent(consolidatedData, options)),
    _safeRun('conversational-query', () =>
      optimizeConversationalQueries(consolidatedData, options)
    ),
    _safeRun('ai-overview-citation', () => evaluateAIOverviewCitation(consolidatedData, options)),
  ];

  const detectorResults = await Promise.all(detectorPromises);

  // ── Merge all insights ────────────────────────────────────────────
  /** @type {InsightResult[]} */
  let allInsights = [...staleWarnings];
  const detectorStats = {};

  for (const { name, insights, error, durationMs, status, timedOut } of detectorResults) {
    detectorStats[name] = {
      count: insights.length,
      error: error || null,
      durationMs,
      status: status || (error ? 'failed' : 'ok'),
      timedOut: Boolean(timedOut),
    };
    allInsights = allInsights.concat(insights);
  }

  // ── Run second-pass cross-signal detector (needs primary results) ─
  const crossResult = await _safeRun('cross-signal', () =>
    detectCrossSignals(allInsights, consolidatedData)
  );
  detectorStats['cross-signal'] = {
    count: crossResult.insights.length,
    error: crossResult.error || null,
    durationMs: crossResult.durationMs,
    status: crossResult.status || (crossResult.error ? 'failed' : 'ok'),
    timedOut: Boolean(crossResult.timedOut),
  };
  allInsights = allInsights.concat(crossResult.insights);

  // ── Deduplicate by type+title ────────────────────────────────────
  const seen = new Set();
  allInsights = allInsights.filter((insight) => {
    const key = `${insight.type}:${insight.title}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });

  // ── Sort by impact score (severity weight × projected impact) ────
  allInsights.sort((a, b) => {
    const scoreA = (SEVERITY_WEIGHT[a.severity] || 10) * Math.max(a.projectedImpact, 1);
    const scoreB = (SEVERITY_WEIGHT[b.severity] || 10) * Math.max(b.projectedImpact, 1);
    return scoreB - scoreA;
  });

  // ── Add share text + taxonomy category to each insight ─────────
  for (const insight of allInsights) {
    if (!insight.shareText) {
      insight.shareText = _buildShareText(insight, siteUrl, productName);
    }
    if (!insight.category) {
      insight.category = resolveInsightCategory(insight.type);
    }
  }

  const elapsedMs = Math.round(performance.now() - startMs);

  // ── Structured pipeline summary for monitoring ────────────────────
  const failedDetectors = Object.entries(detectorStats).filter(([, s]) => s.error);
  const slowDetectors = Object.entries(detectorStats).filter(([, s]) => s.durationMs > 2000);
  if (failedDetectors.length > 0 || slowDetectors.length > 0) {
    console.warn(
      `[InsightsEngine] Pipeline completed in ${elapsedMs}ms — ${failedDetectors.length} failures, ${slowDetectors.length} slow (>2s)`,
      JSON.stringify({
        failed: failedDetectors.map(([n, s]) => ({ name: n, error: s.error, ms: s.durationMs })),
        slow: slowDetectors.map(([n, s]) => ({ name: n, ms: s.durationMs })),
      })
    );
  }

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
    agentActionable: allInsights.filter((i) => i.agentAction),
    // Extraction confidence summary (if content audit was provided)
    confidenceSummary: _buildConfidenceSummary(options.contentAudit),
  };
}

/** Per-detector timeout (configurable via detector-config.mjs) */
import {
  DETECTOR_TIMEOUT_MS_DEFAULT,
  resolveDetectorTimeout,
  DETECTOR_STATUS,
} from '../config/detector-config.mjs';

/**
 * Run a single detector with error isolation and a per-detector timeout.
 *
 * Phase C5/C6: timeout is resolved per-detector via `detector-config.mjs`
 * (defaults to `DETECTOR_TIMEOUT_MS_DEFAULT = 10000`). The returned stats
 * object now carries a structured `status` ('ok'|'failed'|'timeout') and
 * an explicit `timedOut` boolean so downstream telemetry can distinguish
 * a timeout from a hard failure without inspecting error strings.
 */
async function _safeRun(name, fn) {
  const t0 = performance.now();
  const timeoutMs = resolveDetectorTimeout(name);
  try {
    const result = await Promise.race([
      Promise.resolve(fn()),
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error(`Detector "${name}" timed out after ${timeoutMs}ms`)),
          timeoutMs
        )
      ),
    ]);
    const insights = Array.isArray(result) ? result : [];
    const durationMs = Math.round(performance.now() - t0);
    console.log(
      JSON.stringify({
        detector: name,
        durationMs,
        count: insights.length,
        degraded: false,
        timedOut: false,
      })
    );
    return {
      name,
      insights,
      error: null,
      durationMs,
      status: DETECTOR_STATUS.OK,
      timedOut: false,
      timeoutMs,
    };
  } catch (err) {
    const timedOut = err.message.includes('timed out');
    const durationMs = Math.round(performance.now() - t0);
    console.warn(`[InsightsEngine] Detector "${name}" failed: ${err.message}`);
    console.log(JSON.stringify({ detector: name, durationMs, count: 0, degraded: true, timedOut }));
    return {
      name,
      insights: [],
      error: err.message,
      durationMs,
      status: timedOut ? DETECTOR_STATUS.TIMEOUT : DETECTOR_STATUS.FAILED,
      timedOut,
      timeoutMs,
    };
  }
}

/**
 * Build shareable text for an insight.
 */
function _buildShareText(insight, siteUrl, productName) {
  let domain = 'my site';
  try {
    if (siteUrl) {
      domain = new URL(siteUrl).hostname;
    }
  } catch {
    /* keep default */
  }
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
    case 'semantic-cannibalization':
      return `🔍 Found ${insight.data?.similarityPct || '?'}% content overlap between pages on ${domain} — semantic cannibalization detected before it shows in rankings. Discovered by ${productName}.`;
    case 'link-graph':
      return `🕸️ ${insight.data?.orphanCount || 'Multiple'} orphan pages found on ${domain} with few internal links. Internal architecture score: ${insight.data?.healthScore || '?'}/100. Mapped by ${productName}.`;
    case 'technical-integrity':
      return `🧩 Technical integrity issues found on ${domain}: canonical/redirect/duplicate conflicts detected that can split ranking signals. Diagnosed by ${productName}.`;
    case 'index-quality':
      return `📚 Index quality on ${domain}: ${insight.data?.indexedRatio != null ? Math.round(insight.data.indexedRatio * 100) : '?'}% indexed in inspected URLs. Non-indexed debt surfaced by ${productName}.`;
    case 'ownership-deterioration':
      return `📉 Ownership deterioration on ${domain}: 7d share is dropping vs 28d baseline. Surface-level decline detected by ${productName}.`;
    case 'ownership-momentum':
      return `📈 Ownership momentum on ${domain}: 7d share is improving vs 28d baseline. Winning surfaces identified by ${productName}.`;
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

/**
 * Summarise extraction confidence across content audit pages.
 * Returns null when no content audit is available.
 */
function _buildConfidenceSummary(contentAudit) {
  if (!contentAudit?.pages?.length) {
    return null;
  }
  const counts = { total: contentAudit.pages.length, high: 0, medium: 0, low: 0 };
  for (const page of contentAudit.pages) {
    const c = page.extractionConfidence || page.elements?.extractionConfidence || 'high';
    if (c === 'high') {
      counts.high++;
    } else if (c === 'medium') {
      counts.medium++;
    } else {
      counts.low++;
    }
  }
  return counts;
}
