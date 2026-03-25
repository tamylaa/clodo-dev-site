/**
 * AI Engine Response Contracts
 *
 * Zod schemas for validating ai-engine response shapes on the client side.
 * These mirror the output schemas defined in ai-engine/src/lib/schemas/.
 *
 * Usage: import and call `.safeParse(data)` to validate responses,
 * or use the `validateAiResponse()` helper for standardized error handling.
 */

import { z } from 'zod';

// ── Shared Fragments ──────────────────────────────────────────────────

const MetadataSchema = z.object({
  provider: z.string().optional(),
  model: z.string().optional(),
  tokensUsed: z.any().optional(),
  cost: z.any().optional(),
  durationMs: z.number().optional(),
  fallbackUsed: z.boolean().optional(),
  parseQuality: z.any().optional(),
}).passthrough().optional();

// ── Intent Classification ─────────────────────────────────────────────

export const IntentClassifyResponse = z.object({
  classifications: z.array(z.object({
    query: z.string(),
    intent: z.enum(['transactional', 'commercial', 'informational', 'navigational']),
    confidence: z.number().min(0).max(1),
    businessValue: z.union([z.number(), z.string()]).optional(),
    contentType: z.string().optional(),
    reasoning: z.string().optional(),
    explanation: z.string().optional(),
    confidenceBreakdown: z.any().optional(),
    nextSteps: z.array(z.string()).optional(),
  })),
  metadata: MetadataSchema,
});

// ── Anomaly Diagnosis ─────────────────────────────────────────────────

export const AnomalyDiagnoseResponse = z.object({
  diagnoses: z.array(z.object({
    anomalyId: z.string().optional(),
    likelyCause: z.string(),
    causeCategory: z.enum([
      'algorithm-update', 'technical-issue', 'content-change',
      'competitor-action', 'seasonal-pattern', 'data-artifact',
    ]).optional(),
    confidence: z.number().min(0).max(1),
    immediateAction: z.string().optional(),
    investigationSteps: z.array(z.string()).optional(),
    isRealProblem: z.boolean().optional(),
    severity: z.enum(['critical', 'warning', 'info']).optional(),
    explanation: z.string().optional(),
    nextSteps: z.array(z.string()).optional(),
  })),
  metadata: MetadataSchema,
});

// ── Embedding Clusters ────────────────────────────────────────────────

export const EmbeddingClusterResponse = z.object({
  clusters: z.array(z.object({
    label: z.string(),
    keywords: z.array(z.string()),
    keywordIndices: z.array(z.number()).optional(),
    size: z.number(),
    totalImpressions: z.number().optional(),
    totalClicks: z.number().optional(),
    avgPosition: z.number().optional(),
    avgCTR: z.number().optional(),
  })),
  orphans: z.array(z.any()).optional(),
  stats: z.any().optional(),
  interClusterSimilarity: z.any().optional(),
  hubSuggestions: z.any().optional(),
  metadata: MetadataSchema,
});

// ── Content Rewrites ──────────────────────────────────────────────────

export const ContentRewriteResponse = z.object({
  rewrites: z.array(z.object({
    url: z.string(),
    original: z.any().optional(),
    rewritten: z.object({
      title: z.string(),
      description: z.string(),
      h1: z.string().optional(),
    }),
    reasoning: z.string().optional(),
    estimatedImpact: z.enum(['high', 'medium', 'low']).optional(),
    explanation: z.string().optional(),
    nextSteps: z.array(z.string()).optional(),
  })),
  summary: z.any().optional(),
  metadata: MetadataSchema,
});

// ── Recommendation Refiner ────────────────────────────────────────────

export const RefineRecsResponse = z.object({
  refined: z.array(z.object({
    original: z.string().optional(),
    refined: z.string(),
    priority: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    effort: z.enum(['minimal', 'moderate', 'significant']).optional(),
    estimatedImpact: z.string().optional(),
    actionSteps: z.array(z.string()).optional(),
    rationale: z.string().optional(),
    dependencies: z.array(z.string()).optional(),
    kpiTargets: z.array(z.any()).optional(),
  })),
  executionOrder: z.array(z.number()).optional(),
  quickWins: z.array(z.number()).optional(),
  summary: z.any().optional(),
  metadata: MetadataSchema,
});

// ── Smart Forecast ────────────────────────────────────────────────────

export const SmartForecastResponse = z.object({
  forecasts: z.record(z.string(), z.object({
    metric: z.string().optional(),
    method: z.string().optional(),
    forecast: z.array(z.object({
      date: z.string(),
      value: z.number(),
      lower: z.number().optional(),
      upper: z.number().optional(),
    })),
    trend: z.enum(['increasing', 'decreasing', 'stable', 'volatile']).optional(),
    trendStrength: z.number().optional(),
    seasonalityDetected: z.boolean().optional(),
    changePoints: z.array(z.any()).optional(),
    accuracy: z.any().optional(),
  })).optional(),
  summary: z.any().optional(),
  warnings: z.array(z.string()).optional(),
  metadata: MetadataSchema,
}).passthrough();

// ── Conversational AI (Chat) ──────────────────────────────────────────

export const ChatResponse = z.object({
  response: z.string(),
  suggestedFollowUps: z.array(z.string()).optional(),
  dataCitations: z.array(z.object({
    metric: z.string(),
    value: z.union([z.string(), z.number()]),
    source: z.string().optional(),
  })).optional(),
  confidence: z.number().optional(),
  metadata: MetadataSchema,
});

// ── Batch Analyze ─────────────────────────────────────────────────────

