# Deferred Refactors — April 2026

> **What this document is:** The 5 items from the SSR Payload Audit ([SSR_PAYLOAD_AUDIT_2026-04-25.md](SSR_PAYLOAD_AUDIT_2026-04-25.md)) that were explicitly **not shipped** in the April 25 Wave 1+2 deployment. It now doubles as the completion tracker for the April 26 structural refactor pass: P0-1, P1-5, P1-6, P2-2, and P2-4 are closed.

> **What shipped already (April 25, v c2829a18):** P0-2 slim payload, P0-3/4 toggle + meta fixes, P1-1 through P1-4, P1-7/8, P2-1/3. Those are done. This doc is only about the remainder.

---

## Why these 5 are different

The 11 items we shipped were all **surgical**: one file, one function, one concept, zero new moving parts. The 5 below are **structural**: they touch multiple files, need new infrastructure (endpoints, feature flags, CSS systems), and would require wide regression testing across all 6 cockpit views. Bundling structural work into a tight-deadline deploy cycle is how regressions get introduced on a running production system.

---

## P0-1 — Lazy SSR for view-explore and view-growth

### Update (2026-04-25, completed)

- Feature-flagged lazy placeholders are wired in SSR (`COCKPIT_LAZY_VIEWS_ENABLED`).
- Client navigation lazy-loads Explore/Growth on first activation via `GET /api/my/cockpit-view?view=...`.
- Endpoint now renders requested partials directly from canonical `/api/my/cockpit-data` materialization, avoiding internal full `/my` document render + extract cycles.
- Added follow-up unit coverage for lazy placeholders, stream rendering, extracted partial helper behavior, and render-safe first activation in `tests/unit/cockpit-lazy-views.test.mjs`.
- Added browser-level lazy-hydration coverage in `tests/e2e/cockpit-deferred-closure.spec.mjs`, including post-injection Explore and Growth initialization through the real browser code path.

### What the problem is

`view-explore` renders **754 KB** of HTML and `view-growth` renders **727 KB**, both on every single page request, even when the user never opens those tabs. These two hidden views account for over **95% of the SSR byte budget**. They are parsed, styled, and laid out by the browser before the first pixel of the Pulse tab (26 KB) even appears to the user.

The current architecture is *intentional*: server-renders everything once, tabs toggle visibility. It trades first-paint cost for instant tab-switching. That was a reasonable trade at 50–100 KB total. At 1.5 MB it has inverted — the user pays a heavy first-paint penalty to save latency on tabs they may never open.

### What the fix looks like

This is a three-part infrastructure change:

**1. New server endpoint: `GET /api/cockpit-view/:viewName`**
A new route in `src/workers/routes/api-routes.mjs` (or a new `cockpit-view-routes.mjs`) that accepts `?site=...` + auth cookie, loads the same analytics data as the main cockpit handler, and returns *only* the HTML for the requested view (`buildExploreView(d)` or `buildGrowthView(d)`). Must be session-scoped (same auth) and separately cacheable at KV (TTL aligned with the main cockpit precompute TTL so they never serve different versions of the same data).

**2. Lazy placeholder in `buildCockpitHTML`**
Replace the two eager calls:
```js
buildExploreView(d)
buildGrowthView(d)
```
with a skeleton placeholder:
```html
<section id="view-explore" aria-hidden="true" data-lazy-view="explore">
  <div class="lazy-skeleton" aria-busy="true">Loading…</div>
</section>
```

**3. Client-side hydration in `navigation.mjs`**
`switchView('explore')` currently just toggles classes. It needs to first check `el.dataset.lazyView` — if present, `fetch('/api/cockpit-view/explore?site=…')` the HTML, inject it into the section, remove the `data-lazy-view` attribute (so it only fetches once), then trigger chart initialisation. The explore charts and growth JS modules must tolerate "element not yet in DOM at script boot" — today they assume the DOM nodes exist on `DOMContentLoaded`.

### Why it needs its own sprint

