# DO Migration Ops Checklist

Purpose: provide auditable evidence for each rollout gate in the DO migration playbook.

Use this checklist with `docs/runbooks/do-migration-playbook.md`.
Every phase decision must include:
- owner
- date/time (UTC)
- exact evidence command
- key output excerpt
- explicit decision (`GO`, `HOLD`, `ROLLBACK`)

## Release Context
- Change set / version:
- Environment: production
- On-call:
- Reviewer:
- Start time (UTC):

## Gate Evidence Log

| Gate | Owner | Date (UTC) | Evidence Command | Output Excerpt | Decision | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Phase A start: shadow flags enabled |  |  | `wrangler deploy --config config/wrangler.toml --env production` |  |  |  |
| Phase A validation: 1h shadow window |  |  | `wrangler d1 execute visibility-analytics-db --command "SELECT type, COUNT(*) AS total, SUM(CASE WHEN match = 0 THEN 1 ELSE 0 END) AS mismatches, ROUND(100.0 * SUM(CASE WHEN match = 0 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 4) AS mismatch_pct, SUM(CASE WHEN do_result IS NULL THEN 1 ELSE 0 END) AS do_errors FROM shadow_comparisons WHERE created_at >= unixepoch() - 3600 AND type IN ('rate_limiter_shadow', 'credit_ledger_shadow') GROUP BY type ORDER BY type;"` |  |  |  |
| Phase B start: canary IDs configured |  |  | `wrangler secret put FF_DO_RATE_LIMITER_CANARY_SHOPS --env production` |  |  |  |
| Phase B validation: 24h canary stability |  |  | `node scripts/do-migration-check.mjs --check=canary-health` |  |  |  |
| Phase C pre-check: credit prereqs |  |  | `node scripts/do-migration-check.mjs --check=credit-prereqs` |  |  |  |
| Phase C start: full enforce enabled |  |  | `wrangler deploy --config config/wrangler.toml --env production` |  |  |  |
| Phase C validation: 7d enforce stability |  |  | `node scripts/do-migration-check.mjs --check=enforce-stability` |  |  |  |
| Phase D pre-check: KV cleanup dry run |  |  | `node scripts/kv-cleanup.mjs --dry-run` |  |  |  |
| Phase D execute: ratelimit cleanup |  |  | `node scripts/kv-cleanup.mjs --live --keyspace=ratelimit` |  |  |  |
| Phase D execute: credits cleanup |  |  | `node scripts/kv-cleanup.mjs --live --keyspace=credits` |  |  |  |

## Incident Actions

| Incident | Owner | Date (UTC) | Immediate Action | Evidence Command | Decision | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Credit drift detected |  |  | Disable `FF_DO_CREDIT_LEDGER_ENFORCE` in `config/wrangler.toml`, deploy, run reconciliation audit | `node scripts/reconcile-credits.mjs --mode=audit` |  |  |
| Rate-limit bypass detected |  |  | Disable `FF_DO_RATE_LIMITER_ENFORCE` in `config/wrangler.toml`, deploy | `wrangler d1 execute visibility-analytics-db --command "SELECT * FROM shadow_comparisons WHERE created_at >= unixepoch() - 3600 ORDER BY created_at DESC LIMIT 100;"` |  |  |

## Sign-off
- Engineering lead:
- Operations lead:
- Final decision:
- Final timestamp (UTC):
