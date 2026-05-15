# 13 Amplification v1 Implementation Spec

Status: Proposed
Date: 2026-05-13
Owners: Visibility Analytics Core + Growth Loop Integrations

## 1. Why this spec exists

This spec translates the amplification doctrine into an executable implementation plan.

North star:

- Clarity first for product leaders.
- One operating surface, multiple strategic lenses.
- No single-score tunnel vision.

This spec keeps lifecycle boundaries intact:

- Discoverability: Presence + Amplification + Quality
- Engageability: Authenticity + Credibility + Relevance
- Investibility: Authority + Reference + Economics
- Loyalty: Value + Experience + Delight

## 2. Product intent for Amplification v1

Amplification must answer:

How effectively are we distributing presence across channels and audiences using differentiated, efficient, and adaptable strategy?

v1 includes three operational pillars:

1. Data Comprehension
2. Reach Breadth and Reach Depth
3. Message Comprehensiveness

v1 excludes execution hygiene and send-quality operations as primary amplification metrics.
Those belong in Outreach Quality while amplification tracks distribution intelligence and depth.

## 3. Operating doctrine constraints

### 3.1 Uniqueness-first distribution

Assume uniqueness by default:

- Every product context is unique.
- Every prospect context is unique.
- Every communication should trend toward contextual uniqueness.

### 3.2 Anti-crowd strategy principle

Do not default to crowded channel playbooks unless evidence proves fit.

Use constrained exploration and rapid reallocation to discover under-priced opportunities.

### 3.3 Unknown-unknowns policy

Reserve 10% to 20% amplification capacity for bounded probes:

- 7 to 21 day probe windows
- strict kill rules
- explicit anomaly capture

## 4. v1 score model

## 4.1 Lens metrics

| Lens | Metric | Definition |
|---|---|---|
| Data Comprehension | signalCoverageRatio | surfaces with usable outreach signal / total active surfaces |
| Data Comprehension | sourceDiversityIndex | distinct trusted hosts or source families / target diversity set |
| Data Comprehension | signalRichnessIndex | surfaces with >=2 signal types (url/api/context/interaction) / total |
| Reach Breadth/Depth | reachBreadthScore | active + partial distribution surfaces normalized to target |
| Reach Breadth/Depth | reachDepthScore | weighted depth from tracked connections, pages, and interaction delivery |
| Reach Breadth/Depth | interactionDepthScore | sent/engaged/converted funnel depth normalized to operating range |
| Message Comprehensiveness | formatBlendCoverage | short-form + long-form + personalized variant readiness |
| Message Comprehensiveness | interactionInformedMessagingScore | extent messaging adapts from engagement/conversion signals |
| Message Comprehensiveness | outcomeLearningRatio | improved outcomes / tracked outcomes |

## 4.2 Lens formulas

All lens scores are normalized to 0-100 before weighting.

- L_data = 0.35*SCR + 0.35*SDI + 0.30*SRI
- L_reach = 0.45*RBS + 0.55*RDS
- L_message = 0.40*FBC + 0.35*IIMS + 0.25*OLR

AmplificationRaw:

- A_raw = 0.35*L_data + 0.40*L_reach + 0.25*L_message

Confidence-modulated final score:

- Confidence = 0.25*coverage + 0.20*freshness + 0.25*attributionIntegrity + 0.15*sampleAdequacy + 0.15*markingPrecision
- A_final = A_raw * (0.6 + 0.4*Confidence)

## 4.3 Decision thresholds

- Directional decisions: confidence >= 0.45
- Reallocation decisions: confidence >= 0.65
- Major strategic shift: confidence >= 0.80

## 5. Payload contract changes (Visibility Analytics)

Add a new contract block:

- analyticsData.amplificationInsights

Proposed shape:

```json
{
  "schemaVersion": "amplification-insights.v1",
  "generatedAt": "2026-05-13T10:30:00.000Z",
  "window": { "days": 28, "baselineDays": 84 },
  "lenses": {
    "reachBreadth": { "score": 62, "metrics": { "channelFamilyCoverageRate": 0.66, "segmentTouchpointCoverage": 0.58, "netQualifiedReach7d": 37 } },
    "mixEfficiency": { "score": 49, "metrics": { "cpqr": 12.3, "marginalLiftPerSpend": 0.91, "wastedSpendRate": 0.29 } },
    "audienceFit": { "score": 55, "metrics": { "segmentChannelFitIndex": 1.12, "fitGapRate": 0.31, "sampleSufficiencyRate": 0.57 } },
    "crowdingAdvantage": { "score": 44, "metrics": { "crowdingWeightedExposure": 0.68, "spendConcentrationHhi": 0.36, "underpricedChannelShare": 0.19 } },
    "learningVelocity": { "score": 52, "metrics": { "experimentCycleTimeDays": 12.0, "reallocationHalfLifeDays": 16.0, "evidenceToActionRate": 0.61 } }
  },
  "confidence": {
    "score": 0.63,
    "coverage": 0.74,
    "freshness": 0.79,
    "attributionIntegrity": 0.58,
    "sampleAdequacy": 0.55,
    "markingPrecision": 0.52
  },
  "channels": [
    {
      "channelFamily": "agentic_outbound",
      "channel": "whatsapp",
      "audience": "founder-led b2b",
      "qualifiedReach": 120,
      "spend": 90,
      "cpqr": 0.75,
      "marginalLiftPerSpend": 1.84,
      "crowdingIndex": 0.32,
      "fitScore": 0.78,
      "confidence": 0.66
    }
  ],
  "trend": {
    "days": 28,
    "series": [
      { "day": "2026-05-06", "amplificationRaw": 51, "amplificationFinal": 49, "confidence": 0.58 },
      { "day": "2026-05-13", "amplificationRaw": 57, "amplificationFinal": 55, "confidence": 0.63 }
    ]
  },
  "recommendedActions": [
    { "type": "reallocate", "description": "Shift 12% from crowded paid social to whatsapp + community" },
    { "type": "experiment", "description": "Run 14-day founder-message variant in low-crowding channel" },
    { "type": "stop", "description": "Pause channel segment with CPQR above threshold for 2 consecutive windows" }
  ]
}
```

