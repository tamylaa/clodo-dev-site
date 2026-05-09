# `/my` Experience Scorecard & Delivery Roadmap
_Owner: Visibility Analytics · Last updated: 2026-04-24_

This document captures two iterations of the weighted scorecard we produced for
the `/my` cockpit, a 25-task execution list derived from the latent-point gaps,
and an audit of whether the deep detector/insight stack is actually reaching the
presentation and agentic API layers.

---

## 1. Scorecard — Iteration 1 (code-skim)

First pass, derived from surface reads only. Intentionally conservative.

| # | Dimension                         | Wt | Score | Wt·Score |
|---|-----------------------------------|---:|------:|---------:|
| 1 | Usefulness                        | 10 | 78    | 780 |
| 2 | Usability                         |  8 | 72    | 576 |
| 3 | Actionability / Utility           |  9 | 72    | 648 |
| 4 | Delight                           |  3 | 55    | 165 |
| 5 | Confidence / Trust                | 10 | 72    | 720 |
| 6 | Automation / Auto-pilot           |  9 | 76    | 684 |
| 7 | Low friction                      |  8 | 74    | 592 |
| 8 | Low cognitive load                |  8 | 70    | 560 |
| 9 | Full use of available data        |  7 | 75    | 525 |
| 10| Deterministic capability          |  6 | 82    | 492 |
| 11| Non-deterministic capability      |  5 | 58    | 290 |
| 12| Freshness & liveness              |  5 | 82    | 410 |
| 13| Resilience / graceful degradation |  4 | 80    | 320 |
| 14| Personalization & continuity      |  3 | 62    | 186 |
| 15| Accessibility & i18n              |  2 | 65    | 130 |
| 16| Performance                       |  3 | 76    | 228 |
|   | **Total**                         |100 |       | **7 306 → 73.1** |

---

## 2. Scorecard — Iteration 2 (evidence-validated)

Revised after deeper reads into [src/insights/insights-engine.mjs](src/insights/insights-engine.mjs),
[src/ai/ai-provider.mjs](src/ai/ai-provider.mjs),
[src/analysis/diagnostic-engine.mjs](src/analysis/diagnostic-engine.mjs),
[src/feedback/anomaly-detector.mjs](src/feedback/anomaly-detector.mjs),
[src/visualization/cockpit/modules/keyboard.mjs](src/visualization/cockpit/modules/keyboard.mjs),
[src/visualization/cockpit/modules/freshness-poll.mjs](src/visualization/cockpit/modules/freshness-poll.mjs),
[src/visualization/cockpit/utils/session-state.mjs](src/visualization/cockpit/utils/session-state.mjs),
[src/insights/auto-fix-generator.mjs](src/insights/auto-fix-generator.mjs),
[src/workflows/step-registry.mjs](src/workflows/step-registry.mjs),
[src/workers/user-cockpit.mjs](src/workers/user-cockpit.mjs).

| # | Dimension                     | Wt | v1 | **v2** | Wt·v2 | Key evidence that moved the needle |
|---|-------------------------------|---:|---:|------:|------:|---|
| 1 | Usefulness                    | 10 | 78 | **84** | 840 | ~40-detector insights engine, backlinks step registered, PageSpeed/CWV integrated, auto-fix generator. GA4 still absent. |
| 2 | Usability                     |  8 | 72 | **74** | 592 | Discoverable keyboard shortcuts (1/2/3, arrows, Esc). |
| 3 | Actionability / Utility       |  9 | 72 | **76** | 684 | In-app content brief, growth plan generator, auto-fix JSON-LD/FAQ/CWV sprint, share outcomes. |
| 4 | Delight                       |  3 | 55 | 55    | 165 | Unchanged. |
| 5 | Confidence / Trust            | 10 | 72 | **76** | 760 | Per-template `confidence`, stale-data alerts. |
| 6 | Automation / Auto-pilot       |  9 | 76 | **80** | 720 | SWR + post-OAuth warm + 5-min freshness poll + `ctx.waitUntil` reparse + anomaly auto-detect. |
| 7 | Low friction                  |  8 | 74 | **76** | 608 | SWR + auto-reveal refreshes. |
| 8 | Low cognitive load            |  8 | 70 | 70    | 560 | Unchanged — dense Pulse header still real. |
| 9 | Full use of available data    |  7 | 75 | **84** | 588 | Detectors + CWV + intent + ownership (3 flavors) + EEAT + entity + LLM citation. |
| 10| Deterministic capability      |  6 | 82 | **88** | 528 | 10 diagnostic templates, 5 anomaly classes, 7 narrative templates, ranking formula `0.4·clicks + 0.35·ease + 0.25·confidence`. |
| 11| Non-deterministic capability  |  5 | 58 | **70** | 350 | Anthropic/OpenAI/Azure fallback, retry/backoff, cost tracking, JSON-mode, self-heal reparse. |
| 12| Freshness & liveness          |  5 | 82 | **86** | 430 | SWR + 5-min poll + `X-Refreshing` + freshness chip. |
| 13| Resilience                    |  4 | 80 | **84** | 336 | Per-detector fail-safe, lock coalescing, safe KV writes. |
| 14| Personalization & continuity  |  3 | 62 | **68** | 204 | Returning-user state + streak + attribution window + weekly mission sync. |
| 15| Accessibility & i18n          |  2 | 65 | **68** | 136 | +10 for real keyboard layer & reduced-motion; −3 for self-introduced English-only next-action pill labels in `narrative-stack.mjs`. |
| 16| Performance                   |  3 | 76 | **78** | 234 | Parallel detectors + SWR + progressive loading. |
|   | **Total**                     |100 |    |       | **7 735 → 77.4** | **+4.3 vs v1** |

