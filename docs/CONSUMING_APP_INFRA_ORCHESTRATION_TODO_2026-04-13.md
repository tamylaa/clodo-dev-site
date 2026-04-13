# Consuming App Infrastructure Orchestration Todo (2026-04-13)

## Scope
This checklist tracks consuming-application responsibilities that remain outside `@internal/cloudflare-wl-platform` and the corresponding hardening work in this repository.

## Completed In This Change Set

1. [x] Keep legacy and split domain config keys synchronized on write
   - Synced `domainControl`, `domainRouting`, and `domainBranding` in tenant control-plane updates/reconciliation.
   - Synced the same keys for instance saves in `/my/settings` and partner branding updates.

2. [x] Prevent partial-update data loss for domain orchestration fields
   - Preserved existing domain values when only a subset of fields is updated.

3. [x] Add split-domain validation parity
   - Added validator coverage for `domainRouting` and `domainBranding` URL/state fields.
   - Added enum validation for split statuses (`domainRouting.domainStatus`, `domainRouting.sslStatus`, `domainBranding.emailAuthStatus`).

4. [x] Harden sandbox capability validation at config time
   - Added validation warnings for invalid `branding.customJsSandboxCapabilities` shapes/values.

5. [x] Improve domain branding extraction safety and compatibility
   - Added compatibility fallbacks for `statusPageUrl`, `incidentReportingUrl`, and `onboardingUrl` when upstream resolver payloads omit those fields.
   - Expanded vendor-host leak checks to include these support/status surfaces.

6. [x] Add and update regression tests for the above
   - Updated unit tests for user settings, partner routes, domain-control service, and config validator.
   - Verified with targeted run: 170/170 tests passed.

## Completed In This Change Set (Phase 2)

1. [x] Add scheduled domain reconciliation loop (cron-driven)
   - Added `runDomainAutomationForTenant` and wired it into scheduled cron execution per tenant.
   - Persisted per-tenant orchestration state in KV under `domain-automation:state:*`.

2. [x] Add reconciliation rate limiting and staleness windows
   - Added configurable windows: `minIntervalMs`, `staleAfterMs`, `errorRetryMs`, and alert cooldown.
   - Tracking now includes `lastCheckedAt`, `lastSuccessAt`, `lastErrorAt`, and `lastAppliedAt`.

3. [x] Add provider adapter completion for email-domain verification
   - Implemented Brevo live adapter (`/v3/senders/domains` + domain fallback endpoint).
   - Normalized Brevo states and DNS records into common email-auth status semantics.

4. [x] Add DNS/certificate lifecycle telemetry and alert hooks
   - Added transition telemetry events: `domain.lifecycle_transition`.
   - Added prolonged non-active alert event + webhook/KV fallback: `domain.lifecycle_non_active_alert`.
   - Added reconcile-failure event: `domain.lifecycle_reconcile_failed`.

5. [x] Add idempotent orchestration safeguards
   - Added lease-based per-tenant lock in KV for concurrent reconcile protection.
   - Added status-delta-only persistence (no write when observed statuses already match stored state).

6. [x] Add operational runbook automation surfaces
   - Added machine-readable runbook payloads (`runbook.actions` + `nextStepPayloads`) to domain automation responses.
   - Added deterministic runbook action generation for DNS/TLS/email remediation tracks.

## Completed Medium-Priority Tasks

1. [x] Add end-to-end tests for domain orchestration paths
   - Added integration coverage in `tests/integration/domain-orchestration-contract.test.mjs` for update/reconcile/apply/rollback + split-key assertions.

2. [x] Add partner/control-plane contract tests for split-field consistency
   - Added partner split-layer contract assertions in `tests/unit/partner-routes.test.mjs`.
   - Added control-plane rollback/split consistency assertions in integration coverage.

3. [x] Add dashboard observability widgets for onboarding progress
   - Added rollup observability buckets (`domainStatus`, `sslStatus`, `emailAuthStatus`, `staleness`) to `/api/partner/usage-rollup`.
   - Exposed these metrics in the Partner Admin rollup widget.

## Exit Criteria

- Scheduled reconciliation is active and bounded.
- Split/legacy key consistency is guaranteed across all write paths.
- Provider reconciliation coverage is complete for supported email providers.
- Alerting exists for prolonged domain/SSL/email-auth failures.
- API/UI contract tests cover core orchestration flows.
