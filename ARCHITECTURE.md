# Architecture — Visibility Analytics

> System design, project structure, multi-site patterns, and Shopify integration.

---

## System Overview

Visibility Analytics is an AI-powered SEO analytics platform deployed on **Cloudflare Workers**. It consists of two workers communicating via service bindings:

```
┌──────────────────────────────────────────────────────────────────┐
│  VISIBILITY-ANALYTICS WORKER (Main)                              │
│  Entry: src/workers/index-notification.mjs                       │
│  Routes: /api/*, /admin/*, /my, /cockpit, /health, /trigger      │
│                                                                   │
│  ├── Data Extraction (GSC, Bing, Cloudflare, PageSpeed, Content) │
│  ├── AI Analysis (Anthropic, OpenAI, Gemini, Mistral, DeepSeek)  │
│  ├── OAuth System (Google, token management, audit logging)       │
│  ├── Notification System (Email, WhatsApp, Slack)                 │
│  ├── Billing (Stripe + Razorpay, credits, subscriptions)         │
│  └── Cockpit SSR UI (4-tab dashboard)                            │
│                                                                   │
│  Bindings: KV (5), D1 (1), R2 (1), Service Binding (1)          │
└──────────────────────┬───────────────────────────────────────────┘
                       │ Service Binding
                       ▼
┌──────────────────────────────────────────────────────────────────┐
│  SHOPIFY-APP WORKER                                               │
│  Entry: shopify-app/src/index.mjs                                 │
│  Routes: /shopify/app, /shopify/api/*, /auth/shopify/*            │
│                                                                   │
│  ├── Merchant-facing UI (embedded Shopify iframe)                 │
│  ├── Session token validation (JWT)                               │
│  ├── Billing (Shopify charge API)                                 │
│  └── Routes shop-specific data requests to main worker            │
└──────────────────────────────────────────────────────────────────┘
```

---

## Directory Structure

```
visibility-analytics/
├── config/
│   └── wrangler.toml               # Cloudflare Worker configuration
│
├── migrations/
│   ├── 0001_initial.sql             # Credits, subscriptions, billing events
│   └── 0002_platform_api_usage.sql  # Platform API cost tracking
│
├── src/
│   ├── workers/                     # Cloudflare Worker handlers (31 files)
│   │   ├── index-notification.mjs   # Main router + scheduled handler
│   │   ├── oauth-handler.mjs        # OAuth routes, remember cookie, journey events
│   │   ├── user-cockpit.mjs         # Cockpit rendering, loading interstitial
│   │   ├── session.mjs              # Session/remember cookie functions
│   │   ├── auth-gate-page.mjs       # Welcome-back page, maskEmail
│   │   ├── gsc-fetcher.mjs          # GSC data fetch with AbortController
│   │   ├── loading-page.mjs         # Loading interstitial
│   │   ├── journey-tracker.mjs      # 22 event types tracking
│   │   ├── admin-users-dashboard.mjs # Admin user journey dashboard
│   │   ├── api.mjs                  # REST API router
│   │   ├── api-routes.mjs           # API route handlers
│   │   └── admin-routes.mjs         # Admin endpoints
│   │
│   ├── extractors/                  # Data source connectors (11 files)
│   │   ├── gsc.mjs                  # Google Search Console API
│   │   ├── bing.mjs                 # Bing Webmaster Tools API
│   │   ├── cloudflare.mjs           # Cloudflare GraphQL API
│   │   ├── pagespeed.mjs            # PageSpeed Insights API
│   │   ├── content-analyzer.mjs     # Content & SEO element extraction
│   │   ├── backlinks.mjs            # Backlink analysis
│   │   └── backfill-manager.mjs     # Historical data backfill
│   │
│   ├── consolidation/              # Data processing
│   │   └── consolidator.mjs         # Multi-source data normalization
│   │
│   ├── ai/                         # AI integration (11 files)
│   │   ├── ai-engine-client.mjs     # Multi-provider AI client
│   │   ├── analytics-orchestrator.mjs # Deep analysis pipeline
│   │   ├── recommendation-engine-v2.mjs # Enhanced recommendations
│   │   ├── keyword-intent.mjs       # Intent classification
│   │   ├── predictive-analytics.mjs # Forecasting
│   │   ├── prompt-builder.mjs       # AI prompt construction
│   │   └── feature-flags.mjs        # Feature flag system
│   │
│   ├── analysis/                    # Analysis modules (4 files)
│   │   ├── content-briefs.mjs       # Content brief generation
│   │   ├── keyword-clusters.mjs     # Keyword clustering
│   │   ├── opportunity-scorer.mjs   # Opportunity scoring
│   │   └── trend-detector.mjs       # Trend detection
│   │
│   ├── feedback/                    # Measurement loop (4 files)
│   │   ├── impact-tracker.mjs       # 7/14/28-day impact measurement
│   │   ├── quality-scorer.mjs       # Recommendation quality scoring
│   │   ├── learning-context.mjs     # Learning context management
│   │   └── anomaly-detector.mjs     # Traffic anomaly detection
│   │
│   ├── oauth/                       # OAuth system (10 files)
│   │   ├── oauth-integration.mjs    # Main integration module
│   │   ├── google-oauth-handler.mjs # Google OAuth flow
│   │   ├── token-manager.mjs        # AES-GCM encryption, KV storage
│   │   ├── audit-logger.mjs         # OAuth audit logging
│   │   └── admin-diagnostics.mjs    # OAuth admin diagnostics
│   │
│   ├── notifications/               # Notification system (5 files)
│   │   ├── email-formatter.js       # HTML/text email templates
│   │   ├── email-sender.js          # SendGrid, Brevo, Mailgun, Resend
│   │   ├── whatsapp-sender.js       # Twilio WhatsApp
│   │   ├── slack-sender.js          # Slack webhooks/bots
│   │   └── index.js                 # Notification dispatcher
│   │
│   ├── visualization/cockpit/      # Cockpit SSR UI (30+ files)
│   │   ├── cockpit-renderer.mjs     # Main renderer
│   │   ├── cockpit-html.mjs         # HTML assembly
│   │   ├── cockpit-scripts.mjs      # Client-side JS
│   │   ├── cockpit-styles.mjs       # CSS styles
│   │   ├── components/              # View components (7 files)
│   │   │   ├── pulse-view.mjs       # Pulse tab
│   │   │   ├── action-view.mjs      # Action tab
│   │   │   ├── explore-view.mjs     # Explore tab
│   │   │   ├── ai-view.mjs          # AI tab
│   │   │   ├── card-library.mjs     # Shared reusable card builders
│   │   │   ├── header.mjs           # Tab navigation header
│   │   │   └── modals.mjs           # Modal dialogs
│   │   └── utils/                   # Utility modules (8 files)
│   │
│   ├── config/                      # Configuration
│   │   ├── customer-config.schema.mjs # Multi-tenant config schema
│   │   └── ttl.mjs                  # Named TTL/timeout constants
│   │
│   ├── database/                    # Database layer
│   │   ├── d1-schema.mjs            # D1 SQL + queries
│   │   └── platform-api-tracker.mjs # D1 cost tracking
│   │
│   └── storage/                     # Storage managers
│       ├── history-manager.js       # KV history archive
│       └── contact-manager.js       # Webmaster contacts
│
├── shopify-app/                     # Shopify embedded app worker
│
├── tests/                           # Test suites
│   ├── unit/                        # Unit tests
│   ├── e2e/                         # E2E tests (Playwright)
│   └── helpers/                     # Test helpers
│
├── scripts/                         # Utility scripts
│   ├── run-e2e-orchestrator.mjs     # Single-command E2E pipeline
│   ├── auto-live-check.mjs          # Non-destructive live checks
│   ├── inject-test-user.mjs         # KV/D1 test user injection
│   └── capture-storage-state.mjs    # Playwright auth capture
│
└── docs/                            # Additional documentation
```

