# Next Implementation Sprint: Detailed Plan & Task List

> Created: February 19, 2026
> Based on: Deep codebase audit + strategic objectives from docs/strategy/01-08
> Goal: Transform the working prototype into a deployable Shopify SEO product

---

## Executive Summary

After thorough codebase analysis, the current platform has **significant reusable infrastructure** — the data pipeline, action tracking, feedback loop, anomaly detection, and config management are production-quality. The gap is **not capability but connectivity**: nothing talks to Shopify yet, configuration is hardcoded to a single site, and the dashboard is generated via fragile string templates.

This plan prioritizes in order of **unblocking value**:
1. Make the platform configurable (unblocks everything)
2. Add Shopify data integration (unblocks the product)
3. Build improvement records (unblocks the moat)
4. Ship embedded Shopify app (unblocks revenue)

---

## CURRENT STATE (What We Have)

### Reuse Directly (No Changes Needed)
| Module | Why It's Ready |
|--------|----------------|
| `ActionTracker` | Full lifecycle: generated → viewed → acted → completed → impact measured. Progress notes. Auto-expiry. |
| `recommendation-dedup.mjs` | Prevents recommendation spam, escalates ignored items. Production-ready. |
| `feature-flags.mjs` | Already supports per-userId scoping via `isEnabled(flag, userId)`. |
| `feedback/impact-tracker.mjs` | Baseline capture, 7/14/28-day scheduled measurement, attribution records. |
| `feedback/quality-scorer.mjs` | Category effectiveness, priority calibration, learning memory. |
| `feedback/learning-context.mjs` | Bridges feedback into AI prompts with adaptive rules. |
| `feedback/anomaly-detector.mjs` | Position drops, traffic surges, CTR collapses — catches issues immediately. |
| `consolidation/consolidator.mjs` | Multi-source normalization, striking-distance detection, cannibalization alerts. |
| `storage/delta-merger.mjs` | Daily data accumulation pattern — source-agnostic. |
| `analysis/opportunity-scorer.mjs` | Click-potential scoring: positionGap × ctrGap × impressions. |
| `analysis/trend-detector.mjs` | 7/14/28-day slope analysis with alerts. |
| `analysis/keyword-clusters.mjs` | N-gram + shared-page clustering. |

### Reuse With Extension (Moderate Changes)
| Module | What Needs Changing |
|--------|---------------------|
| `config-manager.mjs` | Add Shopify fields: `shopDomain`, `accessToken`, `planTier`, `shopifyStoreId` |
| `content-analyzer.mjs` | Already detects Shopify pages; add product-specific extraction from Shopify API |
| `schema-generator.mjs` | Already generates Product schema; fill from real Shopify product data |
| `notifications/` | Replace env-var contacts with per-store KV config; add Shopify in-app notifications |
| `workers/index-notification.mjs` | Add Shopify OAuth routes, webhook receivers, app proxy routes, HMAC verification |
| `prompt-builder.mjs` | Add Shopify-specific prompt sections (product data, store context) |

### Must Build New
| Component | Complexity | Dependency |
|-----------|-----------|------------|
| Customer config layer (`customer-config.json`) | Medium | Blocks everything |
| Shopify OAuth + session management | Medium | Blocks Shopify integration |
| Shopify Admin API client (products, metafields) | Medium | Blocks data sync |
| Shopify webhook handlers | Low-Medium | Blocks improvement records |
| Improvement records data model + storage | Medium | Core moat feature |
| Content diff engine | Medium | Feeds improvement records |
| Attribution engine (lag-adjusted) | High | Feeds improvement records |
| Pattern clustering for improvement records | Medium | Feeds predictive templates |
| Shopify Billing API integration | Medium | Blocks revenue |
| App Bridge embedded frontend | High | Blocks app store launch |
| Deploy automation script | Low-Medium | Blocks per-customer model |
| KV key namespacing per store | Low | Blocks multi-tenant |

---

## SPRINT 1: Configuration Extraction (Weeks 1-2)
> **Goal:** Every customer-specific value lives in one config. Deploy two instances with different configs.

### 1.1 Create the universal config schema
**File:** `src/config/customer-config.schema.mjs`

