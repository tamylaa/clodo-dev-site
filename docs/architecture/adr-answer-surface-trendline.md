# ADR: Answer Surface Ownership Trendline Contract

Status: Accepted (spec)
Date: 2026-03-23
Owners: Visibility Analytics - SERP Ownership

## Context
Current SERP ownership insights are largely point-in-time. Phase 3 requires grouped answer-surface trendlines to quantify ownership movement across GEO/AEO/AIO surfaces.

## Decision
Define a snapshot + aggregation contract stored in R2 and consumed by a scheduled aggregation job.

## Surface Taxonomy
Canonical grouped surfaces:
- `geo`: map pack, local intent geospatial blocks
- `aeo`: direct answers, featured snippets, PAA answer extraction
- `aio`: AI Overviews / generative answer modules

Optional additional groups may be added under versioned schema extensions.

## Snapshot Contract (v1)
Each run emits one snapshot document:
```json
{
  "schemaVersion": 1,
  "tenantId": "clodo-dev",
  "siteId": "visibility-analytics",
  "capturedAt": "2026-03-23T12:00:00.000Z",
  "window": "daily",
  "querySetId": "core-brand-us",
  "groups": {
    "geo": {
      "owned": 43,
      "eligible": 100,
      "share": 0.43
    },
    "aeo": {
      "owned": 27,
      "eligible": 95,
      "share": 0.2842
    },
    "aio": {
      "owned": 11,
      "eligible": 60,
      "share": 0.1833
    }
  },
  "dimensions": {
    "country": "US",
    "device": "mobile"
  }
}
```

## R2 Key Schema
Bucket: existing analytics R2 bucket

Paths:
- Raw snapshots: `ownership/v1/snapshots/{tenantId}/{siteId}/{yyyy}/{mm}/{dd}/{timestamp}-{querySetId}.json`
- Daily rollups: `ownership/v1/rollups/daily/{tenantId}/{siteId}/{yyyy}/{mm}/{dd}.json`
- Weekly rollups: `ownership/v1/rollups/weekly/{tenantId}/{siteId}/{isoWeek}.json`
- Monthly rollups: `ownership/v1/rollups/monthly/{tenantId}/{siteId}/{yyyy}-{mm}.json`

All writes are append-only for snapshots; rollups are idempotent overwrite for target period.

## Aggregation Job
Trigger: Cloudflare Scheduled Worker (daily)

Responsibilities:
1. Enumerate previous period snapshots for each tenant/site/query set.
2. Validate schema version and required group fields.
3. Aggregate by grouped surfaces (`geo`, `aeo`, `aio`) and dimensions.
4. Emit rollups with stats:
   - ownership share
   - delta vs prior period
   - sample count
   - confidence hint

Rollup schema (excerpt):
```json
{
  "schemaVersion": 1,
  "period": "daily",
  "periodKey": "2026-03-23",
  "tenantId": "clodo-dev",
  "siteId": "visibility-analytics",
  "groups": {
    "geo": { "share": 0.43, "delta": 0.02, "samples": 100 },
    "aeo": { "share": 0.28, "delta": -0.01, "samples": 95 },
    "aio": { "share": 0.18, "delta": 0.03, "samples": 60 }
  }
}
```

## Data Quality and Guardrails
- Reject snapshots missing mandatory groups.
- Enforce `eligible >= owned` and `0 <= share <= 1`.
- Keep aggregation pure and deterministic (no external API calls).
- Cap scan window per run; resume with cursor if needed.

## Consequences
Positive:
- Enables historical ownership trendlines needed for Phase 3 completion.
- Provides stable versioned contract for dashboards and recommendation logic.

Trade-offs:
- Requires scheduled storage management and retention policies.
- Introduces schema evolution responsibilities (`v2+` migration path).
