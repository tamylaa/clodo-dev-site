/**
 * Improvement Records — WS3.1 + WS3.3
 * 
 * Creates, stores, and measures "improvement records" — the connection
 * between a detected content change and its measurable SEO impact.
 * 
 * Flow:
 *   1. Content change detected (from content-differ.mjs)
 *   2. Improvement record created with GSC baseline for the affected URL
 *   3. Measurements scheduled at 7/14/28 days
 *   4. Each measurement compares current GSC metrics vs baseline
 *   5. Results feed into pattern detection and learning memory
 * 
 * Storage:
 *   KV_HISTORY  improvement:{id}           → full record  (120-day TTL)
 *   KV_HISTORY  improvement-index:{url}    → [id, ...]    (120-day TTL)
 *   KV_HISTORY  improvement-impact:{id}    → impact data  (365-day TTL)
 */
import { TTL } from '../config/ttl.mjs';
// ── Constants ───────────────────────────────────────────────────────────

const RECORD_TTL = TTL.IMPACT_RECORD;       // 120 days
const INDEX_TTL = TTL.IMPACT_RECORD;        // 120 days
const IMPACT_TTL = TTL.COUPON_USAGE;       // 365 days — long horizon for pattern detection
const MAX_RECORDS_LIST = 100;         // Max records to list in one call
const LOOKBACK_DAYS_FOR_REC_MATCH = 7; // Match changes to recs completed within 7 days

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Create an improvement record from a content change.
 * Captures GSC baseline metrics for the affected URL at the time of detection.
 * Optionally links to a recommendation if the change was prompted by one.
 * 
 * @param {Object} contentChange - Single change from contentDiff.changes[]
 * @param {Object} consolidatedData - Current consolidated analytics data (for baseline)
 * @param {Object} env - Worker env with KV_HISTORY binding
 * @param {Object} options - { linkedRecommendationId?, date? }
 * @returns {Object} The created improvement record
 */
export async function createImprovementRecord(contentChange, consolidatedData, env, options = {}) {
  const now = new Date().toISOString();
  const date = options.date || now.split('T')[0];
  const id = `impr-${date}-${contentChange.entityType}-${contentChange.id}`;

  // Capture GSC baseline metrics for this URL
  const baseline = captureBaseline(contentChange, consolidatedData, now);

  const record = {
    id,
    createdAt: now,
    date,
    status: 'tracking', // tracking → measured → inconclusive

    // Content change details
    contentChange: {
      changeType: contentChange.changeType,
      entityType: contentChange.entityType,
      id: contentChange.id,
      handle: contentChange.handle,
      url: contentChange.url,
      title: contentChange.title,
      modifications: contentChange.modifications || [],
      details: contentChange.details || null,
    },

    // Severity from the change diff
    severity: computeOverallSeverity(contentChange),

    // Optional link to recommendation that prompted this change
    linkedRecommendationId: options.linkedRecommendationId || null,

    // GSC baseline at time of change
    baseline,

    // Scheduled measurements
    measurementSchedule: [
      { daysAfter: 7, scheduledAt: addDays(now, 7), status: 'pending' },
      { daysAfter: 14, scheduledAt: addDays(now, 14), status: 'pending' },
      { daysAfter: 28, scheduledAt: addDays(now, 28), status: 'pending' },
    ],

    // Populated after measurements
    impacts: [],
  };

  // Persist record
  if (env?.KV_HISTORY) {
    try {
      await env.KV_HISTORY.put(`improvement:${id}`, JSON.stringify(record), {
        expirationTtl: RECORD_TTL,
      });

      // Update URL index for quick lookups
      await updateUrlIndex(contentChange.url, id, env);
    } catch (err) {
      console.warn('[ImprovementRecords] Failed to store record:', err.message);
    }
  }

  return record;
}

/**
 * Process all changes from a content diff, creating improvement records
 * for high/medium severity changes. Low-severity changes are skipped.
 * 
 * Optionally matches changes to recently completed recommendations by URL.
 * 
 * @param {Object} contentDiff - Output of diffSnapshots()
 * @param {Object} consolidatedData - Current consolidated analytics data
 * @param {Object} env - Worker env
 * @param {Object} options - { completedRecommendations?: Array }
 * @returns {{ created: number, skipped: number, records: Array }}
 */
