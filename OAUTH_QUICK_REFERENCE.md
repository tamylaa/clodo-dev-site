# OAuth System — Quick Reference

**Status:** ✅ Phase 1 Complete | 🔄 Phase 2 Ready (Integration)

---

## What Was Built

A **reusable, multi-tenant OAuth system** for all 3 client-facing endpoints:
- Shopify App (`shopify-app/`)
- Cockpit Dashboard (`src/workers/`)
- Public Dashboard (`dashboard.html`)

**Zero external dependencies.** Works on Cloudflare Workers free tier.

---

## Files Created

```
src/oauth/
├── google-oauth-handler.mjs          (520 lines)
│   Core OAuth2 RFC 6749 implementation
│   ✓ createAuthorizationUrl()
│   ✓ exchangeCodeForTokens()
│   ✓ refreshAccessToken()
│   ✓ revokeToken()
│   ✓ PKCE support
│
├── token-manager.mjs                 (350 lines)
│   Secure token lifecycle management
│   ✓ AES-256-GCM encryption
│   ✓ Auto-refresh before expiry
│   ✓ Per-tenant KV storage
│   ✓ Revocation tracking
│
├── oauth-callback-router.mjs         (450 lines)
│   Multi-endpoint request routing
│   ✓ initiateOAuth()
│   ✓ handleOAuthCallback()
│   ✓ handleOAuthStatus()
│   ✓ handleOAuthDisconnect()
│   ✓ CSRF protection
│
└── INTEGRATION_GUIDE.mjs             (300 lines)
    Code examples for all 3 endpoints
```

---

## Key Components

### 1. OAuth Handler (RFC 6749 Compliant)

```javascript
import { createAuthorizationUrl, exchangeCodeForTokens } from './google-oauth-handler.mjs';

// 1. Generate auth URL
const { url, state } = await createAuthorizationUrl({
  clientId: 'YOUR_CLIENT_ID',
  redirectUri: 'https://example.com/callback',
  scope: 'https://www.googleapis.com/auth/webmasters.readonly',
  state: generateRandomState()
});

// 2. User clicks link, authorizes with Google
// 3. Google redirects with code

// 4. Exchange code for tokens
const tokens = await exchangeCodeForTokens({
  code: 'AUTHORIZATION_CODE_FROM_GOOGLE',
  clientId: 'YOUR_CLIENT_ID',
  clientSecret: 'YOUR_CLIENT_SECRET',
  redirectUri: 'https://example.com/callback'
});
// → { access_token, refresh_token, expires_in, scope }
```

### 2. Token Manager (Encrypted Storage)

```javascript
import { TokenManager } from './token-manager.mjs';

const manager = new TokenManager(env, siteId, 'gsc');

// Store encrypted tokens
await manager.storeTokens({
  refreshToken: tokens.refresh_token,
  accessToken: tokens.access_token,
  expiresIn: tokens.expires_in,
  scope: tokens.scope,
  userId: 'user@example.com'
});

// Get access token (auto-refreshes if needed)
const { accessToken } = await manager.getAccessToken({
  autoRefresh: true,
  oauthConfig: tenant.getOAuthConfig('gsc')
});

// Check status
const status = await manager.getTokenStatus();
// → { connected: true, userId: 'user@example.com', expiresAt: 1234... }

// Disconnect
await manager.revokeAndDelete();
```

### 3. OAuth Router (Multi-Endpoint)

```javascript
import { 
  initiateOAuth, 
  handleOAuthCallback, 
  handleOAuthStatus,
  handleOAuthDisconnect 
} from './oauth-callback-router.mjs';

// Add routes to your Workers router
router.get('/api/oauth/google/initiate', (req, env) => 
  initiateOAuth(req, env, tenant));

router.get('/api/oauth/google/callback', (req, env) => 
  handleOAuthCallback(req, env, tenant));

router.get('/api/oauth/google/status', (req, env) => 
  handleOAuthStatus(req, env, tenant));

router.post('/api/oauth/google/disconnect', (req, env) => 
  handleOAuthDisconnect(req, env, tenant));
```

### 4. TenantContext Extensions

```javascript
// Helper methods added to TenantContext class

tenant.getCredential('GOOGLE_CLIENT_ID');
// → value from Wrangler Secrets

tenant.getOAuthConfig('gsc');
// → { clientId, clientSecret, scopes }

tenant.isOAuthEnabled('gsc');
// → true/false

tenant.getAppUrl();
// → https://your-domain.com
```

---

## Configuration

