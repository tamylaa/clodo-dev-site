# Admin Token Ops Checklist - 2026-03-29

Purpose: provide a comprehensive, executable checklist for admin token diagnostics and rotation-aware validation.

## Scope
- Worker: visibility-analytics
- Endpoint under test: /admin/insights
- Local secret source: config/.dev.vars

## Comprehensive Todo List (Implemented)

- [x] Confirm runtime secret contract (`ADMIN_TOKEN`, `ADMIN_TOKEN_ROLLOVER`) and reject alias confusion (`ADMIN_API_TOKEN` is local script alias only).
- [x] Add a reusable automation script for token-status probing without printing secret values.
- [x] Wire the script into npm so operators have a single command.
- [x] Update operations documentation with the command and troubleshooting flow.
- [x] Execute live validation against production and record evidence.

## Implementation Artifacts

- Script: scripts/check-admin-token-status.mjs
- NPM command: package.json -> `check:admin-token`
- Ops guide update: SECRETS_OPERATIONS.md (admin token troubleshooting section)
- Access model clarification: docs/auth/ADMIN_ACCESS_CONTROL.md

## Validation Evidence

Command:

```bash
npm run check:admin-token
```

Observed output snapshot:

```text
CHECK_BASE_URL=https://visibility.clodo.dev
CHECK_ENDPOINT=/admin/insights
ADMIN_TOKEN_STATUS=403
ADMIN_TOKEN_ROLLOVER_STATUS=200
ACTIVE_TOKEN_SOURCE=ADMIN_TOKEN_ROLLOVER
```

Interpretation:
- Rotation window is active from an operator perspective.
- For manual admin endpoint checks, use rollover token source until rotation is finalized.

## Operator Commands

Run status check:

```bash
npm run check:admin-token
```

If an ad-hoc script expects `ADMIN_API_TOKEN`:

```powershell
$lines = Get-Content 'config/.dev.vars'
$roll = (($lines | Where-Object { $_ -match '^ADMIN_TOKEN_ROLLOVER=' } | Select-Object -First 1) -replace '^ADMIN_TOKEN_ROLLOVER=', '').Trim()
$env:ADMIN_API_TOKEN = $roll
```

## Completion Status

All checklist items above were implemented and validated on 2026-03-29.