### 2.1 What under-credited in v1
- **Breadth of detectors** — `runInsightsEngine` orchestrates ≈40 detectors in parallel with per-detector failure isolation.
- **AI provider depth** — multi-provider fallback chain + cost tracking + JSON-mode + self-heal reparse.
- **Keyboard/a11y layer** — real `[role="tablist"]` arrow nav, `1/2/3` switch, `Esc` close, `Enter` send.
- **Diagnostic rigor** — 10 templates × `severity` + `confidence` + `causeLabel`.

### 2.2 Self-caught regressions / gaps
- **i18n leak introduced in the 2026-04-23 batch** — `_buildPulseNextAction` in [src/visualization/cockpit/components/pulse-view.mjs](src/visualization/cockpit/components/pulse-view.mjs) hardcodes English strings into the narrative pill.
- **GA4 not integrated** — only billing/pricing string references.
- **No `Ctrl+K` command palette** despite discrete shortcuts existing.
- **~40 detectors computed but not fully surfaced in Pulse/Action/Growth** — see §3.

---

## 3. Are we 100% utilizing the ~40 detectors / backlinks / CWV / intent / EEAT?

**No. Short answer: we compute a lot more than we show.**

Measured by grep on [src/visualization/cockpit/](src/visualization/cockpit/):

| Signal produced | Computed in | Surfaced in `/my` | Status |
|---|---|---|---|
| `insightsEngine.insights[]` (~40 detectors) | [src/workers/user-cockpit.mjs](src/workers/user-cockpit.mjs) L1619-1702 | Only spread into [explore-view.mjs](src/visualization/cockpit/components/explore-view.mjs) L361 | **Under-utilized.** Pulse/Action/Growth do not render detector cards. |
| Backlinks (`latest-backlinks`, `backlink-trends`) | [src/workflows/step-registry.mjs](src/workflows/step-registry.mjs) (`runBacklinkAnalysis`) | Not read by cockpit components | **Missing surface.** |
| CWV (`lcp`, `inp`, `cls`) | `_runPageSpeedAudit` in analytics-orchestrator | Only composite "Site Health" score in [cockpit-renderer.mjs](src/visualization/cockpit/cockpit-renderer.mjs) L366 | **Partial.** Root-cause detail not rendered. |
| Intent/journey, EEAT, entity authority, vernacular, voice | [src/insights/](src/insights/) | None of these detector outputs render as dedicated cards | **Missing.** |
| Auto-fix artefacts (Org/sameAs/FAQ JSON-LD, CWV sprint, vernacular brief) | [src/insights/auto-fix-generator.mjs](src/insights/auto-fix-generator.mjs) | Referenced by action-view but no "copy-paste JSON-LD" UI | **Partial.** |
| Anomaly detector (5 classes) | [src/feedback/anomaly-detector.mjs](src/feedback/anomaly-detector.mjs) | Not surfaced as a badge or timeline on `/my` | **Missing.** |
| AI provider (multi-provider, chat) | [src/ai/ai-provider.mjs](src/ai/ai-provider.mjs) | AI view chat only; no assistant grounded on diagnosis+KPIs+top-3 detectors | **Partial.** |

The cockpit's presentation/agentic layer presently spends most of its budget on
the GSC-derived **KPI strip + diagnosis + ranked opportunities**. The deep
detector outputs and structured auto-fix artefacts are **one level away** from
the user — computed server-side, stored in KV, but rarely rendered.

**Implication for the score**: delivering items T01–T10 below would predictably
lift Usefulness, Utility, Confidence, and Delight by 4–8 points each at zero
additional data-cost.

---

## 4. Delight through less friction & less cognitive load — the strategy

Delight at this score (55) is bounded by two upstream constraints, not by the
absence of whimsy. Fix these and delight rises without adding ornament:

1. **Reduce the number of decisions demanded before the first useful output.**
   The Pulse view currently offers, simultaneously: view tabs, period toggle,
   narrative pills, KPI strip, diagnosis card, ranked list, and secondary
   controls. Target: **one primary thing on the fold**, everything else demoted.
2. **Make the next action obvious and one-click.**
   A user who lands on `/my` should see one sentence of diagnosis, one
   next-action chip, and one CTA. Everything else is progressive disclosure.
3. **Make the system feel alive without being loud.**
   Freshness chip + `X-Refreshing` toast are good. Add subtle state-change
   micro-animations (200 ms fade/slide) honored under `prefers-reduced-motion`.
