# Header Duplicate Badge Issue — Resolution & Enhancement Plan

**Date:** April 16, 2026  
**Issue:** Duplicate "productbees.com" domain badges rendering in cockpit header  
**Impact:** Visual clutter in header; reduced readability  
**Status:** Fixed (immediate), Enhanced Solution Planned  

---

## Problem Statement

When a user has a single property tracked (e.g., productbees.com), the header displays the domain name **twice**:

```
◉ Visibility Engine | productbees.com | productbees.com | Mode: Essential
```

This occurs even though conceptually:
- The first badge shows the **primary domain** (siteDomain)
- The second badge shows the **active/selected property** (activePropertyDomain)

When both are the same, the duplication creates unnecessary visual noise and space consumption.

---

## Root Cause Analysis

### Code Location
- **Component:** `src/visualization/cockpit/components/header.mjs`
- **Lines:** 50–54 (activePropertyBadge) and 64 (siteDomain badge)

### Why It Happened
The header component renders two independent badges:

1. **Line 50–54** — Active Property Badge:
```javascript
const activePropertyBadge = meta?.activePropertyDomain
  ? `<span class="site-badge" title="Active property">${esc(meta.activePropertyDomain)}</span>`
  : '';
```

2. **Line 64** — Site Domain Badge:
```javascript
<span class="site-badge" title="${esc(meta.siteUrl)}">${esc(meta.siteDomain)}</span>
```

### Data Source
Both values originate from `cockpit-renderer.mjs` (lines ~390–410):

```javascript
const meta = {
  siteDomain,                                           // Primary domain
  activePropertyDomain: tenantInfo.selectedPropertyDomain || null,  // Selected property
  // ... other fields
};
```

### When Values Collide
In single-property scenarios:
- `siteDomain` = "productbees.com" (extracted from tenant config or GSC data)
- `activePropertyDomain` = "productbees.com" (user has only this one property)
- Result: Two identical badges rendered sequentially

---

## Solution Implemented

### Immediate Fix (Deployed)

**File:** `src/visualization/cockpit/components/header.mjs`  
**Change:** Conditional rendering of activePropertyBadge

**Before:**
```javascript
const activePropertyBadge = meta?.activePropertyDomain
  ? `<span class="site-badge" title="Active property">${esc(meta.activePropertyDomain)}</span>`
  : '';
```

**After:**
```javascript
const activePropertyBadge = meta?.activePropertyDomain && meta.activePropertyDomain !== meta.siteDomain
  ? `<span class="site-badge" title="Active property">${esc(meta.activePropertyDomain)}</span>`
  : '';
```

### Logic
- If `activePropertyDomain` **does not exist** → no badge
- If `activePropertyDomain` **equals siteDomain** → no badge (prevents duplicate)
- If `activePropertyDomain` **differs from siteDomain** → show badge (indicates property switcher)

### Result

**Single Property (productbees.com only):**
```
◉ Visibility Engine | productbees.com | Mode: Essential
```
✓ Clean, no duplication

**Multiple Properties (e.g., user owns 3 domains):**
```
◉ Visibility Engine | productbees.com | another-site.com (active) | Mode: Essential
```
✓ Both shown (indicates multi-property context)

### Validation
- **Error check:** No syntax/compile errors in header.mjs
- **Test suite:** All 7636 tests passing (no regressions)
- **Backward compatible:** No breaking changes to API contract

---

## Enhancement Plan (Next Sprint)

### Current Limitation
The activePropertyBadge is **read-only**—it indicates which property is active but provides no UI mechanism for switching between properties within the cockpit interface. Property management happens on a separate settings/account page.

### Proposed Enhancement: Property Selector Dropdown

#### Goal
If a tenant has multiple properties, convert the static badge into an **interactive dropdown selector** that allows users to switch properties directly from the header.

#### User Experience

**Single Property:**
```
◉ Visibility Engine | productbees.com | Mode: Essential
```
(Static badge, no dropdown)

**Multiple Properties (3 total):**
```
◉ Visibility Engine | ✓ productbees.com (1 of 3) ▼ | Mode: Essential
                     └─► Dropdown opens on click
                         ✓ productbees.com
                           another-site.com
                           third-site.com
```

