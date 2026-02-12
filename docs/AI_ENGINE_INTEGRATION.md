# AI Engine ↔ Visibility Analytics Integration

> Last updated: 2026-02-12  
> Status: All critical bugs fixed & deployed

---

## Architecture Overview

```
visibility-analytics (orchestrator + data owner)
  ├── Extracts data (GSC, Bing, Cloudflare) → R2 daily files
  ├── Stores to R2/KV (source of truth)
  ├── Orchestrates workflows (cron + on-demand)
  ├── Renders cockpit dashboard
  └── Calls ai-engine for enhanced intelligence
        └── Falls back to local analysis if AI Engine is unavailable

ai-engine (stateless intelligence layer)
  ├── Receives data → returns insights (no storage)
  ├── Service Binding: AI_ENGINE → ai-engine worker
  ├── Public URL: https://ai-engine.wetechfounders.workers.dev
  └── 7 capabilities exposed via /ai/* endpoints
```

**Design principle**: ai-engine is stateless and replaceable. visibility-analytics owns
all data (R2 + KV), orchestration, and rendering. Every AI Engine capability has a
local fallback so the system degrades gracefully.

---

## AI Engine Capabilities — Full Integration Map

### 1. AI Intent Classifier

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/intent-classify` |
| **Client method** | `aiEngine.classifyIntents(keywords, context)` |
| **Called from** | `orchestrator.runIntentClassification()` |
| **When** | Every cron cycle (daily 9AM, weekly, monthly) |
| **Stored to** | `KV: latest-intent-analysis` (7d TTL) |
| **Local fallback** | `src/ai/keyword-intent.mjs` — rule-based classifier with 4 intent types, confidence scoring, business value mapping |
| **Dashboard display** | Intent distribution (T/C/I/N), high-value query detection, intent mismatches |

### 2. Anomaly Root-Cause Diagnosis

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/anomaly-diagnose` |
| **Client method** | `aiEngine.diagnoseAnomalies(anomalies, currentData)` |
| **Called from** | `orchestrator.runAnomalyDetection()` |
| **When** | Every cron cycle, after local anomaly detection finds anomalies |
| **Stored to** | `KV: latest-anomalies` (7d TTL) — anomalies enriched with `aiDiagnosis` field |
| **Local fallback** | `src/feedback/anomaly-detector.mjs` — statistical detection (z-scores, threshold comparison). AI diagnosis only adds root-cause explanation. |
| **Dashboard display** | Anomaly cards with severity + AI root-cause explanation |

### 3. Semantic Keyword Clustering

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/embedding-cluster` |
| **Client method** | `aiEngine.clusterKeywords(keywords, options)` |
| **Called from** | `orchestrator.runDeepAnalysis()` |
| **When** | Every cron cycle |
| **Stored to** | `KV: latest-clusters` (7d TTL) |
| **Local fallback** | `src/analysis/keyword-clusters.mjs` — n-gram based clustering |
| **Dashboard display** | Semantic cluster visualization, cluster-level opportunities |

### 4. Conversational Analytics AI

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/chat` |
| **Client method** | `aiEngine.converse(message, analyticsContext)` |
| **Called from** | `POST /api/ai/chat` route (on-demand user interaction) |
| **When** | User asks a question in the dashboard chat |
| **Stored to** | Not stored (stateless, real-time) |
| **Local fallback** | None — returns 503 if AI Engine unavailable |
| **Dashboard display** | Chat interface with contextual analytics responses |

### 5. Content Rewrite Suggestions

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/content-rewrite` |
| **Client method** | `aiEngine.rewriteContent(pages, options)` |
| **Called from** | `orchestrator.runContentRewrites()` |
| **When** | Every cron cycle + on-demand via "Generate Rewrites" button |
| **Stored to** | `KV: latest-content-rewrites` (7d TTL) |
| **Local fallback** | None — skips if AI Engine unavailable |
| **Dashboard display** | Per-page title/description rewrite cards |
| **Note** | Requires `latest-content-audit` in KV (from content-analyzer crawl). Normalizes nested AI objects via `_rwStr()` before KV storage. |

### 6. Recommendation Refiner

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/refine-recs` |
| **Client method** | `aiEngine.refineRecommendations(recommendations, context)` |
| **Called from** | `recommendation-engine-v2.mjs` (during analysis) + `POST /dashboard/ai-refine` (on-demand) |
| **When** | Every cron cycle (during recommendation generation) + user-triggered |
| **Stored to** | `KV: latest-ai-result` (7d TTL) — refined recommendations |
| **Local fallback** | Raw recommendations pass through unrefined |
| **Dashboard display** | Recommendation cards with AI-improved priority, actions, descriptions |