- Requires the new endpoint, which touches auth, KV, and the render pipeline — full round-trip testing needed.
- Explore and Growth views both trigger chart initialisation on `DOMContentLoaded`. Hydrating them lazily means either (a) chart init must be deferred and re-run on demand or (b) the HTML comes pre-initialised as a server HTML chunk without JS hooks. Both paths require changes to `explore-charts.mjs` and `growth.mjs`.
- Must be behind a feature flag (`COCKPIT_LAZY_VIEWS_ENABLED=true` in `wrangler.toml` vars) so the old eagerly-rendered path can be A/B tested and rolled back without a redeploy.
- Streaming variant (`streamRenderCockpit`) has its own `yield sectionChunk('explore', ...)` call that must be made lazy independently.
- The `data-health-strip.mjs` `lagDays` display reads from `d.consolidatedData.metadata` — with lazy hydration, the strip is rendered before the explore view exists, so that reference chain must be validated to not break.

**Estimated effort:** 3–5 days (1 day endpoint + 1 day placeholder HTML + 1–2 days client hydration + chart re-init + 1 day testing and flag rollout).
**Estimated saving:** > 1,400 KB on first page load.

---

## P1-5 — Replace 682 inline `onclick=` handlers with delegated events

### Update (2026-04-26, completed)

- Added shared delegated event router at `src/visualization/cockpit/modules/delegated-events.mjs` and wired it into `cockpit-scripts.mjs`.
- Migrated shared shell controls from inline handlers to `data-action` / `data-change-action`:
  - topbar actions + property selector,
  - persistent attribution + export menu,
  - note modal controls,
  - page detail panel close + auto-fix buttons.
- Extended migration in utilities and KPI renderers (`component-renderers`, site health card drilldown, pulse KPI cross-tab links), alert banner actions, and current-task share controls to delegated call routing.
- Completed the Explore slice for jump-link nav, topic-cluster CTAs, page dashboard controls, and the keyword-opportunity modal CTA using delegated click/input/change routing.
- Completed the AI slice for chat enter/send bindings, rewrite copy/review controls, schema copy actions, and CMS guide tabs using delegated click/keydown routing.
- Inline budget gate remains passing after migration; `onclick` count is reduced to 0 in active cockpit markup.
- Added action-schema regression coverage in `tests/unit/delegated-events-schema.test.mjs` for named actions, listener wiring, modifier attributes, and unsafe-code guards.
- Added deterministic browser-level interaction regression coverage across all six cockpit views in `tests/e2e/cockpit-deferred-closure.spec.mjs`, exercising delegated controls in Pulse, Action, Explore, AI, Growth, and Agent.
- Canonical action-name schema hardening is now enforced in practice by the combined unit schema suite and browser-level regression coverage; no remaining follow-up work is tracked here.

### What the problem is

Every button, card, link, and interactive element in every cockpit view has an inline handler like:
```html
<button onclick="startPriority('abc-123')">Start</button>
<div class="priority-card" onclick="expandCard('abc-123', event)">…</div>
```

At **682 occurrences** across the six view components, inline handlers are the dominant pattern. They work, but they create three problems that compound over time:

1. **CSP incompatibility.** A `script-src 'self'` Content Security Policy (which we need for P2-4) blocks all inline event handlers unless each one is individually hashed or nonced. With 682 dynamic handlers referencing dynamic IDs, hashing is impractical — delegation is the only CSP-safe path.
2. **No separation of concerns.** Business logic IDs (recommendation IDs, view names) are stamped directly into the HTML at render time. Any time a recommendation changes its `id` shape, both the server template *and* the client handler *and* the event name are coupled. A bug in one surface requires three coordinated fixes.
3. **Hard to audit.** Security review of the JS surface means grepping across all 6 view `.mjs` files for every `onclick` occurrence, then cross-referencing to the client module where the function lives. A delegated event system makes this a single-file audit.

### What the fix looks like

The event-delegation pattern already exists in `navigation.mjs` for tab switching (`data-view="…"` + `data-action="…"`). The fix extends it to all interactive elements:

```html
<!-- Before -->
<button onclick="startPriority('abc-123')">Start</button>

<!-- After -->
<button data-action="start-priority" data-id="abc-123">Start</button>
```

A single top-level listener on `document` (or the cockpit root `div`) catches all clicks, reads `data-action` + `data-id`, and routes to the appropriate handler function. The functions themselves do not change — only the binding mechanism.

### Why it needs its own sprint

