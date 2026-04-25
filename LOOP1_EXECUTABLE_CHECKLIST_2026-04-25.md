# Loop 1: Deploy → Validate → Learn (EXECUTABLE CHECKLIST)

**Status**: Ready to execute immediately  
**Estimated Duration**: 2 hours  
**Owner**: DevOps/Backend  

---

## ✅ Pre-Deployment (5 min)

- [ ] All tests passing locally
  ```bash
  npm test
  npm run lint
  npm run type-check
  ```

- [ ] Git status clean
  ```bash
  git status
  # Should be: "nothing to commit, working tree clean"
  ```

- [ ] Recent commits reviewed
  ```bash
  git log --oneline | head -10
  # Latest: 6dacbab SESSION_SUMMARY
  ```

---

## ✅ Deploy to Staging (10 min)

**Command**:
```bash
wrangler deploy --env staging
```

**Watch output for**:
- No build errors
- No type errors
- Deployment succeeded message
- No KV namespace errors

**Smoke test on staging** (verify endpoint works):
```bash
# Test 1: /my returns HTML
curl -s https://staging-visibility.clodo.dev/my \
  -H "User-Agent: test" | head -c 100

# Test 2: /admin/my-diagnostic returns JSON
curl -s -X POST https://staging-visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer test-token" \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com"}' | jq '.refresh.outcome // "FIELD_MISSING"'

# Expected output for Test 2: Either a value (success/hard-fail/etc) or "FIELD_MISSING" if not deployed
```

---

## ✅ Deploy to Production (Canary 5%) (5 min)

**Verify current production state**:
```bash
# Capture baseline error rate (next 2 min)
wrangler tail --env production 2>&1 | tee /tmp/baseline.log | grep -i "error\|500" &
BASELINE_PID=$!
sleep 120
kill $BASELINE_PID

# Count errors in baseline
grep -c "error\|500" /tmp/baseline.log || echo "0"
# Note this number as BASELINE_ERRORS
```

**Deploy with traffic splitting** (using environment):
```bash
# If using route-based canary:
wrangler deploy --env production

# OR if using Cloudflare percentage routing:
# (Set in wrangler.toml or Cloudflare dashboard to route 5% to new version)
```

**Monitor production for 5 minutes**:
```bash
# Watch tail for new errors
wrangler tail --env production 2>&1 | tee /tmp/canary.log &
CANARY_PID=$!
sleep 300
kill $CANARY_PID

# Compare error rate
grep -c "error\|500" /tmp/canary.log || echo "0"
# If this is <= BASELINE_ERRORS, proceed to 100% deployment
```

**If canary looks good, expand to 100%**:
```bash
# Update wrangler.toml traffic percentage to 100%
# Deploy again
wrangler deploy --env production
```

---

## ✅ Validate Against Control Tenants (45 min)

### Tenant 1: Primary Problem User
**Email**: `clodoprod@gmail.com`  
**Site**: `https://visibility.clodo.dev`

**Step 1: Baseline probe (before refresh)**
```bash
BEFORE=$(curl -s -X POST https://visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "clodoprod@gmail.com",
    "siteUrl": "https://visibility.clodo.dev",
    "forceRefresh": false,
    "days": 90
  }')

echo "$BEFORE" | jq '{
  outcome: .refresh.outcome,
  queries: .counters.before.queriesCount,
  pages: .counters.before.pagesCount,
  tokenConnected: .auth.hasAccessToken,
  allDimensionsFailed: .counters.before.gscMeta.allDimensionsFailed
}' > /tmp/tenant1_before.json

cat /tmp/tenant1_before.json
```

**Expected output**:
```json
{
  "outcome": "not-requested",
  "queries": 0,
  "pages": 0,
  "tokenConnected": true,
  "allDimensionsFailed": true
}
```

**Step 2: Forced refresh (after change deployment)**
```bash
AFTER=$(curl -s -X POST https://visibility.clodo.dev/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "clodoprod@gmail.com",
    "siteUrl": "https://visibility.clodo.dev",
    "forceRefresh": true,
    "days": 90
  }')

echo "$AFTER" | jq '{
  outcome: .refresh.outcome,
  triggered: .refresh.triggered,
  error: .refresh.error,
  queriesAfter: .counters.after.queriesCount,
  pagesAfter: .counters.after.pagesCount,
  allDimensionsFailed: .refresh.probe.gscMeta.allDimensionsFailed,
  queryDiagnosticsCount: (.refresh.probe.gscMeta.queryDiagnostics | length),
  firstDimensionStatus: .refresh.probe.gscMeta.queryDiagnostics[0].status
}' > /tmp/tenant1_after.json

cat /tmp/tenant1_after.json

# Also save full diagnostic for analysis
echo "$AFTER" | jq '.' > /tmp/tenant1_full_diagnostic.json
```

