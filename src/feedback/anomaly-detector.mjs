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
 * 
 * Each anomaly gets a severity (critical/warning/info) and an AI-ready
 * diagnosis context block for immediate analysis.
 */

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
  if (!anomalies.length) return;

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
      { expirationTtl: 86400 * 7 }
    );

    // Also store in history for pattern tracking
    await env.KV_HISTORY.put(
      `anomalies:${Date.now()}`,
      JSON.stringify(record),
      { expirationTtl: 86400 * 30 }
    );
  } catch (err) {
    console.warn('[AnomalyDetector] Failed to store anomalies:', err.message);
  }
}


// ── Detection functions ─────────────────────────────────────────────────

function detectPositionDrops(current, previous, thresholds) {
  const anomalies = [];
  if (!current || !previous) return anomalies;

  const currentQueries = buildQueryMap(current);
  const previousQueries = buildQueryMap(previous);

  for (const [query, curr] of currentQueries) {
    const prev = previousQueries.get(query);
    if (!prev) continue;
    if (curr.impressions < thresholds.minImpressions) continue;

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
  if (!current || !previous) return anomalies;

  // Country-level surges
  const currentGeo = current.geoBreakdown || [];
  const previousGeo = previous.geoBreakdown || [];
  const prevGeoMap = new Map();
  for (const g of (Array.isArray(previousGeo) ? previousGeo : [])) {
    prevGeoMap.set(g.country, g);
  }

  for (const g of (Array.isArray(currentGeo) ? currentGeo : [])) {
    const prev = prevGeoMap.get(g.country);
    if (!prev || prev.impressions < 20) continue;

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
  if (!current || !previous) return anomalies;

  const currentQueries = buildQueryMap(current);
  const previousQueries = buildQueryMap(previous);

  for (const [query, curr] of currentQueries) {
    const prev = previousQueries.get(query);
    if (!prev) continue;
    if (curr.impressions < thresholds.minImpressions) continue;
    if (!prev.ctr || prev.ctr === 0) continue;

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
  if (!current) return anomalies;

  const currentQueries = buildQueryMap(current);
  const previousQueries = previous ? buildQueryMap(previous) : new Map();

  for (const [query, curr] of currentQueries) {
    if (previousQueries.has(query)) continue; // Not new
    if (curr.impressions < thresholds.impressionSpikeMin) continue;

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


// ── Helpers ─────────────────────────────────────────────────────────────

function buildQueryMap(consolidated) {
  const map = new Map();
  const queries = consolidated?.gsc?.queries || [];
  for (const q of queries) {
    const name = q.query || q.keyword;
    if (name) map.set(name, q);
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
