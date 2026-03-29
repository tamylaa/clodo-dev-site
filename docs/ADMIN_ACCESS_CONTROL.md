# Admin Endpoint Access Control Guide

> **Status:** Living Document  
> **Updated:** 2026-02-25  
> **Scope:** How admin endpoints are protected in the visibility-analytics worker

---

## 1. Access Control Model

The visibility-analytics worker uses a **layered access control model** with four distinct levels:

```
┌─────────────────────────────────────────────────┐
│  Layer 1: Public (no auth)                      │
│   /health, /api/billing/tiers, /api/feedback/*  │
│   /api/webhooks/stripe, /api/webhooks/razorpay  │
├─────────────────────────────────────────────────┤
│  Layer 2: Same-Origin (browser dashboard)       │
│   /dashboard/*, /api/actions/* (POST)           │
│   Checked via Origin/Referer header match       │
├─────────────────────────────────────────────────┤
│  Layer 3: Session Auth (logged-in users)        │
│   /my, /my/settings, /my/billing, /my/enterprise│
│   /api/my/cockpit-data                          │
│   Checked via __session cookie → KV lookup      │
├─────────────────────────────────────────────────┤
│  Layer 4: Admin Token (platform operators)      │
│   /, /cockpit, /dashboard                       │
│   /admin, /admin/*, /api/tenants/*              │
│   /api/data-*, /api/analytics/analyze           │
│   /api/analytics/templates, /api/diagnostics/*  │
│   Checked via Authorization: Bearer <token>     │
└─────────────────────────────────────────────────┘
```

---

## 2. How Admin Auth Works

### 2.1 The Admin Token

Admin access is controlled by the `ADMIN_TOKEN` environment secret set in the Cloudflare Workers dashboard (or `wrangler.toml` for dev). During token rotation, `ADMIN_TOKEN_ROLLOVER` is also accepted:

```bash
# Set the admin token for production
wrangler secret put ADMIN_TOKEN --config config/wrangler.toml
```

Every admin request must include:
```
Authorization: Bearer <ADMIN_TOKEN>
```

Operational note:
- Runtime validation uses worker env secrets `ADMIN_TOKEN` and `ADMIN_TOKEN_ROLLOVER`.
- Some ad-hoc scripts use `ADMIN_API_TOKEN` as a local shell variable name. That is only a script variable alias, not a worker secret key.

### 2.2 Service Binding Bypass

Cloudflare service bindings (worker-to-worker calls) are trusted by default. The `isServiceBindingOrAdmin()` check in `middleware.mjs` detects service binding calls by checking whether the request hostname is a **non-public** hostname (i.e., not the known Worker URL):

```javascript
// middleware.mjs — simplified
export function isServiceBindingOrAdmin(request, env) {
  // Check Bearer token
  const auth = request.headers.get('Authorization');
  if (auth && verifyAdminToken(auth, env)) return true;

  // Service binding: request URL hostname won't be a public hostname
  const url = new URL(request.url);
  const publicHosts = ['visibility.clodo.dev', '...workers.dev'];
  if (!publicHosts.includes(url.hostname)) return true;  // internal call

  return false;
}
```

### 2.3 Session Auth (User Routes)

User routes (`/my/*`) use cookie-based sessions:

1. User completes OAuth → `createSession()` writes `session:{uuid}` to KV
2. `Set-Cookie: __session={uuid}; HttpOnly; Secure; SameSite=Lax`
3. On each `/my/*` request → `getSessionUser(request, env)` reads cookie → KV lookup
4. Returns `{ email, sessionId }` or `null`

---

## 3. Route-by-Route Access Matrix

### Admin-Only Routes (Layer 4)