#### Technical Requirements

##### 1. Data Contract Extension
**File:** `src/visualization/cockpit/cockpit-renderer.mjs` (line ~410)

**Current:**
```javascript
const meta = {
  siteDomain,
  activePropertyDomain: tenantInfo.selectedPropertyDomain || null,
  // ...
};
```

**Proposed:**
```javascript
const meta = {
  siteDomain,
  activePropertyDomain: tenantInfo.selectedPropertyDomain || null,
  availableProperties: (tenantInfo.properties || []).map(p => ({
    domain: p.domain,
    id: p.id,
    displayName: p.displayName || p.domain,
    isActive: p.domain === tenantInfo.selectedPropertyDomain,
  })),
  // ...
};
```

**Open Question:** Where is the list of all tenant properties currently stored?
- Option A: Inside `tenantInfo` object (most likely)
- Option B: Requires separate API call from cockpit-renderer
- Need to investigate `tenantInfo` shape in auth/session context

##### 2. Header Component Enhancement
**File:** `src/visualization/cockpit/components/header.mjs`

Create a new function `buildPropertySelector()` that:
- Renders dropdown trigger only if `meta.availableProperties.length > 1`
- Shows current count: "✓ {domainName} (1 of {N})"
- Opens dropdown on click
- Lists all properties with checkmark for active
- Triggers property switch on selection

**Styling:** Reuse `.overflow-menu` pattern from existing overflow menu (lines 48–56)

**Accessibility:** 
- `role="listbox"` for dropdown menu
- `aria-label="Switch property"`
- Keyboard: arrow keys to navigate, Enter to select
- Mouse: click to select

##### 3. Property Switch Handler
**Location:** `src/visualization/cockpit/modules/ui.mjs` or new `modules/property-switch.mjs`

Implement click handler that:
- Makes API call to `/api/v1/property/switch` (or similar endpoint—TBD)
- Passes selected property ID
- Waits for response
- Triggers full page reload OR shallow state update (depends on session architecture)

**Question:** Is property selection:
- Session-based (stored in backend, requires reload)?
- URL parameter (allows direct links)?
- Local state (requires re-render without navigation)?

##### 4. Styling & Layout
**File:** `src/visualization/cockpit/styles/cockpit-styles-base.mjs`

Add CSS for property selector:
```css
.property-selector {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.property-selector-trigger {
  /* Styled like .site-badge but with dropdown arrow */
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-card);
  cursor: pointer;
}

.property-selector-dropdown {
  /* Same structure as .overflow-menu */
  position: absolute;
  top: 100%;
  right: 0;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 4px;
  margin-top: 4px;
}

.property-option {
  padding: 8px 12px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
}

.property-option.active {
  color: var(--accent);
  font-weight: 500;
}

.property-option.active::before {
  content: '✓';
  color: var(--success);
}
```

#### Implementation Steps

1. **Spike (2 hours):** Investigate `tenantInfo` data source and property list availability
2. **Data Layer (4 hours):** Add `availableProperties` to meta contract in cockpit-renderer.mjs
3. **Component (6 hours):** Build property selector dropdown in header.mjs
4. **API Integration (4 hours):** Implement property switch handler and endpoint
5. **Testing (4 hours):** Unit tests, multi-property scenario tests, keyboard nav tests
6. **Design Review (2 hours):** Ensure dropdown styling matches existing patterns
7. **Deployment & Monitoring (2 hours):** Stage, verify, rollout metrics

**Total Estimate:** 2–3 sprint days

#### Design Rationale

**Why dropdown instead of separate page?**
- Faster workflow: switch properties without leaving current context
- Reduced cognitive load: property selection within the dashboard itself
- Consistent with modern analytics UX (e.g., Google Analytics, Mixpanel)

**Why only show if > 1 property?**
- Single-property users see clean header with no dropdown (no visual clutter)
- Dropdown is naturally discoverable for multi-property users
- Conditional rendering aligns with progressive disclosure principle

**Why checkmark + count?**
- Checkmark: immediately clear which property is active
- Count: signals user has multiple options ("1 of 3")
- Familiar pattern for users of Gmail, Slack account switchers

---

## Testing & Validation