export const BatchAnalyzeResponse = z.object({
  results: z.record(z.string(), z.any()),
  errors: z.array(z.object({
    requestIndex: z.number(),
    capability: z.string(),
    error: z.string(),
  })).optional(),
  summary: z.object({
    totalRequests: z.number(),
    successful: z.number(),
    failed: z.number(),
  }).optional(),
  metadata: MetadataSchema,
}).passthrough();

// ── Generate Schema ───────────────────────────────────────────────────

export const GenerateSchemaResponse = z.object({
  schemas: z.array(z.object({
    url: z.string(),
    detected: z.any().optional(),
    generated: z.array(z.object({
      type: z.string(),
      markup: z.string(),
      reason: z.string().optional(),
      priority: z.enum(['required', 'recommended', 'optional']).optional(),
      enhanced: z.boolean().optional(),
    })),
  })),
  summary: z.any().optional(),
  metadata: MetadataSchema,
});

// ── Embeddings ────────────────────────────────────────────────────────

export const EmbeddingsResponse = z.object({
  embeddings: z.array(z.array(z.number())),
  model: z.string().optional(),
  dimensions: z.number().optional(),
});

// ── Entity Extraction ─────────────────────────────────────────────────

export const EntityExtractionResponse = z.object({
  pages: z.array(z.object({
    url: z.string().optional(),
    entities: z.array(z.object({
      text: z.string(),
      type: z.string(),
      label: z.string().optional(),
      confidence: z.number().optional(),
    })),
    entityCount: z.number().optional(),
  })),
  stats: z.any().optional(),
  metadata: MetadataSchema,
});

// ── E-A-T Assessment ──────────────────────────────────────────────────

export const EATAssessResponse = z.object({
  scores: z.object({
    expertise: z.number().min(0).max(1),
    authoritativeness: z.number().min(0).max(1),
    trustworthiness: z.number().min(0).max(1),
    overall: z.number().min(0).max(1),
  }),
  analysis: z.object({
    expertise: z.string().optional(),
    authoritativeness: z.string().optional(),
    trustworthiness: z.string().optional(),
  }).optional(),
  recommendations: z.array(z.string()).optional(),
  explanation: z.string().optional(),
  nextSteps: z.array(z.string()).optional(),
  metadata: MetadataSchema,
});

// ── Cannibalization Detection ─────────────────────────────────────────

export const CannibalizationResponse = z.object({
  conflicts: z.array(z.object({
    keyword: z.string(),
    severity: z.enum(['critical', 'high', 'medium', 'low']),
    pages: z.array(z.object({
      url: z.string(),
      title: z.string().optional(),
      position: z.number().optional(),
      clicks: z.number().optional(),
      impressions: z.number().optional(),
    })),
    recommendation: z.string().optional(),
    suggestedCanonical: z.string().optional(),
    estimatedTrafficLoss: z.number().optional(),
  })),
  summary: z.string().optional(),
  overallSeverity: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
  metadata: MetadataSchema,
});

// ── Content Gaps ──────────────────────────────────────────────────────

export const ContentGapsResponse = z.object({
  gaps: z.array(z.object({
    keyword: z.string(),
    opportunity: z.enum(['high', 'medium', 'low']).optional(),
    estimatedVolume: z.number().optional(),
    difficulty: z.enum(['easy', 'moderate', 'hard']).optional(),
    suggestedContentType: z.string().optional(),
    suggestedTitle: z.string().optional(),
    reasoning: z.string().optional(),
    competitorUrls: z.array(z.string()).optional(),
  })),
  summary: z.string().optional(),
  topOpportunities: z.array(z.string()).optional(),
  metadata: MetadataSchema,
});

// ── Page Score ────────────────────────────────────────────────────────

export const PageScoreResponse = z.object({
  scores: z.array(z.object({
    url: z.string(),
    overallScore: z.number().min(0).max(100),
    grade: z.enum(['A+', 'A', 'B', 'C', 'D', 'F']).optional(),
    dimensions: z.any().optional(),
    topPriority: z.string().optional(),
    estimatedImpact: z.enum(['high', 'medium', 'low']).optional(),
  })),
  averageScore: z.number().optional(),
  summary: z.string().optional(),
  metadata: MetadataSchema,
});

// ── Site Health Pulse ─────────────────────────────────────────────────

export const SiteHealthPulseResponse = z.object({
  healthScore: z.number().min(0).max(100),
  grade: z.enum(['A+', 'A', 'B', 'C', 'D', 'F']).optional(),
  dimensions: z.any().optional(),
  insights: z.array(z.object({
    id: z.string().optional(),
    type: z.string().optional(),
    severity: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    title: z.string(),
    description: z.string(),
    capabilities: z.array(z.string()).optional(),
    suggestedAction: z.string().optional(),
  })).optional(),
  topPriorities: z.array(z.any()).optional(),
  summary: z.string().optional(),
  capabilitiesRun: z.array(z.string()).optional(),
  metadata: MetadataSchema,
});

// ── Validation Helper ─────────────────────────────────────────────────

/**
 * Validate an ai-engine response against a Zod schema.
 * Returns the parsed data on success, or null + console warning on failure.
 *
 * @param {z.ZodSchema} schema
 * @param {unknown} data
 * @param {string} capability - name for logging
 * @returns {object|null}
 */
export function validateAiResponse(schema, data, capability) {
  const result = schema.safeParse(data);
  if (result.success) { return result.data; }
  console.warn(
    `[AI Engine] Response validation failed for ${capability}:`,
    result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
  );
  // Return the raw data as fallback — don't break callers on schema drift,
  // but log the mismatch so it can be caught in monitoring.
  return data;
}
