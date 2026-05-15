# Telemetry Implementation Roadmap — Master Index

## Purpose

This directory contains detailed, phase-wise as-is to-be documentation for each worker in the visibility-analytics platform. Purpose: **prevent implementation details from being forgotten or lost between strategy and code**.

Each worker roadmap includes:
- **Current State (As-Is)**: Exact code references, what telemetry exists, what's missing
- **Phase 1-5 Requirements**: Specific, actionable requirements for each phase
- **Acceptance Criteria**: Testable conditions to confirm phase completion
- **Dependencies**: What blocks this worker, what other workers depend on it
- **Owner & Timeline**: Who owns, estimated effort, current status

---

## Worker Roadmaps

| Worker | Role | Maturity | Phase | Status | Link |
|--------|------|----------|-------|--------|------|
| visibility-analytics | Event bus, aggregation spine, cockpit API | ⭐⭐⭐ Strong | 1-5 | Advanced; queue and Slack alert destination active | [WORKER_VISIBILITY_ANALYTICS_AS_IS_TO_BE.md](./WORKER_VISIBILITY_ANALYTICS_AS_IS_TO_BE.md) |
| visibility-marketing | Outbound dispatch, tracking events | ⭐⭐⭐ Strong | 1-5 | Deployed and validated for current channel stack | [WORKER_VISIBILITY_MARKETING_AS_IS_TO_BE.md](./WORKER_VISIBILITY_MARKETING_AS_IS_TO_BE.md) |
| skrip | Execution engine | ⭐⭐⭐ Strong | 1-5 | Remote telemetry smoke validated | [WORKER_SKRIP_AS_IS_TO_BE.md](./WORKER_SKRIP_AS_IS_TO_BE.md) |
| matrikz | Decision engine | ⭐⭐⭐ Medium | 1-5 | Production D1, ingest, and decision-health proof complete | [WORKER_MATRIKZ_AS_IS_TO_BE.md](./WORKER_MATRIKZ_AS_IS_TO_BE.md) |

Current closure board: [CROSS_WORKER_TELEMETRY_CLOSURE_TODOLIST_2026-05-14.md](./CROSS_WORKER_TELEMETRY_CLOSURE_TODOLIST_2026-05-14.md). The phase sequencing below is preserved as historical planning context; use the worker roadmap snapshots and closure board as the current source of truth.

---

## Phase Sequencing & Parallelization

### Sequence Overview

```
Phase 1 (Week 1-2): Foundation
  ├─ visibility-analytics Phase 1: Freeze contract v1, lock lineage IDs
  ├─ visibility-marketing Phase 1: Match schema, emit outbound events (parallel after analytics v1)
  ├─ skrip Phase 1: Event contract + ingestion API (parallel after analytics v1)
  └─ matrikz Phase 1: Event contract + ingestion API (parallel after analytics v1)

Phase 2 (Week 3-5): Reliability
  ├─ visibility-analytics Phase 2: Queue-backed ingestion, DLQ for all
  └─ visibility-marketing Phase 2: Push/WhatsApp emit capability (blocked by analytics Phase 2)

Phase 3 (Week 6-9): Channel Parity & Linkage
  ├─ visibility-analytics Phase 3: Close channel parity (needs marketing Phase 2)
  ├─ visibility-marketing Phase 3: Delivery confirmation, bounce handling
  ├─ skrip Phase 2: Execution state tracking (after analytics Phase 2)
  └─ matrikz Phase 2: Decision state tracking (after analytics Phase 2)

Phase 4 (Week 10-12): Quality Dashboards
  ├─ visibility-analytics Phase 4: Telemetry dashboards, autonomy gates
  ├─ visibility-marketing Phase 4: SLI dashboard
  ├─ skrip Phase 3: Decision-execution linkage + Phase 4 SLI (needs matrikz Phase 2)
  └─ matrikz Phase 3: Decision-execution-outcome linkage + Phase 4 SLI

Phase 5 (Week 13-14+): Autonomy & Versioning
  ├─ visibility-analytics Phase 5: Schema versioning, autonomy tiers
  ├─ visibility-marketing Phase 5: Schema versioning
  ├─ skrip Phase 5: Autonomy gates (needs analytics Phase 5, matrikz Phase 5)
  └─ matrikz Phase 5: Autonomy gates (needs analytics Phase 5, skrip Phase 5)
```

### Critical Path Analysis

**Fastest route to full autonomy (assuming parallel execution where possible):**

