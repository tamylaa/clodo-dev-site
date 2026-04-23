/**
 * AI Recommendation Engine v2
 *
 * Generates structured, evidence-backed recommendations using the Phase 2
 * analysis intelligence (keyword clusters, opportunity scores, trend data).
 * Uses the unified AIProvider for all LLM calls (retry, fallback, cost tracking).
 */

import { buildStructuredPrompt } from './prompt-builder.mjs';
import { AIProvider } from './ai-provider.mjs';

// ── Module-level recommendation constants ────────────────────────────

/** Default field values applied when an LLM or upstream omits a field. */
const REC_DEFAULTS = Object.freeze({
  STATUS: 'generated',
  PRIORITY: 'medium',
  CATEGORY: 'general',
  IMPACT: 'medium',
  COMPLEXITY: 'medium',
  TIME_TO_IMPLEMENT: 'unknown',
});

/** Ordered list of valid priority labels (highest to lowest). */
const VALID_PRIORITIES = Object.freeze(['critical', 'high', 'medium', 'low']);

/**
 * All fields explicitly handled by validateRecommendations().
 * Used to filter out these from the catch-all spread so we don't duplicate
 * already-normalized values. Any unknown field passes through automatically.
 */
const VALIDATED_REC_FIELDS = new Set([
  'id',
  'priority',
  'category',
  'title',
  'description',
  'affectedPages',
  'affectedKeywords',
  'currentMetrics',
  'specificChange',
  'implementation_steps',
  'expected_outcome',
  'explanation',
  'keywordIntent',
  'businessValueScore',
  'projectedImpact',
  'evidence',
  'complexity',
  'timeToImplement',
  'examples',
  'recommendations',
]);

/** Numeric weight per priority level, used for sort ordering. */
const PRIORITY_ORDER = Object.freeze({ critical: 3, high: 2, medium: 1, low: 0 });

/**
 * Categories that typically carry higher implementation risk.
 * Used to surface risk-area headings in the insights summary.
 */
const RISKY_CATEGORIES = Object.freeze([
  'technical_seo',
  'cannibalization',
  'schema_markup',
  'content_depth',
  'image_seo',
  'ai_crawl_compliance',
  'hreflang',
]);

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Generate recommendations from enriched data via the configured AI provider.
 * Returns structured JSON recommendations, never raw text.
 *
 * @param {Object} enrichedData - Consolidated data + analysis intelligence
 * @param {Object} env - Worker environment bindings
 * @returns {Object} { recommendations, metadata, raw }
 */
export async function generateRecommendations(enrichedData, env) {
  const provider = env.AI_PROVIDER || 'anthropic';

  try {
    // Pre-filter: detect which recommendation categories are irrelevant
    // so the AI doesn't waste tokens on solved problems
    const skipCategories = detectIrrelevantCategories(enrichedData);

    // Build structured prompt from analysis data
    const { systemPrompt, userPrompt, tokenEstimate } = buildStructuredPrompt(enrichedData, {
      siteUrl: env.SITE_URL || '',
      maxOpportunities: 10,
      maxClusters: 5,
      maxTrends: 8,
      maxAlerts: 5,
      skipCategories,
    });

    console.log(`[AI] Prompt built — ~${tokenEstimate} estimated input tokens`);

    // Use unified AIProvider (retry + fallback built-in)
    const ai = new AIProvider(env);
    const result = await ai.complete(
      {
        systemPrompt,
        userPrompt,
        jsonMode: provider !== 'anthropic', // Anthropic doesn't support json mode flag
      },
      {
        label: 'recommendations',
      }
    );

    // Parse and validate structured output
    const parsed = parseStructuredResponse(result.content);

    let finalRecommendations = parsed.recommendations;

    // Try AI Engine for recommendation refinement if available
    if (env.AI_ENGINE || env.AI_ENGINE_URL) {
      try {
        const { createAiEngineClient } = await import('./ai-engine-client.mjs');
        const aiEngine = createAiEngineClient(env);

        const refined = await aiEngine.refineRecommendations(finalRecommendations, {
          siteUrl: env.SITE_URL,
          industry: enrichedData.metadata?.industry,
          currentMetrics: {
            totalClicks: enrichedData.totalClicks,
            totalImpressions: enrichedData.totalImpressions,
          },
        });

        if (Array.isArray(refined) && refined.length > 0) {
          finalRecommendations = refined;
          console.log(`[AI] ✓ Recommendations refined by AI Engine (${refined.length} items)`);
        } else if (refined) {
          console.warn(
            '[AI] AI Engine returned non-array refined result, ignoring:',
            typeof refined
          );
        }
      } catch (aiError) {
        console.warn('[AI] Recommendation refinement failed, using original:', aiError.message);
      }
    }

    // Post-process: enrich with verifiable evidence citations
    finalRecommendations = enrichWithEvidence(finalRecommendations, enrichedData);

    return {
      timestamp: new Date().toISOString(),
      version: '2.0',
      model: result.model,
      provider: result.provider,
      recommendations: finalRecommendations,
      summary: parsed.summary || null,
      insights: deriveInsights(parsed.recommendations),
      metadata: {
        promptTokenEstimate: tokenEstimate,
        tokensUsed: result.tokensUsed,
        costEstimate: result.costEstimate,
        analysisTimeMs: result.analysisTimeMs || 0,
        parseSuccess: parsed.parseSuccess,
        attempts: result.attempts,
      },
    };
  } catch (error) {
    console.error(`[AI] Recommendation generation failed:`, error);
    throw error;
  }
}

