# Phase 2A: KV Infrastructure Validation (2026-04-25)

## Mission
Prove that runtime KV operations and CLI operations are using identical namespaces, validate TTL policies, and establish diagnostic envelope for all KV writes.

## Strategic Questions
1. **Namespace Identity**: Are runtime and CLI operations reading/writing to the same KV namespace?
2. **TTL Coherence**: Are all TTL values aligned with usage patterns (tokens 15m, sites 4h, consolidated 24h)?
3. **Write Consistency**: Is every KV write recorded with source, timestamp, requestId for auditability?
4. **Lock Contention**: Does Durable Object locking prevent race conditions in extraction?
5. **Stale Serving**: Does stale-while-revalidate properly serve expired data with freshness markers?

---

## Task 2A.1: Runtime-vs-CLI Namespace Identity Proof

### Problem Statement
CLI KV operations may be using a different namespace than runtime, causing apparent state divergence. Need to prove they're identical.

### Validation Strategy

#### Step 1: Capture Runtime Write Metadata
- Run `/admin/my-diagnostic` with forceRefresh=true
- Capture response with all fields
- Extract: requestId, timestamp, email, siteUrl, outcome
- Note the exact time of the write

**Expected output**:
```json
{
  "checkedAt": "2026-04-25T14:32:15.123Z",
  "refresh": {
    "triggered": true,
    "outcome": "success|partial|hard-fail",
    "probe": { ... }
  }
}
```

#### Step 2: CLI Read Within 5 Seconds
- Immediately run: `wrangler kv:key get user:clodoprod@gmail.com:latest-consolidated`
- Capture the response including expiration TTL
- Extract: schemaVersion, cachedAt, refreshedAt timestamps

**Expected output**:
```json
{
  "data": {
    "gsc": {
      "_meta": {
        "fetchedAt": "2026-04-25T14:32:14.456Z"
      }
    }
  },
  "cachedAt": 1745084535123
}
```

#### Step 3: Timestamp Comparison
- Compare runtime checkedAt vs CLI cachedAt
- Diff should be < 5 seconds (accounting for network/processing time)
- If diff > 5s: namespace mismatch suspected
- If diff < 5s: runtime and CLI use same namespace ✓

#### Step 4: Metadata Chain
- Document: environment ID, KV binding name, wrangler.toml namespace ID
- Verify wrangler.toml setting: `kv_namespaces = [{binding = "KV_ANALYTICS", id = "..."}]`
- Cross-check: does CLI output mention the same namespace ID?

### Pass Criteria
- [ ] Runtime write timestamp and CLI read timestamp within 5 seconds
- [ ] KV value is readable immediately after runtime write
- [ ] No "not found" errors during CLI read (within 5s window)
- [ ] Namespace ID in wrangler.toml matches runtime binding
- [ ] All subsequent operations use consistent namespace

### Evidence to Capture
- [ ] Screenshot/log of admin diagnostic response with timestamp
- [ ] Screenshot/log of wrangler CLI read output with TTL
- [ ] wrangler.toml KV namespace ID
- [ ] Timestamped comparison showing < 5s delta

**Implementation file**: [config/ttl.mjs](config/ttl.mjs) (TTL constants)  
**Reference**: [config/wrangler.toml](config/wrangler.toml) (KV namespace binding)

---

## Task 2A.2: KV Key Taxonomy Audit

### Problem Statement
Unknown key structure and orphaned/stale keys accumulating in KV. Need complete taxonomy.

### Key Inventory

#### User-Scoped Keys (prefix: `user:{email}`)
| Key | TTL | Purpose | Written By | Update Freq |
|-----|-----|---------|-----------|------------|
| `user:{email}:latest-consolidated` | 24h | Current GSC data + metadata | gsc-fetcher, admin-enrichment | On-demand or hourly |
| `user:{email}:oauth:gsc:tokens` | 15m | OAuth token (refresh token + access) | oauth-integration | On refresh or auto-refresh |
| `user:{email}:available-sites` | 4h | List of user's GSC sites | enrichment-entry, site-resolution | On-demand or daily |
| `user:{email}:selected-site` | 30d | User's last-selected site | enrichment-entry, settings-handler | On user selection |

#### Tenant-Scoped Keys (prefix: `{tenantId}`)
| Key | TTL | Purpose | Written By | Update Freq |
|-----|-----|---------|-----------|------------|
| `{tenantId}:oauth:gsc:tokens` | 15m | Legacy tenant-level tokens | oauth-integration (fallback) | On refresh |
| `{tenantId}:site-index` | 7d | Cached GSC sites for tenant | admin dashboard | On-demand |

#### Validation Tasks

##### T2A.2.1: User-Scoped Key Completeness
- [ ] Check for user:clodoprod@gmail.com:latest-consolidated (should exist)
- [ ] Check for user:clodoprod@gmail.com:oauth:gsc:tokens (should exist)
- [ ] Check for user:clodoprod@gmail.com:available-sites (should exist)
- [ ] Check for user:clodoprod@gmail.com:selected-site (should exist)
- [ ] Check for any orphaned user:{email}:* keys (should be cleaned up)

