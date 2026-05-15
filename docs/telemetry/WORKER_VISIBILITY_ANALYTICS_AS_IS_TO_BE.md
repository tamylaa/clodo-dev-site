# visibility-analytics Worker - Telemetry Implementation Status

Last updated: 2026-05-14

## Executive Status

**Maturity level**: Advanced inside `visibility-analytics`; cross-worker rollout still in progress.
**Role**: CoreEvent ingestion gateway, durable telemetry archive, retry/DLQ spine, cockpit telemetry-health source, loop-proof autonomy signal.
**Overall completion**: The analytics-worker side of the envisioned roadmap is substantially implemented and now deployed with an active Cloudflare Queue binding. The current repo has telemetry confidence/event-flow UI, queue-backed ingestion readiness, durable D1/DLQ/replay paths, and webhook-based quality alerts. Alert destination configuration and Matrikz production proof are now complete; the remaining operational gate is one shared-correlation closed-loop trace across all participating workers before Tier 3/closed-loop autonomy is treated as cleared.

## Implemented Inventory

### CoreEvent Contract and Ingestion

- `src/contracts/analytics-data.mjs` defines the canonical CoreEvent v1 contract.
- Required lineage fields are enforced for strict inbound events: `event_id`, `correlation_id`, `tenant_id`, `source_worker`, `timestamp`, `ingestion_timestamp`, `event_type`, `channel`, and `schema_version`.
- Source worker registry is locked to `visibility-marketing`, `skrip`, `matrikz`, and `visibility-analytics`.
- Channel registry now includes `email`, `push`, `whatsapp`, `web`, `system`, and `unknown`.
- UUID validation, ISO timestamp parsing, schema-version normalization, event-channel inference, and latency calculation are centralized in `normalizeCoreEventInput()`.
- `src/platform/event-contracts.mjs` exposes the executable marketing event catalog and validates `/platform/events` with `enforceCoreEvent: true`.
- `src/workers/index-notification.mjs` now rejects invalid `/platform/events` payloads with `EVENT_CONTRACT_VALIDATION_FAILED` before forwarding them into the bus.

### Durable Storage, Retry, and DLQ

- `migrations/0029_telemetry_events.sql` adds queryable D1 tables:
  - `telemetry_tenants`
  - `events`
  - `dlq_events`
  - `event_retries`
- `src/platform/telemetry-store.mjs` archives CoreEvents to D1, validates tenant membership against configured env values and known tenant tables, records retry attempts, records durable DLQ entries, lists DLQ rows, replays replayable DLQ events, and ingests queue messages.
- `src/platform/event-bus.mjs` remains the single emission path and now:
  - normalizes every event into CoreEvent form;
  - preserves existing KV journal/recent/profile compatibility;
  - keeps legacy no-tenant emitter compatibility where needed;
  - archives events to D1;
  - writes schema/tenant/archive/forwarding failures to durable DLQ;
  - logs retry attempts to D1;
  - forwards to `visibility-marketing` with four total attempts: first attempt plus 500ms, 2000ms, and 10000ms retry delays with jitter;
  - supports `TELEMETRY_RETRY_DELAYS_MS='0,0,0'` for deterministic tests.
- Existing KV DLQ paths are retained for short-window compatibility and existing operator runbooks.
- `/platform/dlq` and `/platform/dlq/replay` include telemetry DLQ records in the operator surface.
- `scripts/replay-telemetry-dlq.mjs` adds an operator CLI wrapper around the replay endpoint.

### Queue Readiness

- `src/workers/index-notification.mjs` includes a queue consumer that calls `ingestQueuedTelemetryMessage()`.
- Cloudflare Queue `visibility-telemetry-events` is provisioned in the target account.
- `config/wrangler.toml` enables the `TELEMETRY_EVENTS` producer and consumer binding.
- Deployment `0e9dfc6f-504e-4a8e-b0b1-0ecd4c1502c7` confirmed the Worker has both producer and consumer attachment for `visibility-telemetry-events`.
- Direct D1/KV ingestion remains the production fallback.

### Channel Parity

- `src/config/outbound-constants.mjs`, `src/platform/event-contracts.mjs`, and `src/outbound/outbound-tracking.mjs` now include analytics-side push and WhatsApp taxonomy.
- Reverse tracking recognizes push and WhatsApp sent/opened/read/replied/failed-style events and maps channel-specific failed events into rejection telemetry.
- Analytics-side contract coverage exists for `outbound.push_*` and `outbound.whatsapp_*` CoreEvents.
- True send-to-delivery-to-engagement parity still depends on `visibility-marketing` provider emitters and provider metadata.

