/**
 * Impact Attribution Engine (Phase 5.1)
 *
 * Captures granular per-keyword and per-page baselines when recommendations
 * are completed, then automatically measures impact at 7/14/28 day intervals.
 *
 * Unlike the existing ActionTracker (which captures site-wide aggregates),
 * this tracks the EXACT keywords and pages a recommendation targets.
 */
import { TTL, TTL_MS } from '../config/ttl.mjs';

/**
 * Normalize a siteId/siteUrl value to a consistent KV key-safe string.
 * Strips sc-domain: / http(s):// prefixes and trailing slashes.
 * @param {string} siteId
 * @returns {string}
 */
function _normSite(siteId) {
  if (!siteId) return 'default';
  return (
    String(siteId)
      .replace(/^(sc-domain:|https?:\/\/)/, '')
      .replace(/\/$/, '') || 'default'
  );
}

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Capture granular baseline metrics for a completed recommendation.
 * Called when a recommendation transitions to "completed" status.
 * Stores per-keyword positions/CTR/impressions and per-page metrics.
 *
 * @param {Object} recommendation - The completed recommendation with affectedPages/affectedKeywords
 * @param {Object} consolidatedData - Current consolidated analytics data
 * @param {Object} env - Worker env with KV_HISTORY binding
 * @param {string} [siteId] - Site identifier for KV key scoping (required for tenancy isolation)
 * @returns {Object} The baseline snapshot
 */
export async function captureGranularBaseline(recommendation, consolidatedData, env, siteId) {
  const _sid = _normSite(siteId);
  const now = new Date().toISOString();
  const recId = recommendation.id;

  // Resolve keywords — fall back to extracting from recommendation context if affectedKeywords is empty
  const resolvedKeywords = resolveAffectedKeywords(recommendation, consolidatedData);

  // Resolve pages — fall back to extracting from recommendation context
  const resolvedPages = resolveAffectedPages(recommendation);

  // Extract per-keyword metrics from consolidated data
  const keywordBaselines = extractKeywordBaselines(resolvedKeywords, consolidatedData);

  // Extract per-page metrics
  const pageBaselines = extractPageBaselines(resolvedPages, consolidatedData);

  const baseline = {
    id: `baseline-${recId}`,
    recommendationId: recId,
    capturedAt: now,
    category: recommendation.category,
    priority: recommendation.priority,
    title: recommendation.title,
    siteWide: {
      totalClicks: consolidatedData?.summary?.totalClicks || 0,
      totalImpressions: consolidatedData?.summary?.totalImpressions || 0,
      avgCTR: consolidatedData?.summary?.avgCTR || 0,
      avgPosition: consolidatedData?.summary?.avgPosition || 0,
    },
    keywords: keywordBaselines,
    pages: pageBaselines,
    // For schema-type actions: store expected types for verification on next crawl
    ...(recommendation.expectedSchemaTypes
      ? { expectedSchemaTypes: recommendation.expectedSchemaTypes }
      : {}),
    // Schedule future measurements
    measurementSchedule: [
      { daysAfter: 7, scheduledAt: addDays(now, 7), status: 'pending' },
      { daysAfter: 14, scheduledAt: addDays(now, 14), status: 'pending' },
      { daysAfter: 28, scheduledAt: addDays(now, 28), status: 'pending' },
    ],
  };

  // Persist
  try {
    await env.KV_HISTORY.put(
      `baseline:${_sid}:${recId}`,
      JSON.stringify(baseline),
      { expirationTtl: TTL.IMPACT_RECORD } // 120 days — covers the 28-day window + buffer
    );
  } catch (err) {
    console.warn('[ImpactTracker] Failed to store baseline:', err.message);
  }

  return baseline;
}

/**
 * Run scheduled impact measurements for all baselines with pending schedules.
 * Called during each cron cycle. Compares current data vs stored baselines.
 *
 * @param {Object} consolidatedData - Current consolidated analytics data
 * @param {Object} env - Worker env with KV_HISTORY binding
 * @param {string} [siteId] - Site identifier for KV key scoping
 * @returns {{ measured: number, attributions: Array }}
 */
