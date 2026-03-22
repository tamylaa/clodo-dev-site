/**
 * Diagnostic Engine — Causal Analysis for the Pulse Tab
 *
 * Runs once on Pulse load after all period data resolves.
 * Takes current-period signals and returns a single DiagnosisResult
 * that drives the headline, diagnostic sentence, and status badge.
 *
 * Evaluates a prioritized library of diagnostic templates.
 * Returns the highest-priority match (most specific + highest confidence).
 * Optionally surfaces a secondary "also notable" signal.
 *
 * Designed as a standalone module — will also drive:
 *   - Weekly email digest
 *   - Push notifications
 *   - AI tab context awareness
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

/**
 * @typedef {Object} DiagnosticSignals
 * @property {number} impressionsDelta     - % change in impressions (e.g. -0.28 for -28%)
 * @property {number} clicksDelta          - % change in clicks
 * @property {number} positionDelta        - % change in avg position (negative = improved, positive = worsened)
 * @property {number} ctrDelta             - % change in CTR
 * @property {number} unindexedPageCount   - Number of pages not in Google's index
 * @property {number} page1Keywords        - Count of keywords ranking on page 1 (pos 1-10)
 * @property {number} page1ZeroClickKeywords - Page-1 keywords with 0 clicks
 * @property {Object|null} topKeywordSlide - { keyword, prevPosition, curPosition, impressionShare }
 * @property {number} newKeywordsEnteredTop20 - New keywords appearing in top-20 this period
 * @property {number} newCriticalTechnicalIssues - New critical/high technical issues
 * @property {number} untappedPotentialClicks - Estimated clicks from near-miss keywords
 * @property {number} currentImpressions   - Absolute impression count this period
 * @property {number} currentClicks        - Absolute click count this period
 * @property {number} currentPosition      - Avg position this period
 * @property {number} currentCTR           - CTR this period
 * @property {string|null} topPriorityId   - ID of the #1 ranked priority action
 */

/**
 * @typedef {Object} DiagnosisResult
 * @property {string} templateId        - Which template fired (e.g. 'index-coverage-drop')
 * @property {string} headlineText      - Short headline: "[metric] [direction] — [cause]"
 * @property {string} diagnosisText     - Full plain-English explanation sentence
 * @property {'needs_attention'|'watch_this'|'on_track'} severity
 * @property {'high'|'medium'|'low'|null} confidence
 * @property {string|null} estimatedFixTime - e.g. "15 minutes"
 * @property {string|null} primaryActionId  - Links to top action in queue
 * @property {string} causeLabel        - Short root cause word: "indexing", "snippet gap", etc.
 * @property {DiagnosisResult|null} secondary - Optional second-priority diagnosis
 */

// ═══════════════════════════════════════════════════════════════
// TEMPLATE DEFINITIONS
// ═══════════════════════════════════════════════════════════════

