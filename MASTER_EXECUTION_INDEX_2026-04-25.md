# Master Execution Index (2026-04-25)

**Objective**: Ensure every tenant through `/my` has clean and comprehensive data  
**Strategy**: Continuous Deploy → Validate → Learn → Improve loops  
**Status**: Phase 1 Instrumentation Complete, Loop 1 Ready to Execute  

---

## 📋 QUICK START (READ THIS FIRST)

### If You Have 2 Hours Right Now
Execute **[LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md](LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md)** to:
1. Deploy Phase 1 instrumentation to production
2. Validate against 4 control tenants
3. Learn what's failing (auth? timeout? network?)
4. Decide next loop priority

**Go there**: [LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md](LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md)

### If You Want to Understand the Strategy First
Read **[CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md](CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md)** to see:
- How the loop architecture works
- What each loop accomplishes
- How to monitor and measure
- Rollback safety rails

**Go there**: [CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md](CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md)

### If You Want to Understand the Investigation
Read **[SESSION_SUMMARY_2026-04-25.md](SESSION_SUMMARY_2026-04-25.md)** to see:
- What Phase 1 instrumentation accomplished
- Code changes and test results
- Risk assessment
- Why we built what we built

**Go there**: [SESSION_SUMMARY_2026-04-25.md](SESSION_SUMMARY_2026-04-25.md)

---

## 📁 DOCUMENT LIBRARY

### 🎯 Execution (Start Here)
| Document | Purpose | Status | Time |
|----------|---------|--------|------|
| **[LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md](LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md)** | Deploy Phase 1, validate 4 tenants, analyze results | 🟢 Ready | 2h |
| **[CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md](CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md)** | Full continuous loop strategy (Loops 1-5+) | 🟢 Ready | 30min read |

### 📊 Strategic Plans (Reference)
| Document | Purpose | Scope | Status |
|----------|---------|-------|--------|
| **[SAFETY_HARDENING_EXECUTION_BOARD_2026-04-27.md](SAFETY_HARDENING_EXECUTION_BOARD_2026-04-27.md)** | Safety hardening board with phase gates and release criteria | 48h stabilization | ✅ Ready |
| **[INVESTIGATION_TODO_SYSTEMATIC_2026-04-25.md](INVESTIGATION_TODO_SYSTEMATIC_2026-04-25.md)** | Master program board with epics/dependencies | Phases 0-5 | ✅ Complete |
| **[FAILURE_STAGE_MAP_2026-04-25.md](FAILURE_STAGE_MAP_2026-04-25.md)** | 7-stage pipeline with 28 test cases | End-to-end validation | ✅ Complete |
| **[PHASE1_VALIDATION_CHECKLIST_2026-04-25.md](PHASE1_VALIDATION_CHECKLIST_2026-04-25.md)** | Phase 1 validation criteria and evidence gaps | Phase 1 validation | ✅ Complete |
| **[PHASE2A_KV_INFRASTRUCTURE_2026-04-25.md](PHASE2A_KV_INFRASTRUCTURE_2026-04-25.md)** | KV namespace proof + TTL audit + diagnostic envelope | Phase 2A readiness | ✅ Complete |

### 📝 Evidence & Analysis (Reference)
| Document | Purpose | Updated | Status |
|----------|---------|---------|--------|
| **[INCIDENT_EVIDENCE_LOG_2026-04-25.md](INCIDENT_EVIDENCE_LOG_2026-04-25.md)** | Baseline probes, root-cause hypothesis | Ongoing | 🟡 Awaiting Loop 1 results |
| **[SESSION_SUMMARY_2026-04-25.md](SESSION_SUMMARY_2026-04-25.md)** | Session accomplishments, code changes, risk assessment | Final | ✅ Complete |

---

## 🚀 EXECUTION ROADMAP

### **NOW** (Loop 1) — Deploy Phase 1 Instrumentation
**Status**: Ready to execute  
**Duration**: 2 hours  
**Owner**: DevOps/Backend  

