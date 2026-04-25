# Cockpit SSR Render X-Ray

## Purpose

This document breaks the cockpit architecture into separate visuals so we can see:

1. which payloads are deterministic versus non-deterministic
2. what goes out to `ai-engine` and what comes back
3. what belongs to data processing versus presentation
4. what is persisted, where it is persisted, and what is only transient
5. where user-experience regressions usually enter the system

The goal is not just to map components. The goal is to expose payload boundaries so we can improve the user experience without guessing where richness is being lost.

## X-Ray Questions

Use these questions when tracing a regression:

1. Did the issue begin in deterministic computation, or after an AI round-trip?
2. Is the bad state in canonical server data, SSR presentation, client payload, or client recompute?
3. Was the field never produced, produced but not persisted, persisted but not loaded, or loaded but not rendered?

## Core Rule

The cockpit has four distinct planes that should not be mentally collapsed into one path:

1. deterministic processing plane
2. non-deterministic AI enrichment plane
3. presentation plane
4. persistence plane

Most UX regressions happen at the seams between those planes, not inside an isolated component.

## SVG Exports

Open these directly if Mermaid rendering is not visible in your editor:

1. [docs/diagrams/cockpit-xray-system.svg](diagrams/cockpit-xray-system.svg)
2. [docs/diagrams/cockpit-xray-deterministic-vs-ai.svg](diagrams/cockpit-xray-deterministic-vs-ai.svg)
3. [docs/diagrams/cockpit-xray-ai-roundtrip.svg](diagrams/cockpit-xray-ai-roundtrip.svg)
4. [docs/diagrams/cockpit-xray-processing-vs-presentation.svg](diagrams/cockpit-xray-processing-vs-presentation.svg)
5. [docs/diagrams/cockpit-xray-persistence.svg](diagrams/cockpit-xray-persistence.svg)

Execution plan: [docs/COCKPIT_XRAY_IMPROVEMENT_TODOLIST.md](COCKPIT_XRAY_IMPROVEMENT_TODOLIST.md)

## Visual 1: System X-Ray

```mermaid
flowchart LR
   A[Upstream raw analytics and contracts] --> B[Deterministic processing plane]
   A --> C[Persistence plane]
   B --> D[Canonical cockpit object d]
   C --> D
   D --> E[SSR presentation plane]
   D --> F[Client payload bridge]
   F --> G[Client interaction plane]
   B --> H[Non-deterministic AI enrichment plane]
   H --> D
   H --> C

   I[UX regressions] --> I1[Wrong payload produced]
   I --> I2[Right payload not persisted]
   I --> I3[Right payload missing from client bridge]
   I --> I4[Client recompute drifts from SSR]
   I --> I5[AI payload merged without parity guard]
```

## Visual 2: Deterministic vs Non-Deterministic Merge

```mermaid
flowchart TD
   A[analyticsData and contractData] --> B[buildContracts]
   B --> C[computeCockpitData]

   C --> D1[Deterministic local transforms<br/>scatterData sparklineData geoData pageData kpis]
   C --> D2[Deterministic insight and ranking<br/>allInsights ranked quickWins]
   C --> D3[Deterministic causal analysis<br/>extractDiagnosticSignals -> diagnose]
   C --> D4[Deterministic time normalization<br/>timeContext periodKPIs kpiTrend]

   E1[PredictiveAnalyticsService] --> E2[aiEngine.generateForecast]
   E3[user-cockpit background enrichment] --> E4[aiEngine.converse]
   E2 --> F1[SmartForecastResponse validated]
   E4 --> F2[ChatResponse validated]

   D1 --> G[canonical d]
   D2 --> G
   D3 --> G
   D4 --> G
   F1 --> G
   F2 --> G

   H[Deterministic behavior] --> H1[Same input should reproduce same output]
   I[Non-deterministic behavior] --> I1[External model response may vary even for same prompt]
```

### Deterministic payload families

| Payload family | Examples | Behavior |
| --- | --- | --- |
| Contract-normalized input | `contractData`, `appState` | stable for the same source input and feature gates |
| Numeric processing | `kpis`, `health`, `siteHealth`, `periodKPIs`, `kpiTrend` | reproducible calculations |
| Evidence and causal reasoning | `diagnosticSignals`, `diagnosis` | deterministic template selection from local signals |
| Prioritization | `ranked`, `quickWins` | deterministic ranking from insight inputs |

