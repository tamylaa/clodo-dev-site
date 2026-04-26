# SSR Payload Audit — 2026-04-25

> Forensic walk of the live `/cockpit` SSR snapshot ([`probe-cockpit.html`](../probe-cockpit.html), captured 23-Apr-2026, **1.56 MB**) and its embedded `window.__cockpitData` (**712 KB**). Companion to [VIEW_RENDERING_PAYLOAD_PIPELINE.md](VIEW_RENDERING_PAYLOAD_PIPELINE.md).
>
> Verdict: **the SSR works, but it ships 30× more bytes than the user actually sees on first paint and contains a dozen latent UX/A11y/perf problems**. None are fatal. Together they explain the "I am totally lost" feeling.

---

## 0. Numbers in 30 seconds

| Metric                                  | Value          | Verdict                                                         |
| --------------------------------------- | -------------- | --------------------------------------------------------------- |
| Total SSR HTML (uncompressed)           | **1,560 KB**   | ❌ 4–5× the comfortable budget for a Worker-rendered dashboard. |
| `window.__cockpitData` (inline JSON)    | **712 KB**     | ❌ ~85% is `consolidatedData` used only for CSV export.         |
| `view-pulse` HTML (the default view)    | 26 KB          | ✅ Reasonable.                                                  |
| `view-action` HTML                      | 20 KB          | ✅                                                              |
| `view-ai` HTML                          | 13 KB          | ✅                                                              |
| `view-explore` HTML (hidden offscreen)  | **754 KB**     | ❌ Largest single offender.                                     |
| `view-growth` HTML (hidden offscreen)   | **727 KB**     | ❌ Second largest.                                              |
| Inline `onclick=` handlers              | **682**        | ❌ CSP-hostile, brittle, hard to audit.                         |
| Inline `<style>` blocks                 | 2              | ✅                                                              |
| Inline `<script>` blocks                | 6              | ⚠ One emits `getPageDetailPanelJS()` as a string template.     |
| Inline `style="…"` attributes           | 109            | ⚠ Drift from CSS variables.                                    |
| `aria-hidden="true"`                    | 20             | ⚠ No matching `aria-hidden="false"` — relies on *absence*.     |
| `display:none` declarations             | 29             | ⚠ Dead DOM kept hot for instant tab-switch.                    |
| `noscript` fallbacks for cockpit content| 0              | ⚠ Whole experience JS-mandatory; `noscript` only covers CSS.   |
| Top-level keys in client payload        | 19             | ⚠ Several only used by 1 module.                                |
| `ranked.length` / `rankedTotal`         | 5 / 5          | ⚠ Top-5 cap match — lazy-load infra is dead code today.        |
| `kpiTrend.days.length`                  | 8              | ❌ 28-day toggle would silently fail (needs ≥16).               |
| `payloadMeta` keys present              | **0**          | ❌ Schema-version stamping missing — debug overlay blind.       |

---

## 1. The big shape — what the SSR actually contains

The cockpit is a **single-page tabbed app rendered as one giant HTML document**, with all 6 views' content inlined and hidden via `aria-hidden`/`display:none`. Tab switches do *not* hit the network — they just toggle visibility.

### Top-level structure (in document order)

