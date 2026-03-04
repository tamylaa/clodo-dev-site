# Visibility Cockpit — Product Roadmap & Prioritized Implementation Plan

> **Created:** March 1, 2026  
> **Last Audit:** February 26, 2026 (AUDIT_REPORT.md) + March 1, 2026 (deep code audit)  
> **Purpose:** Single source of truth for product gaps, competitive positioning, and phased implementation plan  
> **Prioritization:** Monetization potential × implementation effort × product impact

---

## Table of Contents

1. [Product Identity & Positioning](#1-product-identity--positioning)
2. [Current Implementation Scorecard](#2-current-implementation-scorecard)
3. [Competitive Landscape](#3-competitive-landscape)
4. [White-Label Agency Opportunity](#4-white-label-agency-opportunity)
5. [Complete Gap Inventory](#5-complete-gap-inventory)
6. [Phased Implementation Plan](#6-phased-implementation-plan)
   - [Phase 1: Revenue Activation](#phase-1-revenue-activation-weeks-1-3)
   - [Phase 2: Agency Sellability](#phase-2-agency-sellability-weeks-4-6)
   - [Phase 3: Product Polish & Retention](#phase-3-product-polish--retention-weeks-7-9)
   - [Phase 4: Shopify Integration](#phase-4-shopify-integration-weeks-10-13)
   - [Phase 5: Feature Expansion](#phase-5-feature-expansion-weeks-14-17)
   - [Phase 6: Scale & Enterprise](#phase-6-scale--enterprise-weeks-18-22)
7. [Detailed Todo Lists Per Phase](#7-detailed-todo-lists-per-phase)

---

## 1. Product Identity & Positioning

### What We Are
**Visibility Command Center for Hands-On Tech Founders driving high-performance marketing campaigns.**

A diagnostic cockpit that tells you *what changed, why it matters, and what to do next* — not another dashboard full of charts you have to interpret yourself.

### What We Are NOT
We are *not* a "better Semrush" or "cheaper Ahrefs". We don't compete on keyword database size, backlink index breadth, or full-site crawling scope. We compete on **diagnosis, prescription, and feedback loops**.

### Category Definition
Think of it this way:
- **Semrush/Ahrefs** = a workshop full of tools (you pick the right one, you do the work)
- **Visibility Cockpit** = an instrument panel that tells pilots what to do (it reads the data, prescribes the action, measures the result)

### Two Target Markets

| Market | Profile | Why We Win | Revenue Model |
|--------|---------|-----------|---------------|
| **Founder-first** | Tech founders running 1-3 sites, doing their own SEO | "One action at a time" philosophy, 5-20x cheaper than alternatives, AI diagnostics | $6-$30/mo per site |
| **Agency white-label** | Small/medium digital marketing agencies (10-50 client sites) | Multi-tenant architecture, branded reports, affordable per-site pricing | $5/mo white-label + per-site fees + add-ons |

### Defensible Advantages (Hard to Copy)

| Advantage | Why It's Defensible |
|-----------|-------------------|
| 10-template causal diagnostic engine | Requires deep domain modeling, not just ML on charts |
| AI-agent traffic detection (34 sources) | First-mover in tracking ChatGPT/Perplexity/Claude referrals |
| Feedback loop (action → measure → refine) | Architecture-level, not a bolt-on feature |
| Edge-native (Cloudflare Workers) | Fundamentally different cost structure — no origin server |
| BYOK AI | Users control AI costs — no vendor lock-in |
| 7-platform data consolidation | Single unified view across GSC, Cloudflare, GA4, Vercel, Netlify, Bing, PageSpeed |
| $6-$30/mo pricing | Sustainable at edge-native cost structure, impossible for traditional SaaS |

---

## 2. Current Implementation Scorecard

### Architecture Maturity (audited March 1, 2026)

| Area | Maturity | Key Metric |
|------|----------|-----------|
| Data Pipeline & Extraction | **90%** | 7 platform adapters, all production-grade |
| AI Integration | **95%** | 7 capabilities, local fallbacks, BYOK, multi-model |
| Configuration System | **90%** | Schema + loader + validator + env adapter |
| Auth & OAuth | **85%** | Google + Microsoft OAuth, AES-256-GCM encryption, CSRF |
| Dashboard / Cockpit UI | **85%** | 4 tabs, 18 client modules, streaming SSR, 78 E2E tests passing |
| Notification System | **90%** | Email (4 providers) + WhatsApp + Slack, lifecycle emails |
| Schema Pipeline | **95%** | 6 types, 9 platforms, AI enhancement, impact verification |
| Billing & Credits | **80%** | 4 tiers, Stripe + Razorpay, credit system, D1 ledger |
| Multi-Tenancy | **75%** | TenantContext, scoped storage, deploy modes |
| Observability | **80%** | SLI/SLO, Sentry, error dashboard, health checks |
| Improvement Records | **70%** | Logic exists, not wired end-to-end |
| Shopify Integration | **50%** | Separate codebase, not integrated with main worker |
| White-Label Wiring | **30%** | Architecture exists, only 1/19 files uses resolveBrand() |
| Link Prospecting | **0%** | 636 lines of architecture doc, zero implementation |
| Self-Serve Onboarding | **0%** | Manual setup required per deployment |
| CI/CD Pipeline | **0%** | No GitHub Actions, no automated test-on-push |

### Test Coverage

| Suite | Tests | Status |
|-------|-------|--------|
| Unit tests (Vitest) | 44+ suites | All passing |
| E2E cockpit-full (Playwright) | 78 tests | All passing |
| E2E chart-structure (Playwright) | 8 tests | 7 pass, 1 skip |
| Shopify app tests | Separate suite | Passing |

### Production Infrastructure

| Component | Detail |
|-----------|--------|
| Runtime | Cloudflare Workers (Hono framework) |
| Storage | KV (analytics, cache, sessions) + D1 (users, billing, affiliates) + R2 (backups, daily data) |
| Auth | Google OAuth, Microsoft OAuth, API tokens |
| Billing | Stripe + Razorpay dual gateway, D1 credit ledger |
| AI | OpenAI (GPT-4o/4o-mini) + Claude, service binding to AI Engine worker |
| Monitoring | Sentry + SLI/SLO + error dashboard |
| Cron | Daily (9AM), Weekly (Sun 3AM), Monthly (1st 4AM) |

---

## 3. Competitive Landscape

### Feature Comparison Matrix

| Capability | Visibility Cockpit | Semrush ($130-500/mo) | Ahrefs ($99-999/mo) | AgentSEO |
|---|---|---|---|---|
| **Rank tracking** | GSC-based, 7d/28d, filters, sparklines | Full daily, any keyword | Full daily, any keyword | Unknown |
| **Keyword research** | GSC queries only | 26B keyword DB | 19B keyword DB | Unknown |
| **Site crawl** | CWV + content crawl (no full crawl) | Full site crawler | Full site audit | Unknown |
| **Backlinks** | 3-tier (Ahrefs/Moz/heuristic) | Own link index | Largest backlink index | Unknown |
| **Competitor intel** | SERP leaderboard + content gaps | Full competitive suite | Full competitive suite | Unknown |
| **AI capabilities** | Chat, rewrites, briefings, forecasts, schema gen, BYOK | AI writing assistant | AI content grader | Unknown |
| **Diagnostics** | **10-template causal engine** | Generic health score | Generic health score | Unknown |
| **AI-agent traffic** | **Unique — 34 AI sources** | No | No | Unknown |
| **Multi-source data** | **7 platforms consolidated** | Siloed tools | Siloed tools | Unknown |
| **Reporting** | Print, JSON, URL share | PDF, CSV, scheduled, branded | PDF reports | Unknown |
| **Pricing** | **$0-30/mo** | $130-500/mo | $99-999/mo | Unknown |
| **White-label** | Architecture exists (wiring 30%) | Enterprise-only | No | Unknown |
| **Edge-native** | **Yes** | No | No | Unknown |
| **BYOK AI** | **Yes** | No | No | Unknown |

### Where They Destroy Us
1. **Keyword database** — billions of keywords with search volumes vs only GSC queries
2. **Full site crawl** — broken links, redirect chains, deep technical audit
3. **Backlink index** — they crawl the web; we depend on their APIs
4. **PDF/CSV reporting** — table stakes for agencies
5. **Historical depth** — years of data vs GSC's 16-month window

### Where We Beat Them
1. **Price** — 5-20x cheaper
2. **Diagnostic engine** — they show charts, we diagnose causes and prescribe actions
3. **AI-agent traffic** — nobody else tracks ChatGPT/Perplexity/Claude referrals
4. **"One action" philosophy** — "fix this one thing today" vs "here are 847 issues"
5. **Multi-source consolidation** — they silo data per tool; we merge 7 sources into one view
6. **Edge deployment** — faster, cheaper to run, globally distributed
7. **BYOK AI** — no vendor lock-in on AI costs

### Strategic Conclusion
**Don't fight Semrush/Ahrefs head-on.** Their moats (proprietary keyword DBs, web-scale crawling, decade-long backlink indexes) require hundreds of millions of dollars. Instead, own the **diagnostic cockpit** category and the **agency white-label** channel where our architecture and pricing are genuinely superior.

---

## 4. White-Label Agency Opportunity

### Why It Works

An agency running 20 client sites:
- Pays us: $5/mo white-label + 20 × $6/mo starter = **$125/mo** to us
- Charges clients: 20 × $200/mo = **$4,000/mo** revenue
- Agency margin: **$3,875/mo** on our platform

### What Exists Today

| Component | Status | Detail |
|-----------|--------|--------|
| TenantContext class | ✅ Complete | `saas`/`dedicated` modes, scoped KV/R2, per-tenant credentials |
| resolveBrand() function | ✅ Complete | 3-tier merge: tenant > env > defaults |
| brandCSSOverrides() | ✅ Complete | CSS custom properties from brand config |
| renderBrandLogo() | ✅ Complete | HTML rendering from brand config |
| Per-tenant feature flags | ✅ Complete | `tenant.isFeatureEnabled()` |
| Tenant registry | ✅ Complete | register / unregister / listAll |
| Site limits per tier | ✅ Complete | Free 1, Starter 3, Growth 10, Pro 50 |
| Custom domain mapping | ✅ Complete | Built into TenantContext hostname routing |
| White-label add-on pricing | ✅ Complete | $5/mo in add-on marketplace |

### What's Missing

| Component | Effort | Detail |
|-----------|--------|--------|
| Wire resolveBrand() into 18 renderer files | 2 days | Replace `PLATFORM_DEFAULTS` imports with `resolveBrand(env, tenant)` calls |
| Logo/color config UI | 1 day | Settings page fields for productName, logoUrl, primaryColor |
| Agency dashboard (cross-site view) | 3-5 days | Aggregated metrics across all tenant sites |
| Client seat management | 3-4 days | Invite link, read-only role, per-tenant user table |
| PDF/CSV export | 3-4 days | Table stakes for agency client reports |
| **Total** | **12-16 days** | Minimum viable agency offering |

### Files That Need resolveBrand() Wiring

Currently 18 files import `PLATFORM_DEFAULTS` directly and bypass tenant-aware branding. Only `user-settings.mjs` correctly calls `resolveBrand()`.

| # | File | Type |
|---|------|------|
| 1 | `src/workers/cockpit-ui-components.mjs` | Cockpit UI |
| 2 | `src/workers/dashboard-actions.mjs` | Dashboard |
| 3 | `src/workers/middleware.mjs` | Middleware |
| 4 | `src/workers/loading-page.mjs` | Loading |
| 5 | `src/workers/payment-handler.mjs` | Billing |
| 6 | `src/workers/user-pages.mjs` | User pages |
| 7 | `src/workers/user-cockpit.mjs` | User cockpit |
| 8 | `src/workers/billing-page-template.mjs` | Billing UI |
| 9 | `src/workers/auth-gate-page.mjs` | Landing page |
| 10 | `src/workers/admin-enrichment.mjs` | Admin |
| 11 | `src/visualization/cockpit/cockpit-html-refactored.mjs` | Cockpit HTML |
| 12 | `src/visualization/cockpit/cockpit-renderer.mjs` | Cockpit renderer |
| 13 | `src/visualization/cockpit/components/header.mjs` | Cockpit header |
| 14 | `src/tenancy/tenant-context.mjs` | Tenancy core |
| 15 | `src/notifications/lifecycle-emails.mjs` | Emails |
| 16 | `src/oauth/oauth-callback-router.mjs` | OAuth |
| 17 | `src/oauth/oauth-integration.mjs` | OAuth |

---

## 5. Complete Gap Inventory

All gaps from AUDIT_REPORT.md + March 1 deep audit, consolidated and re-prioritized by monetization potential.

### Tier 1: Revenue-Blocking Gaps (directly blocks money)

| # | Gap | Category | Effort | Impact |
|---|-----|----------|--------|--------|
| G1 | No in-app upgrade flow when hitting 402 billing gate | Billing | 3-4 days | Users hit a wall with no way to pay |
| G2 | No public pricing page accessible without login | Billing | 1-2 days | Prospects can't see what they'd pay |
| G3 | Only `ai-gate.mjs` enforces 402 — no general tier gate middleware | Billing | 2 days | Features beyond AI (integrations, sites) aren't gated |
| G4 | White-label wiring: 18 files bypass resolveBrand() | White-label | 2 days | Agencies can't rebrand the product |
| G5 | No PDF/CSV export | Reporting | 3-4 days | Agencies can't deliver client reports |
| G6 | No agency cross-site dashboard | White-label | 3-5 days | Agencies can't see all clients at once |

### Tier 2: Conversion & Retention Gaps

| # | Gap | Category | Effort | Impact |
|---|-----|----------|--------|--------|
| G7 | No guided first-run experience (demo or post-login) | Onboarding | 2-3 days | New users don't understand the value loop |
| G8 | No CI/CD pipeline (GitHub Actions) | DevOps | 1-2 days | No automated test-on-push, risk of regressions |
| G9 | No per-IP rate limiting on API endpoints | Security | 2 days | Security vulnerability, abuse risk |
| G10 | Cockpit JS still string-generated (escape bugs) | Tech debt | 5-8 days | Maintenance burden, tooling friction |
| G11 | Shopify app not integrated with main worker | Shopify | 5-8 days | Two codebases with no data bridge |
| G12 | No self-serve customer onboarding for multi-tenant | Scale | 4-5 days | Manual setup per deployment |
| G13 | Client seat management (invite, read-only) | White-label | 3-4 days | Agencies can't manage team access |

### Tier 3: Feature Depth Gaps

| # | Gap | Category | Effort | Impact |
|---|-----|----------|--------|--------|
| G14 | Link prospect module (636 lines planned, 0 implemented) | Feature | 5-8 days | Missing differentiated feature |
| G15 | No keyword discovery/suggestion engine | Feature | 8-12 days | Only see GSC queries, can't discover new ones |
| G16 | No full-site crawler (broken links, redirects, etc.) | Feature | 15-20 days | Major gap vs competitors |
| G17 | SLO alerting webhook dispatch (Slack/Discord/PagerDuty) | Ops | 1-2 days | Violations detected but not alerted |
| G18 | Only English locale | i18n | 2-3 days/locale | Limits international market |
| G19 | Cross-source indexing health dashboard | Feature | 3-4 days | Google vs Bing vs neither reconciliation |
| G20 | New/lost backlink monitoring | Feature | 3-4 days | No temporal backlink tracking |

### Tier 4: Polish & Operational Gaps

| # | Gap | Category | Effort | Impact |
|---|-----|----------|--------|--------|
| G21 | API versioning on main endpoints | API | 1 day | Breaking changes affect consumers |
| G22 | Input sanitization not systematic | Security | 2-3 days | Potential XSS in SSR content |
| G23 | PII encryption not systematic | Security | 2 days | Emails/sessions stored as plaintext |
| G24 | No load/performance tests | Testing | 2-3 days | Unknown capacity limits |
| G25 | Improvement records not wired into daily pipeline | Shopify | 2 days | Records exist but aren't auto-measured |
| G26 | Predictive templates not exposed via UI | Feature | 2 days | Logic exists with no user-facing surface |
| G27 | Hardcoded `sc-domain:clodo.dev` fallbacks may remain | Config | 1 day | Multi-tenant config pollution |
| G28 | No competitor historical tracking | Feature | 3-4 days | Point-in-time snapshots only |
| G29 | AI cost tracking per cron run | Ops | 1-2 days | No visibility into AI spend per extraction |
| G30 | Public API documentation (OpenAPI) | API | 2-3 days | APIs exist but aren't documented for consumers |

---

## 6. Phased Implementation Plan

### Phase 1: Revenue Activation (Weeks 1-3)
> **Goal:** Turn existing features into money. Every feature needed to charge users already exists in the backend — wire the frontend.  
> **Revenue potential:** Unlocks all paid tiers + credit purchases for every user.  
> **Motto:** "If you can't charge for it, nothing else matters."  
> **Status (March 1, 2026):** Mostly complete. Only remaining work is ops tasks (flip CF config, configure Razorpay webhook URL, run live test).

| ID | Task | Gaps Addressed | Days | Status |
|----|------|----------------|------|--------|
| P1.1 | Billing page at `/my/billing` (auth-protected, experience-first) | G1, G2 | 2 | ✅ Done |
| P1.2 | Wire 402 → upgrade nudge with CTA in cockpit | G1 | 1 | ✅ Done |
| P1.3 | Checkout + webhook handlers (Stripe + Razorpay) | G1 | 1 | ✅ Code done — Razorpay webhook URL TBD |
| P1.4 | Tier-gate middleware (ready for future routes) | G3 | 2 | ✅ Built + tested — apply when routes ship |
| P1.5 | Enable Cloudflare Analytics for clodo.dev | — | 0.5 | ✅ Done — config enabled, CF KPIs rendered |
| P1.6 | Trial signup flow ($1/14-day Growth trial) | — | 1 | ✅ Fully implemented + auto-trial on first login |
| P1.7 | Verify Razorpay + Stripe webhook handlers end-to-end | — | 1 | ⚠️ Code done — needs Razorpay dashboard config + live test |

**Phase 1 Total: ~8.5 days**

---

### Phase 2: Agency Sellability (Weeks 4-6)
> **Goal:** Make the product sellable to digital marketing agencies as a white-label platform.  
> **Revenue potential:** $5/mo white-label + per-site fees × agency client count.  
> **Motto:** "Agencies sell our product as theirs."

| ID | Task | Gaps Addressed | Days | Monetization |
|----|------|----------------|------|-------------|
| P2.1 | Wire `resolveBrand()` into all 18 renderer files | G4 | 2 | ✅ Done — 14 files wired, 4 kept as-is |
| P2.2 | Brand config UI in settings (name, logo, colors) | G4 | 1 | ✅ Done — live preview, Zod validation |
| P2.3 | ~~PDF export~~ → **Micro Share System** (replaces P2.3+P2.4+P2.6) | G5, G13 | 3 | ✅ Done — scoped share links, CSV export, CTA viral loop |
| P2.4 | CSV export for keyword/page data tables | G5 | 1-2 | ✅ Done — merged into P2.3 Micro Share |
| P2.5 | Agency cross-site dashboard page | G6 | 4 | **Direct** — agency key selling point |
| P2.6 | ~~Client seat management~~ → merged into Micro Share | G13 | 3 | ✅ Done — share tokens replace invite-only seats |
| P2.7 | White-label email templates (use brand in lifecycle emails) | G4 | 1 | ✅ Done — all 9 builders accept brand |

**Phase 2 Total: ~14-15 days**

---

### Phase 3: Product Polish & Retention (Weeks 7-9)
> **Goal:** Reduce churn, improve first-impression, harden security.  
> **Revenue potential:** Indirect but significant — lower CAC, higher LTV, lower support burden.  
> **Motto:** "Keep them after you've got them."
> **Status (March 2, 2026):** P3.1-P3.5 complete. P3.6-P3.8 remain for next sprint.

| ID | Task | Gaps Addressed | Days | Status |
|----|------|----------------|------|--------|
| P3.1 | Guided first-run tour (demo cockpit overlay) | G7 | 1.5 | ✅ Done — 4-step spotlight tour with keyboard support |
| P3.2 | Guided first-run banner (post-login, "Here's your first headline") | G7 | 1 | ✅ Done — KV-persisted dismissal, feedback loop |
| P3.3 | GitHub Actions CI/CD pipeline (test on push, deploy on merge) | G8 | 1.5 | ✅ Done — 3 workflows updated, Node 22, badges |
| P3.4 | Per-IP rate limiting middleware on API endpoints | G9 | 2 | ✅ Done — 6-tier rate limiter, 429 + Retry-After |
| P3.5 | Input sanitization middleware for SSR-rendered content | G22 | 2 | ✅ Done — centralized sanitize.mjs, 7 dupes replaced |
| P3.6 | PII encryption for user emails/sessions in KV | G23 | 2 | ⬜ Not started |
| P3.7 | API versioning header on main endpoints | G21 | 1 | ⬜ Not started |
| P3.8 | SLO alerting webhook dispatch (Slack/Discord) | G17 | 1.5 | ⬜ Not started |

**Phase 3 Total: ~12.5 days (8 days complete, 4.5 days remaining)**

---

### Phase 4: Shopify Integration (Weeks 10-13)
> **Goal:** Unify the Shopify app with the main worker, enabling the full content improvement pipeline.  
> **Revenue potential:** Shopify app marketplace distribution channel + recurring revenue per store.  
> **Motto:** "One codebase, one pipeline, one data story."

| ID | Task | Gaps Addressed | Days | Impact |
|----|------|----------------|------|--------|
| P4.1 | Add Shopify routes to main worker (`/shopify/app`, `/auth/shopify/*`, `/webhooks/shopify/*`) | G11 | 3 | Architecture unification |
| P4.2 | Wire Shopify webhook → content snapshot → diff → improvement record | G11, G25 | 3 | Core differentiator |
| P4.3 | Wire improvement records into daily cron pipeline (measurePendingRecords) | G25 | 1 | Automated impact measurement |
| P4.4 | Expose predictive templates via cockpit UI (pre-publish checklist) | G26 | 2 | User-facing feature |
| P4.5 | GSC connection wizard inside Shopify admin context | G11 | 2 | Shopify user onboarding |
| P4.6 | Shopify Billing API integration in main worker | G11 | 2 | Shopify-native payments |
| P4.7 | End-to-end integration test (webhook → snapshot → diff → record → measure) | G11 | 2 | Test coverage |
| P4.8 | Shopify app store listing assets (screenshots, demo video, copy) | — | 2 | Distribution channel |

**Phase 4 Total: ~17 days**

---

### Phase 5: Feature Expansion (Weeks 14-17)
> **Goal:** Deepen the product's competitive moat with features that differentiate us further.  
> **Revenue potential:** Each feature creates add-on/tier upgrade opportunities.  
> **Motto:** "Widen the gap."

| ID | Task | Gaps Addressed | Days | Impact |
|----|------|----------------|------|--------|
| P5.1 | Link prospect module (basic: heuristic discovery from GSC/SERP data) | G14 | 4 | New feature, differentiation |
| P5.2 | Link prospect scoring and UI card in Explore tab | G14 | 3 | User-facing value |
| P5.3 | Cross-source indexing health dashboard (Google vs Bing vs neither) | G19 | 3 | Multi-source insight |
| P5.4 | New/lost backlink monitoring (temporal delta tracking) | G20 | 3 | Feature depth |
| P5.5 | Competitor historical tracking (store snapshots over time) | G28 | 3 | Competitive intelligence |
| P5.6 | Public API documentation (serve OpenAPI spec, interactive docs) | G30 | 2 | Developer/agency self-service |
| P5.7 | Scheduled/automated email reports (weekly digest) | — | 3 | Engagement, agency value |

**Phase 5 Total: ~21 days**

---

### Phase 6: Scale & Enterprise (Weeks 18-22)
> **Goal:** Support multi-tenant scale, international markets, and enterprise operations.  
> **Revenue potential:** Enterprise contracts, international expansion, operational confidence.  
> **Motto:** "Run it like a platform."

| ID | Task | Gaps Addressed | Days | Impact |
|----|------|----------------|------|--------|
| P6.1 | Self-serve customer onboarding (signup → deploy → live) | G12 | 4 | Scale without manual ops |
| P6.2 | Customer health monitoring dashboard (admin: all tenants at a glance) | — | 3 | Operational visibility |
| P6.3 | Automated upstream update mechanism for customer forks | — | 4 | Scale deployments |
| P6.4 | Load/performance testing framework | G24 | 2 | Capacity planning |
| P6.5 | Cockpit JS → static bundled files (eliminate string-generated JS) | G10 | 6 | Eliminate escape bugs, enable minification |
| P6.6 | Second locale (e.g., Spanish or Portuguese) | G18 | 3 | International market |
| P6.7 | AI cost tracking per cron run + monthly cost dashboard | G29 | 2 | Cost visibility |
| P6.8 | Remove hardcoded `sc-domain:clodo.dev` fallbacks from all files | G27 | 1 | Multi-tenant cleanliness |

**Phase 6 Total: ~25 days**

---

## 7. Detailed Todo Lists Per Phase

### Phase 1: Revenue Activation — Detailed Checklist

> **Start when ready. No dependencies. Highest ROI per hour invested.**

#### P1.1 — Billing page (behind auth at `/my/billing`) ✅ ALREADY DONE
> **Decision:** Pricing stays behind the paywall — experience-first strategy. Users connect GSC,
> use the cockpit, then see pricing. `/pricing` redirects to `/my/billing` for registered users.
- [x] `billing-page-template.mjs` renders 4 tiers, period toggle, credit packs, add-on marketplace, trial CTA
- [x] `/my/billing` route exists in `index-notification.mjs` (auth-protected)
- [x] Cockpit header links to `/my/billing` (Billing button)
- [x] PPP/FX pricing engine adjusts prices by country automatically

#### P1.2 — Wire 402 → upgrade nudge in cockpit ✅ DONE
- [x] `ai-gate.mjs` returns structured 402 with `upgradeUrl: /my/billing` and `topUpUrl: /my/billing`
- [x] `ai.mjs` client handles 402/403 — shows styled inline upgrade cards with CTAs
- [x] 402 shows: "Insufficient AI Credits" card with balance, cost, and "Top Up Credits →" link
- [x] 403 shows: "Active Plan Required" card with "Upgrade Plan →" link
- [x] Credit balance indicator (`#ai-credit-balance`) reads `X-Credit-Balance` response header

#### P1.3 — Checkout + Webhook handlers ✅ CODE COMPLETE
- [x] `handleCheckout()` creates Stripe/Razorpay checkout sessions (trial, tier, credits)
- [x] `fulfillPurchase()` handles all purchase types: trial → Growth 14d + 20 credits, tier → subscription upsert, credits → pack addition
- [x] Stripe webhook: signature verification (HMAC-SHA256), Zod validation, fulfillPurchase call
- [x] Razorpay webhook: signature verification, payment.captured/failed/order.paid events, fulfillPurchase call
- [x] Razorpay secrets set in production (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`)
- [ ] Stripe secrets not set (no Stripe account yet — use `scripts/setup-payment-secrets.ps1` when ready)
- [ ] Configure Razorpay dashboard webhook URL → `https://visibility.clodo.dev/api/webhooks/razorpay`
- [ ] Run live test transaction through Razorpay to verify end-to-end

#### P1.4 — General tier-gate middleware ✅ READY (not yet applied)
> **Decision:** Middleware is built and tested. Will be applied to routes as those features ship
> (export endpoints → `requireFeature('export')`, team mgmt → `requireFeature('team')`, etc.).
> Applying now would add redundant KV reads with no access-control benefit since gated features'
> routes don't exist yet.
- [x] `tier-gate.mjs` created: `requireTier()`, `requireFeature()`, `resolveEffectiveTier()`
- [x] Uses TIERS from pricing-engine.mjs (free→starter→growth→pro hierarchy)
- [x] Trial users → Growth-level access, legacy 'base' → starter
- [x] 402 responses point to `/my/billing` (not public /pricing)
- [x] 21 unit tests passing
- [ ] Apply to routes when export/team/agent-API endpoints are built

#### P1.5 — Enable Cloudflare Analytics for clodo.dev — ✅ DONE
- [x] Extraction code fully implemented: 346 LOC (`cloudflare.mjs`) + 327 LOC (`cloudflare-errors.mjs`), 9 GraphQL queries
- [x] Production secrets already set: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`
- [x] `extract.mjs` calls `extractCloudflareAnalytics(env)` (skips if credentials missing)
- [x] Flipped `configs/clodo-dev.json` → `"cloudflare": true`
- [x] Added Cloudflare KPIs to `buildPlatformAnalyticsCard()`: visitors, pageviews, requests, bandwidth, threats
- [ ] Deploy, trigger extraction, verify CF data in cockpit consolidation

#### P1.6 — Trial signup flow ✅ FULLY IMPLEMENTED
- [x] Trial CTA on billing page: "Try Growth tier free for 14 days — $1" with `selectTrial()` button
- [x] `handleCheckout({ purchaseType: 'trial' })` creates Razorpay/Stripe session ($1, 14 days, 20 credits)
- [x] `fulfillPurchase` creates subscription + 20 AI credits for trial
- [x] Auto-trial on first OAuth login (free 14-day, no payment, `FREETRIAL` coupon) in `oauth-handler.mjs`
- [x] Trial countdown in cockpit: "X day(s) left on trial" nudge toast (≤3 days)
- [x] Trial → expiry: `checkSubscriptionStatus()` returns `{ active: false, plan: 'expired' }`
- [x] Expiry → upgrade: "Reactivate now" nudge in cockpit
- [x] 289 lines of test coverage in `auto-trial-credit-gate.test.mjs`

#### P1.7 — Payment webhook verification — CODE COMPLETE, NEEDS OPS
- [x] Stripe webhook handler: HMAC-SHA256 signature verification, Zod metadata validation, fulfillPurchase
- [x] Razorpay webhook handler: HMAC-SHA256 verification, constant-time comparison, Zod notes validation
- [x] Routes registered: `POST /api/webhooks/stripe`, `POST /api/webhooks/razorpay`, `POST /webhook/razorpay`
- [x] Razorpay secrets set in production
- [x] Test script: `scripts/test-payment.ps1` (tests all checkout + webhook endpoints)
- [x] Setup script: `scripts/setup-payment-secrets.ps1` (interactive prompt → wrangler secret put)
- [ ] Configure Razorpay dashboard → webhook URL: `https://visibility.clodo.dev/api/webhooks/razorpay`
- [ ] Run `scripts/test-payment.ps1` end-to-end
- [ ] Document test results

---

### Phase 2: Agency Sellability — Detailed Checklist

> **Start after Phase 1. Depends on billing being functional.**

#### P2.1 — Wire resolveBrand() into all renderer files — ✅ DONE
For each of the 18 files listed in Section 4:
- [x] Replace `import { PLATFORM_DEFAULTS } from '../config/brand.mjs'` with `import { resolveBrand } from '../config/brand.mjs'`
- [x] Add `env` and `tenant` parameters to the rendering function (or extract from context)
- [x] Replace all `PLATFORM_DEFAULTS.propertyName` with `brand.propertyName` where `brand = resolveBrand(env, tenant)`
- [x] Test: default branding unchanged when no tenant override (4 unit tests)
- [x] Test: tenant branding overrides appear when tenant has `config.branding` set
- [x] Files wired (14 of 18):
  - [x] `cockpit-html-refactored.mjs` — already uses fallback pattern, upstream now sets correctly
  - [x] `cockpit-renderer.mjs` — already uses fallback pattern
  - [x] `components/header.mjs` — already uses fallback pattern
  - [x] `auth-gate-page.mjs` — brand param added to all 3 exported functions
  - [x] `loading-page.mjs` — accepts brand via opts.brand
  - [x] `billing-page-template.mjs` — brand in destructured params
  - [x] `payment-handler.mjs` — passes resolveBrand(env, tenant) to billing page
  - [x] `user-cockpit.mjs` — hub file, getBrand() threaded to all downstream calls
  - [x] `user-pages.mjs` — brand as 4th param to serveSitePickerPage
  - [x] `lifecycle-emails.mjs` — all 9 builders accept optional brand param
  - [x] `user-comms.mjs` — getEmailConfig/getCockpitUrl accept tenant
  - [x] `user-settings.mjs` — resolves brand, passes to page builder
  - [x] `oauth-callback-router.mjs` — uses tenant.getAppUrl() which delegates through getBrand()
  - [x] `oauth-integration.mjs` — same pattern
  - [x] `tenant-context.mjs` — getBrand() with lazy memoization via #brandCache
- [x] Files kept as-is (4 — with justification):
  - [x] `middleware.mjs` — module-scope _BRAND_HOST for CORS/security, must use platform URL
  - [x] `dashboard-actions.mjs` — same security pattern
  - [x] `cockpit-ui-components.mjs` — no direct PLATFORM_DEFAULTS usage
  - [x] `admin-enrichment.mjs` — admin-only, platform branding correct

#### P2.2 — Brand config UI — ✅ DONE
- [x] Add branding section to user settings page (`user-settings.mjs`)
- [x] Fields: Product Name, Logo URL, Primary Color, Accent Background Color, Support Email
- [x] Save to tenant config in KV under `config.branding` (Zod-validated SaveSettingsBody)
- [x] Live preview of color changes (logo, product name, styled button)
- [x] Validate logo URL format + max 50 chars for product name
- [x] Reset to Defaults button
- [x] Dual color picker (color input + hex text) with syncColorPicker()
- [x] 14 new i18n keys under `settings.branding.*`

#### P2.3 — Micro Share System (replaces PDF export + CSV export + client seats) ✅
> **Strategic pivot:** Instead of exporting data OUT (PDF/CSV pushes users away), share users IN (scoped cockpit links pull freelancers/clients to the platform, driving viral signups via bottom-bar CTA).

**Core modules created:**
- [x] `src/sharing/share-constants.mjs` — scopes, roles, status, expiry, tier limits, KV keys, marketing events
- [x] `src/sharing/share-token-manager.mjs` — CRUD for share tokens in KV (generate, validate, create, get, revoke, pause, access tracking, role permissions)
- [x] `src/sharing/share-routes.mjs` — JSON API (GET/POST /my/shares, DELETE /my/shares/:token, PATCH /my/shares/:token/pause)
- [x] `src/sharing/share-cockpit.mjs` — Public /s/:token renderer with scope filtering, collaborator actions, CTA banner
- [x] `src/sharing/share-management-page.mjs` — Full HTML management UI (scope picker, role selector, expiry, labels, list with copy/pause/revoke)
- [x] `src/sharing/share-events.mjs` — Marketing event emission + CTA tracking (share.created, share.viewed, share.engaged, share.cta_clicked, share.converted, share.revoked)

**Tier-gated features:**
- Free: 1 share, pulse only, viewer, 7-day expiry
- Starter: 3 shares, pulse+action, viewer, 30 days
- Growth: 10 shares, all except report, viewer+collaborator, 90 days
- Pro: 50 shares, all scopes, all roles, 365 days, white-label branded

**Additional features:**
- [x] CSV export (client-side) in `src/visualization/cockpit/modules/export.mjs` — keyword/page data, UTF-8 BOM for Excel
- [x] Enhanced print stylesheet in cockpit-styles-components.mjs — hides CTA bar, page breaks, share-specific rules
- [x] 85+ i18n keys in `src/i18n/locales/en.mjs` under `share.*` and `export.*` namespaces
- [x] Route wiring in index-notification.mjs (7 routes: management page, CRUD API, public view, collaborator actions, CTA tracking)
- [x] 'share' feature added to all tier feature lists in pricing-engine.mjs
- [x] 109 tests across 4 test files (constants, token manager, routes, events)

#### P2.4 — CSV export ✅ (merged into P2.3)
- [x] Added `exportCSV()` to cockpit export module — serializes keyword/page performance data
- [x] UTF-8 BOM header for Excel compatibility
- [x] csvCell() helper escapes commas, quotes, newlines
- [x] Download filename includes domain and date
- [x] Toast notification with row count

#### P2.5 — Agency cross-site dashboard
- [ ] Create `src/workers/agency-dashboard.mjs` — new page at `/agency` or `/my/sites`
- [ ] List all tenant sites for authenticated agency user
- [ ] Per-site summary card: health score, headline, last extraction, status indicator
- [ ] Aggregate metrics: total sites, total impressions, total clicks, avg health
- [ ] Sort/filter by health score, name, last updated
- [ ] Quick-switch to individual site cockpit
- [ ] Gate behind Pro tier or White-Label add-on

#### P2.6 — Client seat management ✅ (merged into Micro Share)
> **Replaced by share token system.** Instead of formal user roles with D1 tables, invite links, and acceptance flows, the micro-share system provides scoped access via share tokens. This is simpler, more viral (CTA converts recipients to users), and eliminates the need for team member management UI overhead.
- [x] Share tokens replace invite-only seats
- [x] 3 roles: viewer, collaborator, contributor (tier-gated)
- [x] 5 scopes: pulse, action, explore, ai, report
- [x] Owner can pause, resume, revoke at any time
- [x] Access tracking with last-50-views log per share

#### P2.7 — White-label email templates — ✅ DONE
- [x] Update `lifecycle-emails.mjs` to use `resolveBrand()` (covered in P2.1)
- [x] Email header: uses brand logo, gradient, product name via getEmailBrand()
- [x] Email footer: uses brand support email, social links
- [x] All 9 builders accept optional `brand` param (buildWelcomeEmail through buildReEngagementEmail)
- [x] Module-scope BRAND converted to lazy getEmailBrand() with _defaultBrand cache
- [x] 2 unit tests: custom brand + default fallback

---

### Phase 3: Product Polish & Retention — Detailed Checklist

> **Start after Phase 2. Some tasks (P3.3, P3.4) can start in parallel with Phase 2.**

#### P3.1 — Demo cockpit guided tour overlay ✅
- [x] Create `src/visualization/cockpit/modules/guided-tour.mjs`
- [x] Detect: is this the demo cockpit (no authenticated user)?
- [x] If yes, show overlay tour with 4 steps:
  - Step 1: "This is **Pulse** — your weekly headline" (highlight Pulse tab)
  - Step 2: "**Action** shows today's single most impactful task" (highlight Action tab)
  - Step 3: "**Explore** is your deep-dive into keywords, pages, and health" (highlight Explore tab)
  - Step 4: "**AI** lets you ask your data anything" (highlight AI tab)
- [x] "Skip tour" button, remember dismissal in localStorage
- [x] Tour tooltip positioning (above/below depending on viewport)
- [x] Mobile-friendly positioning
- [x] Keyboard support (Escape to dismiss, Enter/Space to advance)
- [x] Wired into cockpit-scripts.mjs as module 18
- [x] 9 i18n keys added (tour.skipBtn, tour.nextBtn, etc.)

#### P3.2 — Post-login first-run banner ✅
- [x] Detect first login: check KV for `user:{email}:first-run-seen` flag
- [x] If first login, show banner at top of cockpit:
  - "Welcome! Here's your first headline → [read it]"
  - Explain the loop: "Read → Act → Measure → Repeat"
  - "Dismiss" button sets `first_run_seen` flag via POST `/my/settings`
- [x] Banner animates out on dismiss (opacity + translateY)
- [x] KV persistence with 1-year TTL (non-blocking put)
- [x] 7 i18n keys added (firstRun.welcome, firstRun.dismiss, etc.)
- [x] XSS-safe: headline and productName escaped via escapeHtml()

#### P3.3 — GitHub Actions CI/CD ✅
- [x] Updated `.github/workflows/test.yml`:
  - Added push (non-main) + pull_request triggers (was cron-only)
  - Node 18 → 22, simplified to lint + test
- [x] Updated `.github/workflows/deploy.yml`:
  - Node 18 → 22, added format:check + type-check steps
  - Removed redundant `npm run build` (was aliased to test)
- [x] Updated `.github/workflows/e2e.yml`:
  - Node 18 → 22, fixed duplicate workflow bug (two YAML documents concatenated)
- [x] Added 3 CI/CD badges to README.md (Tests, Deploy, E2E)

#### P3.4 — Rate limiting middleware ✅
- [x] Create `src/workers/rate-limiter.mjs`
- [x] 6-tier frozen RATE_LIMIT_TIERS: webhooks skip, OAuth 30/min, billing 10/min, trigger 5/min, API 60/min, /my/ 60/min
- [x] Return 429 Too Many Requests with `Retry-After` header (JSON envelope)
- [x] Wired as global Hono middleware in `index-notification.mjs` (after CORS, before tenant)
- [x] Excludes: /health, /cockpit.css, /cockpit.js, /cockpit, /
- [x] `getClientIp()` extracts CF-Connecting-IP → X-Forwarded-For → 'unknown'
- [x] 15 tests covering tier matching, exclusions, IP extraction

#### P3.5 — Input sanitization ✅
- [x] Create `src/utils/sanitize.mjs` — escapeHtml, esc, escapeJsString, escapeAttr, sanitizeColor, sanitizeUrl
- [x] Consolidated 7 duplicate escapeHtml implementations into single source of truth
- [x] Replaced dupes in: middleware.mjs, auth-gate-page.mjs, billing-page-template.mjs, oauth-integration.mjs, oauth-callback-router.mjs, admin-users-dashboard.mjs, cockpit escaping.mjs
- [x] Sanitized ~15 unsanitized brand value insertions (productName, primaryColor, URLs, emails)
- [x] 14 tests covering all sanitization functions + 2 re-export verification tests

#### P3.6 — PII encryption in KV
- [ ] Extend encryption from `token-manager.mjs` to cover:
  - User email addresses in session data
  - Journey events containing user identifiers
- [ ] Create `src/utils/pii-crypto.mjs` — encrypt/decrypt with AES-256-GCM using `OAUTH_ENCRYPTION_KEY`
- [ ] Migrate existing plaintext PII (one-time script)
- [ ] Test: verify encrypted at rest, decrypted on read

#### P3.7 — API versioning
- [ ] Add `X-API-Version: 2026-03-01` header to all API responses
- [ ] Document versioning strategy: date-based, backward-compatible for 6 months
- [ ] Add `api-version` parameter to OpenAPI spec

#### P3.8 — SLO alerting webhook
- [ ] Extend `sli-slo.mjs` `checkSLOViolations()` to dispatch webhook
- [ ] Support Slack (incoming webhook URL), Discord (webhook URL), custom HTTP POST
- [ ] Configure via env vars: `SLO_WEBHOOK_URL`, `SLO_WEBHOOK_TYPE` (slack/discord/custom)
- [ ] Payload: violation type, metric name, threshold, actual value, timestamp
- [ ] Cooldown: max 1 alert per violation type per hour
- [ ] Test: trigger SLO violation → verify webhook fires

---

### Phase 4: Shopify Integration — Detailed Checklist

> **Start after Phase 3. Can overlap with Phase 3 in weeks 9-10.**

#### P4.1 — Shopify routes in main worker
- [ ] Add route group `/shopify/*` in `index-notification.mjs`
- [ ] Import and mount Shopify OAuth handler from `shopify-app/src/auth/`
- [ ] Import and mount webhook handler from `shopify-app/src/webhooks/`
- [ ] Bridge: shared KV/D1/R2 bindings between Shopify and main worker contexts
- [ ] Decision: service binding (separate worker, message passing) vs merged codebase
- [ ] If merged: adapt shopify-app entry point to be a Hono sub-router
- [ ] If service binding: define RPC interface between workers

#### P4.2 — Webhook → snapshot → diff → improvement record pipeline
- [ ] On `products/update` webhook → call `shopify.mjs` extractor for that product
- [ ] Store snapshot via `shopify-snapshots.mjs`
- [ ] Run `content-differ.mjs` against previous snapshot
- [ ] If meaningful diff detected → create improvement record via `improvement-records.mjs`
- [ ] Set record status to `pending_measurement`
- [ ] Log event for audit trail

#### P4.3 — Wire improvement records into daily cron
- [ ] In `scheduled-handler.mjs` daily flow, add step: `measurePendingRecords(env)`
- [ ] Query all improvement records with `status: pending_measurement` and `created > 7 days ago`
- [ ] Fetch current GSC data for affected URLs
- [ ] Compare to baseline stored in record
- [ ] Update record with measured impact (clicks/impressions delta)
- [ ] Update status to `measured` or `inconclusive`

#### P4.4 — Predictive templates in cockpit UI
- [ ] Add "Pre-Publish Checklist" card to Action tab
- [ ] When user has Shopify connected and is editing a product/page:
  - Call `template-generator.mjs` with page content
  - Render checklist: title optimization, meta description, schema markup, images, etc.
  - Each item: status (done/todo), one-line instruction
- [ ] Gate behind Shopify connection

#### P4.5 — GSC connection from Shopify admin
- [ ] Create Shopify-hosted OAuth initiation endpoint
- [ ] Redirect to main worker's Google OAuth flow with `return_to=shopify_admin`
- [ ] After OAuth success, redirect back to Shopify admin with connection confirmation
- [ ] Store GSC credentials scoped to Shopify tenant

#### P4.6 — Shopify Billing API in main worker
- [ ] Implement `RecurringApplicationCharge` creation for Shopify stores
- [ ] Map Shopify app tiers to internal tiers (Starter/Growth/Pro)
- [ ] Handle Shopify billing webhooks (subscription created/cancelled)
- [ ] Sync Shopify subscription status with D1 billing tables

#### P4.7 — End-to-end integration test
- [ ] Create `tests/integration/shopify-pipeline.test.mjs`
- [ ] Simulate: product update webhook → snapshot → diff → record → cron → measure
- [ ] Verify all data stored correctly at each step
- [ ] Verify improvement record has measured impact after cron

#### P4.8 — App store listing
- [ ] Create screenshots of cockpit with Shopify data
- [ ] Write app store listing copy
- [ ] Record 60-second demo video
- [ ] Prepare privacy policy and terms of service URLs

---

### Phase 5: Feature Expansion — Detailed Checklist

> **Start after Phase 4. Individual tasks can be parallelized.**

#### P5.1-P5.2 — Link prospect module
- [ ] Create `src/extractors/link-prospects.mjs`
- [ ] Step 1: Extract referring domains from GSC data
- [ ] Step 2: Score prospects by relevance (domain overlap, authority, recency)
- [ ] Step 3: Classify by opportunity type (directory, guest post, partner, resource page)
- [ ] Step 4: Store prospects in KV with scores
- [ ] Create Explore tab card: "Link Opportunities"
- [ ] Show top 10 prospects with score, type, and "Why" explanation
- [ ] Phase 2 (later): Ahrefs/Moz API enrichment for prospect domains

#### P5.3 — Cross-source indexing health
- [ ] Create `src/analysis/indexing-health.mjs`
- [ ] Compare: pages indexed in Google vs Bing vs neither
- [ ] Compare: sitemap pages vs indexed pages
- [ ] Calculate indexing velocity (new pages indexed per week)
- [ ] Add "Indexing Health" card to Explore tab
- [ ] Visual: Venn diagram or overlap matrix

#### P5.4 — Backlink delta monitoring
- [ ] Extend `backlinks.mjs` to store daily snapshots in R2
- [ ] Create `src/analysis/backlink-changes.mjs` — diff snapshots for new/lost links
- [ ] Add "Backlink Changes" card to Explore tab
- [ ] Show: new referring domains this week, lost referring domains, net change
- [ ] Alert on significant losses (>10% drop)

#### P5.5 — Competitor historical tracking
- [ ] Extend `serp-analyzer.mjs` to store snapshots in R2
- [ ] Create `src/analysis/competitor-trends.mjs` — trend over time
- [ ] Add "Competitor Trends" to Explore tab leaderboard
- [ ] Show: competitor visibility change over 4/12/26 weeks

#### P5.6 — Public API documentation
- [ ] Enhance `openapi-spec.mjs` with complete schemas for all endpoints
- [ ] Serve interactive API docs at `/api/docs` (Swagger UI or Redoc)
- [ ] Add authentication instructions (API key setup)
- [ ] Add rate limit documentation
- [ ] Add example requests/responses

#### P5.7 — Scheduled email reports
- [ ] Create `src/notifications/scheduled-reports.mjs`
- [ ] Weekly digest email: headline, health score, KPI summary, top action
- [ ] Use brand-aware email templates (from P2.7)
- [ ] Configure frequency per user in settings
- [ ] Trigger from weekly cron handler
- [ ] Include unsubscribe link

---

### Phase 6: Scale & Enterprise — Detailed Checklist

> **Start when agency pipeline is producing revenue. Order by operational need.**

#### P6.1 — Self-serve onboarding
- [ ] Create `/onboard` route — multi-step setup wizard
- [ ] Step 1: Choose deployment mode (SaaS shared / Dedicated)
- [ ] Step 2: Enter site domain and name
- [ ] Step 3: Connect Google Search Console (OAuth)
- [ ] Step 4: Optional: connect additional sources
- [ ] Step 5: Confirm → auto-provision tenant in KV + trigger first extraction
- [ ] For SaaS: automatic TenantContext creation
- [ ] For Dedicated: generate `wrangler.toml` + deploy instructions

#### P6.2 — Customer health monitoring
- [ ] Create `/admin/tenants` dashboard
- [ ] Show all tenants: health score, last extraction, error count, tier, billing status
- [ ] Sort/filter by health, recency, revenue
- [ ] Alert: stale tenants (no extraction in 7+ days)
- [ ] Alert: erroring tenants (>5% extraction failure rate)

#### P6.3 — Automated upstream updates
- [ ] Define update strategy: service binding (auto-update) vs fork (manual pull)
- [ ] If SaaS mode: updates are automatic (single deployment)
- [ ] If Dedicated mode: create update script that pulls latest, runs tests, deploys
- [ ] Notification: email tenant admins before major version updates
- [ ] Rollback: maintain previous version in R2 for quick rollback

#### P6.4 — Load testing
- [ ] Install k6 or Artillery
- [ ] Create load test scenarios:
  - 50 concurrent cockpit renders
  - 100 concurrent API requests
  - 10 concurrent extractions
- [ ] Establish baseline performance numbers
- [ ] Set alerting thresholds based on results

#### P6.5 — Cockpit JS → static bundled files
- [ ] Extract JS from `cockpit-scripts.mjs` string templates into actual `.js` files
- [ ] Set up esbuild/rollup for client-side JS bundling
- [ ] Serve from R2 or Workers assets with cache headers
- [ ] Source maps for debugging
- [ ] Minification for production
- [ ] Update all `cockpit-scripts.mjs` to emit `<script src=...>` instead of inline JS
- [ ] Comprehensive E2E re-test (all 78 tests must still pass)

#### P6.6 — Second locale
- [ ] Choose target locale (Spanish, Portuguese, or German based on market analysis)
- [ ] Create `src/i18n/locales/{locale}.mjs`
- [ ] Translate all 408 message keys
- [ ] Add locale selector to user settings
- [ ] Add `Accept-Language` header detection as default
- [ ] Test: all cockpit views render correctly in new locale

#### P6.7 — AI cost tracking
- [ ] Extend `ai-meter.mjs` to log per-cron-run: total tokens, total cost, per-capability breakdown
- [ ] Store daily AI cost summary in R2: `ai-costs/{date}.json`
- [ ] Add "AI Costs" section to admin dashboard
- [ ] Show: daily/weekly/monthly cost trend, cost per site, cost per capability

#### P6.8 — Remove hardcoded fallbacks
- [ ] Grep all source files for `sc-domain:clodo.dev`
- [ ] Replace with `config.site.url` or `tenant.siteUrl`
- [ ] Grep for other hardcoded domains (clodo.dev, wetechfounders.workers.dev)
- [ ] Replace with configurable values from env/config
- [ ] Test: deploy with different site URL, verify no clodo.dev references leak

---

## 8. Effort & Revenue Summary

| Phase | Focus | Days | Cumulative Days | Revenue Unlocked |
|-------|-------|------|----------------|-----------------|
| **Phase 1** | Revenue Activation | 8.5 | 8.5 | Paid tiers, trials, credit packs |
| **Phase 2** | Agency Sellability | 14-15 | 23 | White-label ($5/mo + per-site), PDF/CSV |
| **Phase 3** | Polish & Retention | 12.5 | 35.5 | Lower churn, higher LTV, security compliance |
| **Phase 4** | Shopify Integration | 17 | 52.5 | Shopify marketplace distribution channel |
| **Phase 5** | Feature Expansion | 21 | 73.5 | Add-on upgrades, competitive moat |
| **Phase 6** | Scale & Enterprise | 25 | 98.5 | Enterprise contracts, international |

**Total estimated effort: ~98.5 engineering days**

### Revenue Model Projections (at 12 months)

| Scenario | Monthly Revenue | Assumptions |
|----------|----------------|-------------|
| **Conservative** | $2,000/mo | 200 free users, 50 paid ($6-$16/mo avg), 0 agencies |
| **Moderate** | $8,000/mo | 500 free, 150 paid ($10/mo avg), 5 agencies (20 sites each) |
| **Aggressive** | $25,000/mo | 1000 free, 400 paid ($12/mo avg), 20 agencies (25 sites each) |

### Quick Reference: What To Work On When

| If you have... | Work on... | Expected outcome |
|----------------|-----------|-----------------|
| 1 week | P1.1 + P1.2 + P1.3 | Users can pay you |
| 2 weeks | Phase 1 complete | Full billing operational |
| 1 month | Phase 1 + Phase 2 | Agencies can buy |
| 2 months | Through Phase 3 | Hardened, retention-optimized product |
| 3 months | Through Phase 4 | Shopify channel open |
| 6 months | Through Phase 6 | Platform-grade product |

---

## 9. Decision Log

Track strategic decisions as they're made.

| Date | Decision | Rationale | Impact |
|------|----------|-----------|--------|
| 2026-03-01 | Position as "diagnostic cockpit", not "SEO toolkit" | Can't compete on keyword DBs and backlink indexes with Semrush/Ahrefs | Avoid feature parity race, own new category |
| 2026-03-01 | Agency white-label as primary growth channel | Architecture built for it (TenantContext, resolveBrand), 12-16 days to sellable | High-margin B2B revenue |
| 2026-03-01 | Phase 1 = billing activation, not new features | All billing infrastructure exists in backend, just needs frontend wiring | Fastest path to revenue |
| 2026-03-01 | Skip skeleton loading states | Progressive hydration already delivers value in the right order (headline first) | Zero effort, no impact on UX |
| 2026-03-01 | Cloudflare Analytics already fully implemented | Deep audit confirmed 1,450+ LOC across 3 source files, 9 GraphQL queries, 3 test suites | Config flag flip, not a build |
| 2026-03-01 | Pricing stays behind auth (`/my/billing`), not public | Experience-first strategy: users connect GSC → use cockpit → then see pricing. `/pricing` redirects to `/my/billing`. | Preserves product discovery flow |
| 2026-03-01 | Tier-gate middleware: apply when routes ship, not before | No export/team/agent-API endpoints exist yet. Applying now adds redundant KV reads. ai-gate already handles AI gating + credits. | Avoid premature complexity, keep ready for Phase 2+ |
| 2026-03-01 | Trial flow fully implemented: auto-trial on first login + paid $1 trial | `oauth-handler.mjs` auto-activates free 14-day trial on first OAuth; billing page offers $1 paid trial as upgrade | Two-path trial: free auto-trial + paid trial for explicit converts |
| 2026-03-01 | Razorpay-first payment strategy | All 3 Razorpay secrets set in production. No Stripe account yet — use `scripts/setup-payment-secrets.ps1` when ready | India-first monetization |
| 2026-03-02 | CF config flag enabled + KPI card rendering | `cloudflare: true` in clodo-dev.json, buildPlatformAnalyticsCard renders visitors/pageviews/requests/bandwidth/threats | P1.5 complete |
| 2026-03-02 | TenantContext.getBrand() with lazy memoization | Avoids circular deps by resolving brand lazily via #brandCache, not in constructor | Clean separation of concerns |
| 2026-03-02 | 4 files kept un-wired for resolveBrand | middleware.mjs + dashboard-actions.mjs use module-scope _BRAND_HOST for CORS; must use platform URL not tenant | Security-correct decision |
| 2026-03-02 | Brand config UI with live preview | Dual color picker (color + hex text), Zod validation, reset-to-defaults, 14 i18n keys | P2.2 complete |
| 2026-03-02 | lifecycle-emails.mjs module-scope BRAND refactored | Converted const → lazy getEmailBrand() with _defaultBrand cache; all 9 builders accept optional brand | P2.7 complete |
| 2026-03-02 | P3.5: Centralized sanitize.mjs replaces 7 duplicates | Single source of truth for escapeHtml + 5 additional sanitizers; re-exports for backward compat | Security hardening, maintenance reduction |
| 2026-03-02 | P3.4: 6-tier global rate limiter | Frozen RATE_LIMIT_TIERS, path-matched before tenant resolution, reuses existing checkRateLimit() | Abuse prevention without perf impact |
| 2026-03-02 | P3.3: Existing workflows updated, not recreated | Workflows already existed; updated Node 18→22, added triggers, fixed duplicate e2e.yml bug | CI/CD hardened, not built from scratch |
| 2026-03-02 | P3.1+P3.2: Tour + banner use different persistence | Tour: localStorage (client-only, no server call). Banner: KV (server-persisted, 1-year TTL) | Tour = low-friction; banner = durable across devices |

---

*This document should be updated as phases are completed and priorities shift.*  
*Cross-reference: `AUDIT_REPORT.md` for the raw gap audit, `docs/strategy/` for original planning documents.*
