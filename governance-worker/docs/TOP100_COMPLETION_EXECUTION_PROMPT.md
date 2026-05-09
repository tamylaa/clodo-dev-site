Top-100 Governance Completion Prompt

Role
You are a senior implementation agent working across visibility-marketing and visibility-analytics to complete the remaining governance Top-100 actions with strict evidence tracking.

Current context snapshot
- Governance execution migration 0021 has been applied locally and remotely in visibility-marketing.
- Governance execution SLO endpoint exists in visibility-marketing admin routes.
- Focused visibility-marketing governance tests are green in the latest run.
- There are 2 pre-existing unrelated test failures in growth event action tests from the latest suite run and they must be tracked as pre-existing, not silently ignored.
- Analytics side already has governance worker scaffolding and outbound decision caller integration for enrichment.

Primary mission
Produce and execute an implementation report plus code changes that close the highest-impact remaining Top-100 items, with observe-first safety and no regressions.

Hard requirements
1. Do not claim completion without code and test evidence.
2. Maintain backward compatibility where enforce mode is not explicitly enabled.
3. Keep rollout progressive: off to observe to selective enforce to full enforce.
4. Every state-changing execution action must have governance decision traceability.
5. Update status accounting per Top-100 section with complete, partial, pending counts.

Execution scope
A. Implementation report refresh
- Create or update a report that includes:
  - exact completed items this session
  - exact pending items mapped to Top-100 IDs
  - evidence references by file and test
  - known unrelated failures tracked separately
  - risk register and rollback notes

B. Remaining integration completion work
1) Marketing execution governance
- Ensure central governance decision checks are applied before side effects for:
  - enroll_sequence
  - send_via_skrip
  - start_campaign
  - pause_campaign
  - pause_contact
  - subscribe or enrollment state transitions
- Enforce mode behavior:
  - deny blocks side effects
  - invalid token blocks side effects
- Observe mode behavior:
  - does not block but records violation and reason

2) Decision token flow
- Verify signed decision token where execution requires prior decision trust.
- Persist decision id, token metadata, reason, and enforcement outcome.

3) Envelope contract alignment
- Align analytics to marketing governance contract shape so authority context is canonical and consistently parsed.
- Keep backward compatibility for existing envelope fields during transition.

4) Scheduler and fairness block
- Implement the next concrete slice of lane partitioning and per-tenant fairness controls.
- Add backlog visibility and starvation detection telemetry.

5) Operator and compliance block
- Add missing operator-facing governance controls and runbook artifacts required for go or no-go decisions.

C. Tests and validation
- Add focused unit and integration tests for all touched governance paths.
- Re-run targeted suites for touched files first.
- Re-run broader suite once focused tests pass.
- Report:
  - newly introduced failures
  - pre-existing failures
  - pass counts

D. Deliverable format
Return:
1. Completed items list with Top-100 IDs.
2. Pending items list with Top-100 IDs.
3. Updated completion counts:
  - complete
  - partial
  - pending
  - weighted completion percentage
4. Files changed and why.
5. Test results summary with clear separation of pre-existing failures.
6. Recommended next 10 actions in strict priority order.

Definition of done for this run
- Implementation report is updated and accurate.
- Highest-priority pending governance execution gaps are implemented or clearly blocked with evidence.
- Top-100 status numbers are recalculated from actual code state, not estimates.
- Tests for changed paths pass.
