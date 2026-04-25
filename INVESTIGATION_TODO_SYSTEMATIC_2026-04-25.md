# Investigation Todo - Systematic Resolution Program (2026-04-25)

## Mission
Resolve production data-delivery issues for /my end-to-end with a strategy that is:
- Complete: no stage of the pipeline is left unverified.
- Evidence-driven: every conclusion is backed by measurable artifacts.
- Tactical: exploit existing Cloudflare infrastructure (KV, cache, Durable Objects, wrangler tooling) before introducing new complexity.
- Safe: every remediation has rollback and blast-radius controls.

## Strategic Objectives
- Eliminate false-positive "success" states where refresh appears successful but data is empty.
- Create a deterministic root-cause map from auth/session -> site resolution -> fetch -> consolidation -> cache -> render bridge.
- Harden observability so empty data and partial data are diagnosable in one request.
- Normalize KV/cache behavior across runtime and CLI diagnostics to avoid environment drift.

## Working Rules (Non-Negotiable)
- No remediation without a reproducible failing case.
- No broad refactor while root cause is unknown.
- One hypothesis per experiment; capture result before next experiment.
- Preserve user safety: no destructive KV writes in production during diagnostics.
- Every change must include a validation command and pass/fail criteria.

## Program Board (Execution Control)

### Epic A - Incident Truth and Reproducibility
- [ ] A-01 Incident contract frozen (impact, expected vs actual, affected segments).
- [ ] A-02 Baseline probes archived with command + output + timestamp.
- [ ] A-03 Evidence log canonicalized and linked from all subsequent tasks.

### Epic B - Data Pipeline Forensics
- [ ] B-01 Session/auth state machine validated for /my and /api/my/cockpit-data.
- [ ] B-02 OAuth token lineage validated (user-scoped, legacy fallback, repair path).
- [ ] B-03 Site-resolution chain validated (selected-site, available-sites, live-gsc fallback).
- [ ] B-04 Extraction per-dimension outcomes captured and classified.
- [ ] B-05 Consolidation payload correctness and schema versioning validated.

### Epic C - Cache/KV Infrastructure Leverage
- [ ] C-01 KV key taxonomy and TTL coherence audit complete.
- [ ] C-02 Runtime-vs-CLI namespace fingerprint alignment proven.
- [ ] C-03 Cache decision telemetry added (hit/miss reason, age, mismatch reason).
- [ ] C-04 Lock contention and extraction concurrency diagnostics added.

### Epic D - Remediation and Safety
- [ ] D-01 Hard-fail semantics enforced for full-dimension extraction failure.
- [ ] D-02 Partial-fail semantics surfaced with precise remediation hints.
- [ ] D-03 Site/auth reconciliation improvements applied behind safe rollout controls.
- [ ] D-04 Regression matrix passes for target and control users.

### Epic E - Operationalization
- [ ] E-01 Incident runbook published.
- [ ] E-02 Alerts for repeated full-dimension failures configured.
- [ ] E-03 Weekly KV hygiene + drift checks scheduled.

## Dependencies and Critical Path
- A-02 -> B-04 -> D-01 -> D-04 -> E-01
- B-03 + C-02 -> D-03
- C-03 + C-04 -> D-04

## Execution Waves
- Wave 1 (Now): establish high-fidelity diagnostics and failure semantics.
- Wave 2: resolve namespace/caching drift and site/token reconciliation.
- Wave 3: validate at matrix scale and operationalize runbooks/alerts.

## Active Resolution Log
- [x] Started Wave 1 implementation in codebase.
- [x] Added per-dimension diagnostics metadata in GSC fetch flow (gsc-fetcher.mjs).
- [x] Added admin refresh outcome classification (success, partial, hard-fail, auth-fail, site-fail).
- [x] Added hard-fail protection to prevent writing all-dimension-failed payloads.
- [x] Created comprehensive failure stage map with 7 stages and explicit test cases.
- [x] Created Phase 1 validation checklist with evidence gaps and live test commands.
- [x] Created Phase 2A KV infrastructure plan with namespace proof and TTL audit tasks.
- [ ] Validate new diagnostics through live /admin/my-diagnostic probes (Phase 1 validation).
- [ ] Prove runtime-vs-CLI namespace identity (Phase 2A task 1).
- [ ] Audit complete KV key taxonomy (Phase 2A task 2).
- [ ] Implement diagnostic envelope in KV writes (Phase 2A task 4).
- [ ] Run Phase 1 regression matrix on target user.
- [ ] Complete Phase 2B (token/site reconciliation) and Phase 3 (operationalization).