export async function runScheduledMeasurements(consolidatedData, env, siteId) {
  const _sid = _normSite(siteId);
  const now = new Date();
  const results = { measured: 0, attributions: [] };

  try {
    const list = await env.KV_HISTORY.list({ prefix: `baseline:${_sid}:`, limit: 50 });

    for (const key of list.keys) {
      const baseline = await env.KV_HISTORY.get(key.name, 'json');
      if (!baseline?.measurementSchedule) {
        continue;
      }

      // Find pending measurements that are due
      let updated = false;
      for (const schedule of baseline.measurementSchedule) {
        if (schedule.status !== 'pending') {
          continue;
        }
        if (new Date(schedule.scheduledAt) > now) {
          continue;
        }

        // This measurement is due — run it
        const attribution = measureImpactVsBaseline(baseline, consolidatedData, schedule.daysAfter);

        schedule.status = 'completed';
        schedule.completedAt = now.toISOString();
        schedule.attribution = attribution;
        updated = true;
        results.measured++;
        results.attributions.push({
          recommendationId: baseline.recommendationId,
          title: baseline.title,
          daysAfter: schedule.daysAfter,
          ...attribution,
        });

        // Store individual impact record for the learning system
        await storeImpactRecord(baseline, attribution, schedule.daysAfter, env, _sid);
      }

      if (updated) {
        await env.KV_HISTORY.put(key.name, JSON.stringify(baseline), {
          expirationTtl: TTL.IMPACT_RECORD,
        });
      }
    }
  } catch (err) {
    console.warn('[ImpactTracker] Scheduled measurement error:', err.message);
  }

  return results;
}

/**
 * Get all impact attributions for a specific recommendation.
 *
 * @param {string} recommendationId
 * @param {Object} env
 * @param {string} [siteId] - Site identifier for KV key scoping
 * @returns {Object|null} Baseline with completed attributions
 */
export async function getRecommendationImpact(recommendationId, env, siteId) {
  const _sid = _normSite(siteId);
  try {
    return await env.KV_HISTORY.get(`baseline:${_sid}:${recommendationId}`, 'json');
  } catch {
    return null;
  }
}

/**
 * Get a summary of all measured impacts for the learning system.
 * Returns category-level effectiveness data.
 *
 * @param {Object} env
 * @param {Object} options - { days: 90 }
 * @param {string} [siteId] - Site identifier for KV key scoping
 * @returns {{ byCategory: Object, byPriority: Object, overall: Object, recentWins: Array, recentFailures: Array }}
 */
export async function getEffectivenessSummary(env, options = {}, siteId) {
  const _sid = _normSite(siteId);
  const days = options.days || 90;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);

  const impacts = [];
  try {
    const list = await env.KV_HISTORY.list({ prefix: `impact-v2:${_sid}:`, limit: 200 });
    for (const key of list.keys) {
      const record = await env.KV_HISTORY.get(key.name, 'json');
      if (record && new Date(record.measuredAt) >= cutoff) {
        impacts.push(record);
      }
    }
  } catch (err) {
    console.warn('[ImpactTracker] Failed to load impact records:', err.message);
  }

  return aggregateEffectiveness(impacts);
}

/**
 * Generate check-in notifications for completed measurements that haven't been viewed.
 * Called when building cockpit data to show results check-ins on Pulse tab visits.
 *
 * @param {Object} env
 * @param {string} [siteId] - Site identifier for KV key scoping
 * @returns {Array} Array of check-in objects ready for display
 */
