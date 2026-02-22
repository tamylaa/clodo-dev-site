# OAuth Integration - Architecture & Implementation

## 📐 Architecture Overview

This OAuth integration is designed for a **multi-tenant, multi-endpoint system**:

```
┌─────────────────────────────────────────────────────────────────┐
│  Cloudflare Worker: index-notification.mjs                       │
│  (Main routing hub for all endpoints)                            │
└─────────────────────────────────────────────────────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┐
        │                     │                     │
   ┌────▼────┐         ┌─────▼─────┐        ┌─────▼─────┐
   │ Shopify  │         │ Cockpit   │        │ Dashboard │
   │ App      │         │ (current) │        │ (future)  │
   │ Service  │         │ No OAuth  │        │ OAuth     │
   │ Binding  │         │ Sample UI │        │ Ready     │
   └────┬────┘         └─────┬─────┘        └─────┬─────┘
        │                    │                    │
        └────────────────────┼────────────────────┘
                             │
                    Path-based Routing in
                  index-notification.mjs
                             │
        ┌────────────────────┼────────────────────┐
        │                    │                    │
   ┌────▼──────┐      ┌─────▼─────┐      ┌──────▼──────┐
   │ /api/*     │      │ /admin/*   │      │ /:dashboard││
   │ Analytics  │      │ Data Mgmt  │      │ Dashboard  │
   │ Actions    │      │ Lifecycle  │      │ Content    │
   │ Feedback   │      │ Testing    │      │            │
   └────────────┘      └─────┬─────┘      └────────────┘
                             │
                     ┌───────▼────────┐
                     │ OAuth Handler  │
                     │ (NEW MODULE)   │
                     └───────┬────────┘
                             │
        ┌────────────────────┼────────────────────┐
        │                    │                    │
   ┌────▼──────┐      ┌─────▼─────┐      ┌──────▼──────┐
   │ /api/oauth │      │/admin/oauth│      │   Config   │
   │ Public API │      │ Admin Only │      │Infrastructure
   │            │      │            │      │            │
   └────────────┘      └────────────┘      └────────────┘
         │                     │                    │
         └─────────────────────┼────────────────────┘
                               │
            ┌──────────────────▼──────────────────┐
            │ OAuth Modules (5 components)       │
            │ ├── oauth-integration.mjs          │
            │ ├── google-oauth-handler.mjs       │
            │ ├── token-manager.mjs              │
            │ ├── audit-logger.mjs               │
            │ └── admin-diagnostics.mjs          │
            │ ├── multi-app-manager.mjs          │
            │ └── microsoft-oauth-handler.mjs    │
            └───────────────────────────────────┘
                             │
            ┌────────────────▼────────────────┐
            │   Config Infrastructure        │
            │ (customer-config.schema.mjs)   │
            │ Defines which OAuth apps      │
            │ reference Wrangler Secrets    │
            └────────────────┬───────────────┘
                             │
            ┌────────────────▼────────────────┐
            │   Wrangler Secrets (NOT Code)  │
            │ GOOGLE_CLIENT_ID               │
            │ GOOGLE_CLIENT_SECRET           │
            │ OAUTH_ENCRYPTION_KEY           │
            │ ADMIN_TOKEN                    │
            └────────────────────────────────┘
```

---

## 🏗️ Integration Details

### A. Worker Entry Point
**File:** `config/wrangler.toml`
```toml
main = "../src/workers/index-notification.mjs"
```

**Why:** 
- Central routing hub for all endpoints
- Handles scheduled cron jobs
- Consolidates all request paths
- Already integrated with multi-tenancy

---

### B. Request Flow - OAuth Initiation
```
Browser → GET /api/oauth/google/initiate?provider=gsc
    ↓
index-notification.mjs (path-based router)
    ↓
if (url.pathname.startsWith('/api/oauth/') || url.pathname.startsWith('/admin/oauth/'))
    ↓
handleOAuthRoutes(request, env, tenant, isAdmin)
    ↓
oauth-handler.mjs (handleOAuthInitiate)
    ↓
OAuthIntegration.initiate({ provider: 'gsc', returnUrl })
    ↓
google-oauth-handler reads tenant.getOAuthConfig('gsc')
    ↓
config schema → tenant.getCredential(GOOGLE_CLIENT_ID)
    ↓
Wrangler Secrets (never hardcoded)
```

---

### C. Configuration Flow

