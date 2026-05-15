# Cross-Worker Telemetry Closure Todolist

Last updated: 2026-05-14

## Goal

Resolve the remaining telemetry rollout work across `visibility-analytics`, `visibility-marketing`, `matrikz`, and `skrip` without overstating what is only code-ready versus what is live-proven.

## Current Status

| Area | Status | Evidence |
| --- | --- | --- |
| Analytics CoreEvent spine | Done | CoreEvent strict ingress, D1 archive, DLQ/retry/replay, telemetry health, cockpit proof UI, scheduled monitor |
| Analytics Cloudflare Queue | Done | Queue `visibility-telemetry-events` created and deployed with 1 producer + 1 consumer |
| Analytics alert transport | Done | Telemetry monitor can use `TELEMETRY_QUALITY_ALERT_WEBHOOK_URL`, `TELEMETRY_ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_URL`, or `SLACK_WEBHOOK_URL`; `SLACK_WEBHOOK_URL` is now present on `visibility-analytics` secrets |
| Marketing telemetry producer | Done | Deployed `visibility-marketing`, Version ID `fb4ce619-d5c1-45dc-8851-e94ef5d7d1ce`, cron `*/5 * * * *`, focused suite 84 tests passed |
| Skrip execution telemetry | Done | `npm run smoke:telemetry:remote` returned `TELEMETRY_REMOTE_SMOKE_OK` |
| Matrikz decision telemetry | Live production proof complete | `growth-agent-production` deployed, production D1 migrations report no pending migrations, synthetic ingest accepted 2 decision events, decision health returned `healthy` |
| Closed-loop autonomy | Component-proven; shared trace gated | All component surfaces now have proof; keep closed-loop policy gated until live `signal -> decision -> dispatch -> execution -> outcome` evidence exists for the same tenant/correlation |

## Comprehensive Checklist

### 1. Analytics Queue and Ingestion

- [x] Provision Cloudflare Queue `visibility-telemetry-events`.
- [x] Enable `TELEMETRY_EVENTS` producer binding in `config/wrangler.toml`.
- [x] Enable `visibility-telemetry-events` consumer binding in `config/wrangler.toml`.
- [x] Deploy `visibility-analytics` with queue bindings.
- [x] Verify queue has producer + consumer attachment.
- [x] Keep direct D1/KV ingestion fallback active.
- [ ] Optional hardening: add peer-worker direct queue producers if future throughput requires bypassing analytics ingress.

### 2. Analytics Alerts

- [x] Implement telemetry quality webhook alert path.
- [x] Add cooldown state in KV.
- [x] Reuse existing `ALERT_WEBHOOK_URL` / `SLACK_WEBHOOK_URL` conventions.
- [x] Validate alert behavior in unit tests.
- [x] Set production destination secret on `visibility-analytics` using one of:
  - `TELEMETRY_QUALITY_ALERT_WEBHOOK_URL`
  - `TELEMETRY_ALERT_WEBHOOK_URL`
  - `ALERT_WEBHOOK_URL`
  - `SLACK_WEBHOOK_URL` (configured)
- [ ] Run one controlled degraded-tenant alert test after setting the destination.

### 3. Marketing Producer Proof

- [x] Deploy `visibility-marketing` using token from `.dev.vars`.
- [x] Confirm live URL: `https://visibility-marketing.wetechfounders.workers.dev`.
- [x] Confirm Version ID: `fb4ce619-d5c1-45dc-8851-e94ef5d7d1ce`.
- [x] Confirm cron trigger: `*/5 * * * *`.
- [x] Run focused telemetry/webhook/outbound suite: 8 files, 84 tests passed.
- [ ] Optional live proof: ingest one marketing-generated event into analytics and confirm source-worker coverage increments for `visibility-marketing` in telemetry health.

### 4. Skrip Execution Proof

- [x] Confirm remote worker deployment exists: `https://message-manufacturer-platform.wetechfounders.workers.dev`.
- [x] Run `npm run smoke:telemetry:remote`.
- [x] Confirm output: `TELEMETRY_REMOTE_SMOKE_OK tenant=tenant_smoke4_1777306136631 accepted=2 health=healthy`.
- [ ] Optional live proof: query analytics telemetry health for the smoke tenant and confirm source-worker coverage includes `skrip`.

### 5. Matrikz Decision Proof