export async function generateCheckIns(env, siteId) {
  const _sid = _normSite(siteId);
  const checkIns = [];

  try {
    const list = await env.KV_HISTORY.list({ prefix: `baseline:${_sid}:`, limit: 100 });

    for (const key of list.keys) {
      const baseline = await env.KV_HISTORY.get(key.name, 'json');
      if (!baseline?.measurementSchedule) {
        continue;
      }

      // Check each completed measurement for potential check-ins
      for (const schedule of baseline.measurementSchedule) {
        if (schedule.status !== 'completed') {
          continue;
        }

        // Only show check-ins for measurements completed in the last 30 days
        const completedAt = new Date(schedule.completedAt);
        const daysSinceMeasurement = Math.floor(
          (Date.now() - completedAt.getTime()) / TTL_MS.ONE_DAY
        );
        if (daysSinceMeasurement > 30) {
          continue;
        }

        // Check if this check-in has already been viewed (we'll use a simple flag)
        const checkInId = `${baseline.recommendationId}-${schedule.daysAfter}`;
        const viewedKey = `checkin-viewed:${_sid}:${checkInId}`;
        const alreadyViewed = await env.KV_HISTORY.get(viewedKey);
        if (alreadyViewed) {
          continue;
        }

        // Generate the check-in message
        const checkIn = generateCheckInMessage(baseline, schedule, daysSinceMeasurement);
        if (checkIn) {
          const entry = {
            id: checkInId,
            title: baseline.title,
            daysAfter: schedule.daysAfter,
            ...checkIn,
          };

          // Attach contract outcome if an evaluated contract exists
          try {
            const { createActionContractEngine } = await import('../ai/action-contract.mjs');
            const contract = await createActionContractEngine(env).getContract(
              baseline.recommendationId
            );
            if (contract?.outcome) {
              entry.contractOutcome = contract.outcome.classification;
              entry.contractDelta = contract.outcome.actualDelta;
            }
          } catch {
            /* contract lookup is best-effort */
          }

          checkIns.push(entry);
        }
      }
    }
  } catch (err) {
    console.warn('[ImpactTracker] Failed to generate check-ins:', err.message);
  }

  // Sort by recency (most recent first)
  return checkIns.sort((a, b) => {
    if (a.daysAfter !== b.daysAfter) {
      return b.daysAfter - a.daysAfter;
    } // Higher days first
    return new Date(b.completedAt) - new Date(a.completedAt);
  });
}

function generateCheckInMessage(baseline, schedule, daysSinceMeasurement) {
  const attribution = schedule.attribution;
  if (!attribution) {
    return null;
  }

  const success = attribution.success;
  const confidence = attribution.confidence || 0;

  let message,
    recommendation,
    applyToSimilar = false;
  const metrics = [];

  // Add metrics if available
  if (attribution.metrics) {
    for (const [key, values] of Object.entries(attribution.metrics)) {
      if (values.before !== undefined && values.after !== undefined) {
        const improved = values.after > values.before;
        const change = values.after - values.before;
        const changeStr = change > 0 ? `+${change}` : change.toString();

        metrics.push({
          label: key.charAt(0).toUpperCase() + key.slice(1),
          before: values.before.toString(),
          after: values.after.toString(),
          improved,
          change: changeStr,
        });
      }
    }
  }

  if (success) {
    if (schedule.daysAfter === 7) {
      message = 'Great! Your changes are already showing results.';
      recommendation = 'This worked well — consider applying the same approach to similar pages.';
      applyToSimilar = true;
    } else if (schedule.daysAfter === 14) {
      message = 'Excellent! The improvement is holding strong.';
      recommendation =
        'This pattern is proven effective. Look for other pages with similar issues.';
      applyToSimilar = true;
    } else if (schedule.daysAfter === 28) {
      message = 'Outstanding! This change delivered lasting results.';
      recommendation = 'This approach should be prioritized for similar opportunities.';
      applyToSimilar = true;
    }
  } else {
    if (schedule.daysAfter === 7) {
      message = 'No measurable change yet — this is completely normal.';
      recommendation =
        'Content changes often take 2-4 weeks to show in search data. The 14-day check will tell us more.';
    } else if (schedule.daysAfter === 14) {
      message = "Still no signal, but that's expected for content changes.";
      recommendation =
        "Some improvements take time. We'll check again at 28 days for the final measurement.";
    } else if (schedule.daysAfter === 28) {
      message = 'No measurable impact detected after 28 days.';
      recommendation =
        "This approach didn't move the needle. Try different tactics for similar pages.";
    }
  }

  return {
    success,
    message,
    recommendation,
    applyToSimilar,
    metrics: metrics.length > 0 ? metrics : null,
    completedAt: schedule.completedAt,
  };
}

// ── Internal helpers ────────────────────────────────────────────────────

function extractKeywordBaselines(keywords, consolidated) {
  if (!keywords?.length || !consolidated) {
    return [];
  }

  // Build lookup from GSC query data
  const gscQueries = consolidated.gsc?.queries || [];
  const queryMap = new Map();
  for (const q of gscQueries) {
    queryMap.set(q.query, q);
  }

  // Also check queryDateSeries for the most recent data point per keyword
  const dateSeries = consolidated.gsc?.queryDateSeries || [];
  const latestByQuery = new Map();
  for (const entry of dateSeries) {
    const existing = latestByQuery.get(entry.query);
    if (!existing || entry.date > existing.date) {
      latestByQuery.set(entry.query, entry);
    }
  }

  return keywords.map((kw) => {
    const agg = queryMap.get(kw);
    const latest = latestByQuery.get(kw);
    return {
      query: kw,
      position: latest?.position ?? agg?.position ?? null,
      clicks: agg?.clicks ?? latest?.clicks ?? 0,
      impressions: agg?.impressions ?? latest?.impressions ?? 0,
      ctr: agg?.ctr ?? (latest?.impressions ? latest.clicks / latest.impressions : 0),
    };
  });
}

