# OAuth Testing Guide

## Quick Access Links

| Component | URL | Notes |
|-----------|-----|-------|
| Main Worker | https://visibility-analytics.wetechfounders.workers.dev | All OAuth routes here |
| Cockpit Dashboard | https://visibility-analytics.wetechfounders.workers.dev/cockpit-oauth-protected.html | OAuth-protected UI |
| OAuth Diagnostics | https://visibility-analytics.wetechfounders.workers.dev/admin/oauth/diagnostics | Admin endpoint (Bearer token required) |
| OAuth Status | https://visibility-analytics.wetechfounders.workers.dev/api/oauth/google/status | Public endpoint (no auth) |

---

## Testing OAuth Endpoints

### 1. Test Bearer Token Authentication

**Admin Token (from .env):**
```
ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U
```

**PowerShell Command:**
```powershell
$token = "Bearer ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U"
$response = Invoke-WebRequest -Uri "https://visibility-analytics.wetechfounders.workers.dev/admin/oauth/diagnostics" `
  -Headers @{"Authorization"=$token} `
  -UseBasicParsing
Write-Host "Status: $($response.StatusCode)"
$response.Content | ConvertFrom-Json | ConvertTo-Json -Depth 5
```

**cURL Command:**
```bash
curl -H "Authorization: Bearer ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U" \
  https://visibility-analytics.wetechfounders.workers.dev/admin/oauth/diagnostics
```

**Node.js Code:**
```javascript
const token = 'ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U';
const response = await fetch(
  'https://visibility-analytics.wetechfounders.workers.dev/admin/oauth/diagnostics',
  { headers: { 'Authorization': `Bearer ${token}` } }
);
const data = await response.json();
console.log(data);
```

### 2. Test Public Status Endpoint

**PowerShell:**
```powershell
$response = Invoke-WebRequest -Uri "https://visibility-analytics.wetechfounders.workers.dev/api/oauth/google/status" `
  -UseBasicParsing
Write-Host "Status: $($response.StatusCode)"
$response.Content | ConvertFrom-Json | ConvertTo-Json
```

**cURL:**
```bash
curl https://visibility-analytics.wetechfounders.workers.dev/api/oauth/google/status
```

### 3. Test Multiple Admin Endpoints

```powershell
$token = "Bearer ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U"
$baseUrl = "https://visibility-analytics.wetechfounders.workers.dev"

$endpoints = @(
  "admin/oauth/diagnostics",
  "admin/oauth/config",
  "admin/oauth/tokens",
  "admin/oauth/audit",
  "admin/oauth/errors"
)

foreach ($endpoint in $endpoints) {
  Write-Host "Testing: $endpoint"
  $response = Invoke-WebRequest -Uri "$baseUrl/$endpoint" `
    -Headers @{"Authorization"=$token} `
    -UseBasicParsing
  Write-Host "  Status: $($response.StatusCode)" -ForegroundColor Green
}
```

---

## Testing Cockpit Dashboard

### 1. Open in Browser

**URL:**
```
https://visibility-analytics.wetechfounders.workers.dev/cockpit-oauth-protected.html
```

### 2. Expected Behavior

**Before Authentication:**
- Shows "🔐 Secure Connection Required" message
- "🔗 Connect Google Account" button is active
- Dashboard is hidden

**After Clicking Connect:**
- Popup window opens with Google Sign-In
- User completes Google authentication
- Dashboard appears with:
  - User email display
  - Connection status: ✅ Connected
  - Mock analytics data (impressions, clicks, CTR, position)
  - Disconnect button

### 3. Browser Console Debugging

Open Developer Tools (F12) and check Console for:
- Status check logs
- OAuth flow progression
- Error messages
- API response details

**Expected Console Messages:**
```
Status check error: ...  // If not connected (expected)
OAuth initiation error: ... // If Google credentials not configured (expected)
```

### 4. Test Disconnect Flow

- Click "Disconnect" button in dashboard
- Confirm disconnection
- Dashboard should hide, auth gate should show
- Browser should return to login state

---

## Authentication Format Reference

### ✅ CORRECT Format
```
Authorization: Bearer ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U
```

### ❌ INCORRECT Formats

**Query Parameter** (will fail with 403):
```
GET /admin/oauth/diagnostics?token=ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U
```

**Different Header Format**:
```
X-Admin-Token: ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U  // Won't work
```

**Missing "Bearer" Prefix**:
```
Authorization: ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U  // Won't work
```

---

## OAuth Routes Reference

### Public Routes (No Authentication)
```
GET  /api/oauth/google/status           Check if connected
POST /api/oauth/google/initiate         Start OAuth flow
GET  /api/oauth/google/callback         OAuth provider callback
POST /api/oauth/google/disconnect       Revoke connection
```

### Admin Routes (Bearer Token Required)
```
GET  /admin/oauth/diagnostics           System health check
GET  /admin/oauth/config                Configuration status
GET  /admin/oauth/tokens                List issued tokens
GET  /admin/oauth/audit                 View audit log
GET  /admin/oauth/errors                Track errors
POST /admin/oauth/refresh               Refresh tokens
POST /admin/oauth/disconnect            Force disconnect
```

---

## Shopify App Integration

### App Details
- **Name:** shopify-seo-app
- **Service Binding:** Connected to main worker
- **OAuth Routes:** 4 routes integrated

### Testing Service Binding
The Shopify app accesses OAuth via service binding (zero-latency):

```javascript
// In shopify-app code
const mainWorker = env.ANALYTICS_ENGINE; // Service binding
const response = await mainWorker.fetch(new Request(url, options));
```

---

## Diagnostic Commands

### Full Health Check
```powershell
$token = "Bearer ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U"
$diag = Invoke-WebRequest -Uri "https://visibility-analytics.wetechfounders.workers.dev/admin/oauth/diagnostics" `
  -Headers @{"Authorization"=$token} `
  -UseBasicParsing | ConvertFrom-Json

