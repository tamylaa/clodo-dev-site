/**
 * AI Recommendation Engine v2
 * 
 * Generates structured, evidence-backed recommendations using the Phase 2
 * analysis intelligence (keyword clusters, opportunity scores, trend data).
 * Uses the unified AIProvider for all LLM calls (retry, fallback, cost tracking).
 */

import { buildStructuredPrompt } from './prompt-builder.mjs';
import { AIProvider } from './ai-provider.mjs';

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
    // Build structured prompt from analysis data
    const { systemPrompt, userPrompt, tokenEstimate } = buildStructuredPrompt(enrichedData, {
      siteUrl: env.SITE_URL || '',
      maxOpportunities: 10,
      maxClusters: 5,
      maxTrends: 8,
      maxAlerts: 5
    });

    console.log(`[AI] Prompt built — ~${tokenEstimate} estimated input tokens`);

    // Use unified AIProvider (retry + fallback built-in)
    const ai = new AIProvider(env);
    const result = await ai.complete({
      systemPrompt,
      userPrompt,
      jsonMode: provider !== 'anthropic',  // Anthropic doesn't support json mode flag
    }, {
      label: 'recommendations',
    });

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
            totalImpressions: enrichedData.totalImpressions
          }
        });

        if (Array.isArray(refined) && refined.length > 0) {
          finalRecommendations = refined;
          console.log(`[AI] ✓ Recommendations refined by AI Engine (${refined.length} items)`);
        } else if (refined) {
          console.warn('[AI] AI Engine returned non-array refined result, ignoring:', typeof refined);
        }
      } catch (aiError) {
        console.warn('[AI] Recommendation refinement failed, using original:', aiError.message);
      }
    }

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
      }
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
    status: rec.status || 'generated',
    priority: rec.priority || 'medium',
    category: rec.category || 'general',
    estimatedImpact: rec.projectedImpact?.metric ? 'quantified' : (rec.estimatedImpact || 'medium'),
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
        position: consolidatedData.summary?.avgPosition || 0
      }
    }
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
      parseSuccess: true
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
          parseSuccess: true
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
            parseSuccess: true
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
  if (!Array.isArray(recs)) {return [];}

  return recs.map((rec, i) => ({
    id: rec.id || `rec-${i + 1}`,
    priority: validatePriority(rec.priority),
    category: rec.category || 'general',
    title: rec.title || `Recommendation ${i + 1}`,
    description: rec.description || '',
    affectedPages: ensureArray(rec.affectedPages || rec.context?.affectedPages),
    affectedKeywords: ensureArray(rec.affectedKeywords || rec.context?.affectedQueries),
    currentMetrics: rec.currentMetrics || rec.context?.currentMetrics || {},
    specificChange: rec.specificChange || rec.recommendations?.[0]?.action || '',
    projectedImpact: rec.projectedImpact || null,
    evidence: rec.evidence || '',
    complexity: rec.complexity || 'medium',
    timeToImplement: rec.timeToImplement || 'unknown',
    // Preserve any extra fields from the LLM
    ...(rec.examples ? { examples: rec.examples } : {}),
    ...(rec.recommendations ? { subRecommendations: rec.recommendations } : {})
  }));
}

function validatePriority(p) {
  const valid = ['critical', 'high', 'medium', 'low'];
  return valid.includes(p) ? p : 'medium';
}

function ensureArray(val) {
  if (Array.isArray(val)) {return val;}
  if (val) {return [val];}
  return [];
}

// ── Insights derivation ────────────────────────────────────────────────

function deriveInsights(recommendations) {
  if (!recommendations.length) {
    return { topOpportunities: [], riskAreas: [], criticalCount: 0, categories: {} };
  }

  const critical = recommendations.filter(r => r.priority === 'critical');
  const high = recommendations.filter(r => r.priority === 'high');

  // Category distribution
  const categories = {};
  for (const rec of recommendations) {
    const cat = rec.category || 'general';
    categories[cat] = (categories[cat] || 0) + 1;
  }

  return {
    topOpportunities: [...critical, ...high].slice(0, 3).map(r => r.title),
    riskAreas: recommendations
      .filter(r => ['technical_seo', 'cannibalization', 'schema_markup', 'content_depth', 'image_seo'].includes(r.category))
      .slice(0, 5)
      .map(r => r.title),
    criticalCount: critical.length,
    categories
  };
}