```javascript
// The single source of truth for all customer-specific configuration
export const customerConfigSchema = {
  // Identity
  site: {
    id: '',              // unique ID: 'store-xyz'
    domain: '',          // 'example-store.com'
    siteUrl: '',         // GSC property: 'sc-domain:example-store.com'
    name: '',            // Display name
    description: '',     // For AI context
    platform: 'shopify', // 'shopify' | 'webflow' | 'wordpress' | 'custom'
    industry: '',        // 'ecommerce-fashion', 'saas', etc.
  },
  
  // Credentials (resolved at runtime from secrets, not stored in file)
  credentials: {
    gscAuthMethod: 'service_account', // 'service_account' | 'oauth'
    // Actual keys stored as Wrangler secrets, not in config
  },
  
  // Data sources
  dataSources: {
    gsc: true,
    bing: false,
    cloudflare: false,
    pagespeed: true,
  },
  
  // Scoring weights (per-industry customization)
  scoring: {
    positionWeight: 0.30,
    ctrWeight: 0.25,
    impressionsWeight: 0.20,
    trendWeight: 0.15,
    contentQualityWeight: 0.10,
  },
  
  // Features enabled
  features: {
    improvementRecords: true,
    schemaGeneration: true,
    predictiveTemplates: false, // requires 3+ months data
    aiChat: false,
    anomalyAlerts: true,
    weeklyEmail: true,
  },
  
  // Thresholds
  thresholds: {
    minImpressions: 100,
    minClicks: 5,
    ctrThreshold: 0.01,
    positionThreshold: 50,
    anomalyPositionDrop: 5,
    anomalyTrafficSurge: 3.0,
    anomalyCtrCollapse: 0.4,
  },
  
  // Branding
  branding: {
    name: '',        // Dashboard title
    primaryColor: '#4A90D9',
    theme: 'light',  // 'light' | 'dark'
  },
  
  // Notifications
  notifications: {
    email: '',
    frequency: 'weekly', // 'daily' | 'weekly' | 'none'
  },
  
  // Shopify-specific (only when platform = 'shopify')
  shopify: {
    shopDomain: '',     // 'example-store.myshopify.com'
    accessToken: '',    // Shopify Admin API token (stored as secret)
    planTier: 'growth', // 'starter' | 'growth' | 'pro'
    webhooksRegistered: false,
  },
};
```

### Tasks:
- [ ] **1.1.1** Create `src/config/customer-config.schema.mjs` with full schema + validation function
- [ ] **1.1.2** Create `src/config/config-loader.mjs` — `loadConfig(env)` reads from KV, merges with defaults, validates
- [ ] **1.1.3** Create `src/config/config-validator.mjs` — validates config against schema, returns errors
- [ ] **1.1.4** Create `configs/clodo-dev.json` — current site config extracted from hardcoded values
- [ ] **1.1.5** Write tests for config loading, validation, and merge behavior

### 1.2 Extract hardcoded values throughout codebase

**Audit results — every hardcoded reference to extract:**

| File | Hardcoded Value | Replace With |
|------|----------------|--------------|
| `config/wrangler.toml` L52 | `SITE_URL = "sc-domain:clodo.dev"` | Set per-deployment |
| `config/wrangler.toml` L53 | `PAGESPEED_API_KEY = "AIza..."` | Move to secret |
| `config/wrangler.toml` L55 | `AI_ENGINE_URL = "https://ai-engine.wetechfounders..."` | Set per-deployment |
| `config/wrangler.toml` L58-59 | `routes = visibility.clodo.dev` | Set per-deployment |
| `src/extractors/gsc.mjs` ~L36 | `env.SITE_URL \|\| 'sc-domain:clodo.dev'` | `config.site.siteUrl` (no fallback) |
| `src/extractors/gsc-indexing.mjs` | Same clodo.dev fallback | Same fix |
| `src/workers/index-notification.mjs` | Various env lookups | Read from config |
| `src/notifications/index.js` | `parseContactsFromEnv()` | Read from config.notifications |
| `src/ai/analytics-orchestrator.mjs` | `env.SITE_URL` threaded through | `config.site.siteUrl` |

### Tasks:
- [ ] **1.2.1** Remove `'sc-domain:clodo.dev'` fallback from `gsc.mjs` — fail explicitly if no site URL
- [ ] **1.2.2** Remove `'sc-domain:clodo.dev'` fallback from `gsc-indexing.mjs`
- [ ] **1.2.3** Move `PAGESPEED_API_KEY` from wrangler.toml vars to secret
- [ ] **1.2.4** Create `src/config/env-adapter.mjs` — bridges `env` object to config format for backward compatibility
- [ ] **1.2.5** Update `analytics-orchestrator.mjs` to accept config object alongside env
- [ ] **1.2.6** Update `notifications/index.js` to read contacts from config, not env parsing
- [ ] **1.2.7** Update `cockpit-renderer.mjs` to read branding from config
- [ ] **1.2.8** All tests pass after config extraction

### 1.3 Create wrangler template for per-customer deployment

**File:** `deploy/wrangler.template.toml`