**Command**:
```bash
wrangler kv:key list --prefix user:clodoprod@gmail.com: | sort
# Expected: 4 keys as listed above, no orphans
```

##### T2A.2.2: Tenant-Scoped Key Status
- [ ] Identify tenant ID from context
- [ ] Check for {tenantId}:oauth:gsc:tokens (legacy path, may be present)
- [ ] Document if legacy tokens are still being read (deprecated path)
- [ ] Verify migration from tenant-scoped to user-scoped tokens

**Command**:
```bash
wrangler kv:key list --prefix $TENANT_ID | head -20
```

##### T2A.2.3: Key Value Structure Validation
- [ ] Read each user-scoped key and inspect structure
- [ ] consolidated key should have: data.gsc._meta with queryDiagnostics
- [ ] token key should have: encryptedTokens or tokens object
- [ ] available-sites key should be array of site objects
- [ ] selected-site key should be string (URL)

**Command**:
```bash
wrangler kv:key get user:clodoprod@gmail.com:latest-consolidated | jq 'keys'
# Expected: ["data", "cachedAt", "siteUrl", "days", "source", ...]

wrangler kv:key get user:clodoprod@gmail.com:oauth:gsc:tokens | jq 'keys'
# Expected: ["tokens", "encryptedTokens", "refreshTokens", ...]

wrangler kv:key get user:clodoprod@gmail.com:available-sites | jq 'length'
# Expected: number > 0
```

---

## Task 2A.3: TTL Policy Coherence Audit

### Problem Statement
TTL values may be inconsistent with usage patterns, causing premature expiration or stale data serving.

### TTL Constants Review

**Current policy** (from [config/ttl.mjs](config/ttl.mjs)):
```javascript
export const TTL = {
  OAUTH_TOKEN: 15 * 60,           // 15 minutes
  CONSOLIDATED_DATA: 24 * 60 * 60, // 24 hours
  AVAILABLE_SITES: 4 * 60 * 60,   // 4 hours
  SELECTED_SITE: 30 * 24 * 60 * 60, // 30 days
  // ... others
};
```

### Validation Tasks

#### T2A.3.1: Token TTL Justification
- [ ] Token TTL = 15 minutes
- [ ] Rationale: OAuth access tokens typically valid 1 hour, refresh on-demand
- [ ] Validate: is /admin/my-diagnostic calling getAccessToken before 15m expires?
- [ ] Risk: if token expires before refresh, next request fails

**Recommendation**: Consider 30-minute token TTL with smart refresh logic:
```javascript
// Pseudo-code
if (tokenAgeSeconds > 10 * 60) { // Refresh if >10m old
  await oauth.refreshToken();
}
```

#### T2A.3.2: Consolidated Data TTL Justification
- [ ] Consolidated TTL = 24 hours
- [ ] Rationale: GSC data is daily aggregated, 24h cache reasonable
- [ ] Validate: is stale-while-revalidate serving data >24h old?
- [ ] Risk: if serving 2-day-old data without staleness marker

**Recommendation**: Verify staleness markers are set for >24h data

#### T2A.3.3: Available Sites TTL Justification
- [ ] Available sites TTL = 4 hours
- [ ] Rationale: Sites are rarely added/removed, 4h cache acceptable
- [ ] Validate: do users experience stale site list?
- [ ] Risk: newly added GSC property not visible for 4 hours

**Recommendation**: Consider admin-triggerable invalidation endpoint

#### T2A.3.4: Selected Site TTL Justification
- [ ] Selected site TTL = 30 days
- [ ] Rationale: User preference is stable, long TTL acceptable
- [ ] Validate: is user selection persisted correctly?
- [ ] Risk: user site selection lost after 30d if not refreshed

**Recommendation**: No change, long TTL appropriate for preferences

### Implementation Validation

**Command to audit current TTL on live keys**:
```bash
wrangler kv:key list --prefix user:clodoprod@gmail.com: | while read key; do
  echo "=== $key ==="
  wrangler kv:key get "$key" 2>&1 | grep -i expir || echo "No expiration visible"
done
```

---

## Task 2A.4: KV Write Diagnostic Envelope

### Problem Statement
KV writes lack audit trail, making it hard to debug who wrote what when.

### Proposed Diagnostic Envelope
Add to every KV write:
```javascript
{
  data: { ... actual payload ... },
  _meta: {
    writtenBy: string,        // e.g., "admin-enrichment:forceRefresh" or "render/dashboard/entry"
    writtenAt: number,        // Date.now()
    requestId: string,        // Unique request correlation ID
    edgeColo: string,         // c.req.headers.get('cf-ray') or similar
    userAgent: string,        // Truncated for privacy
    source: string,           // "live-gsc" | "cached-kv" | "fallback"
    schemaVersion: number,    // For versioning
  }
}
```