export async function processContentChanges(contentDiff, consolidatedData, env, options = {}) {
  const result = { created: 0, skipped: 0, records: [] };

  if (!contentDiff?.changes?.length) {return result;}

  // Build URL → recommendation lookup for linking
  const recsByUrl = buildRecommendationUrlMap(options.completedRecommendations || []);

  for (const change of contentDiff.changes) {
    const severity = computeOverallSeverity(change);

    // Skip low-severity changes (minor tweaks not worth tracking)
    if (severity === 'low') {
      result.skipped++;
      continue;
    }

    // Check for linked recommendation
    const linkedRecId = findLinkedRecommendation(change, recsByUrl);

    const record = await createImprovementRecord(change, consolidatedData, env, {
      linkedRecommendationId: linkedRecId,
    });

    result.records.push(record);
    result.created++;
  }

  return result;
}

/**
 * Get a single improvement record by ID.
 *
 * @param {string} id - Record ID
 * @param {Object} env - Worker env
 * @returns {Object|null}
 */
export async function getImprovementRecord(id, env) {
  if (!env?.KV_HISTORY) {return null;}
  try {
    return await env.KV_HISTORY.get(`improvement:${id}`, 'json');
  } catch {
    return null;
  }
}

/**
 * List improvement records, optionally filtered by entity type or status.
 *
 * @param {Object} env - Worker env
 * @param {Object} options - { limit?, entityType?, status?, since? }
 * @returns {Array} Array of improvement records
 */
export async function listImprovementRecords(env, options = {}) {
  if (!env?.KV_HISTORY) {return [];}

  const limit = options.limit || MAX_RECORDS_LIST;
  const records = [];

  try {
    const list = await env.KV_HISTORY.list({ prefix: 'improvement:', limit: limit * 2 });

    for (const key of list.keys) {
      // Skip index keys
      if (key.name.startsWith('improvement-index:') || key.name.startsWith('improvement-impact:')) {continue;}

      const record = await env.KV_HISTORY.get(key.name, 'json');
      if (!record) {continue;}

      // Apply filters
      if (options.entityType && record.contentChange?.entityType !== options.entityType) {continue;}
      if (options.status && record.status !== options.status) {continue;}
      if (options.since && record.createdAt < options.since) {continue;}

      records.push(record);
      if (records.length >= limit) {break;}
    }
  } catch (err) {
    console.warn('[ImprovementRecords] Failed to list records:', err.message);
  }

  return records;
}

/**
 * Get all improvement records for a specific URL.
 *
 * @param {string} url - Page URL
 * @param {Object} env - Worker env
 * @returns {Array} Array of improvement records for the URL
 */
export async function getImprovementsByUrl(url, env) {
  if (!env?.KV_HISTORY || !url) {return [];}

  try {
    const index = await env.KV_HISTORY.get(`improvement-index:${normalizeUrlForIndex(url)}`, 'json');
    if (!index?.length) {return [];}

    const records = [];
    for (const id of index) {
      const record = await env.KV_HISTORY.get(`improvement:${id}`, 'json');
      if (record) {records.push(record);}
    }
    return records;
  } catch {
    return [];
  }
}

/**
 * Run scheduled impact measurements for all improvement records with pending schedules.
 * Compares current GSC metrics vs stored baselines.
 * Called during the feedback loop in each cron cycle.
 * 
 * @param {Object} consolidatedData - Current consolidated analytics data
 * @param {Object} env - Worker env
 * @returns {{ measured: number, impacts: Array }}
 */