### Tasks:
- [ ] **1.3.1** Create `deploy/wrangler.template.toml` with `${VARIABLE}` placeholders
- [ ] **1.3.2** Create `deploy/deploy.ps1` (PowerShell) — takes config JSON, generates wrangler.toml, sets secrets, deploys
- [ ] **1.3.3** Create `deploy/deploy.sh` (Bash) — same for Linux/Mac
- [ ] **1.3.4** Script should: create KV namespaces, create R2 bucket, set secrets, deploy worker
- [ ] **1.3.5** Test: deploy clodo.dev using the new script (should produce identical result)
- [ ] **1.3.6** Test: deploy a second test site using the same script with different config

### 1.4 Namespace storage keys

**Current problem:** R2 paths are flat (`gsc/daily/2026-02-15.json`), KV keys are flat (`latest-consolidated`). Two sites in the same namespace would collide.

**Solution for per-worker deployment model:** Each worker has its own KV + R2 — no namespacing needed. But we still need it for the config key pattern.

**Solution for future multi-tenant:** Prefix all keys with `{siteId}/`.

### Tasks:
- [ ] **1.4.1** Add `siteId` parameter to `DataService` constructor — prefix R2 paths when provided
- [ ] **1.4.2** Add `siteId` parameter to `DataCatalog` — prefix KV keys when provided
- [ ] **1.4.3** Add `siteId` parameter to `HistoryManager` — prefix KV keys when provided
- [ ] **1.4.4** Default behavior (no siteId) = current flat keys (backward compatible)
- [ ] **1.4.5** Wire siteId from config through orchestrator to all storage calls
- [ ] **1.4.6** All existing tests pass (siteId = undefined = old behavior)

---

## SPRINT 2: Shopify Data Integration (Weeks 3-5)
> **Goal:** Pull Shopify store data alongside GSC data. Store product snapshots for change detection.

### 2.1 Shopify Admin API client

**File:** `src/extractors/shopify.mjs`

This module connects to Shopify Admin API and extracts product, collection, page, and blog data for SEO analysis.

### Tasks:
- [ ] **2.1.1** Create `src/extractors/shopify.mjs` with `ShopifyExtractor` class
- [ ] **2.1.2** Implement `extractProducts(shopDomain, accessToken)` — paginated, returns:
  ```
  { id, handle, title, bodyHtml, descriptionWordCount, vendor, productType,
    tags, images[].alt, variants[].price, variants[].sku, 
    seoTitle, seoDescription, publishedAt, updatedAt, url }
  ```
- [ ] **2.1.3** Implement `extractCollections(shopDomain, accessToken)` — returns:
  ```
  { id, handle, title, bodyHtml, descriptionWordCount, productsCount,
    seoTitle, seoDescription, updatedAt, url }
  ```
- [ ] **2.1.4** Implement `extractPages(shopDomain, accessToken)` — static pages
- [ ] **2.1.5** Implement `extractBlogPosts(shopDomain, accessToken)` — blog content
- [ ] **2.1.6** Implement `extractMetafields(shopDomain, accessToken, resourceType, resourceId)` — SEO-relevant metafields
- [ ] **2.1.7** Implement pagination handling (Shopify uses Link header pagination, max 250/page)
- [ ] **2.1.8** Implement rate limit handling (Shopify: 2 requests/second for standard plan, 4/s for Plus)
- [ ] **2.1.9** Write comprehensive tests with mocked Shopify API responses
- [ ] **2.1.10** Error handling: expired token, shop not found, scope insufficient

### 2.2 Shopify content snapshot system

**File:** `src/storage/shopify-snapshots.mjs`

Daily snapshots of all Shopify content, stored in R2 for diffing.

### Tasks:
- [ ] **2.2.1** Create `src/storage/shopify-snapshots.mjs`
- [ ] **2.2.2** Define snapshot schema:
  ```
  R2 key: shopify/snapshots/{YYYY-MM-DD}.json
  Contents: {
    capturedAt: ISO string,
    products: [ { id, handle, title, descriptionWordCount, descriptionHash,
                  seoTitle, seoTitleLength, seoDescription, seoDescriptionLength,
                  imageCount, imagesWithAlt, schemaTypes[], internalLinkCount,
                  price, availability, reviewCount, rating } ],
    collections: [ { id, handle, title, descriptionWordCount, descriptionHash,
                     seoTitle, seoDescription, productsCount } ],
    pages: [ ... ],
    blogPosts: [ ... ],
    summary: { totalProducts, totalCollections, totalPages, totalBlogPosts,
               productsWithSchema, avgDescriptionLength, productsWithSeoTitle }
  }
  ```
