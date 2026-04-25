# Failure Stage Map (Phase 1 Detailed Forensics)

**Purpose**: Deterministic end-to-end validation of /my data pipeline with pass/fail criteria per stage.  
**Target**: clodoprod@gmail.com on https://visibility.clodo.dev.  
**Validation Method**: Probe each stage with explicit pass/fail signals and remediation hints.  
**Created**: 2026-04-25  

---

## Stage 1: Session and Auth Layer

### Validation Goal
Confirm session validity, lifecycle, and predictable failure modes across /my and /api/my/cockpit-data.

### Tests

#### T1.1: /my HTML response
- **Route**: GET /my (no query params, authenticated cookie)
- **Expected**: HTTP 200, valid HTML with `window.__cockpitData` or explicit loading state.
- **Failure Signal**: 401, 403, 500, or 200 with empty body.
- **Remediation Hint**: Check cookie validity, session TTL, auth gate logic.

#### T1.2: /api/my/cockpit-data API response (same session)
- **Route**: GET /api/my/cockpit-data (authenticated header or cookie, no query params)
- **Expected**: HTTP 200, valid JSON payload with `data` and `meta` keys.
- **Failure Signal**: 401, 403, 500, or 200 with `null` data.
- **Remediation Hint**: Check OAuth token state, API auth gate, token expiry lineage.

#### T1.3: Session mismatch detection
- **Route**: GET /my (valid cookie) + GET /api/my/cockpit-data (valid header)
- **Expected**: Both return consistent auth status and user context.
- **Failure Signal**: /my returns 200, /api/my returns 401 (or vice versa).
- **Remediation Hint**: Verify auth extraction logic is consistent across SSR and API paths, check session-to-bearer token bridge.

#### T1.4: Admin diagnostic bearer path
- **Route**: POST /admin/my-diagnostic (admin bearer token)
- **Expected**: HTTP 200, contains diagnostics for target user email.
- **Failure Signal**: 401, 403, 500, or 200 with incomplete diagnostics.
- **Remediation Hint**: Verify admin bearer extraction in enrichment-entry.mjs, check permission scoping.

### Current Evidence
- Probe 5 showed /my can return 200 while /api/my returns 401 (stale session artifacts observed).
- Admin diagnostic returns 200 with token-connected=True but empty data.

### Confidence Score
**Medium** (need authenticated live session with consistent SSR/API parity test).

---

## Stage 2: OAuth Token Layer

### Validation Goal
Confirm token state, refresh correctness, and lineage consistency for clodoprod@gmail.com.

### Tests

#### T2.1: Token read correctness
- **Route**: POST /admin/my-diagnostic (with forceRefresh=false)
- **Expected**: Response includes `TOKEN_CONNECTED=True` and valid token timestamp fields.
- **Failure Signal**: TOKEN_CONNECTED=False or null token timestamp.
- **Remediation Hint**: Verify token key location (user:email:oauth:gsc:tokens) and JSON schema.

#### T2.2: Token refresh lineage
- **Route**: POST /admin/my-diagnostic (with forceRefresh=true)
- **Expected**: Admin response includes `REFRESH_OUTCOME` in (success, partial, hard-fail, auth-fail, site-fail).
- **Failure Signal**: REFRESH_OUTCOME not present or REFRESH_OUTCOME=hard-fail without diagnostic hints.
- **Remediation Hint**: Check if token refresh was triggered, what error was returned, and whether retry was attempted.

#### T2.3: Token validity at extraction time
- **Route**: POST /admin/my-diagnostic (with token-refresh fields in response)
- **Expected**: Response includes token state timestamp, expiry, and last-refresh timestamp.
- **Failure Signal**: Token appears valid but GSC queries fail with 401/403.
- **Remediation Hint**: Token may be expired mid-extraction; add token revalidation loop in gsc-fetcher.

#### T2.4: Legacy fallback token path
- **Route**: POST /admin/my-diagnostic (with audit for legacy token read)
- **Expected**: If primary token missing, system falls back to legacy token with audit trail.
- **Failure Signal**: Token not found and no legacy fallback attempted.
- **Remediation Hint**: Verify legacy token key location and fallback logic in oauth handler.

### Current Evidence
- Probe 1 showed TOKEN_CONNECTED=True but GSC_COMPLETE=False and all dimensions missing.
- No token timestamp fields captured in current response payload.

### Confidence Score
**Low** (need token read and refresh telemetry in admin response).

---

