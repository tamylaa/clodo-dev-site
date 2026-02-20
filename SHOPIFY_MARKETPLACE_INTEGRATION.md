# Architecture: Shopify Integration & Marketplace

## Overview

The SEO Visibility Analytics product is deployed as a **Shopify embedded app** through **Cloudflare Workers**. It consists of two separate workers communicating via service bindings:

```
┌─────────────────────────────────────────────────────────────────┐
│                    SHOPIFY ADMIN DASHBOARD                      │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Merchant clicks "SEO Analytics" app in Shopify Admin            │
│                      ↓                                           │
│  Shopify renders iframe:                                         │
│  <iframe src="https://shopify-app.workers.dev/shopify/app"></iframe>
│                      ↓                                           │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  SHOPIFY-APP WORKER (Cloudflare)                         │   │
│  │  ┌────────────────────────────────────────────────────┐  │   │
│  │  │ Frontend: HTML + CSS + JavaScript                  │  │   │
│  │  │ (Dashboard, Products, Improvements, Settings)      │  │   │
│  │  └────────────────────────────────────────────────────┘  │   │
│  │                      ↓                                    │   │
│  │  ┌────────────────────────────────────────────────────┐  │   │
│  │  │ API Endpoints:                                     │  │   │
│  │  │ GET  /shopify/api/dashboard → JSON                 │  │   │
│  │  │ GET  /shopify/api/products → JSON                  │  │   │
│  │  │ GET  /shopify/api/improvements → JSON              │  │   │
│  │  │ POST /shopify/api/billing/subscribe → JSON         │  │   │
│  │  │ GET  /shopify/api/onboarding → JSON                │  │   │
│  │  └────────────────────────────────────────────────────┘  │   │
│  │                      ↓                                    │   │
│  │  ┌────────────────────────────────────────────────────┐  │   │
│  │  │ Auth & Sessions:                                   │  │   │
│  │  │ - Validates Shopify session token (JWT)            │  │   │
│  │  │ - Extracts shop domain from token                  │  │   │
│  │  │ - Routes requests to correct merchant data         │  │   │
│  │  └────────────────────────────────────────────────────┘  │   │
│  └──────────────────────────────────────────────────────────┘   │
│                      ↓ (Service Binding)                        │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  VISIBILITY-ANALYTICS WORKER                            │   │
│  │  (Shared by all merchants)                              │   │
│  │                                                          │   │
│  │  - Data processing & analysis                           │   │
│  │  - GSC, Bing API integrations                           │   │
│  │  - AI engine for recommendations                        │   │
│  │  - KV cache & R2 snapshot storage                       │   │
│  └──────────────────────────────────────────────────────────┘   │
│                      ↓                                          │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  External Services                                       │   │
│  │  - Google Search Console API                            │   │
│  │  - Bing Webmaster Tools API                             │   │
│  │  - Shopify Admin API (product data, webhooks)           │   │
│  └──────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## The Two-Worker Model

### Worker 1: `shopify-app`
**Purpose:** Merchant-facing UI and API  
**Location:** `shopify-app.visibility-analytics.workers.dev`  
**Accessible:** Only from within Shopify Admin iframe

**Responsibilities:**
- Render the embedded app HTML (dashboard, product list, improvements, settings)
- Serve JSON API endpoints that the frontend calls
- Handle OAuth login/logout
- Handle billing (subscription creation, charge callbacks)
- Handle onboarding wizard
- Validate Shopify session tokens
- Route requests to the analytics worker for data processing

### Worker 2: `visibility-analytics`
**Purpose:** Data engine and background processing  
**Location:** `production.visibility-analytics.workers.dev`  
**Accessible:** Not directly accessible by merchants

**Responsibilities:**
- Import and analyze Shopify product data
- Fetch GSC + Bing search data
- Run AI analysis on content
- Cache analytics results
- Store snapshots in R2
- Execute background jobs via Scheduled Events

---

## Request Flow: How It Works

### Example: Merchant opens the app dashboard

```
1. Merchant logs into Shopify admin
   ↓
2. Clicks "Apps" → "SEO Visibility Analytics"
   ↓
3. Shopify renders:
   <iframe src="https://shopify-app.workers.dev/shopify/app?shop=example.myshopify.com">
   ↓
4. shopify-app worker receives:
   GET /shopify/app?shop=example.myshopify.com
   
   Headers include:
   - Authorization: Bearer <SHOPIFY_SESSION_TOKEN> (App Bridge provides this)
   - Cookie: (Shopify admin session)
   ↓
