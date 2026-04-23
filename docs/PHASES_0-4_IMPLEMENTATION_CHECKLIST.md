# Phases 0-4 Implementation Checklist
**Comprehensive KV Hardening for /my Path (Complete Rollout)**

Date Started: 2026-04-22
Target Completion: 2026-05-06
Status: IN PROGRESS

---

## Phase 0: Baseline Capture & Guardrails (3 tasks)

### 0.1: Create KV baseline telemetry instrumentation
- [ ] Create `src/config/kv-telemetry.mjs` with:
  - `recordKvRead(key, value, latency, source)` utility
  - `recordKvWrite(key, value, latency, previousValue)` utility
  - Batching and flush logic for telemetry events
  - Error capture for corrupted/malformed reads
  - TTL tracking per key family
- [ ] Integrate telemetry into a new `KvTelemetryStore` class
- [ ] Verify baseline metrics capture for current /my reads/writes

**Success Criteria:**
- All KV operations logged to analytics namespace
- No latency regression
- Baseline established for /my + cockpit-data + recommendations endpoints

---

### 0.2: Freeze current /my behavior documentation
- [ ] Create `docs/MY_PATH_KV_FROZEN_STATE_2026-04-22.md`:
  - Current read order and fallback cascade
  - Current write order and conditional logic
  - TTLs, scopes, and enrichment timing
  - Known fallback patterns (tenant mirrors, legacy unscoped keys)
- [ ] Document current latency benchmarks (p50, p95, p99)
- [ ] Document current cache-hit ratios and miss patterns
- [ ] Create baseline smoke tests that validate frozen behavior

**Success Criteria:**
- Frozen behavior document approved and archived
- Smoke tests pass and establish performance baseline
- All current patterns explicitly documented

---

### 0.3: Deploy monitoring & alerting scaffold
- [ ] Create `src/workers/kv-telemetry-worker.mjs`:
  - Endpoint: `GET /admin/kv-telemetry/summary` (scoped reads, mismatch counts, latency histogram)
  - Endpoint: `GET /admin/kv-telemetry/keys` (per-key stats, write volume, fresh-vs-stale ratios)
- [ ] Add metrics to `scripts/validate-local.mjs` health checks
- [ ] Create Wrangler tail filters for KV error events
- [ ] Define alert thresholds (latency spike, corruption rate, stale cache ratio)

**Success Criteria:**
- Monitoring endpoints accessible and populated
- Baseline metrics collected and visible
- Alerting rules ready (not firing)

---

## Phase 1: Key Registry & Wrapper Layer (8 tasks)

### 1.1: Create canonical KV key registry module
- [ ] Create `src/config/my-kv-keys.mjs` with:
  - Key family enum: `KV_FAMILIES = { AVAILABLE_SITES, SELECTED_SITE, CONSOLIDATED, AI_RESULT, ... }`
  - Key builder functions: `buildUserKey(email, family)`, `buildTenantKey(family)`, `buildVariantKey(email, variant, family)`
  - Schema version constants: `SCHEMA_V = { CONSOLIDATED_V1, AI_RESULT_V2, ... }`
  - Expected TTL per key: `KEY_TTLS = { [FAMILY]: seconds }`
  - Scope type markers: `KEY_SCOPES = { [FAMILY]: 'user|tenant|variant|global' }`
  - Metadata: current writer, last-modified pattern, fallback chain

**Success Criteria:**
- All 30+ KV key patterns centralized in one module
- No duplicate key builders across codebase
- All TTLs and scopes explicitly declared
- Imports working in user-cockpit, cockpit-data-api, recommendations-api

---

### 1.2: Create KV read wrapper with contract enforcement
- [ ] Create `src/config/kv-read-wrapper.mjs` with:
  - `SafeKvRead` class:
    - `async read(key, expectedFamily, parseMode='json')` — validates key contract, parses, catches errors
    - Returns `{ ok: true, value, metadata: { schemaVersion, writtenAt, source } }` on success
    - Returns `{ ok: false, error, classification: 'missing|corrupted|schema-mismatch|timeout' }` on failure
  - `categorizeKvError(key, error)` — classify error types (useful for telemetry)
  - Strict mode option: `{ strict: true, requireSchemaVersion: true }`
  - Optional source-tier parameter for attribution

**Success Criteria:**
- All reads wrapped without changing behavior
- Error classification working
- No false-positive schema errors on current data
- Backward compatible with unversioned keys