function extractPageBaselines(pages, consolidated) {
  if (!pages?.length || !consolidated) {
    return [];
  }

  const gscPages = consolidated.gsc?.pages || [];
  const pageMap = new Map();
  for (const p of gscPages) {
    pageMap.set(p.page, p);
  }

  return pages.map((page) => {
    const data = pageMap.get(page);
    return {
      page,
      clicks: data?.clicks ?? 0,
      impressions: data?.impressions ?? 0,
      ctr: data?.ctr ?? 0,
      position: data?.position ?? null,
    };
  });
}

/**
 * Compare current consolidated data against a stored baseline,
 * computing deltas for each keyword and page.
 */
function measureImpactVsBaseline(baseline, currentData, daysAfter) {
  // Current keyword metrics
  const currentKeywords = extractKeywordBaselines(
    baseline.keywords.map((k) => k.query),
    currentData
  );

  // Current page metrics
  const currentPages = extractPageBaselines(
    baseline.pages.map((p) => p.page),
    currentData
  );

  // Compute keyword-level deltas
  const keywordDeltas = baseline.keywords.map((baseKw) => {
    const currentKw = currentKeywords.find((c) => c.query === baseKw.query) || {};
    return {
      query: baseKw.query,
      positionDelta:
        baseKw.position != null && currentKw.position != null
          ? baseKw.position - currentKw.position // positive = improved
          : null,
      clicksDelta: (currentKw.clicks || 0) - (baseKw.clicks || 0),
      impressionsDelta: (currentKw.impressions || 0) - (baseKw.impressions || 0),
      ctrDelta: (currentKw.ctr || 0) - (baseKw.ctr || 0),
      baseline: baseKw,
      current: currentKw,
    };
  });

  // Compute page-level deltas
  const pageDeltas = baseline.pages.map((basePg) => {
    const currentPg = currentPages.find((c) => c.page === basePg.page) || {};
    return {
      page: basePg.page,
      positionDelta:
        basePg.position != null && currentPg.position != null
          ? basePg.position - currentPg.position
          : null,
      clicksDelta: (currentPg.clicks || 0) - (basePg.clicks || 0),
      impressionsDelta: (currentPg.impressions || 0) - (basePg.impressions || 0),
      ctrDelta: (currentPg.ctr || 0) - (basePg.ctr || 0),
      baseline: basePg,
      current: currentPg,
    };
  });

  // Aggregate success signal
  const avgPositionDelta = mean(
    keywordDeltas.map((d) => d.positionDelta).filter((d) => d !== null)
  );
  const totalClicksDelta = keywordDeltas.reduce((s, d) => s + d.clicksDelta, 0);
  const avgCtrDelta = mean(keywordDeltas.map((d) => d.ctrDelta));

  const success = determineGranularSuccess(
    avgPositionDelta,
    totalClicksDelta,
    avgCtrDelta,
    baseline.category
  );
  const confidence = computeConfidence(daysAfter, keywordDeltas.length, pageDeltas.length);

  // Generate human-readable attribution
  const narrative = buildNarrative(
    baseline,
    avgPositionDelta,
    totalClicksDelta,
    avgCtrDelta,
    daysAfter,
    success
  );

  return {
    daysAfter,
    success,
    confidence,
    narrative,
    keywordDeltas,
    pageDeltas,
    summary: {
      avgPositionDelta: round(avgPositionDelta, 2),
      totalClicksDelta,
      avgCtrDelta: round(avgCtrDelta, 4),
      keywordsImproved: keywordDeltas.filter((d) => d.positionDelta > 0).length,
      keywordsDeclined: keywordDeltas.filter((d) => d.positionDelta !== null && d.positionDelta < 0)
        .length,
      pagesImproved: pageDeltas.filter((d) => d.clicksDelta > 0).length,
    },
  };
}

