# Incident Evidence Log (2026-04-25)

## Incident Contract Snapshot
- Primary user: clodoprod@gmail.com
- Primary route: /my and /api/my/cockpit-data on https://visibility.clodo.dev
- Control diagnostic route: /admin/my-diagnostic
- Symptom: refresh path can appear successful while effective data counts remain zero.

## Baseline Probes

### Probe 1: Admin diagnostic (force refresh, days=90)
Command summary:
- POST /admin/my-diagnostic with admin bearer, email, siteUrl=https://visibility.clodo.dev, forceRefresh=true, switchSite=true, days=90.

Observed:
- STATUS=200
- HAS_ACCESS=True
- TOKEN_CONNECTED=True
- TOKEN_EXPIRED=False
- SITE_SELECTED=https://visibility.clodo.dev
- SOURCE=cached-kv
- REFRESH_TRIGGERED=True
- AFTER_Q=0
- AFTER_P=0
- AFTER_D=0
- GSC_COMPLETE=False
- MISSING_DIMS count=9

### Probe 2: Days sweep (28/90/180/365)
Command summary:
- Repeated POST /admin/my-diagnostic with forceRefresh=true and days in [28, 90, 180, 365].

Observed:
- All windows returned STATUS=200.
- All windows showed SOURCE=cached-kv.
- All windows showed Q=0 P=0 DT=0.
- All windows showed COMPLETE=False and missing dimensions count=9.

### Probe 3: Site variant sweep
Command summary:
- POST /admin/my-diagnostic using siteUrl variants:
  - https://www.clodo.dev
  - sc-domain:clodo.dev
  - https://visibility.clodo.dev

Observed:
- All variants returned STATUS=200.
- All variants showed refresh triggered.
- All variants resulted in zero counters.

### Probe 4: CLI KV inventory (user prefix)
Command summary:
- wrangler kv key list --prefix user:clodoprod@gmail.com:

Observed:
- user:clodoprod@gmail.com:latest-consolidated
- user:clodoprod@gmail.com:oauth:gsc:tokens

### Probe 5: /my vs /api/my/cockpit-data session behavior (artifact-based)
Observed:
- /my can return 200 HTML while /api/my/cockpit-data returns 401 with stale/invalid session artifacts.
- Therefore /my HTTP 200 alone is not proof of successful cockpit data delivery.

## Current Root-Cause Hypothesis (Working)
- Live diagnostic path appears to rely on cached site inventory in failing scenarios.
- GSC extraction fails across all 9 dimensions, producing empty outputs.
- Existing semantics can under-signal full failure by treating extraction completion as refresh success.

## Remediation Work Started
- Added per-dimension query diagnostics in gsc fetch metadata.
- Added admin diagnostic refresh outcome classification scaffolding.
- Added hard-fail guard to avoid writing all-dimension-failed payloads as refreshed success.

## Open Evidence Gaps
- Need one truly live valid /my session for clodoprod@gmail.com to capture strict SSR/API parity under authenticated conditions.
- Need post-change live probe showing new refresh outcome and per-dimension diagnostics in payload.