- **Surface area is large:** 682 occurrences across 9 server-side `.mjs` template files. Every one must be converted, tested, and verified to not break the associated client function.
- **There is no automated coverage** for the HTML-to-JS binding. The change must be validated manually against every interactive control in all 6 views (action flow, page detail panel, AI chat, keyword cards, export menu, mission tabs, impact check-in, guided tour, upgrade nudge, growth plan).
- **The data-attribute names must be stabilised as a schema first.** Rushing this produces a different kind of implicit coupling — data-attribute drift instead of onclick drift. Needs a short design doc mapping every current `onclick` to its canonical `data-action` name before any code changes.
- **The streaming variant renders HTML in generator chunks.** The delegation listener attaches once at `DOMContentLoaded`, so it works — but chunk-by-chunk testing is required to confirm no handler fires before the root listener is ready.

**Estimated effort:** 4–6 days (1 day schema/design + 2–3 days mechanical conversion + 1–2 days testing across all views).
**Estimated saving:** ~15–20 KB off SSR HTML (no more function call strings in markup), full CSP compatibility unlocked.

---

## P1-6 — Replace static inline `style="…"` attributes with utility classes

### Update (2026-04-26, completed)

- Extracted static inline style attributes into shared utility/component classes across the cockpit shell, debug overlay, card library, insights cards, Explore, AI, Pulse, chart helpers, generated-fix modal, site-health/PageSpeed helpers, agent header, upgrade nudge, and data-health strip.
- Added reusable classes in `src/visualization/cockpit/styles/cockpit-styles-components.mjs` and the shared `.is-hidden` utility in base styles so hidden-state tests assert the class contract rather than the old inline implementation.
- Preserved inline styles only where the value is data-driven: computed widths/heights, chart coordinates, severity colors, and CSS custom properties required for analytics rendering.
- Validation: `npm run ci:cockpit:inline-budget` passes with `onclick` at `0/700` and style attributes at `100/300`.
- Added six-view visual regression coverage in `tests/e2e/cockpit-deferred-closure.spec.mjs` with dedicated Playwright baselines for Pulse, Action, Explore, AI, Growth, and Agent.
- The documented prerequisite for tightening the style budget below 100 is now satisfied.

### What the problem is

109 HTML elements carry inline `style` attributes like:
```html
<div style="display:flex; gap:8px; align-items:center;">
<span style="color:var(--sev-high)">
<div style="margin-top:var(--space-lg)">
```

Some of these are legitimately dynamic (computed percentage widths, bar-chart heights derived from data values). Most are not — they are static visual patterns that belong in the CSS layer.

The core issue is **design token drift**: the CSS variable system (`--sev-high`, `--space-lg`, etc.) was established to be the single source of truth for the visual language. Inline styles that reference those variables but live outside the stylesheet make it impossible to:
- Override the visual system for white-label/tenancy customisation.
- Apply a CSS media query or dark-mode override without also touching server templates.
- Run a visual regression test that validates design tokens in isolation.

### What the fix looks like

Introduce a small set of utility classes in `getCriticalCSS()` / `cockpit.css`:
```css
.flex-row    { display: flex; flex-direction: row; align-items: center; }
.gap-8       { gap: 8px; }
.mt-lg       { margin-top: var(--space-lg); }
.text-danger { color: var(--sev-high); }
.text-muted  { color: var(--text-light); }
```

Then replace static inline styles with these classes. Only keep `style="…"` where the value is genuinely dynamic (e.g., `style="width:${pct}%"` for bar fills, `style="color:${dynamicColor}"` for per-entry severity colours).

### Why it needs its own sprint

- **CSS changes need full visual regression testing** — no automated visual diff exists today. Every view must be opened and inspected against the current live snapshot to confirm no unintended layout shifts.
- **The utility class names must be designed holistically**, not case-by-case. Adding `mt-lg` for one occurrence means the same class must be applied consistently everywhere to avoid a new kind of drift (some margins via class, some via inline).
- **Tenancy / branding interplay.** Some inline styles are there precisely because a `brandCSSOverrides` block was supposed to handle them per-tenant but didn't reach those nodes. Removing the inline style without first ensuring brand override CSS reaches those nodes could silently break branded instances.
- **Interaction with P1-5.** Cards that have both `onclick` and inline `style` should be converted in one pass to avoid double-touching the same template file across two PRs.