### Source Code Summary

| Directory | Files | Purpose |
|-----------|-------|---------|
| workers/ | 31 | Main handlers, routing, API, admin, notifications |
| extractors/ | 11 | GSC, Bing, Cloudflare, PageSpeed, content analysis |
| ai/ | 11 | AI engine client, recommendations, intent, forecasting |
| visualization/ | 30+ | Cockpit renderer, views, cards, utils, modules |
| oauth/ | 10 | OAuth system |
| analysis/ | 4 | Content briefs, clusters, scoring, trends |
| feedback/ | 4 | Impact tracking, quality scoring, learning |
| notifications/ | 5 | Email, WhatsApp, Slack |

---

## Cockpit Dashboard (4 Tabs)

- **Pulse:** Dynamic greeting, 3-number narrative, KPI cards, WoW signals, impact check-ins, ambient progress
- **Action:** Daily mission view (3-item focus), detailed mission cards, content briefs, expandable full list
- **Explore:** Stats bar, traffic trend chart, WoW comparison, health diagnostic, keyword intelligence, intent distribution, device breakdown, indexing, competitors, geographic reach, Core Web Vitals
- **AI:** AI recommendations, content generation, forecasting

### Edge SSR Performance

```
Request → OAuth Session (KV) → Cache Check (KV) →
  Cache Hit:  → Precomputed HTML → Response (< 50ms)
  Cache Miss: → 13+ KV reads → Insight Pipeline → HTML Assembly → Response (200-500ms)
                                                 ↓ (background)
                                        waitUntil → Cache precomputed result
```

| Cache Layer | TTL | Mechanism |
|-------------|-----|-----------|
| Consolidated GSC data | 4 hours | KV |
| Precomputed insights | 4 hours | KV — skips CPU-heavy pipeline |
| AI enrichment | 6 hours | KV |
| HTTP response | 5 min + 10 min stale | Browser Cache-Control |
| CSS/JS assets | Cache-busted | Content hash URLs |

---