4. **Give the system a memory.**
   Returning users should see "Since your last visit: +12 clicks, 2 new
   opportunities". We already compute session-state; wire it into the header.
5. **Ground surprise in explanation.**
   Every non-deterministic output (AI answer, anomaly alert) must carry a
   `causeLabel`, `confidence`, and "what changed" link.

**Cognitive-load scorecard for the Pulse fold, current vs target:**

| Fold element | Current | Target |
|---|---:|---:|
| Simultaneously visible controls | ~12 | ≤4 |
| Distinct numeric values above fold | ~8 (KPI strip 4 + streak + health + severity + confidence) | 3 (one headline + one trend + one freshness) |
| Required click path to first action | 2–3 | 1 |
| Explicit next-action | Narrative pill | Dedicated CTA button |

---

## 5. The 25 tasks — ordered by (score gap × weight × tractability)

Gap column = latent points available on the weighted scorecard.
Phase column = **P0 ship this sprint · P1 next sprint · P2 quarter**.

### Friction + cognitive load (highest-latent)

| # | Task | Dim | Gap | Phase |
|--:|---|---|---:|:--:|
| T01 | Build the **sticky single-card Pulse header** (diagnosis + freshness + next-action + period toggle) and demote KPI strip below fold on viewports <1200 px. | Cognitive load | 240 | P0 |
| T02 | Replace the narrative pill row with a **primary CTA button** ("Fix this now" / "See what changed") bound to `nextAction.target`. | Actionability + delight | 60 | P0 |
| T03 | Ship **`Ctrl+K` command palette** (tabs, filters, actions, detectors) on top of the existing `keyboard.mjs` layer. | Usability | 208 | P0 |
| T04 | Add **"Since your last visit"** summary chip using existing `session-state.mjs`. | Personalization | 64 | P0 |
| T05 | Add **subtle micro-animations** (200 ms) to all severity/freshness/anomaly state changes under `prefers-reduced-motion` gate. | Delight | 45 | P0 |

### Close the i18n / a11y debts

| # | Task | Dim | Gap | Phase |
|--:|---|---|---:|:--:|
| T06 | **Close the next-action pill i18n leak** — add `pulse.narrativeStack.nextAction.*` and `pulse.narrativeStack.freshness.*` keys in [src/i18n/locales/en.mjs](src/i18n/locales/en.mjs); route `_buildPulseNextAction` + `_freshnessChip` through `t()` with fallback. | A11y/i18n | 10 | P0 |
| T07 | Add **WCAG AA contrast verification** for all severity pills + add visible focus-ring on `.kpi-card`, `.insight-card`, `.ns-summary-pills > *`. | A11y | 15 | P1 |
| T08 | Add **unit test** for `_buildPulseNextAction` severity cascade + `_buildPulseFreshness` age derivation in [tests/unit/](tests/unit/). | Confidence | 12 | P0 |

### Surface the under-utilized detectors (biggest single under-credit)

| # | Task | Dim | Gap | Phase |
|--:|---|---|---:|:--:|
| T09 | **Detector spotlight card** on Pulse: rotate top 3 of `insightsEngine.insights[]` ranked by `severity × confidence` with "Why this matters" + "Fix now" CTAs. | Usefulness | 160 | P0 |
| T10 | Render **backlinks signal chip** on Pulse using `latest-backlinks` + `backlink-trends` (new/lost/total delta). | Usefulness / Data | 70 | P1 |
| T11 | Render **CWV root-cause** inside Site Health card (click to expand → LCP/INP/CLS + cause label). | Usefulness | 50 | P1 |
| T12 | Render **EEAT / entity-authority / vernacular** detectors as a "Content quality" accordion card. | Usefulness / Data | 60 | P1 |
| T13 | Add **"Copy JSON-LD"** inline action surface for auto-fix artefacts (Org/sameAs/FAQ). | Actionability | 40 | P1 |
| T14 | Surface **anomaly-detector output** as a timeline ribbon at the top of Pulse (clickable → explains cause). | Confidence / delight | 55 | P1 |

### Agentic layer (bridges deterministic + non-deterministic)

| # | Task | Dim | Gap | Phase |
|--:|---|---|---:|:--:|
| T15 | Ship **`/api/my/assistant`** endpoint grounded on `{diagnosis, periodKPIs, top-3 detectors[], session-state}`; uses existing provider stack with JSON-mode + self-heal reparse. | Non-det + personalization | 246 | P1 |
| T16 | **Grounding pack builder** (`src/ai/grounding-pack.mjs`): assemble + cap token budget + redact PII before provider call. | Non-det | 60 | P1 |
| T17 | **Tool-calling surface** for the assistant: `startContentBrief`, `generatePlan`, `copyJsonLd`, `refreshNow`, `showDetector(id)`. | Actionability | 70 | P1 |
| T18 | Add **per-response confidence + cause-label rendering** in AI chat output. | Confidence | 30 | P1 |

### Data reach + automation