---

### 1.3: Create KV write wrapper with provenance
- [ ] Create `src/config/kv-write-wrapper.mjs` with:
  - `SafeKvWrite` class:
    - `async write(key, value, family, options)` — validates contract, wraps with metadata
    - Enforces `schemaVersion`, `writtenAt`, `writtenBy` metadata before write
    - Returns `{ ok: true, bytesWritten, previousValue }`
    - Returns `{ ok: false, error }` on failure
  - Supports conditional writes: `{ ifNotExists: true }` or `{ ifPreviousValue: ... }`
  - TTL automatic enforcement: reads from registry, validates against expected
  - Telemetry hook before/after write

**Success Criteria:**
- All writes wrapped without changing behavior
- Metadata automatically attached
- TTL validation enforced
- Backwards compatible with existing keys

---

### 1.4: Integrate read wrapper into user-cockpit.mjs
- [ ] Replace all KV reads in `/my` handler with `SafeKvRead`:
  - 8 user-scoped reads (available-sites, selected-site, consolidated, ai-result, ai-status, first-run-seen, precompute, first-run banner)
  - 13 tenant-scoped reads (fallback data)
  - Add error handling and fallback chains
  - Preserve existing fallback order; no behavior change
- [ ] Add telemetry hooks to measure per-key latencies
- [ ] Verify all 21 reads now report source attribution
- [ ] Test with corrupted KV keys to verify error handling

**Success Criteria:**
- All 21 reads use wrapper
- No latency regression
- Error classification working
- Smoke tests pass (frozen behavior maintained)

---

### 1.5: Integrate write wrapper into user-cockpit.mjs
- [ ] Replace all KV writes in `/my` handler with `SafeKvWrite`:
  - 8 writes (available-sites, selected-site, consolidated, ai-result, ai-status, first-run-seen, precompute, first-run banner)
  - Add metadata (writtenAt, writtenBy="user-cockpit")
  - Verify TTL enforcement
- [ ] Test conditional write logic (if-not-exists for locks, etc.)
- [ ] Verify no behavior change; all writes succeed as before
- [ ] Add reverse compatibility for reads: old keys without metadata still parsed

**Success Criteria:**
- All 8 writes use wrapper
- Metadata attached to all new writes
- Old keys still readable
- Smoke tests pass

---

### 1.6: Integrate wrappers into cockpit-data-api.mjs
- [ ] Apply read wrapper to all KV reads (match user-cockpit.mjs set)
- [ ] Apply write wrapper to consolidation mirror writes
- [ ] Verify error handling and fallback chains match user-cockpit
- [ ] Add telemetry for API-specific reads

**Success Criteria:**
- 21 reads + writes using wrappers
- API response latency stable
- Tests pass

---

### 1.7: Integrate wrappers into recommendations-api.mjs
- [ ] Apply read wrapper to precompute cache reads
- [ ] Apply read wrapper to ranked cache reads
- [ ] Apply write wrapper to ranked cache writes
- [ ] Enforce schema version on compute fallback path
- [ ] Add telemetry for recommendation-specific cache patterns

**Success Criteria:**
- All reads/writes wrapped
- Cache-hit ratio maintained
- Ranked cache now has schema versions

---

### 1.8: Create contract test suite for Phase 1
- [ ] Create `tests/unit/my-kv-contract.test.mjs`:
  - Test key builders produce expected format
  - Test schema versions are declared
  - Test TTL values are positive
  - Test read wrapper handles missing keys
  - Test read wrapper handles corrupted JSON
  - Test write wrapper attaches metadata
  - Test backward compatibility with old keys
- [ ] Run suite and verify 100% pass
- [ ] Add to CI pipeline

**Success Criteria:**
- 20+ contract tests passing
- Coverage on all key families
- Backward compatibility validated
- CI integration done

---

## Phase 2: Provenance & Observability (5 tasks)

### 2.1: Add source-tier metadata to all writes
- [ ] Update write wrapper to include:
  - `sourceModule` (user-cockpit, cockpit-data-api, recommendations-api, etc.)
  - `sourceIntent` (enrichment, cache, state-sync, etc.)
  - `sourceVersion` (semantic version of writing module)
- [ ] Apply to all 30+ write paths
- [ ] Test that metadata flows through to reads
- [ ] Verify no latency impact

