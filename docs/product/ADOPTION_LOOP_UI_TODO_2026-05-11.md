# Adoption Loop UI Todo

Date: 2026-05-11

## Decision

The Adoption Loop UI should ship inside the existing authenticated SSR Cockpit first. It should not start as a separate Cloudflare Pages app because the first customer value depends on the current Cockpit auth, tenant context, contract factory, streaming SSR shell, and `loopProof` payload.

Cloudflare Pages remains a later option for public demos, marketing pages, unauthenticated onboarding, or a separate client-heavy app shell with its own release cadence.

## Product Shape

The existing detailed dashboard remains the evidence layer. The new UI is the operating layer: one compact surface that shows what the system noticed, what the agent decided, what was dispatched, what executed, what changed, what was learned, and what the next move is.

## Implementation Checklist

### Phase 1 - Contract And Payload Foundation

- [x] Add `loopProof` to the AnalyticsData contract defaults.
- [x] Preserve `loopProof` through `createAnalyticsData()` and `buildContracts()`.
- [x] Add `loopProof` to the critical client payload field list.
- [x] Include `loopProof` in `window.__cockpitData`.
- [x] Bump the cockpit payload schema version because the client bridge shape changes.
- [x] Add tests for default, preserved, and serialized `loopProof` data.

### Phase 2 - First SSR Surface

- [x] Add an `Adoption Loop` SSR component under the Cockpit component tree.
- [x] Render loop status, signal, decision, dispatch, execution, outcome, learning, small wins, human controls, and next move.
- [x] Reuse existing outcome data as supporting proof instead of creating another detailed dashboard.
- [x] Keep empty and partial-data states useful without blocking the rest of the Cockpit.

### Phase 3 - Navigation And Layout

- [x] Replace the narrow `Impact` topbar tab with a broader `Loop` tab.
- [x] Add a mobile footer entry so the Loop surface is reachable on small screens.
- [x] Keep `Overview`, `Work`, and `Deep Dive` as the main mental model.
- [x] Avoid adding a landing page or marketing explainer inside the authenticated product.

### Phase 4 - Human Steering

- [x] Turn modeled human controls into real actions once backing endpoints exist. (approve -> pending queue, pause -> outbound pause)
- [x] Add audit-safe events for currently wired controls. (approve/pause via loop-control telemetry endpoint + journey event)
- [x] Show disabled or passive states only when the action is not wired yet.
- [ ] Keep all controls tenant-scoped and correlation-aware.

### Phase 5 - Live Proof

- [ ] Run the staging proof ladder with real staging secrets.
- [ ] Persist a loop proof report for a staging tenant.
- [ ] Confirm the Cockpit view reflects signal -> action -> send -> outcome -> learning.
- [ ] Add visual regression coverage once the layout stabilizes.

### Phase 6 - Pages Decision Gate

- [ ] Revisit Cloudflare Pages only after the authenticated Loop view is useful.
- [ ] Choose Pages if the surface is public, demo-oriented, onboarding-only, or needs an independent frontend release cycle.
- [ ] Keep Pages as a consumer of Worker APIs, not a second source of truth.

## First Vertical Slice

1. [x] Contract-backed `loopProof`.
2. [x] `Adoption Loop` SSR view inside Cockpit.
3. [x] Topbar/mobile navigation to the Loop surface.
4. [x] Client payload serialization.
5. [x] Focused unit tests and readiness validation.