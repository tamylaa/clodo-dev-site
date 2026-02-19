# Productization Master Todo

> Created: February 19, 2026
> Branch: `product`
> Source: Strategy docs 01-09, codebase audit, strategic discussions
> Rule: **Nothing ships unless it moves toward a paying Shopify store owner.**

---

## How to Read This

Each workstream has:
- **WHY** — what it unblocks
- **WHAT** — concrete files/modules to create or change
- **HOW** — implementation approach with reuse notes from existing codebase
- **DONE WHEN** — acceptance criteria

Priority: 🔴 Blocks everything | 🟡 Blocks MVP | 🟢 Post-MVP

---

## WORKSTREAM 1: Customer Configuration Layer 🔴
> **WHY:** Every hardcoded value (`sc-domain:clodo.dev`, scoring weights, API keys, branding) must become config-driven. Without this, you can't deploy for a second customer. Everything downstream reads from this.

### 1.1 Create the universal config schema
- [ ] Create `src/config/customer-config.schema.mjs`
  - Single object defining every configurable value: site identity, credentials method, data sources, scoring weights, feature flags, thresholds, branding, notifications, Shopify fields
  - Export `customerConfigSchema` (defaults) + `validateConfig(config)` function
  - **Reuse:** Pattern from existing `src/ai/config-manager.mjs` which already stores per-site config in KV under `config:{siteId}`
  - **HOW:** Define the schema object with sensible defaults. Validation function checks required fields (`site.id`, `site.domain`, `site.siteUrl`) and type-checks optional ones. Return `{ valid: boolean, errors: string[] }`

### 1.2 Build config loader
- [ ] Create `src/config/config-loader.mjs`
  - `loadConfig(env)` — reads config from KV (`config:{siteId}`), merges with schema defaults, validates
  - Falls back to env vars for backward compatibility (existing clodo.dev deployment keeps working)
  - **Reuse:** `config-manager.mjs` already has `getConfig(siteId)` — extend it, don't duplicate
  - **HOW:** KV lookup → merge with defaults → validate → return frozen config object. Cache in memory for duration of request.

### 1.3 Extract hardcoded values
- [ ] Remove `'sc-domain:clodo.dev'` fallback from `src/extractors/gsc.mjs` (~L36)
- [ ] Remove `'sc-domain:clodo.dev'` fallback from `src/extractors/gsc-indexing.mjs`
- [ ] Move `PAGESPEED_API_KEY` from `config/wrangler.toml` vars to Wrangler secrets
- [ ] Create `src/config/env-adapter.mjs` — bridges legacy `env` object to new config format (backward compat)
- [ ] Update `analytics-orchestrator.mjs` to accept config object alongside env
- [ ] Update `notifications/index.js` to read contacts from config, not `parseContactsFromEnv()`
- [ ] Update `cockpit-renderer.mjs` to read branding from config
- [ ] **DONE WHEN:** All 1,653 tests pass after extraction. Deploy clodo.dev using new config path — identical behavior.

### 1.4 Create deployment template
- [ ] Create `deploy/wrangler.template.toml` with `${VARIABLE}` placeholders
- [ ] Create `deploy/deploy.ps1` — takes config JSON → generates wrangler.toml → sets secrets → deploys Worker + R2 + KV
- [ ] Test: deploy clodo.dev using the script (identical result)
- [ ] Test: deploy a second test site with different config
- [ ] **DONE WHEN:** Fresh instance deployable from zero in < 5 minutes with one command.

### 1.5 Namespace storage keys
- [ ] Add `siteId` param to `DataService` constructor — prefix R2 paths when provided
- [ ] Add `siteId` param to `DataCatalog` — prefix KV keys when provided
- [ ] Add `siteId` param to `HistoryManager` — prefix KV keys when provided
- [ ] Default behavior (no siteId) = current flat keys (backward compatible)
- [ ] **DONE WHEN:** Two sites can run in same KV/R2 without key collisions. Existing clodo.dev unaffected.

