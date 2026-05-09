# Visibility Engine — Strategic UX Synthesis

> Research-backed analysis: JTBD framework, competitive landscape, architectural capabilities, and recommended product strategy.

---

## 1. What We Have: Capability Inventory

### 1.1 Diagnostic Depth (60+ Detectors Across 6 Layers)

| Layer | Example Detectors | Unique Quality |
|-------|------------------|----------------|
| **Core SEO** | Missing titles, duplicate meta, thin content, broken canonical | Standard but automated weekly |
| **Technical** | Mobile readiness, HTTPS gaps, sitemap health, robots.txt | Full crawl-based, not sample |
| **E-E-A-T** | Author presence, about page, contact info, trust signals | Rare at this price point |
| **SEO Polish** | Alt text, heading structure, internal linking gaps | Page-level granularity |
| **AEO** | Schema markup, FAQ presence, answer-box readiness | Forward-looking |
| **AI Overview** | AI citation readiness, entity coverage, content comprehensiveness | Almost nobody has this |

**Data shape per insight:**
```
{type, severity, title, description, data, suggestedAction, projectedImpact,
 shareText, agentAction?, pageDetails?[{url, path, whatToDo[], problem, effortTime}]}
```

### 1.2 Agentic Execution Pipeline (Unique in Market)

| Component | What It Does |
|-----------|-------------|
| 14 MCP tools | JSON-RPC over HTTP agent interface at `/api/agent/mcp` |
| 14 executable actions | Low/medium/high risk, spanning meta tag rewrites to content optimization |
| 3 automation modes | MANUAL → SEMI_AUTO → FULL_AUTO (policy-gated) |
| 7-state lifecycle | PROPOSED → APPROVED → EXECUTING → VALIDATING → MEASURED → COMPLETED/REVERTED |
| Impact measurement | Pre/post snapshot, GSC delta calculation, success criteria per action |
| Auto-fix generator | Deterministic fix payloads from insight data (not LLM-generated) |

### 1.3 Multi-Tenant & White-Label Architecture

| Capability | Detail |
|-----------|--------|
| Tenant hierarchy | STANDALONE / MASTER / SUBTENANT |
| Isolation modes | STRICT / MASTER_CONTROLLED / SHARED_AGGREGATES |
| White-label | Full brand customization: colors, logos, domains, email templates |
| Reseller billing | Margin modes: FIXED_MARGIN, PERCENTAGE_MARKUP, CUSTOM_PRICING |
| RBAC | Role-based permissions per tenant |

### 1.4 Multi-Site Support

| Capability | Current State |
|-----------|---------------|
| Property picker | Header dropdown (2+ properties), full page reload on switch |
| Data isolation | Per-site KV keys `user:{email}:selected-site` |
| Portfolio view | Does NOT exist for general users (only Shopify agency dashboard) |
| Cross-site comparison | Not available |

### 1.5 Dashboard Surface (5 Tabs)

| Tab | Purpose | Rendering |
|-----|---------|-----------|
| **Pulse** | Site-level health, weekly diagnosis headlines, trend charts | SSR, all tabs rendered at once |
| **Action** | Quick wins grouped by page path, recommendation lifecycle | DOM visibility toggle |
| **Explore** | Page health cards (0-100 score), keyword data, per-page metrics | `computePageHealth()` |
| **AI** | AI-specific analysis, AEO/entity coverage | Emerging |
| **Growth** | Trend projections, competitive signals | Emerging |

---

## 2. Five Core Jobs (JTBD Framework)

From deep codebase archaeology and mapping user flows:

### Job 1: "Tell me if my site is healthy"
- **Trigger**: Weekly/on-demand
- **Current delivery**: Pulse tab → diagnosis headlines + severity colors
- **Gap**: No page-level health rollup. User sees site-level only but thinks page-by-page.
- **Ideal**: "Your site health is 73. 4 pages need urgent attention. 12 pages improved this week."

### Job 2: "Show me what to fix next"
- **Trigger**: After seeing a problem
- **Current delivery**: Action tab → quick wins grouped by path
- **Gap**: 60+ detector types have NO category taxonomy. No way to say "you have 8 technical issues, 3 content issues, 2 authority issues." Quick wins are flat.
- **Ideal**: Issues grouped by category → sorted by impact → with one-click agent execution.

### Job 3: "Fix it for me (or help me fix it)"
- **Trigger**: After understanding the issue
- **Current delivery**: Agent actions with approve → execute → measure flow
- **Gap**: Agent UI is buried in AI tab. The connection between "here's the problem" (Action tab) and "here's the fix" (AI tab) requires mental context-switching.
- **Ideal**: Fix button lives inline with each recommendation. Approve → agent executes → impact shown.

