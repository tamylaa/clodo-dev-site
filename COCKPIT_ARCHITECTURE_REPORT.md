# Cockpit Architecture — Comprehensive Report

## Table of Contents
1. [System Overview](#1-system-overview)
2. [Tabs & Views](#2-tabs--views)
3. [Data Flow](#3-data-flow)
4. [`__cockpitData` Structure](#4-__cockpitdata-structure)
5. [Client JS Modules & `window.*` Functions](#5-client-js-modules--window-functions)
6. [DOM IDs & CSS Classes](#6-dom-ids--css-classes)
7. [API Endpoints](#7-api-endpoints)
8. [GSC OAuth Flow](#8-gsc-oauth-flow)
9. [Progressive Loading & Streaming](#9-progressive-loading--streaming)
10. [Error States & Error Handling](#10-error-states--error-handling)
11. [Data Integrity Concerns](#11-data-integrity-concerns)
12. [Architecture Diagrams](#12-architecture-diagrams)

---

## 1. System Overview

**Stack:** Cloudflare Workers + Hono framework  
**Rendering:** Server-Side Rendering with optional streaming (chunked `TransformStream`)  
**Storage:** KV (`KV_ANALYTICS`, `KV_HISTORY`, `KV_SESSIONS`), D1 database  
**Auth:** OAuth 2.0 (Google Search Console), session cookies + remember cookies  
**Data Sources:** Google Search Console, Cloudflare Analytics, Firebase/GA4, Vercel, Netlify, Shopify  

### Key Files

| File | Role |
|------|------|
| `src/workers/index-notification.mjs` | Main Hono router — thin entry point, delegates to route modules |
| `src/workers/user-cockpit.mjs` | `/my` route — user's GSC data cockpit |
| `src/workers/cockpit-routes.mjs` | Admin cockpit routes (`/`, `/cockpit`, `/dashboard`) |
| `src/workers/cockpit-data-api.mjs` | `GET /api/my/cockpit-data` — JSON endpoint for client hydration |
| `src/workers/oauth-handler.mjs` | OAuth route handler (`/api/oauth/*`, `/admin/oauth/*`) |
| `src/workers/dashboard-actions.mjs` | `/dashboard/*` — recommendation lifecycle, PageSpeed, weekly missions, AI tools |
| `src/workers/api-routes.mjs` | `/api/*` — action tracking, feedback, analytics, AI engine |
| `src/visualization/cockpit/cockpit-renderer.mjs` | Compute pipeline — raw data → display data |
| `src/visualization/cockpit/cockpit-html-refactored.mjs` | HTML template assembly — builds full page from views |
| `src/visualization/cockpit/cockpit-scripts.mjs` | Client JS entry point — concatenates all 18 modules into IIFE |
| `src/visualization/cockpit/utils/data-helpers.mjs` | Builds `__cockpitData` JSON payload for client |

---

## 2. Tabs & Views

### 2.1 Pulse (`view-pulse`) — `components/pulse-view.mjs` (~1105 lines)

**Purpose:** Glanceable overview — "5-second scan" layer plus expandable depth.

**Sections rendered (in order):**
1. **First-visit banner** — shown once; dismissed via `dismissFirstVisitBanner()`
2. **Alert banner** — warning/critical alerts from `d.diagnosis`; dismissible
3. **Period toggle** — 7-day / 28-day switch; updates KPI display range
4. **PulseLede** — headline sentence + diagnostic paragraph (AI-generated)
5. **GSC delay note** — explains Google's 2-3 day data lag
6. **KPI strip** — 4 cards: Clicks, Impressions, Unconverted Rankings, Avg Position (with delta arrows)
7. **Untapped potential card** — near-miss count + potential click delta
8. **Site health card** — expandable panel with health score + diagnostics
9. **Weekly mission card** — current week's mission with progress bar
10. **Priority cards** — top 3 action priorities (from `d.ranked`)

**Key DOM IDs:** `view-pulse`, `pulse-lede`, `kpi-strip`, `site-health-panel`, `weekly-mission-card`, `pulse-priorities`

### 2.2 Action (`view-action`) — `components/action-view.mjs` (~374 lines)

**Purpose:** Mission control — step-by-step guided task flow with page-by-page drill-down.

**Sections rendered (in order):**
1. **Header + Progress strip** — task count, completion percentage
2. **AI Feedback Hint** — contextual AI suggestion (loaded lazily)
3. **In-progress tasks** — tasks currently being worked (status: `in_progress`)
4. **Today's Mission** — top 3 prioritized recommendations with start buttons
5. **Quick Wins** — low-effort items, external links, one-click start
6. **Full List toggle** — reveals all recommendations with filters
7. **Content Briefs** — AI-generated content briefs list
8. **AI Learning panel** — AI feedback effectiveness display

**Key DOM IDs:** `view-action`, `action-empty`, `action-flow`, `action-title`, `action-meta`, `action-page-cards`, `action-progress-fill`, `action-done`, `action-skip`, `full-list-panel`

### 2.3 Explore (`view-explore`) — `components/explore-view.mjs` (~1030 lines)

**Purpose:** Data laboratory — card-based discovery with 16+ sections.

**Sections rendered (in order):**
1. **Stats bar** — total keywords, total pages, avg position
2. **Traffic Trend chart** — SVG line chart with date axis (skeleton until loaded)
3. **Keyword Opportunity Map** — scatter plot: position vs impressions (skeleton until loaded)
4. **WoW comparison table** — week-over-week click/impression/position deltas
5. **Keyword Ranking Trends** — sparkline mini-charts per keyword
6. **Keyword Table** — sortable table with severity filters + search
7. **Keyword Clusters** — grouped keywords by semantic similarity
8. **Page Dashboard** — per-page performance cards
9. **Health Diagnostic** — site-level health findings
10. **Intent Distribution** — pie/bar chart of query intent types
11. **Device Breakdown** — mobile vs desktop performance
12. **Indexing & Crawl** — Google indexing status, crawl stats
13. **Competitor Leaderboard** — SERP competitor analysis
14. **Geographic Reach** — country-level click/impression data
15. **Intent Mismatches** — queries where content doesn't match user intent
16. **Core Web Vitals** — PageSpeed/LCP/FID/CLS metrics with test button
17. **Domain Authority** — backlink metrics, referring domains
18. **Platform Analytics** — Cloudflare/Firebase/Vercel/Netlify/Shopify data

**Key DOM IDs:** `view-explore`, `explore-stats-bar`, `explore-traffic-trend`, `explore-keyword-map`, `explore-wow-table`, `explore-sparklines`, `explore-keyword-table`, `explore-clusters`, `explore-pages`, `explore-health`, `explore-intent`, `explore-device`, `explore-indexing`, `explore-competitors`, `explore-geo`, `explore-intent-mismatch`, `explore-vitals`, `explore-authority`, `explore-platform`

### 2.4 AI (`view-ai`) — `components/ai-view.mjs` (~614 lines)

**Purpose:** AI intelligence hub — chat, forecasts, content rewrites, depth analysis.

**Sections rendered (in order):**
1. **AI Briefing** — 4 blocks: Situation, Change Since Last Visit, The One Thing To Do, Risks & Outlook
2. **AI Chat** — conversational interface for asking questions about site data
3. **Content Rewrites** — list of AI-suggested title/description rewrites with accept/reject
4. **Forecasts** — click/impression predictions over next 4 weeks
5. **Content Depth Analysis** — per-page content quality scoring

**Key DOM IDs:** `view-ai`, `ai-briefing`, `ai-chat-messages`, `ai-chat-input`, `ai-rewrites-list`, `ai-forecasts`, `ai-content-depth`

---

## 3. Data Flow

### 3.1 Server-Side Pipeline

```
Request → Hono Router → Route Handler → Data Fetch → Compute Pipeline → HTML Render → Response
```

**Detailed flow for `/my` (user cockpit):**

1. **Session check** — cookie `__vis_session` → KV lookup `sess:{sessionId}` → extract `email`
2. **OAuth token** — KV lookup `user:{email}:oauth:gsc:tokens` → validate/refresh if expired
3. **GSC site resolution** — `user:{email}:oauth:gsc:site` → verified site URL
4. **Cache check** — KV lookup `user:{email}:latest-consolidated` (4-hour TTL)
   - **Cache hit:** use cached `consolidatedData`
   - **Cache miss on first visit:** show loading interstitial, kick off background fetch via `waitUntil()`
   - **Cache miss on refresh:** fetch fresh data inline
5. **Multi-source enrichment** — opportunities, clusters, AI results, backlinks, content briefs (loaded in parallel)
6. **`computeCockpitData(analyticsData)`** — CPU-intensive insight engine (in `cockpit-renderer.mjs`)
7. **`streamRenderCockpit()` or `renderCockpit()`** — HTML assembly via view components
8. **Inject `__cockpitData`** — JSON payload embedded in `<script>` tag

### 3.2 Client-Side Hydration

```
DOMContentLoaded → initializeProgressiveLoading() → renderExploreCharts() → freshnessPolling()
```

The client reads `window.__cockpitData` (injected during SSR) and uses it to:
- Render interactive charts (traffic trend SVG, scatter plots, sparklines)
- Power the AI chat with context data
- Enable filtering, search, and sorting of keyword/page tables
- Drive the action task flow with progress tracking

### 3.3 `computeCockpitData()` Input → Output

**Input:** `analyticsData` object with keys:
- `consolidatedData`, `opportunities`, `trends`, `clusters`
- `aiResult`, `recommendationBatches`, `contentAudit`, `contentRewrites`
- `intentAnalysis`, `serpAnalysis`, `indexingResults`, `anomalyResults`
- `aiEngineStatus`, `impactData`, `predictions`, `pageSpeed`
- `backlinks`, `contentBriefs`, `backlinkTrends`
- `weeklyMissionState`, `branding`, `tenantInfo`

**Output:** ~50-key object including:
- `health`, `kpis`, `ranked`, `quickWins`, `progress`, `meta`
- `allInsights`, `aiRecs`, `recStatusEntries`
- `scatterData`, `sparklineData`, `geoData`
- `siteStats`, `keywordTrends`, `verdict`, `findings`
- `contentAudit`, `contentRewrites`, `aiEngineStatus`
- `aiForecasts`, `aiSummary`, `impactData`
- `kpiTrend`, `wowDeltas`, `actionEvents`, `geoOpportunities`
- `intentAnalysis`, `serpAnalysis`, `indexingResults`
- `pageData`, `contentInsights`, `opportunities`, `consolidatedData`
- `pageSpeed`, `backlinks`, `backlinkTrends`, `contentBriefs`
- `timeContext`, `periodKPIs`, `diagnosis`, `anomalyResults`
- `siteHealth`, `page1ZeroClickCount`, `page1ZeroClickCountPrev`
- `nearMissCount`, `potentialDelta`
- `weeklyAggregates`, `siteTier`, `weeklyMissionState`
- `sessionState`, `appState`

---

## 4. `__cockpitData` Structure

Built by `buildClientDataJSON(d)` in `utils/data-helpers.mjs`. This is a **lean subset** of the full computed data — only fields consumed by client-side JS.

```javascript
window.__cockpitData = {
  ranked: [                     // Array of recommendation objects
    {
      id,                       // Unique recommendation ID
      title,                    // Display title
      severity,                 // "critical" | "warning" | "info"
      effort,                   // "low" | "medium" | "high"
      category,                 // Category label
      status,                   // "pending" | "in_progress" | "completed" | "dismissed"
      url,                      // Target page URL
      why,                      // Why this matters (explanation text)
      actions,                  // Array of action step strings
      expectedOutcome,          // Expected outcome description
      whatDoneLooksLike,        // Definition of done
      pages,                    // Array of affected page objects
      similarPages              // Array of similar pages for pattern application
    }
  ],
  scatter: [...],               // Scatter plot data points [{query, position, impressions, clicks}]
  geo: [...],                   // Geographic data [{country, clicks, impressions, ctr, position}]
  sparklines: {...},            // Keyword sparkline data {keyword: [dailyValues...]}
  health: {                     // Site health score and breakdown
    score,                      // 0-100
    components: {...}           // Individual component scores
  },
  kpis: {                       // Key Performance Indicators
    clicks, impressions,
    position, ctr,
    clicksDelta, impressionsDelta,
    positionDelta, ctrDelta
  },
  meta: {                       // Metadata about the data
    lastUpdated,                // ISO timestamp
    period,                     // "7d" | "28d"
    siteUrl                     // GSC site URL
  },
  siteStats: {...},             // Aggregate site statistics
  keywordTrends: {...},         // Keyword trending data
  contentRewrites: [...],       // AI content rewrite suggestions
  aiForecasts: {                // AI-generated forecasts
    situation,                  // Current situation summary
    theOneThing,                // Top priority recommendation
    overallOutlook,             // Risk/opportunity outlook
    predictions: [...]          // Click/impression predictions
  },
  kpiTrend: [...],              // Historical KPI trend data
  actionEvents: [...],         // Action event history
  diagnosis: {                  // AI diagnostic summary
    headline,                   // One-line summary
    paragraph,                  // Detailed diagnostic text
    alerts: [...]               // Array of alert objects
  }
}
```

---

## 5. Client JS Modules & `window.*` Functions

All modules live in `src/visualization/cockpit/modules/`. Each exports a `get*Code()` function returning a JS string. These are concatenated by `cockpit-scripts.mjs` → `getCockpitJS()` into a single IIFE.

### 5.1 Module Index

| # | Module | File | Purpose |
|---|--------|------|---------|
| 1 | theme | `theme.mjs` | Dark/light mode toggle, system preference detection |
| 2 | ui | `ui.mjs` | Shared UI utilities — toasts, modals, copy, escape, sanitize |
| 3 | api | `api.mjs` | `callAPI()` wrapper — fetch + auth + error handling + retry |
| 4 | keyboard | `keyboard.mjs` | Keyboard shortcuts: 1-4 switch tabs, ESC close modals |
| 5 | navigation | `navigation.mjs` | Tab switching, cross-tab deep linking, section scrolling |
| 6 | actions | `actions.mjs` | Action task flow — start, step toggle, done/skip, pattern apply |
| 7 | explore-charts | `explore-charts.mjs` | SVG chart rendering — traffic trend, scatter plot, mini trends |
| 8 | ai | `ai.mjs` | AI chat, content rewrites, forecasts, generate/load operations |
| 9 | lifecycle | `lifecycle.mjs` | Lifecycle summary, AI learning panel, AI feedback hint |
| 10 | full-list | `full-list.mjs` | Full recommendation list — toggle, multi-dimension filtering |
| 11 | progress-notes | `progress-notes.mjs` | Progress note modal — add notes to tasks |
| 12 | progressive-loading | `progressive-loading.mjs` | Deferred chart rendering, intersection observer triggers |
| 13 | pagespeed | `pagespeed.mjs` | PageSpeed test trigger, custom URL test, trend loading |
| 14 | period-toggle | `period-toggle.mjs` | 7-day / 28-day period switch for KPI display |
| 15 | export | `export.mjs` | Export menu — print, JSON download, share URL |
| 16 | content-crawl | `content-crawl.mjs` | Trigger content crawl from cockpit |
| 17 | impact-checkin | `impact-checkin.mjs` | Impact check-in cards — dismiss or apply to similar |
| 18 | freshness-poll | `freshness-poll.mjs` | Background polling for data freshness + banner |

### 5.2 Complete `window.*` Function Registry

#### Theme (`theme.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `toggleCockpitTheme` | `()` | Toggle dark/light mode, persist to localStorage |

#### UI (`ui.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `openNoteModal` | `(id)` | Open progress note modal for a task |
| `closeNoteModal` | `()` | Close the note modal |
| `submitNote` | `()` | Submit the note text via API |
| `showToast` | `(msg, duration?)` | Show ephemeral toast notification |
| `celebrate` | `()` | Trigger confetti/celebration animation |
| `copyText` | `(text)` | Copy string to clipboard |
| `copySibling` | `(el)` | Copy the text content of el's previous sibling |
| `escH` | `(str)` | HTML-escape a string (XSS protection) |
| `rwStr` | `(val)` | Safe string coercion (null → '') |
| `toggleDataAttribution` | `()` | Toggle the data source attribution tooltip |
| `toggleSiteHealthPanel` | `()` | Expand/collapse site health detail panel |
| `expandWeeklyMission` | `()` | Expand the weekly mission card |
| `completeWeeklyMission` | `()` | Mark the weekly mission as completed |
| `dismissAlert` | `(index)` | Dismiss an alert banner by index |
| `dismissFirstVisitBanner` | `()` | Dismiss the first-visit welcome banner |
| `triggerManualRefresh` | `()` | Trigger a manual data refresh |

#### API (`api.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `callAPI` | `(method, url, body, callback)` | Authenticated fetch wrapper with error handling |
| `triggerRefresh` | `()` | POST to `/dashboard/trigger-refresh` |

#### Keyboard (`keyboard.mjs`)
| Event | Keys | Purpose |
|-------|------|---------|
| `keydown` listener | `1`, `2`, `3`, `4` | Switch to Pulse/Action/Explore/AI tab |
| `keydown` listener | `Escape` | Close any open modal |

#### Navigation (`navigation.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `switchView` | `(viewName)` | Switch to named tab (pulse/action/explore/ai) |
| `switchViewWithContext` | `(viewName, context)` | Switch tab + pass context data |
| `scrollToSection` | `(sectionId)` | Smooth scroll to a section within current view |
| `getSectionId` | `(name)` | Resolve a friendly name to a DOM section ID |
| `createCrossTabLink` | `(view, section, label)` | Generate an `<a>` that switches tab + scrolls |
| `createActionTaskLink` | `(id, label)` | Generate link to start a specific action task |
| `createExploreKeywordLink` | `(keyword, label)` | Generate link to Explore tab filtered to keyword |
| `createFixThisLink` | `(id, label)` | Generate link to start fixing a specific issue |

#### Actions (`actions.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `startPriority` | `(id)` | Start a priority task — opens action flow with page-by-page drill-down |
| `startQuickWin` | `(insightId, url)` | Start a quick-win — opens external URL + records start |
| `toggleStep` | `(key, el)` | Toggle a step checkbox in the action flow |
| `actionDonePage` | `()` | Mark current page as done, advance to next |
| `actionSkipPage` | `()` | Skip current page, advance to next |
| `applyPatternToSimilar` | `()` | Apply the completed pattern's fix to all similar pages |
| `dismissPattern` | `()` | Dismiss the pattern suggestion |
| `_updateDashboardStatus` | `(id, status)` | Internal: update a recommendation's status in DOM |
| `exitActionView` | `()` | Exit the action drill-down, return to action list |

#### Explore Charts (`explore-charts.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `forceRerenderExploreCharts` | `()` | Force re-render of all explore charts |
| `filterExplore` | `(severity, btn)` | Filter explore table by severity |
| `filterExploreStatus` | `(status, btn)` | Filter explore table by status |
| `searchExplore` | `(text)` | Free-text search within explore table |
| `renderMiniTrendChart` | `()` | Render compact sparkline trend chart |
| `setChartRange` | `(rangeDays)` | Set traffic chart time range (7/14/28/90) |
| `setChartView` | `(mode)` | Switch chart between absolute/change view |
| `renderExploreCharts` | `()` | Main chart rendering entry point |

#### AI (`ai.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `initializeAIChat` | `()` | Initialize the AI chat interface |
| `sendAIChat` | `()` | Send a message in the AI chat |
| `askAISuggestion` | `(suggestion)` | Send a pre-built AI suggestion |
| `generateContentRewrites` | `()` | Trigger AI content rewrite generation |
| `generateForecasts` | `()` | Trigger AI forecast generation |
| `loadForecasts` | `()` | Load cached forecasts from API |
| `loadContentRewrites` | `()` | Load cached content rewrites from API |
| `acceptRewrite` | `(id)` | Accept an AI content rewrite |
| `rejectRewrite` | `(id)` | Reject an AI content rewrite |

#### Lifecycle (`lifecycle.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `loadLifecycleSummary` | `()` | Load action lifecycle summary from API |
| `_loadAILearningOnce` | `()` | One-time load of AI learning/effectiveness data |
| `_renderAIFeedbackHint` | `(data)` | Render contextual AI feedback hint |
| `_renderAILearningPanel` | `(data)` | Render AI learning panel with feedback stats |

#### Full List (`full-list.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `toggleFullList` | `()` | Toggle visibility of full recommendation list |
| `filterOpportunities` | `(severity)` | Filter by severity: critical/warning/info |
| `filterBySearch` | `(text)` | Free-text filter |
| `filterByEffort` | `(effort)` | Filter by effort level |
| `filterByCategory` | `(category)` | Filter by category |
| `_applyAllFilters` | `()` | Internal: combine all active filters |

#### Progress Notes (`progress-notes.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `addProgressNote` | `(id, note)` | Add a progress note to a task |

#### Progressive Loading (`progressive-loading.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `initializeProgressiveLoading` | `()` | Set up IntersectionObserver for deferred chart rendering |

#### PageSpeed (`pagespeed.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `retestPageSpeed` | `()` | Trigger PageSpeed re-test for the site |
| `testCustomUrl` | `()` | Test a custom URL for PageSpeed |
| `loadPageSpeedTrends` | `()` | Load historical PageSpeed data |

#### Period Toggle (`period-toggle.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `switchPeriod` | `(period)` | Switch between 7d/28d KPI display period |

#### Export (`export.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `openExportMenu` | `()` | Open the export dropdown menu |
| `closeExportMenu` | `()` | Close the export dropdown |
| `exportPrint` | `()` | Print the cockpit via `window.print()` |
| `exportJSON` | `()` | Download cockpit data as JSON file |
| `shareURL` | `()` | Copy shareable URL to clipboard |

#### Content Crawl (`content-crawl.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `triggerContentCrawl` | `()` | POST to `/dashboard/crawl-content` to trigger crawl |

#### Impact Check-In (`impact-checkin.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `dismissCheckIn` | `(id)` | Dismiss an impact check-in card |
| `applyToSimilar` | `(id)` | Apply impact fix to similar pages |

#### Freshness Poll (`freshness-poll.mjs`)
| Function | Signature | Purpose |
|----------|-----------|---------|
| `dismissFreshnessBanner` | `()` | Dismiss the data freshness banner |

### 5.3 Internal `window.__*` State Variables

| Variable | Set By | Purpose |
|----------|--------|---------|
| `window.__cockpitData` | SSR injection | Client data payload |
| `window.__exploreLoaded` | explore-charts | Guard for one-time chart init |
| `window.__lastExploreDataHash` | explore-charts | Avoid redundant re-renders |
| `window.__chartCoords` | explore-charts | Cached chart coordinate data |
| `window.__chartAnnotations` | explore-charts | Cached chart annotations |
| `window.__chartIsChangeView` | explore-charts | Current chart view mode |
| `window.__completionTimer` | actions | Timer for completion celebration delay |
| `window._aiLearnLoaded` | lifecycle | Guard for one-time AI learning load |

---

## 6. DOM IDs & CSS Classes

### 6.1 Top-Level Structure
- `#cockpit-container` — outermost wrapper
- `#cockpit-header` — site name, nav tabs, theme toggle
- `#cockpit-nav` — tab navigation bar
- `#view-pulse`, `#view-action`, `#view-explore`, `#view-ai` — tab content areas
- `#cockpit-footer` — mobile bottom nav + attribution

### 6.2 Key DOM Elements by Module

| Element | View | Purpose |
|---------|------|---------|
| `#pulse-lede` | Pulse | Headline + diagnostic text |
| `#kpi-strip` | Pulse | KPI card container |
| `#site-health-panel` | Pulse | Expandable health details |
| `#weekly-mission-card` | Pulse | Weekly mission with progress |
| `#action-flow` | Action | Active task drill-down container |
| `#action-empty` | Action | "No tasks" empty state |
| `#action-page-cards` | Action | Page-by-page card carousel |
| `#full-list-panel` | Action | Full recommendation list |
| `#explore-traffic-trend` | Explore | Traffic trend chart container |
| `#explore-keyword-map` | Explore | Scatter plot container |
| `#ai-chat-messages` | AI | Chat message list |
| `#ai-chat-input` | AI | Chat text input |
| `#ai-rewrites-list` | AI | Content rewrite cards |
| `#ai-forecasts` | AI | Forecast display |
| `#toast-container` | Global | Toast notification stack |
| `#note-modal` | Global | Progress note modal overlay |

### 6.3 View-Switching CSS
Views use `.active` class on the `[data-view]` element. Tab buttons use `.tab-active`.

```css
.view-section { display: none; }
.view-section.active { display: block; }
```

---

## 7. API Endpoints

### 7.1 Page Routes

| Method | Path | Handler | Purpose |
|--------|------|---------|---------|
| GET | `/` | `cockpit-routes.mjs` | Admin cockpit (streamed HTML) |
| GET | `/cockpit` | `cockpit-routes.mjs` | Admin cockpit (alias) |
| GET | `/dashboard` | `cockpit-routes.mjs` | Legacy full dashboard |
| GET | `/my` | `user-cockpit.mjs` | User's GSC cockpit |
| GET | `/my/settings` | `user-cockpit.mjs` | User settings page |
| POST | `/my/settings` | `user-cockpit.mjs` | Update user settings |
| GET | `/my/logout` | `user-cockpit.mjs` | Logout + clear session |
| POST | `/my/quick-login` | `user-cockpit.mjs` | Quick login with email |
| GET | `/my/forget` | `user-cockpit.mjs` | GDPR data deletion |
| POST | `/my/enterprise` | `user-cockpit.mjs` | Enterprise tier upgrade |
| GET | `/my/billing` | billing routes | Billing page |
| POST | `/my/billing/checkout` | billing routes | Create checkout session |
| POST | `/my/billing/verify` | billing routes | Verify payment |
| POST | `/my/billing/coupon` | billing routes | Apply coupon |
| POST | `/my/billing/portal` | billing routes | Customer portal redirect |

### 7.2 Static Assets

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/cockpit.css` | Cockpit stylesheet (cache-busted) |
| GET | `/cockpit.js` | Cockpit JavaScript (cache-busted) |

### 7.3 Dashboard Action Routes (`dashboard-actions.mjs`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/dashboard/freshness` | Check data freshness |
| GET/POST | `/dashboard/actions/progress-state/:id` | Get/set page-level progress state |
| GET/POST | `/dashboard/weekly-mission/state` | Get/set weekly mission state |
| POST | `/dashboard/actions/start/:id` | Mark recommendation as started |
| POST | `/dashboard/actions/progress/:id` | Update recommendation progress |
| POST | `/dashboard/actions/complete/:id` | Mark recommendation as completed |
| POST | `/dashboard/actions/dismiss/:id` | Dismiss a recommendation |
| GET | `/dashboard/actions/lifecycle/:id` | Get lifecycle history for recommendation |
| GET | `/dashboard/actions/timeline/:id` | Get timeline events for recommendation |
| GET | `/dashboard/actions/summary` | Get action summary / next priority |
| POST | `/dashboard/pagespeed-test` | Trigger PageSpeed test |
| GET | `/dashboard/pagespeed-history` | Get PageSpeed history |
| POST | `/dashboard/classify-intents` | Classify query intents via AI |
| POST | `/dashboard/crawl-content` | Trigger content crawl |
| POST | `/dashboard/trigger-analysis` | Trigger full analysis pipeline |
| POST | `/dashboard/trigger-refresh` | Trigger data refresh |
| POST | `/dashboard/reset` | Reset all dashboard state |
| POST | `/dashboard/test-ai-engine` | Test AI engine connectivity |
| POST | `/dashboard/ai-check` | AI health check |
| POST | `/dashboard/ai-intent` | AI intent classification |
| POST | `/dashboard/ai-anomaly` | AI anomaly detection |
| POST | `/dashboard/ai-cluster` | AI keyword clustering |
| POST | `/dashboard/ai-chat` | AI chat message |
| POST | `/dashboard/ai-rewrite` | AI content rewrite |
| POST | `/dashboard/ai-refine` | AI rewrite refinement |
| POST | `/dashboard/ai-forecast` | AI forecast generation |

### 7.4 API Action Routes (`api-routes.mjs`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/actions/recommendations` | Get all recommendations |
| POST | `/api/actions/view/:id` | Record recommendation view |
| POST | `/api/actions/act/:id` | Record action taken |
| POST | `/api/actions/complete/:id` | Complete a recommendation |
| POST | `/api/actions/dismiss/:id` | Dismiss a recommendation |
| GET | `/api/actions/impact` | Get impact metrics |

### 7.5 API Feedback Routes (`api-routes.mjs`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/feedback/effectiveness` | Get AI effectiveness metrics |
| GET | `/api/feedback/impact/:id` | Get impact for specific recommendation |
| GET | `/api/feedback/quality` | Get recommendation quality metrics |
| GET | `/api/feedback/anomalies` | Get detected anomalies |
| GET | `/api/feedback/learning-memory` | Get AI learning memory |
| POST | `/api/feedback/dismiss-checkin` | Dismiss an impact check-in |
| POST | `/api/feedback/apply-to-similar` | Apply fix to similar pages |

### 7.6 API Analytics Routes (`api-routes.mjs`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/analytics/overview` | Get analytics overview |
| GET | `/api/analytics-consolidated` | Get full consolidated analytics |
| POST | `/api/analytics/analyze` | Trigger analysis |
| GET | `/api/analytics/templates` | Get analysis templates |

### 7.7 API AI Routes (`api-routes.mjs`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/ai/status` | Get AI engine status |
| POST | `/api/ai/chat` | Send AI chat message |
| GET | `/api/ai/content-rewrites` | Get cached content rewrites |
| POST | `/api/ai/generate-rewrites` | Generate new content rewrites |
| POST | `/api/ai/approve-rewrite` | Approve a content rewrite |
| POST | `/api/ai/reject-rewrite` | Reject a content rewrite |
| GET | `/api/ai/forecasts` | Get cached forecasts |
| POST | `/api/ai/generate-forecasts` | Generate new forecasts |
| POST | `/api/ai/generate-schema` | Generate structured data schema |

### 7.8 OAuth Routes (`oauth-handler.mjs`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/oauth/google/initiate` | Start OAuth flow — returns `{authUrl, state}` |
| GET/POST | `/api/oauth/google/callback` | Handle OAuth callback — exchange code for tokens |
| GET | `/api/oauth/google/status` | Check OAuth connection status |
| POST | `/api/oauth/google/disconnect` | Disconnect GSC OAuth tokens |
| GET | `/api/oauth/google/sites` | List user's verified GSC sites |
| GET | `/api/oauth/google/gsc-data` | Fetch GSC data for connected site |
| POST | `/api/oauth/apikey-connect` | Connect via API key (alternative) |

### 7.9 Other Routes

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/my/cockpit-data` | JSON endpoint for client hydration (4h cache) |
| GET | `/health` | Health check endpoint |
| POST | `/trigger` | Webhook trigger for CI/scheduled tasks |

---

## 8. GSC OAuth Flow

### 8.1 Flow Sequence

```
User clicks "Connect GSC" button
  ↓
GET /api/oauth/google/initiate?provider=gsc&returnUrl=/my
  → Generate random state token
  → Store state in KV: oauth:state:{state} (5-min TTL)
  → Build Google OAuth URL with scopes:
    - https://www.googleapis.com/auth/webmasters.readonly
  → Return {authUrl, state} (or HTML auto-redirect)
  ↓
User consents on Google's OAuth screen
  ↓
Google redirects to GET /api/oauth/google/callback?code=...&state=...
  → Validate state token from KV
  → Exchange code for tokens via Google token endpoint
  → Fetch user email from Google userinfo endpoint
  → Store tokens in KV: user:{email}:oauth:gsc:tokens (TTL: TTL.OAUTH_TOKEN)
  → Create session in KV: sess:{sessionId} (TTL: 24h)
  → Set cookies: __vis_session (session), __vis_remember (30d)
  → Store site-scoped copy: {siteId}:oauth:gsc:tokens
  → HTML redirect to returnUrl (/my)
  ↓
Subsequent requests to /my
  → Read session cookie → lookup KV session → get email
  → Read tokens from KV: user:{email}:oauth:gsc:tokens
  → If token expired: refresh using refresh_token → update KV
  → If refresh fails: show "Reconnect" prompt
  → Use access_token to call GSC API
```

### 8.2 Token Storage

| KV Key Pattern | TTL | Content |
|----------------|-----|---------|
| `oauth:state:{state}` | 5 min | State token for CSRF protection |
| `user:{email}:oauth:gsc:tokens` | `TTL.OAUTH_TOKEN` | `{access_token, refresh_token, expiry_date, email, scope}` |
| `{siteId}:oauth:gsc:tokens` | `TTL.OAUTH_TOKEN` | Site-scoped copy of tokens |
| `sess:{sessionId}` | 24h | `{email, created, siteId}` |
| `user:{email}:oauth:gsc:site` | long-lived | Selected GSC site URL |

### 8.3 Known Bug Fixes (documented in code)

1. **#1:** `const` → `let` for token variable that gets reassigned during refresh
2. **#2:** Prototype chain preservation when spreading tenant context via `Object.create()`
3. **#4:** JSON response → HTML redirect for OAuth callback (browsers can't follow JSON redirects)
4. **#5:** Null email handling — graceful error when Google userinfo returns no email

---

## 9. Progressive Loading & Streaming

### 9.1 Server-Side Streaming

`streamRenderCockpit()` in `cockpit-renderer.mjs` uses a `TransformStream` to stream HTML in chunks:

1. **Chunk 1 (immediate):** `<head>` with critical CSS, meta tags, preload hints
2. **Chunk 2 (after compute):** `<body>` opening + header
3. **Chunk 3-6:** Each view section (Pulse, Action, Explore, AI) as a separate chunk
4. **Chunk 7:** Footer, `<script>` with `__cockpitData`, client JS bundle
5. **Close stream**

This gives the user a visible page within ~100ms while data computation continues in the background.

### 9.2 Client-Side Progressive Loading (`progressive-loading.mjs`)

Uses `IntersectionObserver` to defer expensive chart rendering:

```javascript
DOMContentLoaded
  → initializeProgressiveLoading()
    → Register IntersectionObserver on chart skeleton elements
    → When skeleton scrolls into viewport:
      → Replace skeleton with actual chart
      → renderExploreCharts() for traffic trend + scatter plot
      → renderMiniTrendChart() for sparklines
```

**Skeleton elements:** Traffic Trend and Keyword Opportunity Map show CSS skeleton animations until charts are rendered.

### 9.3 Loading Interstitial (First Visit)

On the user's very first visit to `/my` (no cached data):
1. Server returns a **loading interstitial page** with spinner animation
2. Background: `waitUntil()` kicks off GSC data fetch + AI enrichment
3. Page auto-refreshes after ~10 seconds (or polls via freshness endpoint)
4. Subsequent visits: KV cache serves data within 4-hour TTL

### 9.4 Freshness Polling (`freshness-poll.mjs`)

After initial page load, polls `GET /dashboard/freshness` every 30 seconds:
- If data has been updated since page load → shows a "New data available" banner
- Banner has a "Refresh" button and a "Dismiss" button
- Only polls for a limited time (stops after ~5 minutes)

---

## 10. Error States & Error Handling

### 10.1 Auth Errors

| State | Handling |
|-------|----------|
| No session cookie | Redirect to login / OAuth initiate |
| Expired session | Clear cookies, redirect to login |
| Expired OAuth token | Auto-refresh via refresh_token |
| Refresh token failed | Show "Reconnect GSC" prompt with re-auth button |
| No verified GSC sites | Show "No sites found" message with instructions |
| Site not found in GSC | Show "Site not verified" error |
| Null email from Google | Show error + log for debugging |

### 10.2 API Errors

| Error | Client Handling |
|-------|----------------|
| `401 Unauthorized` | Redirect to login page |
| `403 Forbidden` | Show "Access denied" toast |
| `404 Not Found` | Show "Resource not found" toast |
| `429 Rate Limited` | Show "Too many requests, try again later" toast |
| Network error | Show "Network error, retrying..." + automatic retry (up to 3x) |
| AI engine offline | Show degraded AI tab with "AI unavailable" message |
| Google API 401/403 | Trigger token refresh; if fails, show reconnect prompt |

### 10.3 Data Errors

| State | Handling |
|-------|----------|
| Cache miss | Show loading interstitial (first visit) or fetch inline |
| Empty GSC data | Show "No data yet" message (new sites need 48-72h) |
| Partial data | Graceful degradation — sections with no data show "No data available" |
| AI computation failure | Catch error, return empty AI sections, log error |
| Multi-source fetch failure | Each source is independent; failures are logged but don't block render |

### 10.4 Client-Side Error Handling

`callAPI()` in `api.mjs` wraps all fetch calls with:
- Timeout handling (default 30s)
- HTTP status code checking
- JSON parse error catching
- Callback-based error propagation
- Toast notifications for user-facing errors

---

## 11. Data Integrity Concerns

### 11.1 KV Eventual Consistency

**Risk:** On disconnect → reconnect, the old token in KV may be served for a brief window due to KV's eventual consistency model.
**Mitigation:** Token writes include an in-memory token bundle that's used immediately after write, before KV propagation.

### 11.2 Prototype Chain Stripping

**Risk:** When spreading tenant context objects (`{...tenant}`), the prototype chain is lost, causing methods to be undefined.
**Mitigation:** Bug fix #2 uses `Object.create()` to preserve the prototype chain.

### 11.3 Cross-Site Data Leakage

**Risk:** A user with multiple GSC sites could see data from the wrong site.
**Mitigation:** Site-scoping guard in `user-cockpit.mjs` validates that the requested data matches the user's selected site. KV keys are prefixed with `user:{email}:` for user-scoped isolation.

### 11.4 Stale AI Cache

**Risk:** AI-generated forecasts and rewrites could become stale and misleading.
**Mitigation:** 6-hour staleness check — AI data older than 6 hours triggers a background regeneration. Client shows "Last updated" timestamp.

### 11.5 Race Conditions on Action State

**Risk:** Simultaneous "done" and "skip" clicks could create inconsistent state.
**Mitigation:** Server-side action handlers use read-modify-write with KV `put()` — but KV doesn't support atomic CAS, so there's a small window. Impact is low (worst case: a task shows wrong status until next page load).

### 11.6 Token Expiry During Long Sessions

**Risk:** If a user leaves the tab open for hours, the access token may expire mid-session.
**Mitigation:** `callAPI()` intercepts 401 responses and triggers a silent token refresh before retrying the request.

### 11.7 `__cockpitData` Size

**Risk:** Large sites with thousands of keywords could produce very large `__cockpitData` payloads, impacting page load.
**Mitigation:** `buildClientDataJSON()` creates a lean subset — only client-consumed fields are included. The `ranked` array is mapped to only essential properties.

---

## 12. Architecture Diagrams

### 12.1 Request Flow

```
Browser Request
     │
     ▼
┌─────────────────────────┐
│  Cloudflare Worker       │
│  (index-notification.mjs)│
│         Hono Router      │
└────────────┬────────────┘
             │
     ┌───────┼───────┬──────────┬──────────┐
     ▼       ▼       ▼          ▼          ▼
  /my    /dashboard  /api/*  /dashboard/*  /api/oauth/*
     │       │        │         │            │
     ▼       ▼        ▼         ▼            ▼
  user-    cockpit-  api-    dashboard-    oauth-
  cockpit  routes    routes  actions       handler
     │       │
     ▼       ▼
  ┌──────────────────────┐
  │  cockpit-renderer    │
  │  computeCockpitData()│
  └──────────┬───────────┘
             │
             ▼
  ┌──────────────────────┐
  │  cockpit-html        │
  │  buildCockpitHTML()  │
  │  streamCockpitHTML() │
  └──────────┬───────────┘
             │
     ┌───────┼───────┬──────────┐
     ▼       ▼       ▼          ▼
  pulse-   action-  explore-   ai-
  view     view     view       view
```

### 12.2 Client JS Module Loading

```
cockpit-scripts.mjs → getCockpitJS()
     │
     ├── (function() {   // IIFE wrapper
     │
     ├── theme.mjs       → getThemeCode()
     ├── ui.mjs          → getUICode()
     ├── api.mjs         → getAPICode()
     ├── keyboard.mjs    → getKeyboardCode()
     ├── navigation.mjs  → getNavigationCode()
     ├── actions.mjs     → getActionsCode()
     ├── explore-charts  → getExploreChartsCode()
     ├── ai.mjs          → getAICode()
     ├── lifecycle.mjs   → getLifecycleCode()
     ├── full-list.mjs   → getFullListCode()
     ├── progress-notes  → getProgressNotesCode()
     ├── progressive-ld  → getProgressiveLoadingCode()
     ├── pagespeed.mjs   → getPageSpeedCode()
     ├── period-toggle   → getPeriodToggleCode()
     ├── export.mjs      → getExportCode()
     ├── content-crawl   → getContentCrawlCode()
     ├── impact-checkin  → getImpactCheckInCode()
     ├── freshness-poll  → getFreshnessPollingCode()
     │
     ├── DOMContentLoaded → initializeProgressiveLoading()
     │
     └── })();           // End IIFE
```

### 12.3 Data Storage Map

```
KV_ANALYTICS
├── {siteId}:latest-consolidated      → Full analytics data (source of truth)
├── user:{email}:latest-consolidated  → User's cached analytics (4h TTL)
├── {siteId}:opportunities            → Recommendation opportunities
├── {siteId}:clusters                 → Keyword clusters
├── {siteId}:content-audit            → Content audit results
├── {siteId}:content-rewrites         → AI content rewrites
├── {siteId}:ai-result                → AI analysis results
├── {siteId}:pageSpeed                → PageSpeed metrics
├── {siteId}:backlinks                → Backlink data
└── {siteId}:content-briefs           → AI content briefs

KV_HISTORY
├── {siteId}:rec-status:{recId}       → Recommendation status (started/completed/dismissed)
├── {siteId}:rec-progress:{recId}     → Page-level progress state
├── {siteId}:weekly-mission           → Weekly mission state
├── {siteId}:action-events            → Action event timeline
└── user:{email}:progress-notes:{id}  → User progress notes

KV_SESSIONS
├── sess:{sessionId}                  → Session data {email, created, siteId}
├── user:{email}:oauth:gsc:tokens     → OAuth tokens
├── user:{email}:oauth:gsc:site       → Selected GSC site URL
├── {siteId}:oauth:gsc:tokens         → Site-scoped OAuth tokens
└── oauth:state:{state}               → CSRF state token (5min TTL)
```

---

*Report generated from source analysis of the `visibility-analytics` workspace. All file references are relative to `src/visualization/cockpit/` unless otherwise noted.*