export async function measureImprovementRecords(consolidatedData, env) {
  const now = new Date();
  const result = { measured: 0, impacts: [] };

  if (!env?.KV_HISTORY) {return result;}

  try {
    const list = await env.KV_HISTORY.list({ prefix: 'improvement:', limit: MAX_RECORDS_LIST });

    for (const key of list.keys) {
      if (key.name.startsWith('improvement-index:') || key.name.startsWith('improvement-impact:')) {continue;}

      const record = await env.KV_HISTORY.get(key.name, 'json');
      if (!record?.measurementSchedule) {continue;}
      if (record.status === 'measured') {continue;} // All measurements complete

      let updated = false;

      for (const schedule of record.measurementSchedule) {
        if (schedule.status !== 'pending') {continue;}
        if (new Date(schedule.scheduledAt) > now) {continue;}

        // This measurement is due
        const impact = measureImpact(record, consolidatedData, schedule.daysAfter);

        schedule.status = 'completed';
        schedule.completedAt = now.toISOString();
        schedule.impact = impact;

        record.impacts.push({
          daysAfter: schedule.daysAfter,
          measuredAt: now.toISOString(),
          ...impact,
        });

        updated = true;
        result.measured++;
        result.impacts.push({
          recordId: record.id,
          url: record.contentChange?.url,
          entityType: record.contentChange?.entityType,
          changeType: record.contentChange?.changeType,
          severity: record.severity,
          daysAfter: schedule.daysAfter,
          ...impact,
        });
      }

      // Check if all measurements are complete
      const allComplete = record.measurementSchedule.every(s => s.status === 'completed');
      if (allComplete) {
        record.status = 'measured';
        // Compute final verdict
        record.verdict = computeVerdict(record.impacts);
      }

      if (updated) {
        await env.KV_HISTORY.put(key.name, JSON.stringify(record), {
          expirationTtl: RECORD_TTL,
        });

        // Store individual impact for the pattern detection system
        if (allComplete) {
          await storeImpactSummary(record, env);
        }
      }
    }
  } catch (err) {
    console.warn('[ImprovementRecords] Measurement error:', err.message);
  }

  return result;
}

// ── Internal Helpers ────────────────────────────────────────────────────

/**
 * Capture baseline metrics from consolidated GSC data for a content change's URL.
 */
function captureBaseline(contentChange, consolidatedData, capturedAt) {
  const baseline = {
    capturedAt,
    pageMetrics: null,
    keywordMetrics: [],
  };

  if (!consolidatedData) {return baseline;}

  const url = contentChange.url;
  if (!url) {return baseline;}

  // Page-level metrics from GSC pages data
  const gscPages = consolidatedData.gsc?.pages || consolidatedData.pages || [];
  const pageMatch = gscPages.find(p => normalizeUrlForMatch(p.page) === normalizeUrlForMatch(url));
  if (pageMatch) {
    baseline.pageMetrics = {
      clicks: pageMatch.clicks || 0,
      impressions: pageMatch.impressions || 0,
      ctr: pageMatch.ctr || 0,
      position: pageMatch.position || 0,
    };
  }

  // Keyword-level metrics from queryPageMap
  const qpMap = consolidatedData.gsc?.queryPageMap || consolidatedData.queryPageMap || [];
  const matchingQueries = qpMap.filter(qp => normalizeUrlForMatch(qp.page) === normalizeUrlForMatch(url));

  baseline.keywordMetrics = matchingQueries
    .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
    .slice(0, 20) // Top 20 keywords by impressions
    .map(qp => ({
      query: qp.query,
      clicks: qp.clicks || 0,
      impressions: qp.impressions || 0,
      ctr: qp.ctr || 0,
      position: qp.position || 0,
    }));

  return baseline;
}

/**
 * Measure impact by comparing current GSC metrics against the baseline.
 */
function measureImpact(record, consolidatedData, daysAfter) {
  const baseline = record.baseline;
  if (!baseline?.pageMetrics) {
    return { success: null, confidence: 0, reason: 'no-baseline', metrics: null };
  }

  const url = record.contentChange?.url;
  if (!url) {
    return { success: null, confidence: 0, reason: 'no-url', metrics: null };
  }

  // Current page-level metrics
  const gscPages = consolidatedData?.gsc?.pages || consolidatedData?.pages || [];
  const currentPage = gscPages.find(p => normalizeUrlForMatch(p.page) === normalizeUrlForMatch(url));

  if (!currentPage) {
    return { success: null, confidence: 0, reason: 'page-not-in-gsc', metrics: null };
  }

  const current = {
    clicks: currentPage.clicks || 0,
    impressions: currentPage.impressions || 0,
    ctr: currentPage.ctr || 0,
    position: currentPage.position || 0,
  };

  const deltas = {
    clicks: current.clicks - (baseline.pageMetrics.clicks || 0),
    impressions: current.impressions - (baseline.pageMetrics.impressions || 0),
    ctr: current.ctr - (baseline.pageMetrics.ctr || 0),
    position: (baseline.pageMetrics.position || 0) - current.position, // Positive = improved (lower position)
  };

  // Compute success + confidence
  const { success, confidence } = evaluateImpact(deltas, baseline.pageMetrics, daysAfter);

  // Keyword-level comparison
  const keywordDeltas = measureKeywordDeltas(record, consolidatedData);

  return {
    success,
    confidence,
    daysAfter,
    baseline: baseline.pageMetrics,
    current,
    deltas,
    keywordDeltas,
    reason: success ? 'positive-impact' : success === false ? 'negative-or-flat' : 'inconclusive',
  };
}

