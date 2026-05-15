# Scoring Engine Architecture: Generalized, Reusable, Safeguarded

## 1. Core Philosophy

**Principle**: Separate scoring logic (factors, aggregation, weights) from domain-specific data (registry, KPIs, outcomes). This allows one engine to power Discoverability, Coverage, Freshness, Quality, and future scoring domains.

**Design Goals**:
- ✅ **Composability**: Mix factors (Presence, Amplification, Qualification, etc.) without touching core engine.
- ✅ **Extensibility**: New factors/safeguards plug in via registration, not code changes.
- ✅ **Configurability**: Per-industry, per-stage, per-user weight templates.
- ✅ **Auditability**: Every score change records *why* (which factor, which guard, which calibration).
- ✅ **Safety**: Anti-gaming guardrails baked into scoring pipeline, not retrofitted.
- ✅ **Transparency**: Score breakdowns, confidence labels, drill-down data flow through contract.

---

## 2. Scoring Engine Architecture

### 2.1 Core Interfaces

```typescript
// ============================================================================
// Factor Definition: How a single scoring dimension is computed
// ============================================================================
interface Factor {
  id: string;                            // "presence" | "amplification" | "coverage"
  category: string;                      // "discoverability" | "content-health" | "distribution"
  
  // Scoring configuration
  maxPoints: number;                     // e.g., 3, 5, 2 for Presence/Amplification/Qualification
  weightPercentage?: number;             // 0–100; auto-calc if all factors sum to 100
  
  // Status multipliers: how status affects factor score
  statusMultipliers: {
    active: number;                      // e.g., 1.0 (full credit)
    partial: number;                     // e.g., 0.5 (half credit)
    not_active: number;                  // e.g., 0 (no credit)
  };
  
  // Data quality and confidence
  confidenceGates: {
    dataComplexity: "simple" | "moderate" | "complex";  // Affects confidence label
    auditRequiredThreshold?: number;     // Only grant full points if audited
    minDataPoints?: number;              // E.g., need ≥3 surfaces for "Presence"
  };
  
  // Temporal degradation
  timeDecayConfig?: {
    enabled: boolean;
    halfLifeDays: number;                // Days until score decays to 50%
    minRetention: number;                // Floor (never drop below, e.g., 0.2)
  };
  
  // Compute logic
  compute(input: FactorComputeInput): FactorScore;
}

// ============================================================================
// Factor Compute Input & Output
// ============================================================================
interface FactorComputeInput {
  registryData: DistributionSurfaceRegistry;  // All surfaces + their statuses
  lastUpdatedAt?: Date;                       // For time decay
  qualityAudit?: QualityAuditResult;          // Audit signals
  contextData?: Record<string, unknown>;      // Domain-specific (e.g., "contentReach")
}

interface FactorScore {
  factorId: string;
  earnedPoints: number;                   // 0 to maxPoints
  maxPoints: number;
  multiplier: number;                     // status multiplier applied
  confidence: "high" | "medium" | "low";  // Data quality signal
  components?: {                          // Drill-down detail
    [key: string]: number | string;       // e.g., { activeCount: 5, partialCount: 2 }
  };
  auditNotes?: string;                    // Why this score
}

// ============================================================================
// Scoring Guard: Anti-gaming safeguards
// ============================================================================
interface ScoringGuard {
  id: string;                             // "quality-gate" | "time-decay" | "anti-double-count"
  priority: number;                       // 1=highest (run first)
  
  // Apply guard to factor score(s)
  apply(
    factors: FactorScore[],
    context: ScoringGuardContext
  ): FactorScore[] | FactorAdjustment[];
}

interface ScoringGuardContext {
  registry: DistributionSurfaceRegistry;
  priorScores?: ScoringSnapshot;          // Previous score snapshot (for deltas, flags)
  userTier?: "starter" | "growth" | "enterprise";
  industrySegment?: string;               // "saas" | "ecommerce" | "media" | ...
  recalibrationSignal?: "outcome_lift" | "drift_detected" | "none";
}

interface FactorAdjustment {
  factorId: string;
  adjustmentReason: string;               // "quality-gate-failed" | "stale-data-decay" | ...
  adjustment: number;                     // Points to add/subtract
  confidence: "reduced" | "excluded";     // Mark confidence as impacted
}

// ============================================================================
// Scoring Engine: Orchestrator
// ============================================================================
interface ScoringEngineConfig {
  engineId: string;                       // "discoverability" | "content-health"
  factors: Factor[];                      // Registered factors
  guards: ScoringGuard[];                 // Registered safeguards
  calibrationCadence?: "weekly" | "monthly" | "quarterly";
  auditTrailRetention?: number;           // Days to keep audit logs
}

class ScoringEngine {
  private factors: Map<string, Factor>;
  private guards: Map<string, ScoringGuard>;
  private auditTrail: ScoringAuditEntry[];
  
  // ---- Core Scoring Pipeline ----
  
  /**
   * Compute score with full safeguard pipeline
   */
  computeScore(input: ScoringInput): ScoringResult {
    // 1. Compute per-factor scores
    const factorScores: FactorScore[] = this.factors.values().map(f =>
      f.compute(input.factorInput)
    );
    
    // 2. Apply guards in priority order
    const guardedScores: FactorScore[] = this.applyGuards(
      factorScores,
      input.guardContext
    );
    
    // 3. Aggregate with weights
    const aggregated = this.aggregate(guardedScores, input.weights);
    
    // 4. Record audit trail
    this.recordAudit({
      timestamp: Date.now(),
      userId: input.userId,
      engineId: this.config.engineId,
      input,
      factorScores,
      guardedScores,
      finalScore: aggregated,
      reason: input.reason || "routine_calculation",
    });
    
    return aggregated;
  }
  
  // ---- Safeguard Application ----
  
  private applyGuards(
    scores: FactorScore[],
    context: ScoringGuardContext
  ): FactorScore[] {
    let adjusted = [...scores];
    
    // Sort guards by priority
    const sortedGuards = Array.from(this.guards.values())
      .sort((a, b) => a.priority - b.priority);
    
    for (const guard of sortedGuards) {
      const result = guard.apply(adjusted, context);
      adjusted = Array.isArray(result)
        ? this.applyAdjustments(adjusted, result as FactorAdjustment[])
        : (result as FactorScore[]);
    }
    
    return adjusted;
  }
  
  private applyAdjustments(
    scores: FactorScore[],
    adjustments: FactorAdjustment[]
  ): FactorScore[] {
    const adjusted = new Map(scores.map(s => [s.factorId, s]));
    
    for (const adj of adjustments) {
      const score = adjusted.get(adj.factorId);
      if (score) {
        score.earnedPoints = Math.max(
          0,
          Math.min(score.maxPoints, score.earnedPoints + adj.adjustment)
        );
        score.confidence = adj.confidence as "high" | "medium" | "low";
        score.auditNotes = (score.auditNotes || '') + `\n[${adj.adjustmentReason}]`;
      }
    }
    
    return Array.from(adjusted.values());
  }
  
  // ---- Aggregation with Weights ----
  
  private aggregate(
    scores: FactorScore[],
    weights?: Record<string, number>
  ): ScoringResult {
    let totalEarned = 0;
    let totalMax = 0;
    const breakdown: Record<string, number> = {};
    const confidenceMin = Math.min(...scores.map(s => this.confidenceScore(s.confidence)));
    
    for (const score of scores) {
      const weight = (weights?.[score.factorId] ?? 1) / 100;
      const weighted = (score.earnedPoints / score.maxPoints) * weight * 100;
      
      breakdown[score.factorId] = weighted;
      totalEarned += score.earnedPoints * weight;
      totalMax += score.maxPoints * weight;
    }
    
    const finalScore = totalMax > 0 ? (totalEarned / totalMax) * 100 : 0;
    
    return {
      score: Math.round(finalScore),
      maxScore: 100,
      breakdown,
      factorScores: scores,
      overallConfidence: this.labelConfidence(confidenceMin),
      timestamp: Date.now(),
    };
  }
  
  // ---- Calibration & Audit ----
  
  calibrateWeights(
    observedOutcomes: CalibrationSignal[],
    newWeights: Record<string, number>
  ): CalibrationResult {
    // 1. Validate new weights sum to 100
    const sum = Object.values(newWeights).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 100) > 0.1) {
      throw new Error(`Weights must sum to 100, got ${sum}`);
    }
    
    // 2. Record calibration audit
    this.recordAudit({
      timestamp: Date.now(),
      engineId: this.config.engineId,
      type: "calibration",
      reason: "scheduled_recalibration",
      priorWeights: this.getCurrentWeights(),
      newWeights,
      signals: observedOutcomes,
    });
    
    // 3. Update factors
    for (const [factorId, weight] of Object.entries(newWeights)) {
      const factor = this.factors.get(factorId);
      if (factor) {
        factor.weightPercentage = weight;
      }
    }
    
    return {
      success: true,
      priorWeights: this.getCurrentWeights(),
      newWeights,
      calibrationTimestamp: Date.now(),
    };
  }
  
  getAuditTrail(
    filters?: AuditTrailFilters
  ): ScoringAuditEntry[] {
    return this.auditTrail.filter(entry => {
      if (filters?.userId && entry.userId !== filters.userId) return false;
      if (filters?.from && entry.timestamp < filters.from) return false;
      if (filters?.to && entry.timestamp > filters.to) return false;
      return true;
    });
  }
  
  private recordAudit(entry: ScoringAuditEntry): void {
    this.auditTrail.push(entry);
    // Prune old entries if retention exceeded
    const retentionMs = (this.config.auditTrailRetention || 90) * 24 * 60 * 60 * 1000;
    this.auditTrail = this.auditTrail.filter(
      e => Date.now() - e.timestamp < retentionMs
    );
  }
  
  getCurrentWeights(): Record<string, number> {
    const weights: Record<string, number> = {};
    for (const [id, factor] of this.factors) {
      weights[id] = factor.weightPercentage || 0;
    }
    return weights;
  }
  
  // ---- Introspection ----
  
  getFactorBreakdown(score: ScoringResult): FactorBreakdownDetail[] {
    return score.factorScores.map(fs => ({
      factorId: fs.factorId,
      earned: fs.earnedPoints,
      max: fs.maxPoints,
      percentage: (fs.earnedPoints / fs.maxPoints) * 100,
      confidence: fs.confidence,
      components: fs.components,
      auditNotes: fs.auditNotes,
    }));
  }
}
```

