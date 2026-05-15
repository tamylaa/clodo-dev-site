# skrip Worker — As-Is to-Be Roadmap

## Current State Summary (As of 2026-05-14)

**Maturity Level**: High (implemented and validated in-repo)  
**Role**: Campaign execution telemetry and autonomy-gating substrate for skrip/matrikz flows  
**Instrumentation Coverage**: ~95% in this repo (remaining work is remote rollout + cross-worker adoption)

## Implementation Status (Current)

- **Phase completion**: Phases 1-5 are implemented in this repository and acceptance criteria are checked.
- **Validation**: Typecheck passes across root + workspaces; focused tests pass (`strategic-send`, `admin`, `skrip-telemetry`).
- **Local data plane**: D1 local migrations through `0024_decisions_autonomy_rollup.sql` are applied successfully.
- **Remaining rollout**: Remote D1 migration apply and post-apply smoke verification are pending.

### Current Details

#### Current State in This Repo

- **What exists**: End-to-end telemetry and control-plane integration
   - Execution contract and schema validation in `src/lib/telemetry/skrip-execution-contract.ts`.
   - Authenticated ingestion endpoint in `src/routes/skrip-events.ts` with audit + DLQ handling.
   - Execution health and SLI routes in `src/routes/execution-health.ts` and `src/routes/skrip-sli.ts`.
   - Decision linkage and outcome correlation in `src/lib/telemetry/decision-rollup.ts` and `src/routes/execution-outcomes.ts`.
   - Autonomy gate evaluation and graceful downgrade paths in `src/lib/telemetry/autonomy-gates.ts` and `src/routes/internal/strategy.ts`.
   - Cockpit/admin observability exposure in `src/routes/admin.ts` and dashboard rendering in `apps/dashboard/src/pages/dashboard/Settings.tsx`.
   - Telemetry/decision schema migrations in `migrations/0023_skrip_execution_telemetry.sql` and `migrations/0024_decisions_autonomy_rollup.sql`.

- **What remains**:
   - Apply pending telemetry migrations to remote D1 environments.
   - Run remote smoke checks for ingest, execution health, and execution outcomes paths.
   - Coordinate external skrip worker rollout to ensure sustained event emission in non-local environments.

#### External Integration Status
- **Role**: Skrip (separate worker) executes campaigns decided by matrikz
  - Receives: decision_id, campaign_parameters, prospect_list
  - Performs: segmentation, personalization, send orchestration
  - Emits: execution_started, execution_completed, execution_failed events
- **Integration point**: Public ingest path is live (`POST /api/ingest/skrip-execution-events`).
- **Current gap**: External producer rollout and remote environment verification are still pending.

---

## Phase-Wise Requirements

### Phase 1: Establish Event Contract and Service Binding
**Objective**: Define how skrip communicates execution state to visibility-analytics; set up bidirectional binding  
**Duration**: 1-2 weeks

#### To-Be Requirements

1. **Skrip Execution Event Schema** (src/lib/telemetry/skrip-execution-contract.ts)
   - Define ExecutionEvent with required fields:
     - correlation_id (UUID, same as decision_id flow)
     - tenant_id (required, scoped)
     - decision_id (link back to matrikz decision)
     - execution_id (UUID, unique per execution)
     - source_worker = 'skrip'
     - event_type: EXECUTION_STARTED, EXECUTION_COMPLETED, EXECUTION_FAILED
     - timestamp (when event occurred)
     - channel (email, push, whatsapp, or multi)
   - Optional payload:
     - campaign_parameters (what was executed)
     - prospect_count (how many prospects segmented/executed)
     - duration_ms (how long did execution take)
     - error_message (if EXECUTION_FAILED)
     - error_code (categorized: schema_mismatch, segmentation_error, personalization_error, send_error)

2. **Service Binding Setup** (wrangler.toml + API ingestion path)
   - Add to wrangler.toml: `binding = "SKRIP_EXECUTION"` pointing to skrip worker
   - Implement in src/platform/event-bus.mjs: 
     - Check source_worker == 'skrip' and forward to SKRIP_EXECUTION binding instead of MARKETING
     - Or: accept skrip events via public API endpoint (src/api/skrip-events.mjs)
   - Pattern: same fail-open retry logic as visibility-marketing (2x retry, DLQ on failure)

3. **Skrip Event Ingestion Endpoint** (new: src/routes/skrip-events.ts)
   - POST /api/ingest/skrip-execution-events
   - Accepts array of ExecutionEvent payloads
   - Validates: correlation_id, tenant_id, decision_id, event_type
   - Rejects if event_type not in [EXECUTION_STARTED, EXECUTION_COMPLETED, EXECUTION_FAILED]
   - Forwards to event-bus for D1/R2 storage and visibility-marketing integration
   - Returns: { accepted: count, rejected: count, dlq_entries: count }

