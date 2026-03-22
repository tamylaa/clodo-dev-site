/**
 * Anomaly Detection Engine (Phase 5.4)
 * 
 * Detects sudden, significant changes in SEO metrics that warrant
 * immediate attention — not waiting for the weekly analysis cycle.
 * 
 * Anomalies detected:
 * - Position drops: keyword drops ≥ 5 positions in ≤ 3 days
 * - Traffic surges: country/page traffic increases ≥ 200% vs 7-day baseline
 * - CTR collapses: CTR drops ≥ 40% for a high-impression keyword
 * - Impression spikes: sudden new visibility (keyword appears in data for first time with 100+ impressions)
 * - Contradictory signals: cross-metric paradoxes (e.g., impressions ↓ but position ↑)
 * 
 * Each anomaly gets a severity (critical/warning/info) and an AI-ready
 * diagnosis context block for immediate analysis.
 */
import { TTL } from '../config/ttl.mjs';
// ── Public API ──────────────────────────────────────────────────────────

/**
 * Scan consolidated data for anomalies vs stored previous-cycle data.
 * 
 * @param {Object} currentData - Current consolidated analytics data
 * @param {Object} previousData - Previous cycle's consolidated data (from KV)
 * @param {Object} options - Detection thresholds
 * @returns {{ anomalies: Array, stats: Object }}
 */
export function detectAnomalies(currentData, previousData, options = {}) {
  const thresholds = {
    positionDropMin: options.positionDropMin || 5,        // ≥ 5 position drop
    trafficSurgeMultiplier: options.trafficSurgeMultiplier || 3, // ≥ 3x baseline
    ctrDropPercent: options.ctrDropPercent || 40,          // ≥ 40% CTR drop
    impressionSpikeMin: options.impressionSpikeMin || 100, // ≥ 100 impressions for new keywords
    minImpressions: options.minImpressions || 50,          // Only analyze keywords with 50+ impressions
    ...options
  };

  const anomalies = [];

  // 1. Keyword position drops
  anomalies.push(...detectPositionDrops(currentData, previousData, thresholds));

  // 2. Traffic surges by country/page
  anomalies.push(...detectTrafficSurges(currentData, previousData, thresholds));

  // 3. CTR collapses
  anomalies.push(...detectCTRCollapses(currentData, previousData, thresholds));

  // 4. New keyword appearances (impression spikes)
  anomalies.push(...detectNewKeywords(currentData, previousData, thresholds));

  // 5. Contradictory signals (e.g., impressions down + position up)
  anomalies.push(...detectContradictorySignals(currentData, previousData, thresholds));

  // Sort by severity, then by magnitude
  const severityOrder = { critical: 0, warning: 1, info: 2 };
  anomalies.sort((a, b) =>
    (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3) ||
    (b.magnitude || 0) - (a.magnitude || 0)
  );

  return {
    anomalies,
    stats: {
      total: anomalies.length,
      critical: anomalies.filter(a => a.severity === 'critical').length,
      warning: anomalies.filter(a => a.severity === 'warning').length,
      info: anomalies.filter(a => a.severity === 'info').length,
      types: countBy(anomalies, 'type')
    }
  };
}

/**
 * Build an AI diagnosis prompt for a set of anomalies.
 * This can be sent to the AI for immediate analysis outside the normal cycle.
 * 
 * @param {Array} anomalies - Anomalies from detectAnomalies()
 * @param {Object} currentData - Current consolidated data for context
 * @param {Object} options - { maxAnomalies: 5 }
 * @returns {{ systemPrompt: string, userPrompt: string }}
 */