/**
 * Create tracked recommendation objects with lifecycle metadata.
 * This is called by the orchestrator after dedup.
 */
export function createTrackedRecommendations(baseResult, consolidatedData) {
  const recs = baseResult.recommendations || baseResult;
  const recList = Array.isArray(recs) ? recs : [];
  const baseId = `rec-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  return recList.map((rec, index) => ({
    ...rec,
    id: rec.id || `${baseId}-${index}`,
    generatedAt: new Date().toISOString(),
    status: rec.status || REC_DEFAULTS.STATUS,
    priority: rec.priority || REC_DEFAULTS.PRIORITY,
    category: rec.category || REC_DEFAULTS.CATEGORY,
    estimatedImpact: rec.projectedImpact?.metric
      ? 'quantified'
      : rec.estimatedImpact || REC_DEFAULTS.IMPACT,
    tracking: {
      sentAt: null,
      viewedAt: null,
      actedAt: null,
      completedAt: null,
      impactMeasured: false,
      baselineMetrics: {
        date: consolidatedData.period?.end,
        impressions: consolidatedData.summary?.totalImpressions || 0,
        clicks: consolidatedData.summary?.totalClicks || 0,
        ctr: consolidatedData.summary?.avgCTR || 0,
        position: consolidatedData.summary?.avgPosition || 0,
      },
    },
  }));
}

// ── Response parsing ────────────────────────────────────────────────────

/**
 * Parse structured JSON from LLM response text.
 * Handles markdown-wrapped JSON, nested structures, and partial responses.
 */
function parseStructuredResponse(text) {
  if (!text || !text.trim()) {
    console.warn('[AI] Empty response from LLM');
    return { recommendations: [], summary: null, parseSuccess: false };
  }

  try {
    // Strip markdown code fences if present
    let cleaned = text.trim();
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');

    // Try direct JSON parse
    const parsed = JSON.parse(cleaned);

    return {
      recommendations: validateRecommendations(parsed.recommendations || []),
      summary: parsed.summary || null,
      parseSuccess: true,
    };
  } catch (firstError) {
    // Fallback: extract JSON object from response
    try {
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          recommendations: validateRecommendations(parsed.recommendations || []),
          summary: parsed.summary || null,
          parseSuccess: true,
        };
      }
    } catch (secondError) {
      // Last resort: try to extract a JSON array
      try {
        const arrayMatch = text.match(/\[[\s\S]*\]/);
        if (arrayMatch) {
          const parsed = JSON.parse(arrayMatch[0]);
          return {
            recommendations: validateRecommendations(parsed),
            summary: null,
            parseSuccess: true,
          };
        }
      } catch (thirdError) {
        // Give up
      }
    }

    console.warn('[AI] Failed to parse structured response, raw length:', text.length);
    return { recommendations: [], summary: null, parseSuccess: false };
  }
}

/**
 * Validate and normalize recommendation objects.
 * Ensures required fields exist with sensible defaults.
 */
function validateRecommendations(recs) {
  if (!Array.isArray(recs)) {
    return [];
  }

  return recs.map((rec, i) => ({
    id: rec.id || `rec-${i + 1}`,
    priority: validatePriority(rec.priority),
    category: rec.category || REC_DEFAULTS.CATEGORY,
    title: rec.title || `Recommendation ${i + 1}`,
    description: rec.description || '',
    affectedPages: ensureArray(rec.affectedPages || rec.context?.affectedPages),
    affectedKeywords: ensureArray(rec.affectedKeywords || rec.context?.affectedQueries),
    currentMetrics: rec.currentMetrics || rec.context?.currentMetrics || {},
    specificChange: rec.specificChange || rec.recommendations?.[0]?.action || '',
    implementation_steps: rec.implementation_steps || null,
    expected_outcome: rec.expected_outcome || null,
    explanation: rec.explanation || '',
    keywordIntent: rec.keywordIntent || null,
    businessValueScore: rec.businessValueScore ?? null,
    projectedImpact: rec.projectedImpact || null,
    evidence: rec.evidence || '',
    complexity: rec.complexity || REC_DEFAULTS.COMPLEXITY,
    timeToImplement: rec.timeToImplement || REC_DEFAULTS.TIME_TO_IMPLEMENT,
    // Preserve any extra fields from the LLM not in the explicit list above
    // This acts as a safety valve: any new field the AI returns survives validation
    ...(rec.examples ? { examples: rec.examples } : {}),
    ...(rec.recommendations ? { subRecommendations: rec.recommendations } : {}),
    ...Object.fromEntries(Object.entries(rec).filter(([k]) => !VALIDATED_REC_FIELDS.has(k))),
  }));
}

function validatePriority(p) {
  return VALID_PRIORITIES.includes(p) ? p : REC_DEFAULTS.PRIORITY;
}

function ensureArray(val) {
  if (Array.isArray(val)) {
    return val;
  }
  if (val) {
    return [val];
  }
  return [];
}

// ── Insights derivation ────────────────────────────────────────────────

function deriveInsights(recommendations) {
  if (!recommendations.length) {
    return { topOpportunities: [], riskAreas: [], criticalCount: 0, categories: {} };
  }

  const critical = recommendations.filter((r) => r.priority === 'critical');
  const high = recommendations.filter((r) => r.priority === 'high');

  // Category distribution
  const categories = {};
  for (const rec of recommendations) {
    const cat = rec.category || 'general';
    categories[cat] = (categories[cat] || 0) + 1;
  }

  return {
    topOpportunities: [...critical, ...high].slice(0, 3).map((r) => r.title),
    riskAreas: recommendations
      .filter((r) => RISKY_CATEGORIES.includes(r.category))
      .slice(0, 5)
      .map((r) => r.title),
    criticalCount: critical.length,
    categories,
  };
}

// ── Contextual pre-filtering ────────────────────────────────────────────

/**
 * Detect which recommendation categories are already addressed by the site,
 * so the AI prompt can exclude them and focus on genuine gaps.
 *
 * @param {Object} data — enriched analytics data
 * @returns {string[]} categories to skip
 */
function detectIrrelevantCategories(data) {
  const skip = [];
  const contentAudit = data.contentAudit || data.consolidatedData?.contentAudit || {};
  const pageSpeed = data.pageSpeed || {};
  const backlinks = data.backlinks || {};
  const indexing = data.indexingResults || {};

  // Skip schema recommendations if site already has rich schema on >80% of pages
  const pages = contentAudit.pages || [];
  if (pages.length > 0) {
    const withSchema = pages.filter((p) => p.schema && p.schema.length > 0).length;
    if (withSchema / pages.length > 0.8) {
      skip.push('schema_markup');
    }
  }

  // Skip page speed recommendations if all CWV scores are good (>= 90)
  if (pageSpeed.scores) {
    const { performance, accessibility, bestPractices, seo: seoScore } = pageSpeed.scores;
    if (performance >= 90 && accessibility >= 90 && bestPractices >= 90 && seoScore >= 90) {
      skip.push('core_web_vitals', 'page_speed');
    }
  }

  // Skip backlink recommendations if domain authority is already high (>60)
  if (backlinks.domainAuthority > 60 || backlinks.domainRating > 60) {
    skip.push('domain_authority');
  }

  // Skip indexing recommendations if no indexing issues detected
  if (indexing.indexed && !indexing.errors?.length && !indexing.warnings?.length) {
    skip.push('indexing');
  }

  return skip;
}

/**
 * Enrich recommendations with evidence citations from the source data.
 * Adds verifiable data references so users can confirm the recommendation basis.
 *
 * @param {Array} recommendations — parsed AI recommendations
 * @param {Object} data — enriched analytics data
 * @returns {Array} recommendations with enriched evidence
 */
export function enrichWithEvidence(recommendations, data) {
  if (!Array.isArray(recommendations) || !data) {
    return recommendations;
  }

  const queries = data.consolidatedData?.gsc?.queries || data.queries || [];
  const queryMap = new Map(queries.map((q) => [q.query, q]));

  return recommendations.map((rec) => {
    const citations = [];

    // Attach real metric data for referenced keywords
    for (const kw of rec.affectedKeywords || []) {
      const qData = queryMap.get(kw);
      if (qData) {
        citations.push({
          type: 'keyword',
          keyword: kw,
          position: qData.position,
          clicks: qData.clicks,
          impressions: qData.impressions,
          ctr: qData.ctr,
        });
      }
    }

    // Attach page data for referenced pages
    const pages = data.consolidatedData?.gsc?.pages || data.pages || [];
    const pageMap = new Map(pages.map((p) => [p.page, p]));
    for (const pageUrl of rec.affectedPages || []) {
      const pData = pageMap.get(pageUrl);
      if (pData) {
        citations.push({
          type: 'page',
          url: pageUrl,
          clicks: pData.clicks,
          impressions: pData.impressions,
          ctr: pData.ctr,
          position: pData.position,
        });
      }
    }

    return {
      ...rec,
      citations: citations.length > 0 ? citations : rec.citations || [],
      evidenceVerified: citations.length > 0,
    };
  });
}