| # | Task | Dim | Gap | Phase |
|--:|---|---|---:|:--:|
| T19 | **GA4 ingestion** as optional enrichment (behind feature flag, pricing-tier gated); wire into consolidated-data builder + new "Engagement" KPI. | Usefulness / Data | 160 | P2 |
| T20 | **Proactive post-OAuth warm** extension: if no `consolidatedData` in cache or stale >6h, `ctx.waitUntil(_warmConsolidatedDataInBackground(...))` before render. | Automation | 36 | P1 |
| T21 | **Loading-page timeout/error fallback** in [loading-page.mjs](src/visualization/cockpit/loading-page.mjs) — after 20 polls (60 s), render error state with "Retry" + "Reconnect Search Console" CTAs. | Resilience | 40 | P0 |
| T22 | **Freshness SLO dashboard**: expose P50/P95 refresh latency + SWR hit-rate on an admin view for continuous calibration. | Freshness | 30 | P2 |

### Instrumentation to replace judgement with measurement

| # | Task | Dim | Gap | Phase |
|--:|---|---|---:|:--:|
| T23 | Instrument **time-to-first-meaningful-action** (session-level; target P50 <15 s). | All | – | P1 |
| T24 | Instrument **next-action pill CTR** and **detector spotlight CTR**. | Actionability / delight | – | P1 |
| T25 | Instrument **diagnosis severity agreement** vs user feedback (thumbs / dismiss) → feeds back into detector confidence calibration. | Deterministic / confidence | – | P2 |

### Projected scorecard after P0+P1 completion

Conservative projection if T01–T18, T20, T21 land:

| Dimension | v2 | Projected v3 | Δ |
|---|---:|---:|---:|
| Usefulness | 84 | 90 | +6 (detector spotlight, backlinks, CWV detail, EEAT) |
| Usability | 74 | 82 | +8 (Ctrl+K, simpler Pulse fold) |
| Actionability | 76 | 82 | +6 (CTA button, copy-JSON-LD, assistant tools) |
| Delight | 55 | 68 | +13 (CTA, micro-anim, assistant, anomaly ribbon) |
| Confidence | 76 | 82 | +6 (confidence/cause labels on AI, unit tests) |
| Low cognitive load | 70 | 82 | +12 (single-card header, KPI demote) |
| Non-deterministic | 70 | 82 | +12 (grounded assistant + tool calls) |
| Personalization | 68 | 78 | +10 (Since-your-last-visit, assistant) |
| A11y/i18n | 68 | 78 | +10 (i18n fix, WCAG AA) |
| Resilience | 84 | 88 | +4 (loading-page fallback) |

Other dims unchanged. **Projected composite ≈ 83.5 / 100**.

---

## 6. How we ensure all 25 get implemented & connected

The historical pattern that breaks integration on this codebase is: feature
ships in isolation, detector result lives in KV, UI never reads it. The
following connective guardrails are mandatory on every task in this list:

1. **Each task has a named integration seam**, written on the ticket before
   coding starts: _producer file → KV key → consumer file → rendered surface_.
   Example: `T09 = insights-engine.mjs → user:{site}:latest-insights-engine → cockpit-materialization.mjs → pulse-view.mjs § Detector spotlight`.
2. **A detector is not "done" until it has a visible surface.** Add a CI check:
   every new or modified detector in `src/insights/*.mjs` must grep-match to at
   least one component file under `src/visualization/cockpit/` or a rendering
   test, otherwise the check fails.
3. **Run the full suite after each task** (`npx vitest run`) + run the
   endpoint-smoke script (`npm run test:endpoints`). No task merges while any
   existing test regresses.
4. **End-to-end verification gate before closing a task**: `npm run test:e2e`
   scenario `pulse-detector-spotlight` / `assistant-grounded-response` etc.
   Tests added in the same PR as the feature.
5. **Phase-gate enforcement**: P0 must be complete and green for at least one
   deploy cycle before P1 starts. No parallel phases.
6. **Each P0 ships behind a small, revertible feature flag** so a regression in
   any one task doesn't block the release of the others.
7. **Instrumentation tasks T23–T25 are prerequisites** for declaring projected
   v3 scores met. Until measurements land, further score revisions stay in
   "judgement" status.
8. **Living scorecard**: after each sprint, recompute v3/v4 in this same file
   (append; do not overwrite). The scorecard is the north star, not a one-off.

### Task tracking

Track the 25 tasks in the workspace todo list (source of truth for phase
status) and mirror status updates here per sprint. Gap-weighted priority
recomputes whenever a score revises, so the order is dynamic — always re-rank
before starting a new phase.

---

## 7. Execution Matrix (Owner, Dependency, Gate, Metric)

This matrix converts T01-T25 into directly executable sprint work.

Role shorthand:
- FE = Frontend owner
- UX = Product/UX owner
- API = Worker/API owner
- AI = AI platform owner
- DATA = Data/analytics owner
- QA = Test owner

Hard gate conventions:
- Gate RENDER: detector must render in cockpit surface or render test.
- Gate TEST: `npm run -s type-check` and `npx vitest run` pass.
- Gate E2E: relevant Playwright scenario passes.
- Gate OBS: instrumentation event visible in telemetry sink.

### 7.1 P0 Sprint (Ship This Cycle)