```
<!DOCTYPE html>
<head>
  <title>…</title>
  <link rel="icon">
  <meta og:type, og:title, og:image>
  <style>{getCriticalCSS()}</style>           ~12 KB inlined critical CSS
  <link rel="stylesheet" href="/cockpit.css?v=…" media="print" onload>
  <noscript><link rel="stylesheet" href="/cockpit.css"></noscript>   ← only fallback
  <link rel="preload" href="/cockpit.js?v=…">
</head>
<body>
  <div id="a11y-skip-link">                   buildAccessibilityDIV()
  <header>                                    buildHeader()
  <div id="data-health-strip">                buildDataHealthStrip()

  <section id="view-pulse">       26 KB       buildPulseView(d)
  <section id="view-action">      20 KB       buildActionView(d)
  <section id="view-explore">    754 KB       buildExploreView(d)        ← hidden by default
  <section id="view-ai">          13 KB       buildAIView(d)             ← hidden by default
  <section id="view-growth">     727 KB       buildGrowthView(d)         ← hidden by default
  <section id="view-agent">                   buildAgentView(d)          ← hidden by default

  <footer id="data-attribution-footer">       mobile nav + data attribution
  <div id="clinicals-note-modal">             buildClinicalsNoteModal()
  <div id="page-detail-panel">                buildPageDetailPanel()
  <script>{getPageDetailPanelJS()}</script>   string-emitted JS
  <div id="cockpit-toast">
  <div id="export-menu">
  <div id="celebration">
  <div id="debug-overlay">                    buildDebugOverlay()

  <script>window.onerror = … sendBeacon('/api/client-error', …)</script>
  <script>window.__cockpitData = {…};</script>   ← 712 KB
  <script src="/cockpit.js?v=…" defer></script>  ← 50–60 KB external
</body>
```

### Pulse view internal sections (the default screen)

```
view-pulse
  ├─ first-visit-banner           (conditional)
  ├─ period-toggle                (7d / 28d switch)
  ├─ narrative-stack-headline     ← H2 "summary" headline
  ├─ narrative-stack-body         ← expanded body (formerly duplicated H1; fixed)
  ├─ freshness-indicator + refresh button
  ├─ site-health-drilldown
  ├─ pulse-kpi-strip
  ├─ mini-trend-skeleton + mini-trend-container + chart-view-toggle
  ├─ chart-range-selector + mini-trend-chart + chart-tooltip
  ├─ weekly-mission-section
  ├─ priority-card-skeleton + priority-cards-container
  ├─ insight-page1-keywords        ← top recommendation card (id from rec.id)
  └─ wm-start-* / wm-expand-* anchors per priority
```

---

## 2. Findings — bugs, drops, inefficiencies (triaged)

### P0 — costing real bytes / real UX today

#### P0-1. 95 % of the HTML is for views the user has not asked for
`view-explore` (754 KB) + `view-growth` (727 KB) = **1,481 KB rendered, hidden, parsed, styled, and laid out before the user clicks anything**. The default Pulse view that *is* visible is 26 KB.

**Why it's like this:** server-render-everything + client-side tab toggle. Trades initial paint cost for instant tab switch.

**Impact:** parse time, memory pressure on mobile, slow time-to-interactive, oversized HTML cache footprint, increased CPU on Worker.

**Fix options (cheapest to most disruptive):**
1. **Lazy SSR** — render only `view-pulse` on first paint; hydrate other views via `fetch('/api/cockpit-view/explore')` when the tab is first opened. Cache the response client-side for the session. Estimated saving: **>1 MB on first request**.
2. **Defer offscreen views** — keep them in the response but inside a `<template>` or behind a `data-lazy="explore"` attribute. Browser parses but does not lay out / paint until the tab is touched. Saves layout cost but not bytes.
3. **Sectional streaming** — `streamRenderCockpit` already exists and streams the head; extend it to flush views progressively in the order Pulse → Action → Explore → AI → Growth → Agent. Reduces TTFB pressure even if total bytes stay the same.

#### P0-2. Client payload is 88 % CSV-export bait
`window.__cockpitData.consolidatedData` is **626 KB** out of a 712 KB JSON blob. The only consumer is the CSV export button. Every page load ships it; the average user never clicks export.

