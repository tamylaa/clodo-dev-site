/**
 * API Routes - Handler for /api/* endpoints
 *
 * Contains action tracking, feedback/learning loop, analytics data,
 * and AI Engine API routes.
 */

import { createActionTracker } from '../../ai/action-tracker.mjs';
import { snapshotBeforeApply, executeRollback, listRollbacks } from '../../ai/auto-apply-rollback.mjs';
import { z } from 'zod';
import { TTL } from '../../config/ttl.mjs';
import { AI_LIMITS } from '../../config/api-constants.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';
import { getMessage } from '../../config/i18n-messages.mjs';
import { jsonResp as _sharedJsonResp } from '../../utils/api-envelope.mjs';
import { extractShopifyPlanContext } from '../../billing/shopify-plan-context.mjs';
import { SB_HEADERS } from '../../../shared/contracts.mjs';
import { createLogger, toStructuredConsole } from '../../platform/logger.mjs';

const log = toStructuredConsole(
  createLogger({ service: SERVICE_NAMES.API_ROUTES, logInTest: true })
);

// -- Request body schemas -------------------------------------------------
const ActionViewBody = z.object({ contact: z.string().default('unknown') }).passthrough();
const ActionActBody = z
  .object({ type: z.string().default('manual'), description: z.string().default('') })
  .passthrough();
const ActionCompleteBody = z
  .object({ notes: z.string().default(''), completedAt: z.string().optional() })
  .passthrough();
const ActionDismissBody = z.object({ reason: z.string().default('not_relevant') }).passthrough();
const ActionApplyBody = z
  .object({
    shopId: z.string().min(1),
    field: z.string().min(1),
    previousValue: z.any(),
    newValue: z.any(),
    metadata: z.record(z.any()).optional(),
  })
  .passthrough();
const FeedbackDismissBody = z.object({ checkInId: z.string().min(1) });
const FeedbackApplyBody = z.object({ checkInId: z.string().min(1), recommendation: z.any() });
const AIChatBody = z
  .object({ message: z.string().min(1, 'Message is required'), context: z.any().optional() })
  .passthrough();
const AIRewriteApproveBody = z
  .object({ rewriteId: z.string().min(1, 'rewriteId is required') })
  .passthrough();
const AIRewriteRejectBody = z
  .object({
    rewriteId: z.string().min(1, 'rewriteId is required'),
    feedback: z.string().optional(),
  })
  .passthrough();
const AISchemaBody = z.object({
  pages: z.array(z.any()).min(1, 'pages array required'),
  schemaTypes: z.any().optional(),
  enhance: z.boolean().default(true),
});
const ShopifyAnalyzeBody = z
  .object({
    shop: z.string().min(1),
    requestType: z.literal('shopify-seo-analysis'),
    products: z.array(z.any()).optional(),
    pages: z.array(z.any()).optional(),
  })
  .passthrough();

/** Safe JSON parse - returns null on invalid input */
async function safeJsonParse(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** Validate body with Zod schema - returns { data } or { error: Response } */
function validateBody(raw, schema, locale = 'en') {
  if (raw === null) {
    return { error: jsonResp({ error: getMessage('INVALID_JSON_BODY', {}, locale) }, 400) };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      error: jsonResp(
        {
          error: getMessage('INVALID_REQUEST', {}, locale),
          details: result.error.flatten().fieldErrors,
        },
        400
      ),
    };
  }
  return { data: result.data };
}

function buildBaselineMetricsFromConsolidated(consolidated = {}) {
  const summary = consolidated?.summary || {};
  const ctrRaw =
    summary.avgCTR != null
      ? Number(summary.avgCTR)
      : summary.avgCtr != null
        ? Number(summary.avgCtr)
        : 0;

  return {
    impressions: Number(summary.totalImpressions || 0),
    clicks: Number(summary.totalClicks || 0),
    ctr: Number.isFinite(ctrRaw) ? ctrRaw : 0,
    position: Number(summary.avgPosition || 0),
  };
}

function inferContractForAppliedField(field, baselineMetrics = {}, contractHint = null) {
  const safeField = String(field || '').toLowerCase();

  if (contractHint && typeof contractHint === 'object') {
    const hintKpi = String(contractHint.kpi || '').toLowerCase();
    const allowedKpis = new Set(['impressions', 'clicks', 'ctr', 'position']);
    const allowedWindows = new Set([7, 14, 28]);

    return {
      hypothesis:
        String(contractHint.hypothesis || '').trim() ||
        `Applying ${field} should improve ${hintKpi || 'ctr'} within the validation window`,
      kpi: allowedKpis.has(hintKpi) ? hintKpi : 'ctr',
      targetDelta: Number.isFinite(Number(contractHint.targetDelta))
        ? Number(contractHint.targetDelta)
        : 0.005,
      windowDays: allowedWindows.has(Number(contractHint.windowDays))
        ? Number(contractHint.windowDays)
        : 14,
      category: String(contractHint.category || 'general'),
      baselineMetrics,
    };
  }

  if (/schema|json-ld|structured/.test(safeField) && baselineMetrics.impressions > 0) {
    return {
      hypothesis: `Applying ${field} should increase search visibility impressions over 14 days`,
      kpi: 'impressions',
      targetDelta: 0.05,
      windowDays: 14,
      category: 'technical_seo',
      baselineMetrics,
    };
  }

  if (/title|description|meta|heading|copy|content/.test(safeField)) {
    return {
      hypothesis: `Applying ${field} should improve click-through rate over 14 days`,
      kpi: 'ctr',
      targetDelta: 0.005,
      windowDays: 14,
      category: 'content_optimization',
      baselineMetrics,
    };
  }

  if (/canonical|index|sitemap|link/.test(safeField) && baselineMetrics.position > 0) {
    return {
      hypothesis: `Applying ${field} should improve average ranking position over 14 days`,
      kpi: 'position',
      targetDelta: 0.5,
      windowDays: 14,
      category: 'technical_seo',
      baselineMetrics,
    };
  }

  return {
    hypothesis: `Applying ${field} should improve click-through rate over 14 days`,
    kpi: 'ctr',
    targetDelta: 0.003,
    windowDays: 14,
    category: 'general',
    baselineMetrics,
  };
}

function jsonResp(data, status = 200) {
  return _sharedJsonResp(data, status);
}

function resolveRequestLocale(request) {
  return request?.headers?.get('accept-language')?.split(',')?.[0]?.trim()?.slice(0, 2) || 'en';
}

/** Extract a plain string from an AI rewrite field that may be a nested object */
function rwStr(v) {
  if (v == null) {
    return '';
  }
  if (typeof v === 'string') {
    return v;
  }
  if (typeof v === 'object') {
    return (
      v.suggested ||
      v.rewrite ||
      v.new ||
      v.text ||
      v.value ||
      v.content ||
      v.title ||
      v.description ||
      ''
    );
  }
  return String(v);
}

/** Normalize rewrite entries so title/description are always strings */
export function normalizeRewrites(rewrites, pagesReference) {
  if (!Array.isArray(rewrites)) {
    return [];
  }

  // Create a map of original pages for fallback lookup
  const pagesMap = {};
  if (Array.isArray(pagesReference)) {
    pagesReference.forEach((p) => {
      pagesMap[p.url] = p;
    });
  }

  return rewrites.map((rw) => {
    // Try to get original data from rewrite itself, then fall back to pagesReference
    const originalPage = pagesMap[rw.url];

    return {
      ...rw,
      title: rwStr(rw.title),
      description: rwStr(rw.description),
      // Prioritize data that's already on the rewrite
      originalTitle:
        rwStr(rw.originalTitle) || (originalPage?.title ? rwStr(originalPage.title) : ''),
      currentTitle:
        rwStr(rw.currentTitle) || (originalPage?.title ? rwStr(originalPage.title) : ''),
      originalDescription:
        rwStr(rw.originalDescription) ||
        (originalPage?.description ? rwStr(originalPage.description) : ''),
      currentDescription:
        rwStr(rw.currentDescription) ||
        (originalPage?.description ? rwStr(originalPage.description) : ''),
      reasoning: rwStr(rw.reasoning),
    };
  });
}