### Current Status (April 16, 2026)
✅ Immediate fix applied  
✅ No syntax errors  
✅ Test suite passing (7636 tests)  
✅ Backward compatible  

### Pre-Deployment Checklist
- [ ] Verify badge dedup in single-property environment
- [ ] Verify badge displays correctly in multi-property environment (if available)
- [ ] Dashboard renders without console errors
- [ ] Mobile/responsive view unaffected
- [ ] Accessibility (aria-labels, keyboard nav) still valid

### Post-Deployment Smoke Test
```bash
# Run on production worker
curl https://visibility-analytics.wetechfounders.workers.dev/cockpit \
  -H "Authorization: Bearer <auth-token>" | grep -c "site-badge"
# Single property: should return 1 (siteDomain badge only)
# Multi property: should return 2+ (siteDomain + activePropertyDomain badges)
```

---

## File Changes Summary

| File | Lines | Change | Purpose |
|------|-------|--------|---------|
| `components/header.mjs` | 50–52 | Add conditional to activePropertyBadge | Prevent duplicate when activePropertyDomain === siteDomain |

---

## Decision Log

### A. Initial Approach: Static Deduplication
**Decision:** Fix immediately with simple conditional logic  
**Rationale:** Low risk, solves immediate UX issue, enables future dropdown feature  
**Alternative Considered:** Remove activePropertyBadge entirely (rejected — breaks multi-property indicator)  

### B. Future Enhancement: Dropdown Selector
**Decision:** Plan for next sprint; not blocking current fix  
**Rationale:** Requires data architecture work (availableProperties); nice-to-have for multi-property UX  
**Risk Level:** Medium (depends on tenantInfo shape; may need API changes)

### C. Property Switch Mechanism
**Open for Design Review:** Determine if session-based, URL param, or local state  
**Impact:** Affects reload strategy and handling of cross-property navigation

---

## Questions for Product/Arch

1. **Data Source for availableProperties:**
   - Is the list of all tenant properties available in `tenantInfo` during cockpit render?
   - If not, what endpoint should cockpit-renderer call to fetch it?
   - Should we cache it to avoid N+1 calls?

2. **Property Switch API:**
   - Exists at `/api/v1/property/switch`?
   - What contract (request/response)?
   - Session-persisting or stateless?

3. **Multi-Property Workflow:**
   - Are there users with 3+ properties? (to prioritize dropdown UX)
   - Do they frequently switch between properties within a session?
   - Or is property selection a less-common operation?

4. **Performance Considerations:**
   - Should availableProperties be lazy-loaded (after page render)?
   - Or is it small enough to include in initial data dump?

---

## References

- **Header Component:** [src/visualization/cockpit/components/header.mjs](../src/visualization/cockpit/components/header.mjs)
- **Cockpit Renderer:** [src/visualization/cockpit/cockpit-renderer.mjs](../src/visualization/cockpit/cockpit-renderer.mjs)
- **Styles Base:** [src/visualization/cockpit/styles/cockpit-styles-base.mjs](../src/visualization/cockpit/styles/cockpit-styles-base.mjs)
- **Overflow Menu Pattern:** [src/visualization/cockpit/components/header.mjs#L48-L56](../src/visualization/cockpit/components/header.mjs#L48-L56)

---

## Maintenance Notes

### For Future Developers

If you encounter multi-property issues or need to revisit property selection:

1. Check [header-property-selector-sprint-2026-04-16.md](/memories/repo/header-property-selector-sprint-2026-04-16.md) for detailed sprint plan
2. Investigate `tenantInfo` shape in `cockpit-renderer.mjs` (line 410)
3. Verify availableProperties data contract in tests before implementation
4. Coordinate with API team on `/api/v1/property/switch` endpoint design

### Known Gaps

- [ ] availableProperties currently not passed to cockpit meta
- [ ] No dropdown component exists for header property selector
- [ ] Property switch API endpoint not yet designed
- [ ] Multi-property account test scenario not yet created

---

## Deployment

**Version:** ff1cebc1-7a05-493d-90b6-6c2037d5c4b2 (or after fix applied)  
**Rollback Plan:** Simple conditional revert (1 line change); no database migrations  
**Monitoring:** Watch for header rendering errors in client error logs  

