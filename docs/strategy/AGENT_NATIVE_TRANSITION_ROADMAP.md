# Autonomous Visibility Execution Platform
## Jobs to Be Done, What Gets Completed, and Remaining Work

> **Date:** May 1, 2026 | **Maturity:** Features built (✅), Core loop incomplete (⏳), Visibility gap (🔴)
> **Codebase:** `d:\coding\clodo-dev-site\visibility-analytics`
> **Positioning options:** See `docs/growth/POSITIONING_DISCUSSION_OPTIONS.md`

---

## The Shift

**From:** "Here are recommendations a human should read and maybe act on"  
**To:** "The system autonomously improves visibility while I set the rules and measure the outcome"

The work is no longer on the visibility side. It's on:
1. **Execution reliability** — does the system actually take action?
2. **Outcome measurement** — did that action move the needle?
3. **Learning loop** — does the system recommend better actions next time based on what worked?

This is not an "SEO agent." This is an **autonomous execution platform with outcome feedback.** The agent is just the interface; the real value is the feedback loop.

---

## What's Done (Shipping This Week)

### Jobs Completed

| Job to Be Done | What Gets Completed | Code Location | Status |
|---|---|---|---|
| **"Let me delegate ranking improvements to something that won't break my site"** | Policy-gated autonomy: system proposes, humans set thresholds for auto-approval, audit trail on every action | `src/config/automation-policies.mjs`, `policy_decisions` D1 table, `src/agent/orchestrator.mjs` | ✅ Complete |
| **"Show me what you're about to do before you do it"** | Structured execution queue: PROPOSED → APPROVED → EXECUTING → COMPLETED with rollback snapshots | `src/agent/execution-queue.mjs`, KV `queue:*` | ✅ Complete |
| **"I want to know if my actions actually worked"** | Outcome recording on every action: baseline at action time, followup 7-14 days later, delta measured | `src/database/recommendation-outcomes-store.mjs`, D1 `recommendation_outcomes` table | ✅ Complete |
| **"Tell me which types of recommendations have historically worked"** | Outcome aggregation by type: "70% of title fixes improve CTR" | `src/analysis/opportunity-scorer.mjs` `applyOutcomeWeights()`, outcome feedback loop | ✅ Complete |
| **"Give me a brief of my site that I can paste to my team or agent"** | Distilled 3KB context of health + top issues + opportunities | `src/api/agent-context-distiller.mjs`, `/api/my/agent-context` endpoint | ✅ Complete |
| **"I want to see trends, not snapshots"** | Time-series snapshots stored daily, queryable by date range, shows health trajectory | `src/database/site-snapshot-store.mjs`, D1 `site_snapshots` table, `/api/my/site-history` | ✅ Complete |
| **"Let an external system (my CI/CD, an agent, my dev environment) make requests"** | Bearer token auth on all agent APIs, MCP server with 15 tools reachable from external agents | `src/api/agent-auth.mjs`, `src/agent/mcp/mcp-server.mjs`, `/api/agent/mcp` endpoint | ✅ Complete |
| **"Make action the default, not information"** | Work tab as default cockpit view, "Brief my agent" batch CTA, copy-agent-context on every recommendation | `src/visualization/cockpit/components/header.mjs`, `action-view.mjs` | ✅ Complete |

### Capabilities Shipped

- **Outcome tracking:** Every action has a recorded baseline and followup measurement
- **Outcome weighting:** Quick-wins scorer boosts recommendations from proven categories (×1.2), downweights failed patterns (×0.7)
- **Knowledge base:** 30+ days of site snapshots enables trend analysis and pattern detection
- **Policy gates:** Human sets auto-approval thresholds; system executes autonomously within bounds
- **Audit trail:** Every decision is visible in execution queue, with reversibility (rollback snapshots stored)

---

## What's Pending (Implementation Work)

These are blocking the visibility and effectiveness of what's already built.

### 1. Outcome Visibility Dashboard ⏳ PRIORITY: HIGH

**Job:** "Which recommendation types actually work? Stop recommending the ones that don't."

**What's missing:** Cockpit tab / modal showing recommendation outcomes aggregated by type.

**Required components:**
- Query `recommendation_outcomes` D1 table, group by `rec_type`, compute success rates (`improved / total`)
- New cockpit view: "Impact by Category"
- Show: Type | Total Acted On | % Improved | % Flat | % Declined | Trending (up/down)
- Link each to the underlying recommendations so user can drill down

