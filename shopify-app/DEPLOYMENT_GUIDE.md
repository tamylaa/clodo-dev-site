# Shopify SEO App — Deployment & Prerequisites Guide

> Complete checklist for deploying the Shopify embedded app and making it deliver value.

## Architecture Overview

```
┌─────────────────────────────────────┐
│  Shopify Merchant's Admin           │
│  (iframe → App Bridge v4)           │
│  ↓ Session Token (JWT)              │
└──────────┬──────────────────────────┘
           │
           ▼
┌─────────────────────────────────────┐
│  shopify-seo-app                    │  ← Cloudflare Worker
│  (shopify-app/src/index.mjs)        │
│                                     │
│  Routes:                            │
│    /auth/shopify        → OAuth     │
│    /webhooks/shopify    → Webhooks  │
│    /gdpr/*              → GDPR     │
│    /shopify/api/*       → API      │
│    /                    → App UI   │
│                                     │
│  Bindings:                          │
│    KV_SESSIONS          → sessions │
│    KV_ANALYTICS         → shared   │
│    KV_SHOP_DATA         → per-shop │
│    R2_ANALYTICS         → storage  │
│    ANALYTICS_ENGINE ────────────┐   │
└─────────────────────────────────┤───┘
                                  │
                                  ▼
┌─────────────────────────────────────┐
│  visibility-analytics               │  ← Cloudflare Worker
│  (src/workers/index-notification.mjs│
│                                     │
│  AI analysis, pattern detection,    │
│  predictive templates, GSC data     │
└─────────────────────────────────────┘
```

---

## Pre-Deployment Checklist

### 1. External Accounts Required

