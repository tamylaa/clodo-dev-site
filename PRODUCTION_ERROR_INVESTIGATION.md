# 🚨 Production Error Investigation - April 22, 2026

## Error Summary
**Endpoint:** `GET /api/my/recommendations`  
**Status:** HTTP 500  
**User Impact:** "All Recommendations" tab not loading  
**Deployed Version:** `b419bcf3-3e64-472e-9215-9eb5c8a314c5`

---

## ✅ Code Validation (Local)

All checks pass locally:
- ✅ `serializeRecommendation` properly exported from data-helpers.mjs
- ✅ `TTL.CACHE_SHORT` exists in ttl.mjs (value: 300 seconds)
- ✅ Route `/api/my/recommendations` correctly mapped in index-notification.mjs
- ✅ Import statements correct
- ✅ No TypeScript errors
- ✅ No linting errors
- ✅ 7,116/7,116 tests passing

---

## 🔍 Diagnostic Steps

### 1. **Check Real-Time Logs**
```bash
cd config
npx wrangler tail --env="" --format=json
```

Then trigger the error again by clicking "All Recommendations" tab.

**What to look for:**
- Actual error message
- Stack trace
- Which line is failing

### 2. **Check Cloudflare Dashboard**
- Go to: https://dash.cloudflare.com
- Navigate to: Workers → visibility-analytics → Logs
- Filter by: Last 15 minutes, Status 500
- Look for: Error messages, stack traces

### 3. **Verify Deployed Code**
```bash
cd config
npx wrangler deployments list
```

Check if version `b419bcf3-3e64-472e-9215-9eb5c8a314c5` is actually active.

---

## 🔧 Immediate Rollback (if needed)

If error is critical and blocking users:

```bash
cd config
npx wrangler rollback --env=""
```

This will revert to the previous stable deployment.

---

## 🐛 Likely Causes (Ordered by Probability)

### 1. **Cold Start / Module Loading Issue**
- **Symptom:** First request after deployment fails, subsequent work
- **Test:** Refresh the page, try "All Recommendations" again
- **Fix:** Usually resolves itself after warmup

### 2. **Missing Data in KV**
-  **Symptom:** User has no cached consolidated data
- **Error location:** Line 104 in recommendations-api.mjs
- **Logs would show:** `"recommendations_api_no_cache"`
- **Expected response:** HTTP 404, not 500
- **But:** If `consolidatedData.insights` is undefined, `rankPriorities()` might throw

### 3. **Ranking Engine Error**
- **Symptom:** `rankPriorities()` throws exception
- **Error location:** Line 138 in recommendations-api.mjs  
- **Possible cause:** Malformed insights data

### 4. **Serialization Error**
- **Symptom:** `serializeRecommendation()` throws on unexpected data shape
- **Error location:** Line 153 in recommendations-api.mjs
- **Possible cause:** Missing required fields in ranked items

### 5. **KV Write Failure**
- **Symptom:** Cache write throws (but we wrap in `.catch()`)
- **Error location:** Line 163-171 in recommendations-api.mjs
- **Expected:** Should log warning, not throw

---

## 🔬 Debugging Commands

### Test endpoint directly (after getting session cookie):
```bash
# Get session cookie from browser DevTools (Application → Cookies)
# Then:
curl -H "Cookie: session=YOUR_SESSION_COOKIE" \
  https://visibility-analytics.wetechfounders.workers.dev/api/my/recommendations \
  -v
```

### Check deployed bundle integrity:
```bash
cd config
npx wrangler deploy --dry-run
# Verify bundle size matches: ~5992 KiB
```

---

## 🛡️ Quick Fix Options

### Option 1: Add Defensive Checks (Hotfix)
If data shape issue, add validation before `rankPriorities()`:

```javascript
// Line ~135 in recommendations-api.mjs
const insights = Array.isArray(consolidatedData?.insights) 
  ? consolidatedData.insights 
  : [];

const rankedPriorities = rankPriorities(
  insights,
  aiRecs,
  consolidatedData
);
```

### Option 2: Bypass Cache (Temporary)
Remove caching temporarily to isolate issue:

```javascript
// Comment out cache read (line 78-100)
// Just fetch consolidatedData directly
```

### Option 3: Return Mock Data (Emergency)
If critical, return empty array temporarily:

```javascript
// At top of try block:
return new Response(JSON.stringify({ 
  ranked: [], 
  opportunities: { stats: { totalPotentialClicks: 0 } } 
}), { 
  status: 200,
  headers: { 'Content-Type': 'application/json' }
});
```

---

## 📊 Expected vs Actual Behavior

**Expected (cache miss):**
1. Check KV for cached ranked results → miss
2. Load consolidatedData + aiResults (parallel)
3. Call `rankPriorities(insights, aiRecs, consolidatedData)`
4. Serialize with `serializeRecommendation`
5. Cache result in KV
6. Return JSON with HTTP 200

**Actual:**
- HTTP 500 error
- Falls into catch block (line 197)
- Returns generic error response

---

## 🎯 Next Steps

**Immediate:**
1. Run `npx wrangler tail` to see actual error
2. Check if error persists on retry (could be cold start)
3. Verify user has consolidated data in KV

**If error persists:**
1. Rollback deployment
2. Add defensive checks locally
3. Test with `wrangler dev`
4. Redeploy with fixes

**If error resolved (cold start):**
1. Monitor for recurrence
2. Consider adding cold start handling
3. No action needed

---

## 📝 Error Logging Enhancement

Add to catch block to improve debugging:

```javascript
catch (err) {
  logger.error('recommendations_api_failed', {
    message: err?.message || 'unknown error',
    stack: err?.stack,
    email: sessionUser?.email,
    hasConsolidatedData: !!consolidatedData,
    insightsCount: consolidatedData?.insights?.length,
    aiRecsCount: aiRecs?.length,
  });
  // ... existing error response
}
```

---

## 🔗 References

- Deployed code: [recommendations-api.mjs](../src/workers/recommendations-api.mjs)
- TTL config: [ttl.mjs](../src/config/ttl.mjs)
- Serialization: [data-helpers.mjs](../src/visualization/cockpit/utils/data-helpers.mjs)
- Routing: [index-notification.mjs](../src/workers/index-notification.mjs)
- Deployment summary: [DEPLOYMENT_SUMMARY_2026-04-22.md](./DEPLOYMENT_SUMMARY_2026-04-22.md)