export function buildAnomalyDiagnosisPrompt(anomalies, currentData, options = {}) {
  const max = options.maxAnomalies || 5;
  const topAnomalies = anomalies.slice(0, max);

  if (!topAnomalies.length) {
    return { systemPrompt: '', userPrompt: '', isEmpty: true };
  }

  const systemPrompt = `You are an expert SEO analyst performing an URGENT anomaly diagnosis. 
The system has detected sudden, significant metric changes that need immediate attention.
For each anomaly, provide:
1. Most likely cause (algorithm update, content change, technical issue, competitor action, seasonal pattern)
2. Recommended immediate action (specific and actionable)
3. Whether this is a real problem or a data artifact (confidence 0-1)

RESPOND ONLY with this JSON:
{
  "diagnoses": [
    {
      "anomalyId": "the anomaly id",
      "likelyCause": "brief explanation",
      "immediateAction": "specific step to take",
      "isRealProblem": true,
      "confidence": 0.8,
      "urgency": "immediate|today|this_week|monitor"
    }
  ],
  "overallAssessment": "brief summary of the situation"
}`;

  const lines = ['# Anomaly Report — Immediate Diagnosis Required\n'];

  // Site context
  const summary = currentData?.summary || {};
  lines.push(`Site metrics: ${summary.totalClicks || 0} clicks, ${summary.totalImpressions || 0} impressions, avg pos ${summary.avgPosition?.toFixed(1) || '?'}, CTR ${((summary.avgCTR || 0) * 100).toFixed(1)}%\n`);

  for (let i = 0; i < topAnomalies.length; i++) {
    const a = topAnomalies[i];
    lines.push(`## Anomaly ${i + 1}: [${a.severity.toUpperCase()}] ${a.type}`);
    lines.push(a.description);
    if (a.context) {
      lines.push(`Context: ${JSON.stringify(a.context)}`);
    }
    lines.push('');
  }

  return { systemPrompt, userPrompt: lines.join('\n'), isEmpty: false };
}

/**
 * Store anomalies for dashboard display and historical tracking.
 * 
 * @param {Array} anomalies
 * @param {Object} env
 */
export async function storeAnomalies(anomalies, env) {
  if (!anomalies.length) {return;}

  try {
    const record = {
      detectedAt: new Date().toISOString(),
      anomalies: anomalies.slice(0, 20), // Keep top 20
      stats: {
        total: anomalies.length,
        critical: anomalies.filter(a => a.severity === 'critical').length,
        warning: anomalies.filter(a => a.severity === 'warning').length
      }
    };

    await env.KV_ANALYTICS.put(
      'latest-anomalies',
      JSON.stringify(record),
      { expirationTtl: TTL.CONSOLIDATED_DATA }
    );

    // Also store in history for pattern tracking
    await env.KV_HISTORY.put(
      `anomalies:${Date.now()}`,
      JSON.stringify(record),
      { expirationTtl: TTL.ACTIONS }
    );
  } catch (err) {
    console.warn('[AnomalyDetector] Failed to store anomalies:', err.message);
  }
}


// ── Detection functions ─────────────────────────────────────────────────

function detectPositionDrops(current, previous, thresholds) {
  const anomalies = [];
  if (!current || !previous) {return anomalies;}

  const currentQueries = buildQueryMap(current);
  const previousQueries = buildQueryMap(previous);

  for (const [query, curr] of currentQueries) {
    const prev = previousQueries.get(query);
    if (!prev) {continue;}
    if (curr.impressions < thresholds.minImpressions) {continue;}

    const posDrop = curr.position - prev.position; // positive = dropped
    if (posDrop >= thresholds.positionDropMin) {
      const severity = posDrop >= 10 ? 'critical' : 'warning';
      anomalies.push({
        id: `pos-drop-${hashStr(query)}`,
        type: 'position_drop',
        severity,
        magnitude: posDrop,
        description: `"${query}" dropped ${posDrop.toFixed(1)} positions (${prev.position.toFixed(1)} → ${curr.position.toFixed(1)})`,
        query,
        context: {
          previousPosition: prev.position,
          currentPosition: curr.position,
          impressions: curr.impressions,
          clicks: curr.clicks,
          previousClicks: prev.clicks
        }
      });
    }
  }

  return anomalies;
}