| Account | Purpose | URL |
|---|---|---|
| Shopify Partner | Create app, get API credentials | [partners.shopify.com](https://partners.shopify.com) |
| Cloudflare | Workers, KV, R2, Service Bindings | [dash.cloudflare.com](https://dash.cloudflare.com) |
| Google Cloud *(optional)* | GSC OAuth credentials | [console.cloud.google.com](https://console.cloud.google.com) |

### 2. Shopify Partner Dashboard Setup

1. **Create a new app** under Apps → All Apps → Create App
2. **App setup → URLs:**
   - App URL: `https://shopify-seo.clodo.dev/`
   - Allowed redirection URL: `https://shopify-seo.clodo.dev/auth/shopify/callback`
3. **Privacy compliance (GDPR webhooks):**
   - Customer data request: `https://shopify-seo.clodo.dev/gdpr/customers/data_request`
   - Customer data erasure: `https://shopify-seo.clodo.dev/gdpr/customers/redact`
   - Shop data erasure: `https://shopify-seo.clodo.dev/gdpr/shop/redact`
4. **API credentials → copy:**
   - Client ID → will become `SHOPIFY_API_KEY`
   - Client secret → will become `SHOPIFY_API_SECRET`
5. **Scopes:** `read_products`, `read_content`, `read_themes`

### 3. Google Cloud Setup *(optional — for GSC integration)*

1. Create OAuth 2.0 credentials (Web application type)
2. Add authorized redirect URI: `https://shopify-seo.clodo.dev/shopify/api/connect-gsc`
3. Enable the **Search Console API**
4. Copy Client ID → `GOOGLE_CLIENT_ID` / Client Secret → `GOOGLE_CLIENT_SECRET`

### 4. Cloudflare Setup

#### Create KV Namespaces

```powershell
# Production
wrangler kv:namespace create "SESSIONS"
wrangler kv:namespace create "SHOP_DATA"

# Preview (for local dev)
wrangler kv:namespace create "SESSIONS" --preview
wrangler kv:namespace create "SHOP_DATA" --preview
```

Paste the returned IDs into `shopify-app/wrangler.toml`:
```toml
[[kv_namespaces]]
binding    = "KV_SESSIONS"
id         = "<PASTE_SESSIONS_ID>"
preview_id = "<PASTE_SESSIONS_PREVIEW_ID>"

[[kv_namespaces]]
binding    = "KV_SHOP_DATA"
id         = "<PASTE_SHOP_DATA_ID>"
preview_id = "<PASTE_SHOP_DATA_PREVIEW_ID>"
```

> `KV_ANALYTICS` already has a real ID (`584cbdd8c1e247f7bef07a7e4f6545bc`) shared with the analytics worker.

#### Set Secrets

```powershell
# Required
wrangler secret put SHOPIFY_API_KEY      # Shopify Partner app Client ID
wrangler secret put SHOPIFY_API_SECRET   # Shopify Partner app Client Secret

# Optional (for GSC)
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET
```

#### Deploy Workers (order matters)

```powershell
# 1. Deploy analytics worker FIRST (the ANALYTICS_ENGINE binding target)
cd g:\coding\clodo-dev-site\visibility-analytics
wrangler deploy

# 2. Deploy shopify app worker
cd shopify-app
wrangler deploy
```

> The `ANALYTICS_ENGINE` service binding in `shopify-app/wrangler.toml` resolves to the `visibility-analytics` worker. If deployed in reverse order, the binding won't resolve until the target exists.

---

## Environment Variables Reference

### Secrets (via `wrangler secret put`)

| Variable | Required | Purpose |
|---|---|---|
| `SHOPIFY_API_KEY` | **Yes** | Shopify Partner app Client ID |
| `SHOPIFY_API_SECRET` | **Yes** | Shopify Partner app Client Secret |
| `GOOGLE_CLIENT_ID` | No | Google OAuth2 for GSC |
| `GOOGLE_CLIENT_SECRET` | No | Google OAuth2 for GSC |

### Vars (in `wrangler.toml` `[vars]`)

| Variable | Default | Purpose |
|---|---|---|
| `APP_URL` | `https://shopify-seo.clodo.dev` | Base URL for OAuth redirects, billing callbacks |
| `SHOPIFY_API_VERSION` | `2024-01` | Shopify Admin API version |
| `BILLING_TEST_MODE` | `false` | Set to `'true'` for Shopify test charges |

### Bindings

| Binding | Type | Target |
|---|---|---|
| `KV_SESSIONS` | KV Namespace | OAuth nonces, sessions, rate limits, GSC state |
| `KV_ANALYTICS` | KV Namespace | Shared analytics data (read-only) |
| `KV_SHOP_DATA` | KV Namespace | Per-shop data: extractions, settings, improvements |
| `R2_ANALYTICS` | R2 Bucket | Analytics data + GDPR erasure |
| `ANALYTICS_ENGINE` | Service Binding | `visibility-analytics` worker |

---

## Local Development

### 1. Create `.dev.vars`

Create `shopify-app/.dev.vars` (gitignored):

```dotenv
SHOPIFY_API_KEY=your-shopify-client-id
SHOPIFY_API_SECRET=your-shopify-client-secret
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
BILLING_TEST_MODE=true
```

### 2. Start the Dev Server

```powershell
cd shopify-app
npm run dev    # → wrangler dev (http://localhost:8787)
```

### 3. Visual Testing

Shopify embedded apps **run inside the Shopify admin iframe**. You cannot preview the app by opening localhost in a browser.

| Method | See Real UI? | Setup Needed |
|---|---|---|
| **Deploy to dev env** | Yes | `wrangler deploy --env development` → install on dev store |
| **Cloudflare Tunnel** | Yes (with live reload) | `cloudflared tunnel --url http://localhost:8787` → update Partner URLs |
| **curl / Postman** | API JSON only | None — but no session token = only `/health` works |
| **Test suite** | Logic only | `npm test` → 285+ tests |

**Recommended path for visual testing:**
1. Create a [Shopify development store](https://partners.shopify.com) under your Partner account
2. Deploy to dev: `wrangler deploy --env development`
3. Install the app: navigate to `https://shopify-seo-app-dev.YOUR-SUBDOMAIN.workers.dev/auth/shopify?shop=YOUR-DEV-STORE.myshopify.com`
4. The Shopify admin will load the app in an iframe

---

## Data Flow: What Must Happen Before Each Feature Works

```
Shopify Partner App + API Keys + KV Namespaces Created
    │
    ▼
OAuth Install  POST /auth/shopify?shop=X
    │  → stores nonce → KV_SESSIONS
    │  → exchanges code → access_token
    │  → stores session → KV_SESSIONS
    │  → registers webhooks on Shopify
    │
    ▼
Onboarding Wizard  (5 steps, must complete before main app)
    │  welcome → plan → connect-gsc → first-extract → complete
    │
    ▼
First Extraction  POST /shopify/api/extract  OR  daily cron (06:00 UTC)
    │  → Shopify Admin API: products, pages, collections
    │  → stores in KV_SHOP_DATA
    │
    ▼
Dashboard shows real data  (Starter plan: health score, opportunities)
    │
    ├──▶ AI Analysis (needs ANALYTICS_ENGINE binding + deployed analytics worker)
    ├──▶ GSC Connection (needs GOOGLE_CLIENT_ID + _SECRET)
    │
    ▼  (Growth plan required ↓)
Improvements & Patterns  (needs ≥1 extraction + AI analysis cycle)
    │
    ▼  (Pro plan required ↓)
Predictive Templates  (needs ≥5 improvement records + ANALYTICS_ENGINE)
```

### Feature → Prerequisites Matrix

| Feature | Min Plan | Bindings | Data Prerequisite |
|---|---|---|---|
| Health check (`/health`) | — | — | — |
| OAuth install | — | `KV_SESSIONS` | Partner app created |
| Dashboard | Starter | `KV_SESSIONS`, `KV_SHOP_DATA` | First extraction done |
| Products list | Starter | `KV_SHOP_DATA` | First extraction done |
| Settings | Starter | `KV_SHOP_DATA` | OAuth complete |
| Manual extraction | Starter | `KV_SHOP_DATA` | OAuth complete |
| Cron extraction | Starter | `KV_SESSIONS`, `KV_SHOP_DATA` | OAuth complete |
| AI analysis | Starter | `ANALYTICS_ENGINE` | Extraction + analytics worker deployed |
| GSC connection | Starter | `KV_SESSIONS`, `KV_SHOP_DATA` | Google OAuth credentials set |
| Improvements | Growth | `KV_SHOP_DATA` | Extraction + AI cycle |
| Patterns | Growth | `KV_SHOP_DATA` | Multiple extraction cycles |
| Predictive templates | Pro | `ANALYTICS_ENGINE`, `KV_SHOP_DATA` | ≥5 improvement records |
| Webhooks | Starter | `KV_SHOP_DATA` | Registered during OAuth |
| GDPR erasure | — | `KV_SHOP_DATA`, `KV_SESSIONS`, `R2_ANALYTICS` | App installed |

---

## Configuration: constants.mjs

All magic numbers and app-wide strings are centralized in:

**`shopify-app/src/config/constants.mjs`**

| Category | Examples |
|---|---|
| `APP_NAME` | Display name used in titles, TOS, privacy, charges |
| `KV_TTL.*` | Every `expirationTtl` value referenced by name |
| `SEO.*` | Content quality thresholds (title, description, body, handle lengths) |
| `SCORING.*` | Health score weights and grade cutoffs |
| `PRODUCT_SCORE.*` | Per-product score deductions |
| `PAGINATION.*` | Default/max page sizes, dashboard limits |
| `RATE_LIMIT.*` | Per-shop rate limiting (window + max) |
| `CRON.*` | Minimum extraction intervals |
| `UI.*` | Frontend color thresholds, dashboard slice limits |
| `WEBHOOK.*` | Change log max entries |
| `TEMPLATE.*` | Template generator defaults |

Helper functions:
- `requireAppUrl(env)` — fail-fast when `APP_URL` is missing (never silently fall back)
- `subscriptionChargeName(plan)` — build charge name from plan data  
- `planPricingSummary()` — dynamic pricing string from PLANS source of truth

---

## Post-Deployment Verification

After deploying both workers:

```powershell
# 1. Health check
curl https://shopify-seo.clodo.dev/health
# Expected: {"status":"ok","worker":"shopify-seo-app","ts":...}

# 2. Install on dev store (in browser)
# https://shopify-seo.clodo.dev/auth/shopify?shop=YOUR-STORE.myshopify.com

# 3. In Shopify admin, the app should load with onboarding wizard

# 4. Complete onboarding → trigger first extraction → dashboard shows data
```

---

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `APP_URL environment variable is required` | Missing `APP_URL` in wrangler.toml | Add to `[vars]` section |
| OAuth returns 400 "Invalid shop" | Bad shop param | Use `store.myshopify.com` format |
| Blank iframe in Shopify | Wrong App URL in Partner dashboard | Must match `APP_URL` exactly |
| `ANALYTICS_ENGINE` errors | Analytics worker not deployed | Deploy `visibility-analytics` first |
| GSC "not configured" | Missing Google credentials | Set `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` |
| Billing creates real charges | `BILLING_TEST_MODE` not set | Add `BILLING_TEST_MODE = "true"` to `[vars]` |
| KV namespace errors | Placeholder IDs not replaced | Run `wrangler kv:namespace create` and update toml |
