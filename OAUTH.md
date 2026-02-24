# OAuth — Visibility Analytics

> Architecture, setup, endpoints, and troubleshooting for the OAuth system.

---

## Architecture Overview

The OAuth system is multi-tenant and multi-endpoint, supporting Google Search Console integration across the Cockpit, Shopify App, and Dashboard.

```
┌──────────────────────────────────────────────────────────────┐
│  Cloudflare Worker: index-notification.mjs                    │
│  (Main routing hub)                                           │
└──────────────────────────┬───────────────────────────────────┘
                           │
          ┌────────────────┼────────────────┐
          │                │                │
    ┌─────▼─────┐   ┌─────▼─────┐   ┌─────▼─────┐
    │ /api/oauth │   │/admin/oauth│   │   Config   │
    │ Public API │   │ Admin Only │   │ Secrets    │
    └─────┬─────┘   └─────┬─────┘   └─────┬─────┘
          └────────────────┼────────────────┘
                           │
          ┌────────────────▼────────────────┐
          │  OAuth Modules                   │
          │  ├── oauth-integration.mjs       │
          │  ├── google-oauth-handler.mjs    │
          │  ├── token-manager.mjs           │
          │  ├── audit-logger.mjs            │
          │  └── admin-diagnostics.mjs       │
          └────────────────┬────────────────┘
                           │
          ┌────────────────▼────────────────┐
          │  Wrangler Secrets (NOT in code)  │
          │  GOOGLE_CLIENT_ID               │
          │  GOOGLE_CLIENT_SECRET           │
          │  OAUTH_ENCRYPTION_KEY           │
          │  ADMIN_TOKEN                    │
          └─────────────────────────────────┘
```

### Data Flow

```
1. User clicks "Connect Google Search Console"
2. Frontend calls GET /api/oauth/google/initiate?provider=gsc
3. OAuth handler generates authorization URL with state token
4. Frontend redirects user to Google consent screen
5. User authorizes → Google redirects to /api/oauth/google/callback
6. Backend validates state (CSRF protection)
7. Exchange code for access + refresh tokens
8. Encrypt and store tokens in KV (per-tenant, per-provider)
9. Return success (redirect to cockpit or JSON)
10. Frontend loads dashboard with connected data
```

### Token Storage

- **Encrypted at rest** with AES-256-GCM, fresh IV per token
- **Per-tenant scoping:** tokens prefixed with `{siteId}:` in KV
- **Auto-refresh:** tokens refreshed before expiry
- **CSRF protection:** state parameter validated, single-use, 10-minute expiry

---

## Setup

### 1. Create Google OAuth App

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create new project: "Visibility Analytics"
3. Enable **Google Search Console API**
4. Create OAuth 2.0 Credentials (Web application):
   - Authorized redirect URI: `https://your-domain.com/api/oauth/google/callback`
5. Copy Client ID and Client Secret

### 2. Set Wrangler Secrets

```bash
# Google OAuth credentials
npx wrangler secret put GOOGLE_CLIENT_ID --config config/wrangler.toml
npx wrangler secret put GOOGLE_CLIENT_SECRET --config config/wrangler.toml

# Token encryption key (32 hex characters)
npx wrangler secret put OAUTH_ENCRYPTION_KEY --config config/wrangler.toml
# Generate: node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"

# Admin token for diagnostics
npx wrangler secret put ADMIN_TOKEN --config config/wrangler.toml
```

### 3. Verify Secrets

```bash
npx wrangler secret list --config config/wrangler.toml
# Should show: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, OAUTH_ENCRYPTION_KEY, ADMIN_TOKEN
```

### 4. Deploy

```bash
npm run deploy
```

---

## Configuration Schema

OAuth apps are defined in the customer config schema:

