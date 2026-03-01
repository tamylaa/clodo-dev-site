# Comprehensive Audit Report: White-Label, Billing & First-Run Experience

> Generated from full codebase analysis of `visibility-analytics`

---

## Table of Contents

1. [WHITE-LABEL CAPABILITIES](#1-white-label-capabilities)
2. [BILLING & PAYMENT FLOW](#2-billing--payment-flow)
3. [FIRST-RUN EXPERIENCE](#3-first-run-experience)
4. [CROSS-CUTTING GAPS](#4-cross-cutting-gaps)
5. [PRIORITY REMEDIATION PLAN](#5-priority-remediation-plan)

---

## 1. WHITE-LABEL CAPABILITIES

### 1.1 What EXISTS

#### Brand Configuration Module — `src/config/brand.mjs` (145 lines)

| Export | Type | Purpose |
|--------|------|---------|
| `PLATFORM_DEFAULTS` | Frozen object | Canonical brand values: `productName`, `tagline`, `siteUrl`, `primaryColor`, `accentColor`, `logoUrl`, `logoGlyph`, `docsUrl`, `supportEmail`, `feedbackEmail`, `socialTwitter`, `socialGithub`, `emailFromName`, `emailFromAddr`, `emailReplyTo` |
| `resolveBrand(env, tenant)` | Function | 3-tier priority merge: `tenant.branding` > `env` overrides (`BRAND_PRODUCT_NAME`, etc.) > `PLATFORM_DEFAULTS` |
| `brandCSSOverrides(brand)` | Function | Generates CSS custom properties (`--brand-primary`, `--brand-accent`, `--brand-logo-url`) |
| `renderBrandLogo(brand)` | Function | Returns `<img>` if `logoUrl` set, else glyph `<span>` fallback |

**Assessment:** The module is well-designed with correct layering. However, `resolveBrand()` is imported in only **1 file** (`src/workers/user-settings.mjs`). Every other file imports `PLATFORM_DEFAULTS` directly, bypassing tenant-aware resolution entirely.

#### Multi-Tenant Context — `src/tenancy/tenant-context.mjs` (506 lines)

| Method/Function | Purpose |
|-----------------|---------|
| `TenantContext` class | Core per-request tenant primitive. Scoped KV (`kvKey()` prefixes with `siteId`), scoped R2, credential resolution, feature flags |
| `getBranding()` | Returns `this.config.branding \|\| {}` — reads from tenant config's `branding` section |
| `getProductName()` | Returns `branding.productName \|\| PLATFORM_DEFAULTS.productName` |
| `getOAuthConfig()` | Tenant-specific OAuth client ID / secret / redirect URI |
| `isFeatureEnabled(flag)` | Per-tenant feature flags from `config.features` |
| `resolveTenantContext(request, env)` | SaaS mode: hostname → KV lookup (`tenant-map:{hostname}`) → config. Dedicated mode: env vars → config |
| `registerTenant() / unregisterTenant()` | KV-based tenant registry CRUD |
| `listAllTenants()` | Enumerate all registered tenants |
| `getDeployMode(env)` | Returns `'saas'` or `'dedicated'` based on `env.DEPLOY_MODE` |

**Deploy modes:** `saas` (multi-tenant, hostname routing) and `dedicated` (single-tenant from env vars).

#### Tenant Config Schema — `configs/clodo-dev.json` (135 lines)

The config JSON includes a complete `branding` section:
```json
{
  "branding": {
    "productName": "Visibility Cockpit",
    "logoGlyph": "◉",
    "primaryColor": "#3b82f6",
    "accentColor": "#8b5cf6",
    "tagline": "Your site's visibility, one cockpit"
  }
}
```
This means tenant configs **can** carry full branding — but nothing consumes it at render time except `getProductName()`.

#### CORS / Origin Handling — `src/workers/index-notification.mjs`

CORS currently allows only `APP_URL` env var + the worker's own origin:
```js
const allowed = new Set([appUrl, workerOrigin].filter(Boolean));
```
**No tenant-specific custom domains** are added to the allowed origins set.

#### White-Label as a Paid Add-on — `src/billing/pricing-engine.mjs`

```js
ADDONS.features.whiteLabel = { price: 500, label: 'White-Label Reports', desc: 'Custom branding on all exports & pages' }
```
Listed at **$500/month** — but no enforcement or activation code exists. It's a pricing definition only.

#### Files That Use `PLATFORM_DEFAULTS` Directly (bypassing `resolveBrand`)

| File | Usage |
|------|-------|
| `src/workers/auth-gate-page.mjs` | `productName` in page title, topbar, footer, hero CTA, insight preview. Logo glyph `◉` hardcoded in HTML |
| `src/workers/billing-page-template.mjs` | `productName` in title/topbar, `primaryColor` in Razorpay theme, logo glyph hardcoded |
| `src/workers/loading-page.mjs` | Logo glyph `◉` hardcoded. `productName` in title |
| `src/workers/cockpit-ui-components.mjs` | Upgrade nudge banner text |
| `src/notifications/lifecycle-emails.mjs` | `BRAND` object built from `PLATFORM_DEFAULTS` at module scope (never re-resolved per tenant) |
| `src/i18n/locales/en.mjs` | String catalog references "Visibility Cockpit" |
| `src/api/openapi-spec.mjs` | API spec title = "Visibility Cockpit API" |
| `src/workers/admin-enrichment.mjs` | Hardcoded `visibility.clodo.dev` URL in JSDoc |

#### Files That Use Tenant-Aware Branding

| File | Usage |
|------|-------|
| `src/workers/cockpit-routes.mjs` | `tenant.getBranding()` → passes to cockpit data payload |
| `src/workers/user-settings.mjs` | Imports `resolveBrand` (only file that does) |

### 1.2 What's MISSING

| Gap | Severity | Detail |
|-----|----------|--------|
| **`resolveBrand()` not wired into renderers** | 🔴 HIGH | `auth-gate-page`, `billing-page-template`, `loading-page`, `cockpit-ui-components`, `lifecycle-emails` all import `PLATFORM_DEFAULTS` directly. The 3-tier resolution is implemented but unused. |
| **~70 hardcoded brand references in ~31 files** | 🔴 HIGH | Per `IMPLEMENTATION.md` self-assessment. Strings like `"Visibility Cockpit"`, `"clodo.dev"`, `"support@clodo.dev"` are literal in HTML templates. |
| **Logo glyph `◉` hardcoded in HTML** | 🟡 MEDIUM | `renderBrandLogo(brand)` exists in `brand.mjs` but is never called. Templates hardcode `◉` directly. |
| **CSS `--accent` not injected from `branding.primaryColor`** | 🟡 MEDIUM | `brandCSSOverrides()` generates the CSS vars but no template calls it. All pages use hardcoded `#3b82f6`. |
| **CORS doesn't support tenant custom domains** | 🟡 MEDIUM | `index-notification.mjs` allows only `APP_URL` + worker origin. No mechanism to add tenant-specific domains. White-label tenants on custom domains would get CORS errors. |
| **No white-label activation/enforcement logic** | 🟡 MEDIUM | `ADDONS.features.whiteLabel` exists at $500/mo in pricing but nothing checks if a tenant has purchased it before applying branding. |
| **Email sender identity not tenant-aware** | 🟡 MEDIUM | `lifecycle-emails.mjs` builds `BRAND` once at module scope from `PLATFORM_DEFAULTS`. All tenants would receive emails branded as "Visibility Cockpit" from `hello@clodo.dev`. |
| **OpenAPI spec hardcodes product name** | 🟢 LOW | `openapi-spec.mjs` has `"Visibility Cockpit API"` as title. |
| **No favicon/manifest customization** | 🟢 LOW | No mechanism for per-tenant favicon, PWA manifest, or `<meta>` brand customization. |
| **No tenant admin UI for branding** | 🟢 LOW | No settings page where a tenant can upload logo, set colors, customize product name. Config must be manually edited in KV/JSON. |

### 1.3 White-Label Readiness Score: **3/10**

The *architecture* is correct (TenantContext + resolveBrand + config schema). The *wiring* is almost entirely missing. A white-label customer would see "Visibility Cockpit" and `clodo.dev` branding everywhere.

---

## 2. BILLING & PAYMENT FLOW

### 2.1 What EXISTS

#### Pricing Model — `src/billing/pricing-engine.mjs` (405 lines)

**Prepaid Plans (`TIERS`):**

| Tier | Monthly | Credits/mo | Features |
|------|---------|------------|----------|
| `free` | $0 | 0 | Basic GSC dashboard only |
| `starter` | $6 | 50 | AI insights, basic exports |
| `growth` | $16 | 200 | Advanced AI, multi-source, priority refresh |
| `pro` | $30 | 500 | Custom branding, API access, dedicated support |

**Billing Periods (`PERIODS`):**

| Period | Discount |
|--------|----------|
| Monthly | 0% |
| Quarterly | 15% |
| Annual | 35% |

**Postpaid Model (`POSTPAID`):** Usage-based pricing with base fees + per-unit costs + spend caps. Tiers: `payg` (no base, $0.30/credit), `standard` ($10 base, $0.20/credit), `premium` ($25 base, $0.12/credit).

**Credit Packs (`CREDIT_PACKS`):**

| Pack | Credits | Price | Per-Credit |
|------|---------|-------|------------|
| micro | 10 | $2.50 | $0.25 |
| starter | 50 | $10 | $0.20 |
| growth | 200 | $32 | $0.16 |
| pro | 500 | $60 | $0.12 |
| enterprise | 2000 | $200 | $0.10 |

**Auto Top-up:** `AUTO_TOPUP_DEFAULTS` — threshold = 5 credits, recharge amount = 50.

**Add-ons (`ADDONS`):**

- Integrations: Bing ($50/mo), Cloudflare ($100/mo), Firebase ($100/mo), Ahrefs ($250/mo), SEMrush ($250/mo)
- Features: White-Label ($500/mo), API Access ($300/mo), Priority Refresh ($200/mo), Team Seats ($200/mo per seat)
- Bundles with discount multipliers

**Trial:** 14 days, $1 activation fee, Growth tier, 20 credits.

**Functions:** `computePrepaidPrice()`, `estimatePostpaidCost()`, `computeAddonCost()`, `buildPricingSummary()`, `migrateOldPlan()`.

#### Payment Gateway Handler — `src/workers/payment-handler.mjs` (982 lines)

**Route Handlers:**

| Route | Method | Function | Purpose |
|-------|--------|----------|---------|
| `/my/billing` | GET | `handleBillingPage` | Renders billing page HTML with geo-detected currency |
| `/my/billing/checkout` | POST | `handleCheckout` | Creates Stripe Checkout session or Razorpay order |
| `/my/billing/verify` | POST | `handlePaymentVerify` | Razorpay client-side verification (HMAC) |
| `/my/billing/coupon` | POST | `handleCouponValidate` | Validates coupon codes against KV store |
| `/my/billing/portal` | POST | `handlePortal` | Redirects to Stripe Customer Portal |
| `/api/billing/status` | GET | `handleBillingStatus` | Returns subscription + credit status JSON |
| `/api/billing/tiers` | GET | `handleTierInfo` | Returns tier definitions + current plan |
| Webhook: Razorpay | POST | `handleRazorpayWebhook` | `payment.captured` / `subscription.charged` events |
| Webhook: Stripe | POST | `handleStripeWebhook` | `checkout.session.completed` / `invoice.paid` / `customer.subscription.updated/deleted` events |

**Dual-Gateway Architecture:**

- **Geo Detection:** `detectCountry()` via `cf-ipcountry` header → `detectCurrency()` (IN → INR/Razorpay, else USD/Stripe)
- **Gateway Selection:** `getAvailableGateways(country)` returns ordered list by region
- **Circuit Breakers:** Both gateways have `checkCircuitBreaker()` / `recordCircuitBreaker()` in KV with 5-minute windows
- **PPP:** Live FX rates + purchasing power parity adjustments for local pricing

**Fulfillment Pipeline — `fulfillPurchase()`:**

- Handles purchase types: `trial`, `base`, `credits`, `tier`
- Idempotent via `billing_events` table (checks existing `payment_id`)
- Trial activation: creates subscription + adds trial credits + sends welcome email
- Base/tier purchase: creates/updates subscription in D1
- Credits purchase: adds to credit ledger + updates balance
- Affiliate attribution: looks up `ref` cookie → records conversion

**D1 Database Operations (delegated to `src/database/credit-manager.mjs`):**

| Function | Table | Purpose |
|----------|-------|---------|
| `getSubscription(env, email)` | `subscriptions` | Fetch current plan |
| `saveSubscription(env, email, data)` | `subscriptions` | Upsert subscription |
| `checkSubscriptionStatus(env, email)` | `subscriptions` + `credit_balance` | Combined plan + credits + expiry status |
| `getCredits(env, email)` | `credit_balance` | Current balance |
| `addCredits(env, email, amount, reason)` | `credits` + `credit_balance` | Ledger entry + balance update |
| `consumeCredits(env, email, amount, reason)` | `credits` + `credit_balance` | Debit with insufficient-funds check |

**Auth:** `getAuthEmail()` — tries session cookie (`__session`) first, then OAuth token fallback via `verifyOAuthToken()`.

#### Billing Page Template — `src/workers/billing-page-template.mjs` (625 lines)

**Renders:**
- 4-tier pricing cards with feature comparison
- Credit top-up pack selection
- Dual-gateway checkout UI (Stripe button + Razorpay inline)
- PPP-adjusted local pricing display
- Competitor comparison section ("vs. Ahrefs $199/mo, SEMrush $139/mo")
- Coupon code input + validation
- Subscription status card (active/expired/free states)
- Payment result banners (success/failure/cancel)

#### AI Credit Gate — `src/workers/ai-gate.mjs` (132 lines)

**Flow:**
1. Authenticate user via session cookie
2. Check subscription status
3. If no active subscription → HTTP **403** `{ error: 'Active plan required', upgradeUrl: '/my/billing' }`
4. If active but insufficient credits → HTTP **402** `{ error: 'Insufficient AI credits', balance, cost, topUpUrl: '/my/billing' }`
5. If OK → consume credits → forward to AI engine → inject billing warnings in response

**Billing Warnings (injected into `request._billingWarnings`):**
- Low credits: balance ≤ 5
- Expiring soon: subscription expires within 3 days

#### Upgrade Nudge — `src/workers/cockpit-ui-components.mjs`

`buildUpgradeNudge(workerUrl, siteUrl, subStatus)` — Fixed-position floating banner with contextual messaging:
- Expired plan: "Your plan has expired"
- Trial expiring (≤3 days): "Trial expiring soon"
- Zero credits: "You've used all your credits"
- Low credits (≤3): "Running low on credits"

All link to `/my/billing`.

#### API Envelope — `src/utils/api-envelope.mjs`

`apiPaymentRequired(message, upgradeUrl, request)` — standardized 402 response: `{ code: 'PAYMENT_REQUIRED', upgradeUrl }`.

#### Database Schema — `migrations/0001_initial.sql`

```sql
-- Core billing tables
credits         (id, email, amount, reason, created_at)
credit_balance  (email PK, balance, updated_at)
subscriptions   (email PK, plan, status, period_start, period_end,
                 stripe_subscription_id, metadata JSON, ...)
billing_events  (id, email, event_type, payment_id UNIQUE, amount,
                 currency, gateway, metadata JSON, created_at)
email_log       (id, email, template, sent_at)
```

`billing_events.event_type` IN: `payment`, `refund`, `plan_change`, `renewal`, `credits_purchased`, `trial_activated`.

#### Payment Secrets — `scripts/setup-payment-secrets.ps1`

Required Cloudflare Worker secrets:
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`

#### Shopify App Billing — `shopify-app/src/billing/`

Completely separate billing system for the Shopify app:

**Plans (`plans.mjs`, 186 lines):**

| Plan | Monthly | Trial | Credits |
|------|---------|-------|---------|
| Starter | $29 | 5 days | 100/mo |
| Growth | $79 | 5 days | 500/mo |
| Pro | $149 | 5 days | 2000/mo |

Feature flags per plan (e.g., `aiInsights`, `contentAudit`, `multiSite`, `apiAccess`).

**Subscription (`subscription.mjs`, 263 lines):** Uses Shopify `RecurringApplicationCharge` API — `createSubscription()`, `activateSubscription()`, `verifySubscription()`.

**Middleware (`middleware.mjs`, 114 lines):** `loadBillingContext()` enriches auth context with plan/feature info. Defaults to `starter` if no subscription found. Feature gating via `requireFeature(feature)` middleware.

### 2.2 What's MISSING

| Gap | Severity | Detail |
|-----|----------|--------|
| **No public `/pricing` page** | 🔴 HIGH | Pricing info only exists at `/my/billing` (behind auth). No marketing-facing pricing page. `IMPLEMENTATION.md` lists this as Phase 8 TODO. |
| **No subscription renewal/recurring billing** | 🔴 HIGH | Stripe webhook handles `invoice.paid` but there's no cron or mechanism to check for expired subscriptions and prompt renewal. `checkSubscriptionStatus()` only reads current state. |
| **No dunning / failed payment retry** | 🔴 HIGH | No handling for `invoice.payment_failed` Stripe events. No retry logic, no grace period, no dunning emails. |
| **No proration for plan changes** | 🟡 MEDIUM | `handleCheckout` creates new checkout sessions but no proration logic for mid-cycle upgrades/downgrades. |
| **No refund handling** | 🟡 MEDIUM | `billing_events` has `refund` event type in schema but no code path creates refund records or processes refunds. |
| **Postpaid model unimplemented** | 🟡 MEDIUM | `POSTPAID` pricing defined in `pricing-engine.mjs` but no usage tracking, no end-of-period billing, no spend cap enforcement. |
| **Auto top-up unimplemented** | 🟡 MEDIUM | `AUTO_TOPUP_DEFAULTS` defined but no code checks threshold or triggers automatic recharge. |
| **Add-on purchase flow missing** | 🟡 MEDIUM | `ADDONS` defined (integrations, features, bundles) but no checkout UI or activation logic. Only pricing definitions exist. |
| **No Stripe Customer Portal deep integration** | 🟢 LOW | `handlePortal` creates a portal session but no custom portal configuration (cancel flow, update payment method, invoice history). |
| **Coupon system is KV-only** | 🟢 LOW | Coupons stored in KV (`coupon:{code}`) — no admin UI for creating/managing coupons, no expiry tracking, no usage limits. |
| **No invoice generation** | 🟢 LOW | No PDF invoice generation or email receipts beyond Stripe's built-in receipts. |

### 2.3 Billing Readiness Score: **7/10**

The core payment infrastructure is solid: dual gateway, credit ledger, subscription management, webhook handlers, billing page, 402 gate, upgrade nudges. The gaps are in operational maturity (dunning, renewals, refunds) and completeness (public pricing page, add-on activation, auto top-up).

---

## 3. FIRST-RUN EXPERIENCE

### 3.1 What EXISTS

#### Main App — Authentication → First Data Load

**Step 1: Auth Gate — `src/workers/auth-gate-page.mjs` (763 lines)**

Three render paths based on visitor state:

| State | Render | Key Elements |
|-------|--------|--------------|
| New visitor | Full marketing landing page | Product features, testimonials, enterprise CTA, Google OAuth button, insight preview |
| Returning visitor (remember-me cookie) | Welcome-back page | Pre-filled email, "Quick Login" button, "Sign in as someone else" link |
| Authenticated | Redirect response | 302 to `/my` (cockpit) |

**Step 2: OAuth — `src/workers/oauth-flow.mjs` (referenced)**

Google OAuth flow → session cookie set → redirect to cockpit.

**Step 3: Loading Interstitial — `src/workers/loading-page.mjs` (412 lines)**

Shown on first visit after OAuth while GSC data is being fetched:
- Animated 4-step progress: "Connecting to Search Console" → "Fetching analytics data" → "Analyzing trends" → "Generating insights"
- Optional configuration panel (Cloudflare token, Bing API key, etc.)
- Polls `/api/my/cockpit-data` every 3 seconds
- Auto-redirects to `/my` when data is ready

**Step 4: Cockpit First Load — `src/workers/user-cockpit.mjs` (905 lines)**

First-run detection flow (lines 140-200):
1. Check session cookie → if missing, check remember-me cookie
2. If remember-me exists → show welcome-back page with quick login
3. If no cookies → show auth gate (marketing page)
4. If authenticated → create `userTenant` with scoped `siteId`
5. Parallel batch fetch: OAuth tokens, user settings, cached cockpit data
6. If no cached data → show loading page (Step 3)
7. If cached data exists → render cockpit with data

AI Welcome Analysis (lines 688-700):
- On first OAuth connect, triggers AI welcome analysis
- Stored with `TTL.AI_WELCOME_RESULT`
- Tracks `aiAnalysisCompleted` flag for onboarding state

**Step 5: Welcome Email — `src/notifications/lifecycle-emails.mjs` + `user-comms.mjs`**

`sendWelcomeEmail(env, email, { credits, trialActivated })`:
- Triggered after first GSC connection + trial activation
- Deduplication via `wasEmailSent()` (KV flag)
- Includes: cockpit URL, billing URL, settings URL, trial/credit info
- Part of drip sequence: welcome (day 0), then follow-up emails

#### Journey Tracking — `src/workers/journey-tracker.mjs`

Event taxonomy for analytics:

```js
JOURNEY_EVENTS = {
  AUTH_GATE_VIEWED, WELCOME_BACK_VIEWED,
  OAUTH_STARTED, OAUTH_COMPLETED, OAUTH_FAILED,
  QUICK_LOGIN, SESSION_CREATED,
  LOADING_PAGE_SHOWN, COCKPIT_LOADED,
  COCKPIT_CACHE_HIT, COCKPIT_CACHE_MISS,
  TOKEN_EXPIRED, GSC_FETCH_FAILED, GSC_NO_SITES,
  AI_RESULT_VIEWED, SETTINGS_VIEWED, BILLING_VIEWED,
  ENTERPRISE_INQUIRY, DISCONNECT, FORGET_ME
}
```

These events are tracked but there's no analytics dashboard to visualize funnel drop-off.

#### Empty State Components — `src/visualization/cockpit/components/card-library.mjs`

`buildEmptyStateCard(config)` — Reusable component:
```js
{ icon, heading, body, ctaText, ctaAction, sectionTitle, sectionIcon }
```

Used across cockpit sections:
- **Keyword trends:** "No keyword trend data yet"
- **Search intent:** "Run first analysis →"
- **Geographic data:** "No geographic data available"
- **Content audit:** "Setup required" with CTA
- **Action items:** Empty state with `fl-empty-state` div

#### Cockpit UI Elements — `src/workers/cockpit-ui-components.mjs`

- `buildSetupStatusBanner()`: Shows which integrations are connected (GSC, Bing, Cloudflare, Firebase, AI, etc.)
- `buildCreditBadge()`: Credit balance display
- `buildSupportFooter()`: Help links
- `buildUpgradeNudge()`: Contextual upgrade prompt

#### Shopify App — Full Onboarding Wizard

**`shopify-app/src/onboarding/flow.mjs` (122 lines):**

5-step wizard with persistent state:

| Step # | Name | Purpose |
|--------|------|---------|
| 1 | `welcome` | Introduction, product overview |
| 2 | `plan` | Plan selection (Starter/Growth/Pro) |
| 3 | `connect-gsc` | Google Search Console OAuth connection |
| 4 | `first-extract` | Initial data extraction + loading |
| 5 | `complete` | Onboarding finished, redirect to dashboard |

State stored in KV: `shop:{shop}:onboarding`

Functions: `getOnboardingState()`, `advanceOnboarding()`, `skipOnboardingStep()`, `resetOnboarding()`, `isOnboardingComplete()`.

**`shopify-app/src/onboarding/wizard.mjs`:** Renders the wizard HTML with step indicators.

#### User Settings — `src/workers/user-settings.mjs`

Theme preference (`light`/`dark`) persisted per user. Integration setup forms for:
- Cloudflare Analytics (token + zone ID)
- Bing Webmaster Tools (API key)
- PageSpeed Insights (API key)
- Shopify Admin API (store URL + access token)
- Firebase Analytics
- AI Engine

### 3.2 What's MISSING

| Gap | Severity | Detail |
|-----|----------|--------|
| **No guided tour / interactive walkthrough** | 🔴 HIGH | Unlike the Shopify app's 5-step wizard, the main app has no structured onboarding wizard. Users land on the cockpit and must self-discover features. No tooltips, no "next step" prompts, no checklist. |
| **No onboarding progress tracking (main app)** | 🔴 HIGH | The Shopify app has `getOnboardingState()` with step persistence. The main app has none — no way to know if a user has completed setup, explored features, or is stuck. |
| **No "setup checklist" component** | 🟡 MEDIUM | `buildSetupStatusBanner()` shows integration status but it's a passive indicator, not an interactive checklist with "complete this step" guidance. |
| **No first-cockpit-visit experience** | 🟡 MEDIUM | After the loading page, users see the full cockpit immediately. No progressive disclosure, no "here's what you're looking at" overlay, no contextual help. |
| **No drip email follow-through** | 🟡 MEDIUM | `lifecycle-emails.mjs` defines drip sequence events but the welcome email (day 0) is the only one confirmed implemented. Follow-up engagement emails may not be wired. |
| **Loading page → cockpit transition is jarring** | 🟡 MEDIUM | The loading page polls and then does a full page redirect. No smooth transition animation, no "your data is ready!" celebration moment. |
| **No "what's new" / changelog for returning users** | 🟢 LOW | No mechanism to show new features or updates to returning users. |
| **No onboarding analytics dashboard** | 🟢 LOW | `JOURNEY_EVENTS` are tracked but there's no admin view to see funnel metrics (auth gate → OAuth → cockpit loaded → first AI analysis). |
| **No in-app help / documentation links** | 🟢 LOW | `docsUrl` exists in brand config but no contextual help links or "learn more" pointers within the cockpit UI. |
| **Empty states lack progressive guidance** | 🟢 LOW | `buildEmptyStateCard()` exists but CTAs like "Run first analysis" assume user knows what that means. No contextual explanation of *why* this matters. |

### 3.3 First-Run Readiness Score: **5/10**

The authentication flow is polished (auth gate → OAuth → loading interstitial → cockpit). Empty states exist. Welcome email works. But there's no guided onboarding wizard (unlike the Shopify app), no progress tracking, no interactive walkthrough, and no progressive feature discovery.

---

## 4. CROSS-CUTTING GAPS

### 4.1 Main App vs. Shopify App Parity

| Capability | Main App | Shopify App |
|------------|----------|-------------|
| Onboarding wizard | ❌ None | ✅ 5-step wizard |
| Onboarding state persistence | ❌ None | ✅ KV-backed |
| Plan selection during onboarding | ❌ None (billing is post-auth) | ✅ Step 2 of wizard |
| Billing middleware (feature gating) | ✅ `ai-gate.mjs` (AI only) | ✅ `middleware.mjs` (all features) |
| Brand customization | ⚠️ Architecture only | ❌ None |
| Journey tracking | ✅ Full event taxonomy | ❌ None |

### 4.2 Tenant-Aware vs. Hardcoded

| Layer | Tenant-Aware? | Detail |
|-------|--------------|--------|
| Data storage (KV/R2) | ✅ Yes | `TenantContext.kvKey()` prefixes with `siteId` |
| OAuth credentials | ✅ Yes | `getOAuthConfig()` per tenant |
| Feature flags | ✅ Yes | `isFeatureEnabled()` per tenant |
| Branding in cockpit data | ✅ Yes | `cockpit-routes.mjs` passes `tenant.getBranding()` |
| HTML page branding | ❌ No | All templates use `PLATFORM_DEFAULTS` directly |
| Email branding | ❌ No | Module-level `BRAND` from `PLATFORM_DEFAULTS` |
| CORS origins | ❌ No | Only `APP_URL` + worker origin |
| Pricing/billing | ❌ No | Single global pricing model |

---

## 5. PRIORITY REMEDIATION PLAN

### Phase 1: White-Label Wiring (Est. 1-2 weeks)

1. **Replace all `PLATFORM_DEFAULTS` imports with `resolveBrand(env, tenant)` calls** in:
   - `auth-gate-page.mjs` — pass resolved brand to all 3 render paths
   - `billing-page-template.mjs` — brand-aware pricing page
   - `loading-page.mjs` — brand-aware loading interstitial
   - `cockpit-ui-components.mjs` — brand-aware upgrade nudge
   - `lifecycle-emails.mjs` — per-tenant email branding

2. **Call `brandCSSOverrides(brand)` in all HTML templates** — inject CSS custom properties so `--brand-primary` etc. drive theming.

3. **Call `renderBrandLogo(brand)` instead of hardcoding `◉` glyph** in auth-gate, billing, loading pages.

4. **Add tenant domains to CORS allowlist** — extend `index-notification.mjs` middleware to include tenant's custom domain from config.

### Phase 2: Billing Completeness (Est. 2-3 weeks)

1. **Build public `/pricing` page** — unauthenticated, SEO-friendly
2. **Implement dunning flow** — handle `invoice.payment_failed` webhook, send payment-failed email, implement grace period
3. **Wire auto top-up** — check threshold on `consumeCredits()`, trigger Stripe charge when balance ≤ threshold
4. **Add add-on purchase UI** — extend billing page with add-on cards, checkout integration

### Phase 3: First-Run Onboarding (Est. 2-3 weeks)

1. **Port Shopify wizard pattern to main app** — adapt `shopify-app/src/onboarding/flow.mjs` for the main app (welcome → plan → connect-gsc → first-extract → complete)
2. **Add onboarding state persistence** — KV key `user:{email}:onboarding` with step tracking
3. **Build setup checklist component** — interactive version of `buildSetupStatusBanner()` with "complete this step" CTAs
4. **Add contextual tooltips on first cockpit visit** — lightweight coach marks for key UI areas

---

*Self-assessment from `IMPLEMENTATION.md`: White-Label 5/10, Pricing 7/10. This audit finds White-Label closer to 3/10 (architecture exists, wiring missing) and Billing at 7/10 (agree — core is solid, operational maturity gaps remain).*
