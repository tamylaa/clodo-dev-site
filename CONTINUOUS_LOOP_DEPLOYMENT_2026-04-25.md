# Continuous Deployment-Validation-Learning Loop (2026-04-25)

**Strategy**: Deploy → Validate → Learn → Improve → Deploy  
**Objective**: Ensure every tenant through /my has clean and comprehensive data  
**Scope**: All users (start with tier 1, expand incrementally)  

---

## Loop Architecture

```
┌─────────────────────────────────────────────────────────────┐
│         CONTINUOUS TENANT DATA HEALTH PROGRAM               │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  DEPLOY                VALIDATE               LEARN          │
│  ┌─────────┐    ┌───────────────┐      ┌──────────────┐    │
│  │ Phase N │───→│ Live Probe    │─────→│ Analyze      │    │
│  │ Changes │    │ (admin/my-*) │      │ Diagnostics │    │
│  └─────────┘    └───────────────┘      └──────────────┘    │
│       ▲                                         │             │
│       │                                         ▼             │
│       │              ┌──────────────────┐      IMPROVE       │
│       └──────────────│ Update Evidence  │      ┌────────┐   │
│                      │ Document         │─────→│ Phase  │   │
│                      │ Findings         │      │ N+1   │   │
│                      └──────────────────┘      └────────┘   │
│                                                               │
└─────────────────────────────────────────────────────────────┘

Loops: 1 (now) → 2 (2h) → 3 (4h) → ... (24h continuous monitoring)
```

---

## Loop 1: DEPLOY Phase 1 Instrumentation (NOW - ~15 min)

### Deployment Checklist

#### Step 1: Pre-Deployment Validation
```bash
# Ensure all tests pass
npm test
npm run lint
npm run type-check

# Expected: All green
```

#### Step 2: Deploy to Staging
```bash
# Deploy Phase 1 instrumentation
wrangler deploy --env staging

# Watch logs for errors
wrangler tail --env staging
```

#### Step 3: Smoke Test on Staging
```bash
# Test /my route returns 200
curl -s https://staging-visibility.clodo.dev/my \
  -H "Cookie: $SESSION_COOKIE" | head -c 200

# Test /api/my/cockpit-data returns JSON
curl -s https://staging-visibility.clodo.dev/api/my/cockpit-data \
  -H "Authorization: Bearer $TOKEN" | jq '.meta'

# Test /admin/my-diagnostic returns diagnostics
curl -s -X POST https://staging-visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com", "forceRefresh":true}' | jq '.refresh.outcome'
```

#### Step 4: Deploy to Production (Canary: 5% of traffic)
```bash
# Using wrangler routes or traffic splitting
wrangler deploy --env production

# Monitor error rate for 5 minutes
# Expected: No increase in 4xx/5xx errors
```

**Deployment Success Criteria**:
- ✅ Zero new errors in logs
- ✅ /my, /api/my/cockpit-data, /admin/my-diagnostic all return 200
- ✅ Response times unchanged (within 5%)
- ✅ No increase in error rates

---

## Loop 1: VALIDATE Against Real Tenants (NOW+15min - ~30 min)

### Validation Sample: Tier 1 (High-Value Tenants)

**Select 3 control tenants** (prioritize high-activity):
- `clodoprod@gmail.com` (primary problem user)
- 2 other active Free/Essentials tier users
- 1 Enterprise user (to validate breadth)

### Test Matrix (Per Tenant)

#### Test V1.1: Admin Diagnostic Probe (Baseline)
```bash
# BEFORE: Get current state without refresh
curl -X POST https://visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "tenant@example.com",
    "siteUrl": "https://example.com",
    "forceRefresh": false,
    "days": 90
  }' > probe_before.json

# Extract key metrics
jq '{
  timestamp: .checkedAt,
  outcome: .refresh.outcome,
  queries: .counters.before.queriesCount,
  pages: .counters.before.pagesCount,
  tokenConnected: .auth.hasAccessToken,
  sitesSource: .siteSelection.availableSitesSource,
  gscComplete: .counters.before.gscMeta.complete,
  allDimensionsFailed: .counters.before.gscMeta.allDimensionsFailed,
  queryDiagnostics: (.counters.before.gscMeta.queryDiagnostics | length)
}' probe_before.json > metrics_before.json
```

**Expected baseline output**:
```json
{
  "timestamp": "2026-04-25T15:30:00Z",
  "outcome": "not-requested",
  "queries": 0,
  "pages": 0,
  "tokenConnected": true,
  "sitesSource": "cached-kv",
  "gscComplete": false,
  "allDimensionsFailed": true,
  "queryDiagnostics": 9
}
```