**Implementation path:**
```
src/visualization/cockpit/components/outcome-summary.mjs (new)
- buildOutcomeSummary(recommendationOutcomes) → HTML card
- src/api/user-cockpit-handler.mjs → add getOutcomeSummary() call before payload assembly
- src/visualization/cockpit/cockpit-renderer.mjs → include outcome summary in rendering
- src/visualization/cockpit/components/header.mjs → add "Impact" nav tab
```

**Effort:** 2–3 hours. This is high-ROI for demo + credibility.

**Test blocker:** None. Reuses existing recommendation-outcomes-store.

---

### 2. Wired Outcome Weighting in Scheduler 🔴 PRIORITY: CRITICAL

**Job:** "Make smarter recommendations based on what's worked before."

**What's done:** `applyOutcomeWeights()` function in `opportunity-scorer.mjs` exists and works.

**What's missing:** The scheduler is not passing outcome data to the scorer when it runs weekly.

**Current flow:**
```
scheduled-handler.mjs → scoreOpportunities(consolidated) → no outcome weights passed → ❌
```

**Needed flow:**
```
scheduled-handler.mjs → getOutcomeSummary(db, siteId) → scoreOpportunities(consolidated, outcomeSummary) → ✅
```

**Implementation path:**
In `src/workers/scheduled-handler.mjs`, line ~700 (where `scoreOpportunities` is called during extraction):

```js
// Get outcome history to weight recommendations
const outcomeSummary = await getOutcomeSummary(env.DB, siteId).catch(() => null);

// Score opportunities, using historical outcome data to weight results
const opportunities = scoreOpportunities(consolidated, outcomeSummary);
```

**Imports needed:**
```js
import { getOutcomeSummary } from '../database/recommendation-outcomes-store.mjs';
```

**Effort:** 15 minutes (one file, two lines of code + import).

**Why critical:** Without this, the outcome loop is recorded but not acted upon. The system isn't learning.

---

### 3. Agent Auto-Approve Threshold 🔴 PRIORITY: HIGH

**Job:** "I trust the system to execute low-risk actions automatically."

**What's done:** Policy infrastructure exists (`automation_policies` D1 table, thresholds logic in orchestrator).

**What's missing:** The scheduler is not checking if a queued action meets auto-approval criteria.

**Current flow:**
```
action → PROPOSED → human manually approves → EXECUTING
```

**Needed flow:**
```
action → PROPOSED → check policy thresholds → auto-approve if safe → EXECUTING (OR human-approve if risky)
```

**Implementation path:**
In `src/workers/scheduled-handler.mjs`, add a weekly auto-approve pass:

```js
// Auto-approve queued actions that meet policy thresholds
const { getExecutionQueue } = await import('../agent/execution-queue.mjs');
const { checkAutoApprovalCriteria } = await import('../config/automation-policies.mjs');

const proposedItems = await getExecutionQueue(env.KV, siteId, { status: 'PROPOSED', limit: 50 });
for (const item of proposedItems) {
  const policy = await getAutomationPolicy(env.DB, siteId);
  if (checkAutoApprovalCriteria(item, policy)) {
    await approveQueueItem(env.KV, item.id, 'auto');
  }
}
```

**Effort:** 30 minutes (reuses existing policy infrastructure).

**Why high priority:** Without this, everything requires manual approval — defeats the "autonomous" value prop.

---

### 4. Knowledge Base Narrative Synthesis 🟡 PRIORITY: MEDIUM

**Job:** "Show me the story of my site's health over time, not just a list of snapshots."

**What's done:** `site_snapshots` table stores 30+ days of health data.

**What's missing:** No synthesis layer. API returns raw snapshots, not narrative.

**Implementation path:**
```
GET /api/my/site-history?window=90d&format=narrative

→ reads site_snapshots for window
→ calls AI engine with prompt: "Here are 90 days of site snapshots. Write a 200-word narrative of what changed and why."
→ returns text: "Site health improved 18% over 90 days. Three content-decay issues were detected in Feb and resolved by March. Title-mismatch recommendations moved position by avg +2.1 places."
```

**Implementation:**
```
src/api/user-cockpit-handler.mjs → add handleSiteNarrative()
- reads site_snapshots
- calls AIEngineClient.synthesizeSnapshot() (new method) 
- caches result in KV for 24 hours
- returns narrative + metadata
```

**Effort:** 2 hours (AI engine integration, prompt engineering).

**Why medium priority:** Narrative is powerful for demos but not blocking core functionality.

---

### 5. MCP Config Self-Service UI 🟡 PRIORITY: MEDIUM

**Job:** "Easily connect my agent to this system without technical friction."

**What's done:** Config exists in `/my/settings`, can be copied manually.

**What's missing:** No guided path. Users have to navigate to settings, find the config, figure out what to do with it.

