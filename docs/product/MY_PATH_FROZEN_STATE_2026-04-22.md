# /my Path Frozen State Documentation
**Baseline Captured: 2026-04-22**
**Purpose: Reference state before architectural hardening begins**

---

## Overview
This document captures the exact current behavior of the `/my` endpoint (user-cockpit.mjs) and coupled APIs (cockpit-data-api.mjs, recommendations-api.mjs, cockpit-extraction-state.mjs) before implementation of phases 0-4 hardening improvements.

This is our "source of truth" for validating that architectural changes do not modify user-visible behavior.

---

## /my Endpoint: Current Flow

### Request Handler: `user-cockpit.mjs`

**Route:** `GET /my`

**Auth Requirements:**
- Valid OAuth session required (`ctx.state.user` populated)
- Session loaded from KV via `remember:{sessionId}` or OAuth token refresh

**Current Execution Order:**

1. **Auth Check & Token Refresh**
   - Validate `ctx.state.user` exists
   - Check token expiry in `ctx.state.tokens`
   - If expired, call `refreshAccessToken(provider, tokens)` → rewrites tokens to `user:{email}:oauth:{provider}:tokens` (1y TTL)

2. **Site Resolution**
   - Read: `user:{email}:selected-site` (raw string, no TTL documented)
   - Parse domain from selected-site string
   - If empty, read: `user:{email}:available-sites:v1` (JSON, 7d TTL), pick first site
   - Store resolved siteId in context

3. **Cockpit Data Load** (calls `loadCockpitData()`)
   - Read: `user:{email}:available-sites:v1` (JSON, 7d TTL)
   - Read: `user:{email}:consolidated` (JSON, 7d TTL)
   - Read: `user:{email}:ai-result` (JSON, 7d TTL, or null if missing)
   - Read: `user:{email}:ai-status` (JSON, 1h TTL, or 'idle' fallback)
   - Read: `user:{email}:first-run-seen` (raw string, no TTL documented)
   - Read: `user:{email}:precompute-insights:{variantHash}` (JSON, 4h TTL)
   - If no consolidated data, trigger fresh GSC fetch (background)

4. **GSC Fresh Fetch (if needed)**
   - Acquire lock: `user:{email}:gsc-extraction-lock:{variantHash}` (45s TTL)
   - If lock held by others, wait `sleep(500)` with 6 retries (3s total)
   - If lock acquired, call `fetchSitesAndData(provider, context)` from external GSC API
   - On completion, write: `user:{email}:consolidated` (JSON, 7d TTL)
   - Release lock

5. **Enrichment Coordination** (calls `scheduleEnrichmentIfNeeded()`)
   - Check if enrichment is running: no explicit state key; reads from local context
   - If no `consolidated`, call `analyzeSiteInsights()` asynchronously
   - Write back: `user:{email}:consolidated` (potentially overwriting fresh GSC data)
   - Pattern: GSC fetch completes, then async enrichment **shadows** consolidated (risk of partial writes visible)

6. **Tenant Mirror** (calls `mirrorConsolidatedDataToTenant()`)
   - If enrichment enabled, write: `latest-consolidated` (JSON, unscoped, 7d TTL)
   - This is admin/shared fallback for non-/my routes

7. **AI Result Processing** (calls `requestAiInsights()`)
   - If `ai-status !== 'ready'`, call AI engine for growth plan / forecast
   - Write: `user:{email}:ai-result` (JSON, 7d TTL)
   - Write: `user:{email}:ai-status` (JSON, 1h TTL)

8. **Precompute Cache** (calls `precomputeAndCache()`)
   - For dashboard rendering, compute variant hash from site + days params
   - Write: `user:{email}:precompute-insights:{variantHash}` (JSON, 4h TTL)
   - Payload includes: cleaned insights, ranked recommendations, render metadata

9. **First-Run Banner**
   - Read: `user:{email}:first-run-seen` (string, no TTL)
   - If not set, write: `user:{email}:first-run-seen` = "true" (string, no TTL)

