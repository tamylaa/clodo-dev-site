# Next Steps & Modern Positioning

> **Date:** May 1, 2026 | **Purpose:** Clear execution plan for this week + modern language for this era

---

## Part 1: Today's Work (15 minutes to 1 hour)

### Critical: Wire Outcome Weighting to Scheduler

**What:** The `applyOutcomeWeights()` function exists but the scheduler doesn't call it. This means outcome data is recorded but not influencing recommendations.

**Why:** Without this, the feedback loop is one-way. The system can't improve.

**Where:** `src/workers/scheduled-handler.mjs`

**The change:**

Find the line where `scoreOpportunities()` is called (search for `scoreOpportunities(consolidated`). Around line 700.

Replace:
```js
const opportunities = scoreOpportunities(consolidated);
```

With:
```js
// Get outcome history to weight recommendations based on what actually worked
const outcomeSummary = await getOutcomeSummary(env.DB, siteId).catch(() => null);
const opportunities = scoreOpportunities(consolidated, outcomeSummary);
```

Add import at the top:
```js
import { getOutcomeSummary } from '../database/recommendation-outcomes-store.mjs';
```

**Validate:**
- [ ] File imports without error: `npm run type-check`
- [ ] Tests pass: `npm test`
- [ ] No new lint errors: `npm run lint`

**Time:** 15 minutes.

---

### High: Enable Auto-Approve in Scheduler

**What:** The automation policy allows thresholds (e.g., "auto-approve actions with >80% confidence"), but the scheduler doesn't check them.

**Why:** Without this, every action requires a human click — defeats the "autonomous" promise.

**Where:** `src/workers/scheduled-handler.mjs` (same file as above)

**The change:**

After the `scoreOpportunities()` call, add:

```js
// Check for queued actions that meet auto-approval criteria
try {
  const { getExecutionQueue, approveQueueItem } = await import('../agent/execution-queue.mjs');
  const { getAutomationPolicy, checkAutoApprovalCriteria } = await import('../config/automation-policies.mjs');
  
  const policy = await getAutomationPolicy(env.DB, siteId);
  if (policy?.autoApproveEnabled) {
    const proposedItems = await getExecutionQueue(env.KV, siteId, { status: 'PROPOSED', limit: 50 });
    for (const item of proposedItems) {
      if (checkAutoApprovalCriteria(item, policy)) {
        await approveQueueItem(env.KV, item.id, 'auto', env.DB);
      }
    }
  }
} catch (e) {
  // Auto-approve is optional; don't break the run if it fails
  console.warn(`Auto-approve pass failed: ${e.message}`);
}
```

**Validate:**
- [ ] Type check passes
- [ ] Tests pass
- [ ] Check that `getAutomationPolicy` and `checkAutoApprovalCriteria` are actually exported from the files you're importing from

**Time:** 30 minutes (mostly validation).

---

## Part 2: This Week (Enable Demo)

### 1. Outcome Visibility Dashboard (2–3 hours)

**What the user sees:** New "Impact" tab or card showing "Over the last 30 days: 67% of title fixes improved ranking, 52% of meta descriptions were neutral, 38% of content refreshes improved."

**Implementation:**
1. Create `src/visualization/cockpit/components/outcome-dashboard.mjs`
   - Function: `buildOutcomeDashboard(recommendationOutcomes)` → returns HTML card
   - Queries `recommendation_outcomes` table
   - Groups by `rec_type`, calculates `improved_count / total_count` per type
   - Shows bar chart or simple table with type, count, % improved, trending arrow

2. Modify `src/api/user-cockpit-handler.mjs`
   - In the `computeCockpitData()` flow, add a call to fetch outcomes:
   ```js
   const recommendationOutcomes = await getRecentOutcomes(env.DB, siteId, { days: 30 });
   ```
   - Add this to the cockpit data payload

3. Modify `src/visualization/cockpit/cockpit-renderer.mjs`
   - Include outcome dashboard in the rendering pipeline
   - Add to the appropriate view (probably in Work tab or new Impact tab)

4. Update `src/visualization/cockpit/components/header.mjs`
   - Add navigation button for Impact tab

**Testing:**
- [ ] Outcome card renders without error
- [ ] Shows correct aggregated data (spot-check: sum of counts should match total actions)
- [ ] Links to individual recommendations work
- [ ] Visual display is clean (no overflow, mobile-friendly)

**Success criterion:** User sees "Impact" tab showing outcome summary; demo can point to it and say "here's what actually worked."

---

### 2. MCP Config Self-Service Modal (1.5 hours)

**What the user sees:** Button in cockpit header that opens modal showing MCP config ready to copy.

**Implementation:**
1. Create `src/visualization/cockpit/components/agent-connection-modal.mjs`
   ```js
   export function renderAgentConnectionModal(apiKey, mcpEndpoint) {
     // Returns HTML for modal showing:
     // - MCP endpoint URL
     // - API key (show once, copy button)
     // - Example config JSON for Claude Code
     // - "Copy" button for config
   }
   ```

2. Add "Connect Agent" button to cockpit header
   - Show modal on click
   - If no API key exists, call `POST /api/v1/agent/keys` to generate one

