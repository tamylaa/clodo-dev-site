# Cockpit Depth Necessity Analysis (2026-04-27)

## Purpose

Determine whether current cockpit interaction depth is necessary for usable resolution paths, and define a practical depth budget that can be enforced in CI.

## Investigation Scope

- Root tree traversal from main tabs: Overview, Work, Deep Dive.
- Recursive interaction crawl of visible interactive nodes.
- Insight-to-resolution usability check: can users move from insight context to concrete action controls.
- Side-effect analysis for recursive crawler safety.

## What Was Implemented

- Added a guarded recursive validator in `tests/e2e/cockpit-deferred-closure.spec.mjs`:
  - Test name: `guarded recursive traversal keeps insight-to-resolution paths usable`.
  - Safety guard blocks high-side-effect controls by label pattern.
  - Verifies:
    - all root tabs are accessible,
    - no click failures,
    - no unlabeled interactive controls,
    - action path includes insight signals and resolution clicks,
    - depth does not exceed defined bounds.

- Added runner command:
  - `npm run test:e2e:guarded-crawl`

## Empirical Findings

### Fixture-backed CI run

- Status: pass.
- Tabs accessible: 3/3.
- Failed clicks: 0.
- Max depth observed: within guard threshold.
- Action path: insight signals present and resolution controls reachable.

### Live exploratory guarded pass

- Tabs accessible: 3/3.
- Max depth observed: 10.
- Failed clicks: 0.
- Unsafe interactions blocked by guard: 3.
- Resolution clicks detected:
  - Overview: yes (minimum observed depth: 5)
  - Work: yes (minimum observed depth: 7)
  - Deep Dive: none in sampled state (diagnostic branch, not action branch)

## Side-Effect Caveat

Even guarded crawling can trigger meaningful mutations if labels are action-oriented but not classified as unsafe.

Observed risk examples during live exploration:
- start-action calls (`/dashboard/actions/start/...`),
- transient overlay and task-state transitions,
- non-fatal aborted telemetry/network calls.

## Is Current Depth Necessary?

Short answer: partially.

- Necessary depth exists for expert diagnostics in Deep Dive and for progressive disclosure in Work detail.
- Excess depth is not necessary for the first resolution step.
- Usability target should optimize for earliest actionable step, not maximum diagnostics depth.

## Recommended Depth Budget

Use these as enforcement targets, not hard UI style rules.

- Root to first insight context: <= 2 levels.
- Insight context to first actionable control: <= 3 additional levels.
- Action detail to completion control (for example done/next): <= 4 additional levels.
- Total path budget (root -> completion control): target <= 10, hard cap <= 12.

Rationale:
- Current live max depth around 10 is still usable.
- Beyond 10, scan time and context loss increase rapidly for non-expert users.
- Hard cap 12 gives room for legitimate advanced diagnostics while preventing pathological nesting.

## Resolution-Usability Rule

A view is considered resolution-usable when:

1. Insight signal is present.
2. At least one non-blocked action control is reachable from that view state.
3. A completion-oriented control is reachable without leaving cockpit flow.
4. No click failures occur on guarded interactions.

## Next Hardening Steps

1. Add explicit deny-list selectors via stable data attributes (for example `data-crawl-safe="false"`) instead of text-only guard patterns.
2. Add view-specific resolution assertions:
   - Work: must expose start + completion controls.
   - Overview: must link to a concrete action handoff.
   - Deep Dive: must expose at least one fix/navigation handoff in states that show issues.
3. Emit crawl report JSON artifact in CI for trend tracking (depth drift over time).
4. Add warning gate at depth > 10, fail gate at depth > 12.

## Operational Command

```bash
npm run test:e2e:guarded-crawl
```

Run this before deploy as a regression gate for interaction graph health.