1. **Start**: visibility-analytics Phase 1 (1-2 weeks)
2. **Parallel**: visibility-marketing Phase 1, skrip Phase 1, matrikz Phase 1 (1 week each, can run together)
3. **Then**: visibility-analytics Phase 2 (2-3 weeks)
4. **Parallel**: visibility-marketing Phase 2, skrip Phase 2, matrikz Phase 2 (2-3 weeks each, can run together)
5. **Then**: visibility-analytics Phase 3, visibility-marketing Phase 3 (3-4 weeks each)
6. **Parallel**: skrip Phase 3, matrikz Phase 3 (2-3 weeks each, can run together)
7. **Parallel**: All Phase 4 (1-2 weeks each)
8. **Parallel**: All Phase 5 (1-2 weeks each + ongoing)

**Total estimated time**: 15-20 weeks (assuming aggressive parallelization)

---

## Dependency Matrix

### Phase 1 Dependencies
```
visibility-analytics Phase 1
  ↓
visibility-marketing Phase 1 ← (cannot start until analytics v1)
skrip Phase 1 ← (cannot start until analytics v1)
matrikz Phase 1 ← (cannot start until analytics v1)
```

### Phase 2 Dependencies
```
visibility-analytics Phase 2
  ↓ (DLQ and queues ready)
visibility-marketing Phase 2 ← (requires analytics Phase 2 for DLQ)
skrip Phase 2 ← (requires analytics Phase 2 + Phase 1 to run)
matrikz Phase 2 ← (requires analytics Phase 2 + Phase 1 to run)
```

### Phase 3 Dependencies
```
visibility-analytics Phase 3
  ↑ (needs marketing Phase 2 for push/WhatsApp emit)
visibility-marketing Phase 2 → visibility-analytics Phase 3 → visibility-marketing Phase 3
  ↓                                                               ↓
skrip Phase 2 ─────────────────────────────────── skrip Phase 3 (needs matrikz Phase 2)
                                                    ↓
matrikz Phase 2 ─────────────────────────────────── matrikz Phase 3 (needs skrip Phase 2)
```

### Phase 4 Dependencies
```
visibility-analytics Phase 4 ← (needs all Phase 3)
                   ↓
visibility-marketing Phase 4 ← (needs Phase 3)
skrip Phase 4 ← (needs Phase 3)
matrikz Phase 4 ← (needs Phase 3)
```

### Phase 5 Dependencies
```
visibility-analytics Phase 5 ← (needs Phase 4)
                   ↓
visibility-marketing Phase 5 ← (needs Phase 4)
skrip Phase 5 ← (needs Phase 4 + matrikz Phase 4)
matrikz Phase 5 ← (needs Phase 4 + skrip Phase 4)
```

---

## Parallel Execution Opportunities

### Can Run Immediately After Phase 1 Completes
- visibility-marketing Phase 1
- skrip Phase 1
- matrikz Phase 1
- **→ Reduces Phase 1→2 delay from 3 weeks to 1 week**

### Can Run Immediately After Phase 2 Completes
- visibility-marketing Phase 2 (push/WhatsApp)
- skrip Phase 2 (execution state tracking)
- matrikz Phase 2 (decision state tracking)
- **→ Reduces Phase 2→3 delay from 2 weeks to 1 week**

