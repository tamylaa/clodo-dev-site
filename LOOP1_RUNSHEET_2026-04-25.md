# LOOP 1 RUNSHEET (Copy-Paste Ready)

**TL;DR**: Deploy Phase 1, test 4 tenants, learn what's failing  
**Time**: ~2 hours  
**Go/No-Go**: All code committed ✅, tests passing 17/17 ✅, deployment ready ✅  

---

## STEP 1: Local Validation (5 min)

Copy-paste this:
```bash
cd d:\coding\clodo-dev-site\visibility-analytics

# Verify all tests pass
npm test

# Verify no lint errors
npm run lint

# Verify no type errors
npm run type-check

# Check git is clean
git status
```

**Expected**: All green, "working tree clean"

---

## STEP 2: Deploy to Staging (10 min)

Copy-paste this:
```bash
# Deploy to staging
wrangler deploy --env staging

# Verify deployment succeeded
wrangler deployments list --env staging | head -5
```

**Expected**: Latest deployment shows your commit (c0fb554) and status "ok"

---

## STEP 3: Deploy to Production Canary (5 min)

**NOTE**: Only 5% traffic, can rollback instantly if needed

Copy-paste this:
```bash
# Deploy to production (if canary setup configured)
wrangler deploy --env production

# Monitor for 5 minutes
wrangler tail --env production | tee /tmp/canary_logs.txt &
MONITOR_PID=$!

# Wait 5 minutes
timeout 300 tail -f /tmp/canary_logs.txt

# Kill monitor
kill $MONITOR_PID

# Check if error rate increased
grep -c "error\|500" /tmp/canary_logs.txt || echo "0"
```

**Expected**: Error count = 0 or same as baseline

---

## STEP 4: Test Tenant #1 - clodoprod@gmail.com

Set these environment variables first:
```bash
export ADMIN_TOKEN="your-admin-bearer-token-here"
export VISIBILITY_URL="https://visibility.clodo.dev"
```

Copy-paste this:
```bash
# Test 1: Before refresh
BEFORE=$(curl -s -X POST $VISIBILITY_URL/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "clodoprod@gmail.com",
    "siteUrl": "https://visibility.clodo.dev",
    "forceRefresh": false,
    "days": 90
  }')

echo "=== BEFORE REFRESH ==="
echo "$BEFORE" | jq '{
  outcome: .refresh.outcome,
  queries: .counters.before.queriesCount,
  pages: .counters.before.pagesCount
}'

# Test 2: After forced refresh
AFTER=$(curl -s -X POST $VISIBILITY_URL/admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "clodoprod@gmail.com",
    "siteUrl": "https://visibility.clodo.dev",
    "forceRefresh": true,
    "days": 90
  }')

echo -e "\n=== AFTER REFRESH ==="
echo "$AFTER" | jq '{
  outcome: .refresh.outcome,
  queriesDelta: (.counters.after.queriesCount - .counters.before.queriesCount),
  pagesDelta: (.counters.after.pagesCount - .counters.before.pagesCount),
  diagnosticsCount: (.refresh.probe.gscMeta.queryDiagnostics | length),
  allDimensionsFailed: .refresh.probe.gscMeta.allDimensionsFailed
}'

# Test 3: Save full diagnostic for analysis
echo "$AFTER" | jq '.' > /tmp/tenant1_diagnostic.json
echo "Full diagnostic saved to /tmp/tenant1_diagnostic.json"
```

**Expected outcomes** (one of these):

| Scenario | refresh.outcome | queriesDelta | Success? |
|----------|-----------------|--------------|----------|
| Hard-fail (all dims failed) | `hard-fail` | 0 | ✅ (guard working) |
| Success | `success` | > 0 | ✅ (data recovered) |
| Partial | `partial` | > 0 | ✅ (partial data) |

---

## STEP 5: Test Tenant #2 (Repeat Step 4)

Pick another active user:
```bash
# Modify the email and siteUrl, run same test
export TENANT2_EMAIL="user2@example.com"
export TENANT2_URL="https://example.com"

# Copy Step 4 commands above, replace emails
# ...
```

---

## STEP 6: Test Tenant #3 (Repeat Step 4)

```bash
export TENANT3_EMAIL="user3@example.com"
export TENANT3_URL="https://example.com"
# ...
```

---

## STEP 7: Test Tenant #4 (Repeat Step 4)

```bash
export TENANT4_EMAIL="user4@example.com"
export TENANT4_URL="https://example.com"
# ...
```

---

## STEP 8: Analyze Results (10 min)

