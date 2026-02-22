# OAuth Architecture Decision — Multi-Endpoint Deployment

**Date:** Feb 21, 2026  
**Status:** Architecture Recommendation  
**Scope:** All 3 Client-Facing Endpoints

---

## Current Deployment Scope

You have **3 distinct client-facing deployments**, each needing OAuth:

### 1. **Shopify App** (`shopify-app/`)
   - Embedded Shopify admin app
   - Uses Shopify OAuth for app install + GSC OAuth for data access
   - Status: ✅ Partially implemented (GSC OAuth exists but not reusable)
   - Entry: `/auth/shopify` → Shopify OAuth
   - Then: `/shopify/api/connect-gsc` → GSC OAuth (hardcoded Shopify callback)

### 2. **Cockpit Dashboard** (`src/visualization/cockpit/`)
   - Direct customer access (non-Shopify)
   - Runs as main Cloudflare Worker (`src/workers/index.mjs`)
   - Routes: `/api/*`, `/extract/*`, `/analyze/*`
   - Status: ❌ No OAuth implemented yet
   - Needs: Per-tenant OAuth + token management

### 3. **Public Analytics Dashboard** (`dashboard.html`)
   - Standalone HTML dashboard for public/embedded views
   - Status: ❌ No OAuth
   - Needs: Optional token-based access for authenticated views

---

## OAuth Library Evaluation

### Off-the-Shelf Options (Pros/Cons)

| Option | Pros | Cons | For This Project |
|--------|------|------|------------------|
| **Auth0** | Feature-rich, OIDC standard | $$$/month, external SaaS, vendor lock | ❌ Overkill |
| **Firebase Auth** | Free tier, easy setup | External SaaS, Google-owned, not for GSC auth | ❌ Only partial fit |
| **Supabase Auth** | Free tier, open-source | PostgreSQL required, external | ❌ Wrong model |
| **Clerk** | Great DX, free tier | External SaaS | ❌ Still external |
| **WorkOS** | Lightweight enterprise auth | External SaaS | ❌ External |
| **Build Custom** | Full control, no external deps, lightweight | Learning curve on OAuth flow | ✅ **RECOMMENDED** |

### Recommendation: **Custom Worker-Based OAuth**

**Why:**
1. ✅ Already on Cloudflare Workers (native fit)
2. ✅ No external dependencies = no vendor lock-in
3. ✅ Per-tenant OAuth app configuration (multi-app support)
4. ✅ KV-based token storage (already have KV)
5. ✅ Reusable across all 3 endpoints
6. ✅ Free tier compatible (no monthly costs)
7. ✅ Can support GSC, Google Drive, Microsoft Graph, etc.

---

## Proposed Architecture

### A. Reusable OAuth Worker Module

**File:** `src/oauth/google-oauth-handler.mjs`  
**Purpose:** Core OAuth2 authorization code flow implementation

Features:
- ✅ Multi-tenant support (per-customer Google app config)
- ✅ HTTPS-only redirect URIs
- ✅ PKCE support (for mobile/SPA)
- ✅ State validation (CSRF protection)
- ✅ Token refresh scheduling
- ✅ Automatic token rotation
- ✅ Revocation handling

### B. Per-Tenant OAuth Configuration

**File:** `src/config/customer-config.schema.mjs` (extend)  
**New Fields:**
```javascript
oauth: {
  // Google Search Console OAuth
  gsc: {
    clientId: '',          // env var name
    clientSecret: '',      // env var name
    redirectUri: '',       // e.g., '/oauth/callback?provider=gsc'
  },
  // Can extend for other providers (Microsoft, etc.)
  providers: {},
}
```

### C. Unified OAuth Callback Router

**File:** `src/oauth/oauth-callback-router.mjs`  
**Purpose:** Route callbacks to correct context (Shopify, Cockpit, Dashboard)

Routes:
- `GET|POST /oauth/google/code` → Exchange code for tokens
- `GET|POST /oauth/google/refresh` → Refresh access token
- `POST /oauth/google/revoke` → Disconnect account
- `GET /oauth/status/:provider` → Token status

### D. Token Management Layer

**File:** `src/oauth/token-manager.mjs`  
**Purpose:** Secure token lifecycle management

Features:
- Token encryption at rest (Wrangler Secrets for encryption key)
- Automatic refresh before expiry (10% buffer)
- Revocation tracking
- Token audit logging
- Multi-app support (test vs. prod Google apps)

### E. Integration Points

```
Shopify App         Cockpit Dashboard      Public Dashboard
    ↓                    ↓                      ↓
    └────────────────────┴──────────────────────┘
                         ↓
                   /oauth/initiate
                   /oauth/callback
                   /oauth/status
                         ↓
        ┌─────────────────┼──────────────────┐
        ↓                 ↓                  ↓
  OAuth Handler    Token Manager     Per-Tenant Config
        ↓                 ↓                  ↓
        └─────────────────┴──────────────────┘
                         ↓
                    KV Storage
```

---

## Implementation Roadmap

### Phase 1: Core Infrastructure ✅ (Do Now)
1. ✅ Create `src/oauth/google-oauth-handler.mjs`
   - Standard OAuth2 flow (authorization code grant)
   - PKCE support for web clients
   
2. ✅ Extend customer config schema
   - Add `oauth` section with Google GSC config
   
3. ✅ Create `src/oauth/token-manager.mjs`
   - Encrypt/decrypt tokens in KV
   - Automatic refresh scheduling
   - Per-tenant token scoping

4. ✅ Create unified OAuth callback router
   - Route `/oauth/google/code` correctly
   - Handle all 3 endpoints seamlessly

### Phase 2: Integration ✅ (Next)
1. ✅ Wire Shopify app to use new OAuth handler
   - `/shopify/api/connect-gsc` → calls new handler
   - Store tokens via new manager
   
2. ✅ Add Cockpit OAuth routes
   - `/cockpit/connect-gsc` or `/api/oauth/initiate?provider=gsc`
   - Return OAuth URL
   
3. ✅ Add Dashboard OAuth support
   - Optional token-based access

### Phase 3: Advanced Features (Next Iteration)
- [ ] Multiple OAuth app support (test vs. prod)
- [ ] Token revocation UI
- [ ] OAuth consent screen branding
- [ ] Support for Google Drive, Microsoft Graph, etc.

---

## Security Considerations

✅ **CSRF Protection:**
- State parameter validation (expires 10 min)
- Stored in KV_SESSIONS

✅ **Token Security:**
- Encryption at rest (AES-GCM via Wrangler Secrets)
- HTTPS-only
- No token exposure in logs/UI

✅ **Redirect URI Validation:**
- Whitelist per tenant in config
- Reject mismatches

✅ **Scope Limiting:**
- GSC scope: `webmasters.readonly`
- No broad `drive` access

---

## Cost Analysis

**Custom OAuth vs. Auth0:**
- Custom: $0/month (runs on Cloudflare Workers free tier)
- Auth0: $13-100+/month depending on tier
- **Savings: $156-1200 per year**

---

## Decision

✅ **PROCEED WITH CUSTOM WORKER-BASED OAUTH**

This gives you:
- Complete ownership & control
- Zero external dependencies
- Reusable across all 3 deployments
- Free tier compatible
- Multi-tenant first-class citizen

---

## Next Steps

1. Create core handler module
2. Extend config schema
3. Implement token manager
4. Wire to all 3 endpoints
5. Add tests & documentation

**ETA for Phase 1: ~3-4 hours**