**Estimated effort:** 2–3 days (1 day utility class design + 1 day replacement + 1 day visual validation).
**Estimated saving:** ~5–8 KB off SSR HTML; more importantly, unlocks white-label theming and dark-mode completeness.

---

## P2-2 — Deduplicate brand CSS overrides

### Update (2026-04-26, completed)

- Cockpit full HTML and streaming paths now pass tenant brand CSS through a token-delta extractor that keeps only CSS custom-property declarations.
- Renderer keeps a safe fallback to the original brand stylesheet if no token declarations are found.
- This reduces inline tenant CSS duplication while preserving backwards compatibility for non-token legacy payloads.

### What the problem is

`getCriticalCSS()` runs once and inlines the base design system (~12 KB). When a tenant has `brandCSSOverrides` configured, a second CSS block is emitted containing the entire brand stylesheet, not just the delta. For brand customers this means **1.5–2× the inline CSS** on every page load — the base system and a full re-statement of it with brand tokens substituted.

Separately, `cockpit.css` (the external stylesheet linked with `media="print" onload`) contains the full design system including the same tokens. A first-visit cold-cache user downloads the base CSS inline *and* the external file, applying the same rules twice.

### What the fix looks like

1. **Delta-only brand overrides:** the brand CSS block should be structured as CSS custom property overrides only:
   ```css
   :root {
     --brand-primary: #1a56db;
     --brand-font:    'Inter', sans-serif;
   }
   ```
   Not full stylesheet re-emission. This requires the base design system to consistently use the `--brand-*` token layer for all customisable properties, which in turn requires an audit of every hardcoded colour/font in `getCriticalCSS()`.

2. **Dedup inline vs external:** move non-critical CSS out of `getCriticalCSS()` so the inline block genuinely covers only above-the-fold paint, and the external `cockpit.css` covers everything else without duplicating the inline content.

### Why it needs its own sprint

- Requires a full audit of which CSS rules are truly critical (inline) vs deferrable (external). This is a visual-performance discipline task — not just moving code.
- The `brandCSSOverrides` system is tenant-scoped and written into KV at tenant setup time. Changing the format from "full stylesheet" to "token delta" requires a migration of existing tenant KV entries and a change to the brand setup flow.
- No automated test for CSS size or duplication exists. This work needs a new lint rule or build-time check to enforce the delta-only constraint going forward.

**Estimated effort:** 2–3 days (1 day audit + 1 day refactor + 1 day tenant migration + lint rule).
**Estimated saving:** ~6–12 KB per brand customer page load; correctness improvement for all theme-override use cases.

---

## P2-4 — CSP nonces/hashes for inline scripts

### Update (2026-04-26, completed)

- Added per-response cockpit CSP nonce generation in `src/visualization/cockpit/cockpit-renderer.mjs`.
- Threaded nonce options through cockpit render entry points and worker routes with `enableNonceCsp: true`.
- Emitted `Content-Security-Policy` for cockpit HTML with `script-src 'self' 'nonce-...'` and no script `unsafe-inline` fallback.
- Added `tests/unit/cockpit-renderer-csp.test.mjs` coverage for nonce header emission, nonce propagation, cache header preservation, and opt-out behavior.

Remaining CSP hardening is CSS-specific and belongs to P1-6/P2-2 follow-up work: current policy intentionally allows inline styles while dynamic render styles and critical CSS are still being reduced.

### What the problem is

The cockpit HTML contains 6 inline `<script>` blocks (after the Wave 2 deduplication that removed the duplicate `getPageDetailPanelJS` emission — now 5). No Content Security Policy is enforced today, which means any injected script (XSS, compromised CDN, supply-chain) would execute without friction. The inline `window.onerror` handler and the `window.__cockpitData = ...` payload block are the two most exposed.

A `script-src 'self'` CSP is the right end-state. It requires every inline script to carry a per-request cryptographic nonce:
```html
<script nonce="r4nd0m-per-request">window.__cockpitData = …;</script>
```
The nonce must be generated at request time (not build time), injected into the Worker response headers (`Content-Security-Policy: script-src 'self' 'nonce-{value}'`), and threaded into every inline `<script>` tag in the render pipeline.

### What the fix looks like

