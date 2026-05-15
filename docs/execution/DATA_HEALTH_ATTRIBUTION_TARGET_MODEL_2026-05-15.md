# Data Health Attribution - Target Model and Additions (2026-05-15)

## Goal

Define the minimum new model surfaces required to preserve system boundaries and enable explainable Data Health improvement attribution.

## Canonical Entities

### 1) contact_attribution_touches (analytics-owned)

Purpose:
- Persist normalized touchpoints used by Data Health scoring and attribution models.

Core fields:
- touch_id (PK)
- tenant_id
- site_id
- contact_key (email hash or stable contact key)
- visitor_id
- outbound_ref
- channel
- source
- medium
- campaign
- content
- referrer
- country
- touch_ts
- confidence_score
- evidence_json
- created_at

### 2) contact_conversion_events (marketing write, analytics read)

Purpose:
- Persist conversion outcomes and allow deterministic joins to touches.

Core fields:
- conversion_id (PK)
- tenant_id
- site_id
- contact_key
- conversion_type
- conversion_value
- conversion_currency
- conversion_ts
- source_worker
- correlation_id
- evidence_json
- created_at

### 3) attribution_credit_snapshots (analytics-owned)

Purpose:
- Store model outputs linking conversions to touches.

Core fields:
- id (PK)
- tenant_id
- site_id
- conversion_id
- touch_id
- model_name
- lookback_days
- decay_policy
- credit_weight
- attribution_strength
- computed_at
- evidence_json

## Event Contract Additions

### attribution.touch_observed
- Required fields:
  - touchId
  - tenantId
  - contactKey
  - channel
  - source
  - touchTs

### attribution.conversion_observed
- Required fields:
  - conversionId
  - tenantId
  - contactKey
  - conversionType
  - conversionTs

### attribution.credit_computed
- Required fields:
  - tenantId
  - conversionId
  - touchId
  - modelName
  - creditWeight

## Data Health Integration Targets

### Scoring input extension
- Add attribution quality dimensions:
  - touchCoverageScore
  - conversionLinkageScore
  - modelConfidenceScore

### Explainability extension
- Add score explanation fields:
  - topAttributedSources
  - weightedContributionSummary
  - unresolvedAttributionCaveats

## Boundary Safety Rules

- Analytics writes touch and credit entities; reads conversion entities.
- Marketing writes conversion entities; does not compute global Data Health scores.
- Matrikz/skrip contribute evidence events only through contracts.

## Rollout Pattern

1. Add schema and contract support behind feature flag.
2. Start dual-write (existing + canonical).
3. Validate parity dashboards and bucket-level confidence.
4. Switch read path to canonical entities.
5. Keep metadata compatibility until deprecation window closes.

## Done Criteria

- Canonical entities are queryable and tenant-scoped.
- Contract validation enforces required fields.
- Data Health score output includes attribution explainability.
- Cockpit shows current-state and improved-state quality with caveats.