**Success Criteria:**
- All writes tagged with source
- Metadata preserved across reads
- Queries can filter by source

---

### 2.2: Implement telemetry dashboard for /my path
- [ ] Create `src/workers/my-path-telemetry-worker.mjs`:
  - `GET /admin/my-path/summary` — read volume, write volume, cache-hit ratio by key family
  - `GET /admin/my-path/sources` — per-source metrics (which modules writing what)
  - `GET /admin/my-path/latency` — p50/p95/p99 latencies for reads and writes by source
  - `GET /admin/my-path/errors` — error classification, frequency, affected keys
- [ ] Add live dashboard to `/my/admin` page (internal only)
- [ ] Wire to KV telemetry store

**Success Criteria:**
- Telemetry endpoint serving real data
- Dashboard loads and shows trends
- No performance impact

---

### 2.3: Add source annotation to consolidated data
- [ ] Enhance consolidated data schema:
  - New field: `metadata.sources` = array of contributing modules
  - New field: `metadata.enrichedBy` = list of enrichment stages
  - New field: `metadata.lastChecked` = timestamp of enrichment completion
- [ ] Apply to all consolidated writes (user-cockpit, cockpit-data-api)
- [ ] Update tests to verify source annotation
- [ ] Backfill existing consolidated keys with source info

**Success Criteria:**
- Consolidated data now tagged with sources
- API responses include source info when requested
- Historical keys upgraded

---

### 2.4: Create parity comparison utilities
- [ ] Create `src/config/kv-parity-compare.mjs`:
  - `compareUserToTenant(email, key)` — compare user-scoped vs tenant-scoped versions
  - `compareOldToNew(oldKey, newKey)` — for migration path validation
  - `scoreMatchPercentage(value1, value2)` — similarity score (for recommendations, insights, etc.)
  - Report format: `{ match: bool, userValue, tenantValue, % difference, last-write deltas }`
- [ ] Add utility for aggregating parity stats across cohorts
- [ ] Test with real /my data samples

**Success Criteria:**
- Comparison utility working
- Can identify data divergence
- Parity scoring accurate

---

### 2.5: Create observability test suite for Phase 2
- [ ] Create `tests/unit/my-kv-observability.test.mjs`:
  - Test source metadata flows through writes/reads
  - Test telemetry endpoints return expected format
  - Test parity comparison on sample data
  - Test consolidated data schema evolution
- [ ] Add to CI pipeline
- [ ] Verify 100% pass

**Success Criteria:**
- 15+ observability tests passing
- Telemetry fully testable
- Source attribution verified

---

## Phase 3: Dual-Write & Dual-Read Migration (7 tasks)

### 3.1: Create migration key naming scheme
- [ ] Define migration key pattern:
  - Original: `user:{email}:consolidated` (ttl: 7d)
  - Migration v1: `user:{email}:consolidated:_v2:shadow` (ttl: same, dual-write only)
  - Migration v2: `user:{email}:consolidated:_v2:ready` (ttl: same, dual-write + dual-read)
  - Cutover: promote `:_v2:ready` back to main key, archive old
- [ ] Apply pattern to all 8 user-scoped write keys
- [ ] Document cutover ceremony for each key family

**Success Criteria:**
- Migration naming scheme consistent
- Pattern documented with examples
- Ready for phased rollout

---

### 3.2: Implement dual-write framework
- [ ] Create `src/config/kv-dual-write.mjs`:
  - `DualWriteCoordinator` class:
    - `async writeWithMigration(key, value, version, options)` 
    - Writes to both original key and migration key (shadow)
    - Records write vector: `{ originalKey, migrationKey, timestamp, match }`
    - Returns `{ original, migration }`
  - Graceful degradation if migration write fails (original write succeeds, marked as degraded)
  - Metrics: write volume, mismatch count, latency per path
- [ ] Feature flag: `FF_MY_PATH_DUAL_WRITE_SHADOW` (off by default)

**Success Criteria:**
- Dual-write framework compiles and runs
- Both writes succeed in shadow mode
- No impact on existing reads
- Feature flag controls activation

---

### 3.3: Implement dual-read framework
- [ ] Create `src/config/kv-dual-read.mjs`:
  - `DualReadCoordinator` class:
    - `async readWithMigration(originalKey, migrationKey, version, options)`
    - Read from migration key first (if available), fallback to original
    - Returns `{ primary, fallback, source: 'migration|original', match }`
    - Records read vector for parity analysis
  - Graceful degradation if migration read fails (fall back to original)
  - Metrics: read volume per path, mismatch count, latency differential
