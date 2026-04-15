# Admin Provisioning Test TODO (Pragmatic Coverage)

## Goal
Prove admin provisioning is safe, operable, and recoverable without over-engineering tests.

## Anti-overengineering guardrails
- Prioritize contract-risk paths over UI permutations.
- One E2E journey test is enough for now; keep depth in unit/integration.
- Use live-provider mocks for deterministic fault paths; reserve live smoke for release gates only.
- Add new tests only when they protect a real regression class.

## Current status snapshot
- Strong: tenant API unit + integration lifecycle coverage, authz checks, config history + rollback, domain-control reconcile contract, partner offboarding consent gates.
- New in this pass:
  - Integration: offboarding execute path (`purgeSkipped=false`) with cleanup assertions.
  - Integration: reconcile provider-failure fault path with rollback recovery.
  - E2E (Playwright, gated): admin provisioning API journey.

## Coverage rings

### Ring 0 (Must-have, blocking)
1. Tenant creation/deactivation lifecycle
- Register tenant with hostname/domain and validate registry active state.
- Deactivate tenant and validate registry inactive + hostname mapping removal.

2. Domain-control control plane
- Update/get domain-control and verify normalized outputs.
- Reconcile with `apply=1` persists refreshed status.

3. Authz and permissions
- Non-owner / non-admin cannot mutate provisioning surfaces.
- Owner/admin can mutate and access config-history/reconcile.

4. Cleanup + auditability
- Offboarding with explicit consent phrase required.
- Execute offboarding (`purgeSkipped=false`) deactivates and writes offboarding lifecycle/event records.
- Config history remains queryable after deactivation.

### Ring 1 (Should-have, near-term)
1. Fault containment
- Provider API failures (Cloudflare/email) do not corrupt persisted domain-control status.
- Error state is surfaced via reconcile payload runbook/next-steps.

2. Rollback resilience
- From degraded domain-control mutation, rollback restores last good state.

3. Partner control-plane safety
- Partner token precedence and admin fallback behavior.
- Mutation rate-limit behavior for high-churn admin operations.

### Ring 2 (Nice-to-have, non-blocking)
1. Playwright E2E admin journey
- Create -> configure -> reconcile -> offboard path using authenticated API calls.
- Keep single scenario to limit runtime/flakiness.

2. Live provider canary (manual/dispatch)
- Non-blocking scheduled/manual job to verify provider adapter assumptions in staging.

## Execution backlog

## Immediate (this sprint)
- [x] Add integration test: offboarding execute cleanup contract.
- [x] Add integration test: reconcile fault injection + rollback behavior.
- [x] Add gated Playwright E2E admin journey spec.
- [ ] Add CI wiring for gated E2E (`ADMIN_PROVISIONING_E2E=1` in staging-only workflow dispatch).

## Next sprint
- [ ] Add rate-limit tests for provisioning mutation bursts.
- [ ] Add token-precedence tests in integration path (PARTNER_TOKEN over ADMIN_TOKEN).
- [ ] Add negative test for malformed rollback revision IDs in partner + tenant endpoints.

## Explicitly deferred (to avoid over-engineering now)
- [ ] Multi-browser UI permutations for admin provisioning pages.
- [ ] Snapshot-heavy visual tests for provisioning settings forms.
- [ ] Property-based fuzzing on tenant payload schemas.

## Recommended run commands
- Focused provisioning confidence:
  - `npx vitest run tests/unit/tenant-api.test.mjs tests/integration/white-label-lifecycle.test.mjs tests/integration/white-label-governance.test.mjs tests/integration/domain-orchestration-contract.test.mjs tests/integration/provisioning-resilience.test.mjs tests/unit/partner-routes.test.mjs`
- Optional gated E2E:
  - `ADMIN_PROVISIONING_E2E=1 ADMIN_BEARER_TOKEN=<token> BASE_URL=<staging-url> npx playwright test tests/e2e/admin-provisioning-journey.spec.mjs --config tests/e2e/playwright.config.mjs`

## GitHub staging manual run (no normal CI impact)
- Workflow: `.github/workflows/admin-provisioning-e2e.yml`
- Trigger: manual `workflow_dispatch` only
- Environment: `staging` only (hard stop if base URL looks like production)

### Required staging configuration
- Secrets:
  - `ADMIN_TOKEN` (preferred) or `COOKIE_SESSION`
- Variables:
  - `ADMIN_PROVISIONING_E2E_BASE_URL` (recommended)
  - fallback supported: `WHITE_LABEL_GATE_BASE_URL`

### Operator runbook
1. Open Actions -> Admin Provisioning E2E (Staging Manual)
2. Click Run workflow
3. Optionally provide `base_url` override
4. Wait for Playwright report artifact upload
5. Confirm journey status: create -> configure -> reconcile -> offboard -> inactive
