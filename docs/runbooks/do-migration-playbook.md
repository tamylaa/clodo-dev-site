## Overview
This playbook migrates mutable KV enforcement paths to Durable Objects for both rate limiting and credit ledger operations so decisioning becomes serialized and race-safe while maintaining no downtime during rollout. The migration follows the T5-01 inventory baseline counts for mutable keyspaces and moves enforcement from KV read-modify-write paths to DO-authoritative paths, ending with KV cleanup only after sustained enforce stability.

Operational evidence is mandatory for every phase transition.
Use `docs/runbooks/do-migration-ops-checklist.md` to record owner, timestamp, command evidence, output excerpts, and explicit go/no-go decisions.

## Pre-conditions (must be true before starting)
- [ ] T5-07 gate tests all passing in CI
- [ ] Staging environment mirrors production DO bindings
- [ ] On-call engineer available for each phase advance
- [ ] Rollback commands tested in staging first
- [ ] Monitoring dashboard showing rate limit decisions and credit balance accuracy

## Phase A — Shadow mode (observation only)

What it does:
Both KV and DO run. KV enforces. DO result logged.
No user impact possible.

Enable commands:
```bash
# 1) Set in config/wrangler.toml under [env.production.vars]:
# FF_DO_RATE_LIMITER_SHADOW = "true"
# FF_DO_CREDIT_LEDGER_SHADOW = "true"
# 2) Deploy production config
wrangler deploy --config config/wrangler.toml --env production
```

Monitoring query (run after 1 hour):
```sql
SELECT
  type,
  COUNT(*) AS total,
  SUM(CASE WHEN match = 0 THEN 1 ELSE 0 END) AS mismatches,
  ROUND(
    100.0 * SUM(CASE WHEN match = 0 THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0),
    4
  ) AS mismatch_pct,
  SUM(CASE WHEN do_result IS NULL THEN 1 ELSE 0 END) AS do_errors
FROM shadow_comparisons
WHERE created_at >= unixepoch() - 3600
  AND type IN ('rate_limiter_shadow', 'credit_ledger_shadow')
GROUP BY type
ORDER BY type;
```

Exit criteria (must ALL be true to proceed to Phase B):
- [ ] Minimum 1 hour of shadow data collected
- [ ] Mismatch rate < 0.1% for rate limiter
- [ ] Mismatch rate < 0.01% for credit ledger (financial — stricter threshold)
- [ ] Zero DO errors in shadow_comparisons
- [ ] T5-07 TEST G1 and G2 passing against production data

Rollback (if anything looks wrong):
```bash
# Set to "false" in [env.production.vars], then redeploy
wrangler deploy --config config/wrangler.toml --env production
```
Impact: zero — KV was always authoritative

## Phase B — Canary enforce (5-10% of traffic)

What it does:
DO enforces for canary tenant set.
KV enforces for all others.
Define canary set: first 10 internal/test shop IDs.

Enable commands:
```bash
# FF_DO_RATE_LIMITER_CANARY_SHOPS is a secret (tenant IDs).
wrangler secret put FF_DO_RATE_LIMITER_CANARY_SHOPS --env production
# comma-separated shop IDs, then deploy if code/config changed
wrangler deploy --config config/wrangler.toml --env production
```

The code must support canary routing — if not yet implemented, add it now:
In middleware.mjs rate limit block:
```js
const canaryShops = env.FF_DO_RATE_LIMITER_CANARY_SHOPS?.split(',') ?? [];
const useEnforce = enforceOn || (canaryOn && canaryShops.includes(shopId));
```

Monitoring:
Compare error rates between canary and non-canary shops.
Any rate limit decision discrepancy: rollback immediately.

Exit criteria:
- [ ] 24 hours of canary data with zero incidents
- [ ] Canary shops report no auth or rate limit issues
- [ ] T5-07 TEST G3 and G4 passing

Rollback:
```bash
wrangler secret put FF_DO_RATE_LIMITER_CANARY_SHOPS=""
wrangler deploy --config config/wrangler.toml --env production
```
Impact: canary shops revert to KV enforcement

## Phase C — Full enforce

What it does:
DO enforces for all traffic. KV path dormant.
KV writes continue (for rollback safety).

Enable commands:
```bash
# Set in config/wrangler.toml under [env.production.vars]:
# FF_DO_RATE_LIMITER_ENFORCE = "true"
# FF_DO_CREDIT_LEDGER_ENFORCE = "true"
wrangler deploy --config config/wrangler.toml --env production
```

IMPORTANT — Credit ledger enforce requires:
FF_CREDIT_ATOMIC_SQL must be true FIRST.
Verify before enabling credit enforce:
```bash
node scripts/do-migration-check.mjs --check=credit-prereqs
```

Monitoring:
Watch credit balance accuracy in real-time.
Any drift detected by reconciliation job: pause enforce.

Exit criteria for KV deprecation (Phase D):
- [ ] 7 days of full enforce with zero incidents
- [ ] Reconciliation job reports zero drift
- [ ] T5-07 TEST G6 and G7 passing
- [ ] All DO instances confirmed warm (no cold-start spikes)

Rollback:
```bash
# Set to "false" in [env.production.vars], then redeploy
wrangler deploy --config config/wrangler.toml --env production
```
Impact: KV path resumes immediately (writes were kept)

## Phase D — KV deprecation and cleanup

What it does:
Stops writing to KV for migrated keyspaces.
Runs cleanup worker to delete stale KV keys.

Pre-cleanup audit:
```bash
node scripts/kv-cleanup.mjs --dry-run
```
Review output before running live.

Cleanup command (run AFTER dry-run review):
```bash
node scripts/kv-cleanup.mjs --live --keyspace=ratelimit
node scripts/kv-cleanup.mjs --live --keyspace=credits
```
(run per keyspace, not all at once)

KV data to PRESERVE (do not delete):
- Session keys (not migrated to DO)
- Feature flags stored in KV
- Analytics cache blobs
- Audit logs and event journals
(reference T5-01_OUTPUT migration-target=keep entries)

Rollback after cleanup:
NOT POSSIBLE for deleted keys.
This is why Phase C must run for 7 days minimum.

## Incident response during migration

If credit balance drift detected:
1. Immediately: set `FF_DO_CREDIT_LEDGER_ENFORCE = "false"` in `[env.production.vars]` and run `wrangler deploy --config config/wrangler.toml --env production`
2. Run: node scripts/reconcile-credits.mjs --mode=audit
3. Page on-call engineer
4. Do NOT re-enable enforce until root cause identified

If rate limit bypass detected:
1. Set `FF_DO_RATE_LIMITER_ENFORCE = "false"` in `[env.production.vars]` and run `wrangler deploy --config config/wrangler.toml --env production`
2. KV enforcement resumes automatically
3. Check shadow_comparisons for anomaly pattern

## Compatibility Notes
- Current production rollout flags are sourced from `config/wrangler.toml` `[env.production.vars]`; do not use `wrangler secret put` for flags already declared in vars.
- Keep payload readers tolerant to additional detector metadata fields (e.g., confidence policy fields) so older consumers degrade gracefully instead of failing on unknown keys.
