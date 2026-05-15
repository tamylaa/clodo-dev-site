# Klaros Closed-Loop Operating System Todo

Date: 2026-05-11

## Decision Saved

Klaros should be treated as one integrated adoption operating system, not as four nearby repositories. The system must support both human interaction and agent interaction through a simple customer experience.

The operating loop is:

1. Visibility Analytics detects adoption, visibility, and information-delivery signals.
2. Matrikz decides the next best growth action and learns from outcomes.
3. Visibility Marketing coordinates campaigns, cadence, dispatch correlation, and proof routing.
4. Skrip manufactures and executes channel messages through push, WhatsApp, Telegram, SMS, and future channels.
5. Outcomes flow back through Visibility Marketing or Skrip into Matrikz.
6. Matrikz updates priors, calibration, evidence integrity, and next-action quality.
7. Visibility Analytics/Cockpit shows the user what changed, what was learned, and what the next move is.

## Source-Of-Truth Decisions

### Runtime Boundaries

| Repository | System role | Source-of-truth responsibility |
|---|---|---|
| `visibility-analytics` | Signal and proof UI | Detect information-delivery gaps, adoption movement, recommendation proof, cockpit UX, ROI evidence. |
| `matrikz` | Agent decisioning and learning | Canonical growth-agent runtime, dispatcher, priors, evidence integrity, attribution records, growth-agent contracts. |
| `visibility-marketing` | Orchestration and campaign bridge | Dispatch ingress, outbound cadence, Skrip integration, signed outcome webhooks, marketing-side proof correlation. |
| `skrip` | Message manufacturing and channel execution | Channel identity, provider execution, delivery state, outcome normalization, feedback outbox. |

### Duplicate Package Policy

`visibility-marketing/packages/marketer` stays as the real marketing worker.

The older duplicate growth-agent packages in `visibility-marketing` should not remain active product runtimes:

- `packages/growth-agent`
- `packages/growth-agent-dispatcher`
- `packages/growth-agent-contracts`

They should be removed from production paths after `packages/marketer` no longer depends on `@clodo/growth-agent-contracts`. If local proxy behavior is still needed, keep only a clearly named adapter such as `packages/local-growth-proxy` or `packages/matrikz-adapter`; it must transform between boundaries, not duplicate the canonical agent runtime.

## Comprehensive Todo List

### Phase 0 - Freeze The Operating Model

- [ ] Confirm `matrikz` as the canonical growth-agent and dispatcher implementation.
- [ ] Confirm `visibility-marketing/packages/marketer` as the only active Visibility Marketing runtime.
- [ ] Label duplicate `visibility-marketing` growth-agent packages as deprecated until removed.
- [ ] Decide whether canonical contracts live under `@matrikz/growth-agent-contracts` or a neutral `@klaros/contracts` package.
- [ ] Create one architecture diagram showing signal -> decision -> dispatch -> execution -> outcome -> feedback -> prior update -> UI proof.
- [ ] Add owner labels for each boundary: signal, agent decision, marketing orchestration, channel execution, learning, proof UI.

### Phase 1 - Enforce Shared Contracts

- [ ] Promote one canonical contract package for the adoption loop.
- [ ] Add or verify canonical schemas for:
  - `GrowthNextActionRequest` / `GrowthNextActionResponse`
  - `PendingRecommendation`
  - `DispatchIngressPayload`
  - `StrategicSendRequest` / `StrategicSendResponse`
  - `OutcomeFeedbackRequest` / `OutcomeFeedbackResponse`
  - `LoopProofSummary`
  - `ChannelHealthSnapshot`
  - `AgentMemorySnapshot`
  - `AdoptionSmallWin`
- [ ] Replace `@clodo/growth-agent-contracts` imports in active `visibility-marketing` code with the canonical package or an adapter layer.
- [ ] Keep Skrip strategic-send fields that are execution-specific, but validate them against canonical lineage and feedback fields.
- [ ] Add shared fixture tests in all four repos for recommendation, dispatch, strategic send, outcome feedback, and loop proof.
- [ ] Add CI gates that fail when schemas drift.
- [ ] Add a version compatibility table for each contract with allowed producer/consumer versions.

### Phase 2 - Retire Or Sync Duplicate Packages