---

## WORKSTREAM 2: Shopify Data Integration 🟡
> **WHY:** The product IS a Shopify app. Without Shopify data flowing, there's no product. This workstream connects to Shopify Admin API, pulls product/collection/page data, and creates daily snapshots for change detection.

### 2.1 Shopify Admin API client
- [ ] Create `src/extractors/shopify.mjs` with `ShopifyExtractor` class
  - `extractProducts(shopDomain, accessToken)` — paginated, returns: id, handle, title, bodyHtml, descriptionWordCount, tags, images[].alt, seoTitle, seoDescription, publishedAt, updatedAt, url
  - `extractCollections(shopDomain, accessToken)` — title, description, products count, SEO fields
  - `extractPages(shopDomain, accessToken)` — static pages
  - `extractBlogPosts(shopDomain, accessToken)` — blog content
  - `extractMetafields(shopDomain, accessToken, resourceType, resourceId)` — custom SEO fields
  - **HOW:** Standard REST calls to `https://{shop}.myshopify.com/admin/api/2024-10/products.json` etc. Shopify uses Link header pagination (max 250/page). Rate limit: 2 req/sec standard, 4/s Plus.
  - **Reuse:** `content-analyzer.mjs` already detects Shopify pages via `cdn.shopify.com` / `shopify-section` signals — extend rather than duplicate detection logic
- [ ] Handle: expired token, shop not found, scope insufficient, rate limits with exponential backoff
- [ ] Comprehensive tests with mocked Shopify API responses
- [ ] **DONE WHEN:** Given a Shopify store domain + access token, extracts all products/collections/pages into a structured object.

### 2.2 Content snapshot system
- [ ] Create `src/storage/shopify-snapshots.mjs`
  - `captureSnapshot(shopifyData)` — stores daily snapshot in R2: `shopify/snapshots/{YYYY-MM-DD}.json`
  - `getSnapshot(date)` / `getLatestSnapshot()` — retrieval
  - `computeContentHash(text)` — SHA-256 for change detection
  - Snapshot includes: per-product summary (word count, description hash, SEO title length, image count, schema types, internal links), plus aggregate stats
  - **Reuse:** Follows exact pattern of existing `storage/delta-merger.mjs` (daily data accumulation, source-agnostic)
- [ ] **DONE WHEN:** Daily Shopify snapshots stored in R2, retrievable by date.

### 2.3 Content diff engine
- [ ] Create `src/analysis/content-differ.mjs`
  - `diffSnapshots(previous, current)` — compares two snapshots, returns structured change list
  - Detects: word count changes (>10% or >50 words), SEO title/description changes, image count changes, schema type changes, new/deleted products/pages
  - Ignores: whitespace-only, punctuation-only changes
  - Returns: `{ changes: [...], summary: { totalChanges, byType, byEntity } }`
  - **HOW:** Iterate products by ID. For each, compare hash. If hash differs, compare individual fields. Generate human-readable delta strings.
- [ ] **DONE WHEN:** Given two snapshots with known differences, correctly identifies and describes all changes.

### 2.4 Wire into orchestrator
- [ ] Add `runShopifyExtraction()` step to `analytics-orchestrator.mjs` (run in parallel with GSC extraction)
- [ ] After extraction → capture snapshot → diff against previous day → feed diffs to improvement records (WS3)
- [ ] Handle: Shopify not configured (skip gracefully)
- [ ] **DONE WHEN:** Daily pipeline extracts Shopify data alongside GSC. Tests pass.

---

## WORKSTREAM 3: Improvement Records Engine 🟡
> **WHY:** This is THE moat. "What you changed, what happened, what to do next." No major tool does this. If we nail this, everything else is secondary. This is why someone keeps the app open.