| Route | Auth Mechanism | Enforcement Point |
|---|---|---|
| `GET /` | `isServiceBindingOrAdmin()` | Router middleware (`index-notification.mjs`) |
| `GET /cockpit` | `isServiceBindingOrAdmin()` | Router middleware (`index-notification.mjs`) |
| `GET /dashboard` | `isServiceBindingOrAdmin()` | Router middleware (`index-notification.mjs`) |
| `ALL /dashboard/*` | `isServiceBindingOrAdmin()` | Router middleware (`index-notification.mjs`) |
| `GET /admin` | `isServiceBindingOrAdmin()` | Router middleware (`index-notification.mjs`) |
| `ALL /admin/*` | `verifyAdminToken()` | Inside each handler |
| `GET /admin/errors` | `verifyAdminToken()` | Inside `handleGetErrors()` |
| `POST /admin/errors/clear` | `verifyAdminToken()` | Inside `handleClearErrors()` |
| `GET /admin/users` | `verifyAdminToken()` | Inside `handleAdminUsers()` |
| `POST /admin/enrich` | `verifyAdminToken()` | Inside `handleAdminEnrich()` |
| `ALL /api/tenants/*` | `isServiceBindingOrAdmin()` | Router (`index-notification.mjs`) |
| `ALL /api/data-*` | `verifyAdminToken()` | Inside `handleDataManagementRoutes()` |
| `ALL /api/analytics/analyze` | `isServiceBindingOrAdmin()` | Router (`index-notification.mjs`) |
| `ALL /api/analytics/templates` | `isServiceBindingOrAdmin()` | Router (`index-notification.mjs`) |
| `GET /api/diagnostics/slo` | `isServiceBindingOrAdmin()` | Router (`index-notification.mjs`) |
| `POST /trigger` | N/A | Internal trigger (no sensitive data) |

### Session-Auth Routes (Layer 3)

| Route | Auth Mechanism | Enforcement Point |
|---|---|---|
| `GET /my` | `getSessionUser()` | Inside `handleUserCockpit()` |
| `GET /api/my/cockpit-data` | `getSessionUser()` | Inside `handleCockpitDataAPI()` |
| `GET /my/settings` | `getSessionUser()` | Inside `handleUserSettings()` |
| `POST /my/settings` | `getSessionUser()` | Inside `handleSaveUserSettings()` |
| `GET /my/billing` | `getSessionUser()` via `getAuthEmail()` | Inside `handleBillingPage()` |
| `POST /my/billing/*` | `getSessionUser()` | Inside each handler |
| `POST /my/enterprise` | `getSessionUser()` | Router middleware (`index-notification.mjs`) |

### Same-Origin Routes (Layer 2)

| Route | Auth Mechanism | Enforcement Point |
|---|---|---|
| `ALL /dashboard/*` | Origin/Referer + service binding | Inside `handleDashboardActions()` |
| `POST /api/actions/*` | `isAuthorizedAPIRequest()` | Router (`index-notification.mjs`) |

### Public Routes (Layer 1)

| Route | Notes |
|---|---|
| `GET /health` | Health check — intentionally public |
| `GET /api/health` | Health check variant |
| `GET /api/billing/tiers` | Pricing info — public |
| `ALL /api/feedback/*` | Feedback submission — public |
| `POST /api/webhooks/stripe` | Verified by Stripe signature |
| `POST /api/webhooks/razorpay` | Verified by Razorpay signature |
| `GET /api/openapi.json` | API spec — public |
| `GET /cockpit.css`, `GET /cockpit.js` | Static assets — public |
| `ALL /api/oauth/*` | Initiates auth flow — public endpoints, admin endpoints use isAdmin flag |

---

## 4. Security Fixes Applied (2026-02-25)

The following routes were previously unprotected and are now secured:

### Fix 1: Admin views (`/`, `/cockpit`, `/dashboard`, `/dashboard/*`)
**Before:** These routes served admin-level analytics to anyone who visited the URL.  
**After:** `isServiceBindingOrAdmin()` check added as Hono middleware at the router level. Unauthorized requests get a 403 JSON error.

### Fix 2: Bare `/admin` route
**Before:** The `/admin` route imported and called `handleLegacyDashboard()` with no auth check.  
**After:** `isServiceBindingOrAdmin()` check added at the router level.

### Fix 3: `/my/enterprise` POST
**Before:** Enterprise inquiry form could be submitted without a session. Potential spam vector.  
**After:** `getSessionUser()` check added at the router level. Unauthenticated requests get a 401.

### Fix 4: `/api/analytics/*` catch-all
**Before:** The catch-all wildcard route for analytics had no auth, meaning endpoints like `/api/analytics/overview` and `/api/analytics-consolidated` were open.  
**After:** `isAuthorizedAPIRequest()` check added. Only same-origin requests or admin tokens can access.

