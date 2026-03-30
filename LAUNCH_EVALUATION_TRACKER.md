# Launch Evaluation Tracker (Single Source of Truth)

Last updated: 2026-03-30
Owner: Product + Engineering
Scope: Product Hunt launch readiness evaluation and blocker burn-down

## How this document is used

- This is the only living document for launch evaluation.
- Every new finding, implementation update, and test result should be appended here.
- Go/No-Go decisions must reference evidence (file paths, endpoint behavior, test output).
- Status values:
  - NOT STARTED
  - IN PROGRESS
  - BLOCKED
  - DONE
  - WAIVED (explicit risk acceptance)

---

## 1) Audit Knowledge

### 1.1 What was audited (primary launch flows)

- Flow 1: Public demo route behavior (`/cockpit`) and data integrity risk.
- Flow 2: OAuth callback -> first dashboard load (`/my`, loading interstitial, cockpit data API).
- Flow 3: Action lifecycle reliability (start, page completion, mission completion, persistence).
- Flow 4: Error propagation and customer-visible failure surfaces.
- Flow 5: Mobile UX and navigation behavior at narrow widths.

### 1.2 Historical prioritized findings (resolved in current build)

Status snapshot: backlog items L-001 through L-010 are now marked DONE; the list below is retained as baseline audit context.

1. Mobile footer auth CTA interception (Sign Up / Log Out tap does not navigate)
- Severity: LAUNCH BLOCKER
- Evidence:
  - `src/visualization/cockpit/cockpit-html-refactored.mjs` (footer auth rendered with `nav-tab` class)
  - `src/visualization/cockpit/modules/navigation.mjs` (global `preventDefault()` on all `.nav-tab` clicks)
- Impact: Mobile users can be unable to sign up/logout from footer nav.

2. Action completion can show success despite backend failure
- Severity: LAUNCH BLOCKER
- Evidence:
  - `src/visualization/cockpit/modules/actions.mjs` (`actionDonePage()` increments page index regardless of API success)
  - `src/visualization/cockpit/modules/actions.mjs` (`allPagesComplete()` triggers celebrate/local completion before persistence is guaranteed)
- Impact: Visible trust failure: task appears completed in UI but not persisted.

3. First-load polling fallback can trap users in retry loops
- Severity: LAUNCH BLOCKER
- Evidence:
  - `src/workers/loading-page.mjs` (non-202/404 fallback sends users back to `/my`)
  - `src/workers/user-cockpit.mjs` (first-load path re-enters loading flow unless `_loading=1`)
- Impact: New users can loop between loading and cockpit entry under transient failures.

4. First-connect enrichment gate condition is contradictory
- Severity: HIGH
- Evidence:
  - `src/workers/payment-handler.mjs` (trial activation sets `trialUsed: true`)
  - `src/workers/oauth-handler.mjs` (first-connect enrichment checks `trialUsed === false`)
- Impact: First-time users may miss promised enrichment and see low-quality first experience.

5. Internal error details are surfaced in user/API responses
- Severity: HIGH
- Evidence:
  - `src/api/v1-routes.mjs` returns messages including `${err.message}` on multiple 500 paths.
- Impact: Incident-time leakage of internal details and unpolished user-facing errors.

6. Unsafe TenantContext cloning pattern still exists in cockpit data API
- Severity: HIGH
- Evidence:
  - `src/workers/cockpit-data-api.mjs` uses `Object.assign(Object.create(tenant), { siteId: ... })`
  - `src/tenancy/tenant-context.mjs` explicitly documents this clone strategy as unsafe for private fields.
- Impact: Risk of runtime faults and unstable data hydration.

7. Weekly mission state drift risk (client local time vs server UTC)
- Severity: HIGH
- Evidence:
  - `src/visualization/cockpit/modules/ui.mjs` uses local `getDay()` for week key.
  - `src/workers/dashboard-actions.mjs` uses UTC `getUTCDay()` for week key.
- Impact: Cross-device/state mismatch around timezone boundaries.

8. Weekly mission completion array is append-only without dedupe
- Severity: HIGH
- Evidence:
  - `src/visualization/cockpit/modules/ui.mjs` uses `state.completed.push(taskId)`.
- Impact: Duplicate completions can corrupt progress counts and progression UX.

### 1.3 Risk acceptance currently discussed

- `/cockpit` route is intentional for dogfooding/demo.
- Current recommendation: treat as HIGH risk unless protected by explicit guardrails (safe demo mode, sanitization, or controlled exposure).
- Decision status: PENDING (needs explicit product/engineering sign-off).

---

## 2) Implementation Plan

### 2.1 Priority order (execution sequence)

Phase A (must fix before launch window)
1. Fix mobile footer auth CTA interception.
2. Fix action completion persistence semantics (no optimistic completion on failed writes).
3. Fix loading fallback loop behavior for first-time users.

Phase B (high confidence hardening)
4. Fix TenantContext clone in cockpit data API.
5. Fix first-connect enrichment gate condition.
6. Remove raw internal error exposure from v1 API 500 responses.

Phase C (consistency and quality)
7. Unify weekly mission week key generation (UTC canonical).
8. Add dedupe for weekly mission completed tasks.
9. Decide and implement `/cockpit` risk guardrails.

### 2.2 Guardrails for implementation

- Keep changes minimally scoped to launch-critical behavior.
- Avoid public API shape breaks unless explicitly approved.
- Preserve existing auth/session boundaries.
- Add focused tests or verification scripts per fix.
- Capture before/after behavior in this document.

### 2.3 Proposed `/cockpit` guardrail options

Option A: Keep public `/cockpit`, but serve explicit sanitized demo dataset.
- Pros: predictable launch demo, no live data leakage.
- Cons: requires fixture pipeline maintenance.

Option B: Keep live `/cockpit`, add explicit `?admin`/auth requirement for live data and a public safe mode fallback.
- Pros: preserves dogfooding while reducing public risk.
- Cons: route behavior split requires careful messaging.

Option C: Keep as-is and formally waive risk.
- Pros: zero code churn.
- Cons: highest launch volatility and reputational risk.

Recommended default: Option A or B.

---

## 3) Development Todo List

### 3.1 Active backlog

| ID | Task | Severity | Status | Owner | Notes |
|---|---|---|---|---|---|
| L-001 | Mobile footer auth CTA should navigate | BLOCKER | DONE | Engineering | `navigation.mjs` click handler scope fixed |
| L-002 | Action page completion must wait for API success | BLOCKER | DONE | Engineering | `actions.mjs` now failure-gated + inline retry |
| L-003 | Final task completion should not celebrate on failed save | BLOCKER | DONE | Engineering | `actions.mjs` now failure-gated + inline retry |
| L-004 | Loading-page failure fallback should avoid /my loop | BLOCKER | DONE | Engineering | `loading-page.mjs` + `user-cockpit.mjs` fallback hardened |
| L-005 | Replace unsafe tenant clone in cockpit data API | HIGH | DONE | Engineering | `tenant.withSiteId(...)` used in all confirmed callsites |
| L-006 | First-connect enrichment gate fix | HIGH | DONE | Engineering | marker-key gating implemented in OAuth callback |
| L-007 | Remove raw internal err.message from v1 500 responses | HIGH | DONE | Engineering | `v1-routes.mjs` returns generic 500 text + server logs |
| L-008 | UTC-consistent week key on client | HIGH | DONE | Engineering | client week key now uses UTC calendar boundaries |
| L-009 | Deduplicate weekly mission completion array | HIGH | DONE | Engineering | completion list append now idempotent |
| L-010 | Decide `/cockpit` launch risk posture and guardrail implementation | HIGH | DONE | Product + Eng | public snapshot mode + admin live data gate |

### 3.2 Change log (append-only)

- 2026-03-29: Initial launch evaluation tracker created with prioritized blockers and execution plan.
- 2026-03-29: Verification pass completed. 4 of 5 blocker IDs were confirmed as currently present (L-001, L-002, L-003, L-010), with L-004 partially correct due to existing retry/error-state behavior.
- 2026-03-29: Fix pass completed. L-001/L-002/L-003 fixed, /cockpit now defaults to a safe public snapshot with live data gated to admin auth, and loading error copy now directs users to reconnect.
- 2026-03-30: Confirmed-fix implementation pass completed for Groups 1-4 and selection integrity hardening. Added inline retry surfaces for page/final action completion failures; made weekly mission completion idempotent and UTC-consistent; replaced remaining unsafe tenant clones with `withSiteId(...)`; switched first-connect enrichment gating to explicit marker keys with completion timestamp and pending-marker cleanup; persisted selected GSC property across `/my` and `/api/my/cockpit-data` with explicit query precedence and stale-selection fallback to picker; added active property domain indicator in cockpit header; sanitized v1 automation-policy 500 responses while retaining server-side error logging; updated CSP to allow Cloudflare Insights script/connect origins.
- 2026-03-30: Regression test hardening pass completed for all confirmed-fix modules (actions/ui/user-cockpit/cockpit-data-api/oauth/payment/user-pages/header/cockpit-renderer/v1-routes/index-notification/cockpit-routes plus navigation/loading/user-settings). Focused verification suites: 14/14 files passed, 536 passed, 0 failed. Full `npm test` baseline run in this workspace: 298 files executed, 6963 passed, 8 failed (timeouts/concurrency failures in pre-existing DO and credit-manager stress suites plus one affiliate marketing-event assertion path).
- 2026-03-30: Lens C hardening and validation pass completed. Full repository validation rerun is green after formatting (`npm test`: 303 files, 7020 passed, 0 failed; `npm run type-check`: pass; `npm run lint`: warning-only, 0 errors; `npm run format:check`: pass). Production deploy completed to version `e8707bca-8718-43ee-9ae7-a6fe1b6d33ae`, and smoke artifact `product-hunt-smoke.1774885457922.json` confirms mobile tab/overflow behavior, zero console errors, and expected audit API/HTML error contracts.

---

## 4) Testing and Exit Criteria

### 4.1 Focused verification per blocker

1. Mobile footer auth CTA
- Test: On 375x812 viewport, tapping footer Sign Up navigates to `/my`; tapping footer Log Out ends session and returns expected auth page.
- Pass condition: No blocked taps from nav click interception.

2. Action persistence
- Test: Simulate API failure on `/dashboard/actions/complete/*`.
- Pass condition: UI does not advance page index or mark complete when API fails.

3. Final completion behavior
- Test: Force `/dashboard/actions/complete/:id` failure.
- Pass condition: No celebrate animation or completed state mutation on failed response.

4. Loading loop prevention
- Test: Force `/api/my/cockpit-data` 500/403/timeout during first load.
- Pass condition: User receives deterministic recoverable path (single retry/reconnect UX), no loop.

5. Tenant clone safety
- Test: Hit `/api/my/cockpit-data` with valid session across multiple requests.
- Pass condition: No private-field/prototype errors; behavior matches existing successful path.

6. First-connect enrichment
- Test: New user OAuth completion path with no prior enrichment marker.
- Pass condition: enrichment is triggered exactly once and marker persisted.

7. Error response hardening
- Test: Trigger known v1 automation policy failures.
- Pass condition: Client sees stable generic error text/code; internal details only in logs.

8. Weekly mission consistency
- Test: Compare week key and completion state across devices/timezones near UTC midnight.
- Pass condition: Same week bucket and consistent completion status.

### 4.2 Launch exit criteria (Go/No-Go)

Must be true for GO:
- All BLOCKER tasks (L-001 to L-004) are DONE.
- No known auth-navigation dead ends on mobile.
- No known action lifecycle false-positive completion states.
- First-load path has deterministic recovery on backend failure.
- Smoke checks pass for OAuth -> `/my` -> Action -> completion -> reload persistence.

Should be true for confident GO:
- HIGH tasks L-005 to L-009 are DONE.
- `/cockpit` risk posture (L-010) is explicitly decided and documented.
- No raw internal error messages in customer-visible API responses.

No-Go conditions:
- Any BLOCKER still NOT STARTED/IN PROGRESS/BLOCKED.
- Reproducible login/onboarding loops remain.
- Reproducible mobile CTA dead taps remain.

---

## 5) Decision Log

- 2026-03-29: Team confirmed `/cockpit` was intentionally exposed for dogfooding/demo. Final launch posture pending.
- 2026-03-30: Post-hardening production smoke is green on current deploy; launch readiness evidence now references artifact `product-hunt-smoke.1774885457922.json` and full-suite validation (`7020/7020`).