## 6. File-by-file change plan

## 6.1 Contracts and defaults

1. src/contracts/analytics-data.mjs
- Add typedef for AmplificationInsights.
- Add defaultAmplificationInsights().
- Add amplificationInsights: defaultAmplificationInsights() to defaultAnalyticsData().

2. src/validation/schemas.mjs
- Add schema for amplificationInsights payload shape.
- Validate lens score ranges and confidence ranges.

## 6.2 Data assembly

3. src/api/user-cockpit-handler.mjs
- Build amplificationInsights in server pipeline.
- Start with deterministic derivation from available outboundStats, loopProof, recommendation outcomes, and distribution registry.
- Fail-open to defaults when data missing.

4. src/api/cockpit-data-api.mjs (if relevant in active path)
- Ensure amplificationInsights passes through the contract factory pipeline.

5. src/contracts/factory.mjs
- Add explicit amplificationInsights passthrough.

## 6.3 Scoring engine integration

6. src/scoring/factors/discoverability-factors.mjs
- Update AmplificationFactor.compute(input) to consume context signals from factor input:
  registryData + outboundStats + loopProof + recommendationOutcomes.
- Compute pillar scores for data comprehension, reach breadth/depth, and message comprehensiveness.
- Include pillar diagnostics and confidence composition in factor components.

7. src/scoring/audit/audit-trail.mjs
- Replace generic amplification opportunities with pillar-aware opportunities:
  - improve data comprehension
  - expand reach breadth/depth
  - improve message comprehensiveness

## 6.4 Drilldown API and UI

8. src/api/scoring-audit-api.mjs
- Extend factor drilldown payload for amplification with:
  - pipeline health marker (as context only)
  - channel scorecards
  - confidence and attribution chips
  - trend series
- Keep digest-first contract stable.

9. src/visualization/cockpit/modules/factor-drilldown.mjs
- Render amplification details as cards:
  - lens breakdown
  - top channel scorecards
  - confidence chips
  - recent trend mini timeline
- Preserve concise default digest and details-on-demand behavior.

## 6.5 Optional utility extraction

10. src/scoring/amplification-insights.mjs (new)
- Shared normalization, clipping, and formula helpers.
- Avoid duplicated math between API assembly and factor scoring.

## 7. Cross-worker source responsibilities

## 7.1 Matrikz

- decision and correlation authority
- attribution integrity denominator inputs

## 7.2 Visibility Marketing

- dispatch acceptance and channel lineage
- outbox and channel-level status summaries

## 7.3 Skrip

- channel execution outcomes
- normalized event families for consistent rate calculations

## 7.4 Visibility Analytics

- lens computation, confidence composition, rendering and recommendations

## 8. Rollout phases and gates

## Phase 0: contract and fallback safety

Deliver:

- amplificationInsights contract and defaults
- no scoring behavior change

Gate:

- zero regressions in current discoverability score output

## Phase 1: deterministic lens scoring (no external spend dependency)

Deliver:

- lens scores computed from existing telemetry
- amplification drilldown details rendered

Gate:

- confidence surfaced for all lens cards
- no null crashes on missing spend

## Phase 2: economics and crowding depth

Deliver:

- cpqr and marginal-lift with spend integration
- crowding index inputs and concentration diagnostics

Gate:

- reallocation recommendations confidence-gated

## Phase 3: segment fit and unknown-unknown probes

Deliver:

- audience segment fit matrix
- exploration tax controls and probe lifecycle tracking

Gate:

- evidence-to-action SLA tracking live

## 9. Guardrails

1. Never classify missing data as failure.
2. Label all proxy metrics explicitly.
3. Cap automated recommendation strength when confidence < threshold.
4. Keep human override visible for all high-impact reallocations.
5. Maintain anti-double-count boundaries between amplification and engageability.

## 10. Test plan

## 10.1 Unit tests

- src/scoring/factors/discoverability-factors.mjs
  - consumes amplificationInsights path
  - fallback path remains unchanged

- src/scoring/amplification-insights.mjs (new)
  - normalization bounds
  - formula outputs stable for fixed fixtures

- src/scoring/audit/audit-trail.mjs
  - lens-specific opportunity generation

## 10.2 API contract tests

- src/api/scoring-audit-api.mjs
  - amplification drilldown includes required fields
  - defaults returned when data absent

- src/api/user-cockpit-handler.mjs
  - amplificationInsights present in assembled payload

## 10.3 UI behavior tests

- drilldown renders digest without details expansion
- details include lens cards, confidence chips, trend
- no regressions in presence and qualification drilldowns

## 10.4 Validation commands

- npm run lint
- npm run type-check
- npm test

## 11. Open risks

1. Spend data incompleteness can distort cpqr in early environments.
2. Attribution integrity may lag if correlation propagation is inconsistent.
3. Segment-level fit may be noisy without sample sufficiency gates.

Mitigation:

- confidence modulation and explicit proxy tags in UI.

## 12. Definition of done for v1

v1 is done when:

1. amplificationInsights contract is live and backward compatible.
2. amplification factor scoring consumes lens model with fallback safety.
3. drilldown exposes lens-level clarity, channel scorecards, confidence chips, and trend.
4. recommendations are confidence-gated and anti-crowding aware.
5. test and lint suites pass on touched surfaces.