---

## 3. Factor Registration Pattern

### 3.1 Discoverability Engine (Current Implementation)

```typescript
// src/scoring/factors/discoverability-factors.mjs

export const PresenceFactor: Factor = {
  id: "presence",
  category: "discoverability",
  maxPoints: 3,
  weightPercentage: 30,
  
  statusMultipliers: {
    active: 1.0,
    partial: 0.5,
    not_active: 0,
  },
  
  confidenceGates: {
    dataComplexity: "simple",
    minDataPoints: 1,  // At least one active surface
  },
  
  timeDecayConfig: {
    enabled: true,
    halfLifeDays: 90,  // Lose 50% after 90 days of inactivity
    minRetention: 0.2, // Never drop below 20%
  },
  
  compute(input: FactorComputeInput): FactorScore {
    const activeSurfaces = input.registryData.filter(s => s.status === 'active');
    const partialSurfaces = input.registryData.filter(s => s.status === 'partial');
    
    let earned = activeSurfaces.length * 1.0 + partialSurfaces.length * 0.5;
    earned = Math.min(earned, this.maxPoints);
    
    // Apply time decay
    if (this.timeDecayConfig?.enabled && input.lastUpdatedAt) {
      const daysSinceUpdate = (Date.now() - input.lastUpdatedAt.getTime()) / (1000 * 60 * 60 * 24);
      const decayFactor = Math.pow(0.5, daysSinceUpdate / this.timeDecayConfig.halfLifeDays);
      earned *= Math.max(this.timeDecayConfig.minRetention, decayFactor);
    }
    
    return {
      factorId: this.id,
      earnedPoints: earned,
      maxPoints: this.maxPoints,
      multiplier: this.statusMultipliers.active, // Simplified; would track per-surface
      confidence: activeSurfaces.length > 0 ? "high" : "medium",
      components: {
        activeSurfaces: activeSurfaces.length,
        partialSurfaces: partialSurfaces.length,
      },
    };
  },
};

export const AmplificationFactor: Factor = {
  id: "amplification",
  category: "discoverability",
  maxPoints: 5,
  weightPercentage: 50,
  
  statusMultipliers: {
    active: 1.0,
    partial: 0.5,
    not_active: 0,
  },
  
  confidenceGates: {
    dataComplexity: "moderate",
    auditRequiredThreshold: 2,  // Need audit data for 2+ surfaces
  },
  
  timeDecayConfig: {
    enabled: true,
    halfLifeDays: 60,
    minRetention: 0.15,
  },
  
  compute(input: FactorComputeInput): FactorScore {
    const totalApiConnections = input.registryData.reduce(
      (sum, s) => sum + (s.apiConnectedCount || 0),
      0
    );
    
    // Amplification scored by distribution reach
    let earned = Math.min(
      this.maxPoints,
      Math.ceil(totalApiConnections / 10)  // 1 point per ~10 API connections
    );
    
    return {
      factorId: this.id,
      earnedPoints: earned,
      maxPoints: this.maxPoints,
      multiplier: this.statusMultipliers.active,
      confidence: totalApiConnections > 5 ? "high" : "medium",
      components: {
        totalApiConnections,
        effectiveReach: earned,
      },
    };
  },
};

export const QualificationFactor: Factor = {
  id: "qualification",
  category: "discoverability",
  maxPoints: 2,
  weightPercentage: 20,
  
  statusMultipliers: {
    active: 1.0,
    partial: 0.5,
    not_active: 0,
  },
  
  confidenceGates: {
    dataComplexity: "complex",
    auditRequiredThreshold: 3,  // Strict: need audit for 3+ surfaces
  },
  
  compute(input: FactorComputeInput): FactorScore {
    const qualifiedSurfaces = input.registryData.filter(
      s => s.status === 'active' && (input.qualityAudit?.certified?.includes(s.id) || false)
    );
    
    let earned = qualifiedSurfaces.length > 0 ? this.maxPoints : 0;
    
    return {
      factorId: this.id,
      earnedPoints: earned,
      maxPoints: this.maxPoints,
      multiplier: earned > 0 ? 1.0 : 0,
      confidence: qualifiedSurfaces.length > 2 ? "high" : "low",
      components: {
        qualifiedSurfaces: qualifiedSurfaces.length,
      },
      auditNotes: `Requires audit certification. ${qualifiedSurfaces.length}/${input.registryData.length} surfaces certified.`,
    };
  },
};
```

