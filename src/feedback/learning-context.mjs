/**
 * Adaptive AI Learning Context (Phase 5.3)
 *
 * Bridges the feedback loop into the AI prompt system:
 * - Loads learning memory (from quality-scorer)
 * - Formats it as a prompt section for the AI
 * - Provides system prompt augmentations based on historical outcomes
 *
 * This is the module that makes the AI "self-improving" — each cycle's
 * recommendations are informed by what worked (and didn't) in the past.
 */

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Build the historical effectiveness section for injection into the AI prompt.
 * This becomes "Section 7" in the prompt builder.
 *
 * @param {Object} learningMemory - From loadLearningMemory() or computeQualityScores().learningMemory
 * @param {Object} options - { maxCategories: 6, maxWins: 3, maxFailures: 3 }
 * @returns {{ heading: string, content: string }}
 */
export function buildHistoricalEffectivenessSection(learningMemory, options = {}) {
  const maxCategories = options.maxCategories || 6;
  const maxWins = options.maxWins || 3;
  const maxFailures = options.maxFailures || 3;

  if (!learningMemory || !learningMemory.totalRecommendationsAnalyzed) {
    return {
      heading: 'Historical Effectiveness',
      content: 'No historical effectiveness data available yet. This is the first analysis cycle.',
    };
  }

  const lines = [];

  // Overall stats
  lines.push(
    `Based on ${learningMemory.totalRecommendationsAnalyzed} past recommendations over ${learningMemory.periodDays} days:`
  );
  if (learningMemory.actionabilityScore != null) {
    lines.push(
      `• Action rate: ${learningMemory.actionabilityScore}% of recommendations were acted upon`
    );
  }
  if (learningMemory.overallSuccessRate != null) {
    lines.push(
      `• Overall success rate: ${learningMemory.overallSuccessRate}% of measured recommendations showed positive impact`
    );
  }
  lines.push('');

  // Category rankings
  const ranked = learningMemory.rankedCategories || [];
  if (ranked.length > 0) {
    lines.push('Category effectiveness (ranked by success rate):');
    for (const cat of ranked.slice(0, maxCategories)) {
      const posStr = cat.avgPositionGain ? `, avg +${cat.avgPositionGain} positions` : '';
      const clickStr = cat.avgClicksGain ? `, avg +${cat.avgClicksGain} clicks` : '';
      lines.push(
        `• ${formatCategory(cat.category)}: ${cat.successRate}% success (n=${cat.sampleSize})${posStr}${clickStr}`
      );
    }
    lines.push('');
  }

  // Priority insights
  const priInsights = learningMemory.priorityInsights || [];
  if (priInsights.length > 0) {
    const miscalibrated = priInsights.filter(
      (p) => p.calibration === 'over_prioritized' || p.calibration === 'under_prioritized'
    );
    if (miscalibrated.length > 0) {
      lines.push('Priority calibration issues:');
      for (const p of miscalibrated) {
        if (p.calibration === 'over_prioritized') {
          lines.push(
            `• "${p.priority}" priority has ${p.successRate}% success — consider downgrading similar recommendations`
          );
        } else {
          lines.push(
            `• "${p.priority}" priority has ${p.successRate}% success — outperforms higher priorities, consider upgrading`
          );
        }
      }
      lines.push('');
    }
  }

  // Top insight
  if (learningMemory.topInsight) {
    lines.push(`KEY INSIGHT: ${learningMemory.topInsight}`);
  }

  return {
    heading: 'Historical Effectiveness (Learning from Past Outcomes)',
    content: lines.join('\n'),
  };
}

/**
 * Build augmented system prompt rules based on learning memory.
 * These are additional rules appended to the base system prompt.
 *
 * @param {Object} learningMemory
 * @returns {string} Additional system prompt text (may be empty)
 */
export function buildAdaptiveSystemRules(learningMemory) {
  if (!learningMemory?.rankedCategories?.length) {
    return '';
  }

  const rules = [];

  // Rule 1: Prioritize high-success categories
  const best = learningMemory.rankedCategories[0];
  if (best && best.successRate >= 60) {
    rules.push(
      `HISTORICAL LEARNING: "${formatCategory(best.category)}" recommendations have shown ` +
      `${best.successRate}% success rate. Prioritize this type when evidence supports it.`
    );
  }

  // Rule 2: Deprioritize low-success categories
  const worst = learningMemory.rankedCategories[learningMemory.rankedCategories.length - 1];
  if (worst && worst.successRate < 30 && worst.sampleSize >= 3) {
    rules.push(
      `CAUTION: "${formatCategory(worst.category)}" recommendations have only shown ` +
      `${worst.successRate}% success rate. Only recommend if evidence is very strong.`
    );
  }

  // Rule 3: Actionability
  if (learningMemory.actionabilityScore != null && learningMemory.actionabilityScore < 40) {
    rules.push(
      'NOTE: Past recommendations had low action rate. Make recommendations more specific ' +
      'and actionable with exact changes. Prefer quick wins (< 1 hour) over large projects.'
    );
  }

  // Rule 4: Priority calibration
  const miscalibrated = (learningMemory.priorityInsights || []).filter(
    (p) => p.calibration === 'over_prioritized'
  );
  if (miscalibrated.length > 0) {
    rules.push(
      `CALIBRATION: Previously, "${miscalibrated[0].priority}" priority items had lower success than expected. ` +
      'Be more conservative when assigning this priority level.'
    );
  }

  return rules.length ? '\n\n' + rules.join('\n') : '';
}

/**
 * Enrich the data object that gets passed to the prompt builder
 * with learning context data.
 *
 * Phase C10: for first-run users (no prior KV memory), callers may pass
 * a placeholder `{ totalRecommendationsAnalyzed: 0, firstRun: true }` so
 * the prompt builder's "first analysis cycle" branch fires deterministically
 * instead of silently omitting the section. `null`/`undefined` inputs are
 * still no-ops for legacy callers.
 *
 * @param {Object} enrichedData - The data object going to buildStructuredPrompt
 * @param {Object} learningMemory - From loadLearningMemory()
 * @returns {Object} enrichedData with historicalEffectiveness attached
 */
export function enrichWithLearningContext(enrichedData, learningMemory) {
  if (!learningMemory) {
    return enrichedData;
  }

  return {
    ...enrichedData,
    historicalEffectiveness: learningMemory,
  };
}

/**
 * Enrich data with content change impact patterns.
 * Adds an improvementPatterns section that the prompt builder can use.
 *
 * @param {Object} enrichedData - The data object going to buildStructuredPrompt
 * @param {Object} patternSection - Pre-built { heading, content } from buildPatternPromptSection()
 * @returns {Object} enrichedData with improvementPatterns attached
 */
export function enrichWithImprovementPatterns(enrichedData, patternSection) {
  if (!patternSection?.content) {
    return enrichedData;
  }

  return {
    ...enrichedData,
    improvementPatterns: patternSection,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────

function formatCategory(cat) {
  return (cat || 'general').replace(/_/g, ' ');
}