- [ ] Add deprecation notices to duplicate `visibility-marketing` growth-agent packages.
- [ ] Ensure `visibility-marketing/packages/marketer` is not importing runtime code from the duplicate growth-agent packages.
- [ ] Migrate `visibility-marketing/packages/marketer` away from `@clodo/growth-agent-contracts`.
- [ ] Remove duplicate growth-agent packages from `pnpm-workspace.yaml` once active dependencies are gone.
- [ ] Remove stale duplicate deploy scripts, wrangler configs, and package scripts.
- [ ] Keep a small local proxy only if it has tests proving it forwards to Matrikz and does not own business logic.
- [ ] Add a repo-level guard script that warns or fails when new code imports deprecated contract packages.

### Phase 3 - Prove The Staging Loop

Build a single staging evidence script that runs this ladder and emits one JSON proof report.

1. Health probes
   - [ ] `visibility-analytics` health and cockpit proof endpoint available.
   - [ ] `matrikz` growth-agent health available.
   - [ ] `visibility-marketing` health available.
   - [ ] `skrip` health available.

2. Decision proof
   - [ ] Call Matrikz `/internal/growth-next-action` with a tenant-prefixed correlation ID.
   - [ ] Assert response includes action, confidence, confidence band, risk level, attribution window, and prompt/version metadata.
   - [ ] Assert recommendation or decision record is persisted.

3. Dispatch proof
   - [ ] Send the recommendation into dispatcher or Visibility Marketing `/dispatch`.
   - [ ] Assert dispatch is accepted.
   - [ ] Assert dispatch correlation is stored.
   - [ ] Assert a channel execution outbox row is created with `correlationId`, `subjectId`, `actionType`, and channel.

4. Execution proof
   - [ ] Trigger Skrip strategic send or synthetic outbound row.
   - [ ] Assert `outbound_messages` carries `correlation_id`, `agent_action_id`, `contract_version`, `model_channel`, `request_id`, and `channel_ref`.
   - [ ] Assert provider or synthetic channel reference is available for outcome joins.

5. Outcome proof
   - [ ] Fire a signed push/SMS/WhatsApp/Telegram outcome webhook.
   - [ ] Assert outcome normalizes into a terminal event.
   - [ ] Assert `growth_agent_feedback_outbox` receives a row for the same correlation ID.

6. Learning proof
   - [ ] Drain feedback outbox to Matrikz `/internal/outcome-feedback`.
   - [ ] Assert `priorUpdated: true` for a valid feedback event.
   - [ ] Assert duplicate feedback is idempotent.
   - [ ] Assert unknown correlation and tenant mismatch are rejected with expected codes.
   - [ ] Assert the next recommendation can observe updated prior/calibration evidence.

7. UI proof
   - [ ] Persist a `LoopProofSummary` object for the cockpit.
   - [ ] Render the proof in Visibility Analytics/Cockpit.
   - [ ] Show signal, decision, dispatch, channel execution, outcome, learning update, and next move.

Existing pieces to reuse:

- `visibility-analytics/scripts/quality/run-klaros-staging-proof.ps1`
- `matrikz/scripts/smoke-outcome-feedback-contract.mjs`
- `skrip/scripts/smoke-staging-closed-loop.ps1`
- `skrip/scripts/run-staging-synthetic-cycle.ps1`
- `skrip/scripts/drain-staging-feedback-outbox.ps1`
- `visibility-marketing/packages/marketer` script `test:closed-loop`

### Phase 4 - Define The UI Proof Model

Add a stable `LoopProofSummary` shape before building UI details.

Minimum fields:

- `tenantId`
- `subjectId`
- `correlationId`
- `loopStatus`: `observing`, `planned`, `dispatched`, `sent`, `outcome_seen`, `learned`, `needs_attention`
- `signal`: source, crisis/persona context, evidence, detected time
- `decision`: action, confidence, risk, success metric, attribution window, explanation
- `dispatch`: worker, channel, cadence, idempotency key, accepted time
- `execution`: channel, provider reference, message ID, retry state, failure class
- `outcome`: event type, outcome metric, delta, occurred time
- `learning`: prior updated, calibration delta, model channel, evidence integrity state
- `humanControls`: approve, pause, edit, override, add context, mark irrelevant, escalate
- `smallWins`: user-readable improvements and proof artifacts
- `nextMove`: recommended next action and owner