- [ ] **2.2.3** Implement `captureSnapshot(shopifyData)` — creates daily snapshot from extracted data
- [ ] **2.2.4** Implement `getSnapshot(date)` — retrieves snapshot for a specific date
- [ ] **2.2.5** Implement `getLatestSnapshot()` — retrieves most recent snapshot
- [ ] **2.2.6** Implement `computeContentHash(text)` — SHA-256 hash for change detection
- [ ] **2.2.7** Write tests for snapshot capture + retrieval

### 2.3 Content diff engine

**File:** `src/analysis/content-differ.mjs`

Compares two snapshots and produces a structured list of changes.

### Tasks:
- [ ] **2.3.1** Create `src/analysis/content-differ.mjs`
- [ ] **2.3.2** Implement `diffSnapshots(previousSnapshot, currentSnapshot)` — returns:
  ```
  {
    changes: [
      {
        entityType: 'product' | 'collection' | 'page' | 'blogPost',
        entityId: '12345',
        entityHandle: 'blue-widget',
        entityUrl: '/products/blue-widget',
        changeType: 'content_update' | 'created' | 'deleted' | 'meta_update' | 'schema_change',
        fields: [
          { field: 'description', before: { wordCount: 45, hash: 'abc' },
            after: { wordCount: 280, hash: 'def' },
            delta: 'Description expanded from 45 to 280 words' },
          { field: 'seoTitle', before: { value: 'Blue Widget', length: 11 },
            after: { value: 'Blue Widget - Premium Handcrafted | Store', length: 42 },
            delta: 'SEO title updated (11 → 42 chars)' },
          { field: 'schema', before: { types: [] },
            after: { types: ['Product'] },
            delta: 'Product schema added' }
        ],
        summary: 'Product "Blue Widget" — description expanded, SEO title updated, schema added'
      }
    ],
    summary: {
      totalChanges: 3,
      byType: { content_update: 2, schema_change: 1 },
      byEntity: { product: 2, collection: 1 }
    }
  }
  ```
- [ ] **2.3.3** Detect: word count changes (>10% or >50 words delta)
- [ ] **2.3.4** Detect: SEO title/description changes (any character change)
- [ ] **2.3.5** Detect: image count changes
- [ ] **2.3.6** Detect: schema type changes (added/removed)
- [ ] **2.3.7** Detect: new products/pages created
- [ ] **2.3.8** Detect: products/pages deleted
- [ ] **2.3.9** Ignore trivial changes (whitespace-only, punctuation-only)
- [ ] **2.3.10** Write tests with realistic before/after product data

### 2.4 Integrate Shopify extraction into orchestrator