function determineGranularSuccess(avgPosDelta, totalClicksDelta, avgCtrDelta, category) {
  // Stricter per-category thresholds
  switch (category) {
    case 'content_optimization':
      return avgCtrDelta > 0.005 || avgPosDelta > 0.5; // CTR up 0.5% or position up 0.5
    case 'keyword_targeting':
      return totalClicksDelta > 5 || avgPosDelta > 1; // 5+ more clicks or position up 1
    case 'technical_seo':
      return avgPosDelta > 0.3 || avgCtrDelta > 0.003;
    case 'cannibalization':
      return avgPosDelta > 1; // Cannibalization fix should show clear position gain
    case 'device_optimization':
    case 'geo_targeting':
      return totalClicksDelta > 3 || avgCtrDelta > 0.005;
    case 'disappearing-pages':
      return avgPosDelta > 0.5 || totalClicksDelta > 3; // Re-indexing should recover traffic
    case 'seo-experiment':
      return avgCtrDelta > 0.003 || avgPosDelta > 0.3; // Experiment result measured
    case 'migration-tracker':
      return avgPosDelta > 0.5 || totalClicksDelta > 5; // Migration recovery signal
    default:
      return avgPosDelta > 0 || totalClicksDelta > 0;
  }
}

function computeConfidence(daysAfter, keywordCount, pageCount) {
  // More data points + more time = higher confidence
  let confidence = 0;

  // Time component: 7d = 0.3, 14d = 0.6, 28d = 0.9
  confidence += Math.min(daysAfter / 30, 0.9) * 0.5;

  // Data volume component
  const dataPoints = keywordCount + pageCount;
  confidence += Math.min(dataPoints / 10, 1) * 0.3;

  // Base confidence
  confidence += 0.1;

  return Math.min(round(confidence, 2), 1);
}

function buildNarrative(baseline, avgPosDelta, totalClicksDelta, avgCtrDelta, daysAfter, success) {
  const title = baseline.title || 'Recommendation';
  const dir = success ? '✅' : '⚠️';
  const parts = [];

  if (avgPosDelta !== null && !isNaN(avgPosDelta)) {
    const posTxt =
      avgPosDelta > 0
        ? `+${avgPosDelta.toFixed(1)} positions`
        : `${avgPosDelta.toFixed(1)} positions`;
    parts.push(posTxt);
  }
  if (totalClicksDelta !== 0) {
    const sign = totalClicksDelta > 0 ? '+' : '';
    parts.push(`${sign}${totalClicksDelta} clicks`);
  }
  if (avgCtrDelta !== 0) {
    const ctrPct = (avgCtrDelta * 100).toFixed(1);
    const sign = avgCtrDelta > 0 ? '+' : '';
    parts.push(`${sign}${ctrPct}% CTR`);
  }

  const metricStr = parts.length ? parts.join(', ') : 'no measurable change';
  return `${dir} "${title}" after ${daysAfter}d → ${metricStr}`;
}

async function storeImpactRecord(baseline, attribution, daysAfter, env, siteId) {
  const _sid = _normSite(siteId);
  const record = {
    id: `impact-v2-${baseline.recommendationId}-${daysAfter}d`,
    recommendationId: baseline.recommendationId,
    category: baseline.category,
    priority: baseline.priority,
    title: baseline.title,
    daysAfter,
    success: attribution.success,
    confidence: attribution.confidence,
    summary: attribution.summary,
    narrative: attribution.narrative,
    measuredAt: new Date().toISOString(),
  };

  try {
    await env.KV_HISTORY.put(`impact-v2:${_sid}:${record.id}`, JSON.stringify(record), {
      expirationTtl: TTL.COUPON_USAGE,
    });
  } catch (err) {
    console.warn('[ImpactTracker] Failed to store impact record:', err.message);
  }
}