## Phase Status (Updated 2026-04-25 15:00Z)

### ✅ PHASE 1: INSTRUMENTATION COMPLETE
- Per-dimension GSC diagnostics: queryDiagnostics array with 9-dimension outcomes
- Hard-fail semantics: refreshOutcome enum, hard-fail guard, no zero-data writes
- Admin diagnostic response: enriched with token, site, and refresh telemetry
- Documentation: 3 detailed plans (failure stage map, validation checklist, KV infrastructure)

### ⏳ PHASE 1 VALIDATION: READY (awaiting admin/CLI access for live probe)
- Live /admin/my-diagnostic with new diagnostics
- SSR/API parity check with authenticated session
- KV write-to-read consistency proof
- Token state machine observation

### ⏳ PHASE 2A: KV INFRASTRUCTURE (next priority)
- Namespace identity proof (runtime-vs-CLI)
- Key taxonomy audit and orphan cleanup
- TTL policy review and justification
- Diagnostic envelope implementation
- Concurrency and lock testing

### ⏱️ PHASE 2B: TOKEN/SITE RECONCILIATION (queued)
- Token refresh lineage telemetry
- Site resolution fallback audit
- User-facing error reason codes
- Legacy token migration path

### ⏱️ PHASE 3: OPERATIONALIZATION (queued)
- Pre/post regression matrix
- Incident runbook publication
- Automated KV hygiene checks
- Deployment and rollback gates

## Phase 0 - Scope, Baseline, and Incident Contract
- [ ] Define exact incident statement (who, what route, expected vs actual, impact window).
- [ ] Freeze target users/sites for triage set (primary: clodoprod@gmail.com + visibility.clodo.dev).
- [ ] Record baseline from /admin/my-diagnostic (status, token state, site source, counters, missing dimensions).
- [ ] Record baseline from /my and /api/my/cockpit-data using a valid live session artifact.
- [ ] Create one canonical evidence log file for this incident with timestamped probes.

Deliverable:
- Single source-of-truth incident snapshot with reproducible commands and outputs.

## Phase 1 - Pipeline Decomposition (Stage-by-Stage Failure Map)

### 1. Session and Auth Layer
- [ ] Verify /my session validity lifecycle (cookie issue time, expiry, API acceptance).
- [ ] Verify mismatch cases where /my HTML is 200 but /api/my/cockpit-data is 401.
- [ ] Confirm admin bearer paths vs admin-session-only paths and document expected behavior matrix.

### 2. OAuth Token Layer
- [ ] Verify token key location(s): user-scoped vs legacy-scoped keys.
- [ ] Confirm token status fields and refresh behavior consistency.
- [ ] Capture refresh attempt telemetry: success, failure reason, and resulting token read.

### 3. Site Resolution Layer
- [ ] Confirm source of available sites (live-gsc vs cached-kv) per request.
- [ ] Verify selected-site persistence and fallback order.
- [ ] Validate site variant normalization behavior (sc-domain, https root, www).

### 4. Data Extraction Layer
- [ ] Capture per-dimension query outcomes for all 9 GSC dimensions.
- [ ] Distinguish timeout, 401/403, 404, and other API errors.
- [ ] Verify days-window impact (28/90/180/365) with identical metadata logging.

### 5. Consolidation and Materialization Layer
- [ ] Verify gsc._meta completeness propagation into consolidated payload.
- [ ] Verify payload version/schema tagging and classification.
- [ ] Verify lock behavior and pending extraction semantics.

### 6. Cache + KV Persistence Layer
- [ ] Validate all keys required for /my pipeline are present and fresh.
- [ ] Validate TTL policy alignment (token, available-sites, consolidated, ai-result).
- [ ] Confirm whether runtime namespace and CLI namespace are identical.
- [ ] Verify stale-while-revalidate path and write-back behavior.

### 7. Render/Bridge Delivery Layer
- [ ] Verify window.__cockpitData injection presence and shape in /my SSR HTML.
- [ ] Verify API payload parity with SSR payload for same user/site/days.
- [ ] Verify downstream sections fail-soft with explicit degradation markers.

Deliverable:
- End-to-end failure map with pass/fail per stage and confidence score.

## Phase 2 - Infrastructure Advantage Plan (Use Built-in Platform Better)