- [ ] Feature flag: `FF_MY_PATH_DUAL_READ_MIGRATION_FIRST` (off by default)

**Success Criteria:**
- Dual-read framework compiles and runs
- Both paths attempt read
- Correct fallback on missing migration data
- Feature flag controls activation

---

### 3.4: Wire dual-write into user-cockpit.mjs
- [ ] Wrap all 8 write paths with `DualWriteCoordinator`:
  - consolidated, ai-result, ai-status, available-sites, selected-site, first-run-seen, precompute, banner
  - Enable via feature flag
  - Log any write mismatches
- [ ] Keep original writes exactly as-is; migration writes are additive only
- [ ] Verify no latency regression (parallel writes preferred)
- [ ] Test with feature flag off (no change) and on (dual-write active)

**Success Criteria:**
- Dual-write integrated to all 8 keys
- Feature flag toggles behavior
- No behavioral change when flag off
- Mismatch metrics flowing

---

### 3.5: Wire dual-read into user-cockpit.mjs (shadow only)
- [ ] Wrap critical read paths with `DualReadCoordinator` in shadow mode:
  - consolidated data read (primary)
  - ai-result read (primary)
  - precompute read (primary)
- [ ] Enable via feature flag
- [ ] Log parity comparisons but use original data for response
- [ ] Verify no latency impact (parallel reads optimized)
- [ ] Test with feature flag off and on

**Success Criteria:**
- Dual-read instrumented on 3 primary keys
- Shadow comparisons logged
- Original data used for responses
- Parity metrics feeding into dashboard

---

### 3.6: Create parity validation gate
- [ ] Create `src/config/kv-parity-gate.mjs`:
  - `waitForParityConfidence(cohortKey, targetScore=0.99)` — block writes/cutover until parity >99%
  - Aggregate metrics: `getMigrationParity(timeWindows)` — returns parity score for each key family
  - Criteria for cutover: mismatch rate <1%, latency delta <5%, all reads match for 1h window
- [ ] Add health endpoint: `GET /admin/parity-gate/status`
- [ ] Feature flag to enforce gate: `FF_MY_PATH_ENFORCE_PARITY_GATE`

**Success Criteria:**
- Parity gate working
- Cutover criteria explicit and measurable
- Health endpoint shows readiness
- Can be toggled off for emergency cutover

---

### 3.7: Create migration test suite for Phase 3
- [ ] Create `tests/unit/my-kv-migration.test.mjs`:
  - Test dual-write with both success and partial failure
  - Test dual-read with missing migration data
  - Test parity comparison accuracy
  - Test parity gate enforcement
  - Test feature flag transitions
- [ ] Create `tests/integration/my-kv-migration-flow.test.mjs`:
  - Simulate 100 writes with dual-write on
  - Verify migration keys populated
  - Switch dual-read on
  - Verify reads use migration keys
  - Measure parity score
- [ ] Verify 100% pass

**Success Criteria:**
- 25+ migration tests passing
- Integration flow validated
- Feature flags independently testable

---

## Phase 4: State Machine & Enrichment Protection (6 tasks)

### 4.1: Implement enrichment state machine
- [ ] Create `src/config/kv-enrichment-state.mjs`:
  - State enum: `STATES = { IDLE, RUNNING, READY, DEGRADED, FAILED, STALE }`
  - State transitions and validations
  - `EnrichmentStateManager` class:
    - `async transitionState(email, variant, fromState, toState, metadata)`
    - `async getCurrentState(email, variant)` 
    - `async getLastGoodState(email, variant)`
  - Key: `user:{email}:enrichment-state:{variant}` (ttl: 1h)
  - Telemetry: state-change events, dwell-time per state
- [ ] Document state machine diagram and valid transitions

**Success Criteria:**
- State machine compiles and works
- All transitions validated
- Telemetry flowing
- Can query current/last-good states

---

### 4.2: Add inflight promotion gates
- [ ] Create `src/config/kv-promotion-gate.mjs`:
  - `InFlightPromotionGate` class:
    - `async startPromotion(email, variant, key, newValue)` — marks as in-flight
    - `async commitPromotion(email, variant, key)` — writes to primary key if validation passes
    - `async rejectPromotion(email, variant, key, reason)` — discard and log reason
  - Key: `user:{email}:inflight:{variant}:{key}` (ttl: 5m)
  - Validation before commit: schema, size, freshness
  - Fallback: if commit fails, leave in-flight state; `rejectPromotion` cleans up next cycle
