/**
 * AI Recommendation Engine v2
 * 
 * Generates structured, evidence-backed recommendations using the Phase 2
 * analysis intelligence (keyword clusters, opportunity scores, trend data).
 * Supports Anthropic, OpenAI, and Azure OpenAI with consistent structured output.
 */

import { buildStructuredPrompt } from './prompt-builder.mjs';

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

    let result;
    if (provider === 'anthropic') {
      result = await callAnthropic(systemPrompt, userPrompt, env);
    } else if (provider === 'openai') {
      result = await callOpenAI(systemPrompt, userPrompt, env);
    } else if (provider === 'azure') {
      result = await callAzureOpenAI(systemPrompt, userPrompt, env);
    } else {
      throw new Error(`Unknown AI provider: ${provider}`);
    }

    // Parse and validate structured output
    const parsed = parseStructuredResponse(result.responseText);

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
      provider,
      recommendations: finalRecommendations,
      summary: parsed.summary || null,
      insights: deriveInsights(parsed.recommendations),
      metadata: {
        promptTokenEstimate: tokenEstimate,
        tokensUsed: result.tokensUsed,
        analysisTimeMs: result.analysisTimeMs || 0,
        parseSuccess: parsed.parseSuccess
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

// ── Provider implementations ────────────────────────────────────────────

async function callAnthropic(systemPrompt, userPrompt, env) {
  const apiKey = env.ANTHROPIC_API_KEY;
  const model = env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-20241022';

  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured');

  const startMs = Date.now();

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model,
      max_tokens: 8192,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }]
    })
  });

  if (!response) throw new Error('Anthropic API call returned no response (fetch may be mocked or network unavailable)');

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(`Anthropic API error: ${err.error?.message || response.statusText}`);
  }

  const result = await response.json();
  return {
    responseText: result.content?.[0]?.text || '',
    model,
    tokensUsed: {
      input: result.usage?.input_tokens || 0,
      output: result.usage?.output_tokens || 0
    },
    analysisTimeMs: Date.now() - startMs
  };
}

async function callOpenAI(systemPrompt, userPrompt, env) {
  const apiKey = env.OPENAI_API_KEY;
  const model = env.OPENAI_MODEL || 'gpt-4-turbo-preview';

  if (!apiKey) throw new Error('OPENAI_API_KEY not configured');

  const startMs = Date.now();

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!response) throw new Error('OpenAI API call returned no response (fetch may be mocked or network unavailable)');

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(`OpenAI API error: ${err.error?.message || response.statusText}`);
  }

  const result = await response.json();
  return {
    responseText: result.choices?.[0]?.message?.content || '',
    model,
    tokensUsed: {
      input: result.usage?.prompt_tokens || 0,
      output: result.usage?.completion_tokens || 0
    },
    analysisTimeMs: Date.now() - startMs
  };
}

async function callAzureOpenAI(systemPrompt, userPrompt, env) {
  const apiKey = env.AZURE_OPENAI_API_KEY;
  const endpoint = env.AZURE_OPENAI_ENDPOINT;
  const deployment = env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4';
  const apiVersion = env.AZURE_OPENAI_API_VERSION || '2023-12-01-preview';

  if (!apiKey || !endpoint) throw new Error('AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT not configured');

  const startMs = Date.now();

  const response = await fetch(
    `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`,
    {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: 4096,
        temperature: 0.7,
        response_format: { type: 'json_object' }
      })
    }
  );

  if (!response) throw new Error('Azure OpenAI API call returned no response (fetch may be mocked or network unavailable)');

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(`Azure OpenAI API error: ${err.error?.message || response.statusText}`);
  }

  const result = await response.json();
  return {
    responseText: result.choices?.[0]?.message?.content || '',
    model: deployment,
    tokensUsed: {
      input: result.usage?.prompt_tokens || 0,
      output: result.usage?.completion_tokens || 0
    },
    analysisTimeMs: Date.now() - startMs
  };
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
  if (!Array.isArray(recs)) return [];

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
  if (Array.isArray(val)) return val;
  if (val) return [val];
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
