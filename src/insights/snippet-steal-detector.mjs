/**
 * Snippet Steal Detector — Identifies queries where position-zero ranking
 * has been lost or is at risk of being stolen by competitors.
 *
 * Compares current position against thresholds to flag:
 *   - Queries previously owned at position zero now lost
 *   - Queries in striking distance that competitors may capture
 *   - Position volatility in featured-snippet-eligible queries
 *
 * @module insights/snippet-steal-detector
 */

import { SNIPPET_STEAL_THRESHOLDS } from '../config/analysis-constants.mjs';

/**
 * Detect snippet steal or risk patterns from GSC data with historical comparison.
 *
 * @param {object} consolidatedData - Consolidated analytics data with GSC queries and optional history.
 * @param {object} [options] - Additional options; may contain {previousSnapshot} for delta comparison.
 * @returns {Array<object>} Array of insight objects.
 */
export function detectSnippetSteals(consolidatedData, options = {}) {
  const insights = [];
  const queries = consolidatedData?.gsc?.queries || [];
  const prevQueries = options?.previousSnapshot?.gsc?.queries || [];

  if (!queries.length) {
    return insights;
  }

  // Build previous position map
  const prevMap = new Map();
  for (const q of prevQueries) {
    const query = q.query || q.keys?.[0] || '';
    if (query) {
      prevMap.set(query.toLowerCase(), {
        position: q.position || 100,
        impressions: q.impressions || 0,
      });
    }
  }

  // Identify position-zero queries and stolen snippets
  const currentPZero = [];
  const stolenSnippets = [];
  const atRiskSnippets = [];

  for (const q of queries) {
    const query = q.query || q.keys?.[0] || '';
    const impressions = q.impressions || 0;
    const position = q.position || 100;

    if (impressions < SNIPPET_STEAL_THRESHOLDS.MIN_IMPRESSIONS) {
      continue;
    }

    // Current position-zero
    if (position <= SNIPPET_STEAL_THRESHOLDS.POSITION_ZERO_MAX) {
      currentPZero.push({ query, impressions, position, clicks: q.clicks || 0 });
    }

    // Check against previous data
    const prev = prevMap.get(query.toLowerCase());
    if (prev) {
      // Was position-zero, now lost
      if (
        prev.position <= SNIPPET_STEAL_THRESHOLDS.PREVIOUSLY_OWNED_MAX_POSITION &&
        position >= SNIPPET_STEAL_THRESHOLDS.STOLEN_MIN_POSITION
      ) {
        stolenSnippets.push({
          query,
          currentPosition: Math.round(position * 10) / 10,
          previousPosition: Math.round(prev.position * 10) / 10,
          impressions,
          impressionDelta: impressions - prev.impressions,
        });
      }
      // Currently position-zero but position degrading
      else if (
        position <= SNIPPET_STEAL_THRESHOLDS.POSITION_ZERO_MAX &&
        prev.position < position &&
        position > 1.0
      ) {
        atRiskSnippets.push({
          query,
          currentPosition: Math.round(position * 10) / 10,
          previousPosition: Math.round(prev.position * 10) / 10,
          impressions,
        });
      }
    }
  }

  // Emit stolen snippet insight
  if (stolenSnippets.length > 0) {
    stolenSnippets.sort((a, b) => b.impressions - a.impressions);
    const totalLostImpressions = stolenSnippets.reduce((s, q) => s + q.impressions, 0);

    insights.push({
      type: 'snippet-steal',
      severity: stolenSnippets.length >= 5 ? 'high' : 'medium',
      title: `${stolenSnippets.length} featured snippets lost to competitors`,
      description:
        `${stolenSnippets.length} queries that previously ranked at position zero have dropped. ` +
        `Total impressions at risk: ${totalLostImpressions.toLocaleString()}.`,
      data: {
        stolenCount: stolenSnippets.length,
        totalLostImpressions,
        stolenSnippets: stolenSnippets.slice(0, 10),
        currentPZeroCount: currentPZero.length,
      },
      suggestedAction:
        'Review lost snippets and update content with direct, concise answers. Ensure FAQ schema is present and content structure matches the query intent.',
      projectedImpact: Math.round(totalLostImpressions * 0.15),
      agentAction: 'reclaim_snippets',
    });
  }

  // Emit at-risk snippet insight
  if (atRiskSnippets.length > 0) {
    atRiskSnippets.sort((a, b) => b.impressions - a.impressions);
    insights.push({
      type: 'snippet-steal',
      severity: 'low',
      title: `${atRiskSnippets.length} featured snippets at risk of loss`,
      description:
        `${atRiskSnippets.length} position-zero queries show declining rank — competitors may be ` +
        `optimizing against them.`,
      data: {
        atRiskCount: atRiskSnippets.length,
        atRiskSnippets: atRiskSnippets.slice(0, 10),
      },
      suggestedAction:
        'Proactively refresh content for at-risk snippets. Add structured data and improve answer quality.',
      projectedImpact: atRiskSnippets.reduce((s, q) => s + q.impressions, 0),
      agentAction: 'defend_snippets',
    });
  }

  // Current position-zero summary (for context)
  if (currentPZero.length > 0 && stolenSnippets.length === 0 && atRiskSnippets.length === 0) {
    insights.push({
      type: 'snippet-steal',
      severity: 'low',
      title: `${currentPZero.length} active position-zero rankings`,
      description:
        `Your site holds ${currentPZero.length} position-zero rankings with ` +
        `${currentPZero.reduce((s, q) => s + q.impressions, 0).toLocaleString()} total impressions. No losses detected.`,
      data: {
        currentPZeroCount: currentPZero.length,
        topSnippets: currentPZero.slice(0, 10).map((q) => ({
          query: q.query,
          impressions: q.impressions,
          position: Math.round(q.position * 10) / 10,
        })),
      },
      suggestedAction:
        'Continue monitoring. Regularly refresh snippet content to maintain ranking.',
      projectedImpact: 0,
      agentAction: 'monitor_snippets',
    });
  }

  return insights;
}