const TEMPLATES = [
  // Template 1 — Index Coverage Drop
  {
    id: 'index-coverage-drop',
    priority: 100,
    causeLabel: 'indexing',
    severity: 'needs_attention',
    confidence: 'high',
    estimatedFixTime: '15 minutes',
    match(s) {
      return s.unindexedPageCount > 0 && s.impressionsDelta < -0.15;
    },
    headline(s) {
      return `Impressions dropped ${Math.abs(Math.round(s.impressionsDelta * 100))}% this week — indexing`;
    },
    diagnose(s) {
      return `${s.unindexedPageCount} page${s.unindexedPageCount !== 1 ? 's' : ''} dropped out of Google's index this week — that's the direct cause of your ${Math.abs(Math.round(s.impressionsDelta * 100))}% impression drop. Your rankings are intact; you've just become temporarily invisible for those pages.`;
    }
  },

  // Template 2 — Rank Improvement With Impression Drop (Coverage Narrowing)
  {
    id: 'coverage-narrowing',
    priority: 90,
    causeLabel: 'coverage narrowing',
    severity: 'watch_this',
    confidence: 'medium',
    estimatedFixTime: null,
    match(s) {
      // Position improved (delta negative = better position) but impressions fell
      return s.positionDelta < -0.10 && s.impressionsDelta < -0.10;
    },
    headline(s) {
      return `Rankings improved ${Math.abs(Math.round(s.positionDelta * 100))}% but impressions fell — coverage narrowing`;
    },
    diagnose(s) {
      return `Your rankings improved ${Math.abs(Math.round(s.positionDelta * 100))}% but you appeared in ${Math.abs(Math.round(s.impressionsDelta * 100))}% fewer searches — you're ranking better on fewer keywords. Check whether any content was recently removed or consolidated.`;
    }
  },

  // Template 3 — Page 1 CTR Collapse
  {
    id: 'page1-ctr-collapse',
    priority: 85,
    causeLabel: 'snippet gap',
    severity: 'needs_attention',
    confidence: 'high',
    estimatedFixTime: '30 minutes',
    match(s) {
      return s.page1Keywords >= 10 &&
        s.page1ZeroClickKeywords / s.page1Keywords > 0.6;
    },
    headline(s) {
      return `${s.page1Keywords} page-1 rankings earn zero clicks — snippet gap`;
    },
    diagnose(s) {
      const zeroPct = Math.round((s.page1ZeroClickKeywords / s.page1Keywords) * 100);
      return `You're ranking on page 1 for ${s.page1Keywords} searches but earning clicks on almost none of them (${zeroPct}% zero-click). Your titles and descriptions aren't matching what searchers expect to find — this is a snippet problem, not a ranking problem.`;
    }
  },

  // Template 4 — Position Slide on High-Impression Keyword
  {
    id: 'top-keyword-slide',
    priority: 80,
    causeLabel: 'keyword drop',
    severity: 'needs_attention',
    confidence: 'high',
    estimatedFixTime: null,
    match(s) {
      return s.topKeywordSlide != null &&
        (s.topKeywordSlide.curPosition - s.topKeywordSlide.prevPosition) > 5;
    },
    headline(s) {
      const kw = s.topKeywordSlide;
      return `Top keyword dropped from #${Math.round(kw.prevPosition)} to #${Math.round(kw.curPosition)} — keyword drop`;
    },
    diagnose(s) {
      const kw = s.topKeywordSlide;
      const sharePct = Math.round(kw.impressionShare * 100);
      return `Your most-seen search "${kw.keyword}" dropped from position ${Math.round(kw.prevPosition)} to position ${Math.round(kw.curPosition)} this week. This single keyword accounts for ${sharePct}% of your total impressions — recovering this ranking is your highest-leverage action.`;
    }
  },

  // Template 5 — New Content Gaining Traction
  {
    id: 'new-traction',
    priority: 70,
    causeLabel: 'new traction',
    severity: 'on_track',
    confidence: 'medium',
    estimatedFixTime: null,
    match(s) {
      return s.newKeywordsEnteredTop20 >= 5 && s.impressionsDelta > 0.10;
    },
    headline(s) {
      return `${s.newKeywordsEnteredTop20} new keywords gaining traction — new traction`;
    },
    diagnose(s) {
      return `${s.newKeywordsEnteredTop20} new searches are finding your content this week — your recent publishing is paying off. Impressions grew ${Math.round(s.impressionsDelta * 100)}%. The next step is converting these impressions into clicks by improving your snippets.`;
    }
  },

  // Template 6 — Technical Health Regression
  {
    id: 'technical-regression',
    priority: 75,
    causeLabel: 'technical issues',
    severity: 'needs_attention',
    confidence: 'medium',
    estimatedFixTime: '30 minutes',
    match(s) {
      return s.newCriticalTechnicalIssues > 0 &&
        (s.impressionsDelta < -0.05 || s.positionDelta > 0.05);
    },
    headline(s) {
      return `${s.newCriticalTechnicalIssues} new technical issue${s.newCriticalTechnicalIssues !== 1 ? 's' : ''} appeared — technical issues`;
    },
    diagnose(s) {
      return `${s.newCriticalTechnicalIssues} new technical issue${s.newCriticalTechnicalIssues !== 1 ? 's' : ''} appeared this week that may be suppressing your rankings. Technical problems are often invisible until they cause measurable drops — address these before working on content.`;
    }
  },

  // Template 7 — Stable With Untapped Potential
  {
    id: 'stable-untapped',
    priority: 40,
    causeLabel: 'near-miss opportunity',
    severity: 'on_track',
    confidence: 'medium',
    estimatedFixTime: null,
    match(s) {
      return Math.abs(s.impressionsDelta) < 0.05 &&
        Math.abs(s.positionDelta) < 0.05 &&
        s.untappedPotentialClicks > 100;
    },
    headline(s) {
      return `Stable week with untapped potential — near-miss opportunity`;
    },
    diagnose(s) {
      return `Your performance is stable this week — no major changes in either direction. Your biggest lever right now is near-miss keywords that are just outside the top 3. Moving these up would add an estimated ${s.untappedPotentialClicks} additional visitors.`;
    }
  },

  // Template 8 — Impression Growth Without Click Growth
  {
    id: 'impression-click-gap',
    priority: 65,
    causeLabel: 'snippet gap',
    severity: 'watch_this',
    confidence: 'high',
    estimatedFixTime: '20 minutes',
    match(s) {
      return s.impressionsDelta > 0.15 && s.clicksDelta < 0.05;
    },
    headline(s) {
      return `Impressions grew ${Math.round(s.impressionsDelta * 100)}% but clicks didn't follow — snippet gap`;
    },
    diagnose(s) {
      return `More people are seeing your site in search results — impressions grew ${Math.round(s.impressionsDelta * 100)}% — but clicks haven't followed. You're winning visibility but your snippets aren't compelling enough to earn the click. Rewriting your top-5 meta descriptions is the priority.`;
    }
  },

  // Template 9 — Broad Decline Across All Metrics
  {
    id: 'broad-decline',
    priority: 95,
    causeLabel: 'algorithm shift',
    severity: 'needs_attention',
    confidence: 'low',
    estimatedFixTime: null,
    match(s) {
      return s.impressionsDelta < -0.20 && s.positionDelta > 0.10 && s.clicksDelta < -0.10;
    },
    headline(s) {
      // Low confidence: don't assert cause in headline
      return `Impressions, clicks, and rankings all declined this week`;
    },
    diagnose(s) {
      return `Impressions, clicks, and rankings all declined this week — this pattern typically indicates a Google algorithm update affected your content category, or a significant technical issue. Check Google Search Status Dashboard for any announced updates this week.`;
    }
  },

  // Template 10 — No Significant Change (Fallback)
  {
    id: 'no-significant-change',
    priority: 0,
    causeLabel: null,
    severity: 'on_track',
    confidence: null,
    estimatedFixTime: null,
    match() {
      return true; // always matches as fallback
    },
    headline() {
      return 'No significant changes this week';
    },
    diagnose() {
      return 'No significant changes this week. Your performance is consistent with recent trends. Focus on the priority task below to make steady progress.';
    }
  }
];