# Check configuration warnings
$diag.health.checks.configuration.issues | ForEach-Object { Write-Host "⚠️ $_" }

# Check token status
Write-Host "Connected Providers:"
$diag.tokens | Get-Member -MemberType NoteProperty | ForEach-Object {
  $provider = $_.Name
  $connected = $diag.tokens.$provider.connected
  Write-Host "  $provider: $(if ($connected) {'✅'} else {'❌'})"
}

# Check error rate
Write-Host "Error Metrics:"
Write-Host "  Total Events: $($diag.health.checks.errors.totalEvents)"
Write-Host "  Failed: $($diag.health.checks.errors.failedEvents)"
```

### Monitor Audit Log
```powershell
$token = "Bearer ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U"
$audit = Invoke-WebRequest -Uri "https://visibility-analytics.wetechfounders.workers.dev/admin/oauth/audit" `
  -Headers @{"Authorization"=$token} `
  -UseBasicParsing | ConvertFrom-Json

Write-Host "Recent OAuth Events:"
Write-Host "  Total: $($audit.totalEvents)"
Write-Host "  Successful: $($audit.successfulEvents)"
Write-Host "  Failed: $($audit.failedEvents)"
Write-Host "  Success Rate: $($audit.successRate)"
```

---

## Completing OAuth Configuration

To fully activate OAuth authentication, set these secrets in Cloudflare:

```bash
# In project root:
cd config

# Set Google Client ID
wrangler secret put GOOGLE_CLIENT_ID
# Paste your Google OAuth Client ID

# Set Google Client Secret  
wrangler secret put GOOGLE_CLIENT_SECRET
# Paste your Google OAuth Client Secret

# Set encryption key
wrangler secret put OAUTH_ENCRYPTION_KEY
# Generate a strong random string (min 32 chars)
# Example: openssl rand -hex 32

# Redeploy after adding secrets
npx wrangler deploy --env=""
```

---

## Expected Test Results

### Successful Bearer Token Test
```
Status: 200
✅ File is accessible!
Content Type: application/json
Response: {"health":{"status":"warning",...}}
```

### Successful Status Check
```
Status: 200
{
  "connected": false,
  "provider": "gsc",
  "userId": null
}
```

### Cockpit Dashboard Load
1. Page opens with auth gate ✅
2. "Connect Google Account" button visible ✅
3. Console shows status check attempt ✅
4. No JavaScript errors in console ✅

---

## Troubleshooting Test Failures

### 403 Forbidden on Admin Routes
**Problem:** Using wrong auth format
**Solution:** Use `Authorization: Bearer TOKEN` header, not query parameter

### 404 Not Found on /cockpit-oauth-protected.html
**Problem:** Static assets not deployed
**Solution:** Ensure `assets = { directory = "../public" }` in wrangler.toml and redeploy

### CORS Error in Browser Console
**Problem:** Cross-origin request blocked
**Solution:** Main worker includes proper CORS headers. Check for custom proxy issues.

### "Missing GOOGLE_CLIENT_ID" Warning
**Problem:** Secrets not set in Cloudflare
**Solution:** Expected until configuration is complete. Use `wrangler secret put` to set values.

### Cockpit Dashboard Shows "Failed to load"
**Problem:** OAuth endpoint not responding or misconfigured
**Solution:** 
1. Check Bearer token is valid
2. Verify endpoint URLs match deployment URL
3. Check console for specific error message

---

## Performance Testing

### Endpoint Response Times
```powershell
# Measure response time
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$response = Invoke-WebRequest -Uri "https://visibility-analytics.wetechfounders.workers.dev/api/oauth/google/status" `
  -UseBasicParsing
$sw.Stop()
Write-Host "Response time: $($sw.ElapsedMilliseconds)ms"
```

**Expected:** < 100ms globally (often sub-50ms)

---

## Next Testing Phases

### Phase 1: Component Testing ✅ COMPLETE
- Bearer token authentication
- OAuth endpoints responding
- Static HTML deployment
- Admin route access

### Phase 2: Integration Testing (READY FOR)
- Full OAuth flow with real Google account
- Token encryption/storage
- Multi-tenant scenarios
- Shopify app integration

### Phase 3: Performance Testing (READY FOR)
- Load testing with 100+ concurrent requests
- Token refresh cycle performance
- Audit log performance under high volume
- Geographic latency testing

---

## Support & Debugging

### Enable Debug Logging
In browser console:
```javascript
// Add to cockpit-oauth-protected.html for debugging
const CockpitOAuth = class {
  constructor() {
    this.DEBUG = true;
    console.log('CockpitOAuth initialized');
    this.checkAuthStatus();
  }
  // ... rest of class
}
```

### View Raw Response
```powershell
$token = "Bearer ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U"
$response = Invoke-WebRequest -Uri "https://visibility-analytics.wetechfounders.workers.dev/admin/oauth/diagnostics" `
  -Headers @{"Authorization"=$token} `
  -UseBasicParsing

# Save to file for analysis
$response.Content | Set-Content "oauth-response.json" -Encoding UTF8

# Parse and pretty-print
ConvertFrom-Json $response.Content | ConvertTo-Json -Depth 10 | Out-File "oauth-response-formatted.json"
```

---

## Summary

✅ All OAuth endpoints are deployed and tested  
✅ Bearer token authentication verified working  
✅ Cockpit dashboard live and accessible  
✅ Admin diagnostics endpoint functioning  
✅ System ready for full OAuth configuration  

**Next Step:** Add Google OAuth credentials via `wrangler secret put` commands to enable full authentication flow.
