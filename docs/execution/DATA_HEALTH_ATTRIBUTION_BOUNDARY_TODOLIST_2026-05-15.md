# Data Health + Attribution Boundary Todolist (2026-05-15)

## Objective

Build a complete, evidence-based program that:
- Confirms what already exists and is live.
- Identifies what is missing for reliable Data Health improvements.
- Preserves clear responsibility boundaries across systems.
- Adds only the minimum new data/model surfaces needed to represent current state and improvement progress.

## Guardrails (must hold throughout)

- [ ] No cross-boundary ownership drift (analytics does not own marketing CRM internals, marketing does not own analytics scoring internals).
- [ ] No schema change without read-path and write-path validation plan.
- [ ] No rollout without tenant-scoped fallback and fail-open behavior where user experience requires it.
- [ ] Every metric shown in UI maps to an auditable source field/event.
- [ ] Every new attribution rule declares confidence and attribution model (first-touch, last-touch, weighted, observed).

## Boundary Contract Map (ownership and responsibilities)

### A. visibility-analytics (Signal + Scoring + Cockpit State)
- Owns:
  - [ ] Attribution signal ingestion normalization (visitorId/outboundRef/utm/referrer/country).
  - [ ] Data Health scoring logic and scoring diagnostics.
  - [ ] Measurement/readiness summaries rendered in cockpit.
- Must not own:
  - [ ] Marketing CRM lifecycle internals.
  - [ ] Email dispatch and provider engagement events as source of truth.

### B. visibility-marketing (Campaign + CRM + Dispatch/Engagement)
- Owns:
  - [ ] Campaign UTM definitions and referral redirects.
  - [ ] CRM contact lifecycle and dispatch outcomes.
  - [ ] Raw engagement signals from delivery/open/click/reply pipelines.
- Must not own:
  - [ ] Global Data Health score computation.
  - [ ] Analytics-side readiness policies.

### C. matrikz (Decision Intelligence)
- Owns:
  - [ ] Decision telemetry and confidence traces.
  - [ ] Decision health and policy state.
- Must not own:
  - [ ] Marketing conversion bookkeeping.
  - [ ] Analytics attribution source normalization.

### D. skrip (Execution Evidence)
- Owns:
  - [ ] Execution evidence and execution lifecycle telemetry.
- Must not own:
  - [ ] Multi-touch attribution policy.
  - [ ] Cockpit scoring calculations.

## Phase 1 - Current State Inventory (what we already have)

### 1. Analytics Attribution Intake
- [ ] Verify request-level attribution object coverage in shared helper (visitor, outbound ref, UTM set, referrer, country).
- [ ] Verify which routes persist attribution directly vs emit only to events.
- [ ] Verify cookie retention windows and first-touch precedence behavior.

### 2. Audit/Lead Persistence
- [ ] Verify audit lead schema fields currently available for source/referrer/email_source.
- [ ] Verify lead source schema fields currently available for source_url/source/status lifecycle.
- [ ] Verify where attribution context is dropped or only preserved in logs.

### 3. Marketing Campaign + CRM Surfaces
- [ ] Verify campaigns UTM fields coverage and redirect behavior.
- [ ] Verify marketing_contacts normalized fields versus metadata-only attribution.
- [ ] Verify outbound conversion handling stores usable attribution evidence.

### 4. Telemetry Closure Readiness
- [ ] Verify signal/decision/dispatch/execution/outcome phase observability coverage by tenant.
- [ ] Verify source-worker lineage visibility for cross-worker traces.

Deliverable:
- [x] Current-state inventory table with file/schema evidence and confidence (verified/inferred).
  - Artifact: docs/execution/DATA_HEALTH_ATTRIBUTION_CURRENT_STATE_2026-05-15.md

## Phase 2 - Gap Analysis (what is missing)

### 1. Data Modeling Gaps
- [ ] Confirm absence/presence of canonical touchpoint table.
- [ ] Confirm absence/presence of canonical conversion event table.
- [ ] Confirm where attribution remains metadata-only and cannot be reliably queried.

### 2. Attribution Policy Gaps
- [ ] Define supported attribution models and model selection rules by use case.
- [ ] Define lookback windows and decay rules for Data Health scoring input.
- [ ] Define confidence scoring for each touchpoint source.

### 3. Reporting and UI Gaps
- [ ] Identify cockpit fields currently shown without full lineage.
- [ ] Identify missing dimensions required to explain Data Health deltas over time.
- [ ] Identify where state is available but not exposed (hidden diagnostics).

Deliverable:
- [x] Gap matrix: Missing field/model, impacted bucket, owner, severity, required fix.
  - Artifact: docs/execution/DATA_HEALTH_ATTRIBUTION_GAP_MATRIX_2026-05-15.md