- [ ] Feature flag: `FF_MY_PATH_INFLIGHT_GATES` (on by default)

**Success Criteria:**
- Promotion gate API working
- In-flight keys correctly flagged
- Validation preventing bad promotions
- Fallback cleanup working

---

### 4.3: Implement last-known-good snapshots
- [ ] Create `src/config/kv-last-good-snapshot.mjs`:
  - `LastGoodSnapshotManager` class:
    - `async captureSnapshot(email, variant, key, value)` — save to `user:{email}:last-good:{key}` (ttl: 30d)
    - `async recoverFromSnapshot(email, variant, key)` — restore from snapshot if current fails
    - `async getSnapshotMetadata(email, variant, key)` — returns capture-time, source, schema-version
  - Snapshot key: `user:{email}:last-good:{key}` with metadata
  - Triggered on: enrichment completion, write success, API response success
- [ ] At read-time: if current key corrupted, offer snapshot recovery
- [ ] Telemetry: snapshot capture count, recovery invocations, freshness of recovered data

**Success Criteria:**
- Snapshot capture/recovery working
- Metadata preserved
- Recovery fallback effective
- Telemetry flowing

---

### 4.4: Harden consolidated data writes
- [ ] Create `src/workers/consolidated-data-harness.mjs` (refactored from user-cockpit write logic):
  - `HardenedConsolidatedDataWrite` class:
    - State machine integration: mark state as RUNNING before write, READY after
    - In-flight promotion: write to in-flight key, validate, promote to primary
    - Snapshot capture: after successful write, capture snapshot
    - Fallback strategy: if write fails, keep previous state, retry next request
  - Apply to user-cockpit consolidated write path
  - Integrate state machine, promotion gate, snapshot manager
- [ ] Feature flag: `FF_MY_PATH_CONSOLIDATED_HARDENING` (on)
- [ ] Test with enrichment failures, timeouts, corrupted data

**Success Criteria:**
- Consolidated write now state-gated
- In-flight protection active
- Snapshots capturing
- Failure handling working

---

### 4.5: Harden AI result writes
- [ ] Apply same pattern as consolidated data:
  - State machine (RUNNING → READY)
  - In-flight promotion gates
  - Last-good snapshots
  - Fallback logic
- [ ] Create separate harness or extend consolidated harness
- [ ] Test with AI engine failures, timeouts, malformed responses

**Success Criteria:**
- AI result writes hardened
- State machine protecting transitions
- Fallback to last-good working

---

### 4.6: Create state machine & protection test suite for Phase 4
- [ ] Create `tests/unit/my-kv-state-machine.test.mjs`:
  - Test state transitions and validations
  - Test in-flight promotion success/failure
  - Test snapshot capture/recovery
  - Test fallback chains
  - Test feature flag behavior
- [ ] Create `tests/integration/my-kv-enrichment-harness.test.mjs`:
  - Simulate full enrichment flow with failures
  - Verify state machine progression
  - Verify promotion gates blocking bad data
  - Verify snapshot recovery on corruption
- [ ] Verify 100% pass

**Success Criteria:**
- 30+ state machine tests passing
- Integration flows validated
- Enrichment protection comprehensive

---

## Phase 4 (Continued): Scope & Variant Hardening (5 tasks)

### 4.7: Implement strict scope validation mode
- [ ] Create `src/config/kv-scope-validator.mjs`:
  - `StrictScopeValidator` class:
    - `validateUserScope(email, siteId, readKey)` — ensure email matches key
    - `validateTenantScope(siteId, readKey)` — ensure no user data leaks
    - `validateVariantScope(email, variant, readKey)` — ensure variant matches
  - Feature flag: `FF_MY_PATH_STRICT_SCOPE_VALIDATION` (off by default)
  - In strict mode: reject reads outside scope, log scope violations
  - In lenient (default): warn and allow (backward compatible)
- [ ] Add configuration: `STRICT_SCOPE_VALIDATION_COHORT` (empty by default, can be email regex)

**Success Criteria:**
- Scope validator working
- Can identify cross-tenant reads
- Feature flag controls strictness
- Cohort scoping for pilot rollout