### Tasks:
- [ ] **2.4.1** Add `runShopifyExtraction()` step to `analytics-orchestrator.mjs`
- [ ] **2.4.2** Run Shopify extraction in parallel with GSC extraction (both are independent API calls)
- [ ] **2.4.3** After extraction, capture snapshot via `shopify-snapshots.mjs`
- [ ] **2.4.4** After snapshot, run diff against previous day's snapshot
- [ ] **2.4.5** Feed diff results into improvement records engine (Sprint 3)
- [ ] **2.4.6** Store Shopify extraction status in KV (`extraction:last:shopify`)
- [ ] **2.4.7** Handle: Shopify not configured (skip gracefully, don't fail pipeline)
- [ ] **2.4.8** All existing tests still pass

---

## SPRINT 3: Improvement Records Engine (Weeks 5-8)
> **Goal:** Track every content change, correlate with GSC outcomes after attribution window, detect patterns.

### 3.1 Improvement record data model + storage

**File:** `src/improvements/improvement-store.mjs`

### Tasks:
- [ ] **3.1.1** Create `src/improvements/` directory
- [ ] **3.1.2** Create `src/improvements/improvement-store.mjs` with `ImprovementStore` class
- [ ] **3.1.3** Implement `createRecord(change)` — creates an ImprovementRecord from a diff change:
  ```
  R2 key: improvements/records/{id}.json
  KV index: improvements:pending → [list of record IDs awaiting measurement]
  KV index: improvements:by-url:{urlHash} → [record IDs for this URL]
  KV index: improvements:recent → [last 50 record IDs, most recent first]
  ```
- [ ] **3.1.4** Implement `getRecord(id)` — retrieves single record with full details
- [ ] **3.1.5** Implement `listRecords(filters)` — list with filtering (by status, type, date range, URL)
- [ ] **3.1.6** Implement `updateRecordImpact(id, impactData)` — fills impact section after measurement
- [ ] **3.1.7** Implement `getPendingRecords()` — records past their attribution window, ready for measurement
- [ ] **3.1.8** Implement `getRecordsByUrl(url)` — all records affecting a specific URL
- [ ] **3.1.9** Write tests for CRUD operations + index maintenance

### 3.2 Automatic record creation from diffs

**File:** `src/improvements/change-recorder.mjs`

### Tasks:
- [ ] **3.2.1** Create `src/improvements/change-recorder.mjs`
- [ ] **3.2.2** Implement `processChanges(diffResult, storeConfig)`:
  - For each change in the diff, create an ImprovementRecord
  - Set `impact.status = 'pending'`
  - Set `impact.attributionWindowStart = now + 14 days`
  - Set `impact.attributionWindowEnd = now + 28 days`
  - Capture baseline GSC metrics (current position, clicks, CTR for the affected URL)
- [ ] **3.2.3** Implement baseline capture: query `latest-consolidated` KV data for the affected URL's current metrics
- [ ] **3.2.4** Handle: URL not in GSC data yet (new page — baseline = no data)
- [ ] **3.2.5** Handle: multiple changes to same URL on same day (merge into single record with multiple field changes)
- [ ] **3.2.6** Wire into orchestrator: after content diff runs, call `processChanges()`
- [ ] **3.2.7** Write tests with realistic scenarios

### 3.3 Attribution + impact measurement

**File:** `src/improvements/impact-measurer.mjs`

### Tasks:
- [ ] **3.3.1** Create `src/improvements/impact-measurer.mjs`
- [ ] **3.3.2** Implement `measurePendingRecords(consolidatedData)`:
  - Get all records where `now > attributionWindowStart`
  - For each: compare baseline metrics vs current metrics from consolidated GSC data
  - Compute deltas: positionChange, clicksChange, impressionsChange, ctrChange
  - Assign confidence level based on:
    - Data volume (impressions > 100 → higher confidence)
    - Confounders (other changes to same URL in window → lower confidence)
    - Magnitude (position change > 3 → higher confidence)
  - Update record with measured impact
- [ ] **3.3.3** Implement confounder detection:
  - Query `improvements:by-url:{urlHash}` for other records affecting same URL during window
  - If multiple changes in window → shared attribution, confidence = 'medium' or 'low'
- [ ] **3.3.4** Implement `calculateConfidence(record, confounders, dataVolume)`:
  ```
  HIGH:   single change, >100 impressions, >3 position change
  MEDIUM: 2-3 changes, >50 impressions, >2 position change  
  LOW:    4+ changes, <50 impressions, or <2 position change
  INCONCLUSIVE: no GSC data for URL, or metrics unchanged
  ```
- [ ] **3.3.5** Wire into daily orchestrator pipeline: after GSC data fetch, run `measurePendingRecords()`
- [ ] **3.3.6** Write tests with various confidence scenarios

### 3.4 Pattern detection + clustering

**File:** `src/improvements/pattern-detector.mjs`

### Tasks:
- [ ] **3.4.1** Create `src/improvements/pattern-detector.mjs`
- [ ] **3.4.2** Implement `detectPatterns(allRecords)`:
  - Cluster records by: `changeType + entityType + field` (e.g., "content_update + product + description")
  - For each cluster with ≥3 measured records:
    - Calculate average impact (avgPositionChange, avgClicksChange)
    - Determine if pattern is positive, negative, or neutral
    - Generate recommendation text
  - Store patterns in R2: `improvements/patterns/{patternId}.json`
- [ ] **3.4.3** Implement `findApplicableUrls(pattern, currentSnapshot)`:
  - Find URLs that match the pattern's preconditions but haven't been changed
  - E.g., pattern = "description expansion works" → find products with < 100 words
  - Return list of URLs with estimated impact
- [ ] **3.4.4** Implement `generateRecommendations(patterns, snapshot)`:
  - For each positive pattern with applicable URLs, generate a recommendation
  - Prioritize by: estimated impact × number of applicable URLs
  - Feed into existing `ActionTracker` for lifecycle tracking
- [ ] **3.4.5** Wire into weekly orchestrator job
- [ ] **3.4.6** Write tests with mock improvement data

### 3.5 Integration with existing feedback loop

### Tasks:
- [ ] **3.5.1** Bridge improvement records into `feedback/impact-tracker.mjs`:
  - When a record's impact is measured, create a feedback entry
  - This feeds the learning memory and adaptive prompting
- [ ] **3.5.2** Bridge patterns into `feedback/learning-context.mjs`:
  - Add `buildImprovementPatternsSection()` — Section for AI prompts showing what works for this store
- [ ] **3.5.3** Bridge anomaly detection: when anomaly detected → check if any recent improvement record correlates
  - "Position dropped on /products/blue-widget — and description was changed 10 days ago"
- [ ] **3.5.4** Write integration tests

---

## SPRINT 4: Shopify Embedded App (Weeks 7-10)
> **Goal:** Working Shopify app that installs on a store and shows improvement data.

### 4.1 Shopify OAuth + App Setup

**File:** `src/shopify/auth.mjs`

### Tasks:
- [ ] **4.1.1** Create `src/shopify/` directory
- [ ] **4.1.2** Create `src/shopify/auth.mjs` — Shopify OAuth 2.0 flow:
  - `generateInstallUrl(shop, scopes, redirectUri)` → Shopify authorization URL
  - `exchangeCodeForToken(shop, code, apiKey, apiSecret)` → access token
  - `verifyHmac(query, apiSecret)` → HMAC signature verification
  - `verifyWebhookHmac(body, hmacHeader, apiSecret)` → webhook HMAC
- [ ] **4.1.3** Create `src/shopify/session.mjs` — session management:
  - Store sessions in KV: `shopify:session:{shop}` → `{ accessToken, scope, installedAt }`
  - `getSession(shop)` / `createSession(shop, token, scope)` / `deleteSession(shop)`
- [ ] **4.1.4** Create `src/shopify/middleware.mjs`:
  - `verifyShopifyRequest(request, apiSecret)` — validates incoming requests from Shopify
  - `requireAuth(request, env)` — extracts shop from request, validates session
- [ ] **4.1.5** Add routes to worker:
  - `GET /auth/shopify` → redirect to Shopify OAuth
  - `GET /auth/shopify/callback` → exchange code, create session, redirect to app
  - `POST /webhooks/shopify/*` → webhook receiver with HMAC verification
- [ ] **4.1.6** Implement GDPR endpoints (mandatory for Shopify apps):
  - `POST /webhooks/shopify/customers/data_request`
  - `POST /webhooks/shopify/customers/redact`
  - `POST /webhooks/shopify/shop/redact`
- [ ] **4.1.7** Write tests for OAuth flow, HMAC verification, session management
- [ ] **4.1.8** Test: install app on development store, get access token, store session

### 4.2 Shopify webhook registration + handling

**File:** `src/shopify/webhooks.mjs`

### Tasks:
- [ ] **4.2.1** Create `src/shopify/webhooks.mjs`
- [ ] **4.2.2** Implement `registerWebhooks(shop, accessToken, webhookUrl)`:
  ```
  products/create → /webhooks/shopify/products
  products/update → /webhooks/shopify/products
  products/delete → /webhooks/shopify/products
  collections/update → /webhooks/shopify/collections
  themes/update → /webhooks/shopify/themes
  app/uninstalled → /webhooks/shopify/app-uninstalled
  ```
- [ ] **4.2.3** Implement webhook handlers:
  - `handleProductWebhook(topic, payload)` → trigger content snapshot + diff for affected product
  - `handleCollectionWebhook(topic, payload)` → same for collection
  - `handleThemeWebhook(topic, payload)` → flag as site-wide change
  - `handleAppUninstalled(shop)` → clean up session, flag data for potential deletion
- [ ] **4.2.4** Implement webhook verification (HMAC) middleware
- [ ] **4.2.5** On install: register all webhooks
- [ ] **4.2.6** Write tests with realistic Shopify webhook payloads

### 4.3 Embedded app frontend

> **Decision point:** For the MVP, serve a **server-rendered HTML page** embedded via Shopify App Bridge (same pattern as current cockpit). This avoids needing a React build pipeline. Migrate to React/Polaris in Phase 2 if needed.

**File:** `src/visualization/shopify/shopify-app-renderer.mjs`

### Tasks:
- [ ] **4.3.1** Create `src/visualization/shopify/` directory
- [ ] **4.3.2** Create `src/visualization/shopify/shopify-app-renderer.mjs`:
  - Generates complete HTML page with Shopify App Bridge CDN script
  - Includes: app-bridge initialization, navigation, resource picker
  - Embedded within Shopify admin iframe
- [ ] **4.3.3** Implement views:
  - **Dashboard view**: Health score, top opportunities, weekly trend, next action
  - **Improvements view**: Timeline of improvement records with impact indicators
  - **Products view**: All products with SEO scores, sorted by opportunity
  - **Settings view**: GSC connection, notification preferences, plan info
- [ ] **4.3.4** Create `src/visualization/shopify/components/`:
  - `health-score.mjs` — SVG ring with score + trend arrow
  - `opportunity-list.mjs` — prioritized product opportunities
  - `improvement-timeline.mjs` — chronological improvement records
  - `product-seo-card.mjs` — per-product SEO summary
  - `settings-panel.mjs` — GSC connection + preferences
- [ ] **4.3.5** Adapt existing cockpit CSS for Shopify visual style (or use Polaris CSS)
- [ ] **4.3.6** Implement App Bridge navigation (tab switching, toast notifications)
- [ ] **4.3.7** Connect API calls: frontend → worker API endpoints → data
- [ ] **4.3.8** Test: app loads in Shopify admin, shows real data, navigation works

### 4.4 API routes for Shopify app

### Tasks:
- [ ] **4.4.1** Add routes to worker for embedded app:
  ```
  GET  /shopify/app              → embedded app HTML
  GET  /shopify/api/dashboard    → health score, opportunities, trends
  GET  /shopify/api/improvements → improvement records (paginated)
  GET  /shopify/api/products     → product SEO data
  GET  /shopify/api/patterns     → detected improvement patterns
  POST /shopify/api/connect-gsc  → start GSC OAuth flow
  GET  /shopify/api/gsc-callback → complete GSC connection
  GET  /shopify/api/settings     → current settings
  POST /shopify/api/settings     → update settings
  ```
- [ ] **4.4.2** All Shopify API routes verify shop session (middleware)
- [ ] **4.4.3** Implement rate limiting per shop (existing KV rate limiter)
- [ ] **4.4.4** Write API tests

---

## SPRINT 5: Billing + App Store Launch (Weeks 9-12)
> **Goal:** Users can subscribe. App listed on Shopify App Store.

### 5.1 Shopify Billing integration

**File:** `src/shopify/billing.mjs`

### Tasks:
- [ ] **5.1.1** Create `src/shopify/billing.mjs`
- [ ] **5.1.2** Implement `createSubscription(shop, accessToken, plan)`:
  - Uses Shopify `RecurringApplicationCharge` API
  - Plans: Starter ($29), Growth ($79), Pro ($149)
  - 14-day free trial on all plans
  - Returns confirmation URL → redirect shop owner to approve
- [ ] **5.1.3** Implement `verifySubscription(shop, accessToken)`:
  - Check if active subscription exists
  - Return current plan tier + status
- [ ] **5.1.4** Implement plan-based feature gating:
  - Starter: health score, basic opportunities, weekly email
  - Growth: + improvement records, pattern detection, recommendations
  - Pro: + predictive templates, priority support, custom scoring
- [ ] **5.1.5** Implement upgrade/downgrade flow
- [ ] **5.1.6** Handle charge declined / subscription cancelled
- [ ] **5.1.7** Add billing middleware: check plan on every API request, gate features
- [ ] **5.1.8** Write tests for subscription lifecycle

### 5.2 Onboarding flow

### Tasks:
- [ ] **5.2.1** Implement step-by-step onboarding:
  1. Welcome screen (what the app does, 30 seconds)
  2. Connect Google Search Console (OAuth flow)
  3. First data fetch (show progress, then results)
  4. First recommendation (personalized "do this first")
  5. Notification setup (email, frequency)
- [ ] **5.2.2** Onboarding state stored in KV: `shopify:onboarding:{shop}` → `{ step, completedAt }`
- [ ] **5.2.3** First data fetch should complete in < 60 seconds
- [ ] **5.2.4** "First recommendation" should feel immediate and specific, not generic
- [ ] **5.2.5** Test: time from install to first insight < 5 minutes

### 5.3 App Store listing

### Tasks:
- [ ] **5.3.1** Write app listing copy (name, tagline, description, benefits)
- [ ] **5.3.2** Create 6+ screenshots showing: dashboard, improvements timeline, product opportunities, settings
- [ ] **5.3.3** Record 2-3 minute demo video
- [ ] **5.3.4** Write privacy policy (GDPR + CCPA compliant)
- [ ] **5.3.5** Write terms of service
- [ ] **5.3.6** Submit for Shopify app review
- [ ] **5.3.7** Address reviewer feedback (expect 1-2 revision cycles)

---

## SPRINT 6: Predictive Templates + Polish (Weeks 11-14)
> **Goal:** Pre-publish guidance that uses store's own data. Production hardening.

### 6.1 Predictive templates

### Tasks:
- [ ] **6.1.1** Create `src/improvements/template-generator.mjs`
- [ ] **6.1.2** Implement `generateTemplates(patterns, snapshot)`:
  - Analyze all positive patterns
  - Calculate per-field benchmarks from top-performing pages
  - Generate checklist per page type (product, collection, blog post)
- [ ] **6.1.3** Implement pre-publish checklist data endpoint:
  - Input: page type + current content (word count, schema, images)
  - Output: checklist items with met/unmet status + evidence
- [ ] **6.1.4** Build checklist UI component for Shopify embedded app
- [ ] **6.1.5** Templates update weekly (after new measurements)
- [ ] **6.1.6** Require minimum 5 measured improvement records before generating templates (avoid noise from small samples)

### 6.2 Production hardening

### Tasks:
- [ ] **6.2.1** Error monitoring: structured logging with severity levels
- [ ] **6.2.2** Health check endpoint: verify KV, R2, GSC, Shopify API connectivity
- [ ] **6.2.3** Graceful degradation: if GSC fails, show cached data with staleness indicator
- [ ] **6.2.4** Rate limit all external API calls with backoff
- [ ] **6.2.5** Add cost tracking: log API calls per run, estimate monthly cost per store
- [ ] **6.2.6** Data retention: auto-delete improvement records older than 2 years
- [ ] **6.2.7** Security audit: verify all user inputs sanitized, no XSS in rendered HTML
- [ ] **6.2.8** Load test: simulate 50 stores running daily pipelines concurrently

---

## DEPENDENCY GRAPH

```
Sprint 1 (Config)
  ├── 1.1 Config schema ──────────────────────────┐
  ├── 1.2 Extract hardcoded values ───────────────┤
  ├── 1.3 Deploy automation ──────────────────────┤ ──→ Per-customer deployment ready
  └── 1.4 Storage namespacing ────────────────────┘
        │
        ▼
Sprint 2 (Shopify Data)
  ├── 2.1 Shopify API client ─────────────────────┐
  ├── 2.2 Snapshot system ────────────────────────┤
  ├── 2.3 Content diff engine ────────────────────┤ ──→ Shopify data flowing
  └── 2.4 Orchestrator integration ───────────────┘
        │
        ▼
Sprint 3 (Improvement Records)               Sprint 4 (Embedded App)
  ├── 3.1 Data model + storage ─────────┐     ├── 4.1 OAuth + sessions
  ├── 3.2 Auto record creation ─────────┤     ├── 4.2 Webhooks
  ├── 3.3 Impact measurement ───────────┤     ├── 4.3 Frontend
  ├── 3.4 Pattern detection ────────────┤     └── 4.4 API routes
  └── 3.5 Feedback integration ─────────┘           │
        │                                            │
        └──────────────┬─────────────────────────────┘
                       ▼
                Sprint 5 (Billing + Launch)
                  ├── 5.1 Billing
                  ├── 5.2 Onboarding
                  └── 5.3 App Store listing
                       │
                       ▼
                Sprint 6 (Templates + Polish)
                  ├── 6.1 Predictive templates
                  └── 6.2 Production hardening
```

Note: Sprints 3 and 4 can run in parallel — Sprint 3 builds the data engine, Sprint 4 builds the UI. They converge in Sprint 5.

---

## EFFORT ESTIMATES

| Sprint | Tasks | Estimated Hours | Calendar Weeks |
|--------|-------|----------------|----------------|
| 1. Configuration | 23 tasks | 30-40 hrs | 2 weeks |
| 2. Shopify Data | 22 tasks | 40-50 hrs | 2.5 weeks |
| 3. Improvement Records | 18 tasks | 50-60 hrs | 3 weeks |
| 4. Embedded App | 23 tasks | 50-60 hrs | 3 weeks |
| 5. Billing + Launch | 13 tasks | 25-35 hrs | 2 weeks |
| 6. Templates + Polish | 14 tasks | 30-40 hrs | 2 weeks |
| **Total** | **113 tasks** | **225-285 hrs** | **~14 weeks** |

**Reality check:** Add 30% buffer for unknowns → **18-20 weeks** for solo developer.

---

## WHAT TO START TOMORROW

Begin with **Sprint 1, Task 1.1.1**: Create the customer config schema.

This is the foundation. Every subsequent sprint reads from this config. Every deploy script generates from this schema. Every test validates against it.

**First 3 tasks in order:**
1. `src/config/customer-config.schema.mjs` — define the schema
2. `configs/clodo-dev.json` — extract current hardcoded values into it
3. `src/config/config-loader.mjs` — build the loader that reads from KV with fallback to file

Once those work: remove the first hardcoded `'sc-domain:clodo.dev'` fallback. If tests still pass, you're on track.

---

## SUCCESS CRITERIA

| Milestone | Criteria | Target Date |
|-----------|----------|-------------|
| Config extraction complete | Deploy clodo.dev using deploy script; tests pass | Week 2 |
| Shopify data flowing | Daily Shopify product snapshots stored in R2 for a test store | Week 5 |
| First improvement record | Content change detected + baseline captured automatically | Week 8 |
| App installed on real store | Shopify store owner can see their dashboard | Week 10 |
| First impact measured | 14-day attribution window completes; impact displayed | Week 12 |
| First paying customer | Someone subscribes through Shopify billing | Week 14 |
| App store listed | Public Shopify App Store listing approved | Week 16 |
