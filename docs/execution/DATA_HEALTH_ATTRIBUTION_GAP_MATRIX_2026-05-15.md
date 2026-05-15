# Data Health Attribution - Gap Matrix (2026-05-15)

## Purpose

Translate current-state evidence into implementation gaps that block reliable Data Health improvement attribution.

## Gap Matrix

| Gap ID | Missing Capability | Impacted Buckets | Severity | Owner | Required Change |
| --- | --- | --- | --- | --- | --- |
| G1 | Canonical touchpoint ledger table is missing | Free, Paid, Partner, Referred, Responsive | critical | visibility-analytics | Add tenant-scoped touchpoint table with channel/source/utm/ref/outcome linkage keys |
| G2 | Canonical conversion events table for attribution joins is missing | Paid, Partner, Referred, Responsive | critical | visibility-marketing + visibility-analytics contract | Add conversion event schema and deterministic join keys to touch ledger |
| G3 | Attribution credit outputs are not first-class persisted entities | All buckets | high | visibility-analytics | Add credit snapshot table with model, weights, confidence, and timestamp |
| G4 | Attribution policy contracts (lookback/decay/model) are not codified in one place | All buckets | high | visibility-analytics | Add explicit policy definitions and model metadata in event payload + scoring context |
| G5 | Metadata-only attribution persistence in CRM limits queryability | Paid, Partner, Referred | high | visibility-marketing | Normalize minimal attribution dimensions while retaining metadata for extensibility |
| G6 | Data Health score delta explainability does not expose weighted attribution lineage | All buckets | high | visibility-analytics | Extend scoring explanation payload with source counts, weights, caveats |
| G7 | Cockpit does not present side-by-side current-state vs improved-state attribution quality | All buckets | medium | visibility-analytics | Add state panel and confidence/caveat badges |
| G8 | End-to-end tenant proof with shared correlation ID across workers is not yet persisted as acceptance artifact | All buckets | high | cross-worker shared | Add reproducible smoke trace and report artifact |
| G9 | Attribution completeness drift alerting is not tied directly to Data Health impact | All buckets | medium | visibility-analytics | Add completeness thresholds and alerts mapped to bucket confidence |

## Resolution Order

### P0
- G1, G2, G3, G4

### P1
- G5, G6, G8

### P2
- G7, G9

## Acceptance Criteria by Gap

### G1 accepted when
- touch records can be queried by tenant + contact key + time window
- each touch has channel/source and confidence

### G2 accepted when
- conversions are queryable with deterministic touch join keys
- conversion type and value are explicit fields

### G3 accepted when
- each conversion has one or more persisted credit rows
- model metadata and computed_at are stored

### G4 accepted when
- scoring run can emit policy/model metadata used for attribution
- model selection is deterministic and auditable

### G5 accepted when
- key attribution dimensions are queryable without metadata JSON parsing

### G6 accepted when
- UI/API can explain why Data Health changed using attributed evidence

### G7 accepted when
- cockpit renders current-state quality and improved-state quality with confidence

### G8 accepted when
- one trace artifact demonstrates shared correlation completeness across phases

### G9 accepted when
- alerting triggers on completeness degradation and references bucket impact