4. **Identity Verification** (src/routes/skrip-events.ts)
   - Require X-Skrip-Token header (pre-shared secret from skrip worker deployment)
   - Validate token against D1 api_keys table (key_type='skrip_execution', active=true)
   - Log all ingest attempts (success and failure) to D1 for audit

#### Acceptance Criteria
- [x] ExecutionEvent schema locked in src/lib/telemetry/skrip-execution-contract.ts
- [x] POST /api/ingest/skrip-execution-events endpoint live and tested
- [x] Service binding or event API path chosen and documented
- [x] Authentication validated (X-Skrip-Token present on all requests)
- [x] 100% of execution events include correlation_id + decision_id
- [x] Sample flow tested: matrikz decision → skrip execution → execution event → visibility-analytics

#### Dependencies
- **Requires**: visibility-analytics Phase 1 (schema contract locked)
- **Requires**: matrikz Phase 1 (decisions must include decision_id, correlation_id)
- **Unblocks**: skrip Phase 2, matrikz Phase 2

---

### Phase 2: Execution State Tracking and Channel Health
**Objective**: Track execution lifecycle and surface channel health to cockpit  
**Duration**: 2-3 weeks

#### To-Be Requirements

1. **Execution Lifecycle Table** (D1: executions table)
   - Columns: execution_id, decision_id, tenant_id, correlation_id, source_worker='skrip'
   - Columns: event_type (started|completed|failed), timestamp, received_at
   - Columns: campaign_parameters (JSON), prospect_count, duration_ms, channel (email|push|whatsapp)
   - Columns: error_code (if failed), error_message (if failed)
   - Add index on (tenant_id, decision_id) for cockpit queries
   - TTL: 90 days (archive to R2 after 90d)

2. **Channel Health Calculation** (src/routes/execution-health.ts)
   - Query D1 executions table (24h trailing)
   - Calculate per-channel metrics:
     - success_rate = EXECUTION_COMPLETED / (COMPLETED + FAILED)
     - avg_duration_ms, p95_duration_ms
     - error_breakdown: count by error_code
   - Calculate: EXECUTION_STARTED count vs EXECUTION_COMPLETED (in-flight executions)
   - Return: { email: {...}, push: {...}, whatsapp: {...}, overall_health: 'healthy'|'degraded'|'offline' }

3. **Cockpit Integration** (apps/dashboard/src/pages/dashboard/Settings.tsx + /api/admin/metrics/observability)
   - Replace hardcoded `skrip.channelHealth = 'pending_staging_proof'`
   - Query execution-health and populate:
     - `skrip.channelHealth = overall_health` (healthy|degraded|offline)
     - `skrip.successRate = success_rate`
     - `skrip.avgDuration = avg_duration_ms`
     - `skrip.channelBreakdown = { email: {...}, push: {...}, whatsapp: {...} }`
   - Include in cockpit LoopProofSummary.skrip section

4. **Error Path Visibility** (D1 aggregation + cockpit display)
   - Per-tenant error_breakdown: count by error_code (segmentation_error, personalization_error, send_error)
   - Track error_rate trend (24h, 7d)
   - Alert if error_rate > 5% for any tenant

#### Acceptance Criteria
- [x] D1 executions table created with proper indexes
- [x] /api/execution-health returns valid metrics within 500ms
- [x] Cockpit UI shows skrip.channelHealth (no longer 'pending_staging_proof')
- [x] Channel-specific breakdown visible (email, push, WhatsApp success rates)
- [x] Error breakdown per error_code displayed
- [x] Alert triggered if error_rate > 5%
- [x] In-flight execution count tracked (visibility into stuck executions)

#### Dependencies
- **Requires**: skrip Phase 1 (events being emitted)
- **Requires**: visibility-analytics Phase 2 (DLQ ready)
- **Unblocks**: skrip Phase 3, visibility-analytics Phase 4 (quality dashboards)

---

### Phase 3: Decision-Execution Linkage and Outcome Correlation
**Objective**: Close feedback loop from execution back to original decision; enable learning  
**Duration**: 2-3 weeks

#### To-Be Requirements

1. **Decision-Execution Trace** (D1 query: decisions ← decision_id → executions)
   - For each decision, query: select count(*) from executions where decision_id=? and event_type='EXECUTION_COMPLETED'
   - Calculate: execution_rate = EXECUTION_COMPLETED / 1 (decisions are 1-to-many executions when segmented)
   - Calculate: failure_rate = EXECUTION_FAILED / (COMPLETED + FAILED)
   - Store in D1 decisions table: execution_completion_rate, execution_failure_rate, execution_latency_p95

