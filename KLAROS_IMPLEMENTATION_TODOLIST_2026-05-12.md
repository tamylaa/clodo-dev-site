# Klaros Implementation Todolist (2026-05-12)

## Overview

This todolist reflects the **Readiness & Gap Analysis** above and sequences work to achieve pilot readiness by **May 27, 2026**.

**Execution Snapshot:** Phase 4.5 local validation is complete and the staging proof wrapper has now been executed with local secrets. Phase 4.6 cockpit interaction wiring is complete, and backend semantics now persist for queue and non-queue control paths.  
**Total Duration:** ~17 calendar days (parallel where possible)  
**Critical Path:** Phase 4.5 staging proof → Phase 5 contract alignment → Phase 6 adoption metrics → Phase 7 hardening → pilot

### Current State (Updated After Latest Validation)

- [x] All 7 human controls are now visible and wired in the cockpit interaction layer
- [x] New controls route users into the relevant outbound work surfaces and emit loop-control telemetry
- [x] Unit coverage updated for the full 7-control state
- [x] Cockpit visual E2E is green after selector/contract hardening
- [x] `npm run test:v1:comprehensive` passes with `E2E_SKIP_SESSION_REFRESH=1`
- [x] Focused loop-control semantics E2E spec added and gated as opt-in (`E2E_LOOP_CONTROL_SEMANTICS=1`) until matching deployment is active
- [x] Staging proof wrapper executed with local secrets; smoke + synthetic cycle evidence captured in `_klaros-staging-proof-report.json`
- [x] Deployment-aligned semantic route availability verified (endpoints now return auth-aware responses; no longer 404)
- [x] Queue-scoped mutation semantics for escalate, edit, override, add-context, and mark-irrelevant are implemented when `queue_id` is provided
- [x] Non-queue semantic mutation paths (outside pending approval queue scope) now persist tenant-scoped state

### Phase 4.5 Evidence Snapshot

- [x] Analytics readiness: 26/26 PASS
- [x] Visibility Marketing closed-loop tests: 12/12 PASS
- [x] Matrikz outcome-feedback staging smoke: PASS
- [x] Skrip staging coordination smoke: PASS
- [x] Synthetic staging cycle: inserted synthetic outbound row, observed pending outbox entry, drained to `sent`
- [ ] Live cockpit loop tab verification against staging data remains an optional follow-up if product wants visual proof in addition to backend evidence

## Comprehensive Execution Todolist (Live)

Use this list as the operational source of truth. It tracks implementation by outcome slice rather than by document phase headings.

### Reconciliation Note (2026-05-12)

- Tracks A-D above are the authoritative execution state.
- The detailed phase/day checklist sections below are retained as historical planning detail and may contain stale unchecked boxes that no longer represent current code state.
- When status conflicts appear, trust Track A-D and STATUS_REPORT.

### Track A — Proof & Validation

- [x] A1. Execute local proof validation (unit + cockpit regression)
- [x] A2. Execute staging proof wrapper with real credentials
- [x] A3. Execute staging synthetic cycle and verify pending → sent transition
- [ ] A4. Capture optional live cockpit loop screenshot/walkthrough tied to staging-backed data
- [ ] A5. Package correlation transcript artifact for audit review (optional)

### Track B — Control Semantics (Complete)

- [x] B1. Add durable D1 storage for control semantic events (`outbound_control_events`)
- [x] B2. Add backend semantic endpoint for override (`POST /my/outbound/override`)
- [x] B3. Add backend semantic endpoint for add-context (`POST /my/outbound/context`)
- [x] B4. Add backend semantic endpoint for mark-irrelevant (`POST /my/outbound/mark-irrelevant`)
- [x] B5. Wire cockpit loop actions to call semantic endpoints before navigation
- [x] B6. Implement semantic endpoint for escalate (durable semantic event write)
- [x] B7. Implement semantic endpoint for edit-details (durable semantic event write)
- [x] B8. Add endpoint-level validation and failure-mode unit coverage for core semantic handlers
- [x] B9. Add focused E2E for override/add-context/mark-irrelevant mutation happy paths (opt-in gate for deployment alignment)

### Track C — Contract & Drift Control