/**
 * Evaluate whether the measured deltas represent a positive impact.
 * Uses multiple signals to determine confidence.
 */
function evaluateImpact(deltas, baselineMetrics, daysAfter) {
  let positiveSignals = 0;
  let negativeSignals = 0;
  let totalSignals = 0;

  // Clicks improvement (strong signal)
  if (baselineMetrics.clicks > 0) {
    totalSignals += 2;
    const clickChange = deltas.clicks / baselineMetrics.clicks;
    if (clickChange > 0.05) {positiveSignals += 2;}
    else if (clickChange < -0.1) {negativeSignals += 2;}
  }

  // Position improvement (strong signal)
  if (baselineMetrics.position > 0) {
    totalSignals += 2;
    if (deltas.position > 0.5) {positiveSignals += 2;}  // Position improved by >0.5
    else if (deltas.position < -1) {negativeSignals += 2;}
  }

  // CTR improvement (moderate signal)
  if (baselineMetrics.ctr > 0) {
    totalSignals += 1;
    const ctrChange = deltas.ctr / baselineMetrics.ctr;
    if (ctrChange > 0.05) {positiveSignals += 1;}
    else if (ctrChange < -0.1) {negativeSignals += 1;}
  }

  // Impressions improvement (weak signal — can be seasonal)
  if (baselineMetrics.impressions > 0) {
    totalSignals += 1;
    const impChange = deltas.impressions / baselineMetrics.impressions;
    if (impChange > 0.1) {positiveSignals += 1;}
    else if (impChange < -0.2) {negativeSignals += 1;}
  }

  // No data to evaluate
  if (totalSignals === 0) {return { success: null, confidence: 0 };}

  const positiveRatio = positiveSignals / totalSignals;
  const negativeRatio = negativeSignals / totalSignals;

  // Confidence increases with longer measurement periods
  const timeMultiplier = daysAfter >= 28 ? 1.0 : daysAfter >= 14 ? 0.85 : 0.7;

  let confidence;
  let success;

  if (positiveRatio >= 0.5) {
    success = true;
    confidence = Math.min(1, positiveRatio * timeMultiplier);
  } else if (negativeRatio >= 0.5) {
    success = false;
    confidence = Math.min(1, negativeRatio * timeMultiplier);
  } else {
    success = null; // Inconclusive
    confidence = 0.3 * timeMultiplier;
  }

  return { success, confidence: Math.round(confidence * 100) / 100 };
}

/**
 * Measure keyword-level deltas for a record.
 */
function measureKeywordDeltas(record, consolidatedData) {
  const baselineKeywords = record.baseline?.keywordMetrics || [];
  if (baselineKeywords.length === 0) {return [];}

  const qpMap = consolidatedData?.gsc?.queryPageMap || consolidatedData?.queryPageMap || [];
  const url = record.contentChange?.url;
  if (!url) {return [];}

  const currentByQuery = new Map();
  for (const qp of qpMap) {
    if (normalizeUrlForMatch(qp.page) === normalizeUrlForMatch(url)) {
      currentByQuery.set(qp.query, qp);
    }
  }

  return baselineKeywords.map(bk => {
    const current = currentByQuery.get(bk.query);
    if (!current) {
      return { query: bk.query, status: 'lost', baseline: bk, current: null };
    }
    return {
      query: bk.query,
      status: 'tracked',
      baseline: bk,
      current: {
        clicks: current.clicks || 0,
        impressions: current.impressions || 0,
        ctr: current.ctr || 0,
        position: current.position || 0,
      },
      deltas: {
        clicks: (current.clicks || 0) - bk.clicks,
        impressions: (current.impressions || 0) - bk.impressions,
        ctr: (current.ctr || 0) - bk.ctr,
        position: bk.position - (current.position || 0), // Positive = improved
      },
    };
  });
}

/**
 * Compute the overall severity of a content change.
 * Returns the highest severity among all modifications.
 */