### 3.2 Additional Domain Engines (Future)

```typescript
// Content Health Engine
export const CoverageFactor: Factor = { /* ... */ };
export const FreshnessFactor: Factor = { /* ... */ };
export const QualityMetricsFactor: Factor = { /* ... */ };

// Efficiency Engine
export const EffortToOutcomeFactor: Factor = { /* ... */ };
export const CostPerUnitLiftFactor: Factor = { /* ... */ };
```

---

## 4. Safeguard Implementation

### 4.1 Quality Gate Guard

```typescript
// src/scoring/guards/quality-gate-guard.mjs

export class QualityGateGuard implements ScoringGuard {
  id = "quality-gate";
  priority = 1;  // Run first
  
  apply(
    factors: FactorScore[],
    context: ScoringGuardContext
  ): FactorAdjustment[] {
    const adjustments: FactorAdjustment[] = [];
    
    for (const factor of factors) {
      // Check if factor requires audit
      const factorDef = this.getFactorDef(factor.factorId);
      const threshold = factorDef?.confidenceGates?.auditRequiredThreshold;
      
      if (threshold && (factor.components?.activeSurfaces || 0) >= threshold) {
        const auditCount = context.qualityAudit?.certified?.length || 0;
        
        if (auditCount < threshold) {
          adjustments.push({
            factorId: factor.factorId,
            adjustmentReason: `quality-gate-${threshold}-audit-required`,
            adjustment: -factor.earnedPoints * 0.5,  // Reduce by 50%
            confidence: "reduced",
          });
        }
      }
    }
    
    return adjustments;
  }
}
```