### Can Run Immediately After Phase 3 Completes
- skrip Phase 3 and matrikz Phase 3 **in parallel** (each needs the other's Phase 2, not Phase 3)
- **→ Can overlap skrip/matrikz Phase 3 work**

### Can Run Immediately After Phase 4 Completes
- All Phase 5 work
- **→ Can parallelize all Phase 5 autonomy gates**

---

## Quality Gates & Validation

### After Each Phase: Verify

#### Phase 1 Validation
- [ ] All workers have immutable event contracts
- [ ] All workers have uniquely identifiable events (event_id, correlation_id)
- [ ] Timestamp lineage present (event timestamp + ingestion timestamp)
- [ ] Zero events missing required fields

#### Phase 2 Validation
- [ ] All workers can emit to Cloudflare Queues
- [ ] All failures end up in D1 DLQ table (not KV)
- [ ] DLQ queryable by date, tenant_id, source_worker
- [ ] Retry policy tested under load (exponential backoff working)
- [ ] Zero silent failures

#### Phase 3 Validation
- [ ] Push events flowing end-to-end (dispatch → webhook → analytics)
- [ ] WhatsApp events flowing end-to-end (dispatch → webhook → analytics)
- [ ] Email, push, WhatsApp have matching event taxonomy
- [ ] Bounce types categorized correctly
- [ ] Zero events dropped due to channel mismatch

#### Phase 4 Validation
- [ ] SLI endpoints return metrics in <500ms
- [ ] Dashboard displays all four workers' health simultaneously
- [x] Alerting configured and tested for analytics transport; controlled ops drill remains optional
- [ ] Autonomy gate logic validated (recommendations blocked below confidence threshold)
- [ ] Teams can trace why a metric is "measured" vs "inferred"

#### Phase 5 Validation
- [ ] Schema version headers required on all new events
- [ ] Autonomy Tier 0-3 gates enforced
- [ ] Graceful degradation tested (health decline → tier downgrade)
- [ ] Learning feedback loops working (outcomes fed back to decision/execution engines)
- [ ] Continuous health monitoring alerting predictively

---

## Shared Telemetry Contract

All events must include:

```json
{
  "correlation_id": "UUID",           // Tracks decision → execution → engagement chain
  "tenant_id": "string",              // Tenant scoping
  "source_worker": "string",          // One of: visibility-analytics, visibility-marketing, skrip, matrikz
  "timestamp": "ISO8601",             // When event actually occurred
  "ingestion_timestamp": "ISO8601",   // When event-bus received it (added by event-bus)
  "event_id": "UUID",                 // Unique per event (for idempotency, DLQ replay)
  "event_type": "string",             // Type-specific (e.g., EMAIL_SENT, EXECUTION_STARTED, DECISION_GENERATED)
  "schema_version": "string",         // e.g., "v1", "v2" (for future evolution)
  
  // Optional event-specific fields (depend on event_type):
  "decision_id": "UUID",              // From matrikz, flows through skrip to visibility-marketing
  "execution_id": "UUID",             // From skrip
  "prospect_id": "string",            // Who this event is about
  "channel": "string",                // email, push, whatsapp, or multi
  "message_id": "UUID",               // From visibility-marketing, links events to actual sends
  "action_id": "UUID",                // Recommendation/action being tracked
  "outcome_id": "UUID",               // Final outcome (engagement, bounce, etc.)
  
  // Metadata
  "payload": {                        // Event-specific payload
    "recommendation": "string",       // matrikz: what was recommended
    "confidence_score": "number",     // matrikz: confidence 0-100
    "email": "string",                // visibility-marketing/skrip: prospect email
    "phone": "string",                // visibility-marketing/skrip: WhatsApp phone
    "device_token": "string",         // visibility-marketing/skrip: push device token
    "error_code": "string",           // If event_type indicates failure
    "error_message": "string"         // Detailed error
  }
}
```

### Storage Model
- **Raw events**: R2 (s3-compatible), partitioned by date/tenant_id
- **Aggregates**: D1 (relational), tables: events, decisions, executions, outcomes, dlq_events, event_retries, api_keys
- **Cache**: KV (fast lookup for recent events, DLQ <24h window)
- **TTL**: 90 days in D1/R2 (archive to cold storage or delete per retention policy)

---

## Implementation Checklist

### Before Phase 1 Starts
- [ ] Schedule kickoff with matrikz team (separate worker, needs coordination)
- [ ] Schedule kickoff with skrip team (separate worker, needs coordination)
- [ ] Decide: event-bus forwarding via service binding OR public API endpoints?
- [ ] Set up D1 migration script for new tables (events, decisions, executions, dlq_events)
- [ ] Reserve Cloudflare Queue names: events-from-*, event-aggregation
- [ ] Create API key table in D1, generate test keys for each worker

### During Phase 1
- [ ] Lock schema contracts, version as "v1"
- [ ] Implement event validation (required fields check)
- [ ] Implement tenant-scoped validation
- [ ] Test: end-to-end event flow from each worker to visibility-analytics

### Before Phase 2
- [ ] Test: how many events can we queue per minute? What's the saturation point?
- [ ] Set up monitoring: queue depth, DLQ entries, error rates
- [ ] Load-test retry logic under various failure scenarios

### Before Phase 3
- [ ] Coordinate with visibility-marketing team on push/WhatsApp provider SDKs
- [ ] Set up Firebase, Meta WhatsApp, or Twilio credentials
- [ ] Create webhook endpoints for each provider (SES, FCM, WhatsApp, etc.)
- [ ] Test: webhook signature validation and replay

### Before Phase 4
- [ ] Design SLI dashboard (what goes on it? which metrics matter most?)
- [x] Set up Slack integration for alerts on `visibility-analytics`
- [ ] Define alert thresholds with ops team
- [ ] Load-test dashboard queries (can we handle cockpit hitting SLI endpoint at scale?)

### Before Phase 5
- [ ] Define autonomy tier requirements with matrikz + skrip teams
- [ ] Set up approval workflow (who approves Tier 2 actions? SLA?)
- [ ] Design gradual rollout plan (start all workers at Tier 1, graduate by proof)
- [ ] Plan schema v1 → v2 migration path (backward compatibility window?)

---

## Known Limitations & Caveats

1. **skrip and matrikz are separate workers** (not in this repo)
   - Phase 1 requires coordination with those teams
   - They must implement event emission to visibility-analytics
   - This roadmap assumes they'll use the defined contracts

2. **Early phases assume email is operational**
   - Push and WhatsApp support (Phase 2-3) depends on provider SDK integration
   - May require OAuth setup for Firebase, Meta, etc.
   - Budget extra time if provider credentials unavailable

3. **Learning feedback loops (Phase 3+) are deferred**
   - matrikz and skrip must consume outcomes to improve
   - This roadmap defines data contracts, not the learning algorithms
   - Those teams own outcome consumption and model retraining

4. **Autonomy gates are organization-wide**
   - Phase 5 affects matrikz, skrip, and growth engine
   - Requires alignment across multiple teams on tier requirements
   - May need stakeholder review before Tier 3 is enabled

---

## Success Criteria — Overall Program

**Phase 1 Complete** ✅
- [ ] All workers emit events to visibility-analytics with immutable contracts
- [ ] Correlation IDs flow through entire pipeline
- [ ] 100% of events include required fields

**Phase 2 Complete** ✅
- [ ] Event queue handling all traffic without loss
- [ ] DLQ queryable for debugging and replay
- [ ] Retry policies working (exponential backoff)

**Phase 3 Complete** ✅
- [ ] Push and WhatsApp channels on parity with email in telemetry
- [ ] Bounce handling complete for all channels
- [ ] No channel-specific gaps in measurement

**Phase 4 Complete** ✅
- [ ] SLI dashboards show health of all workers simultaneously
- [ ] Autonomy gates evaluating each worker's readiness
- [ ] Teams understand why metrics are "measured" vs "inferred"

**Phase 5 Complete** ✅
- [ ] Schema versioning in place for future evolution
- [ ] Autonomy Tier 3 achieved for email (email worker fully autonomous)
- [ ] Graceful degradation working (health decline → autonomy tier downgrade)
- [ ] Learning loops operational (outcomes feeding back to decision/execution engines)
- [ ] **Organization-wide**: Push/WhatsApp autonomy eligible for Tier 2-3 based on SLI compliance

---

## Related Documentation

- [Amplification Operating Model & Distribution Doctrine](../strategy/12_AMPLIFICATION_OPERATING_MODEL_AND_DISTRIBUTION_DOCTRINE.md) — Strategy layer, measured/inferred/missing taxonomy
- [Event Bus Implementation](../../src/platform/event-bus.mjs) — Core event forwarding logic
- [Outbound Tracking](../../src/outbound/outbound-tracking.mjs) — Inbound tracking event validation
- [skrip Architecture TODO](../../KLAROS_CLOSED_LOOP_OPERATING_SYSTEM_TODO_2026-05-11.md) — skrip team's integration roadmap
- [matrikz Architecture TODO](../../KLAROS_CLOSED_LOOP_OPERATING_SYSTEM_TODO_2026-05-11.md) — matrikz team's integration roadmap

---

## Next Steps (Immediate Actions)

1. **Schedule worker team kickoffs** (matrikz, skrip)
   - Share worker-specific roadmaps (WORKER_*_AS_IS_TO_BE.md files)
   - Align on event schema and API contract
   - Discuss: service binding vs public API endpoints

2. **visibility-analytics Phase 1**
   - Lock schema contracts in src/contracts/analytics-data.mjs
   - Implement event validation
   - Test end-to-end with visibility-marketing first

3. **visibility-marketing Phase 1**
   - Start emitting events via event-bus
   - Test: are events flowing to D1/R2 correctly?

4. **Set up monitoring**
   - Hook D1 into Slack for alerts
   - Build basic SLI dashboard for Phase 1 metrics

---

**Document Version**: 1.0  
**Last Updated**: 2026-05-14  
**Status**: Active — In Planning for Phase 1  
**Owner**: Platform Team  
**Next Review**: After Phase 1 Kickoff
