# Top-100 Phased Execution Board (Phase A-D)

## Date
2026-05-06

## Purpose
Operational checklist to close remaining Top-100 governance items with evidence-first execution.

## Current Baseline
- Migration 0021 is applied in visibility-marketing (local and remote).
- Governance ingress tests are passing.
- Pre-existing failures in growth event actions were traced to action-type vocabulary mismatch and are now corrected by validating against marketer action types (not strategic contract whitelist).
- Governance execution coverage is still incomplete across all state-changing marketer actions.

## Nomenclature Guardrail (Apply Before Phase A Work)
Problem class:
- Strategic recommendation action vocabulary and marketer execution action vocabulary are different abstraction layers.
- Any normalization that validates marketer execution actions against strategic whitelist will silently coerce valid actions to wait.

Required rule:
- In marketer AI response normalization, validate execution action type against marketer AGENT_ACTION_TYPE values only.
- Do not use growth-agent strategic whitelist for marketer execution dispatch validation.

Acceptance checks:
- enroll_sequence remains enroll_sequence after normalization.
- send_via_skrip remains send_via_skrip after normalization.
- No valid marketer execution action is coerced to WAIT due to strategic-vocabulary mismatch.

---

## Phase A: Execution Path Governance Coverage

### Goal
Apply central governance decision checks to every marketer state-changing execution path before side effects.

### Top-100 mapping
- H.6 partial -> complete candidates (execution gating coverage)
- H.9 partial -> complete candidates (deterministic enforcement behavior)

### File targets (visibility-marketing)
- packages/marketer/src/lib/growth/event-actions.ts
- packages/marketer/src/lib/growth/policy.ts
- packages/marketer/src/lib/ai-engine/client.ts
- packages/marketer/src/lib/governance-ingress.ts
- packages/marketer/src/events/router.ts
- packages/marketer/src/routes/admin/governance.ts
- packages/marketer/src/constants.ts

### Tasks
1. Build one pre-side-effect governance gate helper used by all execution actions.
2. Cover actions currently in marketer vocabulary for state change:
   - enroll_sequence
   - send_via_skrip
   - start_campaign
   - pause_campaign
   - pause_contact
   - subscribe and enrollment state transitions
3. Enforce mode behavior:
   - deny blocks side effects
   - invalid token blocks side effects
4. Observe mode behavior:
   - side effects proceed
   - decision violation is persisted with reason and correlation.

### Commands
- npm:
  - npm test -- tests/unit/growth-event-actions.test.ts tests/unit/governance-ingress.test.ts tests/integration/event-router.test.ts
- pnpm:
  - corepack pnpm exec vitest run tests/unit/growth-event-actions.test.ts tests/unit/governance-ingress.test.ts tests/integration/event-router.test.ts

### Exit criteria
- Every state-changing action is gated through shared governance helper.
- Focused execution tests pass.
- No regression in ingress governance tests.

---

## Phase B: Decision Token and Envelope Canonicalization

### Goal
Guarantee cross-worker decision trust and contract consistency.

### Top-100 mapping
- H.6 partial -> complete candidates (trust boundary)
- H.10 pending -> partial candidates (operational governance confidence)

### File targets
Visibility-marketing:
- packages/marketer/src/lib/governance-ingress.ts
- packages/marketer/src/events/router.ts
- packages/marketer/src/lib/growth/event-actions.ts
- packages/marketer/src/lib/growth/policy.ts

Visibility-analytics:
- src/platform/event-bus.mjs
- src/outbound/prospect-enrichment.mjs
- src/governance/governance-client.mjs

Governance worker:
- governance-worker/src/routes/decisions.mjs
- governance-worker/src/services/token-service.mjs

### Tasks
1. Canonicalize envelope shape with one authorityContext object for downstream consumption.
2. Preserve backward compatibility by still reading legacy forwarded fields during transition window.
3. Verify signed decision token on marketer execution path when enforce mode is active.
4. Persist decision id, token metadata, policyVersion, enforcement outcome, and denial reason.
5. Add stale policy handling rule (reject or downgrade by mode with explicit observability).

### Commands
- analytics focused:
  - npm test -- tests/unit/governance-client.test.mjs tests/unit/prospect-enrichment.test.mjs tests/unit/platform-event-bus.test.mjs
- governance worker focused:
  - npm test -- governance-worker/tests/unit/token-service.test.mjs governance-worker/tests/contract/payload-compatibility.test.mjs
- marketer focused:
  - npm test -- tests/unit/growth-event-actions.test.ts tests/integration/event-router.test.ts

### Exit criteria
- Canonical authorityContext is accepted end-to-end.
- Token verification is enforced in enforce mode.
- Policy freshness behavior is deterministic and tested.

---

## Phase C: Scheduler Fairness and Resilience

### Goal
Reduce starvation risk and improve deterministic behavior under load and replay conditions.

### Top-100 mapping
- H.6 pending -> partial or complete (lane partitioning, fairness)
- H.9 partial -> complete (resilience hardening)

### File targets (visibility-analytics)
- src/cron/* (tenant loops, outbound lane orchestration)
- src/outbound/* (discovery, enrichment, replay)
- src/platform/* (metrics and telemetry emitters)
- docs/outbound/OUTBOUND_SYSTEM_ARCHITECTURE.md

### Tasks
1. Split cron into prioritized lanes:
   - tenant extraction lane
   - outbound lane
   - maintenance lane
2. Add per-tenant fairness controls and processing caps.
3. Add starvation telemetry and backlog SLO metrics.
4. Add bounded replay cadence and high-volume drill validation hooks.

### Commands
- npm test -- --reporter=verbose
- npm run test:e2e
- npm run validate:no-trigger

### Exit criteria
- Lane partitioning is active and observable.
- Fairness metrics and starvation indicators are available.
- No major regression in baseline e2e.

---

## Phase D: Operator Controls, Compliance, and Rollout Gate

### Goal
Finalize operator-grade governance controls and explicit go/no-go criteria for enforce rollout.

### Top-100 mapping
- H.7 partial -> complete (operator UX/control surfaces)
- H.10 partial -> complete (rollout governance and controls)

### File targets
- governance-worker/docs/IMPLEMENTATION_REPORT.md
- governance-worker/docs/ROLLOUT.md
- governance-worker/docs/RUNBOOK.md
- docs/outbound/OUTBOUND_SYSTEM_ARCHITECTURE.md
- visibility-marketing admin governance route and related UI/admin handlers

### Tasks
1. Add/complete operator controls for denial reason tracing and mode management.
2. Publish explicit phase gates: off -> observe -> selective enforce -> full enforce.
3. Track pre-existing failures separately from newly introduced failures in every report.
4. Produce final Top-100 evidence table with complete/partial/pending and weighted score.

### Commands
- workspace-level type check (repo-specific command):
  - npm run type-check
- workspace-level lint:
  - npm run lint
- full verification:
  - npm test

### Exit criteria
- Governance rollout criteria are measurable and documented.
- Operator runbook steps match implemented endpoints and metrics.
- Final implementation report is evidence-backed and auditable.

---

## Delivery Checklist (Each Phase)
- Code diff linked to Top-100 IDs.
- Focused tests green for touched paths.
- Pre-existing failures documented separately.
- Status counters updated: complete, partial, pending, weighted percent.
- Risks and rollback notes added.

## Suggested Run Order
1. Phase A
2. Phase B
3. Phase C
4. Phase D

Dependency note:
- Do not start Phase C lane partition rollout before Phase A and B establish deterministic execution governance and envelope trust.