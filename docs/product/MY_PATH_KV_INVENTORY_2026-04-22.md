# /my Path KV Inventory and Hardening Plan

Date: 2026-04-22
Scope: `/my` as primary path, plus directly coupled `/api/my/*` endpoints used by cockpit UX.

## 1) What Was Investigated

Primary handlers:
- `src/workers/user-cockpit.mjs`
- `src/workers/cockpit-data-api.mjs`
- `src/workers/recommendations-api.mjs`
- `src/workers/index-notification.mjs` (`/my`, `/api/my/cockpit-data`, `/api/my/recommendations`, `/api/my/growth-plan`)

Supporting key/contract modules:
- `src/workers/cockpit-extraction-state.mjs`
- `src/workers/cockpit-precompute.mjs`
- `src/tenancy/site-tenant-resolution.mjs`
- `src/oauth/token-manager.mjs`
- `src/workers/session.mjs`
- `src/ai/visibility-growth-planner.mjs`
- `src/config/ttl.mjs`
- `src/config/cockpit-cache-constants.mjs`
- `src/workflows/step-registry.mjs`

## 2) /my Data Flow (Before, During, After Enrichment)

### Before Enrichment (entry + identity + baseline cache)
1. Session identity resolved from `session:{id}` (KV_SESSIONS or KV_ANALYTICS fallback).
2. OAuth access token loaded from `{siteId}:oauth:{provider}:tokens` where `siteId` for `/my` is `user:{email}`.
3. User context loaded:
   - `user-settings:{tenant.siteId}:{email}`
   - `user:{email}:selected-site`
   - `user:{email}:available-sites`
   - `user:{email}:first-run-seen`
4. Consolidated cache checked:
   - `user:{email}:latest-consolidated`

### During Enrichment (fetch/compute/cache)
1. Extraction lock acquired by variant (site+days):
   - `user:{email}:gsc-extraction-lock:{variantHash}`
2. On miss/refresh, GSC data fetched, then consolidated written:
   - `user:{email}:latest-consolidated`
3. Tenant mirror write for downstream tenant-scoped pipelines:
   - `latest-consolidated` (written through `tenant.kvPut`)
4. Optional background AI summary written:
   - `user:{email}:latest-ai-result`
   - `user:{email}:ai-analysis-status`
5. Precompute pipeline (render payload cache) written in background:
   - `user:{email}:precomputed-insights:{variantHash}` (or base key if variant omitted)

### After Enrichment (read-side materialization)
1. `/my` render reads user-scoped AI/cache and tenant-scoped enrichment outputs.
2. `/api/my/recommendations` reads:
   - precomputed cache first,
   - short-lived ranked cache second,
   - then recomputes from consolidated + aiResult fallback.
3. `/api/my/growth-plan` reads/writes plan snapshots in KV_HISTORY:
   - `growth-plan:user:{email}`
   - `growth-history:user:{email}`

## 3) Inventory: Keys Touched by /my Primary Path

## 3.1 Auth and Session Layer

| Key Pattern | Namespace | Used By | R/W | TTL | Purpose | Notes |
|---|---|---|---|---|---|---|
| `session:{sessionId}` | KV_SESSIONS (or KV_ANALYTICS fallback) | `session.mjs`, `/my` auth gate | R/W/D | `TTL.SESSION` (30d) | Logged-in user session | Critical entry key |
| `remember:{rememberId}` | KV_SESSIONS (or KV_ANALYTICS fallback) | `session.mjs` | R/W | `TTL.REMEMBER_ME` (90d) | Remembered login identity | Not analytics; auth UX |
| `user:{email}:oauth:{provider}:tokens` | KV_ANALYTICS | `token-manager.mjs` via `OAuthIntegration` | R/W | `TTL.OAUTH_TOKEN` (1y) | OAuth token bundle | `/my` siteId uses `user:{email}` |
| `user:{email}:oauth:{provider}:metadata` | KV_ANALYTICS | `token-manager.mjs` | R/W | `TTL.OAUTH_TOKEN` | OAuth metadata | Managed by token manager |
| `user:{email}:oauth:{provider}:refresh-state` | KV_ANALYTICS | `token-manager.mjs` | R/W | `TTL.OAUTH_TOKEN` | Refresh state tracking | Managed by token manager |

## 3.2 User-Scoped Cockpit Working Set (/my)