### Job 4: "Prove the impact"
- **Trigger**: After action is taken (to justify effort to stakeholders/clients)
- **Current delivery**: 7-state lifecycle tracks pre/post metrics
- **Gap**: No unified "before/after" visualization. No exportable proof for clients. No portfolio-level ROI view.
- **Ideal**: "We fixed 14 issues this month → your impressions grew 23% → here's the client report."

### Job 5: "Help me manage multiple sites/clients"
- **Trigger**: Agency/freelancer managing 5-50 sites
- **Current delivery**: Property dropdown with full page reload
- **Gap**: No portfolio dashboard. No cross-site health comparison. No batch operations. Site switching is slow (full SSR re-render).
- **Ideal**: Portfolio view → click into site → see health + actions + impact. Batch approve fixes across sites.

---

## 3. Competitive Landscape

### 3.1 Behemoths

| Player | Moat | What They Do Well | What They Don't Do |
|--------|------|-------------------|-------------------|
| **Semrush** ($130-500/mo) | Data moat: 26B keywords, proprietary crawl index. AI Brand Narrative Tracking (new). 50+ tools. | Breadth king. AI Toolkit for brand monitoring in LLMs. Enterprise sales. | Overwhelming UX. No agentic execution. Reports data, never acts. |
| **Ahrefs** ($99-999/mo) | Backlink index (largest), Site Explorer, Content Explorer. | Deep backlink analysis, intuitive UX for power users. | No AI/AEO analysis. No agentic execution. No white-label. |
| **Moz** ($49-299/mo) | Domain Authority metric (industry standard). | DA/PA scores, local SEO (BrightLocal integration). | Declining relevance. No AI features. No agentic execution. |

### 3.2 Mid-Tier (Direct Competitors)

| Player | Price | Moat | Overlap with Visibility Engine |
|--------|-------|------|-------------------------------|
| **SE Ranking** ($44-191/mo) | White-label + Agency Pack ($69/mo add-on). 20+ tools, MCP API. | HIGH: WL, agency features, audit + rank tracker + content editor. No agentic execution. |
| **SiteGuru** ($49-199/mo) | "Turn SEO chaos into a clear action plan." Prioritized task lists. 6-week free trial. | HIGH: Task-list UX = closest to our Action tab. WL PDF reports. No agentic execution. No AI/AEO layer. |
| **Surfer SEO** (~$89-399/mo) | Content optimization SERP scoring. | MEDIUM: Content-focused only. No site health, no technical audit. No agentic execution. |

### 3.3 Emergent Players (AppSumo/ProductHunt)

| Player | Price | Focus | Threat Level |
|--------|-------|-------|-------------|
| **Blazly** ($79 LTD) | AI mentions + GEO-optimized content publishing | LOW — content-only, no site health |
| **Visby** ($69 LTD) | AI mention tracking + competitor benchmarking + GEO tasks | MEDIUM — tracks AI presence like our AI tab |
| **ClickRank** ($89 LTD, 479 reviews) | Optimize for ChatGPT, Claude, Perplexity, Gemini | MEDIUM — AI search optimization is our AEO layer |
| **Labrika** ($68 LTD) | AI-driven insights + actionable recommendations | MEDIUM — similar diagnosis voice |
| **Screpy** ($59-69 LTD, 900 reviews) | All-in-one monitoring dashboard, AI-based analysis | LOW — monitoring dashboard, not action-oriented |
| **WriterZen** ($79 LTD) | Results-oriented SEO workflow + content marketing | LOW — content/keyword pipeline, not diagnostic |
| **Katteb** ($39 LTD) | SEO articles in brand voice, auto-publish, AI search rank | LOW — content generation, not analysis |

### 3.4 Capability Matrix