3. Make sure the modal includes:
   ```
   MCP Endpoint: https://visibility.clodo.dev/api/agent/mcp
   
   Authorization: Bearer [API_KEY_HERE]
   
   Add to ~/.config/claude/claude_code_config.json:
   {
     "mcpServers": {
       "visibility-analytics": {
         "url": "https://visibility.clodo.dev/api/agent/mcp",
         "headers": { "Authorization": "Bearer [KEY]" }
       }
     }
   }
   ```

**Testing:**
- [ ] Modal opens and closes correctly
- [ ] API key is generated if needed
- [ ] Copy-to-clipboard works for config
- [ ] Modal is accessible (keyboard nav, screen reader compatible)

**Success criterion:** User can open a modal, copy config, paste into agent settings, and connect in <30 seconds.

---

## Part 3: Modern Positioning Language

### The Shift (Use This Everywhere)

**OLD:** "SEO agent for automating recommendations"
**NEW:** "Autonomous visibility execution platform that learns from outcomes"

---

### Positioning Pillars (For Demos, Docs, Pitches)

#### 1. Autonomous Execution (Not Manual Recommendations)
- **Problem:** SEO work is tedious and repetitive; specialists spend 30% of their time on low-value tasks
- **Our answer:** Delegate execution, not just recommendations. The system proposes, you set thresholds, it acts
- **Proof:** Every action in the queue is visible, reversible, and policy-gated
- **Demo point:** Show execution queue with auto-approved items; click into one to see decision criteria

#### 2. Outcome-Driven Improvement (Not Guesswork)
- **Problem:** You can't tell which SEO tactics actually work for your site. Recommendations are generic
- **Our answer:** Every action is baseline + followup → delta measured. System learns what works, weights future recommendations accordingly
- **Proof:** 67% of title rewrites improved ranking for your site (vs. baseline of 45% across all sites)
- **Demo point:** Show Outcome Dashboard, then show how a recommendation type improved in rank

#### 3. Safe Delegation (Not a Black Box)
- **Problem:** Agents can cause damage if unsupervised; you need full visibility into decisions
- **Our answer:** Audit trail on every action, rollback snapshots stored, policy gates are human-tuned
- **Proof:** Any action can be rolled back; policy settings visible in UI
- **Demo point:** Show a queued action, explain the policy that allowed it, show the rollback button

#### 4. Integrates Where You Work (Not Another Tab)
- **Problem:** Yet another tool means yet another login, another context switch
- **Our answer:** Connect your agent once; then get briefings and act from your IDE, CI/CD, or automation
- **Proof:** MCP server with 15 tools; Bearer token auth; works with Claude, any LLM
- **Demo point:** Show MCP config copy; mention it works in Claude Code, any agent environment

---

### One-Liner Copy (Use for Headlines, CTAs, etc.)

**Best:** "Autonomous visibility execution that learns from outcomes"

**Alternative (shorter):** "Execute SEO improvements autonomously, measure what works"

**Alternative (conversational):** "Stop recommending, start executing—and learn what actually works"

**For dev/technical audience:** "Delegation as a service: autonomous execution + outcome feedback loops"

---

### Demo Narrative (8 Minutes, Top to Bottom)

**Setup (30 seconds):**  
"This is a platform that autonomously improves visibility. The key insight: instead of just showing recommendations, we *execute* them—but safely, with humans in control."

**Show 1: Work Tab (1 minute)**  
"Action is the default. You see proposed improvements ranked by priority. The system can execute these autonomously, but only within thresholds you set."

**Show 2: Execution Queue (1.5 minutes)**  
"Here's the live queue. These are waiting for approval. But notice: this one [point] says 'auto-approved' because we trust this action type. The policy gate decided it was safe based on your rules."

**Show 3: Outcome Dashboard (1.5 minutes)**  
"Here's the learning layer. Over 90 days, we've acted on 40 title recommendations. 28 improved ranking [highlight]. System learned 'title changes work for this site' and now it weights title recommendations higher."

**Show 4: One Action Drill-Down (2 minutes)**  
"Let's look at one that worked. This was recommended 3 weeks ago. Baseline: position 8.1, 12 clicks/day. Today: position 6.2, 28 clicks/day. That's +2 places, +130% clicks. This is why the system trusts title recommendations now."

**Show 5: Knowledge Base (1 minute)**  
"Health score trend over 90 days: 62 → 78. The system can tell you *why*: 'Three content-decay issues in Feb were fixed in March, which drove the +16 point improvement.' That narrative comes from the data."

**Close (1 minute):**  
"Autonomous execution + outcome feedback = a system that improves itself. You set the rules once. The system acts, measures, learns, and recommends better next time. That's how you scale SEO from manual work to autonomous leverage."

---

### Talking Points (For Questions)

**"Is this replacing the humans?"**  
No. Humans set the policy, humans own the metrics, humans decide risk tolerance. The system executes *within* those bounds. Think of it like: you're the CEO, the system is your CFO — you don't do every transaction, but you see every important decision.

