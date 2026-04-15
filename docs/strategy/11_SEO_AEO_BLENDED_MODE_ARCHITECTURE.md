# SEO + AEO Blended Mode Architecture

Status: Proposed
Date: 2026-04-15
Owners: Visibility Analytics Core

## 1. Why This Exists

The platform already implements many SEO and answer-surface capabilities in separate modules.
The gap is orchestration: those capabilities are not yet blended into one shared, mode-aware decision system that works consistently across Essential, Survival, Sustenance, and Growth.

This document defines a single blended model that:
- Reuses current detectors and scoring components.
- Adds one cross-cutting capability contract.
- Applies progressive weighting and thresholds per mode.
- Works application-wide, not only in Growth planning.

## 2. Confirmed Existing Building Blocks

### Technical SEO and index integrity
- URL inspection and index status checks: src/extractors/gsc-indexing.mjs
- Technical integrity detector (canonical, redirects, render-related issues): src/insights/technical-integrity-detector.mjs
- Index quality detector: src/insights/index-quality-detector.mjs
- Search appearance opportunities: src/insights/search-appearance-advisor.mjs

### Entity and semantic coverage
- Topic extraction and entity-seeded scoring: src/enrichment/topic-extractor.mjs
- Semantic overlap/cannibalization: src/insights/semantic-cannibalization-detector.mjs
- Intent classification: src/ai/keyword-intent.mjs
- Schema inference and markup generation: src/analysis/schema-generator.mjs

### Answer-surface and retrieval readiness
- Answer-surface grouped trendline (geo/aeo/aio): src/insights/answer-surface-trendline.mjs
- Ownership deterioration detector: src/insights/ownership-deterioration-detector.mjs
- SERP ownership detector with answer-first guidance: src/insights/serp-ownership-detector.mjs

### Trust and confidence
- Confidence computation with freshness and data quality factors: src/config/insight-constants.mjs
- Recommendation lifecycle and quality scoring: src/feedback/quality-scorer.mjs

### Ranking and recommendations
- Unified priority scoring function: src/visualization/cockpit/utils/ranking-engine.mjs
- AI recommendation refinement: src/ai/recommendation-engine-v2.mjs
- AI forecast generation: src/ai/predictive-analytics.mjs

### Growth planning (already useful, currently isolated)
- Deterministic 3-path, 14-day planner: src/ai/visibility-growth-planner.mjs

## 3. Blended Concept Model

Use one shared capability model for all insights and recommendations:

1. Technical Reliability
- Crawlability, indexability, renderability, canonical integrity, CWV.

2. Semantic Clarity
- Schema coverage, entity disambiguation, topic-intent alignment.

3. Answerability
- Answer-first formatting, snippet compatibility, answer-surface ownership momentum.

4. Trust and Evidence
- Data freshness, confidence score, verification signals, consistency checks.

5. Opportunity Economics
- Estimated impact, effort, reversibility risk, outcome probability.

Every recommendation should emit scores for all 5 capabilities (even if sparse), then mode logic decides what to prioritize.

## 4. Progressive Mode Behavior (Application-Wide)

Do not split logic by feature. Keep one pipeline and apply mode profiles.

### Mode profiles

- Essential
  - Goal: prevent loss, restore baseline technical health.
  - Weight bias: Technical Reliability + Trust and Evidence.
  - Hard gates: high confidence, low-medium effort, low reversibility risk.

- Survival
  - Goal: stabilize visibility and reverse declines.
  - Weight bias: Technical Reliability + Opportunity Economics.
  - Hard gates: medium-high confidence, low-medium effort.

- Sustenance
  - Goal: steady compounding gains with controlled risk.
  - Weight bias: Opportunity Economics + Semantic Clarity + Trust.
  - Hard gates: medium confidence, medium effort accepted.

- Growth
  - Goal: accelerate share capture across SEO and answer surfaces.
  - Weight bias: Opportunity Economics + Answerability + Semantic Clarity.
  - Hard gates: lower confidence allowed when upside is high and risk is bounded.

## 5. Shared Contracts to Add

### 5.1 Capability score contract

Add a normalized score envelope for all ranked items:

- capabilityScores.technicalReliability: 0-100
- capabilityScores.semanticClarity: 0-100
- capabilityScores.answerability: 0-100
- capabilityScores.trustEvidence: 0-100
- capabilityScores.opportunityEconomics: 0-100

### 5.2 Mode profile contract

Define mode profile constants in one place:
- modeWeights per capability
- minConfidence
- maxEffort
- maxReversibilityRisk
- fallbackMode

### 5.3 Recommendation envelope contract

All detectors and AI recommendations should include:
- capabilityScores
- confidenceScore and confidenceReason
- evidence references
- effort and reversibilityRisk
- projectedImpact

## 6. Application-Wide Integration Plan

## Phase 1: Unify ranking behavior

Primary files:
- src/visualization/cockpit/utils/ranking-engine.mjs
- src/config/insight-constants.mjs
- src/visualization/cockpit/cockpit-html-refactored.mjs

Actions:
1. Introduce mode-aware weighting in ranking-engine.
2. Require capabilityScores for ranked items (with default fallback mapping).
3. Keep existing impact/ease/confidence formula as baseline fallback for compatibility.
4. Add mode telemetry to ranking output.

Definition of done:
- Same recommendation set can be re-ranked by mode without changing detector code.

## Phase 2: Blend detectors and planner

Primary files:
- src/ai/visibility-growth-planner.mjs
- src/insights/serp-ownership-detector.mjs
- src/insights/answer-surface-trendline.mjs
- src/insights/ownership-deterioration-detector.mjs

Actions:
1. Feed answer-surface momentum and deterioration signals into planner path scoring.
2. Add answerability and trustEvidence fields to planner path output.
3. Keep planner deterministic by default; allow AI refinement as optional post-pass.

Definition of done:
- Growth path priorities vary by mode and include both SEO and AEO evidence.

## Phase 3: Feedback and calibration loop

Primary files:
- src/feedback/quality-scorer.mjs
- src/ai/recommendation-engine-v2.mjs
- src/ai/predictive-analytics.mjs

Actions:
1. Track outcome quality by mode and capability vector.
2. Calibrate mode weights using measured success rates.
3. Feed mode + capability outcomes into AI prompt context for recommendation refinement.

Definition of done:
- Ranking and recommendation quality improve over time based on closed-loop measurements.

## 7. Reuse-First Mapping (No Reinvention)

Use existing modules as-is where possible:
- Technical Reliability: technical-integrity-detector + index-quality-detector.
- Semantic Clarity: topic-extractor + schema-generator + keyword-intent.
- Answerability: serp-ownership-detector + answer-surface-trendline.
- Trust and Evidence: insight-constants confidence + quality-scorer.
- Opportunity Economics: ranking-engine impact/ease/confidence plus planner uplift.

Only add adapters and contracts where needed.

## 8. Guardrails Against System Gaming

1. Keep user-helpfulness as explicit constraint in recommendation generation.
2. Penalize low-trust optimizations that raise risk without evidence.
3. Require evidence-backed closure for completed recommendations.
4. Cap forecast optimism and preserve uncertainty labels.

## 9. Initial Increment to Build Next

Minimal first increment:
1. Add mode profile constants and capability score interface.
2. Update ranking-engine to consume capabilityScores with mode weights.
3. Backfill capabilityScores from existing fields for current detectors.
4. Render active mode and mode rationale in cockpit.

This unlocks immediate blended behavior without large refactors.