| Capability | Semrush | Ahrefs | SE Ranking | SiteGuru | Visby/ClickRank | **Visibility Engine** |
|-----------|---------|--------|------------|----------|----------------|----------------------|
| Site audit / technical SEO | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| Keyword research (own index) | ✅ | ✅ | ✅ | ❌ (GSC only) | ❌ | ❌ (GSC only) |
| Backlink analysis (own index) | ✅ | ✅ | ✅ | ✅ (new) | ❌ | ❌ |
| Content optimization scoring | ✅ | ❌ | ✅ | ✅ | ❌ | ✅ (via insights) |
| E-E-A-T analysis | ❌ | ❌ | ❌ | ❌ | ❌ | **✅** |
| AEO / AI Overview readiness | ✅ (new) | ❌ | ❌ | ❌ | ✅ | **✅** |
| AI Brand Narrative tracking | ✅ (new) | ❌ | ❌ | ❌ | ✅ | ❌ (could add) |
| Prioritized task list UX | ❌ | ❌ | ✅ | **✅** | ❌ | ✅ (Action tab) |
| Diagnostic voice (interpretations) | ❌ | ❌ | ❌ | Partial | ❌ | **✅** |
| Agentic execution (propose→fix→measure) | ❌ | ❌ | ❌ | ❌ | ❌ | **✅** |
| Impact measurement loop | ❌ | ❌ | ❌ | ❌ | ❌ | **✅** |
| White-label multi-tenant | ❌ | ❌ | ✅ | ✅ (reports) | ❌ | **✅** |
| Multi-site portfolio view | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ (gap) |
| Edge-deployed (Cloudflare Workers) | ❌ | ❌ | ❌ | ❌ | ❌ | **✅** |

---

## 4. The Moat: Where No Competitor Lives

No player in the market combines all four of these:

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│   1. DIAGNOSTIC VOICE                                       │
│      Interpretations, not charts. "Your site is losing      │
│      impressions because..." not "Impressions: -12%"        │
│                                                             │
│   2. AGENTIC EXECUTION LOOP                                 │
│      Propose → Approve → Execute → Measure → Prove          │
│      The only tool that ACTS, not just REPORTS               │
│                                                             │
│   3. WHITE-LABEL MULTI-TENANT                               │
│      Full brand customization, reseller billing,             │
│      tenant hierarchy, RBAC                                  │
│                                                             │
│   4. EDGE-NATIVE ARCHITECTURE                               │
│      Cloudflare Workers: global edge, zero cold start,       │
│      embedded in buyer's infrastructure                      │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

**The positioning statement:**

> The only SEO engine that diagnoses your site in plain language, fixes what it finds with your approval, proves the impact in real numbers, and runs on your brand — from the edge.

---

## 5. Strategic Gaps (Must Close)

### Gap 1: No Issue Taxonomy
**Problem**: 60+ detector types are flat. No grouping by Technical / Content / Authority / Keywords / Indexing.
**Impact**: Users can't say "how many technical issues do I have?" — a question every competitor's audit answers.
**Fix**: Add a `category` field to insight schema. Group in Action tab. Enables filtering, dashboard summary.

### Gap 2: No Page-Level Aggregate View
**Problem**: Page data exists in `computePageHealth()` but there's no `/page/{url}` route. User must scan 3 tabs to reconstruct one page's story.
**Impact**: Page-centric thinking (how users actually work) is unsupported.
**Fix**: Add a page-detail view: health score + all insights for that page + keywords + agent actions + impact history.

### Gap 3: No Portfolio/Multi-Site Dashboard
**Problem**: Property switching is full-page-reload. No cross-site comparison or batch operations.
**Impact**: Agencies (the white-label target buyer) have no portfolio management surface.
**Fix**: Portfolio dashboard: site health matrix → click-to-drill → batch approve agent actions.

### Gap 4: Agent UX Is Disconnected from Diagnosis
**Problem**: Diagnosis lives in Action tab, agent execution lives in AI tab. Two separate mental contexts.
**Impact**: The most powerful capability (agentic execution) is hidden behind a tab switch.
**Fix**: Inline "Fix this" button on every actionable insight. Agent approval flow opens as a modal/drawer, not a tab switch.

### Gap 5: No Before/After Proof Visualization
**Problem**: 7-state lifecycle captures pre/post snapshots but they're not rendered as a visual story.
**Impact**: Users can't demonstrate ROI to clients/stakeholders. Undermines the impact measurement moat.
**Fix**: Impact timeline per recommendation: before → action taken → after. Exportable as report section.

### Gap 6: Landing Page Misaligns with Product Reality
**Problem**: 14-section marketing page emphasizes technology layers and API endpoints. Doesn't show what the product actually does for the user.
**Impact**: Conversion loss. The product is better than the landing page communicates.
**Fix**: Restructure around the 5 jobs: "We diagnose → We prioritize → We fix → We prove → We manage."

---

## 6. Recommended Product Strategy

### 6.1 Positioning: "The SEO Engine That Acts"

Every competitor is a **dashboard**. They show data, generate reports, leave execution to the user.

Visibility Engine should position as an **engine** — something that runs, executes, and delivers outcomes.

