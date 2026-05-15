# Copilot View Empty HTML Rendering — Issue Analysis

## Executive Summary

The Copilot view can render **valid but empty HTML sections** when upstream data loads fail silently. The architecture uses defensive initialization (all data defaults to `null`/`[]`), and each failed KV/DB read is wrapped in `try-catch` that logs warnings but does **not propagate the error**. The view then renders successfully with minimal/placeholder content rather than alerting that data was unavailable.

---

## Issues Found

### 1. **Silent Failure in Data Loading Pipeline** ⚠️ HIGH PRIORITY
**File**: [src/api/user-cockpit-handler.mjs](src/api/user-cockpit-handler.mjs#L1588-L1850)

**Issue**: Nine separate data-fetch try-catch blocks each initialize to null/empty and silently fail:
```javascript
let outboundStats = null;
let agentQueue = [];
let agentLedger = [];
let recommendationOutcomes = null;
let automationPolicy = null;
```

Each is loaded with `try-catch` that logs `.warn()` but **does not store a flag** indicating whether the load succeeded. The rendering pipeline has **no way to know** if this data was unavailable vs. empty.

**Example failure paths**:
- [Line 1762](src/api/user-cockpit-handler.mjs#L1762): `getEffectivenessSummary()` fails → `impactData` stays `null`
- [Line 1791-1792](src/api/user-cockpit-handler.mjs#L1791-L1792): Agent queue/ledger fetch fails → remain `[]`
- [Line 1813](src/api/user-cockpit-handler.mjs#L1813): Outcome summary query fails → stays `null`
- [Line 1849](src/api/user-cockpit-handler.mjs#L1849): Outbound stats query fails → stays `null`

**Impact on Copilot View**:
- `buildCopilotView()` calls `_buildLoopProofSummary()` with potentially all-null inputs
- `loopProof` object is created with default values even if all sources failed
- All five component builders (`buildAnxietyBoard`, `buildDualJourneyMap`, etc.) render gracefully with empty/default data

---

### 2. **No Data Availability Flag in loopProof** ⚠️ MEDIUM PRIORITY
**File**: [src/api/user-cockpit-handler.mjs](src/api/user-cockpit-handler.mjs#L136-L300)  
**Related**: [src/visualization/cockpit/components/copilot-view.mjs](src/visualization/cockpit/components/copilot-view.mjs)

**Issue**: The `_buildLoopProofSummary()` function builds a normalized summary but **has no way to indicate** whether input data was successfully loaded or defaulted:

```javascript
function _buildLoopProofSummary({
  siteDomain,
  userEmail,
  outboundStats,        // Could be null (load failed) or { funnel: {} } (no activity)
  agentQueue,            // Could be [] (empty) or [] (load failed)
  agentLedger,           // Could be [] (empty) or [] (load failed)
  recommendationOutcomes, // Could be null (no outcomes) or null (load failed)
  impactData,            // Could be null (no data) or null (load failed)
  governanceSlo,         // Could be null (load failed)
}) {
  // No way to distinguish success from failure
  // Always returns a well-formed object
}
```

**Problematic defaults**:
```javascript
// buildCopilotView sees this and renders valid sections:
loopProof = {
  loopStatus: 'observing',           // Default when no proof data
  humanControls: [],                 // Default when no controls defined
  dispatch: { pendingApprovals: 0 }, // Default when outboundStats=null
  execution: { funnel: {...} },      // Default funnel even if all counts are 0
  learning: {
    priorUpdated: false,             // Default when no governance/ledger
    calibrationDelta: 0,             // Always 0 when no outcomes
    governanceDecisions: 0,
    evidenceState: 'pending',        // Default when no evidence loaded
  },
  outcome: {
    recommendationOutcomes: null,    // Null when load failed
    impactCheckIns: 0,               // 0 when impactData=null
  },
}
```

---

### 3. **Copilot View Builders Have No Empty-Data Guard** ⚠️ MEDIUM PRIORITY
**File**: [src/visualization/cockpit/components/copilot-view.mjs](src/visualization/cockpit/components/copilot-view.mjs)

**Issue**: All five section builders render **even when their input data is empty**. None check if the data was actually loaded.

#### 3a. `buildAnxietyBoard(d)` — Renders 8 Questions (Lines 152–199)
```javascript
function buildAnxietyBoard(d) {
  const kpis = d.kpis || {};          // Falls back to {} if null
  const proof = d.loopProof || {};    // Falls back to {} if null
  const funnel = proof.execution?.funnel || {};

  const signals = {
    impressions: { value: num(kpis.impressions).toLocaleString(), ... },
    // Always renders even if all values are 0 or undefined
  };

  return `<section class="cp-panel cp-anxiety-board" ...>
    ${FOUNDER_ANXIETIES.map((a) => {
      const sig = signals[a.dataKey] || { value: '—', ... };
      // Renders 8 rows with fallback '—' for missing data
    }).join('')}
  </section>`;
}
```
**Problem**: If `d.kpis` and `d.loopProof` are both empty/null, renders 8 rows of zeros and dashes.  
**No guard**: No check like `if (!hasProof || !hasKPIs) return '';`

#### 3b. `buildDualJourneyMap(d)` — Renders 6 Stage Boxes (Lines 200–247)
```javascript
function buildDualJourneyMap(d) {
  const proof = d.loopProof || {};
  const activeIndex = statusToIndex[proof.loopStatus] || 1;  // Defaults to stage 1

  return `<section class="cp-panel cp-journey-map" ...>
    ${DUAL_JOURNEY_STAGES.map((stage) => {
      // Always renders all 6 stages; defaults to stage 1 active
    }).join('')}
  </section>`;
}
```
**Problem**: Always renders even if `proof.loopStatus` is undefined or all stages have null data.

#### 3c. `buildSteeringPanel(d)` — Renders Control Panel (Lines 249–305)
```javascript
function buildSteeringPanel(d) {
  const proof = d.loopProof || {};
  const controls = Array.isArray(proof.humanControls) ? proof.humanControls : [];

  if (!controls.length) {
    return `<section class="cp-panel cp-steering" ...>
      <p class="cp-empty">No steering actions available yet. The agent is still gathering signals.</p>
    </section>`;
  }
  // ... renders control grid
}
```
**This one is OK**: Has a guard for empty `controls`, shows placeholder message.  
**But**:  
- If `proof.humanControls` is not defined in `loopProof`, this guard works.  
- However, if `humanControls` is missing because loopProof is null → `proof = {}` → `controls = []` → shows placeholder ✓

#### 3d. `buildEmotionalProof(d)` — Renders Proof Transitions (Lines 308–381)
```javascript
function buildEmotionalProof(d) {
  const proof = d.loopProof || {};
  const funnel = proof.execution?.funnel || {};
  const outcomes = proof.outcome?.recommendationOutcomes || d.recommendationOutcomes || {};

  // Build transitions array — only added if funnel values > 0
  const hasProof = transitions.length > 0 || num(outcomes.improved) > 0 || smallWins.length > 0;

  return `<section ...>
    ${hasProof ? `<ol class="cp-proof-list">...</ol>` : `<p class="cp-empty">Proof accumulates...</p>`}
  </section>`;
}
```
**This one is OK**: Has `hasProof` guard and shows placeholder when no proof data.

#### 3e. `buildFlywheelPanel(d)` — Renders 3 Gauges (Lines 382–435)
```javascript
function buildFlywheelPanel(d) {
  const kpis = d.kpis || {};
  const proof = d.loofProof || {};
  const outcomes = proof.outcome?.recommendationOutcomes || d.recommendationOutcomes || {};

  const persistenceScore = Math.min(100, (learningActive ? 50 : 0) + ...);
  const payoffScore = totalOutcomes > 0 ? pct(...) : 0;
  const presenceScore = Math.round((positiveDelta / 3) * 100);

  // Always renders 3 gauges even if all scores are 0
  return `<section ...>
    ${gauges.map((g) => {
      // Renders all 3 gauges with their scores (0–100%)
    }).join('')}
  </section>`;
}
```
**Problem**: Always renders 3 gauges. If all inputs are null/empty, all scores = 0, but section still renders.

---

### 4. **Missing Root-Level Null Check for loopProof** ⚠️ LOW PRIORITY
**File**: [src/visualization/cockpit/cockpit-renderer.mjs](src/visualization/cockpit/cockpit-renderer.mjs#L794)

**Issue**: In `computeCockpitData()`, loopProof is set to the computed result or null:
```javascript
loopProof: loopProof || null,
```

But there's **no check** to see if it should have been populated and wasn't.

**Impact**: If all upstream fetches fail in user-cockpit.mjs, the handler still calls `_buildLoopProofSummary()` with all-null args and produces a valid loopProof object. The renderer has **no way to know** it should be an error state.

---

### 5. **Copilot View Always Included Unconditionally** ⚠️ MEDIUM PRIORITY
**File**: [src/visualization/cockpit/cockpit-html-refactored.mjs](src/visualization/cockpit/cockpit-html-refactored.mjs#L354)

**Issue**: The Copilot view is always rendered:
```javascript
${buildCopilotView(d)} +  // Line 354 — no conditional guard

<!-- view-copilot renders regardless of whether loop proof loaded -->
```

**Result**: Even if all the upstream data failed, the copilot view section renders with:
- Empty/default anxiety board (8 questions with "—" or 0 values)
- Default stage map (always showing stage 1 active)
- Empty steering panel (placeholder message)
- No proof transitions (placeholder message)
- Empty flywheel (3 gauges at 0%)

**User sees**: A complete-looking view with no data, no error indicator, no "retry" link, no "data unavailable" message.

---

## Pattern Summary

| Issue | Root Cause | Impact | Severity |
|-------|-----------|--------|----------|
| Try-catch silent fails | No error flag stored after load failure | Renderer can't distinguish "no data" from "load failed" | 🔴 HIGH |
| No data availability tracking | `_buildLoopProofSummary()` has no "success" flag | Renders default-value summaries when inputs were null | 🟡 MEDIUM |
| `buildAnxietyBoard` renders zeros | No check for `if (no KPI data)` | Shows 8 questions with 0 or "—" even when data unavailable | 🟡 MEDIUM |
| `buildFlywheelPanel` renders zeros | No check for `if (all scores = 0)` | Shows 3 gauges at 0% when data unavailable | 🟡 MEDIUM |
| Copilot view always included | No conditional guard in HTML template | Complete-looking empty view renders silently | 🟡 MEDIUM |

---

## Recommendations

### Immediate Fixes

1. **Add a `_dataLoadSucceeded` flag to loopProof**:
   ```javascript
   // In user-cockpit-handler.mjs
   let loopProofDataAvailable = {
     hasAgentData: false,
     hasOutboundStats: false,
     hasOutcomeData: false,
     hasImpactData: false,
     hasGovernanceData: false,
   };
   
   // Track which loads succeeded:
   try {
     agentQueue = ...;
     agentLedger = ...;
     agentCumulativeImpact = ...;
     loopProofDataAvailable.hasAgentData = true;
   } catch {
     // log
   }
   
   // Pass to buildLoopProofSummary:
   loopProof: _buildLoopProofSummary({
     ...inputs,
     _dataLoadSucceeded: loopProofDataAvailable,
   }),
   ```

2. **Add guards to each builder**:
   ```javascript
   export function buildCopilotView(d) {
     const hasLoopProof = d.loopProof?._dataLoadSucceeded?.any;
     
     if (!hasLoopProof) {
       return `<!-- COPILOT VIEW (DATA UNAVAILABLE) -->
   <section class="view view-copilot active" ...>
     <div class="cp-empty-state">
       <p>Agent insights are loading. Check back in a moment.</p>
       <button data-action="refreshCopilot">Refresh</button>
     </div>
   </section>`;
     }
     
     return `<!-- normal rendering -->`;
   }
   ```

3. **Guard individual section renders**:
   ```javascript
   function buildFlywheelPanel(d) {
     const hasProofData = d.loopProof?._dataLoadSucceeded?.any;
     if (!hasProofData) return '';  // Omit section if data unavailable
     // ... normal rendering
   }
   ```

### Medium-Term Fixes

1. **Use a "data health" indicator** (similar to data-attribution-footer):
   - Show a warning banner if key data sources failed
   - Link to refresh/retry action
   - Prevents confusion when empty sections render

2. **Implement a `<Fallback>` error boundary** in client JS:
   - Monitor for missing data in `__cockpitData` payload
   - Show user-facing message if critical sections are missing
   - E.g., "Agent insights unavailable — try refreshing"

3. **Log a structured error event**:
   ```javascript
   if (loopProofDataAvailable.someFailure) {
     logJourneyEvent(env, userEmail, 'COPILOT_DATA_LOAD_PARTIAL', {
       hasAgentData: loopProofDataAvailable.hasAgentData,
       hasOutboundStats: loopProofDataAvailable.hasOutboundStats,
       // ...
     });
   }
   ```

---

## Files to Update

- **[src/api/user-cockpit-handler.mjs](src/api/user-cockpit-handler.mjs)** — Add `_dataLoadSucceeded` tracking flags
- **[src/visualization/cockpit/components/copilot-view.mjs](src/visualization/cockpit/components/copilot-view.mjs)** — Add guards to `buildAnxietyBoard` and `buildFlywheelPanel`; respect `_dataLoadSucceeded` in main export
- **[src/visualization/cockpit/cockpit-renderer.mjs](src/visualization/cockpit/cockpit-renderer.mjs)** — Pass through data-load flags in payload
- **[src/visualization/cockpit/cockpit-html-refactored.mjs](src/visualization/cockpit/cockpit-html-refactored.mjs)** — Add conditional guard around copilot view include

---

## Testing Strategy

1. **Unit test**: Mock all data-fetch failures in user-cockpit-handler; verify `_dataLoadSucceeded` has correct flags
2. **Integration test**: Render copilot view with all-null loopProof; verify empty-state or conditional rendering works
3. **E2E test**: Deploy with DB/KV issues; verify copilot view either omits sections or shows error state (not blank content)