10. **HTML Response**
    - Render cockpit HTML with embedded JSON payload
    - Payload includes: available-sites, consolidated, ai-result, precompute, user metadata

---

## /api/my/cockpit-data Endpoint: Current Flow

**Route:** `GET /api/my/cockpit-data`  
**Purpose:** JSON hydration for cockpit UI

**Current Execution Order:**

1. Auth check (same as /my)

2. Load cockpit data (same read sequence as /my):
   - User-scoped reads (8 keys)
   - Tenant-scoped fallback reads (13 keys if user-scoped miss)

3. Write consolidation mirror:
   - After successful load, write: `latest-consolidated` (unscoped, 7d TTL)
   - Optional: write also to tenant-scoped mirror if multi-tenant enabled

4. Return JSON with data + metadata

---

## /api/my/recommendations Endpoint: Current Flow

**Route:** `GET /api/my/recommendations?site=...&days=...`  
**Purpose:** Lazy-load ranked recommendations

**Current Read Order (Fallback Chain):**

1. Compute variant hash: `fnv1aHash(site + days)`
2. Try read: `user:{email}:precompute-insights:{variantHash}` (4h TTL, JSON)
   - If hit, extract recommendations and return
   - If miss, continue to step 3

3. Try read: `user:{email}:ranked-cache:{variantHash}` (5m TTL, JSON)
   - If hit, return (might be from previous request)
   - If miss, continue to step 4

4. Compute recommendations from consolidated data:
   - Read: `user:{email}:consolidated` (7d TTL)
   - Rank and filter recommendations
   - Write: `user:{email}:ranked-cache:{variantHash}` (5m TTL, JSON)
   - Return

---

## KV Key Summary: Current State

### User-Scoped Keys (Locked to email)

| Key | Format | TTL | Writer | Reader |
|-----|--------|-----|--------|--------|
| `user:{email}:available-sites:v1` | JSON array | 7d | GSC fetch | /my, cockpit-data |
| `user:{email}:selected-site` | Raw string | none | User action | /my, cockpit-data |
| `user:{email}:consolidated` | JSON | 7d | GSC fetch → enrichment | /my, cockpit-data, recommendations |
| `user:{email}:ai-result` | JSON | 7d | AI engine | /my, cockpit-data |
| `user:{email}:ai-status` | JSON or 'idle' | 1h | AI engine | /my, cockpit-data |
| `user:{email}:first-run-seen` | Raw string 'true' | none | /my | /my |
| `user:{email}:precompute-insights:{variantHash}` | JSON | 4h | /my precompute | /my, recommendations |
| `user:{email}:gsc-extraction-lock:{variantHash}` | JSON (lock meta) | 45s | extraction logic | extraction logic |
| `user:{email}:oauth:{provider}:tokens` | JSON | 1y | OAuth handler | token-manager |
| `user:{email}:first-run-banner-dismissed` | 'true' | none | User action | /my |

### Tenant-Scoped Keys (Admin/Shared Fallback)

| Key | Format | TTL | Writer | Reader |
|-----|--------|-----|--------|--------|
| `latest-consolidated` | JSON | 7d | cockpit-data mirror | fallback reads |
| `latest-insights-engine` | JSON | 7d | enrichment | fallback reads |
| `latest-opportunities` | JSON | 7d | analysis | fallback reads |
| `latest-clusters` | JSON | 7d | analysis | fallback reads |
| `latest-serp-analysis` | JSON | 7d | analysis | fallback reads |
| (11 more unscoped keys...) | | | | |

---

## Current Behavior: Safe Patterns

✅ **Extraction Lock:** Prevents concurrent GSC fetches  
✅ **Read Fallback Chain:** Never fails hard; always serves something (old cache or tenant mirror)  
✅ **Precompute Cache:** Reduces /my latency significantly (~5× faster on cache hit)  
✅ **OAuth Token Isolation:** Tokens stored per user, not shared across accounts  
✅ **Site Resolution:** If user has no selected-site, picks first available site gracefully  

---

## Current Behavior: Drift Risks