| Competitor Frame | Visibility Engine Frame |
|-----------------|----------------------|
| "Here are your SEO issues" | "Here are your SEO issues — and we can fix them" |
| "Track your rankings" | "We're improving your rankings — here's what we did" |
| "Content optimization score: 67" | "Your content is missing 3 entities — approve and we'll add them" |
| "Download your report" | "Share your impact report — before/after with real numbers" |

### 6.2 UX Architecture: Three Navigation Paradigms

**Current**: 5 functional tabs (Pulse / Action / Explore / AI / Growth)
**Problem**: Organized by system function, not user mental model

**Recommended restructure into 3 modes:**

```
┌───────────────────────────────────────────────────────┐
│                                                       │
│   MODE 1: OVERVIEW (replaces Pulse)                   │
│   ├── Site health score (0-100)                       │
│   ├── This week: 3 new issues, 2 fixed, impact +12%  │
│   ├── Top 5 pages needing attention                   │
│   ├── Agent activity feed (what was done)             │
│   └── Portfolio summary (if multi-site)               │
│                                                       │
│   MODE 2: WORK (replaces Action + AI)                 │
│   ├── Issues by category (Technical/Content/Authority)│
│   ├── Each issue: diagnosis + "Fix" button            │
│   ├── Agent queue: pending approvals                  │
│   ├── In-progress fixes with status                   │
│   └── Completed with impact measurement               │
│                                                       │
│   MODE 3: DEEP DIVE (replaces Explore + Growth)       │
│   ├── Page detail view (health + issues + keywords)   │
│   ├── Keyword analysis + trends                       │
│   ├── Competitive signals                             │
│   └── Historical timeline                             │
│                                                       │
└───────────────────────────────────────────────────────┘
```

**Why 3 not 5:**
- Maps to natural workflow: Glance → Work → Investigate
- Every tab has a clear job. No overlap.
- Agent execution is embedded in WORK, not a separate tab.

### 6.3 Landing Page Restructure

Replace 14 sections with 5 that map to the JTBD:

| Section | Job | Content |
|---------|-----|---------|
| **1. Hero** | Frame the problem | "Your site has SEO issues. Other tools show you charts. We fix them." |
| **2. The Engine** | Jobs 1-3 in action | Animated/illustrated flow: Diagnose → Prioritize → Fix. Show a real insight → approve button → impact number. |
| **3. Proof** | Job 4 | "Last month across all users: 12,400 issues fixed, avg. +18% impressions." Real aggregate stats if available, or realistic example. |
| **4. For Agencies** | Job 5 + WL | "Run it on your brand. Manage 50 sites from one dashboard. Your clients never see our name." |
| **5. Get Started** | CTA | Single OAuth button. "Connect Google Search Console. First diagnosis in 90 seconds." No enterprise form competing with primary CTA. |

### 6.4 Agentic UX Paradigm

The agentic capability is the single biggest differentiator. Current UX hides it. Recommended approach:

**Principle: "AI proposes, human approves, engine executes, data proves."**

```
Insight Card (anywhere in the UI)
┌──────────────────────────────────────────────┐
│ ⚠️ Missing meta description on /blog/seo-tips │
│                                              │
│ Impact: ~120 impressions/week affected       │
│ Effort: < 1 minute (automated)              │
│                                              │
│ Suggested: "Learn proven SEO tips to boost   │
│  your search rankings and drive organic..."  │
│                                              │
│ [Approve & Fix]  [Edit First]  [Dismiss]     │
└──────────────────────────────────────────────┘

After approval:
┌──────────────────────────────────────────────┐
│ ✅ Fixed: Meta description added to           │
│    /blog/seo-tips                            │
│                                              │
│ Before: (none)                               │
│ After: "Learn proven SEO tips to boost..."   │
│                                              │
│ Measuring impact... check back in 7 days     │
│                                              │
│ 7 days later:                                │
│ 📈 Impressions: 89 → 134 (+51%)              │
│ 📈 CTR: 1.2% → 2.1% (+75%)                  │
└──────────────────────────────────────────────┘
```

This pattern — inline diagnosis → one-click fix → measured outcome — should appear everywhere an actionable insight exists. Not gated behind a tab switch.

### 6.5 Automation Trust Ladder

Users need to build trust with agentic execution. Recommended progressive disclosure:

| Level | Label | UX | Default For |
|-------|-------|----|-------------|
| **1. Manual** | "Show me" | Recommendations only. User must act elsewhere. | New users, first 2 weeks |
| **2. Guided** | "Help me" | Recommendation + "Apply Fix" button. One-at-a-time approval. | After first successful fix |
| **3. Batch** | "Fix these" | Category-level approval. "Fix all 8 missing meta descriptions." | After 5+ successful fixes |
| **4. Autonomous** | "Handle it" | Policy-based auto-execution for low-risk actions. Weekly digest of what was done. | Enterprise, high-trust accounts |