| Key Pattern | Namespace | Used By | R/W | TTL | Phase | Purpose |
|---|---|---|---|---|---|---|
| `user:{email}:selected-site` | KV_ANALYTICS | `user-cockpit.mjs`, `cockpit-data-api.mjs` | R/W | `TTL.OAUTH_TOKEN` | Before | Persist chosen GSC property |
| `user:{email}:available-sites` | KV_ANALYTICS | `user-cockpit.mjs` | R/W | `TTL.OAUTH_TOKEN` | Before | Cached site list for picker |
| `user-settings:{tenant.siteId}:{email}` | KV_ANALYTICS | `/my` settings load | R | `TTL.USER_SETTINGS` writer-dependent | Before | Integrations/config flags |
| `user:{email}:latest-consolidated` | KV_ANALYTICS | `/my`, `/api/my/cockpit-data`, `/api/my/recommendations`, growth-plan generate | R/W | typically `TTL.CONSOLIDATED_DATA` (7d), one path uses `TTL.AI_RECOMMENDATIONS` | Before/During/After | Core cached analytics payload |
| `user:{email}:first-run-seen` | KV_ANALYTICS | `user-cockpit.mjs` | R/W | `TTL.OAUTH_TOKEN` | After | One-time banner suppression |
| `user:{email}:latest-ai-result` | KV_ANALYTICS | `/my`, `/api/my/cockpit-data`, `/api/my/recommendations` | R/W | `TTL.AI_WELCOME_RESULT` (3d) | During/After | AI text + parsed recommendations |
| `user:{email}:latest-pagespeed` | KV_ANALYTICS | `/my` | R | writer-dependent | After | User-scoped page speed cache |
| `user:{email}:ai-analysis-status` | KV_ANALYTICS | `/my` | R/W | `TTL.COUPON_USAGE` (1y) | During/After | Tracks onboarding AI completion |

## 3.3 Cockpit Extraction and Precompute Control

| Key Pattern | Namespace | Used By | R/W | TTL | Purpose |
|---|---|---|---|---|---|
| `user:{email}:gsc-extraction-lock:{variantHash}` | KV_ANALYTICS | `acquireExtractionLock/releaseExtractionLock` | R/W | `COCKPIT_CACHE.EXTRACTION_LOCK_TTL_SECONDS` (45s) | Prevent concurrent extraction races |
| `user:{email}:precomputed-insights` | KV_ANALYTICS | precompute load/write (non-variant path) | R/W | `TTL.PRECOMPUTE` (4h) | Precomputed render payload |
| `user:{email}:precomputed-insights:{variantHash}` | KV_ANALYTICS | precompute load/write (variant path) | R/W | `TTL.PRECOMPUTE` (4h) | Site/days-specific precompute |
| `user:{email}:ranked-recommendations` | KV_ANALYTICS | `recommendations-api.mjs` | R/W | `TTL.CACHE_SHORT` (5m) | Fast cache of ranked serialized list |

## 3.4 Tenant-Scoped Fallback Enrichment Read Set (Loaded by /my)

These are read through `analyticsTenant.kvGet/historyGet/historyList` when site matches tenant context.

| Key Pattern | Namespace | Used By `/my` | R/W | Typical Producer |
|---|---|---|---|---|
| `latest-opportunities` | tenant KV_ANALYTICS prefix | R | R | workflow deep-analysis |
| `latest-clusters` | tenant KV_ANALYTICS prefix | R | R | workflow deep-analysis |
| `latest-content-audit` | tenant KV_ANALYTICS prefix | R | R | content audit workflow |
| `latest-content-rewrites` | tenant KV_ANALYTICS prefix | R | R | content rewrite workflow |
| `latest-serp-analysis` | tenant KV_ANALYTICS prefix | R | R | serp workflow |
| `latest-indexing` | tenant KV_ANALYTICS prefix | R | R | indexing workflow |
| `latest-backlinks` | tenant KV_ANALYTICS prefix | R | R | backlink workflow |
| `backlink-trends` | tenant KV_ANALYTICS prefix | R | R | backlink workflow |
| `latest-content-briefs` | tenant KV_ANALYTICS prefix | R | R | content briefs workflow |
| `latest-anomalies` | tenant KV_ANALYTICS prefix | R | R | anomaly workflow |
| `latest-trends` | tenant KV_ANALYTICS prefix | R | R | deep-analysis workflow |
| `latest-intent-analysis` | tenant KV_ANALYTICS prefix | R | R | intent workflow |
| `latest-predictions` | tenant KV_ANALYTICS prefix | R | R | predictive workflow |
| `latest-insights-engine` | tenant KV_ANALYTICS prefix | R | R/W by insights jobs | insights engine cache |
| `latest-link-prospects` | tenant KV_ANALYTICS prefix | R | R/W by prospect job | link prospect cache |
| `weekly-mission:{weekKey}` | tenant KV_HISTORY prefix | R | R/W by mission process | weekly state cross-device sync |
| `recommendations:{id}` (history list prefix) | tenant KV_HISTORY prefix | R | R/W by recommendation pipelines | recommendation batches |