### Telemetry Health and Autonomy Signals

- `src/platform/telemetry-health.mjs` builds tenant-scoped health over a configurable window.
- `GET /api/cockpit/:tenant/telemetry-health` returns:
  - event counts;
  - DLQ counts;
  - retry counts;
  - late-event counts;
  - schema violation counts;
  - drop, late, schema-violation, and lineage-completeness rates;
  - channel rollups;
  - lineage phase proof;
  - source-worker coverage proof;
  - confidence score;
  - recommended autonomy tier;
  - caveats.
- `src/api/user-cockpit-handler.mjs` includes telemetry health in loop-proof metadata and uses the telemetry confidence/autonomy gate to keep next moves human-owned when confidence is low.
- Loop-proof learning evidence remains based on actual dispatch/outcome state; telemetry measurement state is exposed separately in metadata so missing telemetry does not erase known pending-approval evidence.
- `src/contracts/factory.mjs` preserves `telemetryHealth` and loop-proof telemetry metadata through contract construction.
- `src/visualization/cockpit/components/adoption-loop-view.mjs` now renders visible telemetry confidence, autonomy tier, lineage completion, gate readiness, DLQ count, caveats, source-worker coverage, and event-flow phase proof inside the Adoption Loop cockpit view.

### Scheduled Quality Monitoring

- `src/platform/telemetry-quality-monitor.mjs` runs tenant-scoped telemetry health checks and stores the latest quality result in KV.
- `src/workers/scheduled-handler.mjs` runs telemetry DLQ replay and the telemetry quality monitor during scheduled execution.
- External alert delivery is now wired through a non-blocking webhook path configured by `TELEMETRY_QUALITY_ALERT_WEBHOOK_URL`, `TELEMETRY_ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_URL`, or the existing `SLACK_WEBHOOK_URL`. Optional `TELEMETRY_QUALITY_ALERT_SECRET` adds a bearer token and `TELEMETRY_QUALITY_ALERT_COOLDOWN_SECONDS` controls duplicate alert suppression.
- Current alert and quality state is stored in KV for operator inspection and cooldown continuity.

## Phase-by-Phase Evaluation

| Phase | Envisioned outcome | Current status | Notes |
| --- | --- | --- | --- |
| Phase 1 | Freeze CoreEvent v1 and lock lineage IDs | Mostly complete | Contract, required fields, UUIDs, source registry, timestamps, latency, schema version, event IDs, D1 archive, and strict route validation are implemented. Tenant validation exists with env/table lookups and fail-open behavior when no tenant tables are available. Live-system 100% coverage cannot be claimed until peer workers emit CoreEvent envelopes everywhere. |
| Phase 2 | Queue-backed ingestion and DLQ for all workers | Mostly complete | Durable D1 DLQ, retry audit, categorized drop reasons, replay endpoint/CLI, scheduled replay, KV compatibility, Cloudflare Queue provisioning, and active analytics producer/consumer bindings are implemented. Peer-worker direct queue producers remain optional future hardening. |
| Phase 3 | Close email -> push/WhatsApp telemetry parity gaps | Analytics-side complete, cross-worker partial | Analytics constants, contracts, event catalog, and reverse tracking include push and WhatsApp. Provider-level emitters and true end-to-end delivery/open/read tests require `visibility-marketing` and provider integrations. |
| Phase 4 | Telemetry quality dashboards and autonomy gates | Mostly complete in-repo | Telemetry health endpoint, confidence scoring, channel/source metrics, lineage completeness, cockpit loop-proof metadata, autonomy-gated next moves, visible cockpit confidence badge, and event-flow proof widget are implemented. Live proof still depends on peer-worker emission coverage. |
| Phase 5 | Stricter autonomy and schema evolution | Partially complete | CoreEvent schema policy exists in `docs/telemetry/CORE_EVENT_SCHEMA_POLICY.md`, schema v1 is enforced on strict ingress, autonomy tiers are computed in telemetry health, scheduled quality monitoring exists, and degraded telemetry can trigger external webhook alerts. Full Tier 3 autonomy and cross-worker schema-version rollout remain pending. |

## Acceptance Criteria Status

### Phase 1: Freeze Contract v1, Lock Lineage IDs