**What happens**:
1. ✅ Deploy per-dimension diagnostics + hard-fail guard
2. ✅ Validate against 4 control tenants (clodoprod + 3 others)
3. ✅ Capture refresh outcomes and diagnostics
4. ✅ Analyze patterns (auth failures? timeouts? success?)
5. ✅ Decide next priority (Path A, B, C, or D)

**Execution**: Follow [LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md](LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md)

**Expected outcome**: Clear understanding of what's failing and why

---

### **+2h** (Loop 2) — Fix #1 Failure Pattern
**Status**: Planned based on Loop 1 findings  
**Duration**: 4 hours  
**Owner**: DevOps/Backend  

**What happens**:
1. Implement Path A/B/C/D fix (see Loop 1 results)
2. Deploy improved code to staging
3. Validate against 10 tenants
4. Monitor for side effects
5. Deploy to production if successful

**Examples**:
- **Path A (KV Infrastructure)**: Prove namespace identity + implement diagnostic envelope
- **Path B (Auth/Token)**: Add token revalidation + refresh retry logic
- **Path C (Timeouts)**: Reduce timeout + batch query optimization
- **Path D (Mixed)**: Run A + B in parallel

---

### **+6h** (Loop 3-5) — Continuous Monitoring
**Status**: Ongoing (24/7 automated)  
**Duration**: Continuous  
**Owner**: On-Call Engineer  

**What happens**:
1. Automated validation every 4 hours
2. Test 10-20 random tenants
3. Alert if failure rate > 50%
4. Apply improvements incrementally
5. Track tenant data health metric

**Target**: 95%+ tenants with clean data by end of Day 2

---

## 🎯 SUCCESS CRITERIA

### Loop 1 Success
- [ ] Phase 1 code deployed to production without errors
- [ ] 4 tenants tested successfully
- [ ] Hard-fail guard verified working
- [ ] Diagnostics field present in responses
- [ ] Pattern identified (auth/timeout/mixed/success)

### Loop 2 Success
- [ ] Fix applied based on Loop 1 findings
- [ ] 10+ tenants showing improvement
- [ ] No new errors introduced
- [ ] Ready to scale to all tenants

### Loop 3+ Success
- [ ] 95%+ of tenants have queries + pages data
- [ ] refresh.outcome enum used consistently
- [ ] Hard-fail semantics preventing false positives
- [ ] Automated monitoring active
- [ ] Zero manual validation needed

---

## 📊 METRICS TO TRACK

**Per tenant**:
- Refresh outcome (success/partial/hard-fail/auth-fail/site-fail)
- Query count (before/after)
- Page count (before/after)
- Token connected (true/false)
- Available sites source (live-gsc vs cached-kv)
- All dimensions failed (true/false)

**System-wide**:
- Success rate (% of refresh.outcome = success)
- Hard-fail rate (% of refresh.outcome = hard-fail)
- Data health score (95%+ = green, 50-95% = yellow, <50% = red)
- Error rate (4xx+5xx per total)
- Response time (p50, p95, p99)

---

## 🔍 DECISION TREE (After Loop 1)

```
Loop 1 Results
├─ Hard-fail rate > 50% AND all failures show same pattern?
│  ├─ Auth (401/403)?
│  │  └─ → Loop 2: Fix token revalidation [Path B]
│  ├─ Timeout?
│  │  └─ → Loop 2: Investigate GSC API + reduce timeout [Path C]
│  └─ Not found (404)?
│     └─ → Loop 2: Site resolution issue [Path A]
│
├─ Mixed failures (auth + timeout + other)?
│  └─ → Loop 2: Run Path A + B in parallel [Path D]
│
├─ < 50% hard-fail rate AND some successes?
│  └─ → Loop 2: KV infrastructure audit [Path A] + monitoring
│
└─ > 50% success rate AND no hard-fails?
   └─ → Loop 3: Scale to all tenants + continuous monitoring
```

---

## ⏱️ TIMELINE ESTIMATE