### Phase 5 - Build The Adoption Loop UX

First customer-facing surface: `Adoption Loop Control Plane`.

Expected user experience:

- What the agent noticed.
- What the agent plans.
- What is happening now.
- What changed.
- What the agent learned.
- What the human can do next.

Core UI modules:

- [ ] Signal board: information delivery gaps, persona crisis, adoption risk, visibility surface score.
- [ ] Agent plan panel: next action, confidence, evidence, risk, expected outcome.
- [ ] Cadence and channel rail: active touches, scheduled touches, suppressions, channel health.
- [ ] Proof timeline: signal -> action -> send -> outcome -> learning -> next move.
- [ ] Agent memory panel: known preferences, prior outcomes, tone/channel learning, ignored advice.
- [ ] Small wins panel: movement in clicks, impressions, replies, conversions, readiness, or proof quality.
- [ ] Human steering controls: approve, pause, edit, add context, override, mark wrong, escalate.
- [ ] Incentive panel: early access, insider privileges, give-to-get offers, mutual growth unlocks.

Design rule: the first screen must show the actual loop, not a marketing landing page.

### Phase 6 - Human And Agent Interaction Capabilities

- [ ] Human can approve, pause, edit, override, and annotate agent actions.
- [ ] Agent can explain why it chose an action and what evidence would change its mind.
- [ ] Agent remembers user preferences and prior corrections.
- [ ] Agent can propose cadence changes, not just message copy.
- [ ] Agent can recommend incentives and give-to-get offers based on depth of user involvement.
- [ ] Human can see every automated touch and every suppressed touch.
- [ ] Human can convert a successful loop into a reusable playbook.

### Phase 7 - Product Adoption Metrics

Primary metrics:

- Signal-to-action latency.
- Action-to-send latency.
- Attribution completeness rate.
- Outcome feedback success rate.
- Prior update rate.
- Small-win rate per tenant.
- Human override rate.
- Agent recommendation acceptance rate.
- Channel health and retry burden.
- Cost per successful adoption outcome.

Secondary metrics:

- Evidence integrity pass rate.
- Source diversity improvement.
- Model-channel calibration quality.
- Persona crisis coverage.
- Cadence consistency.
- Referral/advocacy proof events.

### Phase 8 - Definition Of Done

The closed-loop operating system is ready for a customer-facing pilot when:

- [ ] Duplicate growth-agent runtimes are retired or clearly quarantined as local adapters.
- [ ] One canonical contract package governs the loop.
- [ ] Every repo runs shared contract fixtures in CI.
- [ ] Staging proof script emits one passing report for the complete loop.
- [ ] Cockpit shows loop proof and not just isolated metrics.
- [ ] Human controls are available for approval, correction, and escalation.
- [ ] Feedback changes future recommendations in a visible way.
- [ ] Failures degrade gracefully and are visible in UI.
- [ ] No secret values, raw private identifiers, or unbounded AI-spend paths are exposed.

## Immediate Next Build Order

1. Add readiness checks and deprecation warnings.
2. Choose canonical contracts and remove active `@clodo/growth-agent-contracts` dependency from `visibility-marketing/packages/marketer`.
3. Create shared loop fixture files.
4. Build one staging orchestrator that calls existing Matrikz, Visibility Marketing, and Skrip proof scripts.
5. Add `LoopProofSummary` storage and a cockpit API payload section.
6. Render the Adoption Loop Control Plane in cockpit.
7. Add Playwright coverage for the proof timeline and human controls.

## Current Risk Register

| Risk | Severity | Mitigation |
|---|---:|---|
| Duplicate contract namespaces hide drift. | High | Promote one canonical contract package and add CI drift gates. |
| Duplicate growth-agent packages look production-ready but lag Matrikz. | High | Deprecate, quarantine, then remove from workspace after dependency migration. |
| Staging tests prove pieces, not the complete loop. | High | Add a single proof orchestrator and JSON evidence report. |
| Cockpit may show metrics without proof lineage. | High | Add `LoopProofSummary` and proof timeline UI. |
| Outcome feedback can be accepted without visible customer value. | Medium | Tie prior updates to small wins and next-move UX. |
| Human controls may lag agent autonomy. | Medium | Ship approve/pause/edit/override/add-context controls before broad automation. |