### 7. Smart Forecasting

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/smart-forecast` |
| **Client method** | `aiEngine.generateForecast(timeSeries, options)` |
| **Called from** | `predictive-analytics.mjs → analyzeTrends()` + `POST /dashboard/ai-forecast` |
| **When** | Every cron cycle + on-demand via "Generate Forecasts" button |
| **Stored to** | `KV: latest-predictions` (7d TTL) — contains `{ trends, predictions, aiForecasts, opportunities }` |
| **Local fallback** | Linear regression predictions in `generatePredictions()` |
| **Dashboard display** | Forecast cards per metric (clicks, impressions, CTR, position) |

### Unused: Batch Analyze

| | |
|---|---|
| **AI Engine endpoint** | `POST /ai/batch-analyze` |
| **Client method** | `aiEngine.batchAnalyze(payload)` |
| **Called from** | **Not called anywhere** |
| **Opportunity** | Could consolidate 4-5 sequential AI Engine calls during cron into a single round-trip |

---

## Data Flow — Cron Workflow

```
Cron trigger (daily 9AM UTC)
  │
  ├─ Feature flag: shouldUseParallelProcessing() → 50% chance
  │   ├─ true  → 'full-analytics' workflow
  │   └─ false → 'quick-analysis' workflow
  │
  ├─ 1. Extract: GSC + Bing + Cloudflare → R2 daily files
  ├─ 2. Consolidate: merge into single dataset → KV: latest-consolidated
  ├─ 3. Deep Analysis: keyword clusters + opportunities + trends
  │     └─ AI Engine: embedding-cluster (fallback: n-gram clusters)
  ├─ 4. Predictive Analysis: load R2 daily files → local trends + AI forecast
  │     └─ AI Engine: smart-forecast (fallback: linear regression)
  ├─ 5. Anomaly Detection: compare to previous-consolidated
  │     └─ AI Engine: anomaly-diagnose (fallback: statistical only)
  ├─ 6. Indexing Inspection: GSC URL Inspection API
  ├─ 7. Intent Classification: classify all queries
  │     └─ AI Engine: intent-classify (fallback: rule-based)
  ├─ 8. SERP Analysis: competitive analysis
  ├─ 9. Recommendation Generation: AI-powered SEO recommendations
  │     └─ AI Engine: refine-recs (fallback: raw recommendations)
  ├─10. Content Rewrites: title/description improvements
  │     └─ AI Engine: content-rewrite (no fallback, skips)
  ├─11. Feedback Loop: quality scoring + impact measurement
  └─12. Notifications: email/WhatsApp/Slack alerts