| Task | Primary owner | Depends on | Deliverable | Acceptance gate | Success metric |
|---|---|---|---|---|---|
| T01 | FE + UX | none | Sticky single-card Overview fold with diagnosis + freshness + next-action + period toggle | Gate TEST | Above-fold control count <= 4; P50 time-to-first-meaningful-action improves vs baseline |
| T02 | FE + UX | T01 | One primary CTA replacing narrative pill row | Gate TEST | CTA CTR >= baseline +20% |
| T03 | FE | existing keyboard module | Ctrl+K command palette across tabs/actions/detectors | Gate TEST + Gate E2E | Palette open latency < 100 ms; command success rate tracked |
| T04 | FE + API | session-state present | "Since your last visit" chip in Overview | Gate TEST | Returning-user interaction rate increases |
| T05 | FE | T01-T04 visual states | 200 ms micro-animations + reduced-motion guard | Gate TEST | No a11y regressions; motion disabled under reduced-motion |
| T06 | FE + i18n | locale keys | i18n-safe next-action/freshness strings via `t()` | Gate TEST | No hardcoded English literals in target paths |
| T08 | QA + FE | T06 | Unit tests for next-action severity and freshness derivation | Gate TEST | New tests stable, no flaky behavior |
| T09 | FE + API | insights payload | Detector spotlight (top 3 by severity x confidence) | Gate RENDER + Gate TEST + Gate E2E | Spotlight CTR and fix-start conversion tracked |
| T21 | FE + API | loading poll flow | Loading timeout fallback with Retry/Reconnect actions | Gate TEST + Gate E2E | Timeout dead-end rate decreases |

### 7.2 P1 Sprint (Next Cycle)

| Task | Primary owner | Depends on | Deliverable | Acceptance gate | Success metric |
|---|---|---|---|---|---|
| T07 | FE + QA | T05 | WCAG AA contrast + explicit focus ring updates | Gate TEST + Gate E2E | Keyboard navigation completion rate >= baseline |
| T10 | API + FE | backlinks producer key | Backlinks chip on Overview | Gate RENDER + Gate TEST | Backlinks chip interaction rate tracked |
| T11 | API + FE | PageSpeed payload | CWV root-cause expansion in Site Health card | Gate RENDER + Gate TEST | CWV detail open rate tracked |
| T12 | API + FE | detector outputs | Content-quality accordion (EEAT/entity/vernacular) | Gate RENDER + Gate TEST | Deep-dive-to-action conversion improves |
| T13 | FE | auto-fix artifacts | Copy JSON-LD action surface with clipboard feedback | Gate TEST + Gate E2E | JSON-LD copy success event rate |
| T14 | API + FE | anomaly output | Anomaly timeline ribbon on Overview | Gate RENDER + Gate TEST | Anomaly drill-in rate tracked |
| T15 | AI + API | P1d api boundary complete | Grounded `/api/my/assistant` endpoint | Gate TEST + Gate E2E | Assistant response relevance + acceptance feedback |
| T16 | AI | T15 | Grounding pack builder with token cap + PII redaction | Gate TEST | Redaction checks pass; token budget adherence |
| T17 | AI + FE | T15-T16 | Assistant tool-calling actions (`startContentBrief`, etc.) | Gate TEST + Gate E2E | Tool-call success and completion rates |
| T18 | AI + FE | T15 | Confidence + cause label rendering in assistant responses | Gate TEST | Trust feedback score improves |
| T20 | API | SWR path | Proactive post-OAuth warm when stale/missing data | Gate TEST | Warm-path miss rate decreases |
| T23 | DATA + API | telemetry plumbing | Time-to-first-meaningful-action instrumentation | Gate OBS | TTFMA P50 and P95 available in dashboard |
| T24 | DATA + FE | T02 + T09 | CTA and spotlight CTR instrumentation | Gate OBS | CTR trend available by release |

### 7.3 P2 Quarter (Platform Depth)

| Task | Primary owner | Depends on | Deliverable | Acceptance gate | Success metric |
|---|---|---|---|---|---|
| T19 | DATA + API | pricing/flag policy | Optional GA4 ingestion and engagement KPI | Gate TEST + Gate E2E | Engagement KPI coverage and freshness |
| T22 | DATA + API | T20 + telemetry | Freshness SLO dashboard (P50/P95 + SWR hit rate) | Gate OBS | SLO visibility and alerting live |
| T25 | DATA + AI | T23-T24 + feedback events | Severity agreement instrumentation + confidence calibration input | Gate OBS | Agreement metric available and trended |

### 7.4 Detector-to-Surface Enforcement (CI)

Add a CI rule for completion integrity:
- Any change in `src/insights/*.mjs` must be linked to at least one cockpit consumer in `src/visualization/cockpit/**` or a render test under `tests/**`.
- CI fails when detector producers are modified without a visible surface/test consumer.

Suggested implementation:
- Script: `scripts/ci-detector-surface-gate.mjs`
- Command: `npm run ci:detector-surface-gate`
- Run in CI after lint and before test matrix.

### 7.5 Weekly Operating Cadence