function computeOverallSeverity(change) {
  if (change.changeType === 'added' || change.changeType === 'deleted') {return 'high';}
  const mods = change.modifications || [];
  if (mods.some(m => m.severity === 'high')) {return 'high';}
  if (mods.some(m => m.severity === 'medium')) {return 'medium';}
  return 'low';
}

/**
 * Compute a final verdict after all measurements are complete.
 */
function computeVerdict(impacts) {
  if (!impacts?.length) {return 'inconclusive';}

  // Use the 28-day measurement as primary (most stable)
  const latest = impacts.find(i => i.daysAfter === 28) || impacts[impacts.length - 1];

  if (latest.success === true && latest.confidence >= 0.5) {return 'positive';}
  if (latest.success === false && latest.confidence >= 0.5) {return 'negative';}

  // Check trend across measurements
  const successCount = impacts.filter(i => i.success === true).length;
  if (successCount >= 2) {return 'likely-positive';}

  const failCount = impacts.filter(i => i.success === false).length;
  if (failCount >= 2) {return 'likely-negative';}

  return 'inconclusive';
}

/**
 * Build a map of URL → recommendation ID from recently completed recommendations.
 */
function buildRecommendationUrlMap(completedRecommendations) {
  const map = new Map();
  if (!Array.isArray(completedRecommendations)) {return map;}

  for (const rec of completedRecommendations) {
    // Recommendations can have affectedPages or url fields
    const urls = rec.affectedPages || (rec.url ? [rec.url] : []);
    for (const url of urls) {
      map.set(normalizeUrlForMatch(url), rec.id);
    }
  }
  return map;
}

/**
 * Try to find a linked recommendation for a content change.
 */
function findLinkedRecommendation(change, recsByUrl) {
  if (recsByUrl.size === 0 || !change.url) {return null;}
  return recsByUrl.get(normalizeUrlForMatch(change.url)) || null;
}

/**
 * Update the URL-to-record-IDs index.
 */
async function updateUrlIndex(url, recordId, env) {
  if (!url || !env?.KV_HISTORY) {return;}

  const indexKey = `improvement-index:${normalizeUrlForIndex(url)}`;
  try {
    const existing = await env.KV_HISTORY.get(indexKey, 'json') || [];
    if (!existing.includes(recordId)) {
      existing.push(recordId);
      // Keep last 20 records per URL
      const trimmed = existing.slice(-20);
      await env.KV_HISTORY.put(indexKey, JSON.stringify(trimmed), {
        expirationTtl: INDEX_TTL,
      });
    }
  } catch (err) {
    console.warn('[ImprovementRecords] Failed to update URL index:', err.message);
  }
}

/**
 * Store a finalized impact summary for pattern detection.
 */
async function storeImpactSummary(record, env) {
  if (!env?.KV_HISTORY) {return;}

  const summary = {
    recordId: record.id,
    storedAt: new Date().toISOString(),
    entityType: record.contentChange?.entityType,
    changeType: record.contentChange?.changeType,
    severity: record.severity,
    modifications: (record.contentChange?.modifications || []).map(m => m.field),
    verdict: record.verdict,
    linkedRecommendationId: record.linkedRecommendationId,
    // Final impact (28-day or latest)
    finalImpact: record.impacts?.find(i => i.daysAfter === 28) || record.impacts?.[record.impacts.length - 1] || null,
    // All impacts for trend analysis
    impacts: record.impacts || [],
  };

  try {
    await env.KV_HISTORY.put(`improvement-impact:${record.id}`, JSON.stringify(summary), {
      expirationTtl: IMPACT_TTL,
    });
  } catch (err) {
    console.warn('[ImprovementRecords] Failed to store impact summary:', err.message);
  }
}

/**
 * Normalize URL for matching (strip protocol, www, trailing slash).
 */
function normalizeUrlForMatch(url) {
  if (!url || typeof url !== 'string') {return '';}
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase();
}

/**
 * Normalize URL for index key (strip protocol, replace slashes).
 */
function normalizeUrlForIndex(url) {
  const normalized = normalizeUrlForMatch(url);
  // Replace slashes with colons for KV key compatibility
  return normalized.replace(/\//g, ':');
}

/**
 * Add days to an ISO date string.
 */
function addDays(isoString, days) {
  const d = new Date(isoString);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}
