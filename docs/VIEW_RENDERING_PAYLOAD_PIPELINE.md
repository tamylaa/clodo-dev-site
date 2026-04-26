# View Rendering Payload Pipeline

> A head-to-toe map of how cockpit view payloads are **formed, enriched, dropped, and rendered** — verified against live source code. Companion to [DATA_PIPELINE_ASSESSMENT.md](DATA_PIPELINE_ASSESSMENT.md) (data ingestion side) and [COCKPIT_SSR_RENDER_ROLLUP.md](COCKPIT_SSR_RENDER_ROLLUP.md) (X-ray planes).
>
> Read this when:
> - A UI change deploys but the live page still shows old content.
> - A section appears empty/locked/hidden and you want to know why.
> - User actions (refresh button, period toggle) feel ignored.
> - You need to add or remove a section without breaking gating, payload contracts, or caching invariants.

---

## 0. The One-Page Picture

```
                                         ┌──────────────────────────────────────────┐
                                         │   USER HITS  /my?site=…&days=…&refresh=? │
                                         └──────────────────┬───────────────────────┘
                                                            ▼
   ┌────────────────────────────────────────────────────────────────────────────────────┐
   │  ROUTE:  handleUserCockpit()                                                       │
   │  src/api/user-cockpit-handler.mjs                                                  │
   │  Honors: refresh=1, days=N, site=URL, _just_oauth=1                                │
   │  Response headers: Cache-Control: private, no-store, max-age=0, must-revalidate    │
   └──────────────────┬─────────────────────────────────────────────────────────────────┘
                      │
        ┌─────────────┴──────────────┬───────────────────────────┐
        ▼                            ▼                           ▼
┌──────────────────┐      ┌──────────────────────┐     ┌──────────────────────┐
│  PRECOMPUTE KV   │      │  CONSOLIDATED KV     │     │  PLATFORM KV         │
│  (fast path)     │      │  loadLatestAnalytics │     │  13+ parallel reads  │
│  4h TTL          │      │  Data()              │     │  AI, anomalies,      │
│  schema-versioned│      │                      │     │  insights, indexing, │
│  variant-keyed   │      │                      │     │  pageSpeed, weekly,  │
└────────┬─────────┘      └──────────┬───────────┘     │  ownership, etc.     │
         │ if compatible             │                 └──────────┬───────────┘
         │ skip compute              │                            │
         ▼                           ▼                            ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │              FORMATION  —  createAnalyticsData()                │
   │              src/contracts/factory.mjs                          │
   │              Default-shape envelope; null for missing modules   │
   └─────────────────────────────┬───────────────────────────────────┘
                                 ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │              ENRICHMENT  —  computeCockpitData()                │
   │              src/visualization/cockpit/cockpit-renderer.mjs     │
   │              12-stage pipeline → canonical d{}                  │
   └─────────────────────────────┬───────────────────────────────────┘
                                 ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │              CONTRACT GUARD  —  ensureCanonicalPayload()        │
   │              src/visualization/cockpit/utils/payload-contracts  │
   │              Required: diagnosis, aiForecasts, ranked,          │
   │                        sessionState, siteHealth                 │
   └─────────────────────────────┬───────────────────────────────────┘
                                 ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │              DROP / GATE  —  deriveSections()                   │
   │              src/contracts/factory.mjs                          │
   │              Per-section state: render | empty | locked | hidden│
   └─────────────────────────────┬───────────────────────────────────┘
                                 ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │              RENDER  —  buildCockpitHTML(d) + view builders     │
   │              cockpit-html-refactored.mjs + components/*.mjs     │
   │              SSR HTML  +  window.__cockpitData JSON  +  bundle  │
   └─────────────────────────────┬───────────────────────────────────┘
                                 ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │              CLIENT HYDRATION  —  dist/client/cockpit.js        │
   │              Period toggle, refresh, charts, AI chat, exports   │
   └─────────────────────────────┬───────────────────────────────────┘
                                 ▼
   ┌─────────────────────────────────────────────────────────────────┐
   │              BACKGROUND  —  ctx.waitUntil()                     │
   │              ① precomputeAndCache()  ② AI enrichment            │
   │              Writes for the NEXT request, not this one          │
   └─────────────────────────────────────────────────────────────────┘
```

The four mental planes (from [COCKPIT_SSR_RENDER_ROLLUP.md](COCKPIT_SSR_RENDER_ROLLUP.md)) line up against this flow as:

| Plane                     | Pipeline stage                                                  |
| ------------------------- | --------------------------------------------------------------- |
| Persistence               | KV reads (consolidated, precompute, platform) + KV writes       |
| Deterministic processing  | `computeCockpitData()` → `d{}`                                  |
| Non-deterministic AI      | Background `aiEngine.converse()` in `ctx.waitUntil`             |
| Presentation              | `buildCockpitHTML(d)` + view builders + client bundle           |

---

## 1. ENTRY / ROUTING

**File:** [src/api/user-cockpit-handler.mjs](../src/api/user-cockpit-handler.mjs#L349)
**Export:** `handleUserCockpit(request, env, tenant, ctx = null)`

### Honored query parameters

| Param            | Where read                                                                      | Effect                                                                  |
| ---------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `refresh=1`      | [user-cockpit-handler.mjs#L401](../src/api/user-cockpit-handler.mjs#L401)       | Bypass consolidated KV read; force fresh GSC extraction. Rate-limited (5/hour/user). |
| `days=N`         | [user-cockpit-handler.mjs#L406](../src/api/user-cockpit-handler.mjs#L406)       | Period window. Defaults to 90; clamped via `normalizeCockpitDays`.      |
| `site=…`         | [user-cockpit-handler.mjs#L401](../src/api/user-cockpit-handler.mjs#L401)       | Picks property explicitly (else uses remembered/default).               |
| `_just_oauth=1`  | [user-cockpit-handler.mjs#L402](../src/api/user-cockpit-handler.mjs#L402)       | Triggers post-OAuth URL cleanup ([L562](../src/api/user-cockpit-handler.mjs#L562)). |

> **Not currently honored:** `_cache_bust`, `_loading`, `_r`, `period`. These are added by various client modules but **the server ignores them.** See §7 for why this matters.

### Response headers

[user-cockpit-handler.mjs#L2009](../src/api/user-cockpit-handler.mjs#L2009)

```
Content-Type:  text/html; charset=utf-8
Cache-Control: private, no-store, max-age=0, must-revalidate
Pragma:        no-cache
```

The browser is explicitly told **never to cache the SSR HTML**. Every navigation revalidates with the origin. This is intentional because section gating depends on session state (tier, first-visit) and stale snapshots routinely showed zeroed-out fallback payloads.

---

## 2. PAYLOAD GENESIS — FORMATION

### 2.1 The KV fan-out

**File:** [src/workers/routes/api-routes.mjs#L1182](../src/workers/routes/api-routes.mjs#L1182)
**Function:** `loadLatestAnalyticsData(env, tenant = null)`

13+ parallel KV reads, all tenant-scoped, all per-key resilient (one parse failure does not abort the others):

```
KV_ANALYTICS:
  user:<email>:latest-consolidated         ← GSC clicks/impr/ctr/position aggregate
  user:<email>:latest-opportunities        ← keyword opportunities
  user:<email>:latest-trends               ← trend detector output
  user:<email>:latest-clusters             ← topic clusters
  user:<email>:latest-ai-result            ← AI conversation cache
  user:<email>:latest-content-audit        ← content audit signals
  user:<email>:latest-content-rewrites     ← AI rewrite suggestions
  user:<email>:latest-intent-analysis      ← intent classifier
  user:<email>:latest-serp-analysis        ← SERP feature analysis
  user:<email>:latest-indexing             ← GSC indexing API results
  user:<email>:latest-anomalies            ← anomaly detector
  user:<email>:latest-predictions          ← statistical forecasts
  user:<email>:latest-pagespeed            ← PSI scores
  user:<email>:latest-backlinks            ← backlink snapshot
  user:<email>:latest-content-briefs       ← brief generator
  user:<email>:latest-insights-engine      ← insights-engine output

KV_HISTORY:
  user:<email>:weekly-mission:<monday-iso> ← scoped to current week

R2:
  ownership-trendline/<tenant>/...         ← long-horizon trend
```

Missing keys map to `null`. There is no failure if a module has never been computed.

### 2.2 The envelope — `createAnalyticsData()`

**File:** [src/contracts/factory.mjs#L44](../src/contracts/factory.mjs#L44)

Deep-merges raw KV payloads onto a fully-defaulted shape. Every downstream consumer can rely on field presence — values are `null` rather than `undefined`. Back-fills `extractedAt` from `cachedAt` or `timestamp` when needed (used by precompute compatibility check).

### 2.3 Canonical payload guard

**File:** [src/visualization/cockpit/utils/payload-contracts.mjs](../src/visualization/cockpit/utils/payload-contracts.mjs#L1)

```
PAYLOAD_SCHEMA_VERSION = '2026-04-xray-v1'

CRITICAL_CANONICAL_FIELDS = [
  'diagnosis', 'aiForecasts', 'ranked', 'sessionState', 'siteHealth'
]
```

`ensureCanonicalPayload(payload)` injects safe defaults for missing critical fields and normalizes `ranked` to an array. It returns `{ payload, missingByFamily }` so `buildPayloadMeta()` can stamp telemetry indicating which families came up empty.

`buildPayloadMeta()` records, per family, whether the value came from `'deterministic'` compute, `'ai'` enrichment, or was missing. This metadata flows into `window.__cockpitData.payloadMeta` for client-side debug overlays and into `KV_ERRORS` ring buffer telemetry.

---

## 3. ENRICHMENT — `computeCockpitData()`

**File:** [src/visualization/cockpit/cockpit-renderer.mjs#L283](../src/visualization/cockpit/cockpit-renderer.mjs#L283)

This is the **CPU heart** of the view. It is pure, deterministic, and idempotent given the same input envelope. It is the only stage that may be skipped when the precompute cache is hit.

### The 12 stages

| # | Stage              | Function                                                                                                | Output added to `d` |
| - | ------------------ | ------------------------------------------------------------------------------------------------------- | ------------------- |
| 1 | Extract signals    | formatters → scatter, sparkline, geo, page, KPI                                                         | `scatterData`, `sparklineData`, `geoData`, `pageData`, `kpiData` |
| 2 | Content merge      | `mergeContentWithPerformance`                                                                           | `contentInsights`   |
| 3 | Insight digest     | `computeDataDrivenInsights` ([insight-engine.mjs](../src/visualization/shared/insight-engine.mjs))      | `verdict`, `findings`, `insights[]` |
| 4 | Rec status map     | flatten `recommendationBatches`                                                                         | `recStatusMap`      |
| 5 | Rank priorities    | `rankPriorities` ([ranking-engine.mjs](../src/visualization/cockpit/utils/ranking-engine.mjs))          | `ranked[]`          |
| 6 | Quick wins         | `extractQuickWins` ([cockpit-renderer.mjs#L790](../src/visualization/cockpit/cockpit-renderer.mjs#L790))| `quickWins[]`       |
| 7 | Health score       | `computeHealthScore` ([health-scorer.mjs](../src/visualization/cockpit/utils/health-scorer.mjs))        | `health`            |
| 8 | Site health        | `computeSiteHealth` ([site-health-scorer.mjs](../src/visualization/cockpit/utils/site-health-scorer.mjs))| `siteHealth`       |
| 9 | KPI summary        | `extractKPIs` ([kpi-calculator.mjs](../src/visualization/cockpit/utils/kpi-calculator.mjs))             | `kpis`              |
|10 | Progress tracker   | `computeProgress`                                                                                       | `progress`          |
|11 | **Diagnose**       | `extractDiagnosticSignals` → `diagnose()` ([diagnostic-engine.mjs#L275](../src/analysis/diagnostic-engine.mjs#L275)) | `diagnosis` |
|12 | Assemble `d{}`     | metadata, branding, session, available properties                                                       | the canonical object|

### The `diagnosis` shape (stages 11)

```javascript
{
  templateId,        // e.g. 'indexing-impression-drop'
  headlineText,      // 1-2 sentence emotional headline
  diagnosisText,     // 3-5 sentence explanation
  severity,          // 'critical' | 'high' | 'medium' | 'low'
  causeLabel,        // 'indexing' | 'ranking-drop' | 'ctr-opportunity' | …
  signals,           // raw signal object passed into match()
  secondary          // second-priority match (or null)
}
```

The diagnosis engine is a **priority-ordered template library**. The first matching template wins. A second template (skipping the no-significant-change fallback) becomes the secondary "Also notable" line in the narrative stack.

### Why this matters for caching

Everything in `d{}` is serializable. The precompute cache stores the **whole computed object**, which means stale precompute entries can serve stale `headlineText`, `diagnosisText`, ranked recs — even though the source consolidated data and the deployed code are both fresh. See §4.1.

### The two surface variants — `renderCockpit` vs `streamRenderCockpit`

| Function                                                                                              | Purpose                                                                              |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [`renderCockpit`](../src/visualization/cockpit/cockpit-renderer.mjs#L715)                             | Synchronous full HTML build. Used when ctx.waitUntil isn't available or for tests.   |
| [`streamRenderCockpit`](../src/visualization/cockpit/cockpit-renderer.mjs#L751)                       | Streams `<head>` chunk before compute runs (TTFB win), then computes & streams body. |

Both accept an optional `precomputed` argument. If provided, compute is skipped and `d` is reconstructed from the cached object (including rebuilding `recStatusMap` from serialized entries).

---

## 4. CACHING LAYERS — THE PART THAT BURNS YOU

There are **four** caches that touch a single `/my` render. They invalidate on different triggers. Understanding them is the difference between "I shipped a fix" and "the user still sees the old thing".

### 4.1 Precompute cache (the silent one)

**File:** [src/materialization/cockpit-precompute.mjs](../src/materialization/cockpit-precompute.mjs#L42)

| Aspect              | Value                                                                                |
| ------------------- | ------------------------------------------------------------------------------------ |
| KV namespace        | `KV_ANALYTICS`                                                                       |
| Key                 | `user:<email>:precomputed-insights:<variantHash>`                                    |
| Variant key         | `v2|site=<normalized>|days=<N>` → FNV-1a                                             |
| TTL                 | `COCKPIT_CACHE.PRECOMPUTE_TTL`                                                       |
| Schema version      | `COCKPIT_CACHE.PRECOMPUTE_SCHEMA_VERSION` (currently **5**)                          |
| Metadata field      | `_precomputeMeta = { schemaVersion, variantKey, sourceExtractedAt, sourceCachedAt, computedAt }` |
| Compatibility check | `isPrecomputedCompatible(precomputed, options)` validates the three fields above    |

**This is the cache that will hide your code change.** The compatibility check has no awareness of:
- Diagnosis copy/wording changes in `diagnostic-engine.mjs` templates.
- Narrative template additions or rewordings.
- Health score weighting changes.
- Anything about the *shape* of `d{}` that doesn't impact the schema version, variant, or source freshness fields.

**Invariant: when you change anything that gets serialized into `d{}` and persisted into precompute, bump `PRECOMPUTE_SCHEMA_VERSION` in [src/config/cockpit-cache-constants.mjs](../src/config/cockpit-cache-constants.mjs).** Otherwise, every user with a warm cache continues to see the old computation for up to `PRECOMPUTE_TTL` after deploy.

### 4.2 Consolidated data cache

| Aspect       | Value                                                                                 |
| ------------ | ------------------------------------------------------------------------------------- |
| Key suffix   | `COCKPIT_CACHE.CONSOLIDATED_SUFFIX = ':latest-consolidated'`                          |
| Full key     | `user:<email>:latest-consolidated`                                                    |
| Bypass       | `?refresh=1` query param (rate-limited 5/hour)                                        |
| Envelope     | `{ payloadVersion, cachedAt, siteUrl, days, provenance: { source, mode, freshness, family }, … }` |

This is the GSC extraction result. Bypassing it triggers a fresh fan-out to GSC API and an extraction lock (`COCKPIT_CACHE.EXTRACTION_LOCK_SUFFIX`, TTL 45s) so concurrent requests serialize.

### 4.3 Browser HTML cache — explicitly disabled

`Cache-Control: private, no-store, max-age=0, must-revalidate` (see §1). The browser **never** keeps the SSR HTML. This is by design and not a knob to turn.

### 4.4 Background SWR via `ctx.waitUntil()`

After the HTML response is sent, two writes run in the background:

1. **Precompute write** ([user-cockpit-handler.mjs#L2027–L2045](../src/api/user-cockpit-handler.mjs#L2027)) — `precomputeAndCache(analyticsData, env, userKvPrefix, { variantKey })`. Next request to the same variant skips compute.
2. **AI enrichment** ([user-cockpit-handler.mjs#L1827–L1921](../src/api/user-cockpit-handler.mjs#L1827)) — `aiEngine.converse()` runs even when the user already saw cached data. Result lands in `latest-ai-result` for the next request.

This is genuine stale-while-revalidate behavior, but it is **not** announced via HTTP `Cache-Control` headers. It is implemented entirely server-side via KV writes that the next render picks up.

### 4.5 Cache constants — the single source of truth

[src/config/cockpit-cache-constants.mjs](../src/config/cockpit-cache-constants.mjs)

```javascript
COCKPIT_CACHE = {
  CONSOLIDATED_SUFFIX:               ':latest-consolidated',
  PRECOMPUTE_SUFFIX:                 ':precomputed-insights',
  EXTRACTION_LOCK_SUFFIX:            ':gsc-extraction-lock',
  EXTRACTION_LOCK_TTL_SECONDS:       45,
  EXTRACTION_PENDING_RETRY_SECONDS:  3,
  VARIANT_SCHEMA_VERSION:            'v2',
  PRECOMPUTE_META_FIELD:             '_precomputeMeta',
  PRECOMPUTE_SCHEMA_VERSION:         5,         // ← bump when d{} shape or copy changes
  FIRST_CONNECT_DONE_SUFFIX:         ':first-connect-enrichment-done',
  FIRST_CONNECT_TS_SUFFIX:           ':first-connect-enrichment-ts',
  FIRST_CONNECT_PENDING_SUFFIX:      ':first-connect-enrichment-pending',
  FIRST_CONNECT_STATUS_SUFFIX:       ':first-connect-enrichment-status',
  FIRST_CONNECT_LOCK_SUFFIX:         ':first-connect-enrichment-lock',
  FIRST_CONNECT_LOCK_TTL_SECONDS:    120,
  TOP_PRIORITIES_COUNT:              5,         // client payload only ships top-5
}
```

---

## 5. DROP / GATE — `deriveSections()`

**File:** [src/contracts/factory.mjs#L301](../src/contracts/factory.mjs#L301)

Per-section visibility is computed once and surfaces both as a **state** (controls rendering) and a **reason** (controls debug overlay & telemetry).

### State machine

```
                 ┌─────────┐
                 │  hidden │  Admin-only or truly inaccessible — never in DOM
                 └─────────┘

                 ┌─────────┐
                 │  locked │  Tier-gated — paywall/upgrade nudge shown
                 └─────────┘

                 ┌─────────┐
                 │  empty  │  Connected, no data yet — empty-state CTA shown
                 └─────────┘

                 ┌─────────┐
                 │ render  │  Data present — full content
                 └─────────┘
```

### Reason codes (parallel `sectionReasons` map)

`rendered`, `gsc-not-connected`, `data-missing`, `enrichment-idle`, `enrichment-failed`, `plan-locked`, `first-visit-paywall-hidden`, `admin-only`.

### Tier gating rules

```
Premium sections:
   aiContentRewrites, aiForecasts, aiContentDepth, aiSchemaGenerator

isAdmin                              → bypass all gating
free  + isFirstVisit=true            → 'empty'   (show setup, hide paywall)
free  + isFirstVisit=false           → 'locked'  (show paywall)
pro | enterprise                     → 'render' or 'empty' based on data
```

### Section catalogue

The full section list (from `deriveSections`):

**Pulse** — `pulseKPIs`, `pulseHealthScore`, `pulseTrafficTrend`, `pulseAlertBanner`, `pulsePriorities`, `pulseQuickWins`, `pulseWeeklyMission`, `pulseImpactCheckIns`, `pulseSiteHealth`

**Explore** — `exploreStatsBar`, `exploreTrafficTrend`, `exploreKeywordTable`, `exploreKeywordOpportunityMap`, `exploreKeywordSparklines`, `exploreTopicClusters`, `explorePagePerformance`, `exploreDeviceBreakdown`, `exploreGeoReach`, `exploreIndexing`, `exploreCompetitorLeaderboard`, `exploreIntentDistribution`, `exploreDomainAuthority`, `exploreHealthDiagnostic`

**Action** — `actionPriorities`, `actionQuickWins`, `actionContentToCreate`, `actionProgress`

**AI** — `aiEngine`, `aiContentRewrites`, `aiForecasts`, `aiContentDepth`, `aiSchemaGenerator`

**Admin** — `adminDiagnostics`, `adminTenantOverview`

**Drop logic at the payload boundary:** the client receives only the top `COCKPIT_CACHE.TOP_PRIORITIES_COUNT` (5) ranked recommendations by default. Full list is lazy-fetched via `?includeAllRecommendations=1`. Other expensive arrays (full opportunities, full keyword tables) are similarly trimmed in [`buildClientDataJSON`](../src/visualization/cockpit/utils/data-helpers.mjs#L244).

---

## 6. RENDER — SSR + CLIENT BUNDLE

### 6.1 The HTML builder

**File:** [src/visualization/cockpit/cockpit-html-refactored.mjs#L141](../src/visualization/cockpit/cockpit-html-refactored.mjs#L141)
**Function:** `buildCockpitHTML(d)`

Composes critical CSS + view sections + script tag pointing to `dist/client/cockpit.js` + an inline `<script>window.__cockpitData = …</script>` ([cockpit-html-refactored.mjs#L291](../src/visualization/cockpit/cockpit-html-refactored.mjs#L291)) carrying the client-side payload.

### 6.2 Top-level views

| View    | Builder file                                                                                          | Role                                              |
| ------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Pulse   | [components/pulse-view.mjs](../src/visualization/cockpit/components/pulse-view.mjs)                   | Default landing — diagnosis, KPIs, health, mission|
| Explore | [components/explore-view.mjs](../src/visualization/cockpit/components/explore-view.mjs)               | Charts, keyword/page tables, geo                  |
| Action  | [components/action-view.mjs](../src/visualization/cockpit/components/action-view.mjs)                 | Priorities, quick wins, content to create         |
| AI      | [components/ai-view.mjs](../src/visualization/cockpit/components/ai-view.mjs)                         | Chat, rewrites, forecasts, schema                 |
| Growth  | [components/growth-view.mjs](../src/visualization/cockpit/components/growth-view.mjs)                 | Long-horizon trends                               |
| Agent   | [components/agent-view.mjs](../src/visualization/cockpit/components/agent-view.mjs)                   | Execution queue                                   |

### 6.3 The Pulse render contract

```
buildPulseView(d)
   ├─ renderAlertBanner(d.anomalies)              → empty if anomalies absent
   ├─ renderFirstVisitBanner(d.session)           → only on first visit
   ├─ renderGscDelayNote(d.meta.freshness)        → only if GSC behind
   ├─ KPI cards (renderKPICard × N)               → from d.kpis
   ├─ renderHealthScore(d.health)                 → from health-scorer
   ├─ renderTrafficTrend(d.sparklineData)         → svg sparkline
   ├─ renderNarrativeStack({                      ← THE diagnosis surface
   │     diagnosis: d.diagnosis,
   │     ranked: d.ranked,
   │     sessionState: d.sessionState,
   │     isInExpandedBody: false                  ← see §6.4
   │  })
   ├─ renderPriorities(d.ranked)                  → top-5
   ├─ renderQuickWins(d.quickWins)
   ├─ renderWeeklyMission(d.weeklyMission)
   ├─ renderImpactCheckIns(d.impactData)          → empty if no check-ins
   └─ renderSiteHealth(d.siteHealth)
```

### 6.4 The narrative stack — and the `isInExpandedBody` flag

**Files:** [components/narrative-stack.mjs](../src/visualization/cockpit/components/narrative-stack.mjs) → [components/pulse-lede.mjs](../src/visualization/cockpit/components/pulse-lede.mjs) → [components/narrative-templates.mjs](../src/visualization/cockpit/components/narrative-templates.mjs)

The narrative stack is rendered **twice** in the Pulse view: once as the H2 summary at the top, once as the expanded body further down. To avoid duplicate H1/headline:

- **Top stack** (default): `renderPulseLede({ ..., isInExpandedBody: false })` → renders greeting + `<h1>` headline + diagnosis + metrics + meta.
- **Expanded body**: `renderPulseLede({ ..., isInExpandedBody: true })` → renders **only** badge + diagnosis + metrics + meta. No greeting. No headline.

This contract was added in the duplicate-headline fix and must be preserved when refactoring the narrative stack.

### 6.5 Period toggle — the client diagnose mirror

**File:** [src/visualization/cockpit/modules/period-toggle.mjs](../src/visualization/cockpit/modules/period-toggle.mjs)

`getPeriodToggleCode()` returns a string of client-side JS that:

1. Reads `D.kpiTrend` from `window.__cockpitData`.
2. On 7d ↔ 28d toggle, recomputes period-scoped KPIs entirely client-side (no server round-trip).
3. Mirrors the server `diagnose()` template logic via internal `_clientDiagnose()`.
4. Applies a richness threshold (`NARRATIVE_MIN_RICHNESS_LENGTH = 20`) — thin/generic candidates **never** overwrite richer server-rendered DOM text.
5. Persists the choice to `localStorage['cockpit-period']`.

**Invariant:** server `diagnostic-engine.mjs` and client `_clientDiagnose()` are dual sources of truth for diagnosis copy. **Both must be updated in lockstep** when reworking diagnosis templates. The client mirror is needed because period toggle can't run a Worker round-trip on every click.

**Build pitfall:** because `getPeriodToggleCode()` emits JS as a template-literal string, apostrophes inside the emitted code must be **double-escaped** (`\\'`). Single-escaped apostrophes (`\'`) are unwrapped by the outer template literal during bundle assembly, breaking the inner string. esbuild then fails with "syntax error at line 4154" or similar.

---

## 7. CLIENT BRIDGE / HYDRATION

### 7.1 Bundle assembly

**File:** [scripts/build-client.mjs](../scripts/build-client.mjs)

`getCockpitJS()` ([src/visualization/cockpit/cockpit-scripts.mjs#L47](../src/visualization/cockpit/cockpit-scripts.mjs#L47)) concatenates ~20 modules into one IIFE string, which esbuild then transforms (minify in prod, source-map in dev) into `dist/client/cockpit.js` (~50-60 KB minified).

Module order (representative):

```
theme → ui → api → keyboard → navigation → actions → progressive-loading
→ explore-charts → pagespeed → period-toggle → ai → export-share
→ content-crawl → impact-checkin → freshness-poll → guided-tour
→ upgrade-nudge → growth → lifecycle → mission-tabs
```

### 7.2 The client payload — `window.__cockpitData`

**File:** [src/visualization/cockpit/utils/data-helpers.mjs#L244](../src/visualization/cockpit/utils/data-helpers.mjs#L244)
**Function:** `buildClientDataJSON(d, options)`

```javascript
window.__cockpitData = {
  ranked,                  // top-5 (or all if includeAllRecommendations)
  rankedTotal,
  rankedBySeverity,
  scatter, geo, sparklines,
  health, kpis, meta, siteStats, keywordTrends,
  contentRewrites, aiForecasts, kpiTrend,
  actionEvents, diagnosis,
  consolidatedData,        // for CSV export
  opportunities,           // for CSV export + AI context
  authContext,
  payloadMeta              // schema version, family sources, missing fields
}
```

Embedding is HTML-escaped (`</` → `<\/`) to prevent script-tag escape attacks.

### 7.3 User actions and what they do

| Action                  | Mechanism                                                       | Server hit?         |
| ----------------------- | --------------------------------------------------------------- | ------------------- |
| Refresh button          | `window.location = '/my?refresh=1'`                             | **Yes** (forces extraction) |
| Period toggle 7d↔28d    | Client-side recompute from `D.kpiTrend`                         | No                  |
| Site picker             | Navigation to `/my?site=…`                                      | **Yes**             |
| First load / nav        | Navigation                                                      | **Yes**             |
| Tab switch (Pulse→AI…)  | Client-side DOM toggle                                          | No                  |
| AI chat                 | `POST /api/ai-converse`                                         | **Yes**             |
| Export CSV/JSON         | Client-side from `window.__cockpitData.consolidatedData`        | No                  |

---

## 8. USER-BEHAVIOR REFRESH MODEL — KNOWN GAPS

This is what feels disconnected from user intent. Here are the actual gaps as of the current code:

### 8.1 The precompute "ghost"

A user makes a code/copy change → deploys → reloads `/my` → sees **the same stale text** for up to `PRECOMPUTE_TTL`. Because:

1. Browser HTML cache is disabled — that part works.
2. Consolidated data is unchanged — `loadLatestAnalyticsData` returns the same source.
3. Precompute cache hits: schema version matches, variant matches, `sourceExtractedAt` unchanged → `isPrecomputedCompatible` returns true → compute is **skipped** → old `d{}` is rendered.

**Mitigation:** bump `PRECOMPUTE_SCHEMA_VERSION` whenever you change anything that lands in `d{}`. This is a manual invariant; no test currently enforces it.

### 8.2 `?refresh=1` only invalidates the consolidated cache

The refresh button does **not** explicitly invalidate the precompute cache. It bypasses the consolidated read, which forces a fresh GSC extraction with a new `extractedAt` — and that *does* invalidate precompute via the `sourceExtractedAt >= expected` check. So in practice it works, but only because of a chain of side-effects, not by design.

### 8.3 Random `_cache_bust` URL params don't help

`?_cache_bust=<timestamp>` and similar are added by various client modules and external links. **The server reads none of them.** Variant key only includes `site` and `days`. Random suffixes hit the same precompute key.

### 8.4 Period toggle is client-only by design

Switching 7d ↔ 28d does not refetch from the server. The server-rendered HTML carries the full daily timeseries in `D.kpiTrend`, and the client recomputes KPIs and diagnosis locally. This means:

- **Pro:** instant toggle, no round-trip.
- **Con:** if the server-rendered diagnosis was computed for a different period, it can briefly disagree with the client recomputation until the toggle re-runs `_clientDiagnose()`.
- **Con:** the client mirror of diagnosis templates can drift from the server. Today there is **no test** ensuring parity between `diagnostic-engine.mjs` templates and `period-toggle.mjs::_clientDiagnose`.

---

## 9. DEPLOY INVARIANTS

These are the rules that, if violated, produce the "I shipped but nothing changed" symptom.

### 9.1 Right deploy target

The `visibility.clodo.dev/*` route is served by the **top-level** wrangler config worker:

```
✅  npx wrangler deploy --config config/wrangler.toml
❌  npx wrangler deploy --config config/wrangler.toml --env production
```

`--env production` deploys a different worker (`visibility-analytics-prod.wetechfounders.workers.dev`) that does **not** own the custom domain route. Code lands but users still hit the routed worker. See [memories/repo/runtime-knowledge.md](runtime-knowledge.md) for the full lesson.

### 9.2 Client bundle must build

`scripts/build-client.mjs` runs as part of the deploy. If `getCockpitJS()` produces invalid JS — typically because a module's emitted-as-string code has unescaped apostrophes or missing commas — esbuild fails with a syntax error pointing to a line number in the *assembled* bundle (often around `4000–5000`). The deploy can succeed if the build is run separately and old `dist/client/cockpit.js` remains; verify the bundle hash changes after every UI deploy.

### 9.3 Schema version bump for `d{}` changes

If your change alters anything in `d{}` that the user can see — diagnosis copy, ranking criteria, health weighting, narrative templates, KPI formulas — bump `COCKPIT_CACHE.PRECOMPUTE_SCHEMA_VERSION` in [src/config/cockpit-cache-constants.mjs](../src/config/cockpit-cache-constants.mjs).

If your change alters the **shape** of `window.__cockpitData` (added/removed/renamed fields), additionally bump `PAYLOAD_SCHEMA_VERSION` in [src/visualization/cockpit/utils/payload-contracts.mjs](../src/visualization/cockpit/utils/payload-contracts.mjs).

### 9.4 Server/client diagnosis lockstep

When editing diagnosis templates in [src/analysis/diagnostic-engine.mjs](../src/analysis/diagnostic-engine.mjs), update the matching templates in [src/visualization/cockpit/modules/period-toggle.mjs `_clientDiagnose`](../src/visualization/cockpit/modules/period-toggle.mjs) in the same commit. Use double-escaped apostrophes (`\\'`) inside template-literal strings.

---

## 10. CHECKLISTS

### 10.1 "I'm changing diagnosis copy"

- [ ] Update server templates in `src/analysis/diagnostic-engine.mjs`.
- [ ] Update mirror templates in `src/visualization/cockpit/modules/period-toggle.mjs::getPeriodToggleCode`.
- [ ] Double-escape apostrophes in the emitted-string code (`\\'`).
- [ ] Bump `COCKPIT_CACHE.PRECOMPUTE_SCHEMA_VERSION`.
- [ ] Build client bundle, confirm `dist/client/cockpit.js` size/hash changed.
- [ ] Deploy with `--config config/wrangler.toml` (no `--env`).
- [ ] Smoke test live `/my` with a refresh.

### 10.2 "I'm adding a new section"

- [ ] Add the section name to `deriveSections()` in `src/contracts/factory.mjs`. Decide its `render | empty | locked | hidden` rules.
- [ ] Add a reason code to the parallel `sectionReasons` map.
- [ ] Add a builder in `src/visualization/cockpit/components/`.
- [ ] Wire it into the relevant view builder (`buildPulseView`, etc.).
- [ ] If it adds a field to `d{}`, decide whether to ship it to client via `buildClientDataJSON`.
- [ ] Bump `PRECOMPUTE_SCHEMA_VERSION` if the new field is computed.
- [ ] Bump `PAYLOAD_SCHEMA_VERSION` if the client-side shape changes.

### 10.3 "I'm changing tier gating"

- [ ] Edit only `deriveSections()` in `src/contracts/factory.mjs`.
- [ ] Add a new reason code if introducing a new gating semantic.
- [ ] No precompute bump needed (gating is computed at render-assembly time, not inside `computeCockpitData`).
- [ ] Validate with: free user, pro user, enterprise user, admin, first-visit free user.

### 10.4 "User says my fix isn't live"

In order:

1. **Verify deploy target.** Check the Cloudflare dashboard — which worker owns the `visibility.clodo.dev/*` route? Top-level config.
2. **Verify bundle.** Open `https://visibility.clodo.dev/dist/client/cockpit.js` and grep for the new code or new constant. If it's not there, the bundle didn't build.
3. **Verify SSR.** `view-source:` on `/my` and grep the HTML for the new copy/structure. If absent, server-side code didn't deploy.
4. **Verify cache.** Check `window.__cockpitData.payloadMeta._precomputeMeta.schemaVersion`. If it's lower than `COCKPIT_CACHE.PRECOMPUTE_SCHEMA_VERSION`, the precompute cache is stale. Bump the version and redeploy.
5. **Force refresh.** Append `?refresh=1` to `/my` to bypass consolidated + (transitively) precompute caches.

---

## 11. RELATED DOCS

- [DATA_PIPELINE_ASSESSMENT.md](DATA_PIPELINE_ASSESSMENT.md) — ingestion side: extractors, orchestration, KV writes.
- [COCKPIT_SSR_RENDER_ROLLUP.md](COCKPIT_SSR_RENDER_ROLLUP.md) — four-plane mental model and X-ray diagrams.
- [storage-consistency-model.md](storage-consistency-model.md) — KV/D1/R2 freshness guarantees.
- [SCHEMA_PIPELINE.md](SCHEMA_PIPELINE.md) — payload schema versioning conventions.
- [memories/repo/runtime-knowledge.md](../memories/repo/runtime-knowledge.md) — institutional lessons (deploy target, precompute TTL trap).