**Expected output** (one of):
```json
{
  "outcome": "hard-fail",
  "triggered": true,
  "error": "all_gsc_dimensions_failed",
  "queryDiagnosticsCount": 9
}
```

OR

```json
{
  "outcome": "success",
  "triggered": true,
  "queriesAfter": 100,
  "pagesAfter": 50,
  "queryDiagnosticsCount": 9
}
```

**Step 3: Verify hard-fail guard (KV was NOT written)**
```bash
# If outcome is hard-fail, verify KV write didn't happen
KV_VALUE=$(wrangler kv:key get user:clodoprod@gmail.com:latest-consolidated)

# Check if KV was updated
if echo "$KV_VALUE" | jq '.cachedAt' | grep -q "$(date +%s | cut -c1-8)"; then
  echo "❌ FAIL: KV was written despite hard-fail (guard not working)"
else
  echo "✅ PASS: KV was not written (hard-fail guard working)"
fi
```

**Step 4: Verify diagnostics structure**
```bash
echo "$AFTER" | jq '.refresh.probe.gscMeta.queryDiagnostics[] | {
  dimension,
  status,
  failureClass
}' > /tmp/tenant1_diagnostics.json

cat /tmp/tenant1_diagnostics.json

# Count successes and failures
echo "Dimensions summary:"
jq -s 'group_by(.status) | map({status: .[0].status, count: length})' /tmp/tenant1_diagnostics.json
```

---

### Tenant 2, 3, 4: Repeat for 3 Additional Tenants

**For each tenant** (similar structure):
```bash
# Identify 3 more active users
TENANT_LIST=("user2@example.com" "user3@example.com" "user4@example.com")

for TENANT in "${TENANT_LIST[@]}"; do
  echo "=== Testing $TENANT ==="
  
  # Get their site (you may need to look this up)
  SITE="https://example.com"
  
  # Repeat steps above
  # ...
done
```

---

## ✅ Analyze Results (20 min)

### Aggregate Results Table

**Fill this in after testing all 4 tenants**:

| Tenant | Before Outcome | After Outcome | Queries Delta | Pages Delta | Diagnostics Present | Status |
|--------|----------------|---------------|---------------|-------------|---------------------|--------|
| clodoprod@gmail.com | not-requested | hard-fail | 0 | 0 | ✅ | ❌ Hard-fail |
| user2@example.com | not-requested | ? | ? | ? | ? | ? |
| user3@example.com | not-requested | ? | ? | ? | ? | ? |
| user4@example.com | not-requested | ? | ? | ? | ? | ? |

### Key Findings

**Answer these questions**:

1. **Hard-Fail Guard Working?**
   ```
   - [ ] For outcomes = hard-fail, KV was NOT written (guard worked)
   - [ ] For outcomes = success/partial, KV WAS written (normal behavior)
   ```

2. **Diagnostics Field Present?**
   ```
   - [ ] All responses include refresh.outcome
   - [ ] All responses include refresh.probe.gscMeta.queryDiagnostics
   - [ ] Diagnostics array has 9 entries (one per dimension)
   ```

3. **Any Tenants Improved?**
   ```
   - [ ] Query counts increased from before to after
   - [ ] Page counts increased from before to after
   - [ ] outcomes transitioned from hard-fail to success/partial
   ```

4. **Pattern Analysis: Why are tenants failing?**
   ```bash
   # Analyze failure classes
   jq -r '.queryDiagnostics[] | .failureClass' /tmp/tenant*_diagnostics.json | sort | uniq -c
   
   # Example output:
   # 5 auth
   # 3 timeout
   # 1 not_found
   ```

   **Most common failure**: ?
   **Hypothesis**: ?

---

## ✅ Update Evidence Log (5 min)

**Edit file**: [INCIDENT_EVIDENCE_LOG_2026-04-25.md](INCIDENT_EVIDENCE_LOG_2026-04-25.md)

**Add section**:
```markdown
### Probe N: Phase 1 Deployment Validation (2026-04-25 {TIME}Z)

**Deployment**: Phase 1 instrumentation (per-dimension diagnostics + hard-fail guard)

**Tenants Tested**:
- clodoprod@gmail.com: outcome=hard-fail, all_9_dims_failed=true, KV_not_written=true ✅
- user2@example.com: outcome={outcome}, pattern={pattern}
- user3@example.com: outcome={outcome}, pattern={pattern}
- user4@example.com: outcome={outcome}, pattern={pattern}

**Key Findings**:
- Hard-fail guard is working correctly (preventing KV writes)
- Diagnostics are being captured for all 9 dimensions
- Most common failure: {failure_class}
- {finding 3}

**Pattern Analysis**:
- {pattern 1}: affects {count} tenants
- {pattern 2}: affects {count} tenants

**Root Cause Hypothesis** (Updated):
{new hypothesis based on diagnostics}

**Next Action**:
- [ ] If failures are auth-related → Phase 2B (token revalidation)
- [ ] If failures are timeout-related → Investigate GSC API or network
- [ ] If failures are mixed → Proceed to Phase 2A (KV infrastructure audit)
```