5. shopify-app worker:
   a) Validates session token (JWT signature check)
   b) Extracts shop domain: "example.myshopify.com"
   c) Checks if onboarding is complete
      - If not → render onboarding wizard HTML
      - If yes → render main app shell HTML
   ↓
6. Browser receives HTML with embedded JavaScript
   ↓
7. JavaScript in the page runs:
   - Initializes Shopify App Bridge
   - Stores App Bridge instance globally
   ↓
8. User navigates to "Dashboard" tab
   ↓
9. JavaScript makes API call:
   const token = await shopify.idToken()
   fetch('/shopify/api/dashboard', {
     headers: { 'Authorization': `Bearer ${token}` }
   })
   ↓
10. shopify-app worker receives:
    GET /shopify/api/dashboard
    Headers: Authorization: Bearer <SESSION_TOKEN>
    ↓
11. Worker validates token again, extracts shop
    ↓
12. Worker calls visibility-analytics worker:
    (via service binding)
    const analytics = await AI_ENGINE.fetch(request, env)
    ↓
13. visibility-analytics worker:
    - Reads shop data from KV cache
    - Computes health score
    - Extracts opportunities
    - Calculates trends
    ↓
14. Returns JSON:
    {
      shop: "example.myshopify.com",
      healthScore: { score: 72, grade: "C" },
      opportunities: [...],
      trends: {...},
      lastUpdated: "2025-01-20T10:00:00Z"
    }
    ↓
15. shopify-app worker receives response
    ↓
16. Returns JSON to browser
    ↓
17. JavaScript renders dashboard HTML:
    - Health score card
    - Top opportunities list
    - Trend charts
```

---

## Architecture: HTML vs API

Yes, you have **two separate concerns** in the same worker:

### 1. HTML Rendering (Server-side)

**File:** `shopify-app/src/frontend/app-shell.mjs`

```javascript
export function renderAppShell(shop, env) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="shopify-api-key" content="${env.SHOPIFY_API_KEY}">
  <script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
  <style>${appStyles()}</style>
</head>
<body>
  <nav class="app-nav">
    <button class="nav-btn" data-page="dashboard">Dashboard</button>
    <button class="nav-btn" data-page="products">Products</button>
    <button class="nav-btn" data-page="improvements">Improvements</button>
  </nav>
  <main id="page-content"></main>
  <script>${appScript(shop)}</script>
</body>
</html>`;
}
```

**What happens:**
- Server returns a single HTML document
- Includes hardcoded shop name
- Embedded JavaScript initializes the SPA

### 2. API Endpoints (Entry points)

**File:** `shopify-app/src/api/routes.mjs`

```javascript
export async function handleApiRequest(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace('/shopify/api', '');
  
  // Route: GET /shopify/api/dashboard
  if (path === '/dashboard' && request.method === 'GET') {
    return getDashboard(request, env, ctx, auth);  // Returns JSON
  }
  
  // Route: POST /shopify/api/extract
  if (path === '/extract' && request.method === 'POST') {
    return triggerExtraction(request, env, ctx, auth);  // Returns JSON
  }
}
```

**What happens:**
- Browser JavaScript calls these endpoints
- Worker returns JSON
- Browser renders the data

---

## How Shopify OAuth Integration Works

```
1. Merchant installs app from Shopify App Store
   ↓
2. Shopify redirects to:
   https://shopify-app.workers.dev/auth/shopify
   ?shop=example.myshopify.com
   ↓
3. shopify-app worker (oauth.mjs):
   - Generates nonce + state
   - Redirects to Shopify OAuth authorize URL
   ↓
4. Merchant sees: "Allow SEO Analytics to access products, content, themes"
   ↓
5. Merchant clicks "Approve"
   ↓
6. Shopify redirects back to:
   https://shopify-app.workers.dev/auth/shopify/callback
   ?code=<AUTH_CODE>
   &shop=example.myshopify.com
   &state=<STATE>
   &hmac=<SIGNATURE>
   ↓
7. shopify-app worker (oauth.mjs):
   - Verifies HMAC signature (prevents spoofing)
   - Exchanges code for access token
   - Stores session: KV_SESSIONS["session:example.myshopify.com"]
   ↓
8. Redirects to app
   ↓
9. Merchant sees onboarding wizard
```

---

## Databases & Storage

| Service | Usage | Worker | Retention |
|---------|-------|--------|-----------|
| **KV_SESSIONS** | Shop OAuth tokens, session data | shopify-app | 1 year |
| **KV_SHOP_DATA** | Product data, health scores, settings | shopify-app | 30 days |
| **KV_ANALYTICS** | GSC/Bing data, trends | visibility-analytics | 90 days |
| **R2_ANALYTICS** | Snapshots for historical tracking | visibility-analytics | 1 year |

