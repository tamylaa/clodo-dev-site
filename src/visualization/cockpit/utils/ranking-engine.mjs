/**
 * Ranking Engine
 *
 * Priority ranking algorithm:
 *   - Score insights and AI recommendations uniformly
 *   - Weight by impact, severity, effort, and status
 *   - Rank for display in Pulse/Action views
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

/**
 * Score and rank all insights + AI recommendations into a unified priority list.
 * Considers impact, effort, severity, and status.
 *
 * @param {Array} insights - Computed insights from insight engine
 * @param {Array} aiRecs - AI recommendations from LLM
 * @param {Map} recStatusMap - Status lookup (completed, acted, generated, etc.)
 * @returns {Array} Ranked priorities with { rank, type, id, title, why, severity, score, ... }
 */
export function rankPriorities(insights, aiRecs, recStatusMap) {
  const scored = [];

  // Score computed insights
  for (const insight of insights) {
    const status = recStatusMap.get(insight.id)?.status || 'generated';
    // Skip completed/dismissed insights (they appear separately in progress UI)
    if (status === 'completed' || status === 'dismissed') continue;

    const impact = estimateInsightImpact(insight);
    const effort = estimateInsightEffort(insight);
    const severityScore = { critical: 4, high: 3, medium: 2, low: 1 }[insight.severity] || 1;
    const statusBonus = status === 'generated' ? 1.0 : status === 'acted' ? 0.7 : 0.3;

    // Weighted score: impact (40%) + severity (30%) + inverse effort (20%) + freshness (10%)
    const effortInverse = effort === 'low' ? 3 : effort === 'medium' ? 2 : 1;
    const score = (impact * 0.4) + (severityScore * 0.3) + (effortInverse * 0.2) + (statusBonus * 0.1);

    scored.push({
      type: 'insight',
      id: insight.id,
      title: insight.title,
      why: insight.why,
      severity: insight.severity,
      score,
      estimatedImpact: impact,
      effort,
      effortTime: estimateEffortTime(insight),
      pageCount: insight.pageDetails?.length || 0,
      pageDetails: insight.pageDetails || [],
      status,
      actions: insight.actions || [],
      evidence: insight.evidence
    });
  }

  // Score AI recommendations
  for (const rec of aiRecs) {
    const status = recStatusMap.get(rec.id)?.status || 'generated';
    // Skip completed/dismissed
    if (status === 'completed' || status === 'dismissed') continue;

    const severityScore = { critical: 4, high: 3, medium: 2, low: 1 }[rec.priority] || 2;
    const impact = rec.projectedImpact?.estimatedClickIncrease || (severityScore * 15);
    const effortScore = { low: 3, medium: 2, high: 1 }[rec.complexity] || 2;
    const statusBonus = status === 'generated' ? 1.0 : 0.7;
    const score = (Math.min(impact / 50, 4) * 0.4) + (severityScore * 0.3) + (effortScore * 0.2) + (statusBonus * 0.1);

    scored.push({
      type: 'ai',
      id: rec.id,
      title: rec.title,
      why: rec.explanation || rec.rationale,
      severity: rec.priority,
      score,
      estimatedImpact: impact,
      effort: rec.complexity || 'medium',
      effortTime: rec.timeToImplement || '30-60 min',
      pageCount: rec.affectedPages?.length || 0,
      pageDetails: (rec.affectedPages || []).map(url => ({
        url,
        path: url.replace(/^https?:\/\/[^/]+/, '') || '/',
        whatToDo: rec.specificChange ? [rec.specificChange] : [],
        problem: rec.title
      })),
      status,
      actions: rec.specificChange ? [rec.specificChange] : [],
      evidence: rec.currentMetrics ? JSON.stringify(rec.currentMetrics) : '',
      // Preserve AI-specific metadata
      keywordIntent: rec.keywordIntent || null,
      category: rec.category || null,
      businessValueScore: rec.businessValueScore || null,
      expectedOutcome: rec.expected_outcome || null,
      implementationSteps: rec.implementation_steps || null,
      projectedImpact: rec.projectedImpact || null,
      affectedKeywords: rec.affectedKeywords || []
    });
  }

  // Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  // Assign ranks
  return scored.map((item, i) => ({ ...item, rank: i + 1 }));
}

/**
 * Estimate impact of an insight in clicks.
 * Tries to extract from page details, otherwise estimates from severity + page count.
 *
 * @param {Object} insight - Insight object
 * @returns {Number} Impact score 0-4
 */
export function estimateInsightImpact(insight) {
  // Try to extract projected clicks from page details
  const totalProjected = (insight.pageDetails || []).reduce((s, pd) => s + (pd.projectedClicks || 0), 0);
  if (totalProjected > 0) return Math.min(4, totalProjected / 100);

  // Estimate from severity + page count
  const s = { critical: 3.5, high: 3, medium: 2, low: 1 }[insight.severity] || 2;
  const pages = insight.pageDetails?.length || 1;
  return Math.min(4, s + (pages > 5 ? 0.5 : 0));
}

/**
 * Estimate effort level (low/medium/high) based on page count.
 *
 * @param {Object} insight - Insight object
 * @returns {String} 'low', 'medium', or 'high'
 */
export function estimateInsightEffort(insight) {
  const details = insight.pageDetails || [];
  if (details.length === 0) return 'low';
  const firstEffort = details[0]?.effort;
  if (firstEffort) return firstEffort;
  if (details.length <= 3) return 'low';
  if (details.length <= 8) return 'medium';
  return 'high';
}

/**
 * Estimate human effort time from page count.
 * Multiplies per-page time by number of pages.
 *
 * @param {Object} insight - Insight object
 * @returns {String} Human-readable time estimate (e.g., "~2 hrs")
 */
export function estimateEffortTime(insight) {
  const details = insight.pageDetails || [];
  if (details.length === 0) return '~15 min';
  const firstTime = details[0]?.effortTime;
  if (!firstTime) return '~15 min per page';
  const perPage = parseInt(firstTime) || 15;
  const totalMin = perPage * details.length;
  if (totalMin <= 60) return `~${totalMin} min`;
  const hours = Math.round(totalMin / 60 * 10) / 10;
  return `~${hours} hrs`;
}