- [x] C1. Confirm single canonical source for growth-agent contracts across repos
- [x] C2. Remove remaining duplicate references/packages
- [x] C3. Add/verify CI drift guard for contract duplication

### Track D — Adoption & UX Clarity

- [x] D1. Add control-usage semantic rollup query from `outbound_control_events`
- [x] D2. Define pilot metrics dashboard payload (human steering + agent learning)
- [x] D3. Add weekly report view: control usage, override rate, irrelevant suppression rate

### Next 5 Execution Steps

- [x] N1. Add unit tests for new semantic endpoints and D1 write paths
- [x] N2. Add focused E2E mutation checks for override/add-context/mark-irrelevant/escalate/edit
- [x] N3. Execute queue-id mutation happy-path tests in deployment-aligned runtime (`E2E_LOOP_CONTROL_SEMANTICS=1`)
- [x] N4. Re-run full comprehensive suite and publish updated evidence log
- [x] N5. Start Track C contract-alignment implementation

### UX Framing

Read the work in two layers so progress is easier to visualize without adding clutter:

1. **Human user experience layer**
  - The cockpit now shows all 7 controls in one place.
  - The user can move from proof to the correct outbound workspace without hunting for the next action.
  - The current gain is clarity and steering, not yet full inline mutation.

2. **Agentic user experience layer**
  - The system captures clearer human steering signals through telemetry and navigation intent.
  - The next gain is to convert those signals into durable state transitions and learning inputs.

---

## Phase 4.5: Live Staging Proof Validation (2 days)

### Goal
Execute the full loop end-to-end with real staging secrets; validate that signal → decision → dispatch → execution → outcome → learning → cockpit UI all work together.

### ✅ Pre-work (Complete before starting Phase 4.5)

- [ ] **4.5.1** Ensure `scripts/quality/klaros-closed-loop-readiness.mjs` runs successfully locally (`npm run klaros:readiness`)
  - **Why:** Baseline infrastructure must be clean before proof runs
  - **Time:** 15 min
  - **Owner:** Verify existing; no changes needed
  
- [ ] **4.5.2** Confirm staging KV namespace and D1 database are provisioned and accessible
  - **Why:** Proof script needs to write/read staging data
  - **Time:** 10 min (check `config/wrangler.toml` staging bindings)
  - **Owner:** Verify existing

- [ ] **4.5.3** Verify correlation ID is propagated in current journeys (grep for `correlationId` in index-notification.mjs)
  - **Why:** We'll trace correlation IDs end-to-end
  - **Time:** 10 min
  - **Owner:** Search existing code

### 🎯 Phase 4.5 Main Work (2 days)

- [ ] **4.5.4** [Day 1 — Morning] Create staging proof orchestrator wrapper
  - **File:** `scripts/quality/klaros-staging-proof-runner.mjs`
  - **What:** Calls matrikz agent endpoint → gets GrowthNextAction → passes to marketing orchestrator → tracks signal → dispatch → execution chain
  - **Acceptance:** Script runs without errors; logs correlation ID at each step
  - **Time:** 3–4 hours
  - **Owner:** visibility-analytics

- [ ] **4.5.5** [Day 1 — Afternoon] Run live staging proof with 10–50 prospects
  - **What:** Execute `npm run klaros:staging-proof:run` with `--limit 50 --verbose`
  - **Capture:** `INCIDENT_EVIDENCE_LOG_staging_proof_2026-05-12.md` with traces
  - **Acceptance:** All 7 phases (signal → learning) complete; 0 errors
  - **Time:** 2–3 hours
  - **Owner:** visibility-analytics

- [ ] **4.5.6** [Day 1 — Verify] Validate loop closure in cockpit UI
  - **What:** Open `/my` → click "Loop" tab → verify loopProofSummary shows:
    - ✅ Signal phase: evidence present
    - ✅ Decision phase: activeActions populated
    - ✅ Dispatch phase: pending approvals listed
    - ✅ Execution phase: funnel visible
    - ✅ Outcome phase: feedback captured
    - ✅ Learning phase: prior updates logged
  - **Acceptance:** All 6 proof sections render with live data
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **4.5.7** [Day 2 — Morning] End-to-end correlation trace check
  - **What:** Pick one prospect from proof run; grep logs for correlationId across all 4 repos
  - **Acceptance:** Correlation ID appears in:
    - visibility-analytics (signal event)
    - matrikz (decision event)
    - visibility-marketing (dispatch event)
    - skrip (execution event)
    - visibility-analytics (feedback → learning close)
  - **Time:** 2 hours (may need to enable `--trace` mode in staging)
  - **Owner:** visibility-analytics + matrikz

- [ ] **4.5.8** [Day 2 — Integration] Fix any gaps found in trace
  - **What:** If correlation ID missing in any step, add it to the event payload
  - **Acceptance:** Full trace complete; all 5 events show same correlationId
  - **Time:** 2–4 hours (depends on gaps)
  - **Owner:** visibility-analytics + matrikz (whoever owns the gap)

- [ ] **4.5.9** [Day 2 — Verify] Re-run proof with fixes; confirm success
  - **What:** `npm run klaros:staging-proof:run --limit 50`
  - **Acceptance:** Script exits 0; no errors; correlation traces complete
  - **Time:** 2 hours
  - **Owner:** visibility-analytics

### ✅ Phase 4.5 Exit Criteria

- ✅ Staging proof script runs successfully (0 errors, 50+ prospects processed)
- ✅ Loop closure validated (all 7 phases in cockpit UI)
- ✅ Correlation ID end-to-end trace complete
- ✅ Evidence logged in `INCIDENT_EVIDENCE_LOG_staging_proof_2026-05-12.md`
- ✅ Outcome events trigger prior updates in matrikz
- ✅ Unit tests still passing (109/109)

---

## Phase 4.6: Remaining Human Controls (5 days)

### Goal
Complete the remaining 5 controls in two slices:
- **4.6A Experience slice:** make every control visible, clickable, and audit-logged in the cockpit
- **4.6B Semantic slice:** give each control durable backend meaning (D1 mutation, queue state, learning signal)

### Phase 4.6A Status — Experience Slice

- [x] Escalate wired in cockpit interaction layer
- [x] Edit wired in cockpit interaction layer
- [x] Override wired in cockpit interaction layer
- [x] Add-context wired in cockpit interaction layer
- [x] Mark-irrelevant wired in cockpit interaction layer
- [x] Loop-control telemetry still emitted through `/api/my/loop-control-event`
- [x] Cockpit unit and E2E regression coverage updated enough to validate the 7-control surface

### Phase 4.6B Status — Semantic Slice

- [x] Dedicated mutation endpoints for the 5 newly wired controls
- [x] Durable D1 state transitions for those controls
- [ ] Explicit per-control end-to-end tests for mutation success paths
- [ ] Clear agent-learning consumption path for human overrides/context

### ✅ Pre-work

- [ ] **4.6.1** Review existing control patterns (approve + pause)
  - **Where:** `adoption-loop-view.mjs` + `actions.mjs`
  - **What:** Understand how control click → handler → endpoint works
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **4.6.2** Finalize control workflow specs (what each control does downstream)
  - **File:** Create `docs/product/LOOP_CONTROL_WORKFLOWS_2026-05-12.md`
  - **What:** Define endpoint, request/response, D1 update, event emitted for each of 5 controls
  - **Time:** 1 hour
  - **Owner:** visibility-analytics + matrikz (escalate only)

### 🎯 Phase 4.6 Main Work (5 days)

#### Control 1: Escalate (Day 3 — 1.5 days)

- [ ] **4.6.3** Wire escalate control UI (adoption-loop-view.mjs)
  - **What:** Move escalate from disabled → WIRED_CONTROL_ACTIONS; set handler = `loopEscalate`
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **4.6.4** Implement loopEscalate handler (actions.mjs)
  - **What:** 
    ```javascript
    window.loopEscalate = function(prospectId) {
      window.logLoopControlEvent('escalate', 'triggered', { prospectId });
      // Route to ops queue (new D1 table: escalated_prospects)
      // Mark prospect status='escalated' in outbound_prospects
      // Call new endpoint: POST /api/my/outbound/{id}/escalate
    }
    ```
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **4.6.5** Create `/api/my/outbound/{id}/escalate` endpoint (index-notification.mjs)
  - **What:** 
    - Validate prospect exists + owned by session user
    - Update D1: `outbound_prospects` set `status='escalated'`, `escalated_at=NOW()`
    - Log: LOOP_CONTROL_USED event
    - Return: `{success: true, prospectId}`
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **4.6.6** Update cockpit UI to show escalated prospects (Optional for MVP)
  - **What:** Add "Escalated" state to proof phase execution section
  - **Time:** 30 min
  - **Owner:** visibility-analytics

#### Control 2: Edit Details (Day 3.5 — 1.5 days)

- [ ] **4.6.7** Wire edit control UI (adoption-loop-view.mjs)
  - **What:** Move edit from disabled → WIRED_CONTROL_ACTIONS; set handler = `loopEditProspect`
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **4.6.8** Implement loopEditProspect handler (actions.mjs)
  - **What:** 
    ```javascript
    window.loopEditProspect = function(prospectId) {
      window.logLoopControlEvent('edit', 'triggered', { prospectId });
      // Open modal/drawer with form:
      //   - Recipient email (readOnly? or allow change?)
      //   - Subject line
      //   - Send delay (hours)
      //   - Custom body template (if applicable)
      // On save: POST /api/my/outbound/{id}/edit-details
    }
    ```
  - **Time:** 2 hours (includes form modal)
  - **Owner:** visibility-analytics

- [ ] **4.6.9** Create `/api/my/outbound/{id}/edit-details` endpoint (index-notification.mjs)
  - **What:** 
    - Accept: `{email, subject, delayHours, customBody}`
    - Validate: email format, subject length, delay > 0
    - Update D1: `outbound_prospects` set `email`, `subject`, `send_delay_hours`, `custom_body`, `edited_at`
    - Log: LOOP_CONTROL_USED event with new values
    - Return: `{success: true, prospect: {email, subject, ...}}`
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

#### Control 3: Override Decision (Day 5 — 1.5 days)

- [ ] **4.6.10** Wire override control UI (adoption-loop-view.mjs)
  - **What:** Move override from disabled → WIRED_CONTROL_ACTIONS; set handler = `loopOverrideDecision`
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **4.6.11** Implement loopOverrideDecision handler (actions.mjs)
  - **What:** 
    ```javascript
    window.loopOverrideDecision = function(prospectId) {
      window.logLoopControlEvent('override', 'triggered', { prospectId });
      // Show confirmation modal:
      //   "Override agent decision? This prospect will be APPROVED for immediate send."
      // On confirm: POST /api/my/outbound/{id}/override
    }
    ```
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **4.6.12** Create `/api/my/outbound/{id}/override` endpoint (index-notification.mjs)
  - **What:** 
    - Validate prospect exists
    - Update D1: `outbound_prospects` set `status='override_approved'`, `overridden_at`, `override_reason='{user_id} via cockpit'`
    - Trigger immediate send (call skrip via event bus or direct API?)
    - Log: LOOP_CONTROL_USED event
    - Return: `{success: true, scheduled: true}`
  - **Time:** 1.5 hours
  - **Owner:** visibility-analytics

#### Control 4: Add Context (Day 6 — 1 day)

- [ ] **4.6.13** Wire add-context control UI (adoption-loop-view.mjs)
  - **What:** Move add-context from disabled → WIRED_CONTROL_ACTIONS; set handler = `loopAddContext`
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **4.6.14** Implement loopAddContext handler (actions.mjs)
  - **What:** 
    ```javascript
    window.loopAddContext = function(prospectId) {
      window.logLoopControlEvent('add_context', 'triggered', { prospectId });
      // Open modal with textarea:
      //   "Add context for the agent (max 500 chars)"
      //   (e.g., "this prospect is a strategic partner, high priority")
      // On save: POST /api/my/outbound/{id}/context
    }
    ```
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **4.6.15** Create `/api/my/outbound/{id}/context` endpoint (index-notification.mjs)
  - **What:** 
    - Accept: `{context: string, maxLen: 500}`
    - Update D1: `outbound_prospects` set `human_context`, `context_added_at`
    - Store in D1 for matrikz agent to read on next review
    - Log: LOOP_CONTROL_USED event
    - Return: `{success: true, contextAdded: true}`
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

#### Control 5: Mark Irrelevant (Day 6 — 1 day)

- [ ] **4.6.16** Wire mark-irrelevant control UI (adoption-loop-view.mjs)
  - **What:** Move mark-irrelevant from disabled → WIRED_CONTROL_ACTIONS; set handler = `loopMarkIrrelevant`
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **4.6.17** Implement loopMarkIrrelevant handler (actions.mjs)
  - **What:** 
    ```javascript
    window.loopMarkIrrelevant = function(prospectId) {
      window.logLoopControlEvent('mark_irrelevant', 'triggered', { prospectId });
      // Quick confirmation:
      //   "Mark as irrelevant? Agent won't recommend this prospect again."
      // On confirm: POST /api/my/outbound/{id}/mark-irrelevant
    }
    ```
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **4.6.18** Create `/api/my/outbound/{id}/mark-irrelevant` endpoint (index-notification.mjs)
  - **What:** 
    - Validate prospect exists
    - Update D1: `outbound_prospects` set `status='irrelevant'`, `marked_irrelevant_at`
    - Optionally blacklist prospect for future recommendations
    - Log: LOOP_CONTROL_USED event (feedback signal to agent)
    - Return: `{success: true, blacklisted: true}`
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

### 🧪 Integration Testing (Day 7 — 1 day)

- [ ] **4.6.19** Update adoption-loop-view.mjs test assertions
  - **What:** Verify all 7 controls render correctly (5 wired + 2 already done)
  - **File:** `tests/unit/cockpit-html.test.mjs`
  - **Acceptance:** All control labels appear; wired controls are clickable
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **4.6.20** Write E2E tests for each control flow
  - **File:** `tests/e2e/loop-controls.spec.mjs` (new)
  - **What:** For each control:
    1. Navigate to loop tab
    2. Click control button
    3. Verify modal/form opens
    4. Fill in form (if applicable)
    5. Submit
    6. Verify endpoint called + success response
    7. Verify D1 updated
    8. Verify telemetry logged
  - **Time:** 3 hours (5 controls × ~30 min each)
  - **Owner:** visibility-analytics

- [ ] **4.6.21** Run full test suite
  - **What:** `npm test` + `npm run type-check` + `npm run lint`
  - **Acceptance:** All pass
  - **Time:** 10 min
  - **Owner:** visibility-analytics

- [ ] **4.6.22** Update VRT (Visual Regression Test) snapshots
  - **What:** Run Playwright VRT for adoption-loop-view with all 7 controls
  - **Acceptance:** New snapshots capture all wired + disabled states
  - **Time:** 30 min
  - **Owner:** visibility-analytics

### ✅ Phase 4.6 Exit Criteria

- ✅ All 7 human controls visible + functional in UI
- ⏳ 5 new controls wired to durable backend endpoints
- ✅ Each control logs audit event (LOOP_CONTROL_USED or equivalent loop telemetry)
- ⏳ Each control triggers expected D1 update
- ⏳ E2E tests pass for control mutation flows (not just cockpit shell/navigation)
- ✅ Unit tests and cockpit E2E regression passing
- ⏳ Type check + lint clean after semantic slice changes
- ⏳ VRT snapshots updated if visual output changes

---

## Phase 5: Contract Alignment (3 days)

### Goal
Single source of truth for GrowthNextAction, DispatchIngress, OutcomeFeedback contracts; retire duplicate packages.

### 🎯 Main Work (3 days)

- [ ] **5.1** [Day 8 — Morning] Audit current contract duplication
  - **What:** List all `@clodo/growth-agent-contracts` packages:
    - matrikz location
    - visibility-marketing location
    - visibility-analytics location (if any)
  - **Output:** `CONTRACT_DUPLICATION_AUDIT_2026-05-12.md`
  - **Time:** 1 hour
  - **Owner:** visibility-analytics (audit), matrikz (validation)

- [ ] **5.2** [Day 8 — Afternoon] Decide canonical source
  - **What:** Contract owners + team decide: use matrikz as single source?
  - **Decision:** Move all consumers to reference matrikz package
  - **Time:** 30 min
  - **Owner:** Product lead

- [ ] **5.3** [Day 8 — Late] Update visibility-marketing package.json
  - **What:** Remove local `@clodo/growth-agent-contracts` from visibility-marketing
  - **Replace with:** Reference to matrikz (e.g., `@clodo/growth-agent-contracts@latest` from npm)
  - **Acceptance:** `npm install` succeeds; no conflicts
  - **Time:** 1 hour
  - **Owner:** visibility-marketing

- [ ] **5.4** [Day 9 — Morning] Update visibility-analytics package.json
  - **What:** Same as 5.3 for visibility-analytics (if it has local copy)
  - **Time:** 30 min
  - **Owner:** visibility-analytics

- [ ] **5.5** [Day 9 — Afternoon] Delete leftover duplicate packages
  - **What:** Remove `packages/growth-agent-contracts` from visibility-marketing (if exists)
  - **Cleanup:** `git rm -rf packages/growth-agent-contracts`
  - **Time:** 30 min
  - **Owner:** visibility-marketing

- [ ] **5.6** [Day 9 — Late] Add CI drift gate to prevent re-duplication
  - **File:** `scripts/quality/klaros-closed-loop-readiness.mjs` (extend)
  - **What:** Add check: "Only one @clodo/growth-agent-contracts package allowed across repos"
  - **Implementation:** Scan all repos for `packages/*/package.json` containing `@clodo/growth-agent-contracts`; fail if >1 found
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **5.7** [Day 10 — Morning] Run readiness checks
  - **What:** `npm run klaros:readiness` — should report 27/27 (new contract check)
  - **Acceptance:** All pass
  - **Time:** 15 min
  - **Owner:** visibility-analytics

- [ ] **5.8** [Day 10 — Integration] Deploy contract changes
  - **What:** `npm run deploy` (visibility-analytics + visibility-marketing)
  - **Acceptance:** Deploys succeed; staging/prod contract integrity validated
  - **Time:** 20 min
  - **Owner:** visibility-analytics + visibility-marketing

### ✅ Phase 5 Exit Criteria

- ✅ Single source of truth established (matrikz contracts)
- ✅ All 4 repos reference canonical package
- ✅ Local duplicates deleted
- ✅ CI drift gate prevents re-duplication
- ✅ Readiness checks 27/27 passing
- ✅ Deployment successful

---

## Phase 6: Adoption Metrics (4 days)

### Goal
Define + implement KPIs to measure pilot success.

### 🎯 Main Work (4 days)

- [ ] **6.1** [Day 11 — Morning] Define adoption metrics spec
  - **What:** Document 5–10 key metrics:
    - Loop signal detection latency (avg, p95, p99)
    - Human approval time (avg minutes)
    - Outcome attribution (% of conversions traced)
    - Cost per outcome ($ / successful recommendation)
    - Control usage frequency (approves/day, escalations/day, etc.)
    - Agent learning feedback loop (priors updated/day)
  - **Output:** `docs/product/ADOPTION_METRICS_2026-05-12.md`
  - **Time:** 2 hours
  - **Owner:** visibility-analytics + product

- [ ] **6.2** [Day 11 — Afternoon] Design D1 tables for metrics (if not exists)
  - **What:** Create D1 tables:
    - `loop_metrics_daily` (date, metric_name, value)
    - `loop_control_usage` (timestamp, control, status, prospect_id)
    - `attribution_events` (timestamp, recommendation_id, conversion_id)
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **6.3** [Day 12 — Morning] Implement metrics collection (cockpit payload)
  - **What:** Extend `/api/my/cockpit-view` response to include:
    - `metrics.signalLatencyMs`, `metrics.approvalTimeMinutes`, `metrics.attributionRate`
  - **Time:** 2 hours
  - **Owner:** visibility-analytics

- [ ] **6.4** [Day 12 — Afternoon] Add metrics dashboard view (Optional)
  - **What:** New cockpit section: "Loop Metrics" showing charts/KPIs
  - **Time:** 3–4 hours (can defer to Phase 7 if needed)
  - **Owner:** visibility-analytics

- [ ] **6.5** [Day 13 — Morning] Implement telemetry aggregation
  - **What:** Cron job (daily, 1am UTC) aggregates previous day's metrics:
    - Sums control usage, calculates latency percentiles, attribution
    - Stores in `loop_metrics_daily` D1 table
  - **Time:** 2 hours
  - **Owner:** visibility-analytics

- [ ] **6.6** [Day 13 — Afternoon] Write metrics collection tests
  - **What:** Unit tests for metric aggregation logic
  - **Acceptance:** Tests pass; mock data produces expected aggregates
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **6.7** [Day 14 — Morning] Run 24h staging metrics validation
  - **What:** Deploy metrics code to staging; run 24h full-loop cycle; verify metrics collected
  - **Acceptance:** `loop_metrics_daily` has 1+ rows; values reasonable
  - **Time:** 30 min (deployment) + 24h (wait) + 30 min (validation)
  - **Owner:** visibility-analytics

- [ ] **6.8** [Day 14 — Verify] Document metrics baseline + expected ranges
  - **What:** Create `METRICS_BASELINE_2026-05-12.md` with:
    - Expected signal latency range (ms)
    - Expected approval time range (min)
    - Expected attribution rate (%)
    - Cost per outcome budget
  - **Time:** 1 hour
  - **Owner:** visibility-analytics + finance

### ✅ Phase 6 Exit Criteria

- ✅ 5–10 adoption metrics defined
- ✅ D1 tables created + tested
- ✅ Metrics collected + aggregated daily
- ✅ Metrics visible in cockpit UI (or admin endpoint)
- ✅ Baseline established for pilot comparison
- ✅ Unit tests pass

---

## Phase 7: Ops/Security Hardening (6 days)

### Goal
Pre-production checklist: tenancy isolation, secret rotation, graceful degradation, incident response.

### 🎯 Main Work (6 days)

- [ ] **7.1** [Day 15 — Morning] Tenancy isolation boundary tests
  - **What:** Add E2E tests proving:
    - User A cannot see/approve User B's prospects
    - User A cannot escalate User B's prospect
    - Control operations are fully tenant-scoped
  - **File:** `tests/e2e/loop-tenancy-isolation.spec.mjs` (new)
  - **Time:** 2 hours
  - **Owner:** visibility-analytics

- [x] **7.2** [Day 15 — Afternoon] Rate limiting for human controls
  - **What:** Implement rate limit: max 100 control operations / 1 hour / tenant
  - **Endpoint:** Wrap `/api/my/outbound/*` control handlers with rate limit check
  - **Response:** 429 if exceeded; include retry-after header
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **7.3** [Day 16 — Morning] Graceful degradation checklist
  - **What:** Document + test scenarios:
    - What if matrikz is down? (Cockpit shows "decision phase unavailable")
    - What if skrip is down? (Execution phase stuck)
    - What if approval queue is locked? (Manual override option)
  - **Output:** `GRACEFUL_DEGRADATION_2026-05-12.md`
  - **Time:** 2 hours
  - **Owner:** visibility-analytics

- [ ] **7.4** [Day 16 — Afternoon] Secret rotation ceremony documentation
  - **What:** Create runbook: `docs/runbooks/SECRET_ROTATION_LOOP.md`
    - When to rotate (every 90 days)
    - Which secrets (API keys, DB credentials, KV namespace IDs)
    - How to rotate without downtime
    - Validation steps
  - **Time:** 1 hour
  - **Owner:** DevOps

- [ ] **7.5** [Day 17 — Morning] Incident response playbook
  - **What:** Create `docs/runbooks/INCIDENT_RESPONSE_LOOP.md`:
    - Alert: "High control error rate" → Debug checklist
    - Alert: "Correlation ID missing" → Trace procedure
    - Alert: "Approval queue backed up" → Escalation path
  - **Time:** 2 hours
  - **Owner:** visibility-analytics + ops

- [ ] **7.6** [Day 17 — Afternoon] Final security audit
  - **What:** Run:
    - `npm run lint` (security rules enabled)
    - `npm run type-check` (catch unsafe patterns)
    - `npm audit` (dependency vulns)
  - **Acceptance:** 0 critical issues
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **7.7** [Day 17 — Late] Deploy to staging + smoke test
  - **What:** 
    1. Deploy full Phase 7 changes to staging
    2. Run cockpit E2E suite with all tests passing
    3. Run metrics collection test
    4. Verify no 5xx errors in wrangler tail
  - **Acceptance:** All green
  - **Time:** 1 hour
  - **Owner:** visibility-analytics

- [ ] **7.8** [Day 20 — Sign-off] Readiness gate review
  - **What:** Cross-team review:
    - ✅ Tenancy isolation proven
    - ✅ Graceful degradation documented
    - ✅ Incident response ready
    - ✅ Metrics baseline established
    - ✅ Sec audit clean
  - **Time:** 1 hour
  - **Owner:** Product + eng + ops

### ✅ Phase 7 Exit Criteria

- ✅ Tenancy isolation boundary tests passing
- ✅ Rate limiting implemented + tested
- ✅ Graceful degradation runbooks written
- ✅ Secret rotation procedure ready
- ✅ Incident response playbook ready
- ✅ Sec audit clean (0 critical issues)
- ✅ Staging deployment successful
- ✅ Cross-team sign-off complete

---

## 🎯 CRITICAL PATH SUMMARY

```
Phase 4.5 (2d)  → Phase 4.6 (5d)  → Phase 5 (3d)  → Phase 6 (4d)  → Phase 7 (6d)
May 12–13         May 13–17          May 17–19       May 19–22       May 22–27
(Proof)          (Controls)         (Contracts)     (Metrics)      (Hardening)
    ↓                  ↓                  ↓              ↓               ↓
Pilot Ready (May 27)
```

**Parallel opportunities:**
- Phase 5 contract work can begin May 15 (while Phase 4.6 controls are in progress)
- Phase 6 metrics can begin May 19 (while Phase 5 is wrapping up)

---

## 📊 EFFORT ESTIMATE

| Phase | Days | Parallel? | Est. Hours | Owner |
|-------|------|-----------|-----------|-------|
| **4.5** Proof Validation | 2 | Solo | 16–20h | visibility-analytics |
| **4.6** Controls | 5 | Solo | 30–35h | visibility-analytics |
| **5** Contracts | 3 | Partial | 8–12h | visibility-analytics + visibility-marketing |
| **6** Metrics | 4 | Partial | 12–16h | visibility-analytics |
| **7** Hardening | 6 | Solo | 12–16h | visibility-analytics + ops |
| **Total** | **17 days** | ~40% parallel | **78–99h** | Team |

**Compressed schedule (if all tasks parallel where possible):** ~10–12 calendar days

---

## 🚨 RISK MITIGATION

| Risk | Mitigation | Owner |
|------|-----------|-------|
| Phase 4.5 proof uncovers major gaps | Keep 2–3 days buffer in Phase 4.6; parallel investigation | visibility-analytics |
| Correlation ID tracing complex | Spike: trace 1 prospect end-to-end first (Day 1) | visibility-analytics + matrikz |
| Control workflows unclear | Define workflows in Phase 4.6.2 before coding | visibility-analytics |
| Contract migration breaks code | Test each migration in staging before deploying | visibility-analytics + visibility-marketing |
| Metrics baseline unrealistic | Collect 3–5 days baseline data before finalizing KPIs | visibility-analytics |
| Ops/security review blocks pilot | Start Phase 7 checklist on Day 15 (not Day 22) | visibility-analytics + ops |

---

## 📌 SUCCESS METRICS (Pilot Readiness)

- [ ] ✅ All 7 human controls wired + audit logged
- [ ] ✅ Loop closure end-to-end validated in staging
- [ ] ✅ Correlation ID traces all 5 phases
- [ ] ✅ Single contract source of truth established
- [ ] ✅ Adoption metrics collected + dashboarded
- [ ] ✅ Tenancy isolation proven
- [ ] ✅ Graceful degradation runbooks ready
- [ ] ✅ Incident response playbook ready
- [ ] ✅ Zero critical security issues
- [ ] ✅ All tests passing (unit + E2E)
- [ ] ✅ Cross-team sign-off complete

---

**Todolist Generated:** 2026-05-12  
**Target Completion:** 2026-05-27  
**Status:** Ready for implementation  
**Next:** Begin Phase 4.5 on May 12 (Monday)