function aggregateEffectiveness(impacts) {
  if (!impacts.length) {
    return {
      overall: { total: 0, successful: 0, successRate: 0, avgConfidence: 0 },
      byCategory: {},
      byPriority: {},
      recentWins: [],
      recentFailures: [],
    };
  }

  const overall = {
    total: impacts.length,
    successful: impacts.filter((i) => i.success).length,
    successRate: 0,
    avgConfidence: mean(impacts.map((i) => i.confidence)),
  };
  overall.successRate = round((overall.successful / overall.total) * 100, 1);

  // By category
  const byCategory = {};
  for (const imp of impacts) {
    const cat = imp.category || 'general';
    if (!byCategory[cat]) {
      byCategory[cat] = {
        total: 0,
        successful: 0,
        successRate: 0,
        avgPositionDelta: 0,
        avgClicksDelta: 0,
        _posList: [],
        _clicksList: [],
      };
    }
    byCategory[cat].total++;
    if (imp.success) {
      byCategory[cat].successful++;
    }
    if (imp.summary?.avgPositionDelta != null) {
      byCategory[cat]._posList.push(imp.summary.avgPositionDelta);
    }
    if (imp.summary?.totalClicksDelta != null) {
      byCategory[cat]._clicksList.push(imp.summary.totalClicksDelta);
    }
  }
  for (const cat of Object.keys(byCategory)) {
    const c = byCategory[cat];
    c.successRate = round((c.successful / c.total) * 100, 1);
    c.avgPositionDelta = round(mean(c._posList), 2);
    c.avgClicksDelta = round(mean(c._clicksList), 1);
    delete c._posList;
    delete c._clicksList;
  }

  // By priority
  const byPriority = {};
  for (const imp of impacts) {
    const pri = imp.priority || 'medium';
    if (!byPriority[pri]) {
      byPriority[pri] = { total: 0, successful: 0, successRate: 0 };
    }
    byPriority[pri].total++;
    if (imp.success) {
      byPriority[pri].successful++;
    }
  }
  for (const pri of Object.keys(byPriority)) {
    byPriority[pri].successRate = round(
      (byPriority[pri].successful / byPriority[pri].total) * 100,
      1
    );
  }

  // Recent notable outcomes
  const sorted = [...impacts].sort((a, b) => new Date(b.measuredAt) - new Date(a.measuredAt));
  const recentWins = sorted
    .filter((i) => i.success)
    .slice(0, 5)
    .map((i) => ({
      title: i.title,
      category: i.category,
      narrative: i.narrative,
      measuredAt: i.measuredAt,
    }));
  const recentFailures = sorted
    .filter((i) => !i.success)
    .slice(0, 5)
    .map((i) => ({
      title: i.title,
      category: i.category,
      narrative: i.narrative,
      measuredAt: i.measuredAt,
    }));

  return { overall, byCategory, byPriority, recentWins, recentFailures };
}

// ── Keyword / Page Resolution ───────────────────────────────────────────

/**
 * Resolve affected keywords for a recommendation.
 * When affectedKeywords is empty (common for AI recs), extract from:
 *   1. recommendation.affectedKeywords (explicit)
 *   2. recommendation.keywordIntent keys
 *   3. recommendation.pageDetails — queries within page details
 *   4. recommendation.title / description — match against known GSC queries
 */
function resolveAffectedKeywords(recommendation, consolidatedData) {
  // Try explicit list first
  const explicit = recommendation.affectedKeywords || [];
  if (explicit.length > 0) {
    return explicit;
  }

  const found = new Set();

  // From keywordIntent map (e.g. { "buy shoes": "transactional", ... })
  if (recommendation.keywordIntent && typeof recommendation.keywordIntent === 'object') {
    for (const kw of Object.keys(recommendation.keywordIntent)) {
      found.add(kw.toLowerCase());
    }
  }

  // From pageDetails — some contain queries
  for (const pd of recommendation.pageDetails || []) {
    if (pd.query) {
      found.add(pd.query.toLowerCase());
    }
    if (pd.topQueries) {
      for (const q of pd.topQueries) {
        found.add((typeof q === 'string' ? q : q.query || '').toLowerCase());
      }
    }
  }

  // Match title/description tokens against actual GSC queries
  if (found.size === 0 && consolidatedData?.gsc?.queries?.length) {
    const titleWords = (recommendation.title || '')
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const gscQueries = consolidatedData.gsc.queries;
    for (const q of gscQueries) {
      const queryLower = (q.query || '').toLowerCase();
      for (const word of titleWords) {
        if (queryLower.includes(word)) {
          found.add(queryLower);
          break;
        }
      }
      if (found.size >= 10) {
        break;
      } // Cap to avoid over-matching
    }
  }

  return [...found];
}

/**
 * Resolve affected pages for a recommendation.
 * Extract from explicit list or pageDetails URLs.
 */