## Phase 3 - Target Model and New Additions (what new needs to be added where)

### 1. New Canonical Tables (proposed)
- [ ] Add contact_attribution_touches in analytics or shared telemetry store (owner: analytics).
- [ ] Add contact_conversion_events in marketing or shared telemetry store (owner: marketing).
- [ ] Add attribution_credit_snapshots for model outputs used by scoring (owner: analytics).

### 2. New Event Contracts
- [ ] Define strict event payload for touchpoint observed.
- [ ] Define strict event payload for conversion observed.
- [ ] Define strict event payload for attribution credit computed.

### 3. New Read APIs / Aggregates
- [ ] Add tenant-scoped attribution summary endpoint for cockpit.
- [ ] Add bucket-scoped data quality diagnostics endpoint (Free/Responsive/Paid/Partner/Referred).
- [ ] Add model-debug endpoint showing top weighted touches per conversion.

### 4. New UI Surfaces
- [ ] Add current-state attribution panel (what is known now).
- [ ] Add improvement-state panel (what changed after data uplift).
- [ ] Add confidence and caveats badges per bucket.

Deliverable:
- [x] Architecture delta doc with exact table/event/API/UI additions and owners.
  - Artifact: docs/execution/DATA_HEALTH_ATTRIBUTION_TARGET_MODEL_2026-05-15.md

## Phase 4 - Data Health Incorporation Plan (using improved data)

### 1. Bucket Mapping Rules
- [ ] Free bucket mapping from verified free-channel signals.
- [ ] Responsive bucket mapping from engagement latency/response metrics.
- [ ] Paid bucket mapping from campaign UTM + conversion quality.
- [ ] Partner bucket mapping from affiliate/partner-coded paths.
- [ ] Referred bucket mapping from share/referral attribution paths.

### 2. Scoring Engine Integration
- [ ] Add new factor inputs without breaking existing fallback paths.
- [ ] Preserve dummy/mock mode with explicit mock provenance flags.
- [ ] Add score delta explanations tied to specific attribution improvements.

### 3. Explainability
- [ ] Emit per-score explanation object with source counts and confidence.
- [ ] Include unresolved attribution caveats in score output.

Deliverable:
- [ ] Data Health scoring integration checklist with before/after sample outputs.

## Phase 5 - Rollout, Validation, and Boundary Protection

### 1. Rollout Controls
- [ ] Feature-flag new attribution model reads.
- [ ] Dual-write period (old + new path) where needed.
- [ ] Backfill strategy and replay plan with idempotency checks.

### 2. Validation Matrix
- [ ] Unit tests for schema transforms and attribution model math.
- [ ] Contract tests for cross-worker event payloads.
- [ ] Integration tests for tenant-scoped trace completeness.
- [ ] Cockpit UI tests for state/explanation rendering.

### 3. Production Proof
- [ ] One tenant end-to-end trace proving complete path from signal to outcome.
- [ ] Verify cockpit reflects current state and post-improvement state accurately.
- [ ] Verify no responsibility boundary violations in code ownership and runtime writes.

Deliverable:
- [ ] Production proof report with links to traces, tests, and deploy IDs.

## Execution Queue (priority ordered)

### P0 - Must complete first
- [x] Inventory evidence table (Phase 1).
- [x] Gap matrix with owner and severity (Phase 2).
- [ ] Target model sign-off with ownership boundaries (Phase 3).

### P1 - Core implementation
- [ ] Canonical touch + conversion + credit structures implemented.
  - Started artifacts:
    - migrations/0030_attribution_data_health.sql
    - src/contracts/attribution-data.mjs
    - src/platform/event-contracts.mjs (new attribution events)
    - src/platform/event-bus.mjs (new attribution event constants)
- [ ] Data Health integration with explainability.
- [ ] Cockpit current-state plus improvement-state rendering.

### P2 - Hardening
- [ ] Backfill/replay validation.
- [ ] Alerting for attribution completeness drift.
- [ ] Runbook for attribution incident triage.

## Ownership and Sign-off

- [ ] Analytics owner assigned.
- [ ] Marketing owner assigned.
- [ ] Decision owner assigned.
- [ ] Execution owner assigned.
- [ ] Cross-boundary reviewer assigned.
- [ ] Final sign-off authority assigned.

## Completion Criteria

- [ ] Current state is documented with verified evidence and confidence tags.
- [ ] Missing capabilities are mapped to explicit owners and implementation tasks.
- [ ] New additions are implemented in the correct boundary with contract tests.
- [ ] Cockpit clearly shows both current state and improvement effects on Data Health.
- [ ] Boundary integrity is preserved and auditable.