# Safety Hardening Execution Board (2026-04-27)

**Goal**: Move from fast iteration to production-safe, regression-resistant delivery for cockpit and /my flows.

**Current State**: Logic and styling for new context strips are live.

**Target State**: Deterministic tests, visual guardrails, canary controls, and proven rollback readiness.

---

## Phase 0: Scope Lock and Baseline (Day 0)

**Owner Role**: Tech Lead + Release Manager

### Tasks
- [ ] Freeze feature scope for 3-5 days (safety-only merges).
- [ ] Record baseline for live service: error rate, p95 latency, stale-data incidence, visual drift count.
- [ ] Define deploy decision gates and rollback triggers in one release runbook.
- [ ] Declare one on-call owner for each release window.

### Evidence Required
- [ ] Baseline metrics snapshot committed to release artifact.
- [ ] Safety runbook linked and approved.
- [ ] Rollback command verified on current branch.

### Exit Criteria
- [ ] Two consecutive deploys with zero P0/P1 regressions.

---

## Phase 1: Deterministic Functional Coverage (Day 0-1)

**Owner Role**: Backend Engineer + QA Engineer

### Tasks
- [ ] Build condition matrix for all context strips across Action, AI, Explore, Growth.
- [ ] Add fixture-driven tests for each strip state: render, hidden, threshold edge, missing payload.
- [ ] Add negative tests for malformed/partial diagnosis or anomaly payloads.
- [ ] Add threshold boundary tests using centralized constants.

### Minimum Test Matrix (must be explicit)
- [ ] Action diag strip: present + absent.
- [ ] Action lag strip: under, equal, above threshold.
- [ ] Action indexing gap: healthy vs below threshold.
- [ ] AI live signal: critical, warning, none.
- [ ] AI staleness note: under, equal, above threshold.
- [ ] Explore indexing notice: healthy vs below threshold.
- [ ] Growth lag strip: under, equal, above threshold.

### Evidence Required
- [ ] New tests pass in CI.
- [ ] Test artifacts show each matrix cell exercised.

### Exit Criteria
- [ ] 100% matrix pass.
- [ ] No unhandled null/undefined branches in changed paths.

---

## Phase 2: Visual Regression Guardrails (Day 1)

**Owner Role**: Frontend Engineer + QA Engineer

### Tasks
- [ ] Add screenshot baselines for each cockpit tab in expected states.
- [ ] Add scenario snapshots for each strip class in visible state.
- [ ] Add mobile viewport snapshot coverage for key states.
- [ ] Add CI gate: fail on unexpected visual diffs.

### Required Snapshot Set
- [ ] Action tab: diag strip visible.
- [ ] Action tab: lag/indexing strip visible scenarios.
- [ ] AI tab: live signal collapsed + expanded.
- [ ] AI tab: staleness note visible.
- [ ] Explore tab: indexing notice visible.
- [ ] Growth tab: data-lag strip visible.

### Evidence Required
- [ ] Baseline images committed.
- [ ] CI visual job output attached to release.

### Exit Criteria
- [ ] Zero unexpected diffs for two consecutive runs.

---

## Phase 3: Runtime Safety Rails (Day 1-2)

**Owner Role**: Platform Engineer + SRE/DevOps

### Tasks
- [ ] Introduce canary release step before full production rollout.
- [ ] Add health and payload-shape checks at critical render boundaries.
- [ ] Add deploy abort thresholds (error budget, latency budget, stale-data spike).
- [ ] Ensure graceful fallback for partial data in all strip render paths.

### Mandatory Abort Thresholds
- [ ] 5xx rate increases beyond agreed baseline envelope.
- [ ] /my p95 latency increase beyond agreed threshold.
- [ ] Stale-data incidence jumps beyond agreed threshold.

### Evidence Required
- [ ] Canary logs attached for release.
- [ ] Abort conditions tested in dry-run simulation.

### Exit Criteria
- [ ] Canary window completes without threshold breach.

---

## Phase 4: Recovery and Incident Readiness (Day 2)

**Owner Role**: Tech Lead + On-call Engineer

### Tasks
- [ ] Validate one-command rollback on current deployment chain.
- [ ] Run one rollback drill with timed completion evidence.
- [ ] Run one incident simulation covering visual and data regressions.
- [ ] Confirm alert routing, responder, and SLA for each severity level.

### Evidence Required
- [ ] Rollback drill log with start/end timestamps.
- [ ] Incident simulation notes and corrective actions.

### Exit Criteria
- [ ] Rollback verified under 5 minutes.
- [ ] Incident simulation closed with no unresolved critical action items.

---

## Release Gates (Stop/Go)

A release is GO only when all are true:
- [ ] Functional matrix tests pass.
- [ ] Visual regression job passes.
- [ ] Canary window passes.
- [ ] Rollback command validated on release commit.

Any single failure is NO-GO and triggers rollback or fix-forward with explicit approval.

---

## KPI Dashboard (Track per deploy)

- [ ] P0/P1 regressions: 0 target.
- [ ] /my p95 latency delta vs baseline.
- [ ] 5xx error rate delta vs baseline.
- [ ] Stale-data incidence delta vs baseline.
- [ ] Unexpected visual diffs count.
- [ ] Rollback readiness status.

---

## Suggested 48-Hour Execution Sequence

1. Phase 0 lock and baseline (same day).
2. Phase 1 matrix tests and CI green.
3. Phase 2 snapshot baselines and CI visual gate.
4. Phase 3 canary + abort threshold wiring.
5. Phase 4 rollback drill + incident simulation.

---

## Accountability Map

- **Tech Lead**: final go/no-go and risk acceptance.
- **QA Engineer**: matrix completeness and visual diff quality.
- **Platform/SRE**: canary, observability, rollback confidence.
- **Release Manager**: checklist integrity and evidence capture.

---

## Definition of Full Safety (Practical)

Full safety is reached when the team can:
- Predict regressions before production (tests + visuals).
- Contain regressions during canary (abort gates).
- Recover quickly if needed (rollback drill proven).
- Demonstrate this repeatedly, not once.
