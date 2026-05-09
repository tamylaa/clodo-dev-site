# Runbook

## Readiness failure
1. Check /ready response checks.
2. Validate D1 binding and migration status.
3. Validate KV binding.
4. Validate signing key secret exists.

## Emergency cache flush
POST /v1/cache/invalidate with { "all": true } using internal secret.

## Incident replay
1. POST /v1/decisions/replay with time range and tenant filter.
2. GET /v1/decisions/replay/:id to fetch job output.