// ═══════════════════════════════════════════════════════════════
// MAIN ENGINE
// ═══════════════════════════════════════════════════════════════

/**
 * Run the diagnostic engine against current-period signals.
 *
 * @param {DiagnosticSignals} signals - All signals for the current period
 * @returns {DiagnosisResult}
 */
export function diagnose(signals) {
  const s = normalizeSignals(signals);

  // Sort templates by priority descending — most specific first
  const sorted = [...TEMPLATES].sort((a, b) => b.priority - a.priority);

  let primary = null;
  let secondary = null;

  for (const tmpl of sorted) {
    try {
      if (tmpl.match(s)) {
        if (!primary) {
          primary = buildResult(tmpl, s);
        } else if (!secondary && tmpl.id !== 'no-significant-change') {
          // Capture second-priority match for "Also notable" line
          secondary = buildResult(tmpl, s);
          break; // only need primary + one secondary
        }
      }
    } catch {
      // Template evaluation failed — skip silently
      continue;
    }
  }

  // Fallback should always fire, but be defensive
  if (!primary) {
    const fallback = TEMPLATES[TEMPLATES.length - 1];
    primary = buildResult(fallback, s);
  }

  primary.secondary = secondary || null;

  return primary;
}

/**
 * Extract diagnostic signals from the available data.
 * This is the bridge between raw cockpit data and the engine input.
 *
 * @param {Object} params
 * @param {Object} params.periodKPIs - Output from computePeriodKPIs()
 * @param {Object|null} params.indexingResults - From KV latest-indexing
 * @param {Array} params.scatterData - Scatter plot data (keyword positions)
 * @param {Array} params.sparklineData - Keyword trend sparklines
 * @param {Array} params.insights - Computed insights from insight engine
 * @param {Array} params.ranked - Ranked priorities
 * @param {Object|null} params.consolidatedData - Raw consolidated data
 * @returns {DiagnosticSignals}
 */
