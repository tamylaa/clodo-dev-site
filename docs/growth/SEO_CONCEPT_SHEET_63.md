# SEO Concept Sheet (63)

Scope rule: vertical depth first. No new phase starts until the current phase DoD is met.

Phase gates:
- Phase 1 (Now): Data trust and crawl reliability (render confidence, false-positive suppression)
- Phase 2 (Now): Technical integrity (canonical, redirects, duplicate/index hygiene)
- Phase 3 (Now): SERP ownership depth (feature ownership + answer-surface tracking)
- Phase 4 (Later): Authority/entity intelligence
- Phase 5 (Out-of-scope for current cycle): Behavioral + advanced infra-heavy signals

Status legend:
- live: implemented and actively used in pipeline/UI
- partial: implemented but shallow, data-dependent, or missing reliability/completeness
- missing: not implemented as an active detector/workflow

Confidence legend:
- high: directly verified in active modules
- medium: inferred from adjacent modules or partial wiring
- low: listed/marketing-level only or no active runtime evidence

| # | Concept | Status | Confidence level | Owning file/module | Next action | Now/Later/Out-of-scope |
|---|---|---|---|---|---|---|
| 1 | Content decay | live | high | `src/insights/content-decay-detector.mjs` | Add confidence gating from render quality before surfacing decay root cause hints. | Now |
| 2 | Keyword cannibalization | live | high | `src/insights/cannibalization-detector.mjs` | Add canonical/redirect recommendation ties to technical detector outputs. | Now |
| 3 | Topical authority | partial | medium | `src/analysis/content-briefs.mjs` | Add explicit cluster authority score and competitor delta metric. | Later |
| 4 | Content velocity | partial | medium | `src/ai/orchestrator-extraction.mjs` | Promote audit diffs into time-series velocity KPI per cluster. | Later |
| 5 | Content gaps | live | high | `src/extractors/serp-analyzer.mjs`, `src/analysis/content-briefs.mjs` | Add confidence scoring and prioritization by expected clicks. | Now |
| 6 | Topic clusters / pillar pages | live | medium | `src/analysis/opportunity-scorer.mjs` | Add pillar-support graph and orphan cluster alerting. | Later |
| 7 | Thin content | partial | high | `src/insights/thin-content-detector.mjs`, `src/extractors/content-analyzer.mjs` | Block/soften flags when render confidence is low; then retune thresholds. | Now |
| 8 | Duplicate content | partial | medium | `src/ai/prompt-builder.mjs` | Create first-class duplicate detector (URL/title/body similarity + canonical state). | Now |
| 9 | Content republishing | partial | medium | `src/analysis/content-differ.mjs` | Add republish pattern detector (date update without material delta). | Later |
| 10 | Named entity recognition | partial | medium | `ai-engine/src/lib/schemas/entity-extraction.schema.mjs` | Wire NER output into insights feed and cockpit cards. | Later |
| 11 | Entity salience | missing | low | `ai-engine` (not surfaced in VA runtime) | Add salience scoring per page and cluster rollup. | Later |
| 12 | Entity co-occurrence | missing | low | `ai-engine` (not surfaced in VA runtime) | Add co-occurrence matrix and competitor comparison. | Later |
| 13 | Semantic distance | partial | medium | `src/insights/semantic-cannibalization-detector.mjs` (cosine similarity via ai-engine embeddings, confidence-gated) | Add distance-to-intent centroid scoring by query cluster. | Later |
| 14 | Knowledge Graph inclusion | missing | low | none | Add KG presence checker and entity panel ownership tracker. | Later |
| 15 | E-E-A-T signals | partial | low | `src/workers/user-cockpit.mjs` (capability listing) | Implement measurable E-E-A-T heuristics (author, citations, trust signals). | Later |
| 16 | Passage-level indexing | missing | low | none | Add passage candidate extraction and snippet-lift opportunities. | Out-of-scope |
| 17 | Co-citation | missing | low | none | Add citation overlap analysis with competitors. | Out-of-scope |
| 18 | Crawl budget | missing | low | none | Add crawl-frequency proxy from logs/indexing APIs. | Out-of-scope |
| 19 | Index bloat | live | high | `src/insights/index-quality-detector.mjs`, `src/extractors/gsc-indexing.mjs` | Index quality ratio detector live; add excluded-page anomaly alerts. | Now |
| 20 | Orphan pages | live | high | `src/insights/link-graph-detector.mjs`, `src/analysis/link-graph.mjs` | Confidence-gated via `_isConfidenceEligible`; add URL normalization. | Now |
| 21 | Core Web Vitals | live | high | `src/extractors/pagespeed.mjs` | Add historical trend thresholds and regression alerts. | Later |
| 22 | Redirect chains | live | high | `src/insights/technical-integrity-detector.mjs` | Keep threshold calibration and confidence gating tuned against production crawl data. | Now |
| 23 | JavaScript rendering | missing | high | `src/extractors/content-analyzer.mjs` | Add render-mode and confidence pipeline; optional rendered fetch path. | Now |
| 24 | Faceted navigation | missing | low | none | Add parameterized-URL clustering and canonical/noindex checks. | Later |
| 25 | Log file analysis | missing | low | none | Add optional log-ingest module for bot crawl diagnostics. | Out-of-scope |
| 26 | Mobile-first indexing | partial | medium | `src/extractors/pagespeed.mjs` | Add mobile-vs-desktop parity checks for key content elements. | Later |
| 27 | Canonical tags | live | high | `src/insights/technical-integrity-detector.mjs`, `src/extractors/content-analyzer.mjs` | Canonical conflict detector live; add cross-domain mismatch depth. | Now |
| 28 | Hreflang | missing | low | none | Add hreflang extraction and bidirectional integrity checks. | Later |
| 29 | Share of voice (SOV) | partial | medium | `src/extractors/serp-analyzer.mjs` | Add explicit SOV metric by keyword set and competitor domain. | Now |
| 30 | SERP feature ownership | partial | medium | `src/extractors/serp-analyzer.mjs`, `src/insights/search-appearance-advisor.mjs` | Add ownership matrix by feature type over time. | Now |
| 31 | AI Overview inclusion | partial | medium | `src/insights/answer-surface-trendline.mjs`, `src/insights/serp-ownership-detector.mjs` | Expand from grouped tracking to feature-level source attribution by query family. | Now |
| 32 | Zero-click impact | live | high | cockpit explore/pulse rendering + opportunity scoring | Add segment drill-down by query intent and device. | Later |
| 33 | Rank decay monitoring | live | high | `src/insights/content-decay-detector.mjs`, `src/insights/disappearing-pages-detector.mjs` | Add per-page decay confidence and stabilization windows. | Later |
| 34 | SERP volatility | live | medium | cockpit ranking trend modules | Add volatility source attribution (algorithm vs competitor changes). | Later |
| 35 | CTR vs expected | live | high | `src/analysis/opportunity-scorer.mjs` | Continue site-specific CTR calibration validation. | Now |
| 36 | Brand vs non-brand ratio | live | high | `src/insights/brand-classifier.mjs` | Add trend chart and target band alerts. | Later |
| 37 | SERP ownership | live | high | `src/insights/serp-ownership-detector.mjs`, `src/extractors/serp-analyzer.mjs` | Detector live; consolidate with SOV + feature ownership into one model. | Now |
| 38 | Position zero | partial | medium | `src/visualization/insight-competitive.mjs` (recommendations) | Add explicit won/lost position-zero tracker. | Now |
| 39 | Link velocity | partial | medium | `src/ai/orchestrator-content.mjs` (backlink trends) | Add velocity anomaly detection and pacing alerts. | Later |
| 40 | Link decay | partial | medium | `src/ai/orchestrator-content.mjs` (gained/lost domains) | Add impact-weighted decay (authority and page relevance). | Later |
| 41 | Toxic link detection | missing | low | none | Add toxicity provider integration + disavow workflow. | Out-of-scope |
| 42 | Anchor text distribution | missing | low | none | Add anchor mix histogram and over-optimization checks. | Later |
| 43 | Internal link equity | partial | high | `src/analysis/link-graph.mjs` | Add weighted PageRank-like propagation and equity delta simulations. | Later |
| 44 | Unlinked brand mentions | missing | low | none | Add web mention ingestion and convert-to-link opportunities. | Out-of-scope |
| 45 | Link gap analysis | partial | medium | `src/agents/link-prospect-agent.mjs` | Add deterministic gap score per competitor topic cluster. | Later |
| 46 | Search intent classification | live | high | `src/ai/keyword-intent.mjs` | Add precision telemetry and confusion matrix sampling. | Later |
| 47 | Intent mismatch | live | high | `src/ai/keyword-intent.mjs` | Tie fixes directly to page templates and conversion modules. | Now |
| 48 | Keyword clustering | live | medium | opportunity/cockpit clustering modules | Add cluster quality score and drift detection. | Later |
| 49 | Long-tail opportunity | live | medium | `src/analysis/opportunity-scorer.mjs` | Add conversion-prioritized long-tail ranking. | Later |
| 50 | Zero-volume keywords | missing | low | none | Add opportunity intake from SERP/autocomplete sources. | Out-of-scope |
| 51 | Search demand curve | partial | medium | scoring + trend modules | Add explicit demand-curve model by topic family. | Later |
| 52 | Seasonal trends | partial | medium | predictive/trend modules | Add seasonality decomposition and forecast confidence bands. | Later |
| 53 | Pogo-sticking | missing | low | none | Requires behavioral telemetry ingestion. | Out-of-scope |
| 54 | Dwell time | missing | low | none | Requires analytics event integration. | Out-of-scope |
| 55 | Scroll depth | missing | low | none | Requires frontend event instrumentation. | Out-of-scope |
| 56 | Engagement as ranking signal | missing | low | none | Requires merged behavioral + SEO model. | Out-of-scope |
| 57 | Branded search growth | partial | medium | `src/insights/brand-classifier.mjs` | Add time-series growth trend and benchmark targets. | Later |
| 58 | GEO (generative engine optimization) | partial | medium | `src/insights/answer-surface-trendline.mjs` | Add per-surface breakout and confidence by data source. | Now |
| 59 | AEO (answer engine optimization) | partial | medium | `src/insights/answer-surface-trendline.mjs` | Add per-surface breakout and confidence by data source. | Now |
| 60 | Vector / semantic search | live | high | `src/insights/semantic-cannibalization-detector.mjs` (confidence-gated, ai-engine wiring live) | Expand embeddings use beyond cannibalization into coverage scoring. | Later |
| 61 | Neural matching | missing | low | none | Add proxy signals only after answer-surface baseline is stable. | Out-of-scope |
| 62 | Structured data coverage | partial | high | `src/extractors/content-analyzer.mjs`, `src/insights/search-appearance-advisor.mjs` | Add site-wide required-vs-present schema coverage matrix. | Now |
| 63 | Author / byline authority | missing | low | none | Add byline extraction + author entity authority scoring. | Later |