### 4.2 Time Decay Guard

```typescript
// src/scoring/guards/time-decay-guard.mjs

export class TimeDecayGuard implements ScoringGuard {
  id = "time-decay";
  priority = 2;
  
  apply(
    factors: FactorScore[],
    context: ScoringGuardContext
  ): FactorAdjustment[] {
    const adjustments: FactorAdjustment[] = [];
    
    for (const factor of factors) {
      const lastUpdate = context.registry
        ?.flatMap(s => s.updatedAt)
        .map(d => new Date(d).getTime())
        .sort((a, b) => b - a)[0];
      
      if (lastUpdate) {
        const daysSinceUpdate = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24);
        
        if (daysSinceUpdate > 30) {
          const decayFactor = Math.pow(0.5, daysSinceUpdate / 60);
          adjustments.push({
            factorId: factor.factorId,
            adjustmentReason: `stale-data-decay-${Math.floor(daysSinceUpdate)}-days`,
            adjustment: factor.earnedPoints * (decayFactor - 1),
            confidence: daysSinceUpdate > 90 ? "low" : "medium",
          });
        }
      }
    }
    
    return adjustments;
  }
}
```

### 4.3 Anti-Double-Count Guard

```typescript
// src/scoring/guards/anti-double-count-guard.mjs

export class AntiDoubleCountGuard implements ScoringGuard {
  id = "anti-double-count";
  priority = 3;
  
  // Map surfaces to their PRIMARY factor category
  private surfaceToPrimaryFactor: Map<string, string> = new Map([
    // Presence surfaces can't also count toward Amplification
    ["foundational_platform", "presence"],
    ["owned_properties", "presence"],
    ["partner_integrations", "amplification"],
    ["api_channels", "amplification"],
  ]);
  
  apply(
    factors: FactorScore[],
    context: ScoringGuardContext
  ): FactorAdjustment[] {
    const adjustments: FactorAdjustment[] = [];
    const surfaceUsage: Map<string, string> = new Map();
    
    for (const factor of factors) {
      const components = factor.components || {};
      
      for (const [surfaceType, count] of Object.entries(components)) {
        const primaryFactor = this.surfaceToPrimaryFactor.get(surfaceType);
        
        if (primaryFactor && primaryFactor !== factor.factorId) {
          // Surface already counted in primary factor
          const priorFactor = surfaceUsage.get(surfaceType);
          
          if (priorFactor) {
            adjustments.push({
              factorId: factor.factorId,
              adjustmentReason: `double-count-detected-${surfaceType}-already-in-${priorFactor}`,
              adjustment: -(count as number),
              confidence: "excluded",
            });
          }
        }
        
        surfaceUsage.set(surfaceType, factor.factorId);
      }
    }
    
    return adjustments;
  }
}
```

