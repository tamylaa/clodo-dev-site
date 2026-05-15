# Adoption Metrics Payload Spec (2026-05-12)

## Goal

Define a stable payload for pilot reporting that combines human steering behavior and agent learning evidence without adding cockpit clutter.

## Endpoint Contract (proposed)

- Route: GET /my/outbound/control-usage?days=7
- Auth: required (session user)
- Tenant scope: enforced by site_id from tenant/session context

## Dashboard Payload v1

```json
{
  "schema_version": "adoption-metrics.v1",
  "generated_at": "2026-05-12T11:15:00Z",
  "window_days": 7,
  "tenant_id": "clodo.dev",
  "human_steering": {
    "total_events": 42,
    "by_control": [
      {
        "control": "override",
        "total": 12,
        "statuses": {
          "triggered": 10,
          "saved": 2
        },
        "last_at": "2026-05-12T10:05:00Z"
      }
    ],
    "override_rate": 0.29,
    "irrelevant_suppression_rate": 0.12,
    "escalation_rate": 0.08
  },
  "agent_learning": {
    "context_additions": 9,
    "negative_labels": 5,
    "manual_overrides": 12,
    "learning_signal_density": 0.62
  },
  "quality": {
    "tenant_scoped": true,
    "contract_source": "canonical-matrikz",
    "evidence_state": "ready"
  }
}
```

## Field Definitions

- schema_version: payload version for dashboards and report jobs
- generated_at: UTC generation timestamp
- window_days: reporting window (1..90)
- tenant_id: tenant/site identity used for isolation

Human steering metrics:
- total_events: total control events in window
- by_control: grouped control usage with status breakdown
- override_rate: override events divided by total decision actions
- irrelevant_suppression_rate: mark_irrelevant events divided by recommendation review volume
- escalation_rate: escalations divided by total reviewed actions

Agent learning metrics:
- context_additions: add_context events
- negative_labels: mark_irrelevant events
- manual_overrides: override events
- learning_signal_density: (context_additions + negative_labels + manual_overrides) / total_events

Quality block:
- tenant_scoped: true when all rows filtered by site_id
- contract_source: canonical contract source identity
- evidence_state: readiness marker for downstream reporting

## Implementation Mapping (current)

- GET /my/outbound/control-usage returns:
  - window_days
  - total_events
  - by_control[]
- Additional computed rates can be added in a thin aggregation layer (API or scheduled job) using by_control totals.

## Pilot Readout Cards

- Human Steering Volume: total_events
- Override Rate: override_rate
- Irrelevant Suppression Rate: irrelevant_suppression_rate
- Escalation Rate: escalation_rate
- Learning Signal Density: learning_signal_density
- Last Human Steering Activity: max(by_control.last_at)

## Journey Metrics v1 (Dual-I overlay)

Purpose: pair machine-operational health with customer-journey movement.

- stage_progression_rate:
  - Definition: share of active subjects that advanced at least one journey stage inside the window.
  - Formula: subjects_with_stage_advance / active_subjects
  - Stage map (v1): inform -> interact -> impact -> improve
- influence_depth_score:
  - Definition: content resonance depth per touch rather than send volume.
  - Formula (v1 proxy): (engaged + converted + verified_outcomes) / max(sent, 1)
  - Note: to be replaced by richer narrative resonance signals post-pilot.
- incentive_uptake_rate:
  - Definition: share of incentive-bearing touches that produced explicit uptake.
  - Formula: incentive_uptake_events / max(incentive_exposures, 1)
  - Current state: placeholder metric; requires Incentivize stage instrumentation post-pilot.
- flywheel_signal_index:
  - Definition: early compounding indicator from advocacy/referral-like events.
  - Formula (v1 proxy): weighted_sum(referral_events, advocacy_events, branded_search_delta)
  - Current state: placeholder index; source events not yet fully instrumented.

## Pilot Dashboard Guidance

- Operational lane: total_events, override_rate, escalation_rate, learning_signal_density.
- Journey lane: stage_progression_rate, influence_depth_score, incentive_uptake_rate, flywheel_signal_index.
- A pilot is considered healthy only when both lanes trend in the right direction.

## Non-Goals (v1)

- No per-user PII in dashboard payload
- No cross-tenant aggregation in user endpoint
- No UI chart changes in this spec step