## Anti-scope-creep Implementation Order

Do not open new tracks until prior DoD is complete.

### Phase 1 (Now) — Data Trust Core
- ✅ Implement render confidence in `content-analyzer`.
- ✅ Add low-confidence suppression for thin/orphan/heading assertions (semantic-cannibalization, link-graph detectors gated by `_isConfidenceEligible`).
- ✅ Confidence visible in cockpit (confidenceSummary in insights-engine output; rendered in insights summary card when low-confidence pages exist).
- DoD: false-positive rate reduced on SSR/JS sites; confidence visible in cockpit.
- **Status: DoD MET** — confidence gating active, cockpit renders confidence summary, 6693 tests green.

### Phase 2 (Now) — Technical Integrity Core
- ✅ Add canonical conflict detector (`technical-integrity-detector.mjs`).
- ✅ Add redirect chain detector with chain-depth + loop evidence (`technical-integrity-detector.mjs`).
- ✅ Add index-quality ratio detector (`index-quality-detector.mjs`).
- DoD: deterministic issue counts + concrete URL-level remediation list.
- **Status: DoD MET** — canonical + index-quality + redirect chain/loop integrity checks live with URL-level evidence.

### Phase 3 (Now) — SERP Ownership Depth
- ✅ Add SERP ownership detector (`serp-ownership-detector.mjs`).
- ✅ Add explicit ownership trendline snapshots + rollups persisted to R2 (7d/28d deltas).
- ✅ Add answer-surface visibility model (GEO/AEO/AIO grouped) with scheduled persistence and normalization.
- ✅ Add trend deterioration detector for ownership regression (7d vs 28d).
- 🔲 Add position-zero won/lost tracking — #38 partial.
- DoD: ownership trendline and opportunity delta in Explore/Pulse.
- **Status: PARTIAL** — ownership trendline + grouped answer-surface + deterioration detection are live; position-zero tracking and deeper feature-level ownership matrix remain pending.

### Phase 4 (Later) — Authority + Entity Depth
- Entity salience/co-occurrence/topical authority/link gap depth.

### Phase 5 (Out-of-scope this cycle)
- Behavioral telemetry (pogo, dwell, scroll), log-file analysis, crawl budget simulator, toxicity engine.