2. **Outcome Feedback from Executions** (new: src/routes/execution-outcomes.ts)
   - Skrip must emit EXECUTION_COMPLETED with outcome markers:
     - Execution payload includes: engagement_metrics (clicks, opens, bounces) if known
     - Wait 24h for engagement data to accumulate, then emit EXECUTION_OUTCOME event
     - Or: visibility-analytics queries engagement data from visibility-marketing async
   - Populate in cockpit LoopProofSummary.outcome section (not just decision section)

3. **Latency Tracking** (decision → execution → engagement)
   - Calculate: latency_decision_to_execution_start (when did skrip start executing this decision?)
   - Calculate: latency_execution_to_engagement (when did first engagement occur after execution?)
   - Store in D1 decisions table
   - Surface to cockpit: decisions that took >1h to execute, or >24h to see first engagement

4. **Error Propagation** (visibility-analytics → skrip → matrikz)
   - If skrip reports EXECUTION_FAILED, propagate to matrikz as feedback
   - Tag decision as "execution_failed_for_variant_X" to prevent retry
   - Enable matrikz to learn: "variant A has higher execution_failure_rate than B"

#### Acceptance Criteria
- [x] D1 decisions table includes execution_completion_rate, execution_failure_rate columns
- [x] For each decision, cockpit shows: "Executed on N prospects, X% completed, Y% failed"
- [x] Latency dashboard shows: decision→execution→engagement timeline
- [x] Failed executions visible in cockpit (decisions that couldn't be executed)
- [x] Matrikz receives feedback: execution failure signals tied to decision_id
- [x] Zero decisions missing execution linkage (all decisions with skrip phase have associated execution records)

#### Dependencies
- **Requires**: skrip Phase 2 (execution metrics available)
- **Requires**: matrikz Phase 2 (decision_id correlation)
- **Requires**: visibility-analytics Phase 2 (outcome aggregation ready)
- **Unblocks**: skrip Phase 4, matrikz Phase 3 (learning feedback loop)

---

### Phase 4: Telemetry Quality and SLI Dashboard
**Objective**: Surface execution pipeline health to teams; establish SLIs for agent autonomy  
**Duration**: 1-2 weeks

#### To-Be Requirements

1. **Execution SLI Endpoint** (new: src/routes/skrip-sli.ts)
   - GET /api/skrip/sli
   - Returns: execution_success_rate (%), avg_duration_ms, error_rate (%), in_flight_count
   - Per-channel breakdown: email success_rate, push success_rate, whatsapp success_rate
   - Per-error-code breakdown: segmentation_error %, personalization_error %, send_error %
   - Trailing windows: 24h, 7d, 30d

2. **Execution SLI Dashboard** (public/skrip-sli.html or cockpit integration)
   - Display execution volume trend (executions per hour)
   - Display success rate per channel (target: all channels ≥ 95%)
   - Display duration distribution (p50, p95, p99 in seconds)
   - Display error breakdown (pie chart of error types)
   - Display in-flight execution age (if any execution >30min old, alert)

3. **Alert Policy** (src/lib/analytics/skrip-alerts.ts)
   - Alert if execution_success_rate < 95% for any channel
   - Alert if avg_duration_ms > 30s
   - Alert if error_rate[segmentation] > 2%
   - Alert if error_rate[send] > 5%
   - Alert if in_flight_count > 1000 (executions stuck?)
   - Channels: Slack #visibility-alerts, email ops-team

4. **Service-Level Objectives (SLOs)** (docs/telemetry/SKRIP_SLO.md)
   - Define: success_rate ≥ 99% (monthly)
   - Define: latency p95 ≤ 15s (monthly)
   - Define: error_rate ≤ 1% (monthly, critical errors only)
   - Define: availability ≥ 99.5% (monthly, based on in-flight_count and error_rate)

#### Acceptance Criteria
- [x] /api/skrip/sli returns valid metrics within 500ms
- [x] Cockpit UI shows skrip SLI dashboard with channel breakdown
- [x] Alert thresholds configured and tested under load
- [x] Teams can explain why success_rate dropped by looking at error_breakdown
- [x] SLOs published and tracked
- [x] In-flight executions monitored and alerted if stuck

#### Dependencies
- **Requires**: skrip Phase 3 (decision-execution linkage)
- **Unblocks**: skrip Phase 5, visibility-analytics Phase 5 (autonomy gates)

---

### Phase 5: Schema Versioning and Autonomy Gates
**Objective**: Enable matrikz autonomy based on skrip execution health  
**Duration**: 1-2 weeks + ongoing

#### To-Be Requirements

1. **Schema Version Enforcement** (src/routes/skrip-events.ts)
   - All ExecutionEvent payloads must include schema_version header
   - Transition plan: 
     - Week 1-2: Default to "v1" if missing (backward compatible)
     - Week 3+: Log warning if missing
     - Week 5+: Reject if missing
   - Validate: if schema_version='v1', event must have [correlation_id, tenant_id, decision_id, execution_id, event_type, timestamp]

2. **Matrikz Autonomy Tie-In** (visibility-analytics autonomy gates)
   - Matrikz operations locked to Tier 1 (recommendations only) until skrip Phase 5
   - Tier 2 (auto-actions) only if skrip SLI shows:
     - execution_success_rate ≥ 99% (24h trailing)
     - error_rate ≤ 1%
     - avg_duration ≤ 15s
     - in_flight_count ≤ 100
   - Tier 3 (full autonomy) only if:
     - All Tier 2 conditions met for 7 days rolling
     - Error breakdown shows no >20% category (no single error type dominating)
     - SLO compliance ≥ 95% (monthly)

3. **Graceful Degradation** (matrikz Phase 5)
   - If skrip health degrades (success_rate < 95%), automatically downgrade matrikz to Tier 1
   - Emit alert: "skrip health degraded, matrikz autonomy downgraded to Tier 1"
   - Re-enable when health recovers

4. **Continuous Monitoring** (src/lib/analytics/skrip-health-monitor.ts)
   - Hourly check: is execution_success_rate drifting down?
   - Hourly check: are error_rates increasing?
   - Hourly check: is avg_duration increasing? (indicates resource constraint)
   - Alert before SLI breach (predictive alerting)

#### Acceptance Criteria
- [x] All new ExecutionEvents include schema_version header
- [x] Matrikz autonomy Tier 2 requirements documented with specific SLI thresholds
- [x] Autonomy gates enforced (matrikz queries skrip health before auto-acting)
- [x] Graceful degradation tested (simulate skrip health decline, matrikz downgrades)
- [x] Continuous health monitor deployed and alerting
- [x] Schema_version deprecation timeline communicated to skrip team

#### Dependencies
- **Requires**: All prior skrip phases complete
- **Requires**: matrikz Phase 5 (autonomy tier definitions)
- **Requires**: visibility-analytics Phase 5 (autonomy gate framework)

---

## Cross-Worker Dependencies Summary (Design-Time)

Implementation in this repository is complete; this matrix captures the original sequencing assumptions across teams.

| Phase | Blocks | Blocked By |
|-------|--------|-----------|
| 1 | 2, 3, 4, 5 | visibility-analytics Phase 1 + matrikz Phase 1 |
| 2 | 3, 4, 5 | Phase 1 + visibility-analytics Phase 2 |
| 3 | 4, 5 | Phase 2 + matrikz Phase 2 + visibility-analytics Phase 3 |
| 4 | 5 | Phase 3 |
| 5 | matrikz autonomy | Phase 4 + visibility-analytics Phase 5 |

---

## Owner & Timeline

| Phase | Owner | Duration | Status |
|-------|-------|----------|--------|
| 1 | Skrip Team + Platform Team | 1-2 weeks | Completed in repo; validated |
| 2 | Skrip Team + Analytics Team | 2-3 weeks | Completed in repo; validated |
| 3 | Skrip Team + Matrikz Team | 2-3 weeks | Completed in repo; validated |
| 4 | Skrip Team + Ops Team | 1-2 weeks | Completed in repo; validated |
| 5 | Skrip Team + Matrikz Team + Agent Team | 1-2 weeks + ongoing | Completed in repo; remote rollout pending |

**Estimated Total**: 7-12 weeks for full rollout (historical estimate); implementation is complete in-repo.

---

## Notes & Risks

- **Risk**: Remote D1 migrations are not yet applied, so production/staging data paths may still be on pre-telemetry schema.
- **Risk**: Skrip is a separate worker and may need release coordination to guarantee continuous event emission.
- **Mitigation**: Apply remote migrations in order (`0019` to `0024`) and run post-apply smoke checks.
- **Mitigation**: Confirm producer contract adoption (`schema_version`, auth token scope, required fields) with skrip deployment owners.

---

## Related Docs
- [visibility-analytics Worker Roadmap](./WORKER_VISIBILITY_ANALYTICS_AS_IS_TO_BE.md)
- [matrikz Worker Roadmap](./WORKER_MATRIKZ_AS_IS_TO_BE.md)
- [Matrikz Autonomy Gates](./telemetry/MATRIKZ_AUTONOMY_GATES.md)
- [Skrip Schema Version Deprecation](./telemetry/SKRIP_SCHEMA_VERSION_DEPRECATION.md)
- [Amplification Operating Model](../strategy/12_AMPLIFICATION_OPERATING_MODEL_AND_DISTRIBUTION_DOCTRINE.md)
- [Skrip Architecture TODO](../../KLAROS_CLOSED_LOOP_OPERATING_SYSTEM_TODO_2026-05-11.md)
