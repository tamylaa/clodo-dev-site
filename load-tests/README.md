# Load Testing Harness (T4-01)

This directory contains k6 scenarios for operational scale validation.

## Prerequisites

Install k6:

- Windows: `winget install k6`
- macOS: `brew install k6`
- Linux: see the k6 package docs for your distro.

Required environment variables:

- `TARGET_URL`: staging base URL (for example: `https://staging.your-domain.workers.dev`)
- `TEST_API_KEY`: bearer key for v1 API calls used in test scenarios

If you only have one shared environment (no separate staging), use a dedicated test user and provision credentials first:

```bash
# dry-run first (prints generated key + SQL)
npm run provision:k6-user -- --email qa+k6@your-domain.com

# apply to remote D1 when ready
npm run provision:k6-user -- --email qa+k6@your-domain.com --apply
```

Notes:

- The helper creates one active `agent_api_keys` row and revokes prior keys for that email.
- It seeds `credit_balance` and appends a `credits` ledger adjustment row for deterministic runs.
- Keep the printed key secure; it is shown once and stored hashed in D1.

Optional variables by scenario:

- AI: `AI_PATH`, `TEST_SITE_URL`
- AI load shaping: `AI_RAMP_TARGET`, `AI_RAMP_UP`, `AI_HOLD`, `AI_RAMP_DOWN`, `AI_SPIKE_ENABLED`, `AI_SPIKE_START`, `AI_SPIKE_TARGET`, `AI_SPIKE_UP`, `AI_SPIKE_HOLD`, `AI_SPIKE_DOWN`
- Credits: `CREDIT_SEED_PATH`, `CREDIT_CONSUME_PATH`, `CREDIT_BALANCE_PATH`, `CREDIT_SEED_AMOUNT`, `CREDIT_VUS`, `CREDIT_ITERATIONS`
- Auth: `AUTH_PROBE_PATH`, `AUTH_ROTATE_PATH`, `AUTH_VUS`
- Webhooks: `WEBHOOK_PATH`, `SHOPIFY_WEBHOOK_SECRET`, `TEST_SHOP_DOMAIN`, `WEBHOOK_BURST_VUS`, `WEBHOOK_TOPICS`
- Threshold profile: `K6_PROFILE` (`strict` default, `smoke` for production-safe runs)

## Running Scenarios

AI analysis load and spike:

```bash
k6 run load-tests/scenarios/ai-analysis.js \
  -e TARGET_URL=https://staging.your-domain.workers.dev \
  -e TEST_API_KEY=your-key \
  -e K6_PROFILE=smoke
```

Concurrent credits:

```bash
k6 run load-tests/scenarios/concurrent-credits.js \
  -e TARGET_URL=https://staging.your-domain.workers.dev \
  -e TEST_API_KEY=your-key \
  -e K6_PROFILE=smoke
```

Auth rotation lifecycle:

```bash
k6 run load-tests/scenarios/auth-rotation.js \
  -e TARGET_URL=https://staging.your-domain.workers.dev \
  -e TEST_API_KEY=your-key \
  -e AUTH_VUS=1 \
  -e K6_PROFILE=smoke
```

Webhook burst ingestion:

```bash
k6 run load-tests/scenarios/webhook-ingestion.js \
  -e TARGET_URL=https://shopify-seo.clodo.dev \
  -e SHOPIFY_WEBHOOK_SECRET=your-secret \
  -e WEBHOOK_TOPICS=customers/redact,shop/redact,customers/data_request \
  -e K6_PROFILE=smoke
```

Single-environment recommendations:

- Prefer low-concurrency smoke profiles first (for example `AUTH_VUS=5`, `WEBHOOK_BURST_VUS=10`).
- For `concurrent-credits.js`, disable nonexistent test seed endpoints by setting `CREDIT_SEED_PATH=none` and use a pre-seeded key owner.
- Route webhook tests to the Shopify worker domain, not the visibility worker domain.
- For smoke profile, webhook test defaults to GDPR topics unless `WEBHOOK_TOPICS` is explicitly set.
- Avoid high-stress AI spike tests on shared production hours.
- For auth rotation, prefer `AUTH_VUS=1` unless you provide distinct keys/users per VU.

## What Each Scenario Covers

- `ai-analysis.js`: mixed ramp + spike load against AI chat/analysis path.
- `concurrent-credits.js`: high concurrency debit behavior with teardown balance sanity check.
- `auth-rotation.js`: key rotation lifecycle (old key rejection, new key usability).
- `webhook-ingestion.js`: burst ingestion across install/uninstall/GDPR style topics.

## Thresholds and Interpretation

Thresholds are centralized in `load-tests/config/thresholds.js`.

Key metrics to monitor:

- Latency trends (`*_latency`): p95 and p99 must stay under SLO limits.
- Error rates (`*_errors`, `credit_hard_errors`): must stay below configured rates.
- Business-safety metrics (`credit_double_spend`): must remain exactly `0`.

Read the k6 summary as:

- `checks`: high-level functional assertions during load.
- `thresholds`: pass/fail gates for SLO compliance.
- `http_req_duration`: transport-level timing context.

## Before Running Against Staging

- Confirm staging D1 is seeded with deterministic test data.
- Confirm test API key has required permissions and enough credits.
- Confirm staging is isolated from production data and notification channels.
- Confirm feature flags required by a scenario are enabled in staging.

## CI and Release Use

Load tests are intentionally not a required CI gate.

Reason:

- They target staging infrastructure.
- They are slower and environment-coupled.
- They are best run manually before major releases or risky migrations.

## Safety Rule

Do not run these scenarios against production.

Production load tests require separate operational approval and incident safeguards.

If production-only is unavoidable, treat runs as controlled smoke tests:

- Use reduced VU counts and short windows.
- Run one scenario at a time.
- Pause immediately on elevated 5xx or latency regression.