#### 1. Define OAuth App in Config
**File:** `src/config/customer-config.schema.mjs`
```javascript
oauth: {
  google: {
    gsc: {
      enabled: true,
      clientIdSecret: 'GOOGLE_CLIENT_ID',        // Points to secret name
      clientSecretSecret: 'GOOGLE_CLIENT_SECRET', // Points to secret name
      scopes: ['https://www.googleapis.com/auth/webmasters.readonly']
    }
  }
}
```

#### 2. Store Credentials in Secrets
**Wrangler Secrets (NOT in code, NOT in config):**
```bash
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET
wrangler secret put OAUTH_ENCRYPTION_KEY
wrangler secret put ADMIN_TOKEN
```

#### 3. OAuth Module Accesses Credentials
**File:** `src/oauth/google-oauth-handler.mjs`
```javascript
// Inside the handler:
const clientId = tenant.getCredential('GOOGLE_CLIENT_ID');
const clientSecret = tenant.getCredential('GOOGLE_CLIENT_SECRET');
// Both securely fetched from Wrangler Secrets
```

---

## 🔄 OAuth Endpoints

### Public Endpoints (No auth required for initiate/callback)

#### 1. Initiate OAuth Flow
```
GET /api/oauth/google/initiate?provider=gsc&returnUrl=/dashboard
```
**Response:**
```json
{
  "authUrl": "https://accounts.google.com/o/oauth2/v2/auth?client_id=...",
  "state": "state-token-abc123",
  "expiresIn": 600
}
```

#### 2. Handle Callback
```
GET /api/oauth/google/callback?code=4/0AY...&state=state-token-abc123
```
**Response (HTML popup):**
```html
<script>
  window.opener.postMessage({
    type: 'oauth:success',
    provider: 'gsc',
    userId: 'user@example.com'
  }, window.location.origin);
  window.close();
</script>
```

#### 3. Check Status
```
GET /api/oauth/google/status?provider=gsc
```
**Response:**
```json
{
  "connected": true,
  "provider": "gsc",
  "userId": "user@example.com",
  "tokenExpiry": "2026-02-28T10:30:00Z"
}
```

#### 4. Disconnect
```
POST /api/oauth/google/disconnect
Body: { "provider": "gsc" }
```
**Response:**
```json
{
  "success": true,
  "provider": "gsc",
  "revokedAt": "2026-02-21T10:30:00Z"
}
```

---

### Admin Endpoints (Require Bearer token)

#### 1. Full Diagnostics
```
GET /admin/oauth/diagnostics
Headers: Authorization: Bearer $ADMIN_TOKEN
```

#### 2. View OAuth Configuration
```
GET /admin/oauth/config
```

#### 3. View Token Statistics
```
GET /admin/oauth/tokens
```

#### 4. View Audit Trail
```
GET /admin/oauth/audit?date=2026-02-21
```

#### 5. View Recent Errors
```
GET /admin/oauth/errors
```

#### 6. Force Token Refresh
```
POST /admin/oauth/refresh
Body: { "provider": "gsc" }
```

#### 7. Admin Disconnect
```
POST /admin/oauth/disconnect
Body: { "provider": "gsc", "reason": "admin-maintenance" }
```

---

## 📱 Integration Points

### 1. Shopify App
**Status:** Existing service binding endpoint

To use OAuth:
```javascript
import { OAuthIntegration } from './src/oauth/oauth-integration.mjs';

const oauth = new OAuthIntegration(env, tenant);
const { authUrl } = await oauth.initiate({ provider: 'gsc' });
// Store authUrl for user redirect
```

### 2. Cockpit Dashboard
**Status:** Currently accessed without OAuth (sample UI)

Future integration when needed:
```javascript
// Add UI button for OAuth connection
document.getElementById('connect-oauth').addEventListener('click', async () => {
  const response = await fetch('/api/oauth/google/initiate?provider=gsc');
  const { authUrl } = await response.json();
  window.open(authUrl, 'oauth', 'width=600,height=700');
});
```

### 3. Public Dashboard
**Status:** Ready for OAuth integration

Similar to Cockpit when implemented.

---

## 🔐 Security Architecture

### 1. Credential Management
- ✅ **Never in code** - All secrets in Wrangler Secrets
- ✅ **Config references only** - customer-config.schema.mjs references secret names
- ✅ **Tenant-specific access** - Via `tenant.getCredential()`
- ✅ **No hardcoding** - All references are dynamic