### 3.1 Data model + storage
- [ ] Create `src/improvements/improvement-store.mjs` with `ImprovementStore` class
  - `createRecord(change)` — creates ImprovementRecord from a diff change
  - `getRecord(id)` / `listRecords(filters)` / `updateRecordImpact(id, impactData)`
  - `getPendingRecords()` — records past attribution window, ready for measurement
  - `getRecordsByUrl(url)` — all records affecting a specific URL
  - Storage: R2 (`improvements/records/{id}.json`), KV indexes (`improvements:pending`, `improvements:by-url:{hash}`, `improvements:recent`)
  - **Reuse:** `ActionTracker` already tracks recommendation lifecycle (generated → viewed → acted → completed → impact measured). Improvement records follow the same lifecycle pattern. Use ActionTracker's proven storage patterns.
  - **Reuse:** `feedback/impact-tracker.mjs` already captures baselines and measures 7/14/28-day impact. Extend, don't rebuild.

### 3.2 Automatic record creation from diffs
- [ ] Create `src/improvements/change-recorder.mjs`
  - `processChanges(diffResult, storeConfig)` — for each change in diff, create ImprovementRecord
  - Set `impact.status = 'pending'`, set attribution window (now + 14d to now + 28d)
  - Capture baseline GSC metrics for the affected URL from `latest-consolidated` KV data
  - Handle: URL not in GSC data yet (new page), multiple changes to same URL on same day (merge)
- [ ] Wire into orchestrator: after content diff runs, call `processChanges()`
- [ ] **DONE WHEN:** Product description updated → improvement record created automatically within 1 minute (webhook) or 24 hours (daily diff).

### 3.3 Attribution + impact measurement
- [ ] Create `src/improvements/impact-measurer.mjs`
  - `measurePendingRecords(consolidatedData)` — for records past attribution window, compare baseline vs current GSC metrics
  - Compute: positionChange, clicksChange, impressionsChange, ctrChange
  - Confidence levels: HIGH (single change, >100 impressions, >3 position change), MEDIUM (2-3 changes, >50 impressions), LOW (4+ changes, <50 impressions), INCONCLUSIVE (no data)
  - Confounder detection: query other records for same URL during window → shared attribution
  - **Reuse:** `feedback/quality-scorer.mjs` already does category effectiveness tracking and confidence scoring. Same math, different input.
- [ ] Wire into daily pipeline: after GSC data fetch, run `measurePendingRecords()`
- [ ] **DONE WHEN:** After 14+ days, measured impact appears on improvement record with confidence level.

### 3.4 Pattern detection + clustering
- [ ] Create `src/improvements/pattern-detector.mjs`
  - `detectPatterns(allRecords)` — cluster records by `changeType + entityType + field`
  - For clusters ≥3 measured records: calculate avg impact, determine positive/negative/neutral, generate recommendation text
  - `findApplicableUrls(pattern, currentSnapshot)` — find URLs matching pattern preconditions that haven't been changed yet
  - `generateRecommendations(patterns, snapshot)` — prioritized recommendations fed into existing `ActionTracker`
  - **Reuse:** `analysis/keyword-clusters.mjs` has n-gram clustering. Same concept, different entities.
- [ ] Wire into weekly orchestrator job
- [ ] **DONE WHEN:** 3+ similar changes with measured impact → pattern automatically detected → "Apply to similar" recommendations generated.

### 3.5 Feed back into AI
- [ ] Bridge improvement records into `feedback/impact-tracker.mjs` (measured impact → feedback entry → learning memory)
- [ ] Bridge patterns into `feedback/learning-context.mjs` — add `buildImprovementPatternsSection()` for AI prompts
- [ ] Bridge anomaly detection: when anomaly detected → check if recent improvement record correlates
- [ ] **DONE WHEN:** AI recommendations reference what actually worked: "Description expansion gained +16 positions on Blue Widget. Red Widget has same profile — expand it."

---

## WORKSTREAM 4: Shopify Embedded App 🟡
> **WHY:** The delivery mechanism. If the data doesn't appear inside Shopify admin where store owners already work, they won't use it. App Bridge embeds our Worker-rendered HTML in Shopify admin.