```

---

## KV Storage Keys Reference

| KV Key | TTL | Content |
|---|---|---|
| `latest-consolidated` | 7d | Full consolidated dataset (GSC + Bing + CF) |
| `previous-consolidated` | 14d | Prior cycle's data (for anomaly comparison) |
| `latest-ai-result` | 7d | AI recommendations + metadata |
| `latest-predictions` | 7d | Forecasts: trends, predictions, aiForecasts, opportunities |
| `latest-clusters` | 7d | Keyword cluster analysis |
| `latest-opportunities` | 7d | Scored SEO opportunities |
| `latest-trends` | 7d | Trend detector output |
| `latest-content-rewrites` | 7d | AI title/description rewrites |
| `latest-content-audit` | 7d | Page crawl results (content-analyzer) |
| `latest-intent-analysis` | 7d | Keyword intent classifications |
| `latest-serp-analysis` | 7d | SERP competitive data |
| `latest-indexing` | 7d | URL inspection report |
| `latest-anomalies` | 7d | Detected anomalies with AI diagnosis |
| `learning-memory` | 30d | Feedback loop learning data |

## R2 Storage Key Patterns

| Pattern | Content |
|---|---|
| `gsc/daily/{YYYY-MM-DD}.json` | Daily GSC metrics (clicks, impressions, ctr, position) |
| `gsc/queries/{YYYY-MM-DD}.json` | Per-query daily data |
| `gsc/pages/{YYYY-MM-DD}.json` | Per-page daily data |
| `gsc/query-page/{YYYY-MM-DD}.json` | Cross-dimensional query×page data |
| `gsc/indexing/{YYYY-MM-DD}.json` | URL inspection results |
| `bing/daily/{YYYY-MM-DD}.json` | Daily Bing data |
| `cloudflare/daily/{YYYY-MM-DD}.json` | Daily Cloudflare data |
| `{source}/rollups/weekly/{period}.json` | Weekly aggregations |
| `{source}/rollups/monthly/{period}.json` | Monthly aggregations |

---

## Bugs Fixed (Feb 2026 Session)

### Bug 1: `[object Object]` in Content Rewrites

**Root cause**: AI Engine returns nested objects like `{ suggested: "Better Title", reasoning: "More compelling" }` for rewrite fields. Dashboard rendered them with `toString()` → `[object Object]`.

**Fix (4-layer defense-in-depth)**:
1. **Orchestrator storage** (`analytics-orchestrator.mjs`): `_rwStr()` normalizes before KV write
2. **API layer** (`api-routes.mjs`): `normalizeRewrites()` + `rwStr()` on GET/POST endpoints
3. **Server-side HTML** (`cockpit-html.mjs`): `rwStr()` during template rendering
4. **Client-side JS** (`cockpit-scripts.mjs`): `rwStr()` in `renderRewritesList()` + `renderPageCard()`

The `rwStr()` helper extracts plain strings: checks `v.suggested || v.rewrite || v.new || v.text || v.value || v.content`

### Bug 2: AI Traffic Forecasts "Generate Forecasts" Failing

**Root cause (layer 1)**: `PredictiveAnalyticsService.getHistoricalData()` queried a `analytics_data` framework model via `dataService.find()` — but **no code ever populated that model**. The actual daily time-series lives in R2 as `gsc/daily/YYYY-MM-DD.json` files. So it always returned `[]` → "Insufficient historical data" → `null` → dashboard showed failure.

**Root cause (layer 2)**: Even if data was returned, `generatePredictions()` produces an object `{ clicks: { forecast: [...] }, impressions: {...} }` but the dashboard expected an array `[{ metric, currentValue, predictedValue }]`.

**Fix**:
1. Rewrote `getHistoricalData()` to load from R2 daily files (batch of 10, same pattern as `delta-merger.mjs`)
2. Added `_getHistoricalFromKV()` fallback using `dailyTotals` from consolidated KV snapshots
3. Added `normalizePredictions()` in `api-routes.mjs` to convert object→array format
4. Removed dead `analytics_data` model registration (never populated)

### Bug 3: Cron Job Not Collecting Daily Data

**Root cause**: `shouldUseParallelProcessing()` feature flag (50% rollout) routes half the cron runs to `quick-analysis` workflow, which was missing `runPredictiveAnalysis()` and `runContentRewrites()`.

**Fix**: Added both calls to the `quick-analysis` workflow branch in `analytics-orchestrator.mjs`.

**Note on GSC data lag**: Google Search Console has an inherent 2-3 day data lag. "Today's data" is never available from the GSC API — this is by design, not a bug.

### Bug 4: Wrong Entry Point

**Discovery**: `wrangler.toml` sets `main = "../src/workers/index-notification.mjs"`, NOT `index.mjs`. Early fixes applied to `index.mjs` had no effect on the deployed worker.

---

## Architectural Decision: What NOT to Move to ai-engine

| Keep in visibility-analytics | Reason |
|---|---|
| Data extraction (GSC/Bing/CF) | Owns API credentials, rate limiting, R2 storage |
| R2/KV storage | Source of truth — ai-engine must stay stateless |
| Workflow orchestration | Sequencing depends on data availability |
| Local fallbacks (intent/clusters/anomalies) | Resilience when AI Engine is down |
| Dashboard rendering | Coupled to KV reads, SSR templates |

| Keep in ai-engine | Reason |
|---|---|
| LLM-powered intelligence | Stateless, replaceable, independently scalable |
| Content rewriting | Pure transform (data in → rewrites out) |
| Smart forecasting | Math + ML models, no storage needed |
| Conversational AI | Stateless chat, context passed per-request |

---

## Entry Points & Cron Schedule

| Entry Point | File |
|---|---|
| **Deployed worker** | `src/workers/index-notification.mjs` (set in `config/wrangler.toml`) |
| **Legacy (not deployed)** | `src/workers/index.mjs` |

| Cron | Schedule | Workflow |
|---|---|---|
| Daily | `0 9 * * *` (9 AM UTC) | full-analytics or quick-analysis (50/50) |
| Weekly | `0 3 * * 7` (Sunday 3 AM) | full-analytics |
| Monthly | `0 4 1 * *` (1st of month 4 AM) | full-analytics |
