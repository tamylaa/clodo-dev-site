# Pricing Controls Rollout Todo

## Phase 0 - Guardrails and Scope
- [ ] Confirm operator personas and access model for pricing control changes.
- [ ] Define change governance: who can edit, who can approve, who audits.
- [ ] Freeze a baseline snapshot of current pricing outputs by country.
- [ ] Document rollback playbook for bad pricing rules.

## Phase 1 - Data Model and Runtime Contract
- [ ] Finalize pricing controls schema (policy + contextual rules + metadata).
- [ ] Define strict sanitization and normalization behavior for all inputs.
- [ ] Define deterministic precedence for matching rules by specificity.
- [ ] Define safe defaults when KV is unavailable or controls are invalid.

## Phase 2 - Admin Control Surface (UI + API)
- [ ] Ship `/admin/pricing` read-only preview mode first.
- [ ] Ship policy controls (discount labels, per-credit precision, competitor mode).
- [ ] Ship rule editor for country/stage/segment targeting.
- [ ] Add save, reset, staged edits, and live preview workflow.
- [ ] Add operator-visible status and validation messages in UI.

## Phase 3 - Billing Path Integration
- [ ] Apply controls in `getLocalPricing` for billing page output.
- [ ] Apply controls in checkout amount resolution path.
- [ ] Ensure fallback to safe defaults on parse/load failures.
- [ ] Preserve currency minimums and payment gateway constraints.

## Phase 4 - Integrity and Safety
- [ ] Add schema-level tests for controls sanitizer.
- [ ] Add matching tests for rule precedence and edge cases.
- [ ] Add amount computation tests for tier, credits, and addons.
- [ ] Add display policy tests for discount label mode and precision.
- [ ] Add security tests to ensure admin endpoints remain protected.

## Phase 5 - Ops and Observability
- [ ] Emit audit events on save/reset with actor and timestamp.
- [ ] Add dashboard telemetry for active rule hit-rate by context.
- [ ] Add alerting for anomalous price drops or zero-price non-coupon states.
- [ ] Add periodic reconciliation comparing displayed vs checkout amounts.

## Phase 6 - Rollout and Hardening
- [ ] Roll out in shadow mode: preview only, no runtime application.
- [ ] Roll out to internal operator traffic.
- [ ] Roll out by geography and stage using controlled enablement.
- [ ] Run post-rollout retrospective and update runbook.