function resolveAffectedPages(recommendation) {
  const explicit = recommendation.affectedPages || [];
  if (explicit.length > 0) {
    return explicit;
  }

  const pages = new Set();
  for (const pd of recommendation.pageDetails || []) {
    if (pd.url) {
      pages.add(pd.url);
    }
    if (pd.page) {
      pages.add(pd.page);
    }
  }

  return [...pages];
}

// ── Schema Verification ────────────────────────────────────────────────

/**
 * Verify that schema markup was actually implemented on pages that had
 * schema-related actions completed. Compares expected types against
 * what the crawler actually found.
 *
 * @param {Object} consolidatedData - Latest crawl data with contentInsights per page
 * @param {Object} env - Worker env with KV_HISTORY binding
 * @param {string} [siteId] - Site identifier for KV key scoping
 * @returns {{ verified: number, missing: number, partial: number, results: Array }}
 */
export async function verifySchemaImplementation(consolidatedData, env, siteId) {
  const _sid = _normSite(siteId);
  const results = { verified: 0, missing: 0, partial: 0, results: [] };

  try {
    const list = await env.KV_HISTORY.list({ prefix: `baseline:${_sid}:`, limit: 100 });

    for (const key of list.keys) {
      const baseline = await env.KV_HISTORY.get(key.name, 'json');
      if (!baseline) {
        continue;
      }

      // Only check baselines for schema-related recommendations
      const isSchemaRec =
        baseline.category === 'schema' ||
        baseline.title?.toLowerCase().includes('schema') ||
        baseline.title?.toLowerCase().includes('rich snippet') ||
        baseline.title?.toLowerCase().includes('structured data');
      if (!isSchemaRec) {
        continue;
      }

      // Get the expected schema types from the baseline (if stored)
      const expectedTypes = baseline.expectedSchemaTypes || [];

      // Check each affected page
      for (const pageUrl of baseline.pages?.map((p) => p.url || p) || []) {
        const ci = findContentInsight(consolidatedData, pageUrl);
        if (!ci) {
          continue;
        }

        const el = ci.elements || ci.el || {};
        const foundTypes = (el.schemas || []).map((s) => s.type);

        if (!el.hasSchema || foundTypes.length === 0) {
          results.missing++;
          results.results.push({
            url: pageUrl,
            status: 'missing',
            expected: expectedTypes,
            found: [],
            message: 'Schema markup not yet detected on this page',
          });
        } else if (expectedTypes.length > 0) {
          const matched = expectedTypes.filter((t) =>
            foundTypes.some((f) => f.toLowerCase() === t.toLowerCase())
          );
          if (matched.length === expectedTypes.length) {
            results.verified++;
            results.results.push({
              url: pageUrl,
              status: 'verified',
              expected: expectedTypes,
              found: foundTypes,
              message: `All expected schema types confirmed: ${matched.join(', ')}`,
            });
          } else {
            results.partial++;
            const missingTypes = expectedTypes.filter((t) => !matched.includes(t));
            results.results.push({
              url: pageUrl,
              status: 'partial',
              expected: expectedTypes,
              found: foundTypes,
              missing: missingTypes,
              message: `Found ${foundTypes.join(', ')} but still missing: ${missingTypes.join(', ')}`,
            });
          }
        } else {
          // No expected types stored, but has schema → verified generically
          results.verified++;
          results.results.push({
            url: pageUrl,
            status: 'verified',
            expected: [],
            found: foundTypes,
            message: `Schema markup detected: ${foundTypes.join(', ')}`,
          });
        }
      }
    }
  } catch (err) {
    console.warn('[ImpactTracker] Schema verification failed:', err.message);
  }

  return results;
}

/**
 * Find a content insight for a URL in consolidated data.
 */
function findContentInsight(consolidatedData, url) {
  const insights = consolidatedData?.contentInsights || [];
  return insights.find((ci) => ci.url === url || ci.page === url);
}

// ── Utilities ───────────────────────────────────────────────────────────

function mean(arr) {
  if (!arr.length) {
    return 0;
  }
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

function round(v, decimals) {
  if (v == null || isNaN(v)) {
    return 0;
  }
  const factor = 10 ** decimals;
  return Math.round(v * factor) / factor;
}

function addDays(isoStr, days) {
  const d = new Date(isoStr);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}
