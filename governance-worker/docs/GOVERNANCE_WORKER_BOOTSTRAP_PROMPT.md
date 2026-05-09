# Governance Worker Bootstrap Prompt

Use this prompt with a coding agent to create a new, separate Cloudflare Worker codebase named visibility-governance.

## Prompt Title
Build a production-grade Governance Worker control plane for multi-tenant authority decisions

## Prompt
You are building a new standalone Cloudflare Worker repository called visibility-governance. This worker is the policy decision point (PDP) and control plane for authority governance across other workers.

Target ecosystem:
- Existing workers: visibility-analytics and visibility-marketing.
- Existing governance schema used by analytics is in authority contracts with fields:
  - actorTenantId
  - targetTenantId
  - authorityMode
  - policyVersion
  - consentMode
  - approvedBy
  - decisionId
  - issuedAt
- Existing analytics has embedded PEP checks and decision logs, but there is no central control-plane worker yet.

Your mission:
Design and implement the governance worker from scratch, production-ready, with APIs, persistence, signatures, policy simulation, replay, cache invalidation, and health endpoints.

## Objectives
Implement Appendix H.2 style control-plane capabilities (service skeleton plus policy APIs) and supporting security/operations foundations:
1. Governance service skeleton and routing.
2. Policy registry CRUD for tenant hierarchy policies.
3. Authority graph API for master-subtenant relationships.
4. Decision endpoint for outbound actions.
5. Decision endpoint for channel enrollment actions.
6. Policy simulation endpoint for dry-run evaluations.
7. Signed decision token output for downstream workers.
8. Decision replay endpoint for audits and incident forensics.
9. Policy cache invalidation endpoint.
10. Governance health and readiness endpoints.

## Implementation Constraints
1. Use Cloudflare Workers runtime with Node compatibility where needed.
2. Use D1 for control-plane data and audit state.
3. Use KV for hot policy cache and cache-bust channels.
4. No secrets in source code.
5. API auth must be strict. Internal endpoints require shared-secret or mTLS-like equivalent Cloudflare internal guard.
6. Every mutating endpoint must produce immutable audit records.
7. Fail closed for protected decision endpoints unless explicitly in observe-only mode.
8. Keep all timestamps ISO-8601 UTC.
9. Use idempotency keys for write endpoints where practical.
10. All code must be testable and include unit and integration tests.

## Repository Scaffolding
Create a full repository with this structure:
- src/
  - worker.ts or worker.mjs (entry)
  - routes/
    - health.ts
    - policy.ts
    - authority-graph.ts
    - decision.ts
    - simulation.ts
    - replay.ts
    - cache.ts
  - services/
    - policy-service.ts
    - authority-graph-service.ts
    - decision-service.ts
    - token-service.ts
    - replay-service.ts
    - cache-service.ts
  - data/
    - d1.ts
    - migrations/
  - middleware/
    - auth.ts
    - validation.ts
    - request-id.ts
    - rate-limit.ts
  - contracts/
    - authority-contract.ts
    - decision-types.ts
    - api-schemas.ts
  - utils/
    - logger.ts
    - time.ts
    - hashing.ts
    - errors.ts
- migrations/
  - 0001_init.sql
  - 0002_indexes.sql
- tests/
  - unit/
  - integration/
  - contract/
- config/
  - wrangler.toml
- docs/
  - API.md
  - DATA_MODEL.md
  - SECURITY_MODEL.md
  - RUNBOOK.md
  - ROLLOUT.md
- package.json
- README.md

## Data Model Requirements (D1)
Create normalized schema for:
1. governance_policies
- id (text primary key)
- tenant_id (text not null)
- scope (text: outbound, enrollment, webhook, generic)
- policy_version (text not null)
- mode (text: off, observe, enforce)
- rules_json (text not null)
- effective_from (text)
- effective_to (text)
- active (integer default 1)
- created_by (text)
- created_at (text)
- updated_at (text)