export function extractDiagnosticSignals({
  periodKPIs = {},
  indexingResults = null,
  scatterData = null,
  sparklineData = null,
  insights = [],
  ranked = [],
  consolidatedData = null
} = {}) {
  // Impression / click / position / CTR deltas as decimals (e.g., -0.28 for -28%)
  const impressionsDelta = periodKPIs.impressionsDelta != null ? periodKPIs.impressionsDelta / 100 : 0;
  const clicksDelta = periodKPIs.clicksDelta != null ? periodKPIs.clicksDelta / 100 : 0;
  const positionDelta = periodKPIs.positionDelta != null ? periodKPIs.positionDelta / 100 : 0;
  const ctrDelta = periodKPIs.ctrDelta != null ? periodKPIs.ctrDelta / 100 : 0;

  // Index coverage
  const unindexedPageCount = indexingResults?.summary?.notIndexed || 0;

  // Page-1 keyword analysis from scatter data
  const points = scatterData?.points || [];
  const page1Keywords = points.filter(p => p.y <= 10 && p.x >= 1).length;
  const page1ZeroClickKeywords = points.filter(p => p.y <= 10 && p.x >= 1 && (p.clicks || 0) === 0).length;

  // Top keyword position slide
  const topKeywordSlide = _detectTopKeywordSlide(sparklineData, consolidatedData, periodKPIs);

  // New keywords entering top 20
  const newKeywordsEnteredTop20 = _countNewTop20Keywords(sparklineData);

  // Technical issues — count critical/high that are newly surfaced
  const newCriticalTechnicalIssues = insights.filter(
    i => (i.severity === 'critical' || i.severity === 'high') &&
      (i.type === 'technical-seo' || i.id?.includes('technical'))
  ).length;

  // Untapped potential clicks
  const untappedPotentialClicks = periodKPIs.potential || 0;

  // Top priority action
  const topPriorityId = ranked.length > 0 ? ranked[0].id : null;

  return {
    impressionsDelta,
    clicksDelta,
    positionDelta,
    ctrDelta,
    unindexedPageCount,
    page1Keywords,
    page1ZeroClickKeywords,
    topKeywordSlide,
    newKeywordsEnteredTop20,
    newCriticalTechnicalIssues,
    untappedPotentialClicks,
    currentImpressions: periodKPIs.impressions || 0,
    currentClicks: periodKPIs.clicks || 0,
    currentPosition: periodKPIs.position || 0,
    currentCTR: periodKPIs.ctr || 0,
    topPriorityId
  };
}

// ═══════════════════════════════════════════════════════════════
// INTERNALS
// ═══════════════════════════════════════════════════════════════