Weekly meeting uses this order:
1. Review gate failures first (RENDER, TEST, E2E, OBS).
2. Review P0/P1/P2 completion deltas.
3. Re-rank next tasks by (score gap x weight x tractability).
4. Confirm metrics movement (TTFMA, CTR, mission completion, revisit rate).


---

## 7. Information architecture — Overview / Work / Deep Dive

The `/my` cockpit presents three tabs (display labels Overview / Work / Deep
Dive; internal `data-view` IDs remain `pulse` / `action` / `explore` for
back-compat — see [cockpit-html-refactored.mjs](src/visualization/cockpit/cockpit-html-refactored.mjs)
L96–104). Each tab has exactly one job and one promise. The three tabs
together form a single emotional arc.

### 7.1 Emotional arc (non-negotiable)

1. **"I'm seen."** — Overview opens with the user's site, their change since
   last visit, their one honest verdict. A mirror, not a dashboard.
2. **"I know what to do next."** — Work presents one clear mission with proof
   and a one-click path. A coach, not a backlog.
3. **"I understand why."** — Deep Dive lets the user verify and interrogate.
   A courtroom, not a data lake.

### 7.2 Tab contract

| Tab | Verb | Promise | Emotional target | Above-fold cap |
|---|---|---|---|---:|
| Overview | See  | "Here is the one thing that matters right now."   | Trust + relief      | 3 elements |
| Work     | Do   | "Here is your next move, and I'll help you do it."| Agency + momentum   | 1 primary CTA |
| Deep Dive| Know | "Here is every signal, ranked and explained."     | Mastery + confidence| filterable |

### 7.3 Overview fold — target layout

```
┌ [◎ severity dot]  "Your visibility is recovering." ────┐  ← hero verdict (causeLabel inside)
│  +12 clicks · 2 new opportunities · fresh 4 min ago    │  ← since-your-last-visit chip
│  [ Fix the biggest drop → ]                  [⌘K]     │  ← one primary CTA + palette hint
└────────────────────────────────────────────────────────┘
            ↓ progressive disclosure ↓
Signal strip (4 chips) · Detector Spotlight (rotates 3) · Anomaly Ribbon
KPI strip demoted below fold on viewports <1200 px
```

**The ~40 detectors surface here as a rotating spotlight of 3 ranked by
`severity × confidence`** — this is the single largest under-credited asset
per §3.

### 7.4 Work fold — target layout

```
TODAY'S MISSION: one active mission with evidence, steps, CTAs,
and an "Ask AI about this" button pre-grounded on the mission context.
Below: Up next (3) · Done this week (n) · [View all]
```

Every mission card carries its proof (detector id, confidence, cause label).

### 7.5 Deep Dive — target layout

Faceted detector browser: filter by severity, confidence, signal type, date.
Each row links to a detail pane rendering raw numbers + detector reasoning +
KV key + "Promote to Work" button.

### 7.6 The four qualities — operationalised

| Quality | Rule |
|---|---|
| Relatability | Every hero verdict uses `causeLabel` in plain English; every number carries a since-last-visit delta. |
| Responsiveness | SWR + `X-Refreshing`, optimistic UI on task completion, sub-200 ms tab switch, `prefers-reduced-motion` respected. |
| Discoverability | `Ctrl+K` palette indexes tabs, detectors, actions, past missions, settings; `?` opens a keyboard-shortcut overlay. |
| Deliverability | Every detector computed must render or fail CI; every mission produces a concrete artefact (JSON-LD, plan, brief). |

### 7.7 Differentiation (three commitments no competitor makes)

1. Every non-deterministic output carries its deterministic proof
   (`confidence`, `causeLabel`, cited detector IDs).
2. Every detector has a visible surface or it doesn't ship.
3. The homepage is a mirror, not a menu — ≤3 elements before any navigation.

### 7.8 "Stunning but simple" design rules

1. One verb per tab (See / Do / Know).
2. One primary action per screen.
3. One animation budget: 200 ms fade/slide, `prefers-reduced-motion` gated.
4. One typographic hierarchy: hero 24 px semibold; everything else ≤16 px.
5. One severity palette: red / amber / green. No blue, no purple, no gradients on data.
6. One freshness convention: "4 min ago"; >6 h → "Refresh now" CTA with shimmer.
7. One empty-state voice: "Nothing to fix yet — here's what we're watching."

### 7.9 IA → task mapping (no new tasks required)

| Tab | Tasks from §5 |
|---|---|
| Overview | T01, T02, T04, T09, T10, T14 |
| Work     | T02, T13, T15, T16, T17, T18 |
| Deep Dive| T09 (full browser), T11, T12 |
| Cross-cut| T03, T05, T06, T07, T21, T19, T23, T24, T25 |

The IA is the *selection and ordering* of the existing 25 tasks, not an
extension of them.

---

## 8. Source tree refactor — `render/` boundary + layered `src/`

### 8.1 Decision
Keep one Cloudflare Worker. Introduce a **pure SSR boundary** inside the
existing code as `src/render/`, and extract HTTP handlers into `src/api/` +
`src/auth/` + `src/materialization/` + `src/assets/` + `src/workers/routes/`.
`src/workers/` thins from ~60 files to ~15 (routing + entry + middleware).

