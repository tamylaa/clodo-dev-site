# Remediation Tracker — 2026-04-10

## Objective

Convert the 48-hour change review into a focused hardening pass that improves safety, maintainability, and operational clarity without expanding scope.

## Status snapshot

- **Hardening pass:** substantially complete
- **Immediate follow-through items:** resolved where possible today
- **Remaining work:** one credentialed GitHub sync run plus optional future architecture follow-through, not hotfix blockers

## Completed in this remediation wave

- [x] Gate tenant `branding.customJs` behind explicit `allowUnsafeCustomJs` opt-in and keep default behavior safe.
- [x] Add validator warnings for:
  - unsafe `SameSite=None` cookie policy without secure-only cookies
  - tenant custom JS without explicit unsafe opt-in
  - oversized inline branding assets/data URIs
- [x] Normalize insecure local HTTP cookie behavior by downgrading `SameSite=None` to `SameSite=Lax`.
- [x] Trim oversized branding blobs from config audit snapshots while preserving `changedPaths` and trim-state metadata.
- [x] Remove the duplicate `test:e2e:white-label:live` script entry from `package.json`.
- [x] Expose the trusted custom-JS opt-in in the settings form and validation schema.
- [x] Add billing and event contract notes in `docs/BILLING_AND_EVENT_CONTRACT_NOTES_2026-04-10.md` and the relevant source files.
- [x] Promote `npm run test:e2e:white-label:live` into the deployment workflow as a post-deploy release gate.
- [x] Add repo-managed GitHub release-gate automation via `npm run setup:white-label-gate`, `.env.white-label-gate.example`, and the manual `White-Label Gate Preflight` workflow.
- [x] Extract the first `user-settings` maintainability slice into `src/workers/user-settings-helpers.mjs` and add focused helper tests.
- [x] Extract the branding form renderer into `src/workers/settings-branding-view.mjs` and add a dedicated rendering boundary test.

## Comprehensive remaining todo list

### P0 — Deployment / operations closeout

- [x] Keep the live smoke suite available as a deployment-grade verification command.
- [x] Wire the live smoke suite into `.github/workflows/deploy.yml` so production deployments are checked immediately after release.
- [x] Add in-repo validation and runbook guidance for the required GitHub `vars` / `secrets` (`npm run validate:white-label-gate-config` plus deploy-workflow enforcement).
- [x] Replace the manual-only GitHub settings step with repo-managed automation:
  - `npm run setup:white-label-gate`
  - `.env.white-label-gate.example`
  - GitHub CLI sync of `vars` / `secrets` into the chosen environment
- [x] Execute the bootstrap once with live repo credentials so the target GitHub environment actually receives:
  - `WHITE_LABEL_EXPECTED_BRAND` → `Clodo`
  - `WHITE_LABEL_EXPECTED_SUPPORT_EMAIL` → `startup@wetechfounders.com`
  - `WHITE_LABEL_EXPECTED_BILLING_URL` → `https://visibility.clodo.dev/billing`
  - `WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS` → `1`
  - `WHITE_LABEL_GATE_BASE_URL` → `https://visibility.clodo.dev`
  - `ADMIN_TOKEN` secret → synced (redacted)
  - Synced via `npm run setup:white-label-gate` on 2026-04-10 to `tamylaa/visibility-analytics` environment `production`
- [x] Provide a staging-before-production option via the manual `White-Label Gate Preflight` workflow.

### P1 — Structural maintainability refactors

- [x] Break `src/workers/user-settings.mjs` into smaller modules:
  - [x] request validation and normalization helpers extracted to `src/workers/user-settings-helpers.mjs`
  - [x] `settings-branding-view`
  - [x] `settings-domain-control-view`
  - [x] `settings-auth-view`
  - [x] `settings-communications-view`
  - [x] shared client-side preview helpers extracted to `src/workers/user-settings-client-script.mjs`
- [x] Break `src/tenancy/tenant-api.mjs` into concern-based route handlers:
  - [x] domain control / isolation / auth identity / communications moved into `src/tenancy/tenant-api-control-plane.mjs`
  - [x] billing reseller moved into `src/tenancy/tenant-api-billing-reseller.mjs`
- [x] Add focused regression tests around each extracted module boundary before moving code.

### P2 — Asset / storage architecture decisions

- [ ] Decide whether large branding assets should move from inline config blobs to R2-backed object storage.
- [ ] If approved, introduce:
  - asset upload indirection
  - signed/controlled asset URLs
  - migration path for existing inline data URIs
  - snapshot-safe metadata references instead of raw binary-ish payloads

### P3 — Product contract hardening follow-through

- [x] Clarify internal event naming stability and public event remapping expectations.
- [x] Clarify that invoice downloads are operational export artifacts, not automatic jurisdiction-specific compliance invoices.
- [ ] If finance/compliance requirements expand, introduce a dedicated downstream invoicing adapter and keep the current artifact service as the preview/download layer.

## Definition of done for the remaining items

1. **Operationally complete** when the deploy workflow smoke gate has the necessary environment values configured, the repo-managed bootstrap has been executed successfully, and the gate is passing in CI.
2. **Structurally complete** when `user-settings` and `tenant-api` are split into smaller, test-backed modules.
3. **Architecturally complete** when branding asset storage is either intentionally left in-config with documented limits or migrated to R2-backed references.

## Verified evidence

- `npx vitest run tests/unit/brand.test.mjs tests/unit/session.test.mjs tests/unit/config-validator.test.mjs tests/unit/config-loader.test.mjs` → **151/151 passed**
- `npm run test:white-label; npm run type-check` → **172/172 passed**, type-check clean
- `npx vitest run tests/unit/user-settings.test.mjs` → **30/30 passed**
- `npx vitest run tests/unit/user-settings-client-script.test.mjs tests/unit/tenant-api-billing-reseller.test.mjs tests/unit/tenant-api.test.mjs tests/unit/user-settings.test.mjs` → **54/54 passed**
- `npx vitest run tests/unit/settings-domain-control-view.test.mjs tests/unit/settings-auth-view.test.mjs tests/unit/settings-communications-view.test.mjs tests/unit/settings-branding-view.test.mjs tests/unit/user-settings-helpers.test.mjs tests/unit/user-settings.test.mjs tests/unit/tenant-api.test.mjs` → **60/60 passed**
- `npm run setup:white-label-gate:dry-run -- --env production; npm run validate:white-label-gate-config; npm run test:white-label; npm run type-check` → GitHub bootstrap dry-run succeeded, release-gate config validated, **172/172 passed**, type-check clean