---

## 5. Configuration Templates

### 5.1 Discoverability Engine (Early-Stage SaaS)

```typescript
// src/scoring/templates/discoverability-early-stage.mjs

export const EarlyStageSaaSTemplate: ScoringEngineConfig = {
  engineId: "discoverability-early-stage",
  
  factors: [
    {
      ...PresenceFactor,
      maxPoints: 4,          // Higher weight on just *having* surfaces
      weightPercentage: 40,  // 40% of score
    },
    {
      ...AmplificationFactor,
      maxPoints: 4,
      weightPercentage: 40,  // Equal weight to reach
    },
    {
      ...QualificationFactor,
      maxPoints: 2,
      weightPercentage: 20,  // Lower bar for quality
      confidenceGates: {
        ...QualificationFactor.confidenceGates,
        auditRequiredThreshold: 5,  // Less strict
      },
    },
  ],
  
  guards: [
    QualityGateGuard,
    TimeDecayGuard,
    AntiDoubleCountGuard,
  ],
  
  calibrationCadence: "monthly",
  auditTrailRetention: 60,
};

// Weights sum: 40 + 40 + 20 = 100 ✓
```

### 5.2 Discoverability Engine (Mature Ecommerce)

```typescript
export const MatureEcommerceTemplate: ScoringEngineConfig = {
  engineId: "discoverability-mature-ecom",
  
  factors: [
    {
      ...PresenceFactor,
      maxPoints: 3,
      weightPercentage: 20,  // Lower weight; assumes mature ops
    },
    {
      ...AmplificationFactor,
      maxPoints: 5,
      weightPercentage: 50,  // Heavy weight on reach/distribution
    },
    {
      ...QualificationFactor,
      maxPoints: 2,
      weightPercentage: 30,  // High quality bar
      confidenceGates: {
        ...QualificationFactor.confidenceGates,
        auditRequiredThreshold: 2,  // Strict
      },
    },
  ],
  
  guards: [
    QualityGateGuard,
    TimeDecayGuard,
    AntiDoubleCountGuard,
  ],
  
  calibrationCadence: "quarterly",
  auditTrailRetention: 180,
};
```

