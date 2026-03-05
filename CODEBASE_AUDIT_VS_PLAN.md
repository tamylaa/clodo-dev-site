# Codebase Audit vs Multi-Phase Product Plan

> **Generated:** June 2025  
> **Scope:** `d:\coding\clodo-dev-site\visibility-analytics` — full codebase audit against the multi-phase product plan  
> **Legend:** ✅ DONE — 🟡 PARTIAL — ❌ NOT STARTED

---

## Executive Summary

| Phase | Done | Partial | Not Started | Completion |
|-------|------|---------|-------------|------------|
| Phase 0: Launch Prerequisites | 1 | 3 | 1 | ~30% |
| Phase 1: Growth Engine | 0 | 2 | 3 | ~15% |
| Phase 2: Platform Depth | 0 | 1 | 4 | ~5% |
| Phase 3: Scale & Content | 0 | 1 | 3 | ~5% |
| Shopify-Specific Items | 0 | 2 | 4 | ~10% |
| **Totals** | **1** | **9** | **15** | **~13%** |

---

## Phase 0: Launch Prerequisites

### 1. Zero-Config Shopify Onboarding
**Status: 🟡 PARTIAL**

**What exists:**
- `shopify-app/src/onboarding/flow.mjs` (122 lines): 5-step state machine (`welcome` → `plan` → `connect-gsc` → `first-extract` → `complete`). Functions: `getOnboardingState()`, `advanceOnboarding()`, `skipOnboardingStep()`, `resetOnboarding()`. State stored in KV.
- `shopify-app/src/onboarding/wizard.mjs` (453 lines): Full server-rendered HTML wizard with Polaris-inspired CSS, progress bar, step dots. Renders inside Shopify admin iframe.
- `shopify-app/src/auth/oauth.mjs`: OAuth handler with comment "Read-only scopes for SEO analysis MVP. Add write_products later for auto-fixes."
- `shopify.app.toml`: App manifest with scopes `read_products,read_content,read_themes`.