1. **Nonce generation** in the Worker request handler (`handleUserCockpit`) — one `crypto.randomUUID()` per request.
2. **Nonce threading** through `buildCockpitHTML(d, { nonce })` and into every `<script>` emission point.
3. **CSP response header** set in `streamRenderCockpit`/`renderCockpit` — `Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-{nonce}'; style-src 'self' 'unsafe-inline'` (inline styles are currently too numerous to hash without first completing P1-6).
4. **P1-5 must be complete first.** 682 inline `onclick=` handlers are not covered by nonces (they are event attributes, not `<script>` elements). A nonce-CSP with `script-src 'self' 'nonce-…'` alone still allows `onclick` execution — to block those requires `'unsafe-hashes'` or full delegation (P1-5). Deploying a CSP without first completing P1-5 would give a false sense of security.

### Why it needs its own sprint

- **Runtime dependency:** the nonce must be generated in the Worker request handler and propagated through the entire rendering pipeline. This touches `user-cockpit-handler.mjs`, `cockpit-renderer.mjs`, `cockpit-html-refactored.mjs`, and every template component that emits a `<script>` tag — currently 5 locations.
- **Hard dependency on P1-5:** a CSP without delegation-first is incomplete. The work must be sequenced P1-5 → P2-4, not done in parallel.
- **Testing complexity:** CSP violations are silent in Wrangler local dev unless the `Content-Security-Policy-Report-Only` header is set up for staging. A reporting endpoint (or at minimum, an easy way to run the cockpit in a CSP-enforced browser context) must exist before the CSP is enabled in production.
- **`cockpit.css` preload pattern** uses `onload` attribute — `<link rel="stylesheet" onload="this.media='all'">` — which is not a `<script>` tag but is worth verifying against the CSP definition.

**Estimated effort:** 3–4 days (1 day nonce plumbing + 1 day header setup + 1 day testing + dependency on P1-5 timeline).
**Security impact:** eliminates inline-script XSS class entirely once P1-5 is also complete.

---

## Recommended sequencing

| Sprint  | Item    | Depends on              | Outcome                                               |
|---------|---------|-------------------------|-------------------------------------------------------|
| Sprint A | P0-1   | New endpoint design     | −1,400 KB first paint; mobile / slow-connection users unblocked |
| Sprint B | P1-5   | P0-1 complete (stable DOM) | 682 inline handlers gone; CSP path opened         |
| Sprint B | P1-6   | P1-5 (same templates)   | Static inline styles removed; data-driven style values retained |
| Sprint C | P2-2   | P1-6 (CSS audit shared) | Brand CSS clean; tenancy correctness                  |
| Sprint C | P2-4   | P1-5 complete           | Nonce-based script CSP enforced for cockpit HTML      |

Running them out of order risks: deploying a CSP before delegation (false security), or converting inline styles before the utility classes exist in the CSS (visual breakage), or hydrating lazy views before chart init handles a not-yet-present DOM (silent blank charts).

---

## References

- [SSR_PAYLOAD_AUDIT_2026-04-25.md](SSR_PAYLOAD_AUDIT_2026-04-25.md) — original forensic audit with all findings
- [VIEW_RENDERING_PAYLOAD_PIPELINE.md](VIEW_RENDERING_PAYLOAD_PIPELINE.md) — full rendering architecture
- Wave 1+2 deployment: version `c2829a18-8e8c-418b-9d16-46b38ea5b3cf` (April 25, 2026)
- Relevant source files:
  - [src/visualization/cockpit/cockpit-html-refactored.mjs](../src/visualization/cockpit/cockpit-html-refactored.mjs) — P0-1, P2-4 entry points
  - [src/visualization/cockpit/modules/navigation.mjs](../src/visualization/cockpit/modules/navigation.mjs) — P0-1, P1-5 client hydration
  - [src/visualization/cockpit/components/explore-view.mjs](../src/visualization/cockpit/components/explore-view.mjs) — P0-1 (754 KB view)
  - [src/visualization/cockpit/components/growth-view.mjs](../src/visualization/cockpit/components/growth-view.mjs) — P0-1 (727 KB view)
  - [src/api/user-cockpit-handler.mjs](../src/api/user-cockpit-handler.mjs) — P0-1 new endpoint anchor, P2-4 nonce generation