---

## 6. Audit Trail & Drill-Down

### 6.1 Audit Trail Schema

```typescript
interface ScoringAuditEntry {
  timestamp: number;
  engineId: string;
  userId: string;
  type: "calculation" | "calibration" | "adjustment";
  reason: "routine_calculation" | "drift_detected" | "outcome_lift" | "admin_override";
  
  // For calculation audits
  input?: ScoringInput;
  factorScores?: FactorScore[];       // Pre-guard scores
  guardedScores?: FactorScore[];      // Post-guard scores
  finalScore?: ScoringResult;
  
  // For calibration audits
  priorWeights?: Record<string, number>;
  newWeights?: Record<string, number>;
  signals?: CalibrationSignal[];
  
  // For adjustments
  adjustmentNotes?: string;
}

// Retrieve drill-down for a specific factor
function getDrilldown(
  engineId: string,
  factorId: string,
  registry: DistributionSurfaceRegistry
): FactorDrilldown {
  const factor = engine.factors.get(factorId);
  const surfaces = registry.filter(s => 
    // Filter surfaces relevant to this factor
    (factorId === "presence" && s.status === "active") ||
    (factorId === "amplification" && s.apiConnectedCount > 0) ||
    (factorId === "qualification" && s.qualityAudit?.certified)
  );
  
  return {
    factorId,
    currentScore: factor.compute(...),
    surfaces: surfaces.map(s => ({
      id: s.id,
      status: s.status,
      contribution: computeContribution(factor, s),
      improvementOpportunities: getOpportunities(factor, s),
      qualityNotes: s.qualityAudit?.notes,
    })),
    nextMilestone: getNextMilestone(factor),
  };
}
```

---

## 7. Integration with Existing Codebase

### 7.1 File Structure

```
src/
  scoring/
    scoring-engine.mjs                  // Core orchestrator (interfaces, aggregation, calibration)
    factors/
      discoverability-factors.mjs        // Presence, Amplification, Qualification
      content-health-factors.mjs         // Coverage, Freshness (future)
      efficiency-factors.mjs             // Effort-to-outcome (future)
    guards/
      quality-gate-guard.mjs
      time-decay-guard.mjs
      anti-double-count-guard.mjs
      confidence-label-guard.mjs         // (future)
    templates/
      discoverability-early-stage.mjs
      discoverability-mature-ecom.mjs
      (future) content-health-saas.mjs
    audit/
      audit-trail.mjs                    // AuditTrail store, retrieval, drill-down
```

### 7.2 Wiring in copilot-view.mjs

```javascript
// Current code (copilot-view.mjs):
const scoreValue = (presenceMax * presenceMultiplier + ... ) / totalMax * 100;

// Refactored:
import { discoverabilityEngine } from "../scoring/templates/discoverability-early-stage.mjs";

const scoringInput = {
  userId: analyticsData.email,
  factorInput: {
    registryData: distributionSurfaceRegistry,
    lastUpdatedAt: getLastUpdateTime(distributionSurfaceRegistry),
    qualityAudit: analyticsData.qualityAuditResult,
  },
  guardContext: {
    registry: distributionSurfaceRegistry,
    priorScores: priorScoringSnapshot,
    userTier: analyticsData.tier || "starter",
    industrySegment: analyticsData.industry || "saas",
  },
  reason: "surface_area_reminder_render",
};

const scoreResult = discoverabilityEngine.computeScore(scoringInput);

// Use in UI:
const reminderText = `Your product discoverability score is ${scoreResult.score}/100 because ${formatBreakdown(scoreResult.breakdown)}`;
```

### 7.3 API Endpoint for Audit Trails & Drill-Down