- Done: CoreEvent contract is locked and versioned in `src/contracts/analytics-data.mjs`.
- Done: Strict `/platform/events` ingress validates required fields and rejects invalid schemas.
- Done: `emitPlatformEvent()` normalizes CoreEvents, enforces strict mode when requested, archives valid events, and records invalid events into DLQ.
- Done: New strict events include `event_id`, `ingestion_timestamp`, and `latency_ms`.
- Done: D1 `events` table stores CoreEvent lineage fields.
- Partial: tenant validation checks configured tenants and known D1 tenant tables, but fail-opens when no tenant registry is available to preserve multi-tenant compatibility.
- Remaining: live-system 100% valid `correlation_id` and `tenant_id` coverage requires peer-worker rollout and production telemetry audit.
- Done: R2 event mirroring is available when `R2_ANALYTICS` is bound, while D1 remains the primary query layer and KV remains the compatibility layer.

### Phase 2: Queue-Backed Ingestion, DLQ for All Workers

- Done: D1 `dlq_events` table stores durable, queryable DLQ entries.
- Done: D1 `event_retries` table stores retry attempts and final outcomes.
- Done: Forwarding uses backoff delays of 500ms, 2000ms, and 10000ms with jitter.
- Done: DLQ list/replay operator endpoints are available.
- Done: `scripts/replay-telemetry-dlq.mjs` can retrieve/replay up to a requested limit through the admin endpoint.
- Done: Scheduled handler attempts durable telemetry DLQ replay.
- Done: telemetry health exposes drop, retry, and DLQ signals by tenant/channel.
- Done: Cloudflare Queue `visibility-telemetry-events` is provisioned and attached to `visibility-analytics` as producer and consumer.
- Done: `config/wrangler.toml` enables `TELEMETRY_EVENTS` with `max_batch_size = 20` and `max_batch_timeout = 5`.
- Partial: per-source direct queue producers such as `events-from-visibility-marketing`, `events-from-skrip`, and `events-from-matrikz` are not active; current production path remains peer worker -> analytics ingress/service binding -> analytics queue/D1/DLQ.

### Phase 3: Close Channel Parity Gaps

- Done: Push and WhatsApp event types are registered in the analytics-side event catalog and tracking sets.
- Done: Push and WhatsApp failed events map into rejection telemetry.
- Done: Channel inference recognizes push and WhatsApp event names.
- Done: Focused unit coverage validates outbound constants/tracking and CoreEvent contracts.
- Partial: analytics can receive and classify push/WhatsApp events, but provider-level emitters and provider metadata are outside this worker.
- Remaining: end-to-end send -> delivery -> open/read/reply tests require `visibility-marketing` push/WhatsApp integrations.
- Remaining: bounce/provider payload inspection needs provider-specific data from marketing emitters.

### Phase 4: Telemetry Quality Dashboards, Autonomy Gates

- Done: `/api/cockpit/:tenant/telemetry-health` returns valid telemetry-health payloads.
- Done: Confidence score, measurement state, lineage completeness, phase proof, source-worker proof, drop rate, late rate, schema-violation rate, retries, DLQ totals, and channel rollups are available.
- Done: Cockpit loop-proof metadata includes telemetry health, measurement state, autonomy tier, and caveats.
- Done: Low confidence keeps next moves human-owned rather than agent-owned.
- Done: Adoption Loop cockpit view renders telemetry confidence, event-flow phase proof, source-worker coverage, caveats, and gate readiness.
- Partial: the cockpit widget is now present; a deeper operator telemetry inspector for arbitrary tenants and historical drop-point drilldown is still future work.
- Remaining: live event flow from `matrikz` -> `visibility-analytics` -> `visibility-marketing` -> `skrip`/outcome must be proven with deployed peer-worker emitters.

### Phase 5: Stricter Agent Autonomy, Schema Versioning

- Done: CoreEvent schema/versioning policy is documented in `docs/telemetry/CORE_EVENT_SCHEMA_POLICY.md`.
- Done: Strict ingress requires `schema_version: 'v1'`; legacy schema version compatibility remains only in controlled normalization paths.
- Done: Telemetry health computes autonomy tiers: `observe_only`, `assist_only`, `approval_required`, and `closed_loop`.
- Done: Scheduled quality monitoring records degraded tenant state in KV.
- Done: Scheduled quality monitoring can deliver degraded-tenant alerts to an external webhook with cooldown protection.
- Partial: autonomy tiers are computed and surfaced, but full policy enforcement across all agent action surfaces is not complete.
- Done: the alert transport is webhook-based and can reuse existing Slack/SLO webhook variables; `SLACK_WEBHOOK_URL` is now configured on `visibility-analytics`.
- Remaining: Tier 3/closed-loop autonomy requires one live shared-correlation proof from `matrikz`, `skrip`, and `visibility-marketing`.
- Remaining: cross-worker schema-version headers must be adopted by all emitters before a v2 rollout can be planned.