### 2. Token Encryption
- ✅ **AES-256-GCM** - Industry-standard encryption
- ✅ **Per-tenant scoping** - KV keys include siteId
- ✅ **Automatic refresh** - 10% buffer prevents expiry
- ✅ **Audit logged** - All token operations logged

### 3. CSRF Protection
- ✅ **State validation** - 10-minute expiry
- ✅ **One-time use** - State token invalidated after use
- ✅ **Tamper detection** - Mismatch rejects request

### 4. Multi-tenant Isolation
- ✅ **Scoped KV keys** - `{siteId}:oauth:provider:tokens`
- ✅ **Tenant context** - From request headers/cookies
- ✅ **No cross-tenant access** - Enforced in token-manager

---

## 📊 Storage Model

### Token Storage (KV)
**Key:** `{siteId}:oauth:gsc:tokens`
**Value:**
```json
{
  "encrypted": "base64-encrypted-payload",
  "iv": "base64-initialization-vector",
  "authTag": "base64-authentication-tag"
}
```

### Audit Trail (KV)
**Key:** `{siteId}:oauth:audit:2026-02-21`
**Value:**
```json
[
  {
    "action": "initiate",
    "provider": "gsc",
    "timestamp": "2026-02-21T10:30:00Z",
    "details": { "returnUrl": "/dashboard" }
  }
]
```

### Multi-App Config (KV)
**Key:** `{siteId}:oauth:apps:prod:gsc`
**Value:**
```json
{
  "appId": "prod",
  "provider": "google",
  "type": "gsc",
  "clientIdSecret": "GOOGLE_CLIENT_ID_PROD",
  "clientSecretSecret": "GOOGLE_CLIENT_SECRET_PROD",
  "enabled": true,
  "lastUsed": "2026-02-21T10:30:00Z",
  "usageCount": 42
}
```

---

## 🚀 Deployment

### 1. Current Status
✅ **Code integrated and tested**
- wrangler.toml uses correct entry point (`index-notification.mjs`)
- OAuth handler registered in path routing
- Config infrastructure in place
- Dry-run deployment passes

### 2. Deploy to Production
```bash
cd config
npx wrangler deploy
```

### 3. Verify After Deployment
```bash
# Check health
curl https://visibility-analytics.workers.dev/health

# Test OAuth initiate
curl "https://visibility-analytics.workers.dev/api/oauth/google/initiate?provider=gsc"

# Admin diagnostics
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  https://visibility-analytics.workers.dev/admin/oauth/diagnostics
```

---

## 📋 Configuration Checklist

- [ ] Wrangler Secrets set (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, OAUTH_ENCRYPTION_KEY, ADMIN_TOKEN)
- [ ] Google OAuth app created with correct redirect URI
- [ ] customer-config.schema.mjs has OAuth section enabled
- [ ] Deployment passes dry-run
- [ ] /api/oauth/ endpoints responding
- [ ] /admin/oauth/ endpoints require Bearer token
- [ ] Audit logging working
- [ ] Token encryption/decryption working

---

## 🔗 Reference Files

- [Main Worker](src/workers/index-notification.mjs) - Path routing
- [OAuth Handler](src/workers/oauth-handler.mjs) - Route dispatcher
- [OAuth Integration](src/oauth/oauth-integration.mjs) - Unified API
- [Google Handler](src/oauth/google-oauth-handler.mjs) - OAuth2 protocol
- [Token Manager](src/oauth/token-manager.mjs) - Encryption & lifecycle
- [Config Schema](src/config/customer-config.schema.mjs) - Config definition
- [Tenant Context](src/tenancy/tenant-context.mjs) - Auth & config access

---

## 🎯 What's Ready Next

### Phase 2: Client Integrations
1. **Shopify App** - Use OAuthIntegration in service binding
2. **Cockpit** - Add UI for OAuth connection (currently sample UI)
3. **Public Dashboard** - Add OAuth when needed

### Phase 3: Advanced Features
1. **Multi-app switching** - Test/prod OAuth app management
2. **Microsoft OAuth** - Bing Webmaster Tools support
3. **Advanced audit** - Query logs by user/action/date

---

**Architecture Implemented:** 2026-02-21  
**Entry Point:** index-notification.mjs ✅  
**Config Infrastructure:** In Use ✅  
**Secrets Management:** Wrangler Secrets ✅  
**Ready for Client Integration:** YES ✅