2. authority_graph
- id (text primary key)
- master_tenant_id (text not null)
- subtenant_id (text not null)
- relationship_type (text)
- active (integer default 1)
- metadata_json (text)
- created_at (text)
- updated_at (text)
- unique(master_tenant_id, subtenant_id)

3. governance_decisions
- decision_id (text primary key)
- ts (text not null)
- action_type (text not null)
- actor_tenant_id (text)
- target_tenant_id (text)
- authority_mode (text)
- policy_version (text)
- consent_mode (text)
- allowed (integer not null)
- enforcement (text not null)
- reason (text)
- validation_errors_json (text)
- input_hash (text)
- signature_kid (text)
- token_jti (text)
- source_worker (text)
- request_id (text)

4. policy_audit_log
- id (text primary key)
- ts (text not null)
- actor (text)
- operation (text: create, update, delete, invalidate)
- tenant_id (text)
- resource_type (text)
- resource_id (text)
- before_json (text)
- after_json (text)
- request_id (text)

5. replay_jobs
- id (text primary key)
- created_at (text)
- created_by (text)
- filter_json (text)
- status (text)
- output_json (text)
- completed_at (text)

Indexing:
- decisions by ts desc, actor_tenant_id, target_tenant_id, action_type, enforcement.
- policies by tenant_id, scope, active.
- authority_graph by master_tenant_id and subtenant_id.

## KV Cache Requirements
Use KV for:
1. policy cache key pattern: policy:{tenantId}:{scope}:{policyVersion}
2. authority graph cache: graph:{tenantId}
3. cache invalidation channel markers: invalidate:{resource}:{id}:{timestamp}
4. short TTL policy snapshots for low-latency decisions.

Add explicit invalidation API and automatic invalidation on policy/graph mutation.

## API Requirements
All endpoints must return structured JSON with:
- ok
- requestId
- data or error

### 1) Health and readiness
- GET /health
- GET /ready

Health returns basic process status.
Ready verifies D1 and KV connectivity, signing keys presence, and migration version.

### 2) Policy registry CRUD
- POST /v1/policies
- GET /v1/policies
- GET /v1/policies/:id
- PUT /v1/policies/:id
- DELETE /v1/policies/:id (soft delete preferred)

Validation:
- tenant_id required
- scope required
- policy_version required
- rules_json must be valid JSON schema

### 3) Authority graph API
- POST /v1/authority-graph/edges
- GET /v1/authority-graph/edges
- DELETE /v1/authority-graph/edges/:id
- GET /v1/authority-graph/tenants/:tenantId

### 4) Decision endpoints
- POST /v1/decisions/outbound
- POST /v1/decisions/enrollment

Input contract should include authority envelope and action context.
Output must include:
- decisionId
- allowed
- enforcement
- reason
- validation
- policyVersion
- signedDecisionToken
- expiresAt

### 5) Simulation endpoint
- POST /v1/decisions/simulate

Returns decision result without side effects to external systems but still optionally writes simulation audit if flag set.

### 6) Replay endpoint
- POST /v1/decisions/replay
- GET /v1/decisions/replay/:id

Replay can filter by time range, tenant, action type, enforcement.

### 7) Cache invalidation endpoint
- POST /v1/cache/invalidate

Supports targeted invalidation:
- policy by id
- tenant policy scope
- authority graph tenant
- all governance caches (restricted)

### 8) Decision query endpoint
- GET /v1/decisions
- GET /v1/decisions/:decisionId

Forensics and audit retrieval with pagination.

## Decision Engine Rules
Implement deterministic decision engine:
1. Normalize and validate authority contract first.
2. Resolve active policy by tenant/scope/version.
3. Resolve hierarchy permissions via authority graph when actor and target differ.
4. Evaluate rule set and produce allowed or denied.
5. Map behavior by mode:
- off: allow with bypassed
- observe: allow with observed_violation for invalid
- enforce: deny invalid and unauthorized
6. Always produce reason codes from taxonomy.

Reason taxonomy minimum:
- missing_actor_tenant_id
- missing_target_tenant_id
- invalid_authority_mode
- invalid_consent_mode
- missing_policy
- stale_policy_version
- tenant_not_authorized
- token_invalid
- token_expired
- rule_denied