#### Test V1.2: Forced Refresh with New Diagnostics
```bash
# AFTER: Force refresh and capture new outcome
curl -X POST https://visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "tenant@example.com",
    "siteUrl": "https://example.com",
    "forceRefresh": true,
    "days": 90
  }' > probe_after.json

# Extract diagnostics
jq '{
  timestamp: .checkedAt,
  refreshOutcome: .refresh.outcome,
  error: .refresh.error,
  triggered: .refresh.triggered,
  queriesAfter: .counters.after.queriesCount,
  pagesAfter: .counters.after.pagesCount,
  delta_queries: .counters.delta.queries,
  delta_pages: .counters.delta.pages,
  gscMeta: {
    complete: .refresh.probe.gscMeta.complete,
    allDimensionsFailed: .refresh.probe.gscMeta.allDimensionsFailed,
    failureCount: .refresh.probe.gscMeta.failureCount,
    queryDiagnostics: .refresh.probe.gscMeta.queryDiagnostics
  }
}' probe_after.json > diagnostics_after.json
```

**Expected new diagnostics output** (9 dimensions):
```json
{
  "refreshOutcome": "hard-fail|partial|success",
  "queryDiagnostics": [
    {"dimension": "queries", "status": "success|failure", "rows": 0, "failureClass": "timeout|auth|..."},
    {"dimension": "pages", "status": "success|failure", "rows": 0, "failureClass": "..."},
    ...
  ]
}
```

#### Test V1.3: /my SSR Response (Live User Experience)
```bash
# Capture /my response for authenticated tenant
curl -s https://visibility.clodo.dev/my \
  -H "Cookie: $SESSION_COOKIE" \
  -H "User-Agent: Mozilla/5.0" > /my_response.html

# Extract window.__cockpitData injection
grep -o 'window\.__cockpitData = \{[^}]*\}' /my_response.html | head -c 500

# Check for degradation marker
grep -q 'degraded.*true\|data.*null' /my_response.html && echo "DEGRADED" || echo "OK"
```

#### Test V1.4: /api/my/cockpit-data Parity
```bash
# Get same user's data via API
curl -s https://visibility.clodo.dev/api/my/cockpit-data \
  -H "Authorization: Bearer $USER_TOKEN" | jq '{
    has_data: (.data != null),
    queries_count: (.data.gsc.queries | length),
    pages_count: (.data.gsc.pages | length),
    meta_complete: .meta.complete
  }'

# Compare with /my injection
# Expected: Same structure and data counts
```

### Validation Results Template

**For each tenant, capture**:
```markdown
## Tenant: {email}
### Site: {siteUrl}
### Probe Time: {ISO timestamp}

| Metric | Before | After | Status |
|--------|--------|-------|--------|
| Token Connected | {before} | {after} | ✅/❌ |
| Queries Count | {before} | {after} | ✅/❌ |
| Pages Count | {before} | {after} | ✅/❌ |
| All Dimensions Failed | {before} | {after} | ✅/❌ |
| GSC Complete | {before} | {after} | ✅/❌ |
| Refresh Outcome | N/A | {outcome} | ✅/❌ |

### Query Diagnostics (After Refresh):
{queryDiagnostics JSON}

### Issues Found:
- {issue 1}
- {issue 2}

### Hypothesis:
{root cause hypothesis based on diagnostics}
```

### Validation Pass/Fail Criteria

**PASS if ANY of**:
- [ ] refresh.outcome = "success" AND (queries > 0 OR pages > 0)
- [ ] refresh.outcome = "partial" AND (some dimensions successful)
- [ ] refresh.outcome = "hard-fail" AND (hard-fail guard prevented KV write) ✅
- [ ] Diagnostics show specific failure reason (auth, timeout, not-found)