- [x] Validate growth-agent code locally: 29 test files, 215 tests passed.
- [x] Validate growth-agent typecheck.
- [x] Confirm `.dev.vars` has non-empty `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` keys by length only.
- [x] Fix Cloudflare auth/account mismatch for Matrikz remote ops from this machine by running from `packages/growth-agent` with package-level credentials.
- [x] Run production remote D1 migration proof: `wrangler d1 migrations list OUTCOME_DB --env production --remote --config wrangler.toml` returned `No migrations to apply`.
- [x] Apply/verify remote migrations `0008_matrikz_decision_telemetry.sql` and `0009_matrikz_latency_tracing.sql`.
- [x] Deploy `growth-agent-production` with current telemetry routes; Version ID `b22504a3-028b-4645-bd99-930f75fe19cb`.
- [x] Run authenticated synthetic ingest against `POST /api/ingest/matrikz-decision-events`.
- [x] Confirm ingest result: `accepted=2`, `rejected=0`, `dlq_entries=0`.
- [x] Confirm `GET /api/decision-health` for tenant `telemetry_closure_smoke` returned `overall_health=healthy`, `decision_count=2`, `approval_rate=1`, and `latest_confidence_score=84`.
- [x] Confirm D1 snapshot proof: `matrikz_decisions` has `smoke_decisions=1` for tenant `telemetry_closure_smoke`.
- [x] Confirm temporary smoke token cleanup: `active_smoke_keys=0` for `closure-smoke-key-*`.
- [ ] Provision managed long-lived producer credentials for continuous Matrikz emission if the real producer does not already have a rotated `matrikz_decision` token.

### 6. Closed-Loop Autonomy Proof

- [x] Analytics cockpit can render telemetry confidence, source-worker coverage, and event-flow phase proof.
- [x] Marketing dispatch/outcome telemetry is deployed and validated.
- [x] Skrip execution telemetry has remote smoke proof.
- [x] Matrikz decision telemetry has live production ingest and health proof.
- [ ] Produce one shared-correlation live trace with all phases:
  - `signal` from `visibility-analytics`
  - `decision` from `matrikz`
  - `dispatch` from `visibility-marketing`
  - `execution` from `skrip`
  - `outcome` from `visibility-marketing` or `skrip`
- [ ] Confirm telemetry health lineage completeness for that tenant/correlation.
- [ ] Confirm cockpit Adoption Loop event-flow proof shows all phases observed.
- [ ] Only then move any production closed-loop autonomy policy from `approval_required` to `closed_loop`.

## Validation Commands Used

- Analytics focused validation:
  - `npx vitest run tests/unit/telemetry-quality-monitor.test.mjs tests/unit/telemetry-health.test.mjs tests/unit/platform-event-bus.test.mjs tests/unit/event-contracts.test.mjs tests/unit/cockpit-html.test.mjs --reporter=dot`
  - Result: 5 files, 145 tests passed.
- Analytics full validation:
  - `npm test -- --reporter=dot`
  - Result: 434 files, 8608 tests passed.
- Marketing focused validation:
  - `npm test -- tests/unit/telemetry.test.ts tests/unit/webhooks.test.ts tests/unit/webhook-engagement-update.test.ts tests/unit/push-receipts.test.ts tests/unit/skrip-webhook.test.ts tests/unit/skrip-dispatcher.test.ts tests/unit/admin-outbound.test.ts tests/unit/admin-outbound-slo.test.ts`
  - Result: 8 files, 84 tests passed.
- Skrip remote telemetry smoke:
  - `npm run smoke:telemetry:remote`
  - Result: `TELEMETRY_REMOTE_SMOKE_OK`.
- Matrikz local validation:
  - `npm run --workspace @matrikz/growth-agent test`
  - Result: 29 files, 215 tests passed.
  - `npm run --workspace @matrikz/growth-agent typecheck`
  - Result: clean.
- Matrikz production validation:
  - `npx wrangler deploy --env production --config wrangler.toml`
  - Result: deployed `growth-agent-production`, Version ID `b22504a3-028b-4645-bd99-930f75fe19cb`.
  - `npx wrangler d1 migrations list OUTCOME_DB --env production --remote --config wrangler.toml`
  - Result: `No migrations to apply`.
  - Synthetic ingest: `POST https://growth-agent-production.wetechfounders.workers.dev/api/ingest/matrikz-decision-events`
  - Result: `accepted=2`, `rejected=0`, `dlq_entries=0`.
  - Decision health: `GET https://growth-agent-production.wetechfounders.workers.dev/api/decision-health?lookback_hours=1`
  - Result: `overall_health=healthy`, `decision_count=2`, `approval_rate=1`, `avg_confidence_score=84`.
  - D1 cleanup proof: `active_smoke_keys=0` for temporary `closure-smoke-key-*` credentials.

## Remaining Blockers

1. Closed-loop autonomy: requires one live shared-correlation proof across all workers before Tier 3/closed-loop should be treated as operationally cleared.
2. Continuous Matrikz production emission: the live smoke used a temporary key that was deactivated after proof; provision or rotate a managed producer token before enabling a persistent external Matrikz emitter.
3. Optional alert drill: `SLACK_WEBHOOK_URL` is configured on `visibility-analytics`; run a controlled degraded-tenant alert drill when ops is ready to receive the test message.