function detectTrafficSurges(current, previous, thresholds) {
  const anomalies = [];
  if (!current || !previous) {return anomalies;}

  // Country-level surges
  const currentGeo = current.geoBreakdown || [];
  const previousGeo = previous.geoBreakdown || [];
  const prevGeoMap = new Map();
  for (const g of (Array.isArray(previousGeo) ? previousGeo : [])) {
    prevGeoMap.set(g.country, g);
  }

  for (const g of (Array.isArray(currentGeo) ? currentGeo : [])) {
    const prev = prevGeoMap.get(g.country);
    if (!prev || prev.impressions < 20) {continue;}

    const ratio = g.impressions / prev.impressions;
    if (ratio >= thresholds.trafficSurgeMultiplier) {
      const pctIncrease = Math.round((ratio - 1) * 100);
      anomalies.push({
        id: `traffic-surge-${g.country}`,
        type: 'traffic_surge',
        severity: ratio >= 5 ? 'warning' : 'info',
        magnitude: ratio,
        description: `Traffic from ${g.country} surged ${pctIncrease}% (${prev.impressions} → ${g.impressions} impressions)`,
        country: g.country,
        context: {
          previousImpressions: prev.impressions,
          currentImpressions: g.impressions,
          previousClicks: prev.clicks,
          currentClicks: g.clicks,
          ratio
        }
      });
    }
  }

  return anomalies;
}

function detectCTRCollapses(current, previous, thresholds) {
  const anomalies = [];
  if (!current || !previous) {return anomalies;}

  const currentQueries = buildQueryMap(current);
  const previousQueries = buildQueryMap(previous);

  for (const [query, curr] of currentQueries) {
    const prev = previousQueries.get(query);
    if (!prev) {continue;}
    if (curr.impressions < thresholds.minImpressions) {continue;}
    if (!prev.ctr || prev.ctr === 0) {continue;}

    const ctrDropPct = ((prev.ctr - curr.ctr) / prev.ctr) * 100;
    if (ctrDropPct >= thresholds.ctrDropPercent) {
      anomalies.push({
        id: `ctr-collapse-${hashStr(query)}`,
        type: 'ctr_collapse',
        severity: ctrDropPct >= 60 ? 'critical' : 'warning',
        magnitude: ctrDropPct,
        description: `CTR for "${query}" collapsed ${ctrDropPct.toFixed(0)}% (${(prev.ctr * 100).toFixed(1)}% → ${(curr.ctr * 100).toFixed(1)}%)`,
        query,
        context: {
          previousCTR: prev.ctr,
          currentCTR: curr.ctr,
          position: curr.position,
          impressions: curr.impressions,
          dropPercent: ctrDropPct
        }
      });
    }
  }

  return anomalies;
}

function detectNewKeywords(current, previous, thresholds) {
  const anomalies = [];
  if (!current) {return anomalies;}

  const currentQueries = buildQueryMap(current);
  const previousQueries = previous ? buildQueryMap(previous) : new Map();

  for (const [query, curr] of currentQueries) {
    if (previousQueries.has(query)) {continue;} // Not new
    if (curr.impressions < thresholds.impressionSpikeMin) {continue;}

    anomalies.push({
      id: `new-keyword-${hashStr(query)}`,
      type: 'new_keyword',
      severity: 'info',
      magnitude: curr.impressions,
      description: `New keyword detected: "${query}" with ${curr.impressions} impressions at position ${curr.position?.toFixed(1) || '?'}`,
      query,
      context: {
        impressions: curr.impressions,
        clicks: curr.clicks,
        position: curr.position,
        ctr: curr.ctr
      }
    });
  }

  return anomalies;
}


// ── Contradictory Signal Detection ──────────────────────────────────────

/**
 * Detect contradictory metric movements that indicate non-obvious problems.
 * Patterns:
 *   - Impressions ↓ significantly but position ↑ (index coverage loss or search volume drop)
 *   - Position ↑ but CTR ↓ (SERP feature displacement or snippet degradation)
 *   - Impressions ↑ but clicks ↓ (snippet quality declining, competitors stealing clicks)
 */