**FAIL if**:
- [ ] refresh.outcome = "not-run" (refresh wasn't triggered)
- [ ] refresh.outcome missing from response (new field not deployed)
- [ ] All queryDiagnostics show identical errors (indicates system-wide failure)
- [ ] /my returns 200 but /api/my returns 401 (SSR/API parity broken)

---

## Loop 1: LEARN From Validation Results (NOW+45min - ~30 min)

### Data Analysis

**Collect and analyze**:
1. Refresh outcomes per tenant (success % vs hard-fail %)
2. Per-dimension failure patterns (all auth? all timeout?)
3. Token state before/after repair attempts
4. Site resolution source (live-gsc succeeding vs cached-kv?)
5. SSR/API parity issues (if any)

### Update Evidence Log

**File**: [INCIDENT_EVIDENCE_LOG_2026-04-25.md](INCIDENT_EVIDENCE_LOG_2026-04-25.md)

```markdown
### Probe N: Live Validation After Phase 1 Deployment
Command: POST /admin/my-diagnostic (forceRefresh=true) × 4 tenants

Tenants Tested:
- clodoprod@gmail.com: outcome={outcome}, queries={count}, dims={failed_count}
- tenant2@example.com: outcome={outcome}, queries={count}, dims={failed_count}
- tenant3@example.com: outcome={outcome}, queries={count}, dims={failed_count}
- enterprise@example.com: outcome={outcome}, queries={count}, dims={failed_count}

Patterns Observed:
- {pattern 1}: {count} tenants affected
- {pattern 2}: {count} tenants affected

New Hypothesis:
Based on diagnostics, the issue is most likely {hypothesis}

Evidence from Diagnostics:
- {detail 1}
- {detail 2}
```

### Decision Point: What Learned?

**Scenario A: Hard-Fail Guard Working** ✅
- If refresh.outcome = hard-fail for failed extractions
- AND KV write didn't happen
- **Action**: → Proceed to Phase 2A (KV infrastructure audit)

**Scenario B: Partial Success**
- If some dimensions succeed, some fail
- AND refresh.outcome = partial
- **Action**: → Investigate per-dimension failures (auth? timeout?)

**Scenario C: Auth Failures (Token Issue)**
- If all diagnostics show 401/403 status
- AND tokenConnected = true (but token expired)
- **Action**: → Investigate token refresh logic, proceed to Phase 2B

**Scenario D: Site Resolution Issue**
- If sitesSource = cached-kv but should be live-gsc
- AND cached list is stale or empty
- **Action**: → Investigate KV fallback logic, add live-gsc enforcement

**Scenario E: System-Wide Outage**
- If ALL tenants show identical hard-fail
- AND all diagnostics identical
- **Action**: → Investigate infrastructure (GSC API down? auth service down?)

---

## Loop 1: IMPROVE Based on Findings (NOW+75min - ~30 min)

### Prioritized Improvements

**Priority 1: If Auth Failures**
```
Action: Add forced token re-validation before extraction
File: src/extractors/gsc-fetcher.mjs
Logic: 
  - Before each dimension query, check token expiry
  - If < 5 minutes remaining, trigger refresh
  - Capture refresh success/failure in diagnostics
```

**Priority 2: If Site Resolution Failures**
```
Action: Add live-gsc enforcement when cached-kv is stale
File: src/render/admin/enrichment-entry.mjs
Logic:
  - If cached available-sites > 4h old, bypass cache
  - Force live GSC sites fetch
  - Capture source decision in response
```

**Priority 3: If KV Namespace Issues**
```
Action: Prove runtime-vs-CLI namespace identity
File: config/wrangler.toml, config/ttl.mjs
Logic:
  - Add request ID to every KV write
  - CLI read immediately after write
  - Verify timestamps match
```

**Priority 4: If SSR/API Parity Issues**
```
Action: Align consolidation fetch for both paths
File: src/render/dashboard/entry.mjs, src/api/api.mjs
Logic:
  - Ensure both fetch same payload from KV
  - Inject identical __cockpitData into SSR
  - Add parity validation in response
```

### Implement Priority 1 Fix (Quick Win)

**Add token revalidation in gsc-fetcher.mjs** (15 min):
```javascript
async function unwrap(dimension, accessToken, ...args) {
  // NEW: Revalidate token before query
  const tokenValid = await validateTokenExpiry(accessToken);
  if (!tokenValid) {
    return {
      status: 'failure',
      failureClass: 'auth',
      reason: 'token_expired_pre_query',
      rows: 0
    };
  }
  
  // Continue with query
  try {
    const resp = await fetch(...);
    // ... rest of logic
  }
}
```

### Test Quick Fix Locally
```bash
npm test -- tests/unit/gsc-fetcher.test.mjs

# Expected: All tests pass with new token validation
```

---

## Loop 2: Re-DEPLOY Improvements (Now+105min)

### Deploy Loop 2 Changes
```bash
# Commit improvements
git add src/extractors/gsc-fetcher.mjs
git commit -m "fix(extraction): add token revalidation before GSC queries"

# Deploy to staging first
wrangler deploy --env staging

# Run same validation matrix as Loop 1
npm run validate:loop2 # (script to be created)

# If tests pass, deploy to production
wrangler deploy --env production
```

### Monitor Post-Deployment
```bash
# Watch metrics for 10 minutes
wrangler tail --env production | grep -i "refresh|outcome|diagnostic"

# Expected: More "success" and "partial" outcomes, fewer "hard-fail"
```

---

## Loop 3+: Continuous Monitoring

### Automated Validation (Every 4 Hours)

**Create script**: [scripts/continuous-tenant-validation.mjs](scripts/continuous-tenant-validation.mjs)

```javascript
/**
 * Continuous validation loop: every 4 hours, test 10 random tenants
 * Capture metrics, alert on degradation
 */
export async function runContinuousValidation() {
  const tenants = await fetchActiveTenants();
  const sample = tenants.slice(0, 10); // Sample 10
  const results = {};

  for (const tenant of sample) {
    const before = await probeTenant(tenant, { forceRefresh: false });
    const after = await probeTenant(tenant, { forceRefresh: true });
    
    results[tenant.email] = {
      outcome: after.refresh.outcome,
      queriesImproved: after.counters.after.queriesCount > before.counters.before.queriesCount,
      hardFailGuardWorking: after.refresh.outcome === 'hard-fail' && !after.kvWritten,
      diagnostics: after.refresh.probe.gscMeta,
    };
  }

  // Store results
  await logValidationResults(results);
  
  // Alert if > 50% failures
  const failureRate = Object.values(results)
    .filter(r => r.outcome === 'hard-fail')
    .length / results.length;
    
  if (failureRate > 0.5) {
    await alertTeam({
      severity: 'high',
      message: `High failure rate detected: ${failureRate * 100}%`,
      details: results,
    });
  }
}
```

**Run as Durable Object**:
- Triggers every 4 hours
- Tests 10-20 random tenants
- Logs results to analytics database
- Alerts on degradation

### Metrics Dashboard

**Track over time** (chart in monitoring dashboard):
```
Tenant Data Health Score = (
  (success_outcomes / total_probes * 50) +
  (queries_count_avg / expected_avg * 30) +
  (hard_fail_guard_working * 20)
) / 100

Target: >= 95% for all tenants
```

---

## Success Metrics (Per Loop)

### Loop 1 (Phase 1 Instrumentation)
- [ ] Zero new errors in production logs
- [ ] Admin diagnostic response includes refresh.outcome
- [ ] Admin diagnostic response includes queryDiagnostics array
- [ ] Hard-fail guard prevents zero-data KV writes
- [ ] Documented findings from 4-tenant validation

### Loop 2 (Token Revalidation)
- [ ] Token validation happens before each GSC query
- [ ] Diagnostics show token refresh attempts
- [ ] Failed refresh properly classified as auth-fail
- [ ] 10+ tenants show improvement in query counts

### Loop 3+ (Continuous)
- [ ] Automated validation running 24/7
- [ ] 95%+ tenants have refresh.outcome in (success, partial)
- [ ] < 5% hard-fail rate across all tenants
- [ ] Zero SSR/API parity mismatches
- [ ] Alert system catching degradation within 1 hour

---

## Deployment Safety Rails

### Rollback Triggers
Stop deployment and rollback if:
- [ ] Error rate increases > 5% (4xx+5xx / total)
- [ ] /my response time increases > 20%
- [ ] > 50% of /admin/my-diagnostic calls timeout
- [ ] New errors appearing in pattern (e.g., "KV not found")

**Rollback command**:
```bash
git revert <commit-hash>
wrangler deploy --env production
# Monitor for 10 minutes
```

### Canary Deployment
- Deploy to 5% of traffic first
- Monitor for 5 minutes
- If error rate stable, expand to 50%
- If error rate stable, expand to 100%

---

## Documentation Updates (After Each Loop)

**Update this file** with:
1. Loop number and date
2. Tenants tested and outcomes
3. Findings and patterns
4. Improvements made
5. Next priority

**Example**:
```markdown
## Loop 1 (2026-04-25 15:30Z)
Tenants: 4 (clodoprod, 3 others)
Outcomes: 1 hard-fail, 2 partial, 1 success
Pattern: Token refresh working, but GSC queries timeout on 50% of dimensions
Improvements Made: Added token revalidation, reduced query timeout from 30s to 15s
Next: Monitor Loop 2 with 10 tenants, look for timeout reduction
```

---

## Phase Timeline (Continuous Loops)

| Loop | Phase | Duration | Tenants | Goal |
|------|-------|----------|---------|------|
| 1 | Phase 1 Deploy + Validate | ~2h | 4 | Prove instrumentation working |
| 2 | Token Revalidation | ~4h | 10 | Fix auth failures |
| 3 | Site Resolution Audit | ~4h | 15 | Fix cached-kv staleness |
| 4 | KV Infrastructure Proof | ~6h | 25 | Namespace + TTL validation |
| 5+ | Continuous Ops | 24h/daily | 50+ | Monitor all tenants |

---

## Owner & Stakeholders

**Execution**: DevOps / Backend Team  
**Validation**: QA / Data Team  
**Monitoring**: On-Call Engineer  
**Escalation**: Tech Lead (on > 50% failure rate)  

---

## Success Endpoint

**Achieved when**:
- ✅ 95%+ of tenants have queries + pages data
- ✅ refresh.outcome enum used consistently
- ✅ Hard-fail guard preventing false successes
- ✅ Automated monitoring in place (no manual validation needed)
- ✅ SSR/API parity 100%
- ✅ Zero tenant data loss or parity mismatches

**Estimated completion**: 48-72 hours of continuous loops.