### 6.6 Portfolio View (Agency Unlock)

```
Portfolio Dashboard
┌─────────────────────────────────────────────────────────┐
│ Your 12 Sites                            [+ Add Site]    │
├─────────────────────────────────────────────────────────┤
│ Site           │ Health │ Issues │ Fixed │ Impact │ Trend │
│ clienta.com    │  87    │   3    │  12   │ +23%   │  ↑    │
│ clientb.com    │  64    │  14    │   4   │  +8%   │  ↗    │
│ clientc.com    │  41    │  28    │   1   │  -2%   │  ↘    │
│ ...            │        │        │       │        │       │
├─────────────────────────────────────────────────────────┤
│ [Batch: Fix all low-risk issues across all sites]        │
│ [Export: Monthly client reports]                          │
└─────────────────────────────────────────────────────────┘
```

This is the agency conversion surface. No competitor except Semrush (at 10x the price) offers cross-site health comparison + batch execution.

---

## 7. Competitive Positioning Summary

### Against Semrush/Ahrefs:
"They have the data. We have the engine. They show you 200 charts — we tell you what's wrong and fix it."

### Against SiteGuru:
"They give you a to-do list. We give you a to-do list AND an engine that checks items off."

### Against SE Ranking:
"They're a cheaper Semrush. We're a different category: diagnose-and-fix, not track-and-report."

### Against Visby/ClickRank/Blazly (GEO-focused):
"They track AI mentions. We diagnose AI readiness AND execute the fixes to improve it."

### Against DIY/Freelancer:
"You don't need to be an SEO expert. Connect your site, approve fixes, watch the numbers move."

---

## 8. Implementation Priority (Phase-Gated)

### Phase 1: Close the UX Gaps (Foundation)
1. **Issue taxonomy** — Add `category` to insight schema, group in Action tab
2. **Inline agent UX** — "Fix" button on every actionable insight, modal approval flow
3. **Before/after visualization** — Impact card per completed recommendation
4. **Landing page restructure** — 5-section JTBD-aligned page

### Phase 2: Page-Level Intelligence
5. **Page detail view** — `/page/{url}` route with health + issues + keywords + history
6. **Page health in Overview** — "Top 5 pages needing attention" in Pulse replacement
7. **Issue category summary** — "8 Technical, 3 Content, 2 Authority" in Overview

### Phase 3: Agency Scale
8. **Portfolio dashboard** — Cross-site health matrix
9. **Batch agent operations** — "Fix all low-risk issues across N sites"
10. **Client report export** — Before/after impact PDF with white-label branding
11. **Faster site switching** — Partial re-render instead of full page reload

### Phase 4: Market Expansion
12. **AI Brand Narrative tracking** — Monitor how LLMs discuss the brand (competitive with Visby/Semrush)
13. **Automation trust ladder** — Progressive disclosure from Manual → Autonomous
14. **Agent marketplace** — Community-contributed agent actions beyond the built-in 14

---

## 9. The Niche: Where We Win

```
                    REPORTS DATA          ACTS ON DATA
                    ─────────────────────────────────
                    │                    │            │
    ENTERPRISE      │  Semrush/Ahrefs    │  (nobody)  │
    ($500+/mo)      │                    │            │
                    │                    │            │
                    ├────────────────────┼────────────┤
                    │                    │            │
    MID-MARKET      │  SE Ranking        │ ★ VISIBI- │
    ($50-200/mo)    │  SiteGuru          │   LITY    │
                    │                    │   ENGINE  │
                    ├────────────────────┼────────────┤
                    │                    │            │
    SMB/PROSUMER    │  Screpy, Labrika   │ ★ (also   │
    (LTD/$20-80)    │  AppSumo tools     │   here)   │
                    │                    │            │
                    ─────────────────────────────────
```

The entire right column is empty. Every player in the market stops at reporting.
Visibility Engine occupies the "acts on data" column across mid-market and SMB.

**The niche is: Autonomous SEO execution with human oversight.**

No competitor is building this. The agentic architecture already exists in the codebase.
The gap is purely UX — making the execution loop visible, trustworthy, and seamless.

---

*Generated from deep codebase analysis of 60+ source files + competitive research across 15+ tools.*
*Not implementation code — strategic framework to guide product and UX decisions.*