## Validation Results

### Focused Telemetry Validation

- Passed before the full-suite run: 5 telemetry-related test files, 140 tests.
- Coverage included:
  - `tests/unit/event-contracts.test.mjs`
  - `tests/unit/platform-event-bus.test.mjs`
  - `tests/unit/outbound-tracking.test.mjs`
  - `tests/unit/outbound-constants.test.mjs`
  - `tests/unit/telemetry-health.test.mjs`
- Targeted ESLint previously reported 0 errors and 9 warnings in `src/workers/scheduled-handler.mjs`.

### Full Suite Run

- Initial command run: `npm test`.
- Result before targeted fixes: 431 passed test files, 2 failed test files; 8601 passed tests, 3 failed tests.
- The failures were not broad telemetry-store failures. They were:
  - two `/platform/events` coverage tests still sending pre-CoreEvent minimal payloads;
  - one cockpit loop-proof evidence-state assertion exposed by telemetry measurement fallback behavior.
- Fixes applied:
  - route coverage fixtures now send valid strict CoreEvent envelopes;
  - loop-proof learning evidence state is preserved independently from telemetry measurement metadata.
- Targeted rerun after fixes: `npm test -- tests/unit/index-notification-coverage.test.mjs tests/unit/user-cockpit-coverage.test.mjs` passed 2 files and 249 tests.
- Focused telemetry rerun after fixes: 5 files and 140 tests passed.
- Full-suite rerun after fixes: 432 test files and 8602 tests passed with no assertion failures. Vitest reported one pool worker startup timeout while trying to start `tests/unit/core.test.mjs`, causing process exit code 1.
- Follow-up direct rerun of `tests/unit/core.test.mjs` passed 1 file and 2 tests. The remaining full-suite caveat is therefore a Vitest worker-start infrastructure timeout, not an observed application assertion failure.

### Follow-up Slice Validation

- Latest focused command: `npx vitest run tests/unit/event-contracts.test.mjs tests/unit/platform-event-bus.test.mjs tests/unit/outbound-tracking.test.mjs tests/unit/outbound-constants.test.mjs tests/unit/telemetry-health.test.mjs tests/unit/telemetry-quality-monitor.test.mjs tests/unit/cockpit-html.test.mjs tests/unit/user-cockpit-coverage.test.mjs --reporter=dot`.
- Result: 8 test files passed, 315 tests passed.
- Coverage added/confirmed:
  - telemetry health now exposes lineage phase counts and source-worker proof;
  - telemetry quality monitor sends degraded-tenant webhook alerts and suppresses duplicate alerts during cooldown;
  - cockpit HTML renders telemetry confidence and event-flow proof in the Adoption Loop view;
  - existing event bus CoreEvent persistence/forwarding behavior remains green.

### Operational Closure Validation

- Cloudflare Queue provisioning: `visibility-telemetry-events` created on 2026-05-14 and verified with 1 producer and 1 consumer.
- Analytics deployment: `npm run deploy` succeeded after enabling queue bindings; deployed Worker `visibility-analytics`, Version ID `0e9dfc6f-504e-4a8e-b0b1-0ecd4c1502c7`.
- Queue binding proof: deploy output confirmed `env.TELEMETRY_EVENTS` bound to `visibility-telemetry-events`, and trigger output confirmed producer and consumer registration.
- Alert destination proof: `wrangler secret put SLACK_WEBHOOK_URL --config config/wrangler.toml` succeeded, and `wrangler secret list --config config/wrangler.toml` shows `SLACK_WEBHOOK_URL` present on `visibility-analytics`.
- Alert compatibility validation: `npm test -- tests/unit/telemetry-quality-monitor.test.mjs tests/unit/telemetry-health.test.mjs tests/unit/platform-event-bus.test.mjs` passed 3 files and 47 tests after adding Slack/SLO webhook fallback support.
- Latest focused analytics validation: `npx vitest run tests/unit/telemetry-quality-monitor.test.mjs tests/unit/telemetry-health.test.mjs tests/unit/platform-event-bus.test.mjs tests/unit/event-contracts.test.mjs tests/unit/cockpit-html.test.mjs --reporter=dot` passed 5 files and 145 tests.
- Full analytics validation: `npm test -- --reporter=dot` passed 434 files and 8608 tests.
- Cross-worker validation evidence:
  - `visibility-marketing`: deployed at `https://visibility-marketing.wetechfounders.workers.dev`, Version ID `fb4ce619-d5c1-45dc-8851-e94ef5d7d1ce`, cron `*/5 * * * *`; focused telemetry suite passed 8 files and 84 tests.
  - `skrip`: `npm run smoke:telemetry:remote` passed with `TELEMETRY_REMOTE_SMOKE_OK`.
  - `matrikz`: local growth-agent validation passed 29 files and 215 tests, typecheck completed cleanly, `growth-agent-production` deployed as Version ID `b22504a3-028b-4645-bd99-930f75fe19cb`, production D1 migrations report `No migrations to apply`, synthetic decision ingest accepted 2 events with 0 rejected and 0 DLQ entries, and decision health returned `overall_health=healthy`.