### Non-deterministic payload families

| Payload family | Call path | Behavior |
| --- | --- | --- |
| AI forecasting | `PredictiveAnalyticsService -> aiEngine.generateForecast` | external model output, then locally enriched |
| AI conversational enrichment | `user-cockpit-handler -> aiEngine.converse` | external model output summarized and persisted |
| Other AI capabilities | `classifyIntents`, `refineRecommendations`, `rewriteContent`, `batchAnalyze` | validated but still model-variant outputs |

## Visual 3: AI-Engine Payload Round Trips

```mermaid
flowchart TD
   A[Local caller] --> B{AI use case}
   B --> C[Forecasting]
   B --> D[Conversational enrichment]

   C --> C1[Build timeSeries<br/>date impressions clicks ctr position]
   C1 --> C2[POST /ai/smart-forecast<br/>forecastDays siteUrl confidence includeBriefing]
   C2 --> C3[SmartForecastResponse]
   C3 --> C4[validateAiResponse]
   C4 --> C5[_enrichWithInsights]
   C5 --> C6[aiForecasts merged into d]

   D --> D1[_buildAnalysisContext from consolidatedData]
   D1 --> D2[POST /ai/chat<br/>message analyticsContext history]
   D2 --> D3[ChatResponse]
   D3 --> D4[validateAiResponse]
   D4 --> D5[extract headline and recommendations]
   D5 --> D6[persist latest-ai-result and ai-analysis-status]
```

### Verified AI-engine payloads

| Direction | Payload | Verified fields |
| --- | --- | --- |
| To AI engine for forecast | `generateForecast(timeSeries, options)` | `date`, `impressions`, `clicks`, `ctr`, `position`, `forecastDays`, `siteUrl`, `confidence`, `includeBriefing` |
| Back from AI engine for forecast | `SmartForecastResponse` | validated contract response, then locally enriched into `aiForecasts` |
| To AI engine for chat enrichment | `converse(message, context)` | `message`, `analyticsContext`, `history` |
| Back from AI engine for chat enrichment | `ChatResponse` | validated response, then compressed into persisted `summary` and `recommendations` |

### What matters for UX

- AI payloads are not presentation-ready by themselves.
- They are validated, normalized, and then merged into a presentation model.
- If the user sees generic copy, the fault may be in AI output, local enrichment, field mapping, or the later presentation bridge.

## Visual 4: Data Processing vs Presentation

```mermaid
flowchart LR
   A[Data processing plane] --> A1[contracts]
   A --> A2[computeCockpitData]
   A --> A3[diagnostic engine]
   A --> A4[ranking and insight engines]
   A --> A5[AI normalization and fallback synthesis]

   A5 --> B[canonical d]

   B --> C[SSR presentation]
   B --> D[client payload serialization]

   C --> C1[buildCockpitHTML]
   C --> C2[buildPulseView]
   C --> C3[renderNarrativeStack]
   C --> C4[buildAIView]

   D --> D1[buildClientDataJSON]
   D1 --> D2[window.__cockpitData]
   D2 --> D3[period-toggle]
   D2 --> D4[explore charts]
   D2 --> D5[AI client helpers]
```

### Processing plane

The processing plane decides what the truth model is. That includes:

- normalized base data
- insight extraction
- ranking and quick wins
- diagnosis and signal carry-forward
- AI normalization and deterministic fallbacks

### Presentation plane

The presentation plane decides how that truth model is shown. That includes:

- SSR HTML built from the full `d` object
- reduced browser payload built by `buildClientDataJSON`
- client-side DOM patching and view switches using that reduced payload

### UX implication

If SSR is correct but the interface degrades after interaction, the defect is usually in the presentation bridge, not in the data-processing truth model.

## Visual 5: Persistence X-Ray

```mermaid
flowchart TD
   A[R2 historical analytics] --> B[PredictiveAnalyticsService getHistoricalData]
   C[tenant-scoped KV caches] --> D[user-cockpit read path]
   D --> E[consolidatedData insights link prospects AI status]
   E --> F[compute and render pipeline]

   G[user-cockpit background AI enrichment] --> H[latest-ai-result KV write]
   G --> I[ai-analysis-status KV write]
   J[first-run UX flag] --> K[first-run-seen KV write]

   F --> L[SSR HTML response]
   F --> M[window.__cockpitData]

   N[Persisted] --> N1[R2 daily files]
   N --> N2[KV cached insights and link prospects]
   N --> N3[KV AI enrichment result]
   N --> N4[KV user UX flags and status]

   O[Transient] --> O1[canonical d during render]
   O --> O2[SSR markup]
   O --> O3[window.__cockpitData in browser memory]
```