### 8.2 Target layout

```
src/
├── workers/           ← HTTP entry + routing + auth wiring (thin)
│   ├── index-notification.mjs
│   ├── scheduled-handler.mjs
│   ├── middleware.mjs
│   ├── rate-limiter.mjs
│   ├── session.mjs
│   └── routes/        ← NEW: admin/api/cockpit/health/integration/mobile/partner/webhook route maps
├── api/               ← NEW: JSON endpoints + action handlers (no rendering)
├── auth/              ← NEW: oauth/sso/tier-gate/ai-gate handlers
├── render/            ← NEW: PURE SSR boundary (no KV, no fetch, no env)
│   ├── cockpit/ dashboard/ admin/ settings/ marketing/ shared/
├── materialization/   ← NEW: envelope builders (pure)
├── assets/            ← NEW: static bundles emitted to client
├── visualization/     ← STAYS: components + styles used by render/
└── analysis/ insights/ ai/ feedback/ extractors/ … (unchanged)
```

### 8.3 Boundary rules (enforced in CI)

| Layer | Imports OK | Imports FORBIDDEN |
|---|---|---|
| `workers/`       | `api/`, `auth/`, `render/`, `middleware` | `insights/`, `analysis/`, `extractors/` directly |
| `api/`           | `materialization/`, `insights/`, `ai/`, `storage/`, `tenancy/`, `render/` | `workers/` |
| `auth/`          | `storage/`, `tenancy/`, `oauth/`, `render/shared/` | `render/cockpit/`, `api/` |
| `materialization/`| `insights/`, `analysis/`, `ai/`, `storage/`, `contracts/` | `render/`, `workers/`, `api/` |
| `render/`        | `visualization/`, `i18n/`, `contracts/`, pure `utils/` | **`storage/`, `tenancy/`, `fetch`, `env`, `workers/`, `api/`, `materialization/`** |
| `visualization/` | `i18n/`, `contracts/`, pure `utils/` | **anything with side effects** |

`render/` being side-effect-free is load-bearing. It makes unit tests
miniflare-free and keeps the option to extract a UI worker later a mechanical
change.

### 8.4 File-by-file migration map

Canonical mapping for every current file in `src/workers/` and the legacy
renderers under `src/visualization/`. Destination column drives the P1/P3
moves. See individual migration PRs for tracking.