function detectContradictorySignals(current, previous, thresholds) {
  const anomalies = [];
  if (!current || !previous) {return anomalies;}

  const currSummary = current.summary || {};
  const prevSummary = previous.summary || {};

  // Need both periods to have meaningful data
  const currImp = currSummary.totalImpressions || 0;
  const prevImp = prevSummary.totalImpressions || 0;
  const currClicks = currSummary.totalClicks || 0;
  const prevClicks = prevSummary.totalClicks || 0;
  const currPos = currSummary.avgPosition || 0;
  const prevPos = prevSummary.avgPosition || 0;
  const currCTR = currSummary.avgCTR || 0;
  const prevCTR = prevSummary.avgCTR || 0;

  if (prevImp < 20) {return anomalies;} // Not enough baseline data

  const impChange = prevImp > 0 ? ((currImp - prevImp) / prevImp) * 100 : 0;
  const posChange = prevPos > 0 ? prevPos - currPos : 0; // positive = improved (lower number)
  const ctrChange = prevCTR > 0 ? ((currCTR - prevCTR) / prevCTR) * 100 : 0;
  const clickChange = prevClicks > 0 ? ((currClicks - prevClicks) / prevClicks) * 100 : 0;

  // Pattern 1: Impressions dropped significantly but position improved
  // Suggests: index coverage loss, search volume decline, or algorithm filtering
  if (impChange <= -20 && posChange >= 2) {
    anomalies.push({
      id: `contradictory-imp-down-pos-up`,
      type: 'contradictory_signal',
      severity: Math.abs(impChange) >= 35 ? 'critical' : 'warning',
      magnitude: Math.abs(impChange),
      description: `Impressions dropped ${Math.abs(impChange).toFixed(0)}% while position improved by ${posChange.toFixed(1)} — this paradox suggests index coverage loss, search volume decline, or algorithm changes rather than a ranking problem.`,
      context: {
        pattern: 'impressions_down_position_up',
        impressionChange: impChange,
        positionImprovement: posChange,
        possibleCauses: [
          'Pages may have dropped from Google index (check Coverage report)',
          'Seasonal search volume decline for your keyword set',
          'Google algorithm update filtering low-authority results from broader queries',
          'Lost visibility on high-volume queries while retaining niche ones'
        ]
      }
    });
  }

  // Pattern 2: Position improved but CTR declined
  // Suggests: SERP feature displacement, snippet quality, or competitor snippets improving
  if (posChange >= 2 && ctrChange <= -15) {
    anomalies.push({
      id: `contradictory-pos-up-ctr-down`,
      type: 'contradictory_signal',
      severity: 'warning',
      magnitude: Math.abs(ctrChange),
      description: `Position improved by ${posChange.toFixed(1)} but CTR dropped ${Math.abs(ctrChange).toFixed(0)}% — higher rankings aren't converting to clicks. Likely snippet quality issue or SERP feature displacement.`,
      context: {
        pattern: 'position_up_ctr_down',
        positionImprovement: posChange,
        ctrChange: ctrChange,
        possibleCauses: [
          'New SERP features (featured snippets, PAA) pushing organic results below the fold',
          'Competitor snippets became more compelling (better titles/descriptions)',
          'Your meta titles/descriptions may not match current search intent',
          'Google may be showing site-links or other rich results that reduce standard CTR'
        ]
      }
    });
  }

  // Pattern 3: Impressions up but clicks down
  // Suggests: visibility expanding to irrelevant queries or snippet degradation
  if (impChange >= 20 && clickChange <= -10) {
    anomalies.push({
      id: `contradictory-imp-up-clicks-down`,
      type: 'contradictory_signal',
      severity: 'warning',
      magnitude: impChange,
      description: `Impressions grew ${impChange.toFixed(0)}% but clicks dropped ${Math.abs(clickChange).toFixed(0)}% — you're showing for more searches but converting fewer. Review which new queries you're appearing for.`,
      context: {
        pattern: 'impressions_up_clicks_down',
        impressionChange: impChange,
        clickChange: clickChange,
        possibleCauses: [
          'Ranking for new irrelevant or low-intent queries',
          'Position on new queries is too low (page 3+) for meaningful clicks',
          'Meta descriptions may not match the expanded query set',
          'Competitor content is more compelling for the new query types'
        ]
      }
    });
  }

  return anomalies;
}


// ── Helpers ─────────────────────────────────────────────────────────────

function buildQueryMap(consolidated) {
  const map = new Map();
  const queries = consolidated?.gsc?.queries || [];
  for (const q of queries) {
    const name = q.query || q.keyword;
    if (name) {map.set(name, q);}
  }
  return map;
}

function countBy(arr, key) {
  const counts = {};
  for (const item of arr) {
    const val = item[key] || 'unknown';
    counts[val] = (counts[val] || 0) + 1;
  }
  return counts;
}

function hashStr(str) {
  const s = String(str || '');
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash) + s.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}