**What's missing:**
- **No sitemap auto-pull.** Grep for `sitemap|auto.pull|domain.*extract|Admin API.*sitemap` found zero code — only a mention in `MARKETPLACE_STRATEGY.md`.
- **No auto-domain-extraction** from Shopify Admin API on install (the store's `myshopify.com` domain is available via the Admin API but never fetched/stored for GSC auto-connection).
- **No GSC auto-connection** using the store's domain. The wizard has a `connect-gsc` step but it requires manual user action — no pre-fill or auto-match.

**Key files:**
- `shopify-app/src/onboarding/flow.mjs`
- `shopify-app/src/onboarding/wizard.mjs`
- `shopify-app/src/auth/oauth.mjs`

---

### 2. Weekly Email Summary
**Status: ❌ NOT STARTED**

**Evidence:**
- `shopify-app/src/billing/plans.mjs` line with comment: `weeklyEmail` feature was **explicitly removed** with comment `"not yet built"`.
- `src/notifications/lifecycle-emails.mjs` (680 lines): Contains welcome, day1, day3, day7, trial_expiring, plan_expired, credit_low, milestone, re-engagement templates — but **zero weekly SEO summary email**.
- `src/notifications/user-comms.mjs` (496 lines): Orchestrates lifecycle email delivery. Lifecycle stages: welcome (day 0), day1_insights, day3_tips, day7_recap. **No weekly recurring cadence.**
- `src/workers/scheduled-handler.mjs` (350 lines): Three cron tiers (hourly/weekly/monthly). The weekly cron runs lifecycle email checks but **does not generate or send a weekly SEO digest**.
- `src/analysis/diagnostic-engine.mjs` header comments mention "Weekly email digest" as a future consumer but the module is never called by any email pipeline.
- `PRODUCT_ROADMAP.md` Phase 5, item P5.7: "Scheduled email reports" is listed as **not started** — 3-day effort estimate.

**What's missing:**
- Weekly digest email template
- Weekly KPI/headline aggregation logic
- User frequency preferences (settings UI)
- Cron trigger for weekly sends
- Unsubscribe mechanism

---

### 3. First Improvement Record on Install
**Status: 🟡 PARTIAL**

**What exists:**
- `src/storage/shopify-snapshots.mjs` (249 lines): Daily snapshot capture to R2 with `captureSnapshot()`, `getSnapshot()`, `getLatestSnapshot()`, `getPreviousSnapshot()`, `diffSnapshots()`.
- `src/improvements/template-generator.mjs` (573 lines): Predictive Templates Generator — generates per-page-type checklists from improvement history. Pro plan feature.
- `shopify-app/src/webhooks/handler.mjs` (180 lines): Receives `products/update` webhooks and appends to change log.

**What's missing:**
- **No end-to-end pipeline.** `PRODUCT_ROADMAP.md` states: "Improvement Records | 70% | Logic exists, not wired end-to-end."
- `AUDIT_REPORT.md` confirms: "No Shopify webhook → improvement record pipeline" (HIGH severity).
- No `improvement-records.mjs` module that creates structured records from diffs.
- No `measurePendingRecords()` function in the cron pipeline.
- `PRODUCT_ROADMAP.md` Phase 4 items P4.2 + P4.3 describe this pipeline — both show all checkboxes **unchecked**.

---

### 4. Charge Money (Billing)
**Status: ✅ DONE**

**Two separate billing systems exist (by design — one for Shopify, one for standalone):**

**Shopify App Billing:**
- `shopify-app/src/billing/plans.mjs` (186 lines): Three tiers — Starter $29, Growth $79, Pro $149. 5-day free trial. Full feature flag matrix per tier.
- `shopify-app/src/billing/subscription.mjs` (263 lines): Complete Shopify `RecurringApplicationCharge` API integration — `createSubscription()`, `activateSubscription()`, `verifySubscription()`, `cancelSubscription()`.

**Standalone Billing:**
- `src/billing/pricing-engine.mjs`: Four tiers — Free, Starter $6, Growth $16, Pro $30. Stripe + Razorpay dual gateway.
- `src/workers/pricing-config.mjs` (639 lines): Full pricing with PPP discount factors, exchange rates, 40+ currency support.
- `PRODUCT_ROADMAP.md` Phase 1 (Revenue Activation): Items P1.1–P1.6 all marked ✅ Done. Only P1.7 (live payment test) remains as ops task.

**Key files:**
- `shopify-app/src/billing/plans.mjs`
- `shopify-app/src/billing/subscription.mjs`
- `src/billing/pricing-engine.mjs`
- `src/workers/pricing-config.mjs`

---

### 5. Deploy for Real Shopify Store
**Status: 🟡 PARTIAL**

**What exists:**
- `config/wrangler.toml` (116 lines): Production-configured with real KV namespace IDs, R2 bucket, D1 database, service bindings (`AI_ENGINE` → `ai-engine`, `MARKETING` → `visibility-marketing`), three cron triggers.
- `shopify-app/shopify.app.toml`: App manifest with name, scopes, redirect URLs pointing to `https://shopify-seo.clodo.dev`, GDPR endpoint URLs.
- `deploy/deploy.ps1`: Deployment script.
- `APP_LISTING.md` (192 lines): Complete Shopify App Store listing draft.

**What's missing:**
- `shopify.app.toml` has **empty `client_id`** — app not registered with Shopify Partners.
- No screenshots or demo video for App Store listing.
- No live store test documented.
- The two codebases (main worker + shopify-app) are **not integrated** — confirmed by `PRODUCT_ROADMAP.md`: "Shopify Integration | 50% | Separate codebase, not integrated with main worker."

---

## Phase 1: Growth Engine

### 1. Auto-Generated Shareable Insight Cards (OG Images)
**Status: ❌ NOT STARTED**

No image generation code exists. No OG image rendering. No social card templates. The share system (`src/sharing/`) shares live cockpit links — not static image cards.

---

### 2. "Your Store vs AI" Report (AI Search Visibility)
**Status: ❌ NOT STARTED**

**What exists (adjacent but not this feature):**
- `src/platforms/agent-patterns.mjs` (174 lines): Comprehensive AI agent referrer detection — 34+ AI sources (ChatGPT, Claude, Perplexity, Gemini, etc.) with `isAiAgentSource()` helper. Detects AI-referred traffic from analytics data.
- `src/visualization/cockpit/components/ai-view.mjs` (618 lines): AI Chat tab with conversational SEO assistant, content rewrites, schema generation, AI forecasts. This is an **AI-powered analysis tool**, not an "AI search visibility" tracker.

**What's missing:**
- No tracking of whether the user's content appears in AI search results (ChatGPT answers, Perplexity citations, Google AI Overviews/SGE).
- No "Your store vs AI" comparative report.
- No AI search citation monitoring.
- The agent-patterns module detects AI **referral traffic** (visitors coming FROM AI tools), not AI **search presence** (whether AI tools cite your content).

---

### 3. PLG Share Links with Viral CTA
**Status: 🟡 PARTIAL**

**What exists:**
- `src/sharing/share-cockpit.mjs` (714 lines): Full read-only cockpit for share link recipients at `/s/:token`. Loads owner data, filters by share scopes/roles. Includes CTA banner at bottom for viral signup.
- `src/sharing/share-routes.mjs` (199 lines): CRUD for share links — list, create, revoke, pause. Tier-based limits (Free: 1 share, Pro: 50 shares).
- `src/sharing/share-events.mjs` (188 lines): PLG/PQL event emission to marketing worker via service binding. Full funnel: AWARENESS → ACTIVATION → ENGAGEMENT → INTENT → CONVERSION → LIFECYCLE. PQL score computation.
- `src/sharing/share-management-page.mjs`: Full HTML management UI.
- `src/sharing/share-token-manager.mjs`: CRUD for share tokens in KV.
- 109 tests across 4 test files.

**What's missing:**
- The marketing worker (`visibility-marketing`) that receives PQL events is a **separate codebase not in this repo**. Events are emitted via service binding but the receiving worker's implementation is unknown.
- No evidence of CTA-to-signup conversion tracking completing the loop (the event is emitted but processing is elsewhere).

**Key files:**
- `src/sharing/share-cockpit.mjs`
- `src/sharing/share-routes.mjs`
- `src/sharing/share-events.mjs`
- `src/sharing/share-management-page.mjs`
- `src/sharing/share-token-manager.mjs`

---

### 4. Shopify App Store Listing
**Status: 🟡 PARTIAL**

**What exists:**
- `APP_LISTING.md` (192 lines): Complete listing copy with app name ("SHOPIFI SEO"), tagline, detailed description, feature comparison table, FAQ, pricing details. Ready for text submission.

**What's missing:**
- `shopify.app.toml` has **empty `client_id`** — not registered with Shopify Partners.
- No screenshots.
- No demo video.
- No privacy policy or terms of service URLs finalized.
- `PRODUCT_ROADMAP.md` P4.8 (App store listing assets) shows all checkboxes **unchecked**.

---

### 5. Weekly Email Autonomous Agent
**Status: ❌ NOT STARTED**

Same as Phase 0 item #2. No weekly email of any kind exists. The diagnostic engine (`src/analysis/diagnostic-engine.mjs`) mentions "Weekly email digest" in its header comments as a planned consumer, but no weekly email pipeline code is present.

---

## Phase 2: Platform Depth

### 1. Theme App Extension (Liquid snippet injection)
**Status: ❌ NOT STARTED**

- Grep for `shopify.app.extension|extensions/|theme-app-extension` — **zero matches**.
- File search for `**/extensions/**` — **no files found**.
- No Liquid templates exist anywhere in the codebase.
- No `extensions/` directory in `shopify-app/`.
- `shopify.app.toml` defines no app extensions.
- Schema generation exists in `src/analysis/schema-generator.mjs` (412 lines — Article, FAQPage, HowTo, BreadcrumbList, Review, Product JSON-LD) but generates markup for **copy-paste**, not automatic injection into Shopify themes.

---

### 2. Shopify Flow Connector
**Status: ❌ NOT STARTED**

- Grep for `shopify.flow|flow.*trigger|flow.*action|flow.*connector` — **zero matches** (only OAuth "flow" references).
- No Shopify Flow trigger or action definitions.
- No Flow-compatible webhook payloads.

---

### 3. Improvement Records Engine (Full Pipeline)
**Status: 🟡 PARTIAL**

**What exists (pieces):**
- `src/storage/shopify-snapshots.mjs`: Snapshot capture + diff infrastructure.
- `src/improvements/template-generator.mjs`: Predictive templates from improvement history.
- `shopify-app/src/webhooks/handler.mjs`: Webhook receiver that records changes.
- `src/workers/scheduled-handler.mjs`: Cron pipeline with action impact measurement.

**What's missing (the glue):**
- No `improvement-records.mjs` module creating structured records from diffs.
- No `measurePendingRecords()` in cron.
- No webhook → snapshot → diff → record → measure automated pipeline.
- `PRODUCT_ROADMAP.md` confirms 70% maturity — "Logic exists, not wired end-to-end."
- Phase 4 items P4.2, P4.3, P4.7 describe this pipeline — all **unchecked**.

---

### 4. Outcome-Based Pricing (Pay-Per-Keyword-Position-Gained)
**Status: ❌ NOT STARTED**

- Grep for `outcome.based|pay.per.keyword|keyword.position.gained` found only 1 match: `src/billing/pricing-engine.mjs` line 8 mentions `POSTPAID — Usage-based billing at end of cycle`. This is **usage-based** (pay for API calls/credits consumed), not **outcome-based** (pay for ranking improvements).
- No keyword position tracking tied to billing.
- No "pay only when you rank higher" logic.

---

### 5. MCP Server (AI Tool Integration)
**Status: ❌ NOT STARTED**

- Grep found mentions only in documentation:
  - `IMPLEMENTATION.md`: "No MCP server implementation | HIGH"
- Zero MCP server code exists.
- No `@modelcontextprotocol` dependencies in `package.json`.
- No tool definitions, resource handlers, or MCP transport implementation.

---

## Phase 3: Scale & Content

### 1. Auto-Generated Case Studies
**Status: ❌ NOT STARTED**

No case study generation code, templates, or pipeline exists anywhere in the codebase.

---

### 2. Visibility-Marketing Worker
**Status: 🟡 PARTIAL**

**What exists (in this repo):**
- `config/wrangler.toml`: Service binding `MARKETING = "visibility-marketing"` defined.
- `src/sharing/share-events.mjs`: Full PQL funnel event emission via `env.MARKETING.fetch()` — events for share.created, share.viewed, share.engaged, share.cta_clicked, share.converted, share.revoked.
- `src/workers/scheduled-handler.mjs`: Emits milestone events to marketing worker.

**What's missing:**
- The `visibility-marketing` worker code is a **separate repository/codebase** not present in this workspace.
- Unknown what the marketing worker actually does with the events it receives.
- No marketing automation, drip campaigns, or lead scoring logic in this repo.

---

### 3. Agency Dashboard (Multi-Store View)
**Status: ❌ NOT STARTED**

- `PRODUCT_ROADMAP.md` Phase 2, item P2.5 (Agency cross-site dashboard): All checkboxes **unchecked**. 4-day estimate.
- No `agency-dashboard.mjs` file exists.
- No `/agency` or `/my/sites` route.
- Multi-tenant architecture exists (`src/tenancy/tenant-context.mjs`) but no cross-tenant aggregation UI.

---

### 4. AI-Generated LinkedIn Content Engine
**Status: ❌ NOT STARTED**

- `docs/LINKEDIN_SERIES_ENHANCED.md` (178 lines): A **manually written** 5-part LinkedIn post series about the product journey. This is documentation/content — not a content generation engine.
- No automated LinkedIn content generation from SEO data.
- No social media publishing integration.

---

## Shopify-Specific Items

### 1. Theme App Extension for Structured Data Injection
**Status: ❌ NOT STARTED**

Same as Phase 2 item #1. Schema generation exists in `src/analysis/schema-generator.mjs` (6 schema types: Article, FAQPage, HowTo, BreadcrumbList, Review, Product) but outputs JSON-LD for manual copy-paste. No Shopify theme extension to auto-inject.

---

### 2. Product Data as SEO Context
**Status: 🟡 PARTIAL**

**What exists:**
- `shopify-app/src/api/routes.mjs` (1848 lines): Fetches products via Shopify Admin API, computes `computeHealthScore()` per product, calls `extractTopOpportunities()` using product titles, descriptions, and metafields.
- Test fixtures in `shopify-app/tests/helpers/fixtures.mjs` reference `metafields_global_title_tag` and `metafields_global_description_tag` for reading SEO metafields.
- `shopify-app/src/frontend/app-shell.mjs` (1553 lines): Products tab shows per-product SEO health scores.

**What's missing:**
- No auto-recommendations triggered by new product creation.
- No "new product SEO checklist" auto-generated from product data.
- Product data is used for scoring but not proactively as SEO context for AI recommendations.

---

### 3. New Product Launch Agent Flow
**Status: ❌ NOT STARTED**

- `src/platforms/agent-patterns.mjs` has a comment mentioning "When a new AI product launches" but this refers to adding AI referrer patterns, not a new product SEO agent.
- No product launch workflow, checklist, or agent exists.
- No `products/create` webhook → SEO brief pipeline.

---

### 4. Metafield Writes (Auto-Fix SEO Titles/Descriptions)
**Status: ❌ NOT STARTED**

- `shopify-app/src/auth/oauth.mjs` explicitly states: `"Read-only scopes for SEO analysis MVP. Add write_products later for auto-fixes."`
- Current scopes: `read_products,read_content,read_themes` — no `write_products` or `write_content`.
- Metafields are **read** in test fixtures and product scoring but **never written**.
- No Admin API mutation calls for updating product metafields.

---

### 5. Track Theme Changes → SEO Impact
**Status: 🟡 PARTIAL**

**What exists:**
- `shopify-app/src/webhooks/handler.mjs`: `handleThemeUpdate()` function receives `themes/update` webhooks, records theme name/role changes, and marks data as stale via `appendChangeLog()`.

**What's missing:**
- Theme changes are **logged** but not **analyzed for SEO impact**.
- No correlation between theme changes and ranking/traffic shifts.
- No "theme change → structured data validation" pipeline.
- No before/after comparison of theme SEO elements.

---

### 6. Shopify Analytics Cross-Reference (Revenue Attribution)
**Status: ❌ NOT STARTED**

- No Shopify Analytics API integration.
- No revenue/sales data fetching from Shopify.
- No correlation between organic traffic improvements and conversion/revenue changes.
- No `read_reports` or `read_orders` in the app's requested scopes.

---

## PRODUCT_ROADMAP.md Phase Status Cross-Reference

For completeness, here's the status of the roadmap's own phases as verified in code:

### Roadmap Phase 1 (Revenue Activation): ✅ ~95% DONE
All P1.1–P1.6 confirmed done via code inspection. Only P1.7 (live payment test) is an ops task.

### Roadmap Phase 2 (Agency Sellability): 🟡 ~85% DONE
P2.1–P2.4, P2.6–P2.7 all confirmed done. Only P2.5 (agency dashboard) not started.

### Roadmap Phase 3 (Product Polish): 🟡 ~65% DONE
P3.1–P3.5 confirmed done. P3.6 (PII encryption), P3.7 (API versioning), P3.8 (SLO alerting) not started.

### Roadmap Phase 4 (Shopify Integration): ❌ ~0% DONE
All P4.1–P4.8 checkboxes are unchecked. The two codebases remain separate.

### Roadmap Phase 5 (Feature Expansion): ❌ ~0% DONE
All P5.1–P5.7 not started.

### Roadmap Phase 6 (Scale & Enterprise): ❌ ~0% DONE
All P6.1–P6.8 not started.

---

## Architecture Notes

### Two Separate Workers
| Worker | Entry Point | Purpose |
|--------|-------------|---------|
| Main (`visibility-analytics`) | `src/workers/index-notification.mjs` | Full cockpit, billing, sharing, AI, cron |
| Shopify App (`shopify-seo`) | `shopify-app/src/index.mjs` | Embedded Shopify app, product scoring, onboarding |

These are **not integrated**. They share no runtime state. The Shopify app has its own KV bindings and routes.

### Service Bindings (outbound from main worker)
| Binding | Target | Status |
|---------|--------|--------|
| `AI_ENGINE` | `ai-engine` worker | ✅ Active — used for AI chat, rewrites, forecasts |
| `MARKETING` | `visibility-marketing` worker | 🟡 Events emitted — receiving worker not in this repo |

### Storage Layer
| Type | Bindings | Usage |
|------|----------|-------|
| KV | `KV_ANALYTICS`, `KV_CACHE`, `KV_NOTIFICATIONS`, `KV_HISTORY`, `KV_ERRORS`, `KV_SESSIONS` | Analytics data, caching, notifications, history |
| R2 | `R2_ANALYTICS` | Daily data backups, snapshots |
| D1 | `DB` | Users, billing, affiliates |

### Test Coverage
- 44+ Vitest unit test suites — all passing
- 78 Playwright E2E tests — all passing
- Shopify app has its own test suite — passing
- Total: ~3,429 tests referenced in docs

---

## Recommendations (Priority Order)

1. **Weekly email** (Phase 0 #2) — Highest-impact missing feature. Diagnostic engine already produces the content; needs email template + cron trigger. ~3 days.
2. **Shopify integration unification** (Roadmap Phase 4) — The two-codebase split is the single biggest architectural debt. Without merging, the improvement records pipeline can't work.
3. **Improvement records pipeline** (Phase 0 #3, Phase 2 #3) — Core differentiator. Pieces exist but need wiring. ~3 days after Shopify unification.
4. **Shopify Partners registration** — Empty `client_id` in `shopify.app.toml` blocks any real store testing. Zero-effort to fix.
5. **Theme App Extension** (Phase 2 #1) — Creates "install and forget" structured data injection. ~5 days. Major App Store differentiation.