/** Build a DiagnosisResult from a matched template */
function buildResult(tmpl, signals) {
  return {
    templateId: tmpl.id,
    headlineText: tmpl.headline(signals),
    diagnosisText: tmpl.diagnose(signals),
    severity: tmpl.severity,
    confidence: tmpl.confidence,
    estimatedFixTime: tmpl.estimatedFixTime,
    primaryActionId: signals.topPriorityId || null,
    causeLabel: tmpl.causeLabel,
    secondary: null
  };
}

/** Normalize signals with safe defaults */
function normalizeSignals(s) {
  return {
    impressionsDelta: s.impressionsDelta ?? 0,
    clicksDelta: s.clicksDelta ?? 0,
    positionDelta: s.positionDelta ?? 0,
    ctrDelta: s.ctrDelta ?? 0,
    unindexedPageCount: s.unindexedPageCount ?? 0,
    page1Keywords: s.page1Keywords ?? 0,
    page1ZeroClickKeywords: s.page1ZeroClickKeywords ?? 0,
    topKeywordSlide: s.topKeywordSlide ?? null,
    newKeywordsEnteredTop20: s.newKeywordsEnteredTop20 ?? 0,
    newCriticalTechnicalIssues: s.newCriticalTechnicalIssues ?? 0,
    untappedPotentialClicks: s.untappedPotentialClicks ?? 0,
    currentImpressions: s.currentImpressions ?? 0,
    currentClicks: s.currentClicks ?? 0,
    currentPosition: s.currentPosition ?? 0,
    currentCTR: s.currentCTR ?? 0,
    topPriorityId: s.topPriorityId ?? null
  };
}

/**
 * Detect if the highest-impression keyword has slid in position.
 * Returns { keyword, prevPosition, curPosition, impressionShare } or null.
 */
function _detectTopKeywordSlide(sparklineData, consolidatedData, periodKPIs) {
  const sparklines = sparklineData?.sparklines || [];
  if (sparklines.length === 0) {return null;}

  // Find the keyword with highest impressions
  let top = null;
  for (const sp of sparklines) {
    const imp = sp.impressions || 0;
    if (!top || imp > top.impressions) {
      top = sp;
    }
  }

  if (!top || !top.data || top.data.length < 2) {return null;}

  // Compare last position vs first position in the sparkline series
  const positions = top.data.filter(d => d.position != null).map(d => d.position);
  if (positions.length < 2) {return null;}

  // Use first half average vs second half average for stability
  const mid = Math.floor(positions.length / 2);
  const prevAvg = positions.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
  const curAvg = positions.slice(mid).reduce((a, b) => a + b, 0) / (positions.length - mid);

  const slide = curAvg - prevAvg;
  if (slide <= 5) {return null;} // Not a significant slide

  const totalImpressions = periodKPIs?.impressions || 1;
  const impressionShare = (top.impressions || 0) / totalImpressions;

  return {
    keyword: top.query || top.keyword || 'unknown',
    prevPosition: prevAvg,
    curPosition: curAvg,
    impressionShare
  };
}

/** Count new keywords that entered top-20 positions */
function _countNewTop20Keywords(sparklineData) {
  const sparklines = sparklineData?.sparklines || [];
  let count = 0;
  for (const sp of sparklines) {
    if (sp.direction === 'improving' || sp.direction === 'new') {
      const positions = sp.data?.filter(d => d.position != null).map(d => d.position) || [];
      if (positions.length >= 2) {
        const latest = positions[positions.length - 1];
        const first = positions[0];
        if (latest <= 20 && first > 20) {count++;}
      } else if (sp.direction === 'new' && sp.avgPosition && sp.avgPosition <= 20) {
        count++;
      }
    }
  }
  return count;
}

// ═══════════════════════════════════════════════════════════════
// EXPORTS — Public API
// ═══════════════════════════════════════════════════════════════

export { TEMPLATES };
