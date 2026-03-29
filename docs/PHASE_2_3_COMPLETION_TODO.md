# Phase 2 + Phase 3 Completion Todo

Purpose: close all partial items in Technical Integrity (Phase 2) and SERP Ownership Depth (Phase 3) without leaving open threads.

Related execution plan: see `docs/DEPTH_EXECUTION_TODO.md` for the depth-first roadmap across product flow, visualization, trust, and frontier sequencing.

## Scope
- In scope: redirect-chain depth detection, grouped answer-surface trendline, SOV/feature ownership trendline integration, DoD validation, docs, tests, rollout.
- Out of scope: Phase 4 entity authority work, Phase 5 behavioral/log-ingest systems.

## Master Checklist

### A. Phase 2 Closure - Technical Integrity
- [x] Implement redirect-chain depth detector with URL-level evidence.
- [x] Detect long-chain warnings (`>= 2 hops`) and critical chains (`>= 4 hops`).
- [x] Detect redirect loops with cycle evidence.
- [x] Keep stale-internal-link detection and combine remediation guidance.
- [x] Emit deterministic payload for cockpit card rendering and API consumers.
- [x] Add unit tests for chain depth, loop detection, and stale-link coexistence.
- [x] Add integration test coverage via insights pipeline detector stats.
- [x] Update `SEO_CONCEPT_SHEET_63.md` Phase 2 status from partial to complete.

### B. Phase 3 Closure - SERP Ownership Depth
- [x] Define grouped answer-surface contract (`geo`, `aeo`, `aio`, `blended`).
- [x] Persist daily snapshots to R2 under tenant/date key hierarchy.
- [x] Build aggregation job for `7d` and `28d` ownership deltas and trend slope.
- [x] Add trendline data to Explore/Pulse consumption contract.
- [x] Add detector insight for trend deterioration and positive momentum.
- [x] Add tests for snapshot schema validation and aggregation math.
- [x] Update `SEO_CONCEPT_SHEET_63.md` Phase 3 status once trendline ships.

### C. Cross-Cutting Reliability
- [x] Enforce per-detector timeout budget and fail-safe fallback behavior.
- [x] Ensure low-confidence extraction gating is respected in new outputs.
- [x] Add structured logs for detector duration, sample size, and degraded mode.
- [x] Add migration/compatibility notes for old payload readers.

### D. Verification Gates
- [x] `npx vitest --run tests/unit/technical-integrity-detector.test.mjs`
- [x] `npx vitest --run tests/unit/new-detectors.test.mjs`
- [x] `npx vitest --run tests/unit/serp-ownership-detector.test.mjs tests/integration/insights-pipeline-confidence.test.mjs`
- [x] `npm test` full suite
- [x] `npm run test -- --run tests/integration/insights-pipeline-confidence.test.mjs tests/integration/cockpit-render.test.mjs tests/unit/new-detectors.test.mjs tests/unit/insights-engine-modules.test.mjs tests/unit/scheduled-handler.test.mjs`
- [x] `npm run lint` (warnings only)
- [x] `npm run type-check`
- [ ] Deploy and smoke-check `/cockpit` insight counts + new redirect chain section.

### E. Release + Rollout
- [ ] Add release notes for Phase 2/3 closure.
- [ ] Deploy to production with version tag and rollback note.
- [ ] Validate production KV/R2 keys for new contracts.
- [ ] Monitor 24h detector error rates and trendline generation health.

## Definition of Done
- Phase 2 DoD met: canonical + index-quality + redirect chain/loop depth are all live with deterministic URL-level remediation lists.
- Phase 3 DoD met: ownership trendline and grouped answer-surface deltas visible in Explore/Pulse and backed by historical snapshots.
- All unit/integration tests green and docs updated.