## Stage 3: Site Resolution Layer

### Validation Goal
Confirm selected-site persistence, available-sites inventory, and live-gsc fallback behavior.

### Tests

#### T3.1: Available sites inventory source
- **Route**: POST /admin/my-diagnostic (with switchSite=true)
- **Expected**: Response includes `AVAILABLE_SITES_SOURCE` in (live-gsc, cached-kv) with site count.
- **Failure Signal**: AVAILABLE_SITES_SOURCE not present or source mismatch across repeated calls.
- **Remediation Hint**: Check KV key user:email:available-sites, TTL, and fallback to live fetch logic.

#### T3.2: Selected site persistence
- **Route**: POST /admin/my-diagnostic (with siteUrl=https://visibility.clodo.dev, switchSite=true)
- **Expected**: Response includes `SITE_SELECTED=https://visibility.clodo.dev` and stored at user:email:selected-site.
- **Failure Signal**: SITE_SELECTED not matching requested siteUrl or missing from KV.
- **Remediation Hint**: Verify site resolution logic and KV write in site-tenant-resolution.mjs.

#### T3.3: Site variant normalization
- **Route**: POST /admin/my-diagnostic (with siteUrl variants: https://www.clodo.dev, sc-domain:clodo.dev, https://visibility.clodo.dev)
- **Expected**: All variants resolve to same canonical site representation with consistency metadata.
- **Failure Signal**: Variants resolve to different internal representations or produce different data outputs.
- **Remediation Hint**: Verify site normalization function ensures sc-domain, https-root, and www-stripping consistency.

#### T3.4: Live-gsc fallback trigger
- **Route**: POST /admin/my-diagnostic (with available-sites KV cache cleared or expired)
- **Expected**: System falls back to live GSC site list fetch with audit trail in response.
- **Failure Signal**: System returns cached empty list or fails silently without fallback attempt.
- **Remediation Hint**: Verify fallback trigger in site-resolution logic and error handling.

### Current Evidence
- Probe 1 showed SOURCE=cached-kv (stale inventory suspected).
- Probe 3 showed all site variants returned same zero-data result.

### Confidence Score
**Medium** (need live site-fetch validation and source audit in response).

---

## Stage 4: Data Extraction Layer (GSC Queries)

### Validation Goal
Capture per-dimension query outcomes, distinguish failure types, and validate 9-dimension completeness.

### Tests

#### T4.1: Per-dimension success/failure (all 9 queries)
- **Route**: POST /admin/my-diagnostic (with forceRefresh=true)
- **Expected**: Response includes per-dimension summary in `QUERY_DIAGNOSTICS` with each dimension showing:
  - `dimension_name`: (queries, pages, searches, countries, dates, devices)
  - `status`: (success, timeout, 401, 403, 404, 429, 500, other)
  - `record_count`: (N or 0 if failure)
  - `request_id`: (for replay/audit)
- **Failure Signal**: QUERY_DIAGNOSTICS not present, or all dimensions show status=other without detail.
- **Remediation Hint**: Verify queryDiagnostics construction in gsc-fetcher.mjs (already implemented, needs live test).

#### T4.2: Timeout vs permanent failure detection
- **Route**: POST /admin/my-diagnostic (with days=90, monitor extraction time)
- **Expected**: Response shows which dimensions succeeded and which failed with categorized error.
- **Failure Signal**: All dimensions show same error without distinguishing timeout (retry candidate) from 401 (auth repair needed).
- **Remediation Hint**: Verify _classifyFailure logic is applied and returned in response.

#### T4.3: Days window consistency
- **Route**: POST /admin/my-diagnostic (with days in [28, 90, 180, 365])
- **Expected**: All windows show consistent per-dimension query outcomes (all succeed or all fail for each dimension).
- **Failure Signal**: Days window affects outcome inconsistently (e.g., 28d succeeds, 90d fails).
- **Remediation Hint**: Verify GSC API call is identical across windows and endpoint doesn't have hidden limits.

#### T4.4: All-dimensions-failed detection
- **Route**: POST /admin/my-diagnostic (with token known to be expired)
- **Expected**: Response includes `REFRESH_OUTCOME=hard-fail` with per-dimension failures shown.
- **Failure Signal**: REFRESH_OUTCOME=success when all dimensions failed (indicates hard-fail guard not active).
- **Remediation Hint**: Verify hard-fail guard in enrichment-entry.mjs _summarizeConsolidated logic (already implemented, needs live test).

### Current Evidence
- Probe 1 showed MISSING_DIMS count=9 (all dimensions missing).
- No per-dimension error details captured in baseline response.

### Confidence Score
**High** (per-dimension diagnostics now instrumented, needs live validation probe).

---

## Stage 5: Consolidation and Materialization Layer

### Validation Goal
Confirm gsc._meta propagation, schema versioning, and payload lockability.

### Tests

#### T5.1: gsc._meta completeness in consolidated payload
- **Route**: GET /api/my/cockpit-data (after forced refresh)
- **Expected**: Response payload includes `gsc._meta` with:
  - `queryDiagnostics`: per-dimension success/failure array
  - `failureCount`, `successCount`, `allDimensionsFailed` flags
  - `extractedAt`, `requestId`
- **Failure Signal**: gsc._meta missing or incomplete, or _meta fields null.
- **Remediation Hint**: Verify gsc._meta is constructed in fetchGSCData and propagated into stampConsolidatedPayload.

#### T5.2: Consolidated payload schema version and classification
- **Route**: GET /api/my/cockpit-data (check response meta fields)
- **Expected**: Response includes `meta.schemaVersion` and `meta.payloadClass` in (full, partial, empty, stale).
- **Failure Signal**: schema not present or payloadClass not set.
- **Remediation Hint**: Verify schema versioning in cockpit-materialization and payloadClass computation.

#### T5.3: Lock behavior and pending extraction
- **Route**: Two simultaneous POST /admin/my-diagnostic (forceRefresh=true) from different sessions
- **Expected**: One acquires lock (succeeds), other waits or gets retryAfter with lock-owner info.
- **Failure Signal**: Both proceed in parallel (race condition) or both fail to acquire lock.
- **Remediation Hint**: Verify Durable Object lock logic in extraction state management.

#### T5.4: Write-back consistency
- **Route**: POST /admin/my-diagnostic (watch KV writes via wrangler CLI)
- **Expected**: After refresh, user:email:latest-consolidated key is updated with new timestamp and refresh outcome.
- **Failure Signal**: KV not updated, or update contains zero counters but outcome=success.
- **Remediation Hint**: Verify KV write logic respects hard-fail guard and doesn't write full-failure payloads.

### Current Evidence
- Probe 1 showed gsc._meta not present in baseline response.
- Probe 4 showed KV key exists but no timestamp or metadata visible in CLI output.

### Confidence Score
**Medium** (need KV read with metadata and post-refresh comparison).

---

## Stage 6: Cache + KV Persistence Layer

### Validation Goal
Confirm KV key coherence, TTL alignment, and runtime-vs-CLI namespace identity.

### Tests

#### T6.1: KV key taxonomy completeness
- **Route**: wrangler kv:key list --prefix user:clodoprod@gmail.com:
- **Expected**: Keys present:
  - user:clodoprod@gmail.com:latest-consolidated
  - user:clodoprod@gmail.com:oauth:gsc:tokens
  - user:clodoprod@gmail.com:available-sites
  - user:clodoprod@gmail.com:selected-site
- **Failure Signal**: Any critical key missing (especially consolidated or tokens).
- **Remediation Hint**: Check KV namespace ID in wrangler.toml and verify all write paths are using correct namespace.

#### T6.2: KV TTL policy coherence
- **Route**: wrangler kv:key get user:clodoprod@gmail.com:latest-consolidated (with expiration metadata)
- **Expected**: TTL is set to coherent value (e.g., 24h for consolidated, 4h for available-sites, 15m for tokens).
- **Failure Signal**: TTL not set or inconsistent (e.g., 1h for consolidated, 30d for tokens).
- **Remediation Hint**: Verify TTL constants in KV write logic (src/render/admin/enrichment-entry.mjs, stampConsolidatedPayload).

#### T6.3: Runtime vs CLI namespace alignment
- **Route**: POST /admin/my-diagnostic (capture KV write request ID) + wrangler kv:key get (with same request context)
- **Expected**: Request ID and timestamp match between runtime write and CLI read.
- **Failure Signal**: CLI read shows different timestamp or request ID (indicates namespace mismatch or timing skew).
- **Remediation Hint**: Verify wrangler.toml namespace ID matches runtime binding, check for multi-namespace misconfiguration.

#### T6.4: Stale-while-revalidate path
- **Route**: GET /api/my/cockpit-data (with KV consolidated payload present but expired)
- **Expected**: Response returns stale data with `meta.staleness=true` and `meta.staleSinceSeconds=X`.
- **Failure Signal**: Response returns 200 but data is empty, with no staleness indicator.
- **Remediation Hint**: Verify stale-while-revalidate logic in API handler and staleness flag propagation.

### Current Evidence
- Probe 4 showed KV keys exist but metadata not visible from CLI output.
- Probe 1 showed SOURCE=cached-kv with zero counters (suggests stale cache or incomplete write).

### Confidence Score
**Medium** (need KV metadata inspection and runtime-CLI namespace proof).

---

## Stage 7: Render/Bridge Delivery Layer

### Validation Goal
Confirm /my SSR injection, API/SSR parity, and fail-soft degradation.

### Tests

#### T7.1: window.__cockpitData injection in /my SSR
- **Route**: GET /my (authenticate with valid session)
- **Expected**: Response HTML contains `<script>window.__cockpitData = {...}</script>` with:
  - `data` key populated with queries, pages, dates, devices, countries structures.
  - `meta` key with schemaVersion, timestamp, payloadClass.
- **Failure Signal**: Script tag missing, data key null, or meta incomplete.
- **Remediation Hint**: Verify SSR injection in render/dashboard/entry.mjs.

#### T7.2: /my SSR vs /api/my/cockpit-data parity
- **Route**: GET /my (capture __cockpitData JSON) + GET /api/my/cockpit-data (same session, 0-5s later)
- **Expected**: Both payloads contain identical data structures for queries, pages, etc.
- **Failure Signal**: Payloads diverge (SSR has data, API returns null, or counts differ).
- **Remediation Hint**: Verify consolidation payload is fetched identically for both SSR and API paths.

#### T7.3: Fail-soft degradation markers
- **Route**: GET /my (with token expired or site unavailable)
- **Expected**: Response still returns 200 HTML with explicit degradation marker (e.g., `data.degraded=true`, `meta.degradationReason="token-refresh-failed"`).
- **Failure Signal**: Response returns 200 with null data and no degradation marker.
- **Remediation Hint**: Verify degradation marker logic in render/dashboard/entry.mjs and SSR error handling.

#### T7.4: Client-side hydration resilience
- **Route**: Open /my in browser, inspect browser console, verify no JS errors despite empty data.
- **Expected**: Page loads without errors, dashboard shows "no data available" or similar graceful message.
- **Failure Signal**: Browser console shows JS exceptions, page doesn't render, or generic error.
- **Remediation Hint**: Verify client-side null checks and error boundaries in public/dashboard.js.

### Current Evidence
- Probe 1 showed admin diagnostic could access route but final user experience not directly tested.
- Probe 5 showed /my can return 200 while /api returns 401 (SSR/API parity broken).

### Confidence Score
**Low** (need authenticated /my HTML capture and browser-level inspection).

---

## Summary Table

| Stage | Status | Confidence | Blocker | Next Action |
|-------|--------|------------|---------|-------------|
| 1. Session/Auth | Partial evidence | Medium | Need live auth session | T1.1-T1.4 live test |
| 2. OAuth Token | Baseline only | Low | No token telemetry in response | Implement T2.1-T2.4 probes |
| 3. Site Resolution | Partial evidence | Medium | SOURCE field added, need validation | T3.1-T3.4 live test |
| 4. Data Extraction | **NEW INSTRUMENTATION** | High | Diagnostics now in code, need live proof | T4.1-T4.4 live probe |
| 5. Consolidation | Partial evidence | Medium | gsc._meta not yet visible | Add T5.1 meta fields to response |
| 6. KV/Cache | Partial evidence | Medium | Namespace not proven identical | T6.3 runtime-CLI proof needed |
| 7. Render/Bridge | Missing evidence | Low | Need authenticated /my capture | T7.1-T7.4 live test |

---

## Remediation Readiness Checklist

- [x] Per-dimension diagnostics instrumented in gsc-fetcher.mjs.
- [x] Hard-fail guard implemented in enrichment-entry.mjs.
- [x] Refresh outcome enum scaffolded.
- [ ] Live probe with new diagnostics captured (Phase 1 validation).
- [ ] Token telemetry added to admin diagnostic response (Phase 2).
- [ ] Site resolution source audit added to response (Phase 2).
- [ ] gsc._meta propagation verified in consolidated payload (Phase 2).
- [ ] Runtime-vs-CLI namespace proof established (Phase 2).
- [ ] Post-remediation regression matrix passed (Phase 3).