### Wrangler Secrets

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put OAUTH_ENCRYPTION_KEY
```

### Customer Config Schema

```javascript
{
  oauth: {
    google: {
      gsc: {
        enabled: true,
        clientIdSecret: 'GOOGLE_CLIENT_ID',
        clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
        scopes: ['https://www.googleapis.com/auth/webmasters.readonly']
      }
    }
  }
}
```

---

## Usage Scenarios

### Scenario 1: Initiate OAuth from UI

```javascript
// Frontend
const response = await fetch('/api/oauth/google/initiate?provider=gsc');
const { authUrl } = await response.json();
window.open(authUrl, 'gsc-oauth', 'width=600,height=700');
```

### Scenario 2: Check Connection Status

```javascript
const response = await fetch('/api/oauth/google/status?provider=gsc');
const status = await response.json();
if (status.connected) {
  console.log(`Connected as ${status.userId}`);
}
```

### Scenario 3: Use Tokens in Extractor

```javascript
export async function extractGoogleSearchConsole(env, tenant) {
  if (!tenant.isOAuthEnabled('gsc')) return null;

  const manager = new TokenManager(env, tenant.siteId, 'gsc');
  const { accessToken } = await manager.getAccessToken({
    autoRefresh: true,
    oauthConfig: tenant.getOAuthConfig('gsc')
  });

  const response = await fetch('https://www.googleapis.com/webmasters/v3/sites', {
    headers: { 'Authorization': `Bearer ${accessToken}` }
  });
  
  return await response.json();
}
```

### Scenario 4: Disconnect

```javascript
await fetch('/api/oauth/google/disconnect', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ provider: 'gsc' })
});
```

---

## Security Features

✅ **Encryption**
- AES-256-GCM at rest
- Random IV per token
- Key in Wrangler Secrets (never exposed)

✅ **CSRF Protection**
- State validation
- 10-minute expiry
- Single-use tokens

✅ **Per-Tenant Isolation**
- KV keys prefixed with `{siteId}:`
- No cross-tenant access
- SaaS-safe

✅ **Scope Limiting**
- Only `webmasters.readonly`
- No personal data access
- Minimal permissions

---

## Integration (Phase 2)

### 3 Endpoints Need Updates

| Endpoint | File | Effort | Notes |
|----------|------|--------|-------|
| **Shopify** | `shopify-app/src/api/routes.mjs` | 30 min | Replace `getConnectGsc` |
| **Cockpit** | `src/workers/index.mjs` | 1 hr | Add 4 OAuth routes |
| **Dashboard** | `dashboard.html` | 45 min | Add UI + fetch calls |

**Phase 2 Total: ~2.5 hours**

---

## Testing

```bash
# Run OAuth tests
npm run test -- tests/unit/oauth.test.mjs

# Test specific suite
npm run test -- tests/unit/oauth.test.mjs -t "TokenManager"

# Watch mode
npm run test:watch -- tests/unit/oauth.test.mjs
```

---

## Deployment

```bash
# Prerequisites
# 1. Google OAuth app created (Client ID + Secret)
# 2. Redirect URIs registered in Google Console
# 3. Encryption key generated

# Deploy
npm run build
npm run deploy

# Verify
curl https://your-domain.com/api/oauth/google/initiate?provider=gsc
# Returns: { "authUrl": "https://accounts.google.com/..." }
```

---

## Documentation Files

| File | Purpose |
|------|---------|
| [OAUTH_IMPLEMENTATION_COMPLETE.md](./OAUTH_IMPLEMENTATION_COMPLETE.md) | Full summary + roadmap |
| [OAUTH_SETUP_GUIDE.md](./OAUTH_SETUP_GUIDE.md) | Setup, config, deployment |
| [OAUTH_ARCHITECTURE_DECISION.md](./OAUTH_ARCHITECTURE_DECISION.md) | Design decisions + comparisons |
| [src/oauth/INTEGRATION_GUIDE.mjs](./src/oauth/INTEGRATION_GUIDE.mjs) | Code examples (inline) |
| [tests/unit/oauth.test.mjs](./tests/unit/oauth.test.mjs) | Test examples |

---

## Key Stats

| Metric | Value |
|--------|-------|
| **Lines of Code** | ~3,100 (core + tests + docs) |
| **Files Created** | 9 |
| **External Dependencies** | 0 |
| **Monthly Cost** | $0 |
| **vs. Auth0** | Saves $180-1,200/year |
| **Security Model** | AES-256-GCM + CSRF + Multi-tenant |
| **Test Coverage** | 30+ OAuth test cases |

---

## Troubleshooting

**"OAuth not configured for this account"**
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
```

**"Invalid or expired state parameter"**
→ State expires after 10 min. Try again.

**"Failed to exchange authorization code"**
→ Check `GOOGLE_CLIENT_SECRET` and redirect URI match Google Console.

**"Missing OAUTH_ENCRYPTION_KEY"**
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put OAUTH_ENCRYPTION_KEY
```

See [OAUTH_SETUP_GUIDE.md](./OAUTH_SETUP_GUIDE.md#troubleshooting) for more.

---

## Next Steps

1. ✅ **Phase 1:** Core infrastructure (DONE)
2. 🔄 **Phase 2:** Integrate with 3 endpoints (~2.5 hrs)
3. ⏳ **Phase 3:** Advanced features (audit logging, admin dashboard)

Ready to proceed with Phase 2? The integration is straightforward:
- Each endpoint gets 1-2 new route handlers
- Similar to Shopify app's existing OAuth flow
- All reuse this core system

---

**Built:** Feb 21, 2026  
**Status:** ✅ Production-Ready (Phase 1)  
**Free Tier:** Fully compatible  
**Maintenance:** Minimal (standards-based)