### 4.1 Shopify OAuth + sessions
- [ ] Create `src/shopify/auth.mjs` — OAuth 2.0 flow:
  - `generateInstallUrl(shop, scopes, redirectUri)`, `exchangeCodeForToken(shop, code, apiKey, apiSecret)`, `verifyHmac(query, apiSecret)`, `verifyWebhookHmac(body, hmacHeader, apiSecret)`
- [ ] Create `src/shopify/session.mjs` — KV-backed session management:
  - Store: `shopify:session:{shop}` → `{ accessToken, scope, installedAt }`
- [ ] Create `src/shopify/middleware.mjs`:
  - `verifyShopifyRequest(request, apiSecret)`, `requireAuth(request, env)`
- [ ] Add routes to worker:
  - `GET /auth/shopify` → redirect to Shopify OAuth
  - `GET /auth/shopify/callback` → exchange code, create session, redirect to app
  - `POST /webhooks/shopify/*` → webhook receiver with HMAC verification
- [ ] GDPR endpoints (mandatory):
  - `POST /webhooks/shopify/customers/data_request`
  - `POST /webhooks/shopify/customers/redact`
  - `POST /webhooks/shopify/shop/redact`
- [ ] **DONE WHEN:** App installs on dev store, gets access token, session persists.

### 4.2 Webhook registration + handling
- [ ] Create `src/shopify/webhooks.mjs`
  - Register: `products/create|update|delete`, `collections/update`, `themes/update`, `app/uninstalled`
  - Handlers trigger content snapshot + diff for affected entity
  - `handleAppUninstalled(shop)` → clean up session, flag data
- [ ] **DONE WHEN:** Update a product in Shopify admin → webhook fires → improvement record created.

### 4.3 Embedded app frontend
- [ ] Create `src/visualization/shopify/shopify-app-renderer.mjs`
  - **Decision:** Server-rendered HTML with App Bridge CDN (same pattern as current cockpit). No React build pipeline for MVP. Migrate to React/Polaris later if needed.
  - Views: Dashboard (health score, top opportunities, weekly trend, next action), Improvements (timeline), Products (SEO scores, sorted by opportunity), Settings (GSC connection, notifications, plan)
  - **Reuse:** Cockpit rendering architecture: `src/visualization/cockpit/` already does server-rendered HTML with embedded JS. Same pattern, different layout. Adapt `cockpit-renderer.mjs` → `shopify-app-renderer.mjs`.
- [ ] Create `src/visualization/shopify/components/`:
  - `health-score.mjs` — SVG ring with score + trend
  - `opportunity-list.mjs` — prioritized product opportunities
  - `improvement-timeline.mjs` — chronological improvement records
  - `product-seo-card.mjs` — per-product SEO summary
  - `settings-panel.mjs` — GSC connection + preferences
- [ ] Implement App Bridge navigation (tab switching, toast notifications)
- [ ] **DONE WHEN:** App loads in Shopify admin, shows real GSC data + improvement records, navigation works.

### 4.4 API routes for embedded app
- [ ] Add routes to worker:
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
- [ ] All routes verify shop session via middleware
- [ ] Rate limiting per shop (reuse existing KV rate limiter)
- [ ] **DONE WHEN:** Frontend loads data from API. All endpoints return correct data. Unauthorized requests rejected.

---

## WORKSTREAM 5: Billing + App Store Launch 🟡
> **WHY:** No billing = no revenue. No app store listing = no distribution. This is where prototype becomes product.

