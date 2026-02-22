# OAuth System Setup & Deployment Guide

**Last Updated:** February 21, 2026  
**Status:** Phase 1 Complete (Core Infrastructure)  
**Scope:** Multi-Tenant OAuth for Shopify App, Cockpit Dashboard, Public Dashboard

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Architecture Overview](#architecture-overview)
3. [Configuration](#configuration)
4. [Deployment](#deployment)
5. [Usage Examples](#usage-examples)
6. [Troubleshooting](#troubleshooting)
7. [Security](#security)

---

## Quick Start

### 1. Generate Encryption Key

```bash
# Generate a 32-byte encryption key (AES-256)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Output: a1b2c3d4e5f6... (64 hex characters)
```

### 2. Set Wrangler Secrets

```bash
# From the workspace root:

# Google OAuth credentials (get these from Google Console)
npx wrangler secret put GOOGLE_CLIENT_ID --config config/wrangler.toml
# Paste: YOUR_CLIENT_ID

npx wrangler secret put GOOGLE_CLIENT_SECRET --config config/wrangler.toml
# Paste: YOUR_CLIENT_SECRET

# Token encryption key (from step 1)
npx wrangler secret put OAUTH_ENCRYPTION_KEY --config config/wrangler.toml
# Paste: a1b2c3d4... (from above)

# Verify secrets are set
npx wrangler secret list --config config/wrangler.toml
```

### 3. Create Google OAuth App (if not already done)

```
1. Go to Google Cloud Console: https://console.cloud.google.com/
2. Create a new project: "Visibility Analytics"
3. Enable APIs:
   - Google Search Console API
   - Google Drive API (optional)
   - Gmail API (optional)
4. Create OAuth 2.0 Credentials:
   - Type: Web application
   - Name: "Visibility Analytics OAuth"
   - Authorized JavaScript origins: https://your-domain.com
   - Authorized redirect URIs:
     * https://your-domain.com/api/oauth/google/callback (Cockpit)
     * https://your-domain.com/shopify/api/oauth/callback (Shopify - if using)
5. Copy Client ID and Client Secret
```

### 4. Deploy

```bash
npm run deploy
```

---

## Architecture Overview

### Components

```
┌─────────────────┐
│  Shopify App    │
│  Cockpit UI     │ ← All use same OAuth system
│  Dashboard      │
└────────┬────────┘
         │
         ▼
┌─────────────────────────────────────────┐
│  Reusable OAuth Handler                 │
│  src/oauth/google-oauth-handler.mjs     │
│  - Authorization URL generation         │
│  - Code → Token exchange                │
│  - Token refresh                        │
│  - Token revocation                     │
└────────┬────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────┐
│  Token Manager                          │
│  src/oauth/token-manager.mjs            │
│  - AES-GCM encryption at rest           │
│  - Per-tenant KV storage                │
│  - Auto-refresh scheduling              │
│  - Revocation tracking                  │
└────────┬────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────┐
│  OAuth Callback Router                  │
│  src/oauth/oauth-callback-router.mjs    │
│  - Multi-endpoint routing               │
│  - State validation (CSRF)              │
│  - Response formatting (JSON/HTML)      │
└────────┬────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────┐
│  KV Storage (Encrypted)                 │
│  {siteId}:oauth:gsc:tokens              │
│  {siteId}:oauth:gsc:metadata            │
└─────────────────────────────────────────┘
```

### Data Flow

```
1. User clicks "Connect Google Search Console"
   ↓
2. Frontend calls GET /api/oauth/google/initiate?provider=gsc
   ↓
3. OAuth handler generates authorization URL
   ↓
4. Frontend redirects user to Google consent screen
   ↓
5. User authorizes → Google redirects to /api/oauth/google/callback?code=...&state=...
   ↓
6. Backend validates state (CSRF protection)
   ↓
7. Exchange code for access + refresh tokens
   ↓
8. Encrypt and store tokens in KV (per-tenant, per-provider)
   ↓
9. Return success response (JSON or HTML)
   ↓
10. Frontend refreshes or navigates to dashboard
```

---

## Configuration

### Customer Configuration Schema

Add OAuth config to your customer config (stored in KV or env):

```javascript
{
  oauth: {
    google: {
      gsc: {
        enabled: true,
        clientIdSecret: 'GOOGLE_CLIENT_ID',
        clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
        scopes: ['https://www.googleapis.com/auth/webmasters.readonly']
      },
      gmail: {
        enabled: false,
        clientIdSecret: 'GOOGLE_CLIENT_ID',
        clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
        scopes: ['https://www.googleapis.com/auth/gmail.readonly']
      }
    }
  }
}
```

### Enable in Tenant Context

The OAuth system reads config from:

```javascript
// 1. Customer config schema (per-tenant settings)
tenant.config.oauth.google.gsc

// 2. Environment secrets (actual credentials)
env.GOOGLE_CLIENT_ID
env.GOOGLE_CLIENT_SECRET
env.OAUTH_ENCRYPTION_KEY

// 3. Helper methods on TenantContext
tenant.getOAuthConfig('gsc')      // → { clientId, clientSecret, scopes }
tenant.isOAuthEnabled('gsc')       // → true/false
tenant.getAppUrl()                 // → https://your-domain.com
```

---

## Deployment

### Prerequisites

- ✅ Google OAuth app created (Client ID + Secret)
- ✅ Encryption key generated
- ✅ Wrangler secrets configured
- ✅ Redirect URIs registered in Google Console
- ✅ `src/oauth/` directory created with all modules

### Deployment Steps

```bash
# 1. Verify setup
npm run validate

# 2. Run tests
npm run test -- tests/unit/oauth.test.mjs

# 3. Build
npm run build

# 4. Deploy to Cloudflare Workers
npm run deploy

# 5. Verify endpoints are live
curl https://your-domain.com/api/oauth/google/initiate?provider=gsc
# Should return: { "error": "OAuth not configured for this account" } or
#               { "authUrl": "https://accounts.google.com/...", ... }
```

### Configuration in wrangler.toml

```toml
# config/wrangler.toml

[env.production]
vars = { DEPLOY_MODE = "saas" }

[env.production.env]
GOOGLE_CLIENT_ID = "" # Set via wrangler secret
GOOGLE_CLIENT_SECRET = "" # Set via wrangler secret
OAUTH_ENCRYPTION_KEY = "" # Set via wrangler secret

[env.dedicated]
vars = { DEPLOY_MODE = "dedicated" }
```

### Verify Secrets

```bash
# List all secrets (values not shown for security)
npx wrangler secret list --config config/wrangler.toml

# Should show:
# name                  ts (added)
# GOOGLE_CLIENT_ID      2 days ago
# GOOGLE_CLIENT_SECRET  2 days ago
# OAUTH_ENCRYPTION_KEY  2 days ago
```

---

## Usage Examples

### Example 1: Initiate OAuth from Cockpit UI

**Frontend (JavaScript):**

```javascript
const params = new URLSearchParams({
  provider: 'gsc',
  returnUrl: '/dashboard/settings'
});

const response = await fetch(`/api/oauth/google/initiate?${params}`);
const { authUrl } = await response.json();

// Open in popup or redirect
const popup = window.open(authUrl, 'gsc-oauth', 'width=600,height=700');

// Listen for success
window.addEventListener('message', (event) => {
  if (event.data.type === 'oauth-success') {
    popup.close();
    location.href = event.data.returnUrl;
  }
});
```

### Example 2: Check Connection Status

**Frontend:**

```javascript
async function refreshStatus() {
  const response = await fetch('/api/oauth/google/status?provider=gsc');
  const status = await response.json();

  if (status.connected) {
    document.querySelector('#gsc-status').textContent = 
      `✓ Connected as ${status.userId}`;
    document.querySelector('#gsc-disconnect-btn').style.display = 'block';
  } else {
    document.querySelector('#gsc-status').textContent = '○ Not connected';
    document.querySelector('#gsc-disconnect-btn').style.display = 'none';
  }
}

refreshStatus();
```

### Example 3: Use OAuth Tokens in Extraction

**Backend (in extractor):**

```javascript
import { TokenManager } from '../oauth/token-manager.mjs';

export async function extractGoogleSearchConsole(env, tenant) {
  // Check if OAuth is available
  if (!tenant.isOAuthEnabled('gsc')) {
    console.warn('OAuth not configured, falling back to service account');
    return null;
  }

  try {
    // Get stored access token (auto-refreshes if needed)
    const manager = new TokenManager(env, tenant.siteId, 'gsc');
    const { accessToken } = await manager.getAccessToken({
      autoRefresh: true,
      oauthConfig: tenant.getOAuthConfig('gsc')
    });

    // Use access token for API calls
    const response = await fetch('https://www.googleapis.com/webmasters/v3/sites', {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });

    return await response.json();
  } catch (error) {
    console.error('OAuth extraction failed:', error.message);
    // Fall back to service account auth
    return null;
  }
}
```

### Example 4: Disconnect Account

**Frontend:**

```javascript
document.getElementById('btn-disconnect').addEventListener('click', async () => {
  if (!confirm('Disconnect Google Search Console?')) return;

  const response = await fetch('/api/oauth/google/disconnect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'gsc' })
  });

  const result = await response.json();
  console.log('Disconnected:', result);
  
  location.reload();
});
```

---

## Integration Checklist

### Phase 2: Integrate with Shopify App

- [ ] Update `shopify-app/src/api/routes.mjs`
  - [ ] Import `initiateOAuth`, `handleOAuthCallback`
  - [ ] Replace old `getConnectGsc` with new handler
  - [ ] Update `handleGscCallback` to use `TokenManager`
  - [ ] Test with Shopify app

### Phase 2: Integrate with Cockpit Dashboard

- [ ] Update `src/workers/index.mjs`
  - [ ] Add OAuth routes to router
  - [ ] Implement route handlers (initiate, callback, status, disconnect)
  - [ ] Wire to `resolveTenantContext`
  - [ ] Test OAuth flow in browser

### Phase 2: Integrate with Public Dashboard

- [ ] Update `dashboard.html`
  - [ ] Add "Connect GSC" button
  - [ ] Implement popup flow
  - [ ] Add status display
  - [ ] Add disconnect button

### Phase 3: Advanced Features

- [ ] [ ] Token revocation UI
- [ ] [ ] Multiple OAuth app support (test vs prod)
- [ ] [ ] Support for Microsoft/Bing OAuth
- [ ] [ ] Rate limiting on OAuth endpoints
- [ ] [ ] Audit logging for OAuth events
- [ ] [ ] Admin dashboard for OAuth status

---

## Troubleshooting

### Issue: "OAuth not configured for this account"

**Cause:** Missing `GOOGLE_CLIENT_ID` secret or OAuth not enabled in config

**Fix:**
```bash
npx wrangler secret put GOOGLE_CLIENT_ID --config config/wrangler.toml
# Paste your Client ID
```

### Issue: "Invalid or expired state parameter (CSRF check failed)"

**Cause:** State validation failed (user took >10 min, came from different device, etc.)

**Fix:**
- Have user try again (state expires after 10 minutes by design)
- Check that cookies/sessions are enabled
- Verify redirect URI matches Google Console

### Issue: "Failed to exchange authorization code"

**Cause:** Code exchange failed at Google

**Fix:**
- Verify `GOOGLE_CLIENT_SECRET` is correct
- Verify redirect URI exactly matches Google Console
- Check network connectivity to Google OAuth endpoint
- Look for error details in logs

### Issue: "Missing OAUTH_ENCRYPTION_KEY secret"

**Cause:** Encryption key not set in Wrangler secrets

**Fix:**
```bash
# Generate new key
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Set secret
npx wrangler secret put OAUTH_ENCRYPTION_KEY --config config/wrangler.toml
```

### Issue: "Token revocation failed (continuing)"

**Cause:** Google revocation endpoint temporarily unavailable

**Fix:**
- Tokens are still deleted locally (so disconnection works)
- Refresh token won't work next time (safely revoked)
- This is not critical — continue operation

---

## Security

### Token Storage

✅ **Encrypted at Rest:**
- All tokens encrypted with AES-256-GCM
- IV generated fresh for each token
- Encryption key stored separately in Wrangler Secrets

✅ **Per-Tenant Scoping:**
- Tokens prefixed with `{siteId}:` in KV
- SaaS customers cannot access each other's tokens
- Dedicated deployments use unprefixed keys

✅ **HTTPS-Only:**
- All OAuth endpoints require HTTPS
- Redirect URIs validated to HTTPS

### CSRF Protection

✅ **State Validation:**
- State parameter generated fresh for each request
- Validated on callback (must match)
- Expires after 10 minutes
- Deleted after use (single-use only)

### Scope Limiting

✅ **Minimal Scopes:**
- GSC: `webmasters.readonly` (read-only access only)
- No access to user's personal data
- No access to Gmail or Drive by default

### Audit Logging

All OAuth operations logged:
- ✅ Token generation
- ✅ Token refresh
- ✅ Token revocation
- ✅ Failed auth attempts
- ✅ State validation failures

### Backup & Recovery

Token storage in KV:
- ✅ Durable storage (Wrangler KV is replicated)
- ✅ Auto-refresh prevents token expiry
- ✅ Still works if Google token revoked (graceful fallback)
- ✅ Tokens can be re-authorized by user (re-run OAuth flow)

---

## Metrics & Monitoring

### Key Metrics to Track

1. **OAuth Flow Completion Rate**
   - Track: attempts vs. successful completions
   - Alert: <90% completion rate

2. **Token Refresh Success Rate**
   - Track: refresh attempts vs. successes
   - Alert: persistent refresh failures

3. **State Validation Failures**
   - Track: CSRF check failures
   - Alert: sudden spike (possible attack)

4. **Token Encryption/Decryption Errors**
   - Track: encryption operation failures
   - Alert: any failures (possible key corruption)

### Monitoring Query

```javascript
// In your monitoring/analytics system
async function getOAuthMetrics(env, siteId) {
  const tokenStatus = new TokenManager(env, siteId, 'gsc').getTokenStatus();
  
  return {
    connected: tokenStatus.connected,
    expiresAt: tokenStatus.expiresAt,
    refreshFailures: tokenStatus.refreshFailures,
    connectedAt: tokenStatus.connectedAt
  };
}
```

---

## Next Steps (Phase 2 & 3)

- [ ] **Phase 2:** Integrate with Shopify App, Cockpit, Dashboard
- [ ] **Phase 3:** Add multiple OAuth app support, audit logging, admin dashboard
- [ ] **Phase 4:** Support for Microsoft/Bing OAuth
- [ ] **Phase 5:** OAuth-based discovery (auto-detect GSC sites from profile)

---

## Support

For issues or questions:

1. Check [Troubleshooting](#troubleshooting) section
2. Review test file: `tests/unit/oauth.test.mjs`
3. Check integration guide: `src/oauth/INTEGRATION_GUIDE.mjs`
4. Review handler source: `src/oauth/google-oauth-handler.mjs`

---

**Built with:** Cloudflare Workers | Workers KV | Crypto Web API | OAuth 2.0 RFC 6749