| Phase | Duration | Cumulative | Status |
|-------|----------|------------|--------|
| Phase 1: Instrumentation | - | - | ✅ Complete |
| Loop 1: Deploy + Validate | 2h | 2h | 🟢 Ready |
| Loop 2: Fix + Deploy | 4h | 6h | ⏳ Pending Loop 1 |
| Loop 3-5: Continuous | Ongoing | 24/7 | ⏳ Queued |
| **All tenants clean** | - | **48-72h** | 📋 Target |

---

## 🛡️ SAFETY & ROLLBACK

**Rollback triggers** (automatic if met):
- Error rate increases > 5%
- /my response time increases > 20%
- > 50% of /admin/my-diagnostic calls timeout
- New error patterns appearing

**Rollback command**:
```bash
git revert c0fb554
wrangler deploy --env production
```

**Estimated rollback time**: < 5 minutes

---

## 📞 ESCALATION

| Severity | Trigger | Action | Owner |
|----------|---------|--------|-------|
| 🔴 Critical | > 50% hard-fail rate | Page on-call, rollback | Tech Lead |
| 🟠 High | 20-50% hard-fail rate | Debug in Loop 2, escalate if unresolved | DevOps Lead |
| 🟡 Medium | 5-20% hard-fail rate | Continue Loop 2, monitor closely | Backend Team |
| 🟢 Low | < 5% hard-fail rate | Business as usual, continue loops | Backend Team |

---

## 📚 REFERENCE MATERIAL

### For Understanding the Problem
- [INCIDENT_EVIDENCE_LOG_2026-04-25.md](INCIDENT_EVIDENCE_LOG_2026-04-25.md) — Baseline symptoms and hypothesis
- [FAILURE_STAGE_MAP_2026-04-25.md](FAILURE_STAGE_MAP_2026-04-25.md) — 7-stage pipeline analysis

### For Understanding the Solution
- [SESSION_SUMMARY_2026-04-25.md](SESSION_SUMMARY_2026-04-25.md) — Phase 1 instrumentation overview
- [src/extractors/gsc-fetcher.mjs](src/extractors/gsc-fetcher.mjs) — Per-dimension diagnostics code
- [src/render/admin/enrichment-entry.mjs](src/render/admin/enrichment-entry.mjs) — Hard-fail guard code

### For Operational Readiness
- [LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md](LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md) — Step-by-step deployment guide
- [CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md](CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md) — Full loop strategy

---

## ✅ NEXT ACTION

**Choose ONE**:

### 🟢 Execute Loop 1 NOW (2 hours)
Deploy Phase 1 and validate against 4 control tenants.  
**Go to**: [LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md](LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md)

### 📖 Read Strategy First (30 min)
Understand the continuous loop approach before executing.  
**Go to**: [CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md](CONTINUOUS_LOOP_DEPLOYMENT_2026-04-25.md)

### 📋 Understand What We Built (20 min)
Review what Phase 1 instrumentation accomplished.  
**Go to**: [SESSION_SUMMARY_2026-04-25.md](SESSION_SUMMARY_2026-04-25.md)

---

## 📌 KEY PRINCIPLES

1. **Deploy small, validate quickly** — Each loop brings new data
2. **Learn from production, not theory** — Real tenant outcomes matter
3. **Measure everything** — Track success rate, hard-fail rate, data counts
4. **Improve incrementally** — One pattern per loop, not five at once
5. **Safe by default** — Rollback is seconds away, hard-fail guard prevents data loss
6. **Automate the feedback** — By Loop 3, validation is 24/7 automatic

---

## 🎓 LEARNING OUTCOMES

After completing all loops, you'll have:
- ✅ Deterministic diagnostics for every tenant failure
- ✅ Hard-fail guard preventing false "success" states
- ✅ 95%+ tenant data health
- ✅ Automated 24/7 monitoring
- ✅ Clear incident runbook
- ✅ Proven deployment safety rails

---

**Ready? Start with [LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md](LOOP1_EXECUTABLE_CHECKLIST_2026-04-25.md)**