### Validation Tasks

#### T2A.4.1: Implement Diagnostic Envelope in stampConsolidatedPayload
**File**: [config/consolidated-cache.mjs](config/consolidated-cache.mjs)

```javascript
export function stampConsolidatedPayload(payload, metadata) {
  return {
    ...payload,
    _meta: {
      writtenBy: metadata?.source || 'unknown',
      writtenAt: Date.now(),
      requestId: metadata?.requestId || crypto.randomUUID?.(),
      schemaVersion: SCHEMA_VERSION,
      ...payload?._meta, // preserve existing _meta from fetch
    },
  };
}
```

#### T2A.4.2: Include Request ID in Admin Diagnostic Response
**File**: [src/render/admin/enrichment-entry.mjs](src/render/admin/enrichment-entry.mjs)

```javascript
// Generate at start of handleAdminMyDiagnostic
const requestId = c.req.headers.get('x-request-id') || crypto.randomUUID?.() || 'unknown';

// Pass through to refresh flow
const consolidatedData = await fetchGSCData(...);
const stamped = stampConsolidatedPayload({...}, { requestId, source: 'admin-enrichment:forceRefresh' });

// Include in response
return c.json({
  requestId,  // Add this field
  refresh: {
    ...
    probe: {
      _meta: { ...stamped._meta }  // Include write metadata
    }
  }
});
```

#### T2A.4.3: Validation Command
```bash
# Read a consolidated key and inspect _meta
wrangler kv:key get user:clodoprod@gmail.com:latest-consolidated | jq '{
  writtenBy: ._meta.writtenBy,
  writtenAt: ._meta.writtenAt,
  requestId: ._meta.requestId,
  schemaVersion: ._meta.schemaVersion,
  ageSeconds: ((now | floor) - (._meta.writtenAt / 1000))
}'
```

---

## Task 2A.5: Lock Contention and Concurrency Testing

### Problem Statement
Unknown whether extraction locks are working correctly or if race conditions exist.

### Validation Strategy

#### T2A.5.1: Concurrent Extraction Test
**Setup**: Two admin requests to /admin/my-diagnostic with forceRefresh=true

**Request 1**:
```bash
curl -X POST .../admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -d '{"email":"clodoprod@gmail.com", "forceRefresh":true}' &
```

**Request 2** (5 seconds later):
```bash
curl -X POST .../admin/my-diagnostic \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -d '{"email":"clodoprod@gmail.com", "forceRefresh":true}' &
```

**Expected behavior**:
- Request 1: Acquires lock, extraction runs, returns after ~3-5s with outcome=success
- Request 2: Waits for lock (response delayed 3-5s), gets retryAfter or cached result

**Failure modes**:
- Both requests complete immediately with outcome=success (no lock)
- Second request gets error (lock not released)
- Both requests interfere and produce corrupted data

#### T2A.5.2: Lock Metadata in Response
**Expected response fields** (if lock contention occurred):
```json
{
  "lock": {
    "wasWaiting": boolean,
    "acquiredAfterMs": number,
    "owner": string,
    "retryAfter": number
  }
}
```

#### T2A.5.3: Durable Object Inspection
**File**: [src/materialization/cockpit-extraction-state.mjs](src/materialization/cockpit-extraction-state.mjs)

**Validation**:
- [ ] Lock is user+site+days scoped (not global)
- [ ] Lock timeout is set (e.g., 30s to prevent deadlock)
- [ ] Lock is released on success/error
- [ ] Concurrent requests get retryAfter instead of blocking

---

## Task Summary Table

| Task | Status | Blocker | Owner | ETA |
|------|--------|---------|-------|-----|
| 2A.1: Namespace Identity Proof | Pending | Requires admin/CLI access | Phase 2 | Day 1 |
| 2A.2: KV Key Taxonomy Audit | Pending | CLI access | Phase 2 | Day 1 |
| 2A.3: TTL Policy Coherence | Ready | None | Phase 2 | Day 1 |
| 2A.4: Diagnostic Envelope | Ready to implement | None | Phase 2 | Day 2 |
| 2A.5: Concurrency Testing | Pending | Admin access | Phase 2 | Day 2 |

---

## Implementation Checklist

- [ ] Namespace identity proven with <5s write-read delta
- [ ] KV key taxonomy documented with inventory
- [ ] TTL policy reviewed and justified
- [ ] Diagnostic envelope implemented in stampConsolidatedPayload
- [ ] Request ID added to admin diagnostic response
- [ ] Concurrent extraction tested and no race conditions found
- [ ] Lock contention metrics captured in response
- [ ] Phase 2A sign-off: all infrastructure validated

---

## Next Phase (Phase 2B)
- Token Refresh State Machine
- Site Resolution Fallback Flow
- User-Facing Error Reason Codes