## Current Risks and Remaining Work

1. Cross-worker CoreEvent coverage can now be surfaced in telemetry health and cockpit event-flow proof. `visibility-marketing`, `skrip`, and `matrikz` all have current validation evidence; the remaining proof gate is a single shared-correlation run across all phases.
2. Continuous Matrikz production emission still needs a managed long-lived producer token if the real external emitter does not already have a rotated `matrikz_decision` credential. The production smoke used a temporary key and verified cleanup with `active_smoke_keys=0`.
3. Push/WhatsApp telemetry parity is ready on the analytics side and implemented in `visibility-marketing`, but ongoing provider-quality monitoring remains required.
4. The cockpit has first-class telemetry confidence and event-flow proof, but historical operator drilldown remains future work.
5. External alert transport is implemented, tested, and configured with `SLACK_WEBHOOK_URL`; a controlled degraded-tenant drill remains an optional ops validation.
6. Closed-loop autonomy should remain gated until lineage completeness proves real decision -> dispatch -> execution -> outcome coverage from all participating workers.

## Cross-Worker Dependency Summary

| Dependency | Needed from | Status |
| --- | --- | --- |
| Full CoreEvent envelopes | `visibility-marketing`, `skrip`, `matrikz` | Marketing deployed/validated; Skrip remote-smoke validated; Matrikz production ingest/health validated |
| Queue producers | all source workers | Analytics queue producer/consumer active; peer direct queue producers optional future hardening |
| Push/WhatsApp provider events | `visibility-marketing` | Analytics-side receiver ready; emitters pending |
| Decision/action lineage IDs | `matrikz`, `skrip` | Analytics-side fields ready; Matrikz decision ID proof live; shared decision -> execution trace still pending |
| Outcome events | `skrip`, `visibility-marketing` | Analytics-side lineage aggregator and cockpit proof ready; peer proof pending |
| Schema-version rollout | all workers | v1 enforced on strict ingress; future v2 process pending |

## Owner and Status

| Phase | Owner | Current status |
| --- | --- | --- |
| 1 | Platform Team (`visibility-analytics`) | Mostly complete |
| 2 | Platform Team + Ops | Mostly complete; queue provisioned and active on analytics |
| 3 | Platform Team + `visibility-marketing` Team | Analytics-side complete; provider emitters pending |
| 4 | Platform Team + Product Team | Backend and cockpit proof UI mostly complete; live peer proof pending |
| 5 | Platform Team + Agent Team | Policy/monitoring/alert transport partial; full autonomy pending cross-worker proof |

## Related Docs and Files

- [CoreEvent Schema Policy](CORE_EVENT_SCHEMA_POLICY.md)
- [Event Bus Implementation](../../src/platform/event-bus.mjs)
- [Telemetry Store](../../src/platform/telemetry-store.mjs)
- [Telemetry Health](../../src/platform/telemetry-health.mjs)
- [Telemetry Quality Monitor](../../src/platform/telemetry-quality-monitor.mjs)
- [Adoption Loop Cockpit View](../../src/visualization/cockpit/components/adoption-loop-view.mjs)
- [Outbound Tracking](../../src/outbound/outbound-tracking.mjs)
- [Telemetry D1 Migration](../../migrations/0029_telemetry_events.sql)
- [DLQ Replay CLI](../../scripts/replay-telemetry-dlq.mjs)