### 5.1 Shopify Billing integration
- [ ] Create `src/shopify/billing.mjs`
  - `createSubscription(shop, accessToken, plan)` — uses `RecurringApplicationCharge` API
  - Plans: Starter ($29/mo), Growth ($79/mo), Pro ($149/mo). 14-day free trial on all.
  - `verifySubscription(shop, accessToken)` — check active subscription, return tier + status
  - Plan-based feature gating: Starter = health + basic ops + weekly email; Growth = + improvement records + patterns + recommendations; Pro = + predictive templates + priority support + custom scoring
  - Upgrade/downgrade flow. Handle charge declined / cancelled.
  - Billing middleware: check plan on every API request, gate features.
- [ ] **DONE WHEN:** Full billing cycle works end-to-end on dev store.

### 5.2 Onboarding flow
- [ ] Implement 5-step flow:
  1. Welcome screen (what the app does, 30 seconds)
  2. Connect Google Search Console (OAuth flow)
  3. First data fetch (show progress indicator, then results)
  4. First recommendation (personalized, specific — not generic)
  5. Notification setup (email, frequency)
- [ ] State stored in KV: `shopify:onboarding:{shop}` → `{ step, completedAt }`
- [ ] **DONE WHEN:** Time from install to first insight < 5 minutes.

### 5.3 App Store listing
- [ ] Write app listing copy (name, tagline, description, benefits)
- [ ] Create 6+ screenshots: dashboard, improvements timeline, product opportunities, settings
- [ ] Record 2-3 minute demo video
- [ ] Privacy policy (GDPR + CCPA), Terms of Service
- [ ] Submit for Shopify review (expect 1-2 revision cycles)
- [ ] **DONE WHEN:** App publicly listed on Shopify App Store.

---

## WORKSTREAM 6: Predictive Templates + Polish 🟢
> **WHY:** The "second moat." Once you have enough improvement data, you can tell store owners what to do BEFORE they publish, based on what actually worked in THEIR store. This is the daily habit feature.

### 6.1 Predictive templates
- [ ] Create `src/improvements/template-generator.mjs`
  - `generateTemplates(patterns, snapshot)` — calculate per-field benchmarks from top-performing pages, generate checklist per page type
  - Pre-publish checklist endpoint: input = page type + current content → output = checklist with met/unmet + evidence
  - Require minimum 5 measured improvement records before generating (avoid noise from small samples)
  - Templates update weekly after new measurements
- [ ] Build checklist UI component for embedded app
- [ ] **DONE WHEN:** Creating a new product → checklist appears: "Your best products have 300+ word descriptions, 5+ images, Product schema. You have 2/3."

### 6.2 Production hardening
- [ ] Structured logging with severity levels
- [ ] Health check endpoint: verify KV, R2, GSC, Shopify API connectivity
- [ ] Graceful degradation: if GSC fails, show cached data with staleness indicator
- [ ] Rate limit all external API calls with backoff
- [ ] Cost tracking: log API calls per run, estimate monthly cost per store
- [ ] Data retention: auto-delete records older than 2 years
- [ ] Security audit: sanitize all inputs, no XSS in rendered HTML
- [ ] Load test: 50 stores running daily pipelines concurrently
- [ ] **DONE WHEN:** System runs unattended for 7 days with zero errors on test stores.

---

## WORKSTREAM 7: Cockpit JS Refactoring 🟢 (Parallel Track)
> **WHY:** The current code-as-string-in-template-literal architecture creates escape bugs (we just fixed two). For the Shopify app we're building new frontend components — use this as the opportunity to establish the right pattern.

- [ ] Audit all remaining template string escape issues in `src/visualization/cockpit/modules/`
- [ ] Document every interpolation that creates escape bugs
- [ ] For Shopify frontend: serve JS as static files from R2, not string-generated
- [ ] Incrementally migrate cockpit modules to same pattern (if time permits)
- [ ] **DONE WHEN:** Shopify frontend uses proper JS files. No acorn parse errors possible.

---

## EXECUTION SEQUENCE