/**
 * Normalize predictions: convert the object-keyed format
 * { clicks: { forecast: [...], confidence }, impressions: { ... } }
 * into the flat array format the client expects:
 * [{ metric: 'clicks', currentValue, predictedValue, changePercent, confidence }]
 * If already an array, return as-is.
 */
function normalizePredictions(predictions) {
  if (!predictions) {
    return null;
  }
  if (Array.isArray(predictions)) {
    return predictions;
  }
  if (typeof predictions !== 'object') {
    return null;
  }

  // Metrics where lower values are better (position)
  const lowerIsBetter = new Set(['position']);
  // Metrics that are ratios (0-1 scale) - display as percentages
  const isRatioMetric = new Set(['ctr']);

  // Convert object-keyed predictions to array
  const arr = [];
  for (const [metric, data] of Object.entries(predictions)) {
    if (!data || typeof data !== 'object') {
      continue;
    }
    const forecast = data.forecast || [];
    if (forecast.length === 0) {
      continue;
    }

    const first = forecast[0];
    const last = forecast[forecast.length - 1];
    const rawCurrent = first.value ?? 0;
    const rawPredicted = last.value ?? 0;

    let currentValue,
      predictedValue,
      displaySuffix = '';
    if (isRatioMetric.has(metric)) {
      // CTR: convert ratio (0.024) - display value (2.4), suffix %
      currentValue = Number((rawCurrent * 100).toFixed(2));
      predictedValue = Number((rawPredicted * 100).toFixed(2));
      displaySuffix = '%';
    } else if (lowerIsBetter.has(metric)) {
      // Position: 1 decimal, no rounding to integer
      currentValue = Number(rawCurrent.toFixed(1));
      predictedValue = Number(rawPredicted.toFixed(1));
    } else {
      currentValue = Math.round(rawCurrent);
      predictedValue = Math.round(rawPredicted);
    }

    const changePercent =
      currentValue > 0
        ? ((predictedValue - currentValue) / currentValue) * 100
        : predictedValue > 0
          ? 100
          : 0;

    // For position, invert the sentiment: going up is bad
    const invertedForPosition = lowerIsBetter.has(metric);

    arr.push({
      metric: metric.charAt(0).toUpperCase() + metric.slice(1),
      keyword: metric,
      currentValue,
      predictedValue,
      changePercent,
      displaySuffix,
      invertSentiment: invertedForPosition,
      confidence: data.confidence || 0,
      reasoning: `${data.trendStrength || 'stable'} trend over analysis period`,
    });
  }
  return arr.length > 0 ? arr : null;
}

/**
 * Process AI chat responses to ensure conversational format and remove passive endings
 */
function processAIResponse(response, context = {}) {
  if (!response || typeof response !== 'string') {
    return response;
  }

  let processed = response.trim();

  // Remove enthusiastic phrases like "Great question!" or "Excellent point!"
  const enthusiasticPatterns = [/Great question[!.]?/gi, /excellent/gi, /Good /gi];

  enthusiasticPatterns.forEach((pattern) => {
    processed = processed.replace(pattern, '');
  });

  // Convert bullet points to prose (basic conversion)
  processed = processed.replace(/^\s*[-*\u2022]\s+/gm, '');
  processed = processed.replace(/\n\s*[-*\u2022]\s+/g, ' ');

  // Format task references: "→ See task: [task name]"
  const recommendations = context.recommendations || [];
  recommendations.forEach((rec) => {
    const taskTitle = rec.title || '';
    if (taskTitle) {
      // Replace task title with formatted reference
      const escapedTitle = taskTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const taskPattern = new RegExp(`\\b${escapedTitle}\\b`, 'gi');
      processed = processed.replace(taskPattern, `→ See task: ${taskTitle}`);
    }
  });

  // Limit to max 3 short paragraphs
  const paragraphs = processed.split('\n\n').filter((p) => p.trim().length > 0);
  if (paragraphs.length > 3) {
    processed = paragraphs.slice(0, 3).join('\n\n');
  }

  // Remove passive endings like "Would you like me to..." or "Let me know if..."
  const passivePatterns = [
    /\s+Would you like me to[^?]*\?/gi,
    /\s+Let me know if[^.]*\./gi,
    /\s+Do you want me to[^?]*\?/gi,
    /\s+Should I[^?]*\?/gi,
    /\s+Is there anything else[^?]*\?/gi,
    /\s+Would you like to[^?]*\?/gi,
    /\s+Please let me know[^.]*\./gi,
    /\s+Feel free to ask[^.]*\./gi,
  ];

  passivePatterns.forEach((pattern) => {
    processed = processed.replace(pattern, '');
  });

  // Clean up extra whitespace and punctuation
  processed = processed.replace(/\s+/g, ' ').trim();
  processed = processed.replace(/([.!?])\s*([.!?]+)/g, '$1'); // Remove duplicate punctuation
  processed = processed.replace(/\s+([.!?])/g, '$1'); // Remove space before punctuation
  processed = processed.replace(/!(?=\s|$)/g, '.'); // Convert sentence-ending ! to . (preserves !important etc.)

  // Ensure the response ends with a direct recommendation or specific question
  const lastChar = processed[processed.length - 1];
  if (!lastChar || !['.', '!', '?'].includes(lastChar)) {
    processed += '.';
  }

  return processed.trim();
}

// Export for testing
export { processAIResponse };

/**
 * Handle action tracking API routes
 */