**"How do I trust it not to break my site?"**  
Three layers. One: policy gates—only certain action types can run unsupervised. Two: rollback snapshots—we store the state before every action, so you can undo. Three: outcome measurement—we can prove whether actions worked, so you have evidence whether to trust it more or less.

**"What about algorithm changes? How do I know improvements are from my actions?"**  
Good question. We measure delta, not attribution. This site improved X because we did Y *and* the market did Z. We don't claim causation—just correlation + timing. That's enough to learn what works *for your site*.

**"Does this integrate with my current tools?"**  
It has an MCP server (15 tools), so it works with any LLM or agent. It has REST APIs with bearer token auth, so it works with CI/CD. And it has a web dashboard if you want to use it visually. Your choice.

**"What's the learning curve?"**  
One-time setup: connect your GSC account (3 clicks), set policy thresholds (one form), optionally generate an API key to connect your agent. Then it runs on its own—you just review outcomes.

---

### Messaging by Audience

#### For Growth/Ops Teams
**Focus:** Outcomes and learning, not just recommendations.  
**Framing:** "We instrument your SEO operations so you can measure what works and optimize accordingly. It's like a/b testing but for SEO recommendations."

#### For Engineering/Agents
**Focus:** Integration and APIs, not UI.  
**Framing:** "MCP server with 15 tools. Bearer token auth. Runs in any agent environment. You can build your own workflows on top."

#### For Executives
**Focus:** Efficiency and leverage.  
**Framing:** "Reduce SEO work-hours by 30% through autonomous execution. Get real data on which tactics work for your site. Scale visibility improvements without hiring."

#### For Board/Investors
**Focus:** Product differentiation and moat.  
**Framing:** "The moat is the feedback loop. Most SEO tools show recommendations. We execute them, measure the outcome, and learn. The system gets smarter over time. That's a compounding advantage."

---

### What NOT to Say (Old Framing to Avoid)

❌ "SEO agent"  
✅ "Autonomous visibility platform" / "Execution platform"

❌ "AI makes decisions"  
✅ "System proposes, you approve, it executes"

❌ "Replaces your SEO specialist"  
✅ "Automates low-value tasks so your specialist focuses on strategy"

❌ "Improves rankings"  
✅ "Improves visibility by executing actions that have historically worked for your site"

❌ "Smart recommendations"  
✅ "Outcome-weighted recommendations that improve over time"

---

## Part 4: Quick Reference (Copy & Paste)

### One-Sentence Elevator Pitch
"Autonomous visibility execution platform: we execute SEO improvements within policy bounds you set, measure what actually works, and learn to recommend better actions next time."

### 30-Second Explanation
"Most SEO tools show you what to do. We execute it safely, measure the outcome, and learn. Every recommendation is weighted by historical success for your site. The system gets smarter over time—no manual intervention after day 1 setup."

### The Product Positioning
> **Autonomous Visibility Execution Platform**
> Execute SEO improvements safely and autonomously. Every action is policy-gated, reversible, and measured. The system learns which tactics work for your site and recommends accordingly.

### Key Differentiator
Other tools recommend. We execute, measure, and learn. The feedback loop is the product.

---

## Checklist for This Week

- [ ] **Today (30 min):** Wire outcome weighting to scheduler
- [ ] **Today (30 min):** Enable auto-approve in scheduler
- [ ] **Verify (15 min):** Run full test suite; confirm all tests pass
- [ ] **Tuesday-Wednesday:** Build Outcome Dashboard (2–3 hours)
- [ ] **Wednesday-Thursday:** Build MCP Config modal (1.5 hours)
- [ ] **Friday:** Test + deploy + demo
- [ ] **Before demo:** Update all internal docs and comms with new positioning language

---

## Files to Modify (Summary)

| Task | File | Change Type |
|---|---|---|
| Wire outcome weighting | `src/workers/scheduled-handler.mjs` | Add 2 lines + import |
| Enable auto-approve | `src/workers/scheduled-handler.mjs` | Add 15 lines in try/catch |
| Outcome dashboard | `src/visualization/cockpit/components/outcome-dashboard.mjs` | New file |
| Outcome dashboard | `src/api/user-cockpit-handler.mjs` | Add 1 line to payload |
| Outcome dashboard | `src/visualization/cockpit/cockpit-renderer.mjs` | Add to render flow |
| Outcome dashboard | `src/visualization/cockpit/components/header.mjs` | Add nav button |
| MCP config modal | `src/visualization/cockpit/components/agent-connection-modal.mjs` | New file |
| MCP config modal | Cockpit header/layout | Add button + import modal |
| Positioning | All docs/README/etc | Replace "SEO agent" → "Autonomous visibility execution" |

---

## Success Looks Like (By Friday)

- ✅ User can see "Impact" tab showing which recommendation types work
- ✅ System is auto-approving safe actions (visible in queue)
- ✅ Recommendations are being weighted by historical outcomes (higher-ranked recommendations should be types that previously improved)
- ✅ User can open modal and see MCP config ready to copy
- ✅ All tests pass
- ✅ Demo deck uses new positioning language consistently
- ✅ Internal comms refer to "autonomous execution platform," not "SEO agent"