```javascript
// src/api/scoring-audit-api.mjs

export async function handleGetScoringAudit(request, env) {
  const { userId } = getSessionUser(request);
  const { engineId, factorId, from, to } = request.query;
  
  const auditTrail = discoverabilityEngine.getAuditTrail({
    userId,
    from: from ? new Date(from).getTime() : Date.now() - 30 * 24 * 60 * 60 * 1000,
    to: to ? new Date(to).getTime() : Date.now(),
  });
  
  return json({ auditTrail });
}

export async function handleGetFactorDrilldown(request, env) {
  const { factorId } = request.params;
  const { userId } = getSessionUser(request);
  
  const registry = await loadUserDistributionSurfaceRegistry(env, userId);
  const drilldown = getDrilldown("discoverability", factorId, registry);
  
  return json({ drilldown });
}
```

---

## 8. Safeguards Checklist

| Safeguard | Implementation | Integration |
|-----------|-----------------|-------------|
| ✅ **Quality Gates** | QualityGateGuard runs before aggregation | Audit threshold per factor |
| ✅ **Time Decay** | TimeDecayGuard applies per-factor decay | Half-life config, min retention |
| ✅ **Anti-Double-Count** | AntiDoubleCountGuard maps surfaces to primary factors | Explicit surface → factor mapping |
| ✅ **Confidence Labels** | FactorScore.confidence from data complexity | Used in UI for drill-down |
| ✅ **Add/Improve Tracking** | Audit trail records prior vs. new scores | Calculate delta per factor |
| ✅ **Calibration Loop** | calibrateWeights() validates & records change | Quarterly batch job + audit |
| ✅ **Efficiency Panel** | Score gained per update hour; efficiency metric | Dashboard drill-down |

---

## 9. Example: Multi-Industry Recalibration

```typescript
// Quarterly recalibration job

async function recalibrationJob(env) {
  const outcomes = await getOutcomeMetrics(env, "last-quarter");  // Lift signals
  
  // Early-stage SaaS: presence matters more
  const earlyStageLift = outcomes.earlyStage.filter(o => 
    o.discoverabilityScore < 50 && o.conversionLift > 15
  );
  
  // Correlate: which factor weighted heavy drove the lift?
  const presenceImpact = correlate(earlyStageLift, "presence");
  const ampImpact = correlate(earlyStageLift, "amplification");
  
  if (presenceImpact > ampImpact) {
    // Boost presence weight for early-stage cohort
    earlyStageTemplate.factors[0].weightPercentage = 45;  // Was 40
    earlyStageTemplate.factors[1].weightPercentage = 35;  // Was 40
  }
  
  // Record calibration
  discoverabilityEngine.calibrateWeights(outcomes, newWeights);
}
```

---

## 10. Drill-Down UI Flow

**User clicks**: "Your discoverability score is 5/10"

→ **View Breakdown**: 
```
Presence (1.5/3):
  - ✅ Foundational platform [active]
  - ⏳ Partner integrations [partial] → +0.5 if activated
  
Amplification (2/5):
  - 🎯 API connections: 24 [1 point earned]
  - 📊 Ready for +2 more with dedicated landing pages
  
Qualification (1.5/2):
  - ⚠️  Only 1 surface audited (need 2 for full credit)
  - 🔧 Audit 1 more surface → +0.5 points
```

→ **See Improvement Path**: "Add 1 partner integration + audit 1 more surface = 7/10 in 30 days"

→ **Track Progress**: "Efficiency: +0.5 points per day if surfaces stay active"

→ **View Audit Trail**: 
```
May 12: Score 5/10 (3 surfaces added this month, 1 audited)
May 5:  Score 4/10 (time decay applied: 1 surface inactive 35+ days)
Apr 28: Score 4.5/10 (initial entry)
```

---

## Summary

This architecture provides:
- 🧩 **Composability**: Mix factors, guards, and templates without touching core
- 🔒 **Safety**: 7 safeguards baked in, not retrofitted
- 📊 **Transparency**: Audit trail, confidence labels, drill-down data flows
- 🎯 **Extensibility**: New factors/guards/industries plug in via registration
- 📈 **Calibration**: Quarterly recalibration with outcome correlation & validation
- 🛡️ **Anti-Gaming**: Multi-layer guards (quality, decay, double-count, efficiency)

Next phase: implement `scoring-engine.mjs` core + integrate into copilot-view.mjs.
