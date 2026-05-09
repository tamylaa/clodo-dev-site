# Comprehensive Improvement Todo - 2026-04-25

This is the execution backlog for SSR payload, multi-tab rendering, security hardening, and maintainability.

## Status Legend

- [x] Completed
- [~] In progress
- [ ] Not started
- [>] Deferred (planned sprint)

## A. Immediate Guardrails (implemented in this pass)

- [x] Add SSR payload budget gate script.
  - File: scripts/ci-enforce-cockpit-payload-budget.mjs
  - Acceptance: fails CI when total HTML or inline JSON exceed configured budget.
- [x] Add inline handler/style budget gate script.
  - File: scripts/ci-enforce-cockpit-inline-budget.mjs
  - Acceptance: fails CI when inline onclick/style counts exceed configured budget.
- [x] Add per-view SSR budget gate script.
  - File: scripts/ci-enforce-cockpit-view-budget.mjs
  - Acceptance: fails CI when any cockpit view block exceeds configured threshold.
- [x] Wire cockpit gates into package scripts and documentation.
  - Acceptance: scripts are runnable via npm and visible in README quality gate section.

## B. Payload and Rendering (highest impact)

- [x] P0-1 Lazy SSR for non-default tabs (Explore/Growth).
  - Add endpoint: GET /api/cockpit-view/:viewName
  - Replace eager server HTML with lazy placeholders for hidden tabs.
  - Hydrate section on first tab activation.
  - Feature flag required.
  - Acceptance: first-paint HTML drops by >1.0 MB on baseline snapshot.
  - Status: completed via `GET /api/my/cockpit-view?view=explore|growth`, feature flag `COCKPIT_LAZY_VIEWS_ENABLED`, SSR placeholders + client lazy injection in navigation module.
  - Update: endpoint now renders requested partial directly from canonical `/api/my/cockpit-data` materialization (no internal full `/my` document render/extract cycle).

- [x] Add per-view size budget instrumentation to CI.
  - Pulse, Action, Explore, AI, Growth, Agent max thresholds.
  - Acceptance: CI output includes per-view bytes and fails on overflow.
  - Status: implemented via `scripts/ci-enforce-cockpit-view-budget.mjs`.

- [x] Add payload-family budget instrumentation to CI.
  - Top-level JSON key size report (ranked, consolidatedData, opportunities, etc.).
  - Acceptance: report generated and stored as build artifact.
  - Status: implemented inside `scripts/ci-enforce-cockpit-payload-budget.mjs` with per-key fail thresholds.

## C. Security and CSP

- [x] P1-5 Replace inline onclick handlers with delegated events.
  - Convert template output to data-action/data-id schema.
  - Add single top-level delegated listener.
  - Acceptance: inline onclick count near zero on cockpit surface.
  - Status: completed cockpit-wide via shared router in `modules/delegated-events.mjs`.
  - Validation: `npm run ci:cockpit:inline-budget` passing with `onclick` count `0`.
  - Module checklist:
    - [x] Shell + header + footer/export + note modal + page detail panel.
    - [x] Growth view + growth module signal toggles.
    - [x] Action view (mission tabs, quick wins, in-progress cards, first-run actions, nav actions, current-task share controls).
    - [x] Explore view (jump links, topic-cluster CTAs, page dashboard controls, keyword-opportunity modal CTA).
    - [x] Pulse view (period toggle, chart controls, check-in actions, progress CTA, quick-win + mismatch CTAs).
    - [x] AI view controls (briefing link, chat enter/send bindings, schema actions, rewrite copy/review controls, forecast/chat action buttons and suggestion chips).
    - [x] Agent view controls (approval/reject/detail/rollback/approve-all, policy toggle, detail overlay close).
    - [x] Utility/component renderers (`utils/component-renderers.mjs`, site health, alerts, card library).

- [x] P2-4 Add nonce-based CSP for cockpit HTML.
  - Generate nonce per request, thread to inline script tags.
  - Emit strict Content-Security-Policy without unsafe-inline for scripts.
  - Depends on P1-5.
  - Acceptance: cockpit renders under strict script-src with nonce only.
  - Status: completed for cockpit render paths with `enableNonceCsp: true`; response CSP uses `script-src 'self' 'nonce-...'` and preserves style inline compatibility while P1-6/P2-2 continue reducing CSS surface.
  - Validation: `tests/unit/cockpit-renderer-csp.test.mjs` covers nonce header behavior and opt-out behavior.

## D. CSS and Theming

- [x] P1-6 Replace static inline style attributes with utility classes.
  - Keep only truly dynamic style values inline.
  - Acceptance: significant reduction in inline style attributes.
  - Status: completed static-style extraction sprint across shell/component wrappers, debug overlay, card library, insights cards, Explore, AI, Pulse, charts, generated-fix modal, site-health/PageSpeed helpers, agent header, upgrade nudge, and data-health strip.
  - Validation: `npm run ci:cockpit:inline-budget` passing with `onclick` count `0/700` and style attributes reduced to `100/300`.
  - Completion note: remaining `style` attributes are intentionally data-driven values such as bar widths, chart positions, severity colors, and CSS custom properties needed to render the underlying analytics faithfully.

- [x] P2-2 Deduplicate brand CSS to token deltas.
  - Keep base design system once, emit tenant deltas only.
  - Acceptance: reduced inline CSS bytes for brand tenants.
  - Status: implemented for cockpit SSR/stream paths by extracting custom-property token deltas from tenant brand CSS (`extractBrandTokenDeltaCSS`) with safe fallback to legacy stylesheet when no tokens are present.

## E. Data Shape and Access Patterns

- [x] Normalize cross-tab entities by id + reference arrays.
  - Reduce duplicated object embedding.
  - Acceptance: lower JSON duplication and faster access paths.
  - Status: `buildClientDataJSON` now emits additive `entities` and `refs` blocks (`2026-04-entity-v1`) for recommendation/opportunity cross-tab lookups while preserving legacy `ranked` and `opportunities` fields for backwards compatibility.

- [x] Introduce detail-on-demand API for heavy record expansions.
  - Lists contain summary stubs only.
  - Acceptance: list view payload excludes detail-only fields.
  - Status: added `GET /api/analytics-consolidated/detail?family=<recommendations|pages|opportunities|anomalies|consolidated>&limit=<n>` to load heavy families on demand with bounded payload size.

## F. Verification and Observability

- [x] Add RUM capture for TTFB/FCP/LCP/TTI and parse cost.
  - Track by route and tenant/site context.
  - Acceptance: dashboard panel shows percentile trends.
  - Status: cockpit bootstrap now captures TTFB/FCP/LCP/TTI-approx and ships beacons to `POST /api/client-performance`; worker ingests into short-lived KV telemetry for downstream aggregation.

- [x] Add regression snapshots for cockpit payload structure.
  - Acceptance: schema drift and payload growth trigger CI failure.
  - Status: added `scripts/ci-enforce-cockpit-payload-structure.mjs` + baseline snapshot and wired script into `ci:cockpit:quality-gates`.

## G. Completion Checklist (2026-04-26)

- [x] P2-2 brand token-delta extraction integrated in both full and streaming cockpit HTML paths.
- [x] Section E payload entity normalization integrated without breaking legacy client field contracts.
- [x] Section E detail-on-demand API with family whitelist + limit clamp implemented and tested.
- [x] Section F client RUM beacon capture and server ingestion endpoint implemented.
- [x] Section F payload structure regression gate added to CI quality chain.

## Priority Order

1. P0-1 lazy SSR split (major byte reduction)
2. P1-5 delegated events (CSP prerequisite)
3. P1-6 static CSS cleanup
4. P2-2 CSS dedup
5. Data normalization and detail-on-demand APIs
6. Extended observability and budgets

## Notes

- Existing deferred architecture details are captured in docs/DEFERRED_REFACTORS_2026-04-25.md.
- This file is the operational backlog and should be updated as each item lands.
