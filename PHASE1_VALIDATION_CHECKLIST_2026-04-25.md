# Phase 1 Validation Checklist (2026-04-25)

## Instrumentation Implementation Status

### ✅ COMPLETED: Per-Dimension Diagnostics
**File**: [src/extractors/gsc-fetcher.mjs](src/extractors/gsc-fetcher.mjs)

**What was added:**
- `_meta.queryDiagnostics` array with per-dimension metadata:
  - `dimension` name (queries, pages, searches, countries, dates, devices)
  - `status` (success, timeout, 401, 403, 404, 429, 500, other)
  - `rows` count or 0 on failure
  - `httpStatus` code
  - `failureClass` (auth, timeout, notfound, etc)
  - `reason` text explanation

- `_meta.successCount` and `_meta.failureCount` tallies
- `_meta.allDimensionsFailed` boolean flag
- `_httpStatusFromReason()` helper for error classification
- `_classifyFailure()` helper for failure type detection
- Enhanced `unwrap()` function to capture per-dimension outcomes

**Validation command** (requires admin token and production URL):
```bash
POST /admin/my-diagnostic HTTP/1.1
Authorization: Bearer $ADMIN_TOKEN
Content-Type: application/json

{
  "email": "clodoprod@gmail.com",
  "siteUrl": "https://visibility.clodo.dev",
  "forceRefresh": true,
  "days": 90
}
```

**Expected response structure**:
```json
{
  "refresh": {
    "outcome": "success|partial|hard-fail|auth-fail|site-fail",
    "probe": {
      "gscMeta": {
        "complete": boolean,
        "allDimensionsFailed": boolean,
        "failureCount": number,
        "queryDiagnostics": [
          {
            "dimension": "queries",
            "status": "success|failure",
            "rows": number,
            "httpStatus": number,
            "failureClass": "string",
            "reason": "string"
          },
          ... (9 total dimensions)
        ]
      }
    }
  }
}
```

**Validation pass criteria**:
- [ ] response.refresh.outcome is one of: success, partial, hard-fail, auth-fail, site-fail
- [ ] response.refresh.probe.gscMeta.queryDiagnostics has 9 entries (one per dimension)
- [ ] Each entry includes: dimension, status, rows, httpStatus, failureClass
- [ ] If outcome=success, all statuses should be "success" and rows > 0
- [ ] If outcome=hard-fail, all statuses should be "failure" 
- [ ] If outcome=partial, mix of success and failure statuses
- [ ] If outcome=auth-fail, at least one dimension has failureClass="auth"

---

### ✅ COMPLETED: Hard-Fail Refresh Semantics
**File**: [src/render/admin/enrichment-entry.mjs](src/render/admin/enrichment-entry.mjs)

**What was added:**
- Hard-fail detection logic in `handleAdminMyDiagnostic`:
  ```javascript
  if (allDimensionsFailed) {
    refreshOutcome = 'hard-fail';
    refreshError = 'all_gsc_dimensions_failed';
    // ** CRITICAL: Do NOT write to KV **
  } else {
    // Only write to KV on success or partial
    await env.KV_ANALYTICS.put(...);
  }
  ```

- Refresh outcome enum: success, partial, hard-fail, auth-fail, site-fail
- Response now includes `refresh.outcome` field
- Response now includes `refresh.probe` with full diagnostic summary
- Hard-fail guard prevents writing zero-data payloads as refreshed success

**Validation pass criteria**:
- [ ] When GSC extraction returns all empty dimensions, refreshOutcome=hard-fail
- [ ] Hard-fail does NOT result in KV write
- [ ] Success outcome does result in KV write with timestamp
- [ ] Partial outcome results in KV write with partial flag
- [ ] Admin diagnostic response includes all outcome types in refresh field

---