```
Week 1-2:   WS1 (Config Layer)        ← Foundation, unblocks everything
Week 3-5:   WS2 (Shopify Data)        ← Product data flowing
Week 5-8:   WS3 (Improvement Records) ← The moat, parallel ↓
Week 7-10:  WS4 (Embedded App)        ← The UI, parallel ↑
Week 9-12:  WS5 (Billing + Launch)    ← Revenue
Week 11-14: WS6 (Templates + Polish)  ← Second moat
Week 1-14:  WS7 (Cockpit Refactor)    ← Background, as needed
```

**Reality check:** ~225-285 hours of work, 14 weeks ideal, 18-20 weeks with buffer for a solo developer.

---

## CRITICAL REUSE MAP

These existing modules are production-ready and should NOT be rebuilt:

| Existing Module | Reuse In | How |
|----------------|----------|-----|
| `ActionTracker` | WS3 Improvement Records | Same lifecycle pattern: generated → acted → measured |
| `impact-tracker.mjs` | WS3 Impact Measurement | Baseline capture + delayed measurement — exact same concept |
| `quality-scorer.mjs` | WS3 Confidence Scoring | Category effectiveness math reusable |
| `learning-context.mjs` | WS3 AI Integration | Add improvement patterns section |
| `anomaly-detector.mjs` | WS3 Correlation | Connect anomalies to improvement records |
| `consolidator.mjs` | WS2 Data Integration | Multi-source normalization — add Shopify as source |
| `delta-merger.mjs` | WS2 Snapshots | Daily accumulation pattern — source-agnostic |
| `opportunity-scorer.mjs` | WS4 Dashboard | Click-potential scoring — works as-is |
| `trend-detector.mjs` | WS4 Dashboard | 7/14/28-day slopes — works as-is |
| `keyword-clusters.mjs` | WS3 Pattern Detection | Clustering concept — adapt for improvement records |
| `config-manager.mjs` | WS1 Config Layer | Already has `getConfig(siteId)` — extend it |
| `feature-flags.mjs` | WS5 Plan Gating | Already supports per-userId scoping |
| `recommendation-dedup.mjs` | WS3 Recommendations | Prevent recommendation spam — works as-is |
| `content-analyzer.mjs` | WS2 Detection | Already detects Shopify pages — extend |
| `cockpit-renderer.mjs` | WS4 Frontend | Same server-rendered HTML pattern — adapt |

---

## WHAT TO STOP BUILDING

These features are frozen until post-launch:
- AI Chat interface (commodity, no differentiation)
- Competitive analysis (can't out-data Ahrefs/Semrush)
- Bing integration expansion (<5% traffic share)
- Standalone schema generation (only valuable when tied to improvement tracking)
- Export/share features (nice-to-have, not core)

---

## SUCCESS MILESTONES

| # | Milestone | Criteria | Target |
|---|-----------|----------|--------|
| 1 | Config extraction complete | Deploy clodo.dev via script; tests pass | Week 2 |
| 2 | Shopify data flowing | Daily product snapshots in R2 for test store | Week 5 |
| 3 | First improvement record | Content change detected + baseline captured auto | Week 8 |
| 4 | App on real store | Store owner sees their dashboard in Shopify admin | Week 10 |
| 5 | First impact measured | 14-day attribution completes; impact displayed | Week 12 |
| 6 | First paying customer | Someone subscribes via Shopify billing | Week 14 |
| 7 | App Store listed | Public listing approved | Week 16 |

**The ONE metric that matters: 1 Shopify store owner opening this app 3x/week by day 90.**

---

## START TOMORROW

**Task 1.1:** Create `src/config/customer-config.schema.mjs`

This is the foundation. Every subsequent workstream reads from this config. Every deploy script generates from this schema. Every test validates against it.

First 3 tasks in order:
1. `src/config/customer-config.schema.mjs` — define the schema
2. `configs/clodo-dev.json` — extract current hardcoded values into it  
3. `src/config/config-loader.mjs` — build the loader that reads from KV with fallback to file

Once those work: remove the first hardcoded `'sc-domain:clodo.dev'` fallback. If tests still pass, you're on track.