---

## Billing Flow

```
Merchant selects plan (Starter $29, Growth $79, Pro $149)
   ↓
JavaScript calls:
POST /shopify/api/billing/subscribe { plan: "growth" }
   ↓
shopify-app worker (billing/subscription.mjs):
- Creates RecurringApplicationCharge via Shopify Admin API
- Stores charge ID in KV
   ↓
Returns confirmation URL:
https://example.myshopify.com/admin/charges/confirm_recurring_application_charge/9999
   ↓
Merchant is redirected to Shopify
Sees: "Allow $79/month charge for SEO Analytics"
Clicks "Approve"
   ↓
Shopify redirects to:
https://shopify-app.workers.dev/billing/callback
?charge_id=9999
&shop=example.myshopify.com
   ↓
shopify-app worker activates charge
Redirects back to dashboard
   ↓
Merchant now has access to Growth plan features:
- Improvement tracking
- Pattern detection
- AI recommendations
```

---

## Feature Gating by Plan

The billing middleware validates:

```javascript
// Prevents access to advanced endpoints if plan doesn't support it
GET /shopify/api/improvements
  ↓
  Loading billing context
  ↓
  Plan: "starter" (no subscription)
  ↓
  Feature "improvementRecords" required? YES
  Plan has feature? NO
  ↓
  Return 403:
  {
    error: "Feature not available on your current plan",
    currentPlan: "starter",
    requiredPlan: "growth",
    upgradeUrl: "/billing/upgrade?plan=growth"
  }
  ↓
  Frontend shows:
  "Upgrade to Growth plan to see improvements"
  [Upgrade Now] button
```

---

## Multi-Tenant Isolation

Each merchant is completely isolated:

```
Shop: apple.myshopify.com
  ↓
Session token decoded → shop domain
  ↓
All KV reads/writes use shop-namespaced keys:
  - shop:apple.myshopify.com:shopify-data
  - shop:apple.myshopify.com:analytics-index
  - subscription:apple.myshopify.com
  ↓
Only apple's data is visible/accessible

Shop: banana.myshopify.com
  ↓
Session token decoded → shop domain
  ↓
All KV reads/writes use shop-namespaced keys:
  - shop:banana.myshopify.com:shopify-data
  - shop:banana.myshopify.com:analytics-index
  - subscription:banana.myshopify.com
  ↓
Only banana's data is visible/accessible
```

---

## Deployment to Shopify Marketplace

### Step 1: Register Partner App

In Shopify Partner dashboard:
- Create new app
- Set OAuth redirect: `https://shopify-app.workers.dev/auth/shopify/callback`
- Generate API key + secret
- Register webhooks

### Step 2: Configure Workers

In `shopify-app/wrangler.toml`:
```toml
[env.production]
vars = {
  SHOPIFY_API_KEY = "abc123...",
  SHOPIFY_API_VERSION = "2024-01"
}

[env.production.secrets]
SHOPIFY_API_SECRET = "xyz789..."
APP_URL = "https://shopify-app.workers.dev"
```

### Step 3: Deploy to Cloudflare

```bash
# Deploy analytics worker
cd visibility-analytics
npx wrangler deploy --env production

# Deploy shopify app worker
cd shopify-app
npx wrangler deploy --env production
```

### Step 4: Submit to App Store (Optional)

For public marketplace:
- Provide app icon, screenshots
- Write description
- Set pricing page
- Add privacy policy, terms URLs
- Shopify reviews & approves
- Listed on Apps Store

Or keep as private/unlisted:
- Merchants install via direct link or invitation
- No App Store listing

---

## Summary: Two Components

| Component | Role | Serves |
|-----------|------|--------|
| **shopify-app worker** | Frontend + API | Merchant-facing UI |
| **visibility-analytics worker** | Backend engine | Data processing |

**Flow:**
1. Merchant opens app → shopify-app returns **HTML**
2. HTML includes JavaScript
3. JavaScript calls → shopify-app API endpoints → returns **JSON**
4. shopify-app worker calls visibility-analytics worker for data
5. Browser renders JSON response in HTML

This separation allows:
- ✅ One worker can be reused by multiple merchants via middleware
- ✅ API layer can be versioned independently
- ✅ Easy to add new endpoints without touching HTML
- ✅ Clear separation of concerns (UI vs Data vs AI)