### Verified persistence surfaces

| Surface | Read/write role | Verified examples |
| --- | --- | --- |
| `R2_ANALYTICS` | read historical inputs | daily files loaded as `gsc/daily/YYYY-MM-DD.json` for forecasting |
| tenant-scoped KV | read cached analysis | `latest-insights-engine`, `latest-link-prospects` |
| `KV_ANALYTICS` via `SafeKvWrite` | write AI/user state | `latest-ai-result`, `ai-analysis-status` |
| browser memory | transient client state | `window.__cockpitData` |

## Canonical Layer Vocabulary

| Layer | Meaning | Canonical shape | Primary producer | Primary consumers |
| --- | --- | --- | --- | --- |
| Raw fields | Input properties from upstream extractors and contracts | `analyticsData.*`, `consolidatedData.*` | API handler + contracts | `computeCockpitData` |
| Metrics / KPIs | Normalized quantitative summaries | `kpis`, `periodKPIs`, `health`, `siteHealth` | `computeCockpitData` | Pulse, AI, Explore |
| Signals | Evidence variables for causal reasoning | `diagnosticSignals` and `diagnosis.signals` | `extractDiagnosticSignals` | `diagnose`, downstream narrative layers |
| Insights | Atomic findings and opportunities | `allInsights`, `findings`, `verdict` | insight engine | ranking, summaries, AI synthesis |
| Priorities | Ordered work queue | `ranked`, `quickWins` | ranking engine | Pulse mission, Action view, AI task links |
| Diagnosis | Chosen top causal story for Pulse | `diagnosis` | diagnostic engine | narrative stack, pulse lede, AI fallback synthesis, period toggle |
| Narrative | Human wording and presentation of diagnosis | rendered strings in narrative components | SSR components and client DOM patchers | user-facing Pulse surfaces |
| Forecast / briefing | Forward-looking synthesis | `aiForecasts` | AI engine or synthesized fallback | AI view |
| Session / mission state | User workflow state | `sessionState`, `weeklyMissionState`, `streakState` | compute pipeline | Pulse and Action workflow surfaces |

## Pipeline Checkpoints

### 1. Contract Boundary

File: `src/render/cockpit/entry.mjs`

`buildContracts` produces `contractData` and `appState` before rendering starts.

Drop risk here:

- upstream fields missing from contract defaults
- app state not attached, causing populated sections to appear hidden later

Questions to ask:

- Did the input object contain the field?
- Did contract normalization preserve it?
- Did `appState.sections` gate the destination section off?

### 2. Compute Merge Boundary

File: `src/visualization/cockpit/cockpit-renderer.mjs`

`computeCockpitData` is the main roll-up merge point. This is where:

- raw extractor outputs become `scatterData`, `sparklineData`, `pageData`, `kpiData`
- insight engine output becomes `allInsights`, `verdict`, `findings`
- ranking becomes `ranked` and `quickWins`
- time normalization becomes `kpiTrend`, `timeContext`, `periodKPIs`
- diagnosis is created from `extractDiagnosticSignals(...)` and `diagnose(...)`
- `aiForecasts` is normalized, then possibly enriched from `diagnosis` and `ranked`

This is also where deterministic and non-deterministic payloads first become a single user-facing object graph.

Drop risk here:

- object is computed but not returned from `computeCockpitData`
- wrong field name used during AI or narrative merge
- richer source available but replaced by compressed fallback

### 3. SSR Render Boundary

Files:

- `src/visualization/cockpit/cockpit-html-refactored.mjs`
- `src/visualization/cockpit/components/pulse-view.mjs`
- `src/visualization/cockpit/components/narrative-stack.mjs`
- `src/visualization/cockpit/components/pulse-lede.mjs`
- `src/visualization/cockpit/components/ai-view.mjs`

SSR receives the full computed `d` object.

This means first paint can use richer objects than the browser later receives.

Example:

- `buildPulseView(d)` passes full `diagnosis`, `timeContext`, `periodKPIs`, `siteHealth`, `ranked`, `sessionState`
- `renderNarrativeStack(...)` builds summary line and human note from full SSR inputs
- `buildAIView(d)` can use full `aiForecasts`, `diagnosis`-derived fallback synthesis, and ranked priorities

Drop risk here:

- SSR component reads the wrong field from an otherwise-correct object
- one SSR section uses richer shape than another section using the same conceptual object

### 4. Client Hydration Boundary

File: `src/visualization/cockpit/utils/data-helpers.mjs`

`buildClientDataJSON(d)` is the highest-risk silent drop point.

It does **not** serialize the full `d` object. It serializes only a selected subset into `window.__cockpitData`.

Current important client payload examples:

- included: `ranked`, `scatter`, `geo`, `sparklines`, `health`, `kpis`, `meta`, `siteStats`, `keywordTrends`, `contentRewrites`, `aiForecasts`, `kpiTrend`, `actionEvents`, `diagnosis`, `consolidatedData`, `opportunities`, `authContext`
- excluded by default: many SSR-only fields and richer merged objects not explicitly listed here

Drop risk here:

- SSR has the field but client code never receives it
- `diagnosis` is present but related supporting context is absent
- client modules recompute from a reduced subset and lose richness

This is the key boundary between processing truth and interactive UX behavior.

## Important Merge Paths

### Diagnosis Path

1. `periodKPIs` + `indexingResults` + `scatterData` + `sparklineData` + `allInsights` + `ranked`
2. `extractDiagnosticSignals(...)`
3. `diagnose(diagnosticSignals)`
4. `diagnosis`
5. SSR consumers:
   - `renderNarrativeStack`
   - `renderPulseLede`
   - AI fallback synthesis in `cockpit-renderer`
6. Client consumer:
   - `period-toggle` via `window.__cockpitData.diagnosis`

Highest drop-risk area:

- client-side fallback diagnosis in `period-toggle.mjs` can drift from the canonical server diagnosis contract

### Narrative Path

1. `diagnosis`
2. `timeContext`
3. `periodKPIs`
4. `renderNarrativeStack(...)`
5. summary line + summary note + severity pill + nested lede
6. client period toggle mutates `.ns-headline`, `.ns-subline`, `.ns-severity`

Highest drop-risk area:

- SSR top summary is rich, but client DOM patch path only updates a compressed subset

### AI Briefing Path

1. raw `predictions?.aiForecasts` or `trends?.aiForecasts`
2. `normalizeAIForecasts(...)`
3. if missing, `_synthesizeBriefingFromInsights(ranked, diagnosis, allInsights, periodKPIs)`
4. merged `aiForecasts`
5. `buildAIView(d)`

Highest drop-risk area:

- fallback synthesis reads stale field names from `diagnosis`
- AI view receives object with partial fields and displays generic summary text

### Persistence Path

1. historical analytics is read from `R2_ANALYTICS`
2. tenant-scoped cached analysis may be read from KV
3. background AI enrichment may write `latest-ai-result`
4. onboarding or status flags may write KV markers like `ai-analysis-status` or `first-run-seen`
5. render builds transient `d`
6. SSR sends HTML and client bridge sends `window.__cockpitData`

Highest drop-risk area:

- persisted analysis exists, but the render path never reloads it into the canonical object
- persisted richer AI result is compressed into a thinner presentation payload

## SSR vs Client Difference Table

| Surface | SSR uses full `d`? | Client uses reduced `window.__cockpitData`? | Main risk |
| --- | --- | --- | --- |
| Pulse first paint | Yes | No | SSR can be richer than later interactions |
| Narrative stack initial HTML | Yes | No | hydrated client toggle may overwrite with reduced copy |
| Pulse lede initial HTML | Yes | No | client patch path may not preserve same text logic |
| AI view initial HTML | Yes | Partially | summary can differ after client-side helpers run |
| Explore charts | No, mostly client-driven after payload | Yes | only serialized chart-safe fields available |
| Period toggle | No after interaction | Yes | recompute uses limited payload and simplified logic |

## Known High-Risk Drop Points

### A. `computeCockpitData` return surface

If a derived object is computed but not returned, it is effectively dropped for both SSR and client.

### B. `buildClientDataJSON`

If a field exists in SSR but is not serialized, it is dropped for all browser-side interactions.

### C. Client fallback recompute modules