---

### 4.8: Gate unscoped fallback reads
- [ ] Audit all unscoped fallback reads (legacy paths):
  - Find all reads of `latest-consolidated`, `latest-insights`, etc. without email prefix
  - Document current usage in shared modules
- [ ] Create fallback gate in read wrapper:
  - Feature flag: `FF_MY_PATH_GATE_UNSCOPED_FALLBACK` (off by default)
  - When on: require explicit scope marker or deny (empty read)
  - When off: allow legacy unscoped reads (backward compatible)
- [ ] Update cockpit-data-api and recommendations-api to use scoped keys where possible
- [ ] Add telemetry: count of unscoped fallback reads

**Success Criteria:**
- All unscoped reads identified and gated
- Feature flag controls behavior
- Telemetry shows usage patterns
- Ready for sunset plan

---

### 4.9: Enforce precompute variant strictness
- [ ] Create `src/config/kv-precompute-strictness.mjs`:
  - `PrecomputeVariantValidator` class:
    - `validateVariantMatch(key, expectedVariant)` — ensure precompute matches site+days
    - `rejectMismatched(key, providedVariant, storedVariant)` — log and reject stale cross-site
  - Feature flag: `FF_MY_PATH_PRECOMPUTE_VARIANT_STRICT` (off by default)
  - When on: reject precompute if variant doesn't match (force recompute)
  - When off: serve with warning (current behavior)
- [ ] Apply to recommendations-api precompute cache reads
- [ ] Telemetry: rejection count, recompute-forced metrics

**Success Criteria:**
- Variant validation working
- Feature flag controls enforcement
- Can measure impact of strict mode
- Recommendations latency tracked

---

### 4.10: Create scope & variant test suite for Phase 4
- [ ] Create `tests/unit/my-kv-scope-and-variant.test.mjs`:
  - Test scope validation (user, tenant, variant)
  - Test unscoped fallback gating
  - Test precompute variant strictness
  - Test feature flag behavior
- [ ] Create `tests/integration/my-kv-scope-isolation.test.mjs`:
  - Simulate two users on same tenant
  - Verify no scope bleed
  - Simulate variant mismatch
  - Verify rejection/recompute
- [ ] Verify 100% pass

**Success Criteria:**
- 20+ scope/variant tests passing
- Cross-tenant isolation verified
- Variant enforcement validated

---

## Summary of Deliverables

| Phase | Deliverable | Files | Tests | Feature Flags |
|-------|-------------|-------|-------|---------------|
| 0 | Baseline, freeze, monitoring | 4 files | 10 tests | none |
| 1 | Registry, wrappers, contract | 8 files | 20 tests | none (always on) |
| 2 | Provenance, telemetry, parity | 5 files | 15 tests | none (always on) |
| 3 | Dual-write, dual-read, migration | 6 files | 25 tests | 3 flags |
| 4 | State machine, protection, scoping | 9 files | 50 tests | 6 flags |
| **TOTAL** | | **32 files** | **120 tests** | **9 feature flags** |

---

## System Engineering Best Practices Applied

✅ **Centralized constants/config** — Single source of truth in `my-kv-keys.mjs`, `kv-telemetry.mjs`, etc.
✅ **Modular, reusable components** — Separate classes for write wrapper, read wrapper, state machine, etc.
✅ **Resilience/fail-safe behavior** — Fallback chains, graceful degradation, last-good snapshots
✅ **Clear boundaries** — Extraction (telemetry), analysis (parity), orchestration (state machine), rendering (wrapper)
✅ **Phase-gated execution** — Feature flags on every risky change; pilot cohorts supported
✅ **Anti-scope-creep** — Phases 0-4 fully scoped; Phase 5-8 deferred
✅ **Focused tests & error checks** — Unit + integration + contract tests; error classification
✅ **White-label safe** — Scope validation, isolation gates, per-tenant cohort rollout

---

## Implementation Order
1. **Phase 0** (Days 1-2): Baseline & monitoring foundation
2. **Phase 1** (Days 3-4): Registry & wrappers (non-breaking)
3. **Phase 2** (Days 5-6): Provenance & telemetry (observability)
4. **Phase 3** (Days 7-8): Dual-write/read shadow mode (parity validation)
5. **Phase 4** (Days 9-10): State machine, scoping, protection (hardening complete)

All code changes integrated with feature flags. Cutover ceremony required after each phase validation.