## Multi-Site Architecture

The system supports two deployment models:

### Single-Site (Current Default)
Each worker deployment has its own env vars and serves one site. Simple, isolated, secure.

### Multi-Site (KV-Based Configuration)
Store per-site configurations in KV and route by hostname:

```javascript
export default {
  async fetch(request, env, ctx) {
    const hostname = new URL(request.url).hostname;
    const siteConfig = await env.KV_CONFIG.get(`site:${hostname}`, 'json');
    if (!siteConfig) return new Response('Site not configured', { status: 404 });
    return handleRequest(request, { ...env, ...siteConfig });
  },

  async scheduled(event, env, ctx) {
    const sites = await getAllSites(env);
    await Promise.all(sites.map(site => runAnalyticsForSite(site, env)));
  }
}
```

---

## Shopify Integration — Two-Worker Model

### Worker 1: `shopify-app`
- **Purpose:** Merchant-facing UI and API
- **Accessible:** Only from within Shopify Admin iframe
- **Handles:** HTML rendering, JSON API endpoints, Shopify OAuth, billing, onboarding, session token validation

### Worker 2: `visibility-analytics`
- **Purpose:** Data engine and background processing
- **Accessible:** Not directly accessible by merchants
- **Handles:** Product data analysis, GSC + Bing fetch, AI analysis, caching, R2 snapshots, scheduled jobs

### Request Flow

```
1. Merchant clicks app in Shopify Admin
2. Shopify renders iframe → shopify-app worker
3. Worker validates session token (JWT), extracts shop domain
4. Returns HTML app shell with embedded JavaScript
5. JS initializes Shopify App Bridge
6. JS calls /shopify/api/* endpoints with Bearer token
7. shopify-app worker calls visibility-analytics worker (service binding)
8. visibility-analytics reads cache/KV, runs analysis
9. Returns JSON → shopify-app → browser → renders UI
```

### Multi-Tenant Isolation

Each merchant is fully isolated via shop-namespaced KV keys:
```
shop:{domain}:shopify-data
shop:{domain}:analytics-index
subscription:{domain}
```

### Billing Flow

```
Merchant selects plan → POST /shopify/api/billing/subscribe
→ RecurringApplicationCharge via Shopify Admin API
→ Merchant approves charge in Shopify
→ Callback activates charge
→ Feature gates enforced by plan
```

### Storage

| Service | Usage | Worker | Retention |
|---------|-------|--------|-----------|
| KV_SESSIONS | Shop OAuth tokens, sessions | shopify-app | 1 year |
| KV_SHOP_DATA | Product data, health scores | shopify-app | 30 days |
| KV_ANALYTICS | GSC/Bing data, trends | visibility-analytics | 90 days |
| R2_ANALYTICS | Snapshots for history | visibility-analytics | 1 year |

---

## API Endpoints

### Page Routes (HTML)
- `GET /my` — Auth gate or cockpit
- `GET /my/settings` — Settings page
- `GET /my/billing` — Billing page
- `GET /cockpit` — Visibility cockpit dashboard
- `GET /dashboard` — Legacy dashboard

### User API (JSON)
- `GET /api/my/cockpit-data` — Cockpit data (cookie auth)
- `POST /api/actions/*` — Action tracking
- `POST /api/feedback/*` — Feedback loop
- `POST /api/ai/*` — AI engine capabilities
- `GET /api/analytics/*` — Analytics data
- `GET /api/recommendations` — Recommendations

### OAuth
- `GET /api/oauth/google/initiate` — Start OAuth flow
- `GET /api/oauth/google/callback` — Handle callback
- `GET /api/oauth/google/status` — Connection status
- `POST /api/oauth/google/disconnect` — Disconnect

### Admin (Bearer token required)
- `GET /admin/oauth/diagnostics` — OAuth diagnostics
- `GET /admin/users` — User journey dashboard
- `GET /admin/errors` — Error dashboard
- `GET /health` — Health check

### Infrastructure
- `POST /trigger` — Manual analytics trigger

---

## Cloudflare Resources

| Resource | Type | Count |
|----------|------|-------|
| KV Namespaces | Storage | 5 (analytics, cache, notifications, history, errors) |
| D1 Database | SQL | 1 (credits, subscriptions, billing, platform API usage) |
| R2 Bucket | Object Storage | 1 (time-series data) |
| Workers | Compute | 1 (main) + 1 optional (ai-engine service binding) |
| Cron Triggers | Scheduled | 3 (hourly, weekly, monthly) |
| Custom Domain | Routing | 1 |
| Secrets | Auth/Config | 6 required + ~15 optional |

### Cron Schedules

| Schedule | When | Purpose |
|----------|------|---------|
| `0 * * * *` | Every hour | Check tenant daily schedule (timezone-aware) |
| `0 3 * * 7` | Sunday 3 AM UTC | Lifecycle rollups, re-validation |
| `0 4 1 * *` | 1st of month, 4 AM UTC | Deep cleanup, archive old data |