---

## ✅ Decision Point: What's Next? (5 min)

**Read the findings and choose ONE**:

### Path A: Hard-Fail Guard Working ✅ → Continue to Phase 2A
If:
- [ ] Hard-fail guard successfully prevented KV writes
- [ ] Diagnostics are present and detailed
- [ ] Some tenants showing success/partial outcomes

**Next**: Execute Loop 2 → Phase 2A (KV Infrastructure Audit)
- Prove namespace identity (runtime-vs-CLI)
- Audit KV key taxonomy
- Implement diagnostic envelope

---

### Path B: Auth Failures (401/403) → Investigate Token
If:
- [ ] Most queryDiagnostics showing failureClass=auth
- [ ] tokenConnected=true but queries still failing
- [ ] Token refresh attempts visible in response

**Next**: Execute Loop 2 → Phase 2B Prep
- Add forced token revalidation before queries
- Implement token refresh retry logic
- Add token state machine telemetry

---

### Path C: Timeout Failures → Investigate GSC API
If:
- [ ] Most queryDiagnostics showing failureClass=timeout
- [ ] All dimensions timing out consistently
- [ ] No auth errors

**Next**: Execute Loop 2 → GSC API Investigation
- Check GSC API status page
- Reduce query timeout threshold
- Implement batch query optimization
- Investigate network/latency issues

---

### Path D: Mixed Failures → Full Phase 2A+2B
If:
- [ ] Mix of auth, timeout, and other failures
- [ ] No clear pattern

**Next**: Execute Loop 2A (KV Infrastructure) AND Loop 2B (Token Fix)
- Parallel track both improvements
- Monitor each independently

---

## ✅ Commit Results (5 min)

```bash
# Add evidence updates
git add INCIDENT_EVIDENCE_LOG_2026-04-25.md

# Commit with findings
git commit -m "docs: add Loop 1 deployment validation results and path decision"

# Log output
git log --oneline | head -5
```

---

## ✅ Loop 1 Sign-Off Checklist

- [ ] Phase 1 instrumentation deployed to staging
- [ ] Canary deployed to production (5% traffic)
- [ ] No increase in error rates
- [ ] 4 control tenants tested
- [ ] Hard-fail guard verified working
- [ ] Diagnostics field present in all responses
- [ ] Pattern analysis completed
- [ ] Path decision made (A, B, C, or D)
- [ ] Evidence log updated
- [ ] Results committed
- [ ] Team notified of findings

---

## If Something Goes Wrong

### Error: "refresh.outcome field missing"
**Cause**: Deployment didn't include latest code  
**Fix**: 
```bash
git log --oneline | head -3
git show 6dacbab --stat  # Verify commit includes changes
wrangler deploy --env production --force
```

### Error: "Admin token invalid"
**Cause**: Token expired or wrong environment  
**Fix**:
```bash
# Regenerate or verify token
echo $ADMIN_TOKEN | cut -c1-20  # First 20 chars
# Should not be empty
```

### Error: "KV key not found"
**Cause**: KV namespace mismatch  
**Fix**:
```bash
# Verify namespace in wrangler.toml
grep -A2 kv_namespaces config/wrangler.toml

# Verify environment
echo $CF_ACCOUNT_ID
wrangler whoami
```

### Error: "SSL certificate error"
**Cause**: Staging domain not set up  
**Fix**:
```bash
# Use production instead for validation
# Or set up staging CNAME in Cloudflare DNS
```

---

## Loop 1 Estimated Timeline

| Step | Duration | Status |
|------|----------|--------|
| Pre-deployment checks | 5 min | ⏸️ Awaiting execution |
| Deploy to staging | 10 min | ⏸️ Awaiting execution |
| Canary to production | 15 min | ⏸️ Awaiting execution |
| Validate 4 tenants | 45 min | ⏸️ Awaiting execution |
| Analyze results | 20 min | ⏸️ Awaiting execution |
| Update evidence log | 5 min | ⏸️ Awaiting execution |
| **Total** | **~2 hours** | ⏸️ **Awaiting execution** |

---

## Ready to Execute?

**Once you run this checklist**, come back with:
1. Results from each tenant (paste the JSON output)
2. Pattern analysis (what failures are common?)
3. Decision on next path (A, B, C, or D)
4. Any blockers or errors

Then we execute **Loop 2** with continuous improvement from there.