```javascript
// src/config/customer-config.schema.mjs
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

Tenant access:
```javascript
tenant.getOAuthConfig('gsc')      // → { clientId, clientSecret, scopes }
tenant.isOAuthEnabled('gsc')       // → true/false
tenant.getAppUrl()                 // → https://your-domain.com
tenant.getCredential('GOOGLE_CLIENT_ID')  // → value from Wrangler Secrets
```

---

## Public Endpoints

### Initiate OAuth Flow
```
GET /api/oauth/google/initiate?provider=gsc&returnUrl=/dashboard
```
Response:
```json
{
  "authUrl": "https://accounts.google.com/o/oauth2/v2/auth?...",
  "state": "state-token-abc123",
  "expiresIn": 600
}
```

### Handle Callback
```
GET /api/oauth/google/callback?code=4/0AY...&state=state-token-abc123
```
Redirects to cockpit on success.

### Check Status
```
GET /api/oauth/google/status?provider=gsc
```
Response:
```json
{
  "connected": true,
  "provider": "gsc",
  "userId": "user@example.com",
  "tokenExpiry": "2026-02-28T10:30:00Z"
}
```

### Disconnect
```
POST /api/oauth/google/disconnect
Body: { "provider": "gsc" }
```

---

## Admin Endpoints

All require `Authorization: Bearer $ADMIN_TOKEN` header.

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/admin/oauth/diagnostics` | GET | Full system diagnostics |
| `/admin/oauth/config` | GET | View OAuth configuration |
| `/admin/oauth/tokens` | GET | View token statistics |
| `/admin/oauth/audit?date=YYYY-MM-DD` | GET | View audit trail |
| `/admin/oauth/errors` | GET | View recent errors |
| `/admin/oauth/refresh` | POST | Force token refresh |
| `/admin/oauth/disconnect` | POST | Admin disconnect |

---

## Client Integration

### JavaScript (Popup Flow)

```javascript
// Initiate OAuth
const response = await fetch('/api/oauth/google/initiate?provider=gsc&returnUrl=/my');
const { authUrl } = await response.json();
const popup = window.open(authUrl, 'oauth', 'width=600,height=700');

// Listen for success
window.addEventListener('message', (event) => {
  if (event.data.type === 'oauth:success') {
    popup.close();
    location.reload();
  }
});
```

### Check Status on Page Load

```javascript
const status = await fetch('/api/oauth/google/status?provider=gsc').then(r => r.json());
if (status.connected) {
  showConnected(status.userId);
} else {
  showConnectButton();
}
```

### Backend Token Usage

```javascript
import { TokenManager } from '../oauth/token-manager.mjs';

const manager = new TokenManager(env, tenant.siteId, 'gsc');
const { accessToken } = await manager.getAccessToken({
  autoRefresh: true,
  oauthConfig: tenant.getOAuthConfig('gsc')
});

const response = await fetch('https://www.googleapis.com/webmasters/v3/sites', {
  headers: { 'Authorization': `Bearer ${accessToken}` }
});
```

---

## Testing

### Manual Flow Test

```bash
# 1. Get auth URL
curl "http://localhost:8788/api/oauth/google/initiate?provider=gsc" | jq '.authUrl'

# 2. Visit URL in browser, complete consent
# 3. Google redirects to callback with code
# 4. Check status
curl "http://localhost:8788/api/oauth/google/status?provider=gsc"

# 5. Check audit log
curl -H "Authorization: Bearer test-token" \
  "http://localhost:8788/admin/oauth/audit"
```

### Automated Tests

```bash
npm test -- tests/unit/oauth.test.mjs
```

---

## Troubleshooting

### "OAuth not configured or enabled"
Missing `GOOGLE_CLIENT_ID` or OAuth not enabled in config.
```bash
npx wrangler secret list --config config/wrangler.toml
npx wrangler secret put GOOGLE_CLIENT_ID --config config/wrangler.toml
```

### "Invalid or expired state parameter"
State expires after 10 minutes. Restart the flow. Verify redirect URI matches Google Console exactly.

### "Failed to exchange authorization code"
- Verify `GOOGLE_CLIENT_SECRET` is correct
- Verify redirect URI matches Google Console
- Check logs: `npx wrangler tail --config config/wrangler.toml`

### "Missing OAUTH_ENCRYPTION_KEY"
```bash
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
npx wrangler secret put OAUTH_ENCRYPTION_KEY --config config/wrangler.toml
```

### Admin endpoints return 401
Ensure `Authorization: Bearer $ADMIN_TOKEN` header is set.

### KV corruption (double-stringified tokens)
Token manager auto-detects and clears corrupted entries. User re-authenticates to restore.

---

## Security

| Feature | Status |
|---------|--------|
| Tokens encrypted at rest (AES-256-GCM) | Yes |
| Per-tenant token scoping | Yes |
| CSRF state validation (single-use, 10min expiry) | Yes |
| Minimal scopes (webmasters.readonly) | Yes |
| Secrets never in code | Yes |
| HTTPS-only in production | Yes |
| Audit logging for all operations | Yes |
| Auto-refresh before expiry | Yes |