### KV and Cache Tactics
- [ ] Add diagnostic envelope to writes: source, route, site, days, tokenHashPrefix, requestId, edge colo, timestamp.
- [ ] Add key lineage fields to consolidated payload: writtenBy, writtenAt, fetchMetaSummary.
- [ ] Add explicit cache decision logs: hit/miss reason, age, schema class, site mismatch reason.

### Durable Object / Locking Tactics
- [ ] Verify extraction lock cardinality (user + site + days) and lock expiry correctness.
- [ ] Add lock contention diagnostics: active owner, elapsed time, retryAfter.

### Observability Tactics
- [ ] Add per-dimension gsc probe summary in admin diagnostic response.
- [ ] Add top-level refreshOutcome enum: success, partial, hard-fail, auth-fail, site-fail.
- [ ] Emit one compact incident event record per diagnostic call for longitudinal comparison.

Deliverable:
- Tactical observability layer that turns one request into complete triage evidence.

## Phase 3 - Root-Cause Decision Tree and Remediation Workstreams

### Workstream A: Token/Auth Drift
- [ ] If token connected but live-gsc fails, add forced token validity check endpoint.
- [ ] Auto-detect stale refresh lineage and trigger guarded repair workflow.
- [ ] Add user-facing reconnect UX reason codes (not generic errors).

### Workstream B: Site Resolution Drift
- [ ] If live sites fetch fails but cached sites exist, mark degraded-mode explicitly.
- [ ] Add site selection reconciliation job to repopulate available-sites key.
- [ ] Add property URL normalization consistency checks across handlers.

### Workstream C: Extraction Partial/Empty Data
- [ ] If all 9 dimensions fail, return hard-fail state (not silent empty dataset).
- [ ] If subset fails, return partial with precise missing dimensions and remediation hint.
- [ ] Add retry policy tuning based on failure class (timeout vs auth vs quota).

### Workstream D: KV/Environment Drift
- [ ] Resolve runtime-vs-CLI namespace mismatch risk with explicit environment pinning.
- [ ] Add diagnostics to echo namespace fingerprint and tenant scope for confidence.
- [ ] Create runbook for safe key inspection per environment (dev, visual-test, production).

Deliverable:
- Chosen remediation branch with explicit acceptance checks.

## Phase 4 - Validation Matrix (Before and After Fix)
- [ ] Build a matrix: user x site variant x days x endpoint x expected outcome.
- [ ] Run baseline matrix before changes and archive results.
- [ ] Apply changes behind feature flag where possible.
- [ ] Run post-change matrix and diff against baseline.
- [ ] Confirm no regressions in auth gate, site picker, and normal cockpit paths.

Deliverable:
- Signed verification sheet with objective pass criteria.

## Phase 5 - Operational Hardening
- [ ] Create incident runbook for on-call triage of empty cockpit payloads.
- [ ] Add alert thresholds for repeated full-dimension failures.
- [ ] Add weekly KV hygiene job for orphaned or stale user keys.
- [ ] Add test fixtures covering degraded cache and partial GSC failures.

Deliverable:
- Sustainable prevention and faster MTTR for future incidents.

## Tactical Priority Queue (Execution Order)
1. Instrumentation first: expose true failure mode per dimension.
2. Namespace certainty: eliminate env drift in diagnostics.
3. Auth/site reconciliation: ensure live site list + selected-site coherence.
4. Hard-fail semantics for full extraction failure.
5. Regression safety net and runbook completion.

## Command Checklist (Investigation Loop)
- [ ] Run compact admin diagnostic probe and store output artifact.
- [ ] Run days-window sweep (28, 90, 180, 365) and compare completeness.
- [ ] Run runtime key inventory probe for user prefix and required keys.
- [ ] Validate /my SSR payload and /api/my/cockpit-data parity under one session.
- [ ] Re-run after each code change and append to evidence log.

## Acceptance Criteria (Incident Closed)
- /my and /api/my/cockpit-data both show consistent non-empty data for target user when upstream data exists.
- Admin diagnostic clearly distinguishes success, partial, and hard-fail without ambiguity.
- No full-dimension failures are reported as successful refreshes.
- KV/cache path is environment-consistent and reproducible with runbook commands.
- Validation matrix passes for target user and at least one additional control user.

## Ownership Template
- Incident lead: [ ]
- Observability owner: [ ]
- Auth/OAuth owner: [ ]
- Data extraction owner: [ ]
- Cache/KV owner: [ ]
- Validation owner: [ ]
- Sign-off authority: [ ]