**Fix:** lazy-load on click. Move CSV export to `GET /api/export?format=csv&site=…` and have the button hit that endpoint. Strip `consolidatedData` from `buildClientDataJSON` ([src/visualization/cockpit/utils/data-helpers.mjs#L294](../src/visualization/cockpit/utils/data-helpers.mjs#L294)). Estimated saving: **~600 KB per page load**.

#### P0-3. Period toggle silently fails for 28-day window
`kpiTrend.days.length === 8`. The client guard requires ≥8 for 7d and ≥16 for 28d. A user clicking "28d" today gets a toast warning, never any data, and no server roundtrip to fetch more.

**Fix:** server-side, ensure `kpiTrend.days` always carries `max(daysRequested, 28)` of trailing data; client should fall back to server fetch (`/my?days=28`) when local data is insufficient instead of just toasting.

#### P0-4. `payloadMeta` is empty
The schema-version stamp ([buildPayloadMeta](../src/visualization/cockpit/utils/payload-contracts.mjs)) is supposed to put `{ schemaVersion, generatedAt, sources, missingByFamily }` into the client payload so the debug overlay and telemetry can detect drift. In the live snapshot **`payloadMeta` has zero keys**. Either it was never populated, or it was stripped by a serializer.

**Impact:** the precompute-cache-stale heuristic from [VIEW_RENDERING_PAYLOAD_PIPELINE.md §10.4](VIEW_RENDERING_PAYLOAD_PIPELINE.md#104-user-says-my-fix-isnt-live) is unworkable in production right now because the client cannot tell what schema it received.

**Fix:** trace `buildPayloadMeta` call site → confirm it runs → confirm result is stamped onto `d.payloadMeta` before `buildClientDataJSON` reads it. Add a unit test that asserts `payloadMeta.schemaVersion === PAYLOAD_SCHEMA_VERSION` post-render.

---

### P1 — quality / correctness

#### P1-1. Empty `<h2>` elements are accessibility leaks
`<h2 id="action-title"></h2>` and `<h2 id="pdp-title">` ship empty. Screen readers announce them as silent, navigable headings. The intent is "fill in via JS when the user drills in" but a heading without text is invalid.

**Fix:** render placeholder text (`<h2>Select a task</h2>`) or use `<div role="heading" aria-level="2" hidden>` until populated, or wait to inject the heading until JS runs.

#### P1-2. Heading hierarchy is non-monotonic
Document order shows: H2 → H1 → H3 → H3 → H2 → H3 → H2 → H3 → H3 → H2 → H3 → H3 → H3 → H3 → … with empty H2s sprinkled in. The H1 currently appears **after** the leading H2 because the narrative stack reverses them.

**Fix:** the `isInExpandedBody` contract added during the dup-headline fix enforces "expanded body has no H1". Apply the same contract symmetrically: page document has exactly one H1 (site name or the leading diagnosis), and section H2/H3s nest monotonically.

#### P1-3. Lazy-load infrastructure is dead code today
`rankedTotal` always equals `ranked.length` because we cap at 5 and never overrun. The "All Recommendations" tab + `?includeAllRecommendations=1` path exist but are never exercised. Either the ranker is producing only 5 results consistently (then delete the lazy-load code) or it's producing more and being silently truncated upstream (then a real bug).

**Action:** add a server log when `rankedAll.length > TOP_PRIORITIES_COUNT` to confirm. If it's never > 5, delete the lazy-load surface; if it sometimes is, expose the feature.

#### P1-4. 17 visible `null`s in the client payload
Fields like `currentTitle`, `currentDescription`, `category`, `expectedOutcome`, `keywordIntent`, `affectedKeywords[]` are all `null` for unscanned pages. The client must null-check every field. Several recommendation cards ship with `currentTitle: null` and surface "We haven't scanned this page yet" copy, which is fine — but the client modules also hit these fields without guards and risk `TypeError: Cannot read properties of null` at runtime.

**Fix:** define a payload-default-shape helper (`getDefaultRecommendation()`) that fills nulls with safe sentinels (`'(not scanned)'`, `[]`, `0`) so the client can avoid defensive `?.` chains.

---

### P1 — code-quality smells (will bite later)

#### P1-5. 682 inline `onclick=` handlers
This blocks a strict CSP (`script-src 'self'`), prevents future event-delegation refactor, and makes auditing JS surface area painful. Every onclick is unminified and unhashed.

**Fix:** move to data-attribute + delegated event listener in `cockpit.js`. The pattern already exists for tab nav (`data-view="…"` + `data-action="…"` listeners). Roll it out incrementally per view.

#### P1-6. 109 inline `style="…"` attributes
Drift away from the design-token CSS variables. Common offenders: hardcoded colors (`#ef4444`), inline `display:flex; gap:8px;` patterns, hardcoded widths.

**Fix:** new utility classes (`.row`, `.col`, `.gap-8`, `.text-danger`) — keep inline styles only for truly dynamic values (computed % widths, dynamic colors).

#### P1-7. `getPageDetailPanelJS()` is string-emitted JS in an inline `<script>`
Same trap as `getPeriodToggleCode()`: any apostrophe inside the emitted code must be double-escaped, and silent build failures land at runtime not compile time.

**Fix:** extract `page-detail-panel.client.mjs` and bundle it through `scripts/build-client.mjs` like every other client module.

#### P1-8. No fallback `<noscript>` for cockpit content
The single `<noscript>` is for the CSS preload. If the user disables JS or the bundle 404s, they see a header + blank views + a 712 KB JSON blob in the page. Even a minimal "JavaScript is required" panel would be kinder than silent emptiness.

---

### P2 — polish

#### P2-1. `aria-hidden="false"` is never explicitly set
Hidden views carry `aria-hidden="true"`; the visible Pulse view relies on attribute *absence*. When the JS toggles tabs it must also set `aria-hidden="false"` explicitly — verify it does.

#### P2-2. Window `onerror` handler ships every error to `/api/client-error` via `sendBeacon`
With 682 inline handlers and string-emitted JS, the error-rate cardinality on this endpoint is likely high. Add server-side rate-limiting and dedup-by-msg+line on KV write.

#### P2-3. Critical CSS inlined twice for some users
`getCriticalCSS()` runs once, but if `brandCSSOverrides` re-emits its whole stylesheet rather than just deltas, brand customers get 1.5× the inline CSS. Cheap to verify.

#### P2-4. 6 inline `<script>` blocks
With strict CSP, each must be hashed or nonced. We currently have neither — inline scripts pass only because there is no CSP enforced.

---

## 3. Section-by-section data-presence audit

For each section visible in the snapshot, what data did it actually receive vs. what does it need?

| Section                       | Required fields                          | Present? | Notes                                                       |
| ----------------------------- | ---------------------------------------- | -------- | ----------------------------------------------------------- |
| Pulse / narrative-stack       | `diagnosis.headlineText`, `.diagnosisText`, `.severity` | ✅ | Live diagnosis: `templateId=page1-ctr-collapse`. |
| Pulse / KPI strip             | `kpis` (4 metrics × current/delta)       | ✅       |                                                             |
| Pulse / mini-trend chart      | `kpiTrend.days[]`                        | ⚠ 8 days only — 28d toggle broken (P0-3).                   |
| Pulse / weekly mission        | `weeklyMission.{focus, tasks[]}`         | ✅       |                                                             |
| Pulse / priority cards        | `ranked[]` (top 5)                       | ✅ 5/5   | All 5 carry `dataSource: "computed"`.                       |
| Action view                   | per-priority drill-down via `currentPriority` | ✅ | Empty `<h2>` until rec selected (P1-1).                  |
| Action / page-detail-panel    | `pageInsights[]`, `allKeywords[]`        | ⚠       | Built client-side from string-emitted JS (P1-7).            |
| Explore view                  | `scatterData`, `geoData`, `sparklineData` | ✅      | 754 KB of HTML upfront (P0-1).                              |
| Explore / keyword opportunity | full opportunities list                  | ✅       | 16.8 KB nested in `opportunities`.                          |
| Explore / authority           | backlinks                                | ✅       |                                                             |
| Explore / fixable issues      | `insights[]` filtered                    | ✅       |                                                             |
| AI view                       | `aiBriefing.{situation, change, oneThing}` | ✅     |                                                             |
| AI / content rewrites         | `contentRewrites[]`                      | ⚠ Pro-locked, likely empty for free tier — verify gating shows `locked` not `empty`. |
| AI / forecasts                | `aiForecasts.{statisticalPredictions, …}` | ⚠      | `payloadMeta.sources` should mark this `'ai'` vs `'deterministic'` — but `payloadMeta` is empty (P0-4). |
| Growth view                   | long-horizon trend data                  | ⚠       | 727 KB, mostly inline charts. Verify content matches Explore vs. duplication. |
| Agent view                    | agent execution queue                    | ?       | Not separately measured; small on default snapshots.        |

---

## 4. Suggested 30-day fix order

| Day      | Item                                                      | Saves / fixes                                  |
| -------- | --------------------------------------------------------- | ---------------------------------------------- |
| Day 1    | P0-2: lazy-load `consolidatedData` for CSV export only    | **−600 KB** per request                        |
| Day 2    | P0-4: confirm `payloadMeta` is populated, add unit test   | unblocks debug overlay + cache-staleness UX    |
| Day 3-5  | P0-1: lazy SSR for Explore/Growth (option 1 above)        | **−1,400 KB** first paint                      |
| Day 6    | P0-3: ensure 28-day data always present + fallback fetch  | broken toggle fixed                            |
| Day 7-9  | P1-1, P1-2, P1-4: heading hygiene + null-default helper   | a11y + client-side robustness                  |
| Day 10-15| P1-5: kill inline `onclick`, switch to delegation         | CSP-ready, smaller HTML                        |
| Day 16-20| P1-6, P1-7: utility classes; extract `page-detail-panel`  | maintainability                                |
| Day 21+  | P1-3, P1-8, P2-*: dead-code prune, noscript, CSP          | sound-and-comprehensive baseline               |

---

## 5. Observed dynamics that explain the user's "lost" feeling

1. **The product ships a 1.5 MB SSR every time, and most of it is invisible.** Performance feels OK because of caching, but users on slow connections / mobile / cold cache feel it instantly. That's why "this SSR is a huge headache" — because the SSR is doing 5 jobs at once.
2. **Caching is decoupled from user behavior** because the only user signal that reaches the cache layer is `?refresh=1`. Period toggle (client-side), tab switch (client-side), site picker (different cache key), random `_cache_bust` (ignored) — none invalidate precompute or consolidated. That's the "fixated idea of data processing that doesn't sync with the way data is handled" the user articulated.
3. **Three rendering surfaces drift out of sync**: server diagnose templates, client diagnose mirror in `period-toggle.mjs`, and the string-emitted `getPageDetailPanelJS`. Each is hand-edited; none has a parity test. Every UI fix lands as a triple-update.
4. **The SSR has no manifest** explaining what families it carries. `payloadMeta` was supposed to be that manifest. Today it's empty. Without it, every audit (including this one) requires HTML grep instead of structured introspection.

---

## 6. Recommended new invariants

To stop "100s of issues" from re-accreting:

1. **Every `d{}` field that lands in `window.__cockpitData` must be declared in `payload-contracts.mjs`** with a family tag. Add a build-time check that fails if a field is shipped without a contract entry.
2. **Inline `onclick`/`onerror` handler count must monotonically decrease** per release. Track in a CI report.
3. **Per-view HTML size budget** enforced in CI: Pulse ≤ 30 KB, Action ≤ 25 KB, Explore ≤ 200 KB (after lazy split), AI ≤ 20 KB, Growth ≤ 100 KB, Total ≤ 400 KB.
4. **`window.__cockpitData` size budget** ≤ 80 KB after CSV export is moved to its own endpoint.
5. **Heading hierarchy lint** on the rendered HTML in tests: at most one H1, no empty H2/H3, monotonic per section.
6. **Period coverage invariant**: `kpiTrend.days.length >= 28` whenever `meta.daysRequested >= 28`.
7. **Diagnosis parity test**: for a fixture set of signals, server `diagnose()` and client `_clientDiagnose()` must return the same `templateId` and same `headlineText`.

---

## 7. What this audit did *not* cover

- Cross-tenant snapshots (only `clodo.dev` self-hosted user observed).
- AI-enrichment quality (this audit is structural, not semantic).
- Network waterfall (no real user monitoring data inspected).
- White-label brand-overlay correctness.
- Mobile layout — the snapshot is the desktop SSR; mobile-specific footer-nav tab inventory is correct (`pulse`, `action`, `explore`) but not visually verified.

If you want, I can pick any P0 item and ship the fix today.
