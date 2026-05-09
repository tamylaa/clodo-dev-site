# AEO Comprehensive Todo List (2026-04-28)

## Scope
Complete high-impact AEO reliability, readiness, and observability work with test-backed delivery.

## Completed in This Pass
- [x] Unified setup/cockpit readiness behavior so summary-only payloads are renderable.
- [x] Added regression coverage for summary-only readiness in user cockpit flow.
- [x] Reduced GSC circuit-open blast radius with site+dimension breaker scoping.
- [x] Added stale-open GSC probe fallback and breaker reset-on-recovery.
- [x] Added/updated targeted unit tests for gsc-fetcher and user-cockpit coverage.
- [x] Added external-consensus anti-spam/quality guardrails in source readiness.
- [x] Added unit tests for consensus guardrails.
- [x] Improved data health strip copy to use human-readable source labels.
- [x] Added test coverage for source unlock label readability.
- [x] Added explicit journey telemetry emission when AEO dimensions are not verifiable.
- [x] Added Explore ownership volatility panel with retention/churn proxy metrics.
- [x] Added targeted unit coverage for AEO not-verifiable telemetry and volatility panel rendering.
- [x] Fixed the contract boundary so AEO overlay fields survive buildContracts into the real cockpit pipeline.
- [x] Switched AEO not-verifiable telemetry to per-dimension stable-key emission.
- [x] Localized identified AEO Pulse and Explore copy that was still hardcoded in English.
- [x] Added real integration tests for contract preservation and end-to-end AEO/volatility rendering.

## In Progress / Next Immediate
- [x] Add extraction-specific structural checks (question-heading ratio, FAQ block presence, direct-answer opening block).
- [ ] Add stale-detection guardrails in action ranking logic.
- [ ] Add export endpoint for full AEO JSON schema.

## Quality Gates
- [x] Unit: tests/unit/user-cockpit-coverage.test.mjs
- [x] Unit: tests/unit/gsc-fetcher.test.mjs
- [x] Unit: tests/unit/data-health-strip.test.mjs
- [x] Unit: tests/unit/source-readiness.test.mjs
- [x] Unit: tests/unit/explore-view-volatility-panel.test.mjs
- [x] Unit: tests/unit/aeo-readiness.test.mjs
- [x] Focused integration: tests/integration/data-pipeline.test.mjs
- [x] Focused integration: tests/integration/cockpit-render.test.mjs
- [x] CI full: npm run ci:cockpit:quality-gates
- [ ] Validation full: npm run validate:no-trigger -- --strict-health

## Operational Verification
- [x] Deploy successful to visibility.clodo.dev worker.
- [x] Live /health returned 200 after deploy version b518b123-60a3-4bbd-ad17-0cb980dd2897.
- [x] Regression-fix deploy completed with version 24b40bb5-e6b1-4a68-a37e-624a9874bc9c.
- [x] Live API verification observed full GSC diagnostic success after hardening.
- [ ] 24h monitoring pass for recurrence trend (circuit-open and partial-data rates).

## Completion Criteria
- [ ] All remaining AEO backlog items above are implemented and test-backed.
- [ ] No setup loop regressions in live flow.
- [ ] No unexplained all-dimension GSC circuit-open streaks across monitoring window.