**Implementation path:**
```
New cockpit modal: "Connect Your Agent"
- Button in header (or "Get Started" sidebar)
- Shows: MCP endpoint, API key (generate new if needed), example usage
- One-click copy for Claude Code MCP config JSON
- Docs link to agent integration guide
```

**Components needed:**
```
src/visualization/cockpit/components/agent-connection-modal.mjs (new)
- renderAgentConnectionModal(userData, apiKey, mcpEndpoint)
- copy-to-clipboard for each config section
src/visualization/cockpit/cockpit-renderer.mjs → include modal JS
```

**Effort:** 1.5 hours.

**Why medium priority:** Demo blocker but not core functionality. Can be manual workaround initially.

---

### 6. Outcome Drill-Down on Recommendations 🟡 PRIORITY: LOW

**Job:** "Show me what happened after I (or the agent) acted on this recommendation."

**What's done:** Outcome data is in D1 `recommendation_outcomes` table.

**What's missing:** When a user sees a recommendation in the cockpit, they don't see "3 weeks ago we recommended this for your /pricing page — it improved position by 1.5 places."

**Implementation path:**
Add `historicalOutcome` field to quick-win cards:
```
For each rec → lookup in recommendation_outcomes where rec_key matches and outcome_label != 'pending'
If found, show: "Similar recommendation improved [metric] by [delta]" or "Previous attempt was neutral"
```

**Effort:** 1.5 hours (lookup logic + rendering).

**Why low priority:** Additive to impact dashboard; not blocking.

---

## Implementation Sequencing

### Week of May 1 (This Week)
1. ✅ **Already done:** All core capabilities above
2. ⏳ **Do today:**
   - **Wired Outcome Weighting** (15 min) — makes learning loop live
   - **Auto-Approve Thresholds** (30 min) — makes autonomy real
3. ⏳ **Do this week:**
   - **Outcome Visibility Dashboard** (2–3 hours) — enables demo
   - **MCP Config Self-Service** (1.5 hours) — removes friction

### Week of May 8
- **Knowledge Base Narrative** (2 hours) — nice-to-have for advanced demo
- **Outcome Drill-Down** (1.5 hours) — additive feature

### Production Deploy Checklist
- [ ] Migration `0021` applied: `wrangler d1 migrations apply visibility-analytics-db --remote`
- [ ] Scheduler wired to pass outcome weights to scorer
- [ ] Auto-approve logic active in weekly scheduler run
- [ ] Outcome dashboard deployed and visible in cockpit
- [ ] Tests passing (expect 410/410, 8360/8360 to hold)
- [ ] MCP config modal live

---

## Positioning Language (Not "SEO Agent")

### What We Built
Not: "An SEO agent"  
**Yes:** "An autonomous visibility execution platform that learns from outcomes"

### What It Does (JTBD Language)
- **"I need to improve rankings without hiring"** → Execute autonomously within policy bounds, with audit trail
- **"I need to know if my actions work"** → Every action recorded with before/after measurements, outcome stored
- **"I need better recommendations over time"** → System learns which types of actions work best, weights future recommendations accordingly
- **"I need to delegate this safely"** → Policy-gated autonomy, human-readable queue, rollback snapshots, transparent decisions

### Demo Sequence (Updated)
1. **(Minute 1-2)** Show Work tab + "Brief my agent" CTA — "Actions before insights"
2. **(Minute 2-3)** Show Outcome Dashboard — "Here's what worked in the last 30 days: 67% of title fixes improved ranking"
3. **(Minute 3-4)** Show auto-approved action in queue — "System proposed, we set thresholds, it executed"
4. **(Minute 4-5)** Show outcome measurement: "This action baseline: position 8.1, clicks 12/day. Today: position 6.2, clicks 28/day. +2 places, +130% clicks"
5. **(Minute 5-6)** Show 90-day snapshot trend — "Health score went from 62 → 78. Three categories of work drove this: X, Y, Z"
6. **(Minute 6-8)** Close: "Autonomous execution + outcome feedback = system that improves itself. No manual intervention after day 1 setup."

---

## Success Metrics (Post-Deploy)

Track these to prove the platform works:

| Metric | Target | Measures |
|---|---|---|
| **% of queued actions auto-approved** | >60% within policy bounds | Autonomy working |
| **% of acted recommendations improving** | >55% | System learning |
| **Recommendation quality improvement** | +15% vs. baseline in 90 days | Outcome weighting working |
| **Time to action** | <4 hours from detection to execution | Speed of feedback loop |
| **Rollback rate** | <5% of executed actions | Safety/reliability |
| **Knowledge base trend** | Health score improves 10+ points over 90 days | Compounding effect visible |



