# AEO Execution Todo List (2026-04-27)

## Objective
Implement a practical, engineering-ready AEO evaluation and UX surfacing layer that:
- Scores readiness with evidence and explicit "Not verifiable" coverage.
- Creates severity-ranked remediation findings.
- Surfaces results inside cockpit UX (Pulse + Explore).
- Adds CI quality gates to prevent AEO regressions.

## Status Summary
- [x] Add weighted AEO readiness evaluation engine (10 dimensions, 0-100 total).
- [x] Emit findings with severity, effort, impact, and evidence.
- [x] Include 30-day action plan and validation checks in machine-readable output.
- [x] Add real discovery artifact probes (robots/sitemap/llms) into tenant runtime payload.
- [x] Add schema validity checks against rendered page content (contract gate).
- [x] Add freshness SLO gate (p90 threshold) with hard fail criteria.
- [x] Add mention vs citation split telemetry feed (separate trendlines).
- [x] Add baseline external consensus signal ingestion (LinkedIn/Reddit/YouTube referrers).
- [x] Add anti-spam/quality guardrails for external consensus channel instrumentation.
- [x] Add trend volatility panel (retention/churn) to Explore.
- [ ] Add export endpoint to emit full AEO JSON schema for reports.

## Post-Deploy Hardening (2026-04-28)

### 1) Setup Readiness Loop Closure
- Files:
  - src/api/user-cockpit-handler.mjs
  - src/render/shared/loading-entry.mjs
  - tests/unit/user-cockpit-coverage.test.mjs
- Added:
  - Unified cockpit-readiness contract: renderable if series exists OR non-empty summary snapshot exists.
  - Loading interstitial redirect now follows the same readiness contract as /my server path.
  - Regression test locks summary-only readiness to prevent setup/auth dead-end regressions.

### 2) GSC Circuit-Open Frequency Reduction
- Files:
  - src/extractors/gsc-fetcher.mjs
  - tests/unit/gsc-fetcher.test.mjs
- Added:
  - Circuit breaker scope isolation by site + dimension to reduce blast radius.
  - One-shot direct probe fallback when breaker is OPEN; breaker auto-resets on successful probe.
  - Unit coverage for scoped breaker naming and circuit-open probe recovery.

### 3) Verification Evidence (2026-04-28)
- Tests:
  - npx vitest run tests/unit/user-cockpit-coverage.test.mjs (80 passed)
  - npx vitest run tests/unit/gsc-fetcher.test.mjs (13 passed)
  - npx vitest run tests/unit/explore-view-volatility-panel.test.mjs (1 passed)
  - npm run ci:cockpit:quality-gates (passed)
- Deploy:
  - Cloudflare deploy completed successfully.
  - Version: b518b123-60a3-4bbd-ad17-0cb980dd2897
- Live check:
  - /health returned 200 healthy after deploy.
  - /api/my/cockpit-data?refresh=1 returned complete GSC diagnostics (successCount=9, failureCount=0).

### 4) Audit-Findings Remediation Closure (2026-04-28)
- Files:
  - src/contracts/analytics-data.mjs
  - src/contracts/factory.mjs
  - src/analysis/aeo-readiness.mjs
  - src/api/user-cockpit-handler.mjs
  - src/feedback/journey-tracker.mjs
  - src/i18n/locales/en.mjs
  - src/visualization/cockpit/components/pulse-view.mjs
  - src/visualization/cockpit/components/explore-view.mjs
  - tests/unit/user-cockpit-coverage.test.mjs
  - tests/integration/data-pipeline.test.mjs
  - tests/integration/cockpit-render.test.mjs
- Added:
  - Preserved aeoReadiness, discoverySignals, and mentionCitationTelemetry through the contract factory boundary.
  - Added stable coverage.notVerifiableDimensionKeys output so telemetry emits machine-safe keys rather than display labels.
  - Switched not-verifiable telemetry from one aggregate event to per-dimension emission.
  - Localized the identified AEO Pulse and Explore copy surfaces.
  - Added real integration coverage to prove contract preservation and rendered AEO/volatility cards through the actual compute/render pipeline.

