# Data Health Attribution - Current State Evidence (2026-05-15)

## Scope

This inventory captures what is currently implemented and verified across the attribution/data-health path, with explicit boundary ownership and confidence.

## Confidence Legend

- verified: inspected in source/schema and directly tied to active code path
- inferred: indicated by naming/logging but not fully validated end-to-end in this pass

## Evidence Table

| Capability | Current State | Boundary Owner | Evidence | Confidence |
| --- | --- | --- | --- | --- |
| Request attribution normalization | visitorId, outboundRef, utm_source/medium/campaign/content, referrer, country are normalized in one helper | visibility-analytics | src/shared/attribution.mjs | verified |
| Visitor identity persistence | visitor ID generation/resolution and cookie builder implemented | visibility-analytics | src/shared/attribution.mjs | verified |
| Outbound first-touch handling | outboundRef cookie takes precedence over query param to preserve first-touch | visibility-analytics | src/shared/attribution.mjs | verified |
| Audit completion attribution forwarding | audit.completed emits attribution fields into platform events | visibility-analytics | src/api/marketing/free-audit-handler.mjs | verified |
| Audit lead persistence fields | audit_leads includes email_source and referrer plus lifecycle fields | visibility-analytics | migrations/0004_audit_leads.sql | verified |
| Lead source persistence fields | lead_sources includes source/source_url/status lifecycle and batch tracking | visibility-analytics | migrations/0016_lead_sources.sql | verified |
| Marketing CRM normalized attribution columns | marketing_contacts has source + affiliate_code plus extensible metadata | visibility-marketing | visibility-marketing/packages/marketer/migrations/0001_init.sql | verified |
| Campaign UTM model | campaigns table stores utm_source/medium/campaign/content/term and redirect route applies params | visibility-marketing | visibility-marketing/packages/marketer/migrations/0001_init.sql, visibility-marketing/packages/marketer/src/routes/campaigns.ts | verified |
| Outbound conversion attribution handling | outbound conversion handler updates contact state and records conversion attribution metadata | visibility-marketing | visibility-marketing/packages/marketer/src/events/outbound-events.ts | verified |
| Telemetry event storage by tenant | events table stores tenant_id, correlation_id, source_worker, channel, event_type | visibility-analytics | migrations/0029_telemetry_events.sql | verified |
| Telemetry DLQ/retry visibility | dlq_events and event_retries exist for quality/debug | visibility-analytics | migrations/0029_telemetry_events.sql | verified |
| Cross-worker source lineage | source_worker is modeled and queryable in telemetry store | visibility-analytics | migrations/0029_telemetry_events.sql | verified |
| Data Health UI detail rendering from scorecard | bucket details render from encoded scorecard payload on click | visibility-analytics | src/visualization/cockpit/modules/data-health-interaction.mjs | verified |
| Data Health dummy-state framing | mock/dummy behavior and panel wiring present (non-production data semantics) | visibility-analytics | src/scoring/data-health/data-health-scoring.mjs, src/visualization/cockpit/components/data-health-scorer.mjs | inferred |

## Boundary Health Summary

### Healthy boundaries
- Attribution normalization is centralized in analytics helper layer.
- Marketing ownership of campaign and CRM primitives is clear.
- Telemetry storage and lineage visibility are analytics-owned and tenant-scoped.

### Boundary stress points
- Attribution details are frequently serialized into metadata blobs in marketing CRM instead of normalized relational touch records.
- Conversion linkage exists, but canonical multi-touch credit outputs are not yet represented as first-class entities.
- Data Health scoring has evidence inputs, but explainable attribution-credit lineage for score deltas is incomplete.

## Immediate Evidence Completion Tasks

- Verify Data Health dummy provenance flags are surfaced consistently in API payload and UI metadata.
- Produce one tenant correlation trace showing signal -> decision -> dispatch -> execution -> outcome with attribution fields present at each stage.
- Confirm where contact key canonicalization occurs (email hash, visitorId, tenant scope) before introducing new attribution tables.