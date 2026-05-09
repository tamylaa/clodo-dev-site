# Test Hardening Blueprint (2026-04-14)

## Objective
Move from broad test inventory to enforceable confidence gates that block risky regressions by default.

## Execution Order (High Impact First)
1. Gate model redesign with required checks matrix.
2. Coverage policy with differential thresholds by branch type.
3. Skip-budget and quarantine governance.
4. Security scan fail-closed policy with explicit exception process.
5. Contract/perf/smoke ring model across pre-merge, pre-deploy, post-deploy.

## Required Checks Matrix
- Pull request to main:
  - lint
  - format-check
  - type-check
  - unit+integration tests
  - coverage gate
  - skip-budget gate
  - security-audit gate
- Push to main before deploy:
  - all PR checks above
  - migration gate
  - deploy smoke gate (white-label live smoke)
- Scheduled post-deploy:
  - e2e workflow
  - visual regression workflow
  - smoke canary workflow

## Coverage Policy
- Default thresholds (global):
  - statements >= 72%
  - functions >= 72%
  - lines >= 72%
  - branches >= 62%
- Differential policy:
  - `main` can only raise thresholds, never lower.
  - feature branches can temporarily run lower thresholds only through explicit exception vars in CI, with owner approval.

## Skip/Quarantine Policy
- Total skip budget (`test.skip`, `it.skip`, `describe.skip`, `test.fixme`) is capped.
- Total todo budget is capped at zero by default.
- Quarantined tests must include:
  - issue id
  - owner
  - expiry date
- CI enforces budget and fails when exceeded.

## Security Audit Policy
- Default is fail-closed for high/critical runtime vulnerabilities.
- Temporary waivers are allowed only via a tracked exception file reviewed by security owner.
- Exception records require:
  - package
  - advisory id
  - expiry date
  - mitigation rationale

## Contract / Perf / Smoke Ring Model
- Ring 1 (pre-merge, fast): unit + integration + static gates.
- Ring 2 (pre-deploy, confidence): migration gate + targeted e2e smoke.
- Ring 3 (post-deploy, safety net): full e2e + visual + live operational probes.

## Immediate Implementation in This Change
- Added CI coverage gate script.
- Added CI skip-budget gate script.
- Wired security audit in deploy workflow to fail by default with an opt-out env var.
- Added NPM scripts for hardened gates.

## Follow-up Items
- Add advisory exception manifest and validator.
- Add explicit contract tests for service boundaries.
- Add performance gate profile for staging.
- Promote E2E workflow to required branch protection status.