export async function handleActionRoutes(request, env, tenant = null) {
  const locale = resolveRequestLocale(request);
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname;
  const _kvGet = tenant ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);

  try {
    const actionTracker = createActionTracker(env);

    // GET /api/actions/recommendations - List active recommendations
    if (method === 'GET' && path === '/api/actions/recommendations') {
      const recommendations = await actionTracker.getActiveRecommendations();
      return new Response(JSON.stringify({ success: true, recommendations }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET/POST /api/actions/auto-fixes - Generate deterministic fix payloads from actionable insights
    if ((method === 'GET' || method === 'POST') && path === '/api/actions/auto-fixes') {
      let insights = null;

      if (method === 'POST') {
        const raw = await safeJsonParse(request);
        if (Array.isArray(raw?.insights)) {
          insights = raw.insights;
        }
      }

      if (!Array.isArray(insights)) {
        const latestInsights = await _kvGet('latest-insights-engine', 'json');
        insights = Array.isArray(latestInsights?.agentActionable)
          ? latestInsights.agentActionable
          : Array.isArray(latestInsights?.insights)
            ? latestInsights.insights.filter((i) => i?.agentAction)
            : [];
      }

      const { generateAllAutoFixes } = await import('../../insights/auto-fix-generator.mjs');
      const fixes = generateAllAutoFixes(insights, {
        siteUrl: tenant?.getSiteUrl?.() || null,
      });

      return new Response(JSON.stringify({ success: true, count: fixes.length, fixes }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /api/actions/view/:id - Mark recommendation as viewed
    if (method === 'POST' && path.startsWith('/api/actions/view/')) {
      const recId = path.split('/api/actions/view/')[1];
      const raw = await safeJsonParse(request);
      const body = ActionViewBody.safeParse(raw ?? {}).data ?? { contact: 'unknown' };
      await actionTracker.trackRecommendationViewed(recId, body.contact);
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /api/actions/act/:id - Mark as actioned
    if (method === 'POST' && path.startsWith('/api/actions/act/')) {
      const recId = path.split('/api/actions/act/')[1];
      const raw = await safeJsonParse(request);
      const { data: body, error } = validateBody(raw ?? {}, ActionActBody, locale);
      if (error) {
        return error;
      }
      const actionData = { type: body.type, description: body.description };
      await actionTracker.trackActionTaken(recId, actionData);
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /api/actions/complete/:id - Mark as completed
    if (method === 'POST' && path.startsWith('/api/actions/complete/')) {
      const recId = path.split('/api/actions/complete/')[1];
      const raw = await safeJsonParse(request);
      const { data: body, error } = validateBody(raw ?? {}, ActionCompleteBody, locale);
      if (error) {
        return error;
      }
      await actionTracker.markActionCompleted(recId, body.notes || '', body.completedAt);

      // Phase 5: capture granular baseline for impact attribution
      try {
        const { captureGranularBaseline } = await import('../../feedback/impact-tracker.mjs');
        const consolidatedData = (await _kvGet('latest-consolidated', 'json')) || {};
        const rec = { id: recId, ...body };
        const _siteId =
          tenant
            ?.getSiteUrl?.()
            ?.replace(/^(sc-domain:|https?:\/\/)/, '')
            .replace(/\/$/, '') || 'default';
        await captureGranularBaseline(rec, consolidatedData, env, _siteId);
      } catch (err) {
        log.warn('[Phase 5] Granular baseline capture failed (non-critical):', err);
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /api/actions/dismiss/:id - Dismiss a recommendation
    if (method === 'POST' && path.startsWith('/api/actions/dismiss/')) {
      const recId = path.split('/api/actions/dismiss/')[1];
      const raw = await safeJsonParse(request);
      const body = ActionDismissBody.safeParse(raw ?? {}).data ?? { reason: 'not_relevant' };
      await actionTracker.updateRecommendationStatus(recId, {
        status: 'dismissed',
        dismissedAt: new Date().toISOString(),
        reason: body.reason || 'not_relevant',
      });
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /api/actions/apply/:id - Auto-apply a recommendation with rollback snapshot
    if (method === 'POST' && path.startsWith('/api/actions/apply/')) {
      const recId = path.split('/api/actions/apply/')[1];
      const raw = await safeJsonParse(request);
      const { data: body, error } = validateBody(raw ?? {}, ActionApplyBody, locale);
      if (error) {
        return error;
      }
      let contract = null;
      const rollbackId = await snapshotBeforeApply(env.KV_ANALYTICS, {
        recommendationId: recId,
        shopId: body.shopId,
        field: body.field,
        previousValue: body.previousValue,
        newValue: body.newValue,
        metadata: body.metadata,
      });
      await actionTracker.trackActionTaken(recId, {
        type: 'auto_apply',
        description: `Auto-applied: ${body.field}`,
      });

      // Mark auto-apply as completed so site owners get an immediate
      // done state, then schedule measurable verification via a contract.
      if (typeof actionTracker.trackActionCompleted === 'function') {
        await actionTracker.trackActionCompleted(recId, {
          notes: `Auto-applied: ${body.field}`,
          source: 'auto_apply',
          rollbackId,
        });
      }

      if (typeof actionTracker.attachContract === 'function') {
        try {
          const consolidated =
            (await _kvGet('latest-consolidated', 'json')) ||
            (await env.KV_HISTORY?.get('consolidated:latest', 'json')) ||
            null;
          const baselineMetrics = buildBaselineMetricsFromConsolidated(consolidated || {});
          const contractDef = inferContractForAppliedField(
            body.field,
            baselineMetrics,
            body.metadata?.contract
          );
          const scope = body.metadata?.siteId || body.shopId || 'default-site';
          contract = await actionTracker.attachContract(recId, contractDef, scope);
        } catch (contractErr) {
          log.warn('[ActionRoutes] Contract scheduling failed (non-critical):', contractErr);
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          rollbackId,
          verificationScheduled: Boolean(contract),
          contract: contract
            ? {
              id: contract.id,
              kpi: contract.kpi,
              targetDelta: contract.targetDelta,
              windowDays: contract.windowDays,
              dueAt: contract.validationDueAt,
            }
            : null,
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // POST /api/actions/rollback/:rollbackId - Execute a rollback
    if (method === 'POST' && path.startsWith('/api/actions/rollback/')) {
      const rollbackId = path.split('/api/actions/rollback/')[1];
      const result = await executeRollback(env.KV_ANALYTICS, rollbackId, async () => {
        // Consumer of this endpoint is responsible for re-applying the
        // previous value through their own write path. The WAL marks
        // the snapshot as rolled back for audit purposes.
      });
      return new Response(JSON.stringify({ success: result.success, ...result }), {
        status: result.success ? 200 : 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /api/actions/rollbacks/:shopId - List rollback snapshots
    if (method === 'GET' && path.startsWith('/api/actions/rollbacks/')) {
      const shopId = path.split('/api/actions/rollbacks/')[1];
      const limit = parseInt(url.searchParams.get('limit')) || 20;
      const snapshots = await listRollbacks(env.KV_ANALYTICS, shopId, { limit });
      return new Response(JSON.stringify({ success: true, snapshots }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /api/actions/impact - Get impact statistics
    if (method === 'GET' && path === '/api/actions/impact') {
      const category = url.searchParams.get('category');
      const days = parseInt(url.searchParams.get('days')) || 30;
      const stats = await actionTracker.getImpactStatistics(category, days);
      return new Response(JSON.stringify({ success: true, stats }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ error: getMessage('ACTION_ROUTE_NOT_FOUND', {}, locale) }),
      {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    log.error('Action route error:', error);
    return new Response(
      JSON.stringify({ error: getMessage('INTERNAL_SERVER_ERROR', {}, locale) }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

/**
 * Handle feedback & learning loop API routes (Phase 5)
 */
export async function handleFeedbackRoutes(request, env, tenant = null) {
  const locale = resolveRequestLocale(request);
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname;
  const _kvGet = tenant ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);
  const _kvPut = tenant
    ? (k, v, o) => tenant.kvPut(k, v, o)
    : (k, v, o) => env.KV_ANALYTICS.put(k, v, o);

  try {
    // GET /api/feedback/effectiveness - Impact attribution summary
    if (method === 'GET' && path === '/api/feedback/effectiveness') {
      const { getEffectivenessSummary } = await import('../../feedback/impact-tracker.mjs');
      const days = parseInt(url.searchParams.get('days')) || 90;
      const limit = parseInt(url.searchParams.get('limit')) || 50;
      const summary = await getEffectivenessSummary(env, { days, limit });
      return new Response(JSON.stringify({ success: true, summary }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /api/feedback/impact/:id - Impact data for a single recommendation
    if (method === 'GET' && path.startsWith('/api/feedback/impact/')) {
      const recId = path.split('/api/feedback/impact/')[1];
      const { getRecommendationImpact } = await import('../../feedback/impact-tracker.mjs');
      const _siteId =
        tenant
          ?.getSiteUrl?.()
          ?.replace(/^(sc-domain:|https?:\/\/)/, '')
          .replace(/\/$/, '') || 'default';
      const impact = await getRecommendationImpact(recId, env, _siteId);
      return new Response(JSON.stringify({ success: true, impact }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /api/feedback/quality - Quality scores & lifecycle metrics
    if (method === 'GET' && path === '/api/feedback/quality') {
      const { computeQualityScores } = await import('../../feedback/quality-scorer.mjs');
      const days = parseInt(url.searchParams.get('days')) || 90;
      const scores = await computeQualityScores(env, { days });
      return new Response(JSON.stringify({ success: true, scores }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET /api/feedback/anomalies - Latest detected anomalies
    if (method === 'GET' && path === '/api/feedback/anomalies') {
      const anomalies = await _kvGet('latest-anomalies', 'json');
      return new Response(
        JSON.stringify({
          success: true,
          anomalies: anomalies || { anomalies: [], stats: { total: 0 } },
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // GET /api/feedback/learning-memory - Current AI learning memory
    if (method === 'GET' && path === '/api/feedback/learning-memory') {
      const { loadLearningMemory } = await import('../../feedback/quality-scorer.mjs');
      const memory = await loadLearningMemory(env);
      return new Response(
        JSON.stringify({
          success: true,
          learningMemory: memory || null,
          hasMemory: Boolean(memory),
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // POST /api/feedback/dismiss-checkin - Dismiss an impact check-in notification
    if (method === 'POST' && path === '/api/feedback/dismiss-checkin') {
      const raw = await safeJsonParse(request);
      const { data, error } = validateBody(raw, FeedbackDismissBody, locale);
      if (error) {
        return error;
      }
      const { checkInId } = data;

      // Store dismissal in KV to prevent re-showing
      const _siteId =
        tenant
          ?.getSiteUrl?.()
          ?.replace(/^(sc-domain:|https?:\/\/)/, '')
          .replace(/\/$/, '') || 'default';
      const dismissedKey = `dismissed-checkins:${_siteId}:${checkInId}`;
      await _kvPut(dismissedKey, 'true', { expirationTtl: TTL.DISMISSED_ITEMS });

      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // POST /api/feedback/apply-to-similar - Apply check-in insights to similar tasks
    if (method === 'POST' && path === '/api/feedback/apply-to-similar') {
      const raw = await safeJsonParse(request);
      const { data, error } = validateBody(raw, FeedbackApplyBody, locale);
      if (error) {
        return error;
      }
      const { checkInId, recommendation } = data;

      // Store the learning for future priority scoring
      const _siteId2 =
        tenant
          ?.getSiteUrl?.()
          ?.replace(/^(sc-domain:|https?:\/\/)/, '')
          .replace(/\/$/, '') || 'default';
      const learningKey = `checkin-learning:${_siteId2}:${checkInId}`;
      await _kvPut(
        learningKey,
        JSON.stringify({
          checkInId,
          recommendation,
          appliedAt: new Date().toISOString(),
          type: 'apply-to-similar',
        })
      );

      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ error: getMessage('FEEDBACK_ROUTE_NOT_FOUND', {}, locale) }),
      {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    log.error('Feedback route error:', error);
    return new Response(
      JSON.stringify({ error: getMessage('INTERNAL_SERVER_ERROR', {}, locale) }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

/**
 * Handle analytics data API - serves chart-ready data for visualizations
 */
export async function handleAnalyticsAPI(request, env, tenant = null) {
  const locale = resolveRequestLocale(request);
  const url = new URL(request.url);
  const path = url.pathname;

  try {
    // GET /api/analytics/overview - all chart data in one call
    if (request.method === 'GET' && path === '/api/analytics/overview') {
      const data = await loadLatestAnalyticsData(env, tenant);
      return new Response(
        JSON.stringify({
          success: true,
          data,
          generatedAt: new Date().toISOString(),
        }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': `public, max-age=${TTL.CACHE_SHORT}`, // 5min cache
          },
        }
      );
    }

    // GET /api/analytics-consolidated - consolidated dashboard data
    if (request.method === 'GET' && path === '/api/analytics-consolidated') {
      log.log('[Analytics API] Handling /api/analytics-consolidated');
      const data = await loadLatestAnalyticsData(env, tenant);
      return new Response(JSON.stringify(data), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${TTL.RATE_LIMIT_WINDOW}`, // 1 hour cache
        },
      });
    }

    // GET /api/analytics-consolidated/detail?family=<family>&limit=<n>
    // On-demand detail expansion for heavy payload families.
    if (request.method === 'GET' && path === '/api/analytics-consolidated/detail') {
      const family = String(url.searchParams.get('family') || 'recommendations').toLowerCase();
      const requestedLimit = Number(url.searchParams.get('limit') || 50);
      const limit = Math.max(1, Math.min(200, Number.isFinite(requestedLimit) ? requestedLimit : 50));

      const data = await loadLatestAnalyticsData(env, tenant);
      let detail = null;

      if (family === 'recommendations') {
        detail = Array.isArray(data?.aiResult?.recommendations)
          ? data.aiResult.recommendations
          : [];
      } else if (family === 'pages') {
        detail = Array.isArray(data?.contentAudit?.pages)
          ? data.contentAudit.pages
          : Array.isArray(data?.consolidatedData?.pages)
            ? data.consolidatedData.pages
            : [];
      } else if (family === 'opportunities') {
        if (Array.isArray(data?.opportunities)) {
          detail = data.opportunities;
        } else if (Array.isArray(data?.opportunities?.pages)) {
          detail = data.opportunities.pages;
        } else {
          detail = [];
        }
      } else if (family === 'anomalies') {
        detail = Array.isArray(data?.anomalies?.anomalies) ? data.anomalies.anomalies : [];
      } else if (family === 'consolidated') {
        detail = data?.consolidatedData || null;
      } else {
        return jsonResp(
          {
            success: false,
            error: getMessage('INVALID_REQUEST', {}, locale),
            supportedFamilies: ['recommendations', 'pages', 'opportunities', 'anomalies', 'consolidated'],
          },
          400
        );
      }

      if (Array.isArray(detail)) {
        return jsonResp({
          success: true,
          family,
          total: detail.length,
          items: detail.slice(0, limit),
          limit,
        });
      }

      return jsonResp({
        success: true,
        family,
        item: detail,
      });
    }

    // POST /api/analytics/analyze - Shopify SEO analysis via service binding
    // Accepts: { shop, products, pages, requestType: 'shopify-seo-analysis' }
    // Returns: { recommendations, insights, timestamp, ... }
    if (request.method === 'POST' && path === '/api/analytics/analyze') {
      return await handleShopifyAnalyze(request, env);
    }

    // GET /api/analytics/templates - Predictive templates for a shop
    // Expects X-Shop header
    if (request.method === 'GET' && path === '/api/analytics/templates') {
      return await handleShopifyTemplates(request, env);
    }

    return new Response(
      JSON.stringify({ error: getMessage('ANALYTICS_ROUTE_NOT_FOUND', {}, locale) }),
      {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    log.error('[Analytics API] Error:', error);
    return new Response(
      JSON.stringify({ error: getMessage('INTERNAL_SERVER_ERROR', {}, locale) }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

/* --- Shopify SEO Analysis (service binding endpoint) ------- */

/**
 * Analyze Shopify product/page data and generate SEO recommendations.
 * Called by shopify-seo-app worker via ANALYTICS_ENGINE service binding.
 *
 * Converts Shopify product/page format into the consolidatedData structure
 * the recommendation engine expects, then runs AI analysis.
 */
async function handleShopifyAnalyze(request, env) {
  const locale = resolveRequestLocale(request);
  const json = 'application/json';
  const headers = { 'Content-Type': json };

  const raw = await safeJsonParse(request);
  const { data: body, error } = validateBody(raw, ShopifyAnalyzeBody, locale);
  if (error) {
    return error;
  }

  const { shop, products, pages, requestType, planId: bodyPlanId } = body;

  // -- Extract Shopify plan context from headers (primary) or body (fallback) --
  const planCtx = extractShopifyPlanContext(request);
  const effectivePlan = planCtx?.planId || bodyPlanId || 'starter';
  const planLimits =
    planCtx?.limits ||
    (await import('../../billing/shopify-plan-context.mjs')).SHOPIFY_PLAN_LIMITS[effectivePlan] ||
    (await import('../../billing/shopify-plan-context.mjs')).SHOPIFY_PLAN_LIMITS.starter;

  log.log(
    `[Analytics API] Shopify SEO analysis for ${shop} [plan=${effectivePlan}]: ${(products || []).length} products, ${(pages || []).length} pages`
  );

  // -- Convert Shopify data into contentAudit-style format --
  const productPages = (products || []).map((p) => ({
    url: `https://${shop}/products/${p.handle}`,
    elements: {
      title: p.metafields_global_title_tag || p.title || '',
      titleLength: (p.metafields_global_title_tag || p.title || '').length,
      metaDescription: p.metafields_global_description_tag || '',
      h1s: [p.title || ''],
      wordCount: p.body_html ? p.body_html.replace(/<[^>]+>/g, '').split(/\s+/).length : 0,
      totalImages: (p.images || []).length,
      imagesWithoutAlt: (p.images || []).filter((i) => !i.alt).length,
      hasSchema: false,
      internalLinks: 0,
      externalLinks: 0,
    },
    issues: buildProductIssues(p, locale),
  }));

  const cmsPages = (pages || []).map((pg) => ({
    url: `https://${shop}/pages/${pg.handle}`,
    elements: {
      title: pg.title || '',
      titleLength: (pg.title || '').length,
      metaDescription: pg.metafield?.description_tag || '',
      h1s: [pg.title || ''],
      wordCount: pg.body_html ? pg.body_html.replace(/<[^>]+>/g, '').split(/\s+/).length : 0,
      totalImages: 0,
      imagesWithoutAlt: 0,
      hasSchema: false,
      internalLinks: 0,
      externalLinks: 0,
    },
    issues: [],
  }));

  const allPages = [...productPages, ...cmsPages];
  const missingTitle = allPages.filter(
    (p) => !p.elements.title || p.elements.titleLength < 10
  ).length;
  const missingDesc = allPages.filter(
    (p) => !p.elements.metaDescription || p.elements.metaDescription.length < 50
  ).length;
  const thinContent = allPages.filter((p) => p.elements.wordCount < 300).length;

  // -- Build consolidatedData for the recommendation engine --
  const consolidatedData = {
    summary: {
      totalPages: allPages.length,
      totalProducts: (products || []).length,
    },
    gsc: { queries: [] },
    cloudflare: {},
    contentAudit: {
      successfulPages: allPages.length,
      pages: allPages.slice(0, planLimits.analysisProducts),
      summary: {
        pagesWithMissingTitle: missingTitle,
        pagesWithMissingDescription: missingDesc,
        pagesWithMissingH1: allPages.filter((p) => !p.elements.h1s?.[0]).length,
        pagesWithNoSchema: allPages.length,
        pagesWithThinContent: thinContent,
        avgWordCount:
          allPages.length > 0
            ? Math.round(allPages.reduce((s, p) => s + p.elements.wordCount, 0) / allPages.length)
            : 0,
        totalIssues: allPages.reduce((s, p) => s + p.issues.length, 0),
        criticalIssues: allPages.reduce(
          (s, p) => s + p.issues.filter((i) => i.severity === 'critical').length,
          0
        ),
        warningIssues: allPages.reduce(
          (s, p) => s + p.issues.filter((i) => i.severity === 'warning').length,
          0
        ),
      },
    },
  };

  // -- Call the recommendation engine --
  try {
    const { generateRecommendations, createTrackedRecommendations } =
      await import('../../ai/recommendation-engine-v2.mjs');
    const result = await generateRecommendations(consolidatedData, env);
    const tracked = createTrackedRecommendations(result.recommendations || [], consolidatedData);

    return new Response(
      JSON.stringify({
        recommendations: tracked,
        insights: result.insights || [],
        provider: result.provider,
        model: result.model,
        timestamp: new Date().toISOString(),
        shop,
        plan: effectivePlan,
        pagesAnalyzed: Math.min(allPages.length, planLimits.analysisProducts),
        summary: consolidatedData.contentAudit.summary,
      }),
      { headers }
    );
  } catch (aiError) {
    log.error(`[Analytics API] AI analysis failed for ${shop}:`, aiError.message);

    // Useful fallback with local-only analysis
    return new Response(
      JSON.stringify({
        recommendations: [],
        insights: [],
        provider: 'local-fallback',
        timestamp: new Date().toISOString(),
        shop,
        summary: consolidatedData.contentAudit.summary,
        error: getMessage('AI_ANALYSIS_TEMP_UNAVAILABLE', {}, locale),
      }),
      { headers }
    );
  }
}

/** Build issue list for a Shopify product */
function buildProductIssues(product, locale = 'en') {
  const issues = [];
  const title = product.metafields_global_title_tag || product.title || '';
  const desc = product.metafields_global_description_tag || '';

  if (!title || title.length < 10) {
    issues.push({
      severity: 'critical',
      message: getMessage('SEO_TITLE_MISSING_TOO_SHORT', {}, locale),
    });
  } else if (title.length > 60) {
    issues.push({
      severity: 'warning',
      message: getMessage('SEO_TITLE_TOO_LONG', { length: title.length }, locale),
    });
  }

  if (!desc || desc.length < 50) {
    issues.push({
      severity: 'critical',
      message: getMessage('META_DESCRIPTION_MISSING_TOO_SHORT', {}, locale),
    });
  } else if (desc.length > 160) {
    issues.push({
      severity: 'warning',
      message: getMessage('META_DESCRIPTION_TOO_LONG', { length: desc.length }, locale),
    });
  }

  const images = product.images || [];
  const missingAlt = images.filter((i) => !i.alt).length;
  if (missingAlt > 0) {
    issues.push({
      severity: 'warning',
      message: getMessage('IMAGES_MISSING_ALT_TEXT', { count: missingAlt }, locale),
    });
  }
  if (images.length === 0) {
    issues.push({ severity: 'warning', message: getMessage('NO_PRODUCT_IMAGES', {}, locale) });
  }

  const bodyText = product.body_html ? product.body_html.replace(/<[^>]+>/g, '') : '';
  if (bodyText.split(/\s+/).length < 100) {
    issues.push({
      severity: 'warning',
      message: getMessage('THIN_PRODUCT_DESCRIPTION', {}, locale),
    });
  }

  return issues;
}

/* --- Shopify Predictive Templates (service binding endpoint) - */

/**
 * Generate or return cached predictive templates for a Shopify shop.
 * Called by shopify-seo-app worker via ANALYTICS_ENGINE service binding.
 */
async function handleShopifyTemplates(request, env) {
  const locale = resolveRequestLocale(request);
  const json = 'application/json';
  const headers = { 'Content-Type': json };
  const shop = request.headers.get(SB_HEADERS.SHOP_DOMAIN) || request.headers.get('X-Shop');

  if (!shop) {
    return new Response(
      JSON.stringify({ error: getMessage('X_SHOP_HEADER_REQUIRED', {}, locale) }),
      { status: 400, headers }
    );
  }

  // Check KV for cached templates
  const cacheKey = `shopify-templates:${shop}`;
  const cached = await env.KV_CACHE?.get(cacheKey);
  if (cached) {
    return new Response(cached, { headers });
  }

  // Generate baseline templates from product SEO best practices
  const templates = [
    {
      id: `tmpl-product-seo-${Date.now()}`,
      name: 'Product SEO Optimization',
      entityType: 'product',
      checklist: [
        {
          field: 'title',
          rule: 'length',
          min: 30,
          max: 60,
          label: 'SEO title is 30-60 characters',
        },
        {
          field: 'description',
          rule: 'length',
          min: 120,
          max: 160,
          label: 'Meta description is 120-160 characters',
        },
        { field: 'images', rule: 'hasAltText', label: 'All images have descriptive alt text' },
        { field: 'body', rule: 'minWords', min: 200, label: 'Product description has 200+ words' },
        { field: 'title', rule: 'containsKeyword', label: 'Title includes primary keyword' },
      ],
      createdAt: new Date().toISOString(),
    },
    {
      id: `tmpl-page-seo-${Date.now()}`,
      name: 'Page SEO Optimization',
      entityType: 'page',
      checklist: [
        {
          field: 'title',
          rule: 'length',
          min: 30,
          max: 60,
          label: 'Page title is 30-60 characters',
        },
        {
          field: 'description',
          rule: 'length',
          min: 120,
          max: 160,
          label: 'Meta description is 120-160 characters',
        },
        { field: 'body', rule: 'minWords', min: 500, label: 'Page content has 500+ words' },
        { field: 'headings', rule: 'hasH1', label: 'Page has exactly one H1 heading' },
        { field: 'links', rule: 'hasInternal', min: 3, label: 'Page has 3+ internal links' },
      ],
      createdAt: new Date().toISOString(),
    },
  ];

  const result = {
    templates,
    stats: { ready: true, totalRecords: templates.length, minimumRequired: 5 },
  };

  // Cache for 1 hour
  if (env.KV_CACHE) {
    await env.KV_CACHE.put(cacheKey, JSON.stringify(result), {
      expirationTtl: TTL.RATE_LIMIT_WINDOW,
    });
  }

  return new Response(JSON.stringify(result), { headers });
}

/**
 * Load latest consolidated + intelligence + AI data from KV storage.
 * Used by both the analytics API and the dashboard visualization.
 */
export async function loadLatestAnalyticsData(env, tenant = null) {
  // Scoped KV helpers - route through tenant context when available
  const _kvGet = tenant ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);
  const _histGet = tenant ? (k, t) => tenant.historyGet(k, t) : (k, t) => env.KV_HISTORY.get(k, t);
  const _histList = tenant ? (o) => tenant.historyList(o) : (o) => env.KV_HISTORY.list(o);

  const result = {
    consolidatedData: null,
    opportunities: null,
    trends: null,
    clusters: null,
    aiResult: null,
    recommendationBatches: [],
    contentAudit: null,
    contentRewrites: null,
    intentAnalysis: null,
    serpAnalysis: null,
    indexingResults: null,
    anomalyResults: null,
    aiEngineStatus: null,
    impactData: null,
    predictions: null,
    pageSpeed: null,
    backlinks: null,
    contentBriefs: null,
    ownershipTrendline: null,
  };

  // Resilient KV reader - isolates parse errors per-key so one bad value
  // doesn't prevent loading the rest of the data.
  async function safeKvGet(key, type) {
    try {
      return await _kvGet(key, type);
    } catch (err) {
      log.error(`[Analytics API] KV parse error for "${key}":`, err.message);
      return null;
    }
  }

  try {
    result.consolidatedData = await safeKvGet('latest-consolidated', 'json');
    result.opportunities = await safeKvGet('latest-opportunities', 'json');
    result.trends = await safeKvGet('latest-trends', 'json');
    result.clusters = await safeKvGet('latest-clusters', 'json');
    result.aiResult = await safeKvGet('latest-ai-result', 'json');
    result.contentAudit = await safeKvGet('latest-content-audit', 'json');
    const rawRewrites = await safeKvGet('latest-content-rewrites', 'json');
    if (rawRewrites) {
      result.contentRewrites = {
        ...rawRewrites,
        rewrites: normalizeRewrites(
          rawRewrites.rewrites ||
          rawRewrites.pages ||
          (Array.isArray(rawRewrites) ? rawRewrites : [])
        ),
      };
    }

    // Phase 17: Competitive intelligence data
    result.intentAnalysis = await safeKvGet('latest-intent-analysis', 'json');
    result.serpAnalysis = await safeKvGet('latest-serp-analysis', 'json');
    result.indexingResults = await safeKvGet('latest-indexing', 'json');
    result.anomalyResults = await safeKvGet('latest-anomalies', 'json');
    result.predictions = await safeKvGet('latest-predictions', 'json');

    // New intelligence modules: CWV, backlinks, content briefs
    result.pageSpeed = await safeKvGet('latest-pagespeed', 'json');
    result.backlinks = await safeKvGet('latest-backlinks', 'json');
    result.backlinkTrends = await safeKvGet('backlink-trends', 'json');
    result.contentBriefs = await safeKvGet('latest-content-briefs', 'json');

    // Insights engine results (written by scheduled handler)
    result.insightsEngine = await safeKvGet('latest-insights-engine', 'json');

    // Ownership trendline rollups are stored in R2, keyed by tenant/site id.
    if (tenant?.siteId && env.R2_ANALYTICS) {
      try {
        const { loadOwnershipRollupsFromR2 } =
          await import('../../insights/answer-surface-trendline.mjs');
        result.ownershipTrendline = await loadOwnershipRollupsFromR2(env.R2_ANALYTICS, {
          tenantId: tenant.siteId,
          siteId: tenant.siteId,
        });
      } catch (err) {
        log.warn('[Analytics API] Ownership trendline load failed (non-critical):', err.message);
      }
    }

    // Weekly mission state (cross-device sync)
    try {
      const now = new Date();
      const day = now.getUTCDay();
      const monday = new Date(now);
      monday.setUTCDate(now.getUTCDate() - ((day + 6) % 7));
      const weekKey = 'wm-week-' + monday.toISOString().slice(0, 10);
      result.weeklyMissionState = (await _histGet('weekly-mission:' + weekKey, 'json')) || null;
    } catch {
      result.weeklyMissionState = null;
    }

    // AI Engine status
    try {
      const { createAiEngineClient } = await import('../../ai/ai-engine-client.mjs');
      const aiEngine = createAiEngineClient(env);
      if (aiEngine.enabled) {
        const available = await aiEngine.isAvailable();
        const capabilities = available ? await aiEngine.getCapabilities() : null;
        result.aiEngineStatus = {
          enabled: true,
          available,
          connectionMethod: env.AI_ENGINE ? 'service-binding' : 'http',
          capabilities: capabilities?.capabilities || [],
          providers: capabilities?.providers || {},
        };
      } else {
        result.aiEngineStatus = { enabled: false, available: false };
      }
    } catch {
      result.aiEngineStatus = { enabled: false, available: false };
    }

    try {
      const list = await _histList({ prefix: 'recommendations:', limit: 20 });
      for (const key of list.keys) {
        try {
          const batch = await _histGet(key.name, 'json');
          if (batch) {
            result.recommendationBatches.push(batch);
          }
        } catch (err) {
          log.warn(
            `[Analytics API] Recommendation batch read failed for "${key.name}" (non-critical):`,
            err.message
          );
        }
      }
    } catch (err) {
      log.warn('[Analytics API] Recommendation list read failed (non-critical):', err.message);
      // result.recommendationBatches stays []
    }

    // Load impact attribution data for the virtuous cycle
    try {
      const { getEffectivenessSummary } = await import('../../feedback/impact-tracker.mjs');
      const effectiveness = await getEffectivenessSummary(env, { days: 90 });
      result.impactData = effectiveness;
    } catch (err) {
      log.warn('[Analytics API] Impact data load failed (non-critical):', err.message);
      result.impactData = null;
    }
  } catch (error) {
    log.error('[Analytics API] Failed to load data:', error);
  }

  return result;
}

/**
 * Direct AI chat using user's own API key via AIProvider.
 * Provides a fallback when the platform AI Engine isn't available.
 */
async function _directOpenAIChat(apiKey, message, context, locale = 'en') {
  const systemPrompt = `You are an expert SEO analyst for the website "${context.siteUrl || 'a website'}".
You have access to the following live data:

SUMMARY: ${JSON.stringify(context.summary || {}, null, 2)}

TOP KEYWORDS (by impressions):
${(context.topQueries || []).map((q) => `- "${q.query}" pos:${q.position?.toFixed(1)} clicks:${q.clicks} imp:${q.impressions}`).join('\n')}

TOP PAGES:
${(context.topPages || []).map((p) => `- ${p.page} clicks:${p.clicks} imp:${p.impressions}`).join('\n')}

${context.anomalies?.length ? `ANOMALIES:\n${context.anomalies.map((a) => `- ${a.type}: ${a.description || a.message || JSON.stringify(a)}`).join('\n')}` : ''}

${context.recommendations?.length ? `RECOMMENDATIONS:\n${context.recommendations.map((r) => `- [${r.priority}] ${r.title} (${r.category})`).join('\n')}` : ''}

Answer questions about this SEO data conversationally. Be specific with numbers from the data.
When suggesting improvements, reference actual keywords and pages from the data.
Keep responses concise and actionable.`;

  try {
    const { AIProvider } = await import('../../ai/ai-provider.mjs');
    const chatEnv = {
      OPENAI_API_KEY: apiKey,
      AI_PROVIDER: 'openai',
      USER_CHAT_MODEL: 'gpt-4o-mini',
      OPENAI_MODEL: 'gpt-4o-mini',
    };
    const ai = new AIProvider(chatEnv);

    // Build messages array including conversation history
    const messages = [
      ...(context.history || []).slice(-6).map((h) => ({
        role: h.role === 'user' ? 'user' : 'assistant',
        content: h.content || h.message || '',
      })),
      { role: 'user', content: message },
    ];
    const userPrompt = messages.map((m) => `${m.role}: ${m.content}`).join('\n\n');

    const result = await ai.complete(
      { systemPrompt, userPrompt, maxTokens: AI_LIMITS.MAX_OUTPUT_TOKENS },
      { label: 'user-chat', skipFallback: true }
    );

    return {
      response: result.content,
      source: 'user-openai-key',
      model: result.model || 'gpt-4o-mini',
      usage: result.tokensUsed || null,
    };
  } catch (err) {
    log.error('[DirectAI] Chat failed:', err.message);
    return { response: getMessage('AI_REQUEST_FAILED_CHECK_API_KEY', {}, locale), source: 'error' };
  }
}

/**
 * Handle AI Engine API routes - conversational AI, status, and capabilities
 */
export async function handleAIRoutes(request, env, tenant = null) {
  const locale = resolveRequestLocale(request);
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const _kvGet = tenant ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);
  const _kvPut = tenant
    ? (k, v, o) => tenant.kvPut(k, v, o)
    : (k, v, o) => env.KV_ANALYTICS.put(k, v, o);

  const jsonResp = (data, status = 200) =>
    _sharedJsonResp(data, status, { 'Cache-Control': 'no-store' });

  try {
    const { createAiEngineClient } = await import('../../ai/ai-engine-client.mjs');
    const aiEngine = createAiEngineClient(env);

    // GET /api/ai/status - AI Engine status + capabilities
    if (method === 'GET' && path === '/api/ai/status') {
      const status = await aiEngine.getStatus();
      return jsonResp({ success: true, ...status });
    }

    // POST /api/ai/chat - Conversational AI about your analytics
    if (method === 'POST' && path === '/api/ai/chat') {
      const raw = await safeJsonParse(request);
      const { data: body, error } = validateBody(raw, AIChatBody, locale);
      if (error) {
        return error;
      }

      // -- Determine analytics context source ----------------------
      // When called from Shopify app, the body contains `shopContext` with
      // the merchant's own store data. Use that instead of loading the
      // analytics engine's global KV data.
      const shopCtx = body.shopContext || body.context;
      const shopPlanCtx = request._shopifyPlanContext || null;
      let analyticsContext;

      if (shopCtx && shopPlanCtx) {
        // Shopify app service-binding call - use the merchant's data
        analyticsContext = {
          siteUrl: shopCtx.shop ? `https://${shopCtx.shop}` : '',
          shop: shopCtx.shop || shopPlanCtx.shop || '',
          plan: shopPlanCtx.planId,
          summary: shopCtx.summary || {},
          topQueries: [],
          topPages: [],
          anomalies: [],
          recommendations: (shopCtx.recommendations || []).slice(0, 10).map((r) => ({
            title: r.title,
            category: r.category,
            priority: r.priority,
            status: r.status,
            description: r.description || '',
            specificChange: r.specificChange || '',
            evidence: r.evidence || '',
          })),
          contentPages: (shopCtx.pages || []).slice(0, 10).map((p) => ({
            url: p.url,
            title: p.title || p.elements?.title,
            wordCount: p.wordCount || p.elements?.wordCount,
          })),
          patterns: (shopCtx.patterns || []).slice(0, 10),
          brokenLinks: (shopCtx.brokenLinks || []).slice(0, 10),
          history: body.history || [],
        };
        log.log(
          `[AI Chat] Using Shopify shop context for ${analyticsContext.shop} [${shopPlanCtx.planId}]`
        );
      } else {
        // Standard analytics engine call - use KV data
        const [consolidatedData, aiResult, contentAudit, anomalies] = await Promise.all([
          _kvGet('latest-consolidated', 'json').catch(() => ({})),
          _kvGet('latest-ai-result', 'json').catch(() => null),
          _kvGet('latest-content-audit', 'json').catch(() => null),
          _kvGet('latest-anomalies', 'json').catch(() => null),
        ]);

        const gsc = consolidatedData?.gsc || consolidatedData?.gscData || {};
        analyticsContext = {
          siteUrl: (tenant ? tenant.getSiteUrl() : env.SITE_URL) || '',
          summary: consolidatedData?.summary || {},
          topQueries: (gsc.queries || []).slice(0, 20).map((q) => ({
            query: q.query,
            clicks: q.clicks,
            impressions: q.impressions,
            ctr: q.ctr,
            position: q.position,
          })),
          topPages: (gsc.pages || []).slice(0, 10).map((p) => ({
            page: p.page,
            clicks: p.clicks,
            impressions: p.impressions,
            ctr: p.ctr,
            position: p.position,
          })),
          anomalies: anomalies?.anomalies?.slice(0, 5) || [],
          recommendations: (aiResult?.recommendations || []).slice(0, 10).map((r) => ({
            title: r.title,
            category: r.category,
            priority: r.priority,
            status: r.status,
            description: r.description || '',
            specificChange: r.specificChange || '',
            evidence: r.evidence || '',
            affectedPages: r.affectedPages || [],
            affectedKeywords: r.affectedKeywords || [],
          })),
          contentPages: (contentAudit?.pages || []).slice(0, 5).map((p) => ({
            url: p.url,
            title: p.elements?.title,
            wordCount: p.elements?.wordCount,
          })),
          history: body.history || [],
        };
      }

      // -- User's own API key - direct OpenAI call ------------------
      const userAiKey = request._userAiApiKey;
      let result;

      if (userAiKey) {
        // Route directly to OpenAI using user's own key
        result = await _directOpenAIChat(userAiKey, body.message, analyticsContext, locale);
      } else if (aiEngine.enabled) {
        // Use the platform AI Engine
        result = await aiEngine.converse(body.message, analyticsContext);
      } else {
        return jsonResp(
          {
            success: false,
            error: getMessage('AI_NOT_AVAILABLE_CONFIGURE', {}, locale),
          },
          503
        );
      }

      if (!result) {
        return jsonResp(
          {
            success: false,
            error: getMessage('AI_ENGINE_NO_RESPONSE', {}, locale),
          },
          502
        );
      }

      // Normalize the response field - AI Engine may return different field names
      const responseText =
        result.response || result.message || result.reply || result.text || result.content || '';

      // Post-process response to ensure conversational format
      const processedResponse = processAIResponse(responseText, analyticsContext);

      return jsonResp({ success: true, ...result, response: processedResponse });
    }

    // GET /api/ai/content-rewrites - Get stored AI content rewrites
    if (method === 'GET' && path === '/api/ai/content-rewrites') {
      const stored = await _kvGet('latest-content-rewrites', 'json');
      const rawRewrites =
        stored?.rewrites || stored?.pages || (Array.isArray(stored) ? stored : []);
      const pagesRef = stored?.pages || [];
      return jsonResp({
        success: true,
        rewrites: normalizeRewrites(rawRewrites, pagesRef),
        hasData: Boolean(stored),
      });
    }

    // POST /api/ai/generate-rewrites - Trigger AI content rewrite generation on demand
    if (method === 'POST' && path === '/api/ai/generate-rewrites') {
      if (!aiEngine.enabled) {
        return jsonResp(
          { success: false, error: getMessage('AI_ENGINE_NOT_CONFIGURED', {}, locale) },
          503
        );
      }

      const { createAnalyticsOrchestrator } = await import('../../ai/analytics-orchestrator.mjs');
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const consolidatedData = (await _kvGet('latest-consolidated', 'json')) || {};
      const result = await orchestrator.runContentRewrites(consolidatedData);

      // Try to fetch the stored, normalized rewrites from KV (has original values properly set)
      let rewrites = [];
      if (result) {
        const stored = await _kvGet('latest-content-rewrites', 'json');
        rewrites = normalizeRewrites(stored?.rewrites || [], stored?.pages || []);
      }

      // Success only if both generation AND storage succeeded
      const success = Boolean(result) && rewrites.length > 0;

      return jsonResp({
        success,
        message: success
          ? getMessage('CONTENT_REWRITES_GENERATED_SUCCESS', {}, locale)
          : result
            ? getMessage('CONTENT_REWRITES_GENERATED_NOT_STORED', {}, locale)
            : getMessage('CONTENT_REWRITES_NO_DATA', {}, locale),
        rewrites,
        pagesProcessed: rewrites.length,
      });
    }

    // POST /api/ai/approve-rewrite - Approve a content rewrite and create action item
    if (method === 'POST' && path === '/api/ai/approve-rewrite') {
      const raw = await safeJsonParse(request);
      const { data: body, error } = validateBody(raw, AIRewriteApproveBody, locale);
      if (error) {
        return error;
      }
      const { rewriteId } = body;

      try {
        // Get current rewrites from KV
        const current = (await _kvGet('latest-content-rewrites', 'json')) || { rewrites: [] };

        // Find and update the rewrite
        const rewriteIndex = current.rewrites?.findIndex((r) => r.id === rewriteId);
        if (rewriteIndex === -1) {
          return jsonResp(
            { success: false, error: getMessage('REWRITE_NOT_FOUND', {}, locale) },
            404
          );
        }

        current.rewrites[rewriteIndex].status = 'approved';
        current.rewrites[rewriteIndex].approvedAt = new Date().toISOString();

        // Save updated rewrites
        await _kvPut('latest-content-rewrites', JSON.stringify(current), {
          expirationTtl: TTL.CONTENT_REWRITES,
        });

        // Create action item in Action tab
        const actions = (await _kvGet('latest-actions', 'json')) || { actions: [] };
        const rewrite = current.rewrites[rewriteIndex];

        actions.actions.push({
          id: `action-${rewriteId}`,
          type: 'approved_rewrite',
          title: `Approve content rewrite: ${rewrite.field}`,
          description: `URL: ${rewrite.url}\nOriginal: ${rewrite.before}\nSuggestion: ${rewrite.after}`,
          status: 'pending',
          createdAt: new Date().toISOString(),
          rewriteId: rewriteId,
        });

        await _kvPut('latest-actions', JSON.stringify(actions), { expirationTtl: TTL.ACTIONS });

        // Record recommendation outcome baseline (best-effort, non-blocking).
        if (env?.DB) {
          try {
            const { recordRecommendationAction } = await import('../../database/recommendation-outcomes-store.mjs');
            const siteId = tenant?.getSiteId?.() || env.SITE_URL || 'default';
            const gsc = (await _kvGet('latest-consolidated', 'json'))?.gsc || {};
            const baseline = {
              clicks: gsc.totalClicks ?? 0,
              impressions: gsc.totalImpressions ?? 0,
              position: gsc.avgPosition ?? 0,
            };
            await recordRecommendationAction(env.DB, {
              siteId,
              recType: 'content_rewrite',
              recKey: rewrite.id || rewriteId,
              actedBy: 'session',
              baseline,
            });
          } catch (_e) {
            // Outcome tracking is non-fatal.
          }
        }

        return jsonResp({
          success: true,
          message: getMessage('REWRITE_APPROVED_ACTION_CREATED', {}, locale),
        });
      } catch (error) {
        log.error('Error approving rewrite:', error);
        return jsonResp(
          { success: false, error: getMessage('FAILED_APPROVE_REWRITE', {}, locale) },
          500
        );
      }
    }

    // POST /api/ai/reject-rewrite - Reject a content rewrite with optional feedback
    if (method === 'POST' && path === '/api/ai/reject-rewrite') {
      const raw = await safeJsonParse(request);
      const { data: body, error } = validateBody(raw, AIRewriteRejectBody, locale);
      if (error) {
        return error;
      }
      const { rewriteId, feedback } = body;
      if (!rewriteId) {
        return jsonResp(
          { success: false, error: getMessage('REWRITE_ID_REQUIRED', {}, locale) },
          400
        );
      }

      try {
        // Get current rewrites from KV
        const current = (await _kvGet('latest-content-rewrites', 'json')) || { rewrites: [] };

        // Find and update the rewrite
        const rewriteIndex = current.rewrites?.findIndex((r) => r.id === rewriteId);
        if (rewriteIndex === -1) {
          return jsonResp(
            { success: false, error: getMessage('REWRITE_NOT_FOUND', {}, locale) },
            404
          );
        }

        current.rewrites[rewriteIndex].status = 'rejected';
        current.rewrites[rewriteIndex].rejectedAt = new Date().toISOString();
        if (feedback) {
          current.rewrites[rewriteIndex].rejectionFeedback = feedback;
        }

        // Save updated rewrites
        await _kvPut('latest-content-rewrites', JSON.stringify(current), {
          expirationTtl: TTL.CONTENT_REWRITES,
        });

        return jsonResp({
          success: true,
          message: feedback
            ? getMessage('REWRITE_REJECTED_WITH_FEEDBACK', {}, locale)
            : getMessage('REWRITE_REJECTED', {}, locale),
        });
      } catch (error) {
        log.error('Error rejecting rewrite:', error);
        return jsonResp(
          { success: false, error: getMessage('FAILED_REJECT_REWRITE', {}, locale) },
          500
        );
      }
    }

    // GET /api/ai/forecasts - Load stored AI forecasts
    if (method === 'GET' && path === '/api/ai/forecasts') {
      const stored = await _kvGet('latest-predictions', 'json');
      // Add generatedAt timestamp if not present
      const forecasts = stored?.aiForecasts || null;
      if (forecasts && !forecasts.generatedAt) {
        forecasts.generatedAt = stored?.generatedAt || new Date().toISOString();
      }
      return jsonResp({
        success: true,
        forecasts,
        predictions: normalizePredictions(stored?.predictions),
        opportunities: stored?.opportunities || null,
        generatedAt: stored?.generatedAt,
        hasData: Boolean(stored?.aiForecasts || stored?.predictions),
      });
    }

    // POST /api/ai/generate-forecasts - Trigger on-demand forecast generation
    if (method === 'POST' && path === '/api/ai/generate-forecasts') {
      if (!aiEngine.enabled) {
        return jsonResp(
          { success: false, error: getMessage('AI_ENGINE_NOT_CONFIGURED', {}, locale) },
          503
        );
      }
      const { createAnalyticsOrchestrator } = await import('../../ai/analytics-orchestrator.mjs');
      const orchestrator = createAnalyticsOrchestrator(env, null, tenant);
      const result = await orchestrator.runPredictiveAnalysis();
      const forecasts = result?.aiForecasts || null;
      return jsonResp({
        success: Boolean(result),
        message: result
          ? getMessage('FORECASTS_GENERATED_SUCCESS', {}, locale)
          : getMessage('FORECAST_GENERATION_FAILED', {}, locale),
        forecasts,
        predictions: normalizePredictions(result?.predictions),
        opportunities: result?.opportunities || null,
      });
    }

    // POST /api/ai/generate-schema - AI-enhanced JSON-LD schema generation
    // Accepts pages array from the insight engine and returns LLM-filled schemas.
    if (method === 'POST' && path === '/api/ai/generate-schema') {
      if (!aiEngine.enabled) {
        return jsonResp(
          { success: false, error: getMessage('AI_ENGINE_NOT_CONFIGURED', {}, locale) },
          503
        );
      }

      const raw = await safeJsonParse(request);
      const { data: body, error } = validateBody(raw, AISchemaBody, locale);
      if (error) {
        return error;
      }
      const { pages, schemaTypes, enhance } = body;

      const result = await aiEngine.generateSchema(pages, { schemaTypes, enhance });
      if (!result) {
        return jsonResp(
          { success: false, error: getMessage('SCHEMA_GENERATION_FAILED', {}, locale) },
          502
        );
      }

      return jsonResp({ success: true, ...result });
    }

    return jsonResp({ error: getMessage('AI_ROUTE_NOT_FOUND', {}, locale) }, 404);
  } catch (error) {
    log.error('[AI Routes] Error:', error);
    return jsonResp({ error: getMessage('INTERNAL_SERVER_ERROR', {}, locale) }, 500);
  }
}