### 5) Final Verification Evidence (2026-04-28)
- Tests:
  - npx vitest run tests/unit/user-cockpit-coverage.test.mjs tests/integration/data-pipeline.test.mjs tests/integration/cockpit-render.test.mjs --reporter=verbose (115 passed)
  - npm run ci:cockpit:quality-gates (passed)
- Deploy:
  - Cloudflare deploy completed successfully with explicit top-level Wrangler environment targeting.
  - Version: 24b40bb5-e6b1-4a68-a37e-624a9874bc9c

## Implemented This Sprint

### 1) AEO Scoring Engine
- File: src/analysis/aeo-readiness.mjs
- Added:
  - 10-dimension weighted scorecard.
  - Evidence and confidence per dimension.
  - "Not verifiable" handling for unavailable data.
  - Severity-ranked findings with AEO IDs.
  - 4-week action plan and validation checks.

### 2) CI AEO Contract Gate
- File: scripts/ci-enforce-aeo-contracts.mjs
- Added:
  - Contract assertions for score bounds, weight sum, dimension count, readiness enum, finding format.
  - Fails fast when schema or scoring invariants drift.

### 3) Cockpit Data Wiring
- Files:
  - src/visualization/cockpit/cockpit-renderer.mjs
  - src/visualization/cockpit/utils/data-helpers.mjs
  - src/visualization/cockpit/utils/payload-contracts.mjs
- Added:
  - AEO readiness object to computed payload.
  - AEO field included in client payload and bridge contract.

### 4) UI/UX Surfacing
- Files:
  - src/visualization/cockpit/components/pulse-view.mjs
  - src/visualization/cockpit/components/explore-view.mjs
- Added:
  - Pulse summary card for quick AEO posture + risk snapshot.
  - Explore detailed card with dimension-level scores and top findings.

## Remaining Engineering Backlog

### Week 1 (Hard Gates)
- [x] Add discovery probes for /robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt.
- [x] Fail gate if robots/sitemap unavailable for production tenants.
- [x] Log all "Not verifiable" dimensions as explicit telemetry events.

### Week 2 (Structure + Schema)
- [x] Validate JSON-LD against visible page content and schema type quality.
- [x] Add extraction-specific checks: question-heading ratio, FAQ block presence, direct-answer opening block.
- [ ] Add targeted recommendation templates for low structural extractability.

### Week 3 (Freshness + Provenance)
- [x] Add freshness p90 SLO enforcement by page class.
- [ ] Add stale-detection guardrails to action ranking.
- [ ] Enforce provenance metadata on all AI-produced recommendations.

### Week 4 (Trend + Consensus)
- [x] Add citation persistence and churn charts (weekly/monthly).
- [x] Add mention/citation split trendlines.
- [x] Add consensus-readiness signals from LinkedIn/Reddit/YouTube refs.
- [x] Add consensus anti-spam guardrails (source quality thresholds + dedupe/anomaly filters).

## Verification Commands
- npm run ci:aeo:contracts
- npm run ci:aeo:schema-parity
- npm run ci:aeo:freshness-slo
- npm run ci:cockpit:quality-gates
- npm run validate:no-trigger -- --strict-health
- npx vitest run tests/unit/user-cockpit-coverage.test.mjs
- npx vitest run tests/unit/gsc-fetcher.test.mjs
- npx vitest run tests/unit/explore-view-volatility-panel.test.mjs

## Pass/Fail Criteria
- Pass if:
  - AEO contract gate passes.
  - All 10 dimensions render with evidence.
  - UI cards render without missing-field errors.
- Fail if:
  - Weights no longer sum to 100.
  - Any dimension score falls outside 0-5.
  - Findings IDs or readiness enum violate contract.