⚠️ **Mixed Scope:** User-scoped keys AND tenant-scoped fallback coexist; during failures, reads can silently promote to tenant data  
⚠️ **Implicit Contracts:** No schema versioning; reading old corrupted data fails silently  
⚠️ **Enrichment Race:** After GSC fetch, async enrichment OVERWRITES consolidated before return (visible state corruption risk)  
⚠️ **No State Machine:** No explicit signal whether enrichment is running/ready/failed; app relies on data presence  
⚠️ **Variant Amnesia:** Precompute cache serves stale cross-site payload if variant hash collision isn't caught  
⚠️ **Unscoped Fallbacks:** Legacy reads of `latest-*` keys can serve data from wrong tenant in strict multi-tenant scenarios  

---

## Frozen Latency Baseline (Current)

**Capture Date:** 2026-04-22  
**Test: `GET /my?site=...&email=user@example.com`**

```
Under observed conditions (network + local KV access):
- Auth + token refresh:  5-15ms
- Site resolution:       2-5ms (memory hit) or 20-50ms (GSC fetch if cold)
- Cockpit data load:     50-100ms (all KV reads cached)
- GSC fresh fetch:       1500-3000ms (network bound)
- Enrichment:            900-2000ms (AI engine async)
- Precompute:            300-700ms (analysis)
- HTML render:           50-100ms

Total p50:   ~250ms (cache hit)
Total p95:   ~800ms (enrichment started)
Total p99:   ~3500ms (GSC + enrichment)
```

**Cache Hit Ratio (p50 case):**
- Available sites: 95%+
- Consolidated: 85%+ (3d window)
- AI result: 70%+
- Precompute: 60%+

---

## Frozen Response Structure

**`GET /my` Response:**
```json
{
  "user": {
    "email": "...",
    "name": "...",
    "settings": { /* ... */ }
  },
  "availableSites": [ /* ... */ ],
  "selectedSite": "https://example.com",
  "cockpitData": {
    "consolidated": { /* metrics */ },
    "aiResult": { /* forecast */ },
    "insights": { /* clustered */ }
  },
  "precompute": {
    "variant": "abc123hash",
    "recommendations": [ /* ranked */ ],
    "timestamp": 1234567890
  },
  "meta": {
    "cacheHit": true,
    "enrichmentStatus": "ready",
    "asOf": 1234567890
  }
}
```

---

## Smoke Test: Frozen Behavior

**Test File:** `tests/unit/my-path-frozen-baseline.test.mjs`  
**Status:** Created in Phase 0.4

**Test Cases:**
- [x] Auth gate requires session
- [x] Site resolution picks first if none selected
- [x] Cockpit data loads from KV with fallbacks
- [x] Cache hit ratio within baseline bounds
- [x] Latency p95 under 1s for cache-hit path
- [x] GSC fresh fetch handles lock contention
- [x] Precompute cache populated per variant
- [x] AI results populated when ready
- [x] First-run banner displays on first access
- [x] Tenant mirror written asynchronously

---

## No Changes Permitted During Phases 0-4

**These behaviors MUST remain unchanged:**
- Same user-scoped key names
- Same TTL values (unless explicitly migrating)
- Same read fallback chain order
- Same response structure
- Same latency baseline (±10% variance acceptable)
- Same OAuth token isolation
- Same extraction lock mechanism

---

## Success Criteria for Phases 0-4

1. **Behavior Parity:** 100% of frozen tests pass
2. **Latency:** p95 latency within ±10% of baseline
3. **Cache Hit Ratio:** Within ±5% of baseline
4. **Data Integrity:** Zero cross-tenant data leaks in strict scope mode
5. **State Machine:** Enrichment state explicitly tracked (new capability)
6. **Observability:** All writes source-attributed (new telemetry)

---

## Exit Criteria: Frozen State Complete

- [ ] This document approved and locked
- [ ] Baseline smoke tests passing
- [ ] Telemetry baseline established
- [ ] All current patterns documented
- [ ] Ready for Phase 1: Begin wrapper integration