### Fix 5: `getAuthEmail()` in payment-handler
**Before:** Used `OAuthIntegration.getStatus()` to resolve user email — bypassing session auth. Users with expired sessions could still access billing if tokens existed.  
**After:** Now accepts `request` parameter and uses `getSessionUser()` for primary email resolution, falling back to OAuth status only as backup.

### Fix 6: Bug #2 re-introduced in `cockpit-data-api.mjs`
**Before:** `{ siteId: userSiteId(sessionUser), getOAuthConfig: tenant.getOAuthConfig }` — passed the full `sessionUser` object instead of `sessionUser.email` to `userSiteId()`, and manually cherry-picked methods losing prototype.  
**After:** Uses `Object.assign(Object.create(tenant), { siteId: userSiteId(sessionUser.email) })` to preserve prototype chain.

### Fix 7: Bug #2 re-introduced in `user-settings.mjs`
**Before:** `{ ...tenant, siteId: userSiteId(sessionUser.email) }` — spread operator loses prototype methods.  
**After:** Uses `Object.assign(Object.create(tenant), { siteId: userSiteId(sessionUser.email) })`.

---

## 5. Testing Admin Access

### Verify admin-only routes reject unauthenticated requests:
```bash
# Should return 403
curl -s https://visibility.clodo.dev/ | jq .error
curl -s https://visibility.clodo.dev/cockpit | jq .error
curl -s https://visibility.clodo.dev/dashboard | jq .error
curl -s https://visibility.clodo.dev/admin | jq .error

# Should return 200 with admin token
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" https://visibility.clodo.dev/cockpit
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" https://visibility.clodo.dev/admin
```

### Verify session-protected routes reject unauthenticated requests:
```bash
# Should return 401 or redirect to auth gate
curl -s https://visibility.clodo.dev/api/my/cockpit-data | jq .error
curl -s -X POST https://visibility.clodo.dev/my/enterprise | jq .error
```

### Verify public routes remain accessible:
```bash
# Should return 200
curl -s https://visibility.clodo.dev/health | jq .status
curl -s https://visibility.clodo.dev/api/billing/tiers | jq .
```

---

## 6. Adding a New Admin Route

When adding a new admin-only route:

1. **Router level** — Preferred for consistency. Add the auth guard in `index-notification.mjs`:
   ```javascript
   app.get('/admin/new-feature', async (c) => {
     if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
       return jsonError('Unauthorized — admin access required', 403, c.req.raw);
     }
     return handleNewFeature(c.req.raw, c.env);
   });
   ```

2. **Handler level** — For complex auth (e.g., mixed admin + user access):
   ```javascript
   export async function handleNewFeature(c) {
     const token = c.req.header('Authorization');
     if (!token || !verifyAdminToken(token, c.env)) {
       return c.json({ error: 'Admin access required' }, 403);
     }
     // ... handler logic
   }
   ```

3. **Never** register an admin route without auth. The route audit (documented above) is run periodically to catch gaps.

---

## 7. Sensitive Files (Do Not Commit)

The following files and patterns should **always** be in `.gitignore`:

```gitignore
# Secrets & tokens
google secrets/
*.client_secret_*.json
.dev.vars
.env
.env.*
!.env.example

# Session/diagnostic dumps
temp-session.json
_diag_*.json
live-check-results.*.json
e2e-orchestrator-summary-*.json

# Storage state (contains cookies/sessions)
storage-state.json
playwright/.auth/

# Coverage & test artifacts
coverage/
test-results/
```

Ensure `ADMIN_TOKEN` is **never** hardcoded in source files. It should only exist as:
- A Cloudflare Workers secret (`wrangler secret put ADMIN_TOKEN`)
- A `.dev.vars` file for local development (which is in `.gitignore`)

---

## CLAUDE Module Documentation Process

- Critical modules (oauth, billing, migrations, consolidation, extractors) must have a folder-level `CLAUDE.md` describing edit rules and tests.
- CI checks these files exist and that `.claude/hooks/pre-edit.sh` and `.claude/hooks/post-edit.sh` are executable.
- See `docs/ARCHITECTURE.md` section "CLAUDE module docs status" and `docs/README.md` for model policy.