If browser modules rebuild objects from limited inputs, they can degrade richer SSR output into simplified local output.

The main example is `period-toggle.mjs`.

### C1. AI compression after response validation

An external response can be valid and still lose UX richness if local post-processing compresses it into smaller summary fields before presentation.

### D. Section gating

Even populated data can appear missing if `appState.sections` or equivalent section gating hides the section.

### E. Field-name drift

Objects survive the merge, but consumers read old field names like `headline` instead of `headlineText`.

## Audit Method

To trace a suspected drop:

1. Start at the final visual surface that looks wrong.
2. Identify whether the bad state appears on SSR first paint or only after client interaction.
3. If SSR is already wrong, inspect `computeCockpitData` merge and the SSR component consumer.
4. If SSR is correct but interaction is wrong, inspect `buildClientDataJSON` and the client module using `window.__cockpitData`.
5. Compare the canonical server object shape with any client-local fallback object shape.

## Practical Heuristic

Use this quick rule when debugging:

- Wrong on first load: likely contract, compute merge, or SSR consumer issue
- Right on first load but wrong after toggle or client action: likely client JSON omission or fallback recompute drift
- Right in one section but wrong in another: likely field-name drift or parallel consumer mismatch

## Most Important Architectural Insight

The cockpit does **not** have one single render path.

It has four distinct semantic stages:

1. canonical compute path that builds rich merged objects
2. AI enrichment path that may inject non-deterministic payloads
3. SSR component path that consumes the full object graph
4. client interaction path that consumes a reduced serialized subset and sometimes recomputes locally

The most important seam for UX work is the handoff from canonical object graph to reduced interactive payload. The second most important seam is the point where validated AI responses are compressed and merged into the presentation model.

## Best Good Bad Ugly

### Best

What is strong:

- deterministic compute and diagnosis paths are clearly separated from rendering concerns
- AI engine responses are contract-validated before use
- pipeline has natural layering: contracts, compute, SSR, client bridge
- persistence already has meaningful anchors in R2 and tenant-scoped KV

How to preserve it:

1. treat `computeCockpitData` as the canonical truth contract and keep its shape versioned
2. maintain response validation on all AI entry points and fail gracefully to deterministic fallbacks
3. keep tenant-scoped persistence discipline and avoid unscoped fallback reads

### Good

What is workable but needs tightening:

- deterministic and AI payloads are merged into one `d` object, which is useful but can blur provenance
- AI enrichment has safe non-fatal behavior and cache writes, but presentation provenance is not explicit
- section gating and telemetry support exist, but parity checks are not complete end-to-end

How to improve it:

1. add payload provenance tags (`source: deterministic | ai | persisted`) before rendering
2. add parity assertions between SSR `d` and `window.__cockpitData` for critical families (`diagnosis`, `aiForecasts`, `ranked`)
3. snapshot key payloads at boundary checkpoints in debug mode to speed root-cause analysis

### Bad

What is causing current UX regressions:

- reduced client bridge omits rich fields available during SSR
- client recompute paths can overwrite richer SSR text with thinner fallback copy
- field-name drift risk remains across parallel consumers of the same conceptual object

How to handle it:

1. define a critical-field allowlist that must exist in both SSR and client payload surfaces
2. create a boundary contract test suite that compares SSR render inputs and client bridge outputs
3. centralize field names in constants to prevent `headline` versus `headlineText` style divergence

### Ugly

What can silently degrade trust if not fixed:

- non-deterministic AI outputs can be valid but semantically uneven, then get compressed again before display
- persisted AI summaries can become stale and still appear authoritative without freshness and provenance cues
- users cannot currently see whether a value came from deterministic compute, AI inference, or stale cache

How to handle it:

1. expose provenance and freshness chips in UI for AI-derived narrative sections
2. add staleness thresholds and automatic downgrade language for cached AI summaries
3. keep raw validated AI payload plus normalized display payload to avoid irreversible compression
4. add trust-safe fallbacks that explicitly state when deterministic logic replaced unavailable AI enrichment

## Practical UX Improvement Targets

If the goal is an improved user experience, the highest-value engineering targets are:

1. make deterministic and AI-sourced fields visibly distinguishable in debug output
2. add parity checks between full SSR `d` and `window.__cockpitData`
3. preserve richer AI response structures longer before compressing them for display
4. track persistence provenance so each rendered field can answer: computed now, loaded from cache, or returned from AI