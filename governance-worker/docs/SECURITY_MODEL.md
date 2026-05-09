# Security Model

## Controls
- Internal auth required via x-internal-secret for all non-health endpoints.
- Strict JSON parse and required field checks.
- Request-level rate limiting.
- Write operations emit immutable audit rows in policy_audit_log.
- Signed decision tokens are generated per decision.

## Required secrets
- INTERNAL_SECRET
- GOVERNANCE_SIGNING_PRIVATE_KEY

## Future hardening
- Upgrade token signing to asymmetric keys (Ed25519/ES256).
- Add explicit RBAC claims enforcement by caller identity.
- Add per-endpoint rate buckets and distributed limiter.
