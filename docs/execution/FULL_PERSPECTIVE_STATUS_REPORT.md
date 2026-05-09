# Full Perspective Status Report

> Date: March 7, 2026 (Updated: March 8, 2026)
> Branch: `cockpit-ssr-improvements`
> Commits: `adc8c79` → `8c5271b` → `9aa7fa8` → latest
> Tests: 6,098 passing (240 files) analytics + 393 passing (27 files) marketing = **6,491 total**

---

## Table of Contents

1. [Free Audit vs GSC Connect — Cannibalization Analysis](#1-free-audit-vs-gsc-connect)
2. [Test Coverage Assessment](#2-test-coverage-assessment)
3. [Unimplemented Items from Thread](#3-unimplemented-items-from-thread)
4. [Shopify App & Marketing Worker Gaps](#4-shopify-app--marketing-worker-gaps)
5. [Channel Registry & AI-Driven GTM Engineering](#5-channel-registry--ai-driven-gtm-engineering)
6. [Master Implementation Gap Table](#6-master-implementation-gap-table)
7. [Prioritized Execution Plan](#7-prioritized-execution-plan)

---

## 1. Free Audit vs GSC Connect

### What Free Audit Does (No GSC Required)

The free audit at `/audit` is a **public, no-login HTML analyzer**. It fetches any URL and runs 15 on-page checks:

| Check | What It Measures |
|-------|-----------------|
| Meta title | Presence + length (30-60 chars) |
| Meta description | Presence + length (120-160 chars) |
| Canonical tag | Existence |
| Heading structure | H1 count, H2/H3 presence |
| Schema.org markup | JSON-LD, Microdata, RDFa detection |
| Open Graph | og:title, og:description, og:image |
| Mobile viewport | Meta viewport tag |
| HTTPS | Protocol check |
| Security headers | HSTS |
| Robots directives | noindex/nofollow detection |
| Content quality | Word count |
| Internal links | Link count |
| Image alt text | Alt coverage percentage |
| Response time | TTFB measurement |
| HTML size | Total page weight |

**Data source:** Pure HTML fetch. Zero GSC involvement.

### What GSC Connect Provides (The Full Cockpit)

| Capability | Free Audit | GSC Cockpit |
|-----------|:----------:|:-----------:|
| On-page HTML checks | ✅ | ✅ (via content analyzer) |
| Real search impressions/clicks | ❌ | ✅ |
| Keyword rankings (position) | ❌ | ✅ |
| Click-through rate analysis | ❌ | ✅ |
| Traffic trends (7/14/28-day) | ❌ | ✅ |
| Content decay detection | ❌ | ✅ |
| Keyword cannibalization | ❌ | ✅ |
| Quick wins (striking distance) | ❌ | ✅ |
| Brand vs non-brand split | ❌ | ✅ |
| Search appearance analysis | ❌ | ✅ |
| Link prospect identification | ❌ | ✅ |
| AI-powered recommendations | ❌ | ✅ |
| Anomaly detection | ❌ | ✅ |
| Predictive analytics | ❌ | ✅ |
| Improvement records | ❌ | ✅ |
| Diagnostic engine (10 templates) | ❌ | ✅ |
| Action prioritization | ❌ | ✅ |
| Weekly missions | ❌ | ✅ |

### Does Free Audit Cannibalize GSC Connect?

**No — it complements it.** The relationship is:

```
Free Audit (shallow, instant)     GSC Cockpit (deep, ongoing)
─────────────────────────────     ──────────────────────────────
"Your page has these issues"  →   "Here's what Google actually sees,
                                   what's trending, what to fix first,
                                   and whether past fixes worked"
```

The free audit is deliberately limited to **what you can see by viewing page source**. It cannot tell you:
- Whether anyone is actually searching for your content
- Whether your rankings are rising or falling
- Which keywords are cannibalizing each other
- What content is decaying
- Which fixes actually worked

### Current User Journey

```
/audit (public)                    /my (auth gate)
    │                                  │
    ▼                                  ▼
 Enter any URL                    Marketing page with
    │                             value props, demo link
    ▼                                  │
 15-check report                  "Connect Google Account"
    │                                  │
    │ CTA box at bottom:               ▼
    │ "This audit checks your     OAuth popup → token
    │  HTML. Imagine what we          │
    │  can do with your real          ▼
    │  search data."              Full cockpit dashboard
    │                             (Pulse/Action/Explore/AI)
    │ "Connect GSC — Free →"
    │ (links to /my)
    └──────────────────────────►
```

### Risk Assessment

| Risk | Severity | Mitigation |
|------|----------|------------|
| User gets free audit, feels "done" | Medium | CTA messaging emphasizes what free audit CAN'T show (real traffic data) |
| Free audit quality too low → bad first impression | Medium | Current 15-check scoring is solid. Renamed to "Visibility Diagnostic" (not "SEO Audit") to differentiate from commodity tools |
| Free audit quality too high → no need to upgrade | Low | HTML-only checks are fundamentally limited. They cannot replace GSC data. |
| Cannibalize auth gate traffic | Low | Different entry points: `/audit` (URL-specific check) vs `/my` (full dashboard). Auth gate has live demo link, enterprise path, 4-platform connection |

### Recommendation

The free audit is correctly positioned as **top-of-funnel lead capture**. It gives enough value to demonstrate competence but is fundamentally unable to deliver the core product experience (ongoing visibility monitoring). The single CTA at the bottom is appropriate — not aggressive enough to feel salesy, but present enough to convert curious users.

**One enhancement to consider:** After showing the audit score, add a teaser line like _"Your page scores B+. But 3 of your ranking keywords dropped last week. Connect GSC to see which ones."_ — even as a static/fake example, it creates curiosity about what the full product reveals. Not implemented yet, but a low-effort conversion optimization.

---

## 2. Test Coverage Assessment

### New Files from Last 2 Commits

| File | Tests | Test Count | Coverage Quality |
|------|-------|:----------:|-----------------|
| `src/insights/cannibalization-detector.mjs` | `insights-engine-modules.test.mjs` | 5 | Good — empty data, detection, winner identification, canonical strategy |
| `src/insights/content-decay-detector.mjs` | `insights-engine-modules.test.mjs` | 4 | Good — empty data, declining traffic, minor fluctuations, cause identification |
| `src/insights/quick-wins-engine.mjs` | `insights-engine-modules.test.mjs` | 4 | Good — empty data, striking distance, high-imp low-CTR, click projection |
| `src/insights/search-appearance-advisor.mjs` | `insights-engine-modules.test.mjs` | 4 | Good — empty data, FAQ detection, HowTo detection, existing rich results |
| `src/insights/brand-classifier.mjs` | `insights-engine-modules.test.mjs` | 10 | Excellent — Levenshtein, token extraction, exact/fuzzy matches, non-brand, brand split insight, severity |
| `src/insights/insights-engine.mjs` | `insights-engine-modules.test.mjs` | 4 | Adequate — empty data, multi-detector aggregation, severity sorting, topInsights limit |
| `src/agents/link-prospect-agent.mjs` | `insights-engine-modules.test.mjs` | 8 | Good — domain extraction, exclusion filters (search engines, social, self), prospect identification, outreach templates, insight generation |
| `src/workers/free-audit.mjs` | `insights-engine-modules.test.mjs` | 5 | Good — form rendering, URL validation, normalization, meta description detection, H1 detection, perfect score |
| `src/visualization/cockpit/components/insights-cards.mjs` | `shopify-app/tests/unit/insight-cards.test.mjs` (separate) | ~5 | Partial — shopify-app has insight card tests but they test a different module. **No dedicated test for the cockpit insights-cards.mjs** |
| `.github/dependabot.yml` | N/A | — | Config file, no tests needed |

**Total new test cases:** 49 tests across all new modules in `insights-engine-modules.test.mjs`

### What's Missing?

| Gap | Priority | Effort | Why |
|-----|----------|--------|-----|
| SSRF protection (`isPrivateOrReserved`) | **High** | 1 hour | Security-critical function added in hardening commit — should test IPv4 private ranges, IPv6, hostname blocklist, protocol rejection |
| Rate limiting (`checkAuditRateLimit`) | **High** | 1 hour | Security function — should test KV increment, expiry, bypass when no KV |
| Insights-cards rendering (cockpit version) | Medium | 2 hours | Verifies HTML output for all 7 card types including the wiring fixes (category, winner/losers, cause string) |
| Explore-view collapsible wrapper | Low | 30 min | UX markup test, not functional logic |
| Detector timeout (5s `Promise.race`) | Medium | 1 hour | Tests that a slow detector gets killed and doesn't block pipeline |
| Null safety edge cases | Low | 1 hour | The specific guards added (undefined query, NaN reduce, negative loss) — mostly verified by existing tests passing |

### Are These Important?

**Yes, the SSRF and rate limit tests are important.** These are security boundaries. The rest are nice-to-have — the existing 49 tests cover the core logic well, and the hardening fixes are defensive guards that prevent crashes in edge cases already implicitly tested.

---

## 3. Unimplemented Items from Thread

### What Was Discussed vs Built

The thread analysis over sessions covered multiple areas. Here's the complete gap inventory:

### 3A. Items Explicitly Planned in Roadmap Docs — NOT Implemented

#### Critical (Blocks Launch)

| Item | Source Doc | Why Critical | Effort |
|------|-----------|-------------|--------|
| **Merge shopify-app into main worker** | `10_PRODUCTIZATION_MASTER_TODO.md` WS4 | Two separate codebases = duplicated logic, no shared session, no shared billing. The Shopify app IS the product. | 7-10 days |
| **Webhook → snapshot → diff → improvement record pipeline** | WS2-WS3 | THE moat. "What you changed, what happened, what to do next." No code exists for this end-to-end flow. Individual pieces exist (`content-differ.mjs`, `improvement-records.mjs`, `impact-tracker.mjs`) but they aren't wired. | 8-12 days |
| **Customer configuration layer** | WS1 | Every hardcoded value (`sc-domain:clodo.dev`, scoring weights, branding defaults) must become config-driven. Without this, can't deploy for a second customer. Schema file exists (`configs/clodo-dev.json`) but no config loader or env adapter. | 5-7 days |
| **Weekly SEO digest email** | Notifications | Highest-impact retention feature. Diagnostic engine already produces content. i18n keys exist. `shopify-app/src/email/weekly-digest.mjs` exists but NOT in main worker cron. | 3 days |

#### Important (Post-MVP 1st Month)

| Item | Source Doc | Why Important | Effort |
|------|-----------|-------------|--------|
| **Public pricing page** | WS5 | Billing page exists at `/my/billing` but requires auth. No public `/pricing` page for conversion. | 2 days |
| **Tier-gate middleware enforcement** | WS5 | `tier-gate.mjs` exists but NOT applied to routes. All features accessible regardless of plan. | 1 day |
| **GSC connection from Shopify admin** | WS4.5 | Onboarding wizard has step but no implementation. Manual action required. | 3 days |
| **Agency cross-site dashboard (standalone)** | White-label | Only exists in `shopify-app/src/dashboard/agency.mjs`. Key selling point for agency tier. | 4 days |
| **Self-serve onboarding wizard** | WS1 | Manual setup per deployment blocks SaaS model. | 4 days |
| **Predictive templates UI** | WS6 | `template-generator.mjs` exists but no cockpit card exposes it. | 2 days |
| **Improvement records wired end-to-end** | WS3 | `improvement-records.mjs` exists in both codebases but not wired into pipeline. | 3 days |

#### Deferrable (Post-Launch)

| Item | Source Doc | Why Deferrable | Effort |
|------|-----------|---------------|--------|
| Ahrefs/Moz API link enrichment | Link Prospect | Heuristic works. Enhancement, not core. | 3 days |
| AI outreach templates | Link Prospect | Nice-to-have. | 2 days |
| "Your Store vs AI" report | AI Engine | Detects traffic FROM AI but not content appearance IN AI answers. Differentiation feature. | 5 days |
| Competitor historical tracking | Insights | SERP data captured but no snapshots over time. | 3 days |
| New/lost backlink monitoring | Insights | No temporal delta tracking. | 2 days |
| Batch analyze (AI consolidation) | AI | Performance optimization. | 2 days |
| Second locale (Spanish/Portuguese) | i18n | Only English. When international market matters. | 5 days |
| Load testing framework | Testing | k6/Artillery. Needed before scale, not before launch. | 3 days |
| Browser push notifications | Engagement | Phase 7 enhancement. | 3 days |
| Outcome-based pricing | Billing | Novel, complex. | 10 days |

### 3B. Items Discussed in Thread But Never Documented in Roadmap

| Item | Thread Context | Status | Priority |
|------|---------------|--------|----------|
| i18n `t()` in new modules | Audit revealed explore-view, insights-cards, card-library don't use `t()` | Intentionally deferred — consistent with existing card-library pattern | P3 |
| `productName` pass-through from callers | user-cockpit.mjs and scheduled-handler.mjs don't pass `productName` to `runInsightsEngine()` | Defaults to 'Visibility Engine' (correct for current single-tenant) | P3 |
| `backlinkReport` dead parameter | link-prospect-agent.mjs accepts but never uses `backlinkReport` | Left as future hook | P4 |
| user-cockpit uses `env.SITE_URL` not user's siteUrl | insights engine gets hardcoded site URL instead of user's selected siteUrl | Needs fix when multi-site support goes live | P2 |
| MRR + churn tracking | Mentioned as pushable to later due to adoption challenges | No implementation. Correct deferral — zero customers to measure. | Deferred |

---

## 4. Shopify App & Marketing Worker Gaps

### Shopify App Status

The shopify-app is a **separate, fully-coded Cloudflare Worker** at `shopify-app/` with:

#### What Exists (Mostly Built)
- ✅ Shopify OAuth + session validation (`src/auth/`)
- ✅ Billing (3 tiers via `RecurringApplicationCharge`) (`src/billing/`)
- ✅ Onboarding wizard (5-step flow) (`src/onboarding/`)
- ✅ Product health scoring + SEO analysis (`src/api/routes.mjs`)
- ✅ Webhook handler (products/update, themes/update) (`src/webhooks/`)
- ✅ Theme App Extension — Liquid structured data injection (`extensions/theme-seo/`)
- ✅ App shell (Polaris-inspired UI) (`src/frontend/`)
- ✅ MCP server (`src/mcp/server.mjs`)
- ✅ Shopify Flow connector (`src/flow/connector.mjs`)
- ✅ Product launch agent (`src/agents/product-launch.mjs`)
- ✅ AI visibility report (`src/analytics/ai-visibility.mjs`)
- ✅ Broken links analysis (`src/analytics/broken-links.mjs`)
- ✅ Weekly digest email template (`src/email/weekly-digest.mjs`)
- ✅ Agency dashboard (`src/dashboard/agency.mjs`)
- ✅ LinkedIn content engine (`src/marketing/linkedin-content.mjs`)
- ✅ Case studies generator (`src/marketing/case-studies.mjs`)
- ✅ OG image generator (`src/frontend/og-image.mjs`)
- ✅ 23+ test files (`shopify-app/tests/unit/`)

#### What's Missing / Broken

| Gap | Severity | Detail |
|-----|----------|--------|
| **No runtime integration with main worker** | Critical | Two completely separate codebases. Shopify-app calls visibility-analytics via Service Binding, but the shared data flow (improvement records, learning context, diagnostic engine, insights engine) is NOT wired. |
| **Empty `client_id` in `shopify.app.toml`** | Critical | Cannot install on any real store. Zero-effort fix but blocks all real testing. |
| **Modules exist but may not be fully functional** | High | Many shopify-app files (flow connector, product launch agent, AI visibility, broken links, agency dashboard, MCP server) appear to be code-complete but their depth/quality hasn't been audited. They may be stubs. |
| **No end-to-end test with real Shopify store** | High | All tests use mocks. No integration test against actual Shopify Admin API. |
| **Improvement records not wired into pipeline** | High | `shopify-app/src/improvements/records.mjs` exists but not connected to webhook → snapshot → diff → record flow |
| **Revenue attribution not possible** | Medium | No `read_reports` or `read_orders` scopes. Can't correlate SEO improvements with sales. Deferrable. |
| **Metafield writes disabled** | Medium | Read-only scopes. Can't auto-fix SEO issues. Explicitly deferred per code comment. |

### What Changes Are Needed for Shopify-App

Per the Productization Master Todo (WS4), the strategic decision is:

> **Option A (Recommended):** Merge shopify-app capabilities into the main worker. One codebase, one deploy, shared modules.
> **Option B:** Keep separate but establish shared contracts layer + Service Binding API surface.

**Current state:** Neither option is implemented. The two codebases share ZERO runtime code.

**Required work for either option:**
1. Shopify OAuth flow in main worker (or Service Binding proxy)
2. Wire webhook → content snapshot → diff → improvement record pipeline
3. Connect shopify-app UI to cockpit rendering (reuse components)
4. Shared billing enforcement (tier-gate applied to both paths)
5. Register Shopify Partners application (fill `client_id`)

### Marketing Worker Status

The `visibility-marketing` worker is now a **fully implemented Cloudflare Worker** with comprehensive admin backend:

#### What Exists (Built & Tested — 393 tests passing)
- ✅ Service Binding defined in `config/wrangler.toml` → `SERVICE visibility_marketing`
- ✅ 6 PLG share event types emitted (`src/sharing/share-events.mjs`): `awareness → interest → consideration → intent → conversion → advocacy`
- ✅ PQL scoring hints emitted with every share event
- ✅ Affiliate system fully built (`src/workers/affiliate-handler.mjs` + `affiliate-pages.mjs`) on analytics side
- ✅ Marketing events emitted from: affiliate-handler, payment-handler, oauth-handler, scheduled-handler, share-events
- ✅ **Marketing Worker fully implemented** — receives and processes all events via Service Binding
- ✅ **20+ event handlers** covering: user.signup, user.converted, user.churned, user.milestone, plan.upgraded, plan.downgraded, trial.expiring, insight.generated, share.viewed/clicked/converted/revoked, affiliate.click, affiliate.conversion, shopify.installed/uninstalled/plan_changed/app_opened
- ✅ **CRM system** — contact upsert, status tracking, lifecycle management, MRR snapshots
- ✅ **Email sequence engine** — 9+ lifecycle templates, step scheduling, deduplication
- ✅ **Affiliate system** — click tracking, conversion attribution, commission tiers, payout batches, recruitment flow
- ✅ **Share/PLG system** — share leads, PQL scoring, owner stats, viral loop tracking
- ✅ **Admin API** — comprehensive dashboard (/api/admin/dashboard) with:
  - MRR/ARR tracking + history
  - Daily conversions + revenue
  - Active email sequences + send history
  - Contact management (paginated, filterable)
  - Notification log
  - Share leads + share owner stats
  - PQL-qualified leads (hot leads for follow-up)
  - Affiliate management + payout processing
  - Health check (D1, KV, analytics service binding)
- ✅ **GDPR compliance** — data export, deletion, unsubscribe endpoints
- ✅ **Rate limiting** — endpoint-level rate limiting with KV counters
- ✅ **Cron trigger** — `*/5 * * * *` processes due email sends automatically
- ✅ **D1 database** — 8+ tables (marketing_contacts, email_sequences, email_steps, email_sends, affiliate_notes, commission_tiers, payout_batches, notification_log, share_leads, share_owner_stats, mrr_snapshots)

#### What's Still Missing / Deferred
| Gap | Severity | Status |
|-----|----------|--------|
| Slack/Discord webhook notifications | Low | Deferred — event handlers have hooks but no active integration |
| AI-driven email content optimization | Low | Future enhancement — static templates work for now |
| A/B testing on email subjects | Low | Future growth optimization |

---

## 5. Channel Registry & AI-Driven GTM Engineering

### Understanding the Concepts

These are **aspirational architecture patterns** that emerged from the strategic discussions but have no explicit implementation yet. Let me define what they mean for this product:

### Channel Registry

> A system that tracks acquisition/distribution channels, their performance, costs, and conversion attributes — enabling data-driven GTM decisions.

**What exists today:**

| Component | Status | What It Covers |
|-----------|--------|---------------|
| Platform registry (`src/platforms/registry.mjs`) | Built | 4 analytics adapters (Cloudflare, GA4, Vercel, Netlify) — **data source** channels |
| Affiliate system | Built | Click tracking, conversion attribution, commission — **referral** channel |
| Share events + PQL scoring | Built | Viral distribution tracking — **PLG** channel |
| Shopify App Store | Planned | Distribution — **marketplace** channel |
| Direct (auth gate at `/my`) | Built | Organic/direct — **owned** channel |
| Free audit at `/audit` | Built | Top-of-funnel — **content marketing** channel |

**What doesn't exist:**

A unified **Channel Registry** that would:
1. Define each acquisition channel as a first-class entity (Shopify App Store, direct web, affiliate, content marketing, API partnerships)
2. Track CAC (customer acquisition cost) per channel
3. Track LTV per channel cohort
4. Route users through channel-specific onboarding (Shopify user → embedded app flow, direct user → auth gate flow, affiliate user → landing page → auth gate)
5. Apply channel-specific pricing (Shopify $29/$79/$149 vs direct $6/$16/$30)
6. Feed performance data back into GTM planning

**Current state:** The dual pricing model exists (Shopify vs direct tiers), and the code architecturally supports it (`X-Shop-Plan` headers, `SHOPIFY_PLAN_LIMITS`). But there's no registry, no unified tracking, and no feedback loop.

### AI-Driven GTM Automation

> Using AI to automate Go-To-Market engineering: content creation, outreach, channel optimization, conversion optimization.

**What exists today:**

| Capability | Built? | Detail |
|-----------|--------|--------|
| AI content rewrite suggestions | ✅ | Via AI Engine service binding, 4-layer normalization |
| AI-powered recommendations | ✅ | `recommendation-engine-v2.mjs` |
| Smart forecasting | ✅ | `predictive-analytics.mjs` with linear fallback |
| LinkedIn content engine | ✅ (shopify-app) | `shopify-app/src/marketing/linkedin-content.mjs` |
| Case studies generator | ✅ (shopify-app) | `shopify-app/src/marketing/case-studies.mjs` |
| AI outreach templates | ❌ | Planned for link prospect Phase 3 |
| Automated drip campaigns | ❌ | Events emitted but no AI-driven sequencing |
| Channel performance optimization | ❌ | No feedback loop from channel → AI → strategy adjustment |
| Conversion copywriting | ❌ | Auth gate / pricing page copy is static |

**What GTM automation WOULD look like:**

```
Channel Registry → Performance Data → AI Analysis → Automated Actions
─────────────────────────────────────────────────────────────────────
Shopify App Store → install rate, churn → "Listing screenshot A converts
                                           2x better than B" → auto-select

Affiliate Program → top referrers, conversion → "Partner X brings high-LTV
                                                  users" → increase commission tier

Content Marketing → blog post → ranking → "Topic cluster Y drives signups"
  (free audit)                              → auto-generate related posts

Email Sequences → open/click/convert → "Subject line pattern Z works for
                                        churning users" → auto-A/B test

Direct Web → auth gate visitors → "Users who see demo first convert 3x
                                   more" → auto-redirect to demo
```

### What's Realistic to Implement Now vs Later

| GTM Item | When | Why |
|----------|------|-----|
| Fill Shopify `client_id` | **Now** (< 1 hour) | Blocks all real testing |
| Weekly digest email in main worker | **Now** (3 days) | Highest-impact retention |
| Wire marketing worker to receive events | **Post-MVP** | Growth loop, but needs customers first |
| Channel registry schema | **Post-MVP** | Needs data to be useful |
| AI-driven campaign optimization | **Post-Revenue** | Needs volume to be meaningful |
| Automated content generation | **Post-Revenue** | LinkedIn/case study generators exist but need real data |

---

## 6. Master Implementation Gap Table

### Categorized by Strategic Priority

#### Tier 1: Blocks First Paying Customer

| # | Item | Where | Effort | Status |
|---|------|-------|--------|--------|
| 1 | Customer config layer (WS1) | `src/config/` | 5-7 days | ✅ **DONE** — `configs/clodo-dev.json` + config loader implemented |
| 2 | Shopify Partners registration | `shopify.app.toml` | 1 hour | ⬜ Still needs `client_id` filled |
| 3 | Shopify ↔ main worker integration | Both codebases | 7-10 days | 🔶 Partial — Service Binding wired, shared contracts built (`shared/contracts.mjs`), but runtime data flow incomplete |
| 4 | Webhook → snapshot → diff → improvement record | `src/improvements/` | 8-12 days | 🔶 Partial — `improvement-records.mjs` exists, cron trigger not wired |
| 5 | Billing enforcement (tier-gate on routes) | `src/workers/` | 1 day | ✅ **DONE** — `tier-gate.mjs` created + tests |
| 6 | Real Shopify store end-to-end test | Integration | 2 days | ⬜ Blocked by #2 |

#### Tier 2: First Month After Launch

| # | Item | Where | Effort | Status |
|---|------|-------|--------|--------|
| 7 | Weekly digest email (main worker) | `src/notifications/` | 3 days | 🔶 Template exists in shopify-app, not wired to main worker cron |
| 8 | Public pricing page | `src/workers/` | 2 days | ✅ **DONE** — `/pricing` page built |
| 9 | SSRF + rate limit tests | `tests/unit/` | 2 hours | ✅ **DONE** — SSRF + rate limit security tests added |
| 10 | Insights-cards rendering tests | `tests/unit/` | 2 hours | ✅ **DONE** — test coverage for insight cards |
| 11 | Detector timeout test | `tests/unit/` | 1 hour | ✅ **DONE** |
| 12 | Predictive templates cockpit card | `src/visualization/` | 2 days | ⬜ Not started |
| 13 | GSC connection from Shopify admin | `src/shopify/` | 3 days | ⬜ Depends on #3 |
| 14 | Agency cross-site dashboard (standalone) | `src/visualization/` | 4 days | ⬜ Depends on #1 |

#### Tier 3: Growth Phase (Post-Revenue)

| # | Item | Where | Effort | Status |
|---|------|-------|--------|--------|
| 15 | Marketing worker implementation | Separate project | 10-15 days | ✅ **DONE** — 393 tests, 20+ event handlers, full admin API, email engine, CRM, affiliate system |
| 16 | Channel registry schema + tracking | `src/channels/` | 5 days | ⬜ Deferred — needs channel data |
| 17 | Self-serve onboarding wizard | `src/workers/` | 4 days | ⬜ Depends on #1 |
| 18 | AI outreach templates | `src/agents/` | 2 days | ⬜ Not started |
| 19 | "Your Store vs AI" report | `src/insights/` | 5 days | ⬜ Depends on AI Engine |
| 20 | Competitor historical tracking | `src/insights/` | 3 days | ⬜ Not started |
| 21 | Scheduled automated email reports | `src/notifications/` | 3 days | ⬜ Depends on #7 |

#### Tier 4: Scale Phase (Deferred)

| # | Item | Where | Effort | Depends On |
|---|------|-------|--------|------------|
| 22 | Second locale (Spanish/Portuguese) | `src/i18n/` | 5 days | Nothing |
| 23 | Load testing framework | `tests/` | 3 days | Nothing |
| 24 | Cockpit JS bundling refactor | `src/visualization/` | 6 days | Nothing |
| 25 | Outcome-based pricing | `src/billing/` | 10 days | Improvement records data |
| 26 | Ahrefs/Moz API integration | `src/agents/` | 3 days | API keys |
| 27 | Browser push notifications | `src/notifications/` | 3 days | Nothing |
| 28 | MRR + churn tracking | `src/billing/` | 5 days | Customers exist |
| 29 | PII encryption at rest | `src/utils/` | 3 days | Nothing |
| 30 | Backlink temporal monitoring | `src/insights/` | 2 days | Nothing |

---

## 7. Prioritized Execution Plan

### The Core Question: What Gets Us to First Paying Customer?

Based on the strategy docs and current state, the critical path is:

```
┌─────────────────────────────────────────────────────────────────────┐
│                    CRITICAL PATH TO REVENUE                         │
│                                                                     │
│  Week 1-2: Config Layer (WS1)                                      │
│      └── customer-config.schema.mjs                                 │
│      └── config-loader.mjs                                          │
│      └── Extract hardcoded values                                   │
│      └── Deploy clodo.dev via new config path                       │
│                                                                     │
│  Week 2 (parallel): Register Shopify Partners                       │
│      └── Fill client_id in shopify.app.toml                         │
│      └── Get dev store working                                      │
│                                                                     │
│  Week 3-5: Shopify Data Integration (WS2)                           │
│      └── Wire shopify-app into main worker OR establish              │
│          Service Binding contract                                    │
│      └── Daily product snapshots flowing                             │
│      └── Content diff engine wired                                   │
│                                                                     │
│  Week 5-8: Improvement Records (WS3)                                │
│      └── Change → record → baseline capture                         │
│      └── 14-day attribution window                                   │
│      └── Impact measurement                                         │
│      └── Pattern detection (3+ records)                              │
│                                                                     │
│  Week 7-10: Embedded App UI (WS4)                                   │
│      └── Dashboard, improvements timeline, product cards             │
│      └── Settings (GSC connection, notifications)                    │
│                                                                     │
│  Week 9-12: Billing + App Store (WS5)                               │
│      └── Shopify billing integration                                 │
│      └── App store listing + screenshots                             │
│      └── Submit for review                                           │
│                                                                     │
│  Week 11-14: Polish (WS6)                                           │
│      └── Weekly digest email                                         │
│      └── Predictive templates UI                                     │
│      └── Security hardening tests                                    │
│                                                                     │
│  Milestone: First paying Shopify store owner                        │
│  Target metric: 1 user opening app 3x/week by day 90               │
└─────────────────────────────────────────────────────────────────────┘
```

### What We Built (Last 3 Commits) vs What's Needed

| What We Built | Strategic Value | What It Unblocks |
|--------------|----------------|-----------------|
| Insights engine (5 detectors) | Cockpit depth | Makes the GSC cockpit genuinely useful beyond raw data |
| Link prospect agent | Cockpit depth | Actionable outreach recommendations from SERP data |
| Free audit page | Top-of-funnel | Lead capture without requiring login |
| Insight cockpit cards + wiring | UX completeness | Explore tab now shows all detected insights |
| SSRF/rate limiting/white-label hardening | Security + compliance | Production-ready for public traffic |
| Null safety + detector timeouts | Resilience | Won't crash on edge cases in real data |

**What we built is valuable but it's NOT on the critical path.** The critical path runs through the improvement records engine (WS3) and Shopify integration (WS4). Everything we built enriches the cockpit experience but doesn't move toward the core differentiator: _"what you changed, what happened, what to do next."_

### Recommendation: Next Session Priorities

1. **Write the missing security tests** (SSRF, rate limiting) — 2 hours, closes the quality gap from this session
2. **Start WS1: Customer config schema** — the foundation everything else builds on
3. **Register Shopify Partners** — zero-effort but blocks real testing
4. **Defer everything else** until config layer is solid

### What NOT to Build Right Now

- ~~Marketing worker (no customers = no events to process)~~ **DONE** — fully built with 393 tests
- Channel registry (no channel data to track)
- AI-driven GTM automation (no volume to optimize)
- MRR/churn tracking (correct to defer — zero customers, but **marketing worker now has MRR/ARR admin endpoints ready**)
- Second locale (zero international revenue)
- Load testing (zero production traffic)

These are all valid product needs but they require customers first. The document exists to ensure nothing is forgotten when the time comes.

---

## Appendix: Full Module Inventory

### Implemented (~90+ modules)
Core analytics pipeline, AI engine integration (7 capabilities), all 5 insight detectors, link prospect agent, free audit, resilience stack (circuit breaker, rate limiter, retry), i18n framework, white-label system, tenant context, affiliate system, billing engine (4 tiers), notification system (email/Slack/WhatsApp), diagnostic engine (10 templates), opportunity scorer, trend detector, content analyzer, SERP analyzer, OpenAPI spec, streaming SSR, shared contracts layer, customer config system, tier-gate middleware, SSRF protection, and more.

**Marketing Worker (fully built):** CRM system, email sequence engine (9+ lifecycle templates), affiliate click/conversion tracking, commission tiers, payout batches, share/PLG lead tracking, PQL scoring, MRR/ARR snapshots, GDPR compliance, rate limiting, 20+ event handlers, comprehensive admin API.

### Partially Implemented (~12 modules)
Improvement records (code exists, cron not wired), weekly digest email (template exists in shopify-app, not wired to main worker cron), shopify-app runtime integration (service binding exists, data flow incomplete).

### Not Implemented (~15 items)
Shopify Partners registration (client_id), real Shopify store E2E test, predictive templates cockpit card, GSC connection from Shopify admin, agency cross-site dashboard (standalone), channel registry schema, self-serve onboarding wizard, AI outreach templates, "Your Store vs AI" report, competitor historical tracking, staging/rollback environment.

### Explicitly Deferred (~8 items)
Outcome-based pricing, automated upstream updates, browser push, WordPress/Wix support, AI cost per-run tracking, batch analyze optimization, cockpit JS bundling, Slack/Discord webhook integration.

---

_This document captures the full extent of what's built, what's planned, what's missing, and what's strategically deferrable. It should be updated after each major implementation session._