### ✅ COMPLETED: Admin Diagnostic Response Enhancement
**File**: [src/render/admin/enrichment-entry.mjs](src/render/admin/enrichment-entry.mjs#L288)

**What was added:**
- `_summarizeConsolidated()` function now extracts and returns:
  - `gscMeta.queryDiagnostics` array (per-dimension outcomes)
  - `gscMeta.failureCount` (count of failed dimensions)
  - `gscMeta.successCount` derived from missing dimension count
  - `gscMeta.allDimensionsFailed` boolean
  - `gscMeta.complete` flag
  - `gscMeta.fetchedAt` timestamp

- Response includes token telemetry:
  - `auth.tokenDiagnostics.userTokenPresent`
  - `auth.tokenDiagnostics.userTokenShape` (schema inspection)
  - `auth.tokenDiagnostics.legacyTokenPresent`
  - `auth.tokenDiagnostics.repairAttempted` and `repairResult`

- Response includes site resolution telemetry:
  - `siteSelection.selectedResolved` (final selected site)
  - `siteSelection.availableSitesSource` (live-gsc vs cached-kv)
  - `siteSelection.availableSitesCount`
  - `siteSelection.variantCoverage` (sc-domain, https-root, www variants)

**Validation pass criteria**:
- [ ] Response includes auth.tokenDiagnostics with all token fields
- [ ] Response includes siteSelection.availableSitesSource (should be "live-gsc" or "cached-kv")
- [ ] Response includes refresh.probe.gscMeta with queryDiagnostics
- [ ] If cached-kv source, check timestamp to verify cache age

---

### ⏳ READY FOR LIVE TEST: Pre/Post Comparison
**What to validate**:
1. Call /admin/my-diagnostic twice for same user+site (before and after forced refresh)
2. Compare before.counters and after.counters for delta
3. Verify refresh.outcome transitions from one state to another
4. If outcome=hard-fail before, verify it is now hard-fail in after
5. If outcome=success, verify counters.delta shows positive change

**Validation command** (requires admin access):
```bash
# BEFORE: get current state without refresh
curl -X POST https://visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "clodoprod@gmail.com",
    "siteUrl": "https://visibility.clodo.dev",
    "forceRefresh": false,
    "days": 90
  }' | jq '.counters, .refresh.outcome'

# AFTER: force refresh and observe new outcome
curl -X POST https://visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "clodoprod@gmail.com",
    "siteUrl": "https://visibility.clodo.dev",
    "forceRefresh": true,
    "days": 90
  }' | jq '.counters, .refresh.outcome, .refresh.probe.gscMeta.queryDiagnostics'
```

---

## Evidence Gaps to Close (Phase 1 Sign-Off Requirements)

### Gap 1: Live authenticated /my session
**Why needed**: Validate SSR/API parity and fail-soft degradation behavior.  
**How to close**: 
- [ ] Generate valid session cookie for clodoprod@gmail.com
- [ ] Capture GET /my HTML response
- [ ] Extract window.__cockpitData from HTML
- [ ] Compare with GET /api/my/cockpit-data response
- [ ] Document any parity mismatches

### Gap 2: Live /admin/my-diagnostic probe with new diagnostics
**Why needed**: Validate per-dimension diagnostics are being captured and returned.  
**How to close**:
- [ ] Run POST /admin/my-diagnostic with forceRefresh=true
- [ ] Capture response and validate structure from checklist above
- [ ] Document queryDiagnostics output and compare with baseline evidence

### Gap 3: KV namespace runtime-vs-CLI alignment
**Why needed**: Prove that runtime KV writes are readable from CLI (no namespace mismatch).  
**How to close**:
- [ ] Run /admin/my-diagnostic with wrangler logging enabled
- [ ] Capture KV write request (should be user:clodoprod@gmail.com:latest-consolidated)
- [ ] Immediately read via: `wrangler kv:key get user:clodoprod@gmail.com:latest-consolidated`
- [ ] Compare timestamps and verify write-to-read consistency
- [ ] Document namespace ID and environment confirmation

### Gap 4: Token refresh lineage and state machine
**Why needed**: Understand token connected/expired/refreshed state transitions.  
**How to close**:
- [ ] Call /admin/my-diagnostic and capture auth.tokenDiagnostics
- [ ] Document token status before and after repair attempts
- [ ] If repairAttempted=true, validate new token can be used for live extraction
- [ ] Create state machine diagram: missing → repair-attempted → {repaired|failed}

### Gap 5: Site resolution and available-sites inventory
**Why needed**: Validate live-gsc vs cached-kv fallback and source transitions.  
**How to close**:
- [ ] Call /admin/my-diagnostic and note siteSelection.availableSitesSource
- [ ] If source=cached-kv, clear KV cache and re-call (should transition to live-gsc)
- [ ] Validate all site variants (www, https, sc-domain) normalize correctly
- [ ] Document site resolution decision tree

---

## Success Criteria for Phase 1 Sign-Off

- [x] Per-dimension diagnostics instrumented and building into response
- [x] Hard-fail guard implemented to prevent zero-data writes
- [x] Refresh outcome enum in place (success, partial, hard-fail, auth-fail, site-fail)
- [x] Admin diagnostic response includes all telemetry fields
- [ ] Live probe captures and validates new diagnostics (pending admin access)
- [ ] KV write-to-read consistency proven (pending CLI access)
- [ ] SSR/API parity validated with authenticated session (pending session generation)
- [ ] Token refresh state machine documented (pending token telemetry review)
- [ ] Site resolution fallback flow validated (pending live test)

---

## Next Steps (Phase 2)

### Phase 2A: KV Infrastructure Validation
1. Prove runtime-vs-CLI namespace identity
2. Add diagnostic envelope to KV writes (source, route, timestamp, requestId)
3. Validate TTL policy coherence across all user-scoped keys
4. Verify lock contention handling under concurrent requests

### Phase 2B: Token and Site Reconciliation
1. Add token validity check endpoint
2. Auto-detect stale refresh lineage
3. Trigger guarded repair workflow
4. Add user-facing reconnect UX reason codes

### Phase 2C: Materialization and Cache Strategy
1. Add explicit cache decision logs (hit/miss reason, age)
2. Verify stale-while-revalidate path
3. Add payload age tracking
4. Validate schema versioning and legacy eviction

### Phase 3: Regression Matrix
1. Pre-change validation: collect baseline metrics for 5-10 users
2. Post-change validation: rerun same queries and compare
3. Control group: validate unaffected user paths
4. Blast radius assessment: check error rate impact

---

## Testing Commands for Phase 1 Validation

### Command 1: Check diagnostics payload structure
```bash
curl -X POST $VISIBILITY_URL/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "clodoprod@gmail.com",
    "siteUrl": "https://visibility.clodo.dev",
    "forceRefresh": true,
    "days": 90
  }' | jq '{
    outcome: .refresh.outcome,
    allDimensionsFailed: .refresh.probe.gscMeta.allDimensionsFailed,
    diagnosticsCount: (.refresh.probe.gscMeta.queryDiagnostics | length),
    firstDimensionStatus: .refresh.probe.gscMeta.queryDiagnostics[0].status
  }'
```

### Command 2: Check KV write consistency
```bash
# Capture request ID from diagnostic response, then read from KV
REQUESTID=$(curl -s -X POST $VISIBILITY_URL/admin/my-diagnostic ... | jq -r '.refresh.requestId // "unknown"')
wrangler kv:key get user:clodoprod@gmail.com:latest-consolidated | jq '{
  present: . != null,
  hasQueryDiagnostics: (.data.gsc._meta.queryDiagnostics != null),
  queryDimensionsCount: (.data.gsc._meta.queryDiagnostics | length)
}'
```

### Command 3: Live /my SSR injection check
```bash
curl -s -H "Cookie: $SESSION_COOKIE" \
  https://visibility.clodo.dev/my | grep -o 'window\.__cockpitData = {[^}]*}' | head -c 100
```

---

## Document Version
- **Created**: 2026-04-25
- **Status**: Phase 1 Instrumentation Complete, Awaiting Live Validation
- **Next Review**: After live probe results from production
