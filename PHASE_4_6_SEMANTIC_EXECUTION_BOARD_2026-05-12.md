# Phase 4.6 Semantic Execution Board (2026-05-12)

## Purpose

This board reduces the remaining work to one question per control:

What new meaning does this control add for the human operator and for the agent once it stops being only a navigation action?

## Product Rule

- The cockpit should stay a proof-and-steering surface.
- The outbound workspace should remain the place for detailed editing and execution.
- The backend should persist intent, state, and learning.

## Recommended Delivery Order

1. Override decision
2. Add context
3. Mark irrelevant
4. Escalate
5. Edit details

This order prioritizes trust and agent-learning value before operational detail work.

## Control Board

| Control | Human Benefit | Agent Benefit | Backend Effect Needed | UX Boundary | Test Needed |
|---|---|---|---|---|---|
| Override decision | Human can immediately assert judgment when the agent is wrong or too cautious | Clear supervised correction signal | Persist override status, actor, timestamp, and reason; optionally enqueue immediate send path | Cockpit triggers; outbound/backend executes | Endpoint test, D1 mutation test, audit-event test |
| Add context | Human can supply nuance the model did not know | Durable human guidance for later ranking and recommendation decisions | Persist context text, author, timestamp, and retrieval path for agent review | Cockpit can open lightweight entry; backend stores and exposes to agent | Validation test, storage test, retrieval/use contract test |
| Mark irrelevant | Human can prune noisy prospects permanently | Strong negative label to prevent repeat bad recommendations | Persist irrelevant state and suppression rule for future candidate generation | Cockpit triggers; backend suppression owns meaning | Suppression test, re-recommendation prevention test |
| Escalate | Human can push uncertain cases into a review lane | Signals uncertainty or policy sensitivity | Persist escalated state, queue placement, and reviewer ownership | Cockpit triggers; ops/review flow owns handling | Queue state test, audit-event test |
| Edit details | Human can refine delivery details without losing flow | Gives agent better post-edit context, but lower learning value than the controls above | Persist edited fields and change history | Prefer outbound workspace for actual editing; cockpit should just launch the flow | Field validation test, update test, audit diff test |

## Why This Improves UX Without Clutter

### Human User

- The cockpit becomes a small set of high-trust steering actions.
- Detailed forms remain outside the cockpit unless they are truly lightweight.
- The user sees fewer ambiguous choices and fewer overloaded panels.

### Agentic User

- The agent receives stronger labels: override, context, irrelevant, escalate.
- Those labels are more valuable than generic click telemetry because they carry decision meaning.
- Learning quality improves without needing a more complex cockpit.

## Implementation Slice Definition

### Slice A: Trust Signals

- Override decision
- Add context
- Mark irrelevant

These three controls most directly improve the human-agent relationship.

### Slice B: Operational Routing

- Escalate
- Edit details

These two controls improve workflow handling, but they matter less for agent learning than Slice A.

## Done Definition

A control is only semantically complete when all five are true:

1. The click produces a durable backend state change.
2. The action is tenant-scoped and audit-logged.
3. The resulting state appears in the correct work surface or proof surface.
4. The agent can consume the meaning where applicable.
5. A focused E2E test proves the happy path.