Copy-paste this:
```bash
# Count outcomes across all tenants
echo "=== OUTCOMES SUMMARY ==="
for f in /tmp/tenant*_diagnostic.json; do
  echo "$f:"
  jq '.refresh.outcome' "$f"
done

# Count hard-fails vs successes
echo -e "\n=== FAILURE ANALYSIS ==="
grep -h '"outcome"' /tmp/tenant*_diagnostic.json | sort | uniq -c

# Extract failure patterns
echo -e "\n=== FAILURE CLASSES ==="
jq -h '.refresh.probe.gscMeta.queryDiagnostics[] | .failureClass' /tmp/tenant*_diagnostic.json | sort | uniq -c
```

**Look for**:
- All outcomes = hard-fail? → Pattern: Auth or site-resolution issue
- Mix of hard-fail and success? → Pattern: Some users affected, others not
- All outcomes = success? → Data recovered! 🎉

---

## STEP 9: Document Finding (5 min)

Edit this file: [INCIDENT_EVIDENCE_LOG_2026-04-25.md](INCIDENT_EVIDENCE_LOG_2026-04-25.md)

Add a section like:
```markdown
### Loop 1 Results (2026-04-25 {TIME}Z)

**Tenants Tested**:
1. clodoprod@gmail.com: outcome=hard-fail, allDimensionsFailed=true
2. user2@example.com: outcome=?, queriesDelta=?
3. user3@example.com: outcome=?, queriesDelta=?
4. user4@example.com: outcome=?, queriesDelta=?

**Pattern**: {hard-fail-100% OR mixed-outcomes OR success}

**Root Cause Hypothesis** (NEW):
- All failures = {auth/timeout/site-resolution/other}?
- Any successes indicate issue is not pervasive

**Next Loop Priority**:
- [ ] Path A: KV infrastructure audit
- [ ] Path B: Token revalidation
- [ ] Path C: GSC API investigation
- [ ] Path D: Mixed failures (A+B parallel)
```

---

## STEP 10: Commit & Report (3 min)

```bash
git add INCIDENT_EVIDENCE_LOG_2026-04-25.md
git commit -m "docs: add Loop 1 validation results for 4 control tenants"
git log --oneline | head -3
```

---

## ⏮️ IF YOU HIT ISSUES

### Issue: "Authorization: Bearer token failed"
**Fix**: 
```bash
# Get valid admin token (ask team)
export ADMIN_TOKEN="paste-token-here"

# Test token
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" \
  $VISIBILITY_URL/admin/status | jq '.authenticated'
# Expected: true
```

### Issue: "refresh.outcome field missing"
**Fix**: Code didn't deploy
```bash
# Verify latest commit has your changes
git show HEAD --stat | grep -i "gsc-fetcher\|enrichment-entry"

# Force redeploy
wrangler deploy --env production --force
```

### Issue: "curl: command not found"
**Fix**: Use PowerShell instead
```powershell
$response = Invoke-WebRequest -Uri "$env:VISIBILITY_URL/admin/my-diagnostic" `
  -Method POST `
  -Headers @{"Authorization" = "Bearer $env:ADMIN_TOKEN"} `
  -ContentType "application/json" `
  -Body '{...}'

$response.Content | ConvertFrom-Json | ConvertTo-Json
```

### Issue: "jq: command not found"
**Fix**: Install jq or use PowerShell
```bash
# Option 1: Install jq
choco install jq

# Option 2: Use PowerShell ConvertFrom-Json instead
```

---

## ✅ DONE CHECKLIST

- [ ] Local validation passed (npm test, lint, type-check)
- [ ] Deployed to staging
- [ ] Deployed to production (5% canary)
- [ ] No error rate increase
- [ ] Tested tenant #1 (before/after)
- [ ] Tested tenant #2 (before/after)
- [ ] Tested tenant #3 (before/after)
- [ ] Tested tenant #4 (before/after)
- [ ] Analyzed results
- [ ] Updated evidence log
- [ ] Committed changes
- [ ] Identified next loop priority

---

## 📊 EXPECTED LOOP 1 OUTPUT

**If successful, you'll have**:
1. ✅ Phase 1 code running in production
2. ✅ Hard-fail guard preventing zero-data caches
3. ✅ Per-dimension diagnostics visible in responses
4. ✅ Clear pattern of what's failing (auth/timeout/mixed/success)
5. ✅ Evidence log updated with findings
6. ✅ Path A/B/C/D decision made for Loop 2

**Then proceed to Loop 2**: [CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md](CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md)

---

**Ready? Copy Step 1 commands and paste them into terminal. Report back with results.**