Note: `/my` explicitly avoids unscoped fallback for insights/link prospects in current logic.

## 3.5 Adjacent /api/my Endpoints Coupled to Cockpit UX

| Endpoint | Key Patterns | Notes |
|---|---|---|
| `/api/my/cockpit-data` | same `user:{email}:selected-site`, `user:{email}:latest-consolidated`, `user:{email}:latest-ai-result`, optional tenant mirror write | JSON hydration path for cockpit |
| `/api/my/recommendations` | `user:{email}:precomputed-insights*`, `user:{email}:ranked-recommendations`, `user:{email}:latest-consolidated`, `user:{email}:latest-ai-result` | lazy-load all recommendations |
| `/api/my/growth-plan` | `growth-plan:user:{email}`, `growth-history:user:{email}` in KV_HISTORY | growth module bound to user scope |
| `/api/my/growth-plan/generate` | reads `user:{email}:latest-consolidated` first | refuses generation without consolidated data |
| `/api/my/nav-event` | writes journey telemetry via `logJourneyEvent` (`journey:*`) | observability/event feed |

## 4) Current Storage Strategy (What Works)

1. Layered cache model is good:
   - Consolidated raw cache (user scope)
   - Precompute cache (derived render payload)
   - Short TTL recommendation cache
2. Locking is present for extraction races.
3. Tenant mirror + tenant-scoped fallback allows richer data without blocking `/my`.
4. Fail-open behavior prevents hard failures when non-critical enrichment is unavailable.

## 5) Hazy Areas and Risks

1. Scope model is mixed (user-scoped keys and tenant-scoped fallback keys in one render path).
2. Some key families have multiple writers with different TTLs (`latest-consolidated` paths).
3. Precompute variant discipline is not fully uniform across all readers.
4. Historical compatibility fallbacks in other modules (outside strict `/my`) can reintroduce unscoped reads if copied.
5. No single machine-readable key contract catalog exists yet.

## 6) Improvement Plan (No Breakage, No Data Loss)

Guiding constraints:
- Keep existing keys live during migration.
- Never delete old keys before read parity is proven.
- Preserve data across before/during/after enrichment states.

### Phase A: Contract and Visibility (safe, no behavior change)
1. Create a key registry module (constants + JSON schema refs) for `/my` keys only.
2. Add structured telemetry on key source used (`user`, `tenant`, `precompute`, `fallback`).
3. Emit freshness metadata in payloads (`schemaVersion`, `computedAt`, `sourceKey`).

### Phase B: Dual-Read and Dual-Write (migration-safe)
1. For high-value keys (`latest-consolidated`, precompute, ai-result), write old and new canonical keys.
2. Read order:
   - New canonical key first
   - Legacy key second
   - Compute fallback last
3. Add read-hit counters to decide cutover readiness.

### Phase C: Enrichment-State Safety (before/during/after)
1. Before enrichment:
   - Require explicit state marker key, e.g. `...:enrichment-state` with values `none|running|ready|degraded`.
2. During enrichment:
   - Write temp keys (`...:inflight:*`) and only promote to `latest-*` on complete payload validation.
3. After enrichment:
   - Keep previous-good snapshot (`...:last-good`) for quick rollback on corruption.

### Phase D: Cutover and Cleanup
1. Cut over readers once hit-rate + parity checks pass.
2. Keep legacy writes for one TTL window beyond maximum data TTL.
3. Remove legacy reads only after no-hit observation window completes.

## 7) Practical Next Steps

1. Implement a `/my` key registry (`src/config/my-kv-keys.mjs`) with:
   - key builders
   - schema versions
   - expected TTL
2. Add a tiny validator wrapper for writes (must include `schemaVersion`, `writtenAt`).
3. Add one background audit endpoint to report orphan keys, mixed schema keys, and stale precompute variants.
4. Add non-destructive backfill job for missing metadata on active keys.

## 8) Short Decision Summary

- Keep current architecture direction: yes.
- Immediate change needed: key contract formalization and migration-safe dual-read/write.
- Biggest risk to fix first: mixed scope + inconsistent key discipline, not compute logic.