| Current | Destination | Notes |
|---|---|---|
| `workers/index-notification.mjs` | `workers/` | stays, thins |
| `workers/scheduled-handler.mjs`  | `workers/` | stays |
| `workers/middleware.mjs`         | `workers/` | stays |
| `workers/rate-limiter.mjs`       | `workers/` | stays |
| `workers/session.mjs`            | `workers/` | stays |
| `workers/admin-routes.mjs`       | `workers/routes/` | |
| `workers/api-routes.mjs`         | `workers/routes/` | |
| `workers/cockpit-routes.mjs`     | `workers/routes/` | |
| `workers/health-routes.mjs`      | `workers/routes/` | |
| `workers/integration-routes.mjs` | `workers/routes/` | |
| `workers/mobile-compliance-routes.mjs` | `workers/routes/` | |
| `workers/partner-routes.mjs`     | `workers/routes/` | |
| `workers/webhook-routes.mjs`     | `workers/routes/` | |
| `workers/cockpit-data-api.mjs`   | `api/` | |
| `workers/recommendations-api.mjs`| `api/` | |
| `workers/dashboard-actions.mjs`  | `api/` | |
| `workers/api.mjs`                | `api/` | |
| `workers/payment-handler.mjs`    | `api/` | |
| `workers/oauth-handler.mjs`      | `auth/` | |
| `workers/enterprise-sso-handler.mjs` | `auth/` | |
| `workers/tier-gate.mjs`          | `auth/` | |
| `workers/ai-gate.mjs`            | `auth/` | |
| `workers/auth-gate-page.mjs`     | `auth/` handler + `render/shared/` template | split |
| `workers/user-cockpit.mjs`       | `api/user-cockpit-handler.mjs` + `render/cockpit/entry.mjs` | **biggest split** |
| `workers/cockpit-materialization.mjs` | `materialization/` | |
| `workers/cockpit-ai-normalization.mjs`| `materialization/` | |
| `workers/cockpit-precompute.mjs` | `materialization/` | |
| `workers/cockpit-extraction-state.mjs`| `materialization/` | |
| `workers/cockpit-assets.mjs`     | `assets/` | |
| `workers/cockpit-ui-components.mjs`| `assets/` | |
| `workers/user-settings.mjs`      | `api/` + `render/settings/` | split |
| `workers/user-settings-helpers.mjs` | `render/settings/` | |
| `workers/user-settings-client-script.mjs`| `assets/` | |
| `workers/settings-auth-view.mjs` | `render/settings/auth-entry.mjs` | |
| `workers/settings-branding-view.mjs`| `render/settings/branding-entry.mjs` | |
| `workers/settings-communications-view.mjs`| `render/settings/communications-entry.mjs` | |
| `workers/settings-domain-control-view.mjs`| `render/settings/domain-control-entry.mjs` | |
| `workers/admin-enrichment.mjs`   | `render/admin/enrichment-entry.mjs` | |
| `workers/admin-outbound-dashboard.mjs`| `render/admin/outbound-entry.mjs` | |
| `workers/admin-pricing-dashboard.mjs`| `render/admin/pricing-entry.mjs` | |
| `workers/admin-users-dashboard.mjs`| `render/admin/users-entry.mjs` | |
| `workers/error-dashboard.mjs`    | `render/admin/error-entry.mjs` | |
| `workers/affiliate-handler.mjs`  | `api/marketing/` | |
| `workers/affiliate-pages.mjs`    | `render/marketing/affiliate-entry.mjs` | |
| `workers/partner-portal-view.mjs`| `render/marketing/partner-portal-entry.mjs` | |
| `workers/billing-page-template.mjs`| `render/marketing/billing-entry.mjs` | |
| `workers/pricing-config.mjs`     | ⚠ DEVIATION: no HTML render content → defer; rename to `billing/pricing-runtime.mjs` + extract constants to `config/pricing-data.mjs` in P4/P5 | deferred |
| `workers/public-compliance-pages.mjs`| `render/marketing/public-compliance-entry.mjs` | |
| `workers/free-audit.mjs`         | `api/marketing/` + `render/marketing/` | split |
| `workers/user-pages.mjs`         | `render/shared/` | |
| `workers/loading-page.mjs`       | `render/shared/loading-entry.mjs` | |
| `workers/gsc-fetcher.mjs`        | `extractors/` | misplaced today |
| `workers/credit-reconciler.mjs`  | `billing/` | |
| `workers/journey-tracker.mjs`    | `feedback/` | |
| `workers/kv-telemetry-worker.mjs`| `observability/` | |
| `workers/mobile-html-injection.mjs` | `visualization/shared/` | |
| `workers/shopify-plan-context.mjs`| `billing/` | |
| `workers/content-audit-compat.mjs` | `analysis/` | |
| `workers/dev-email-preview.mjs`  | `notifications/` | |
| `workers/ai-engine-test.mjs`     | `ai/` or delete | review |
| `workers/analyze.mjs`            | `cli/` | |
| `workers/extract.mjs`            | `cli/` | |
| `visualization/section-renderers.mjs` | `visualization/shared/` | |
| `visualization/svg-charts.mjs`   | `visualization/shared/` | |
| `visualization/insight-renderer.mjs`| `visualization/shared/` | |
| `visualization/insight-helpers.mjs` | `visualization/shared/` | |
| `visualization/insight-engine.mjs`  | `visualization/shared/` | |
| `visualization/insight-competitive.mjs` | `visualization/shared/` | |
| `visualization/insight-site-wide.mjs` | `visualization/shared/` | |
| `visualization/data-formatter.mjs`  | `visualization/shared/` | |
| `visualization/dashboard-html.mjs`  | `render/dashboard/entry.mjs` | |
| `visualization/dashboard-renderer.mjs` | `render/dashboard/` | |
| `visualization/dashboard-assets.mjs` | `assets/` | |
| `visualization/dashboard-ai-assets.mjs` | `assets/` | |

### 8.5 Phased migration

| Phase | What | Gate |
|---|---|---|
| P0 | Create empty scaffold folders + `index.mjs` barrels + README. Add ESLint `no-restricted-imports` boundary rules in **WARN** mode. | Green vitest, zero file moves |
| P1 | Mechanical moves (no logic change), ≤5 files per PR, one domain at a time: `materialization/` → `assets/` → `auth/` → `api/` → `workers/routes/`. | Green vitest per PR |
| P2 | Split `user-cockpit.mjs` into `api/user-cockpit-handler.mjs` + `render/cockpit/entry.mjs`. Add render unit test without miniflare. | New test passes |
| P3 | Move page-template workers into `render/{admin,settings,marketing,shared}/`. | Green vitest |
| P4 | Flip ESLint boundary rules from WARN → ERROR. | CI enforces drift |
| P5 | (Optional, later) Extract `render/` into a separate worker if the quarterly rubric triggers. Mechanical at that point. | Rubric check |

### 8.6 Payoff

- `workers/` 60 → ~15 files
- `user-cockpit.mjs` 2000+ → ~300 lines
- ~80% of new UI tests run without miniflare
- Future worker split becomes a `wrangler.toml` change, not a rewrite

### 8.7 Status

- **P0 complete (2026-04-24).** Scaffolding, barrels, and ESLint WARN rules
  landed. Zero file moves, full vitest green.

---

## 9. Open questions

- Do we have a live backlinks provider contract, or is `runBacklinkAnalysis`
  currently a stub? (affects T10 tractability)
- Is GA4 enrichment ready to be exposed on a free tier, or strictly paid? (T19)
- Should the `Ctrl+K` palette be shipped on `/my` only, or on `/cockpit` too?
  (T03 — presently scoped to `/my`.)
- Do we want the assistant answer UI as a side panel, inline in AI view, or
  both? (T15)