## Signed Decision Tokens
Implement signed token generation and verification for downstream workers.

Requirements:
1. Use asymmetric signing preferred (Ed25519 or ES256).
2. Include kid and jti.
3. Include minimal claims:
- decisionId
- actorTenantId
- targetTenantId
- actionType
- allowed
- policyVersion
- issuedAt
- expiresAt
4. Key rotation support with active and previous keys.
5. Verification helper endpoint optional:
- POST /v1/tokens/verify

## Security Requirements
1. Internal auth middleware for all non-health endpoints.
2. RBAC roles:
- governance_admin for policy/graph writes
- governance_reader for reads
- governance_decider for decision endpoints
3. Request signing or shared secret for worker-to-worker calls.
4. Strict schema validation on all request bodies.
5. Structured audit log for all writes and invalidation operations.
6. Rate limit decision endpoints and mutation endpoints.

## Observability Requirements
1. Structured logs with requestId and decisionId correlation.
2. Metrics counters:
- decisions_total
- decisions_allowed
- decisions_denied
- decisions_observed_violation
- policy_cache_hit and miss
- token_sign_failures
- replay_jobs_total
3. Optional Prometheus-style metrics endpoint:
- GET /metrics (protected)

## Testing Requirements
1. Unit tests for:
- authority validation
- policy matching
- hierarchy checks
- mode behavior
- token signing and verification
2. Integration tests for:
- full decision API flow
- policy CRUD and cache invalidation behavior
- replay flow
- readiness behavior under dependency failure
3. Contract tests for compatibility with visibility-analytics and visibility-marketing payload shapes.
4. Security tests for unauthorized access and malformed payload rejection.

## CI/CD Requirements
1. Lint, type check, unit tests, integration tests in CI.
2. D1 migration check in CI.
3. Build artifact and deployment pipeline with environment separation:
- development
- staging
- production

## Environment and Config
Provide wrangler config with bindings:
- DB (D1)
- KV_GOVERNANCE (KV)
- optional R2 for evidence exports

Required secrets:
- INTERNAL_SECRET
- GOVERNANCE_SIGNING_PRIVATE_KEY
- GOVERNANCE_SIGNING_PUBLIC_KEY
- GOVERNANCE_PREVIOUS_PUBLIC_KEYS (optional)

Vars:
- GOVERNANCE_DEFAULT_MODE (observe by default)
- DECISION_TOKEN_TTL_SECONDS
- CACHE_TTL_SECONDS

## Integration Plan with Existing Workers
Document and implement these next-step integration contracts:
1. visibility-analytics calls /v1/decisions/outbound before autonomous outbound/discovery side effects.
2. visibility-marketing calls /v1/decisions/enrollment and/or /v1/decisions/outbound before dispatch and webhook transition writes.
3. Both workers propagate signedDecisionToken and decisionId in event envelopes.
4. Both workers reject stale or invalid tokens in enforce mode.

## Deliverables
1. Complete worker repository scaffold and runnable service.
2. Migrations and seeded development data.
3. API documentation with request and response examples.
4. Security and runbook documentation.
5. Test suite and CI configuration.
6. Rollout guide for observe to enforce progression.

## Acceptance Criteria
1. All required endpoints implemented and tested.
2. Decision API returns signed token and deterministic reasoned outcomes.
3. Policy updates invalidate cache correctly.
4. Replay endpoint can reconstruct decision timelines by filter.
5. Ready endpoint fails when dependencies unavailable.
6. End-to-end sample integration with analytics and marketing payloads passes contract tests.

## Output Format
When implementing, provide:
1. Folder tree.
2. Key files with code.
3. Migration SQL.
4. Test results.
5. Integration checklist for analytics and marketing workers.

## Additional Notes
- Keep this repository independent from visibility-analytics to preserve clear control-plane ownership and deployment lifecycle.
- Maintain backward compatibility where possible during initial observe-mode rollout.
- Default to conservative enforcement and explicit reason codes over implicit behavior.
