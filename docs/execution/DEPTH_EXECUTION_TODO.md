# Depth Execution Todo

Purpose: deliver disproportionate value by going deeper on trust, loop closure, and decision clarity before broadening detector scope.

## Guiding Rule
- Default to depth over breadth.
- Every shipped item must reduce time-to-decision in cockpit (`Pulse -> Action -> Explore -> AI`) and improve decision correctness.

## Value Thesis
- Disproportionate value comes from: reliable diagnosis + clear root cause + directly linked action + measured impact loop.
- Frontier concepts are valuable only when they are placed inside this loop with confidence and evidence.

## 0-30 Days (Foundation Depth)

### A. Make P3-B visible and useful in cockpit
- [x] Add server read path for ownership rollups (`daily`, `weekly`, `monthly`) from R2.
- [x] Provide API contract for grouped surfaces (`geo`, `aeo`, `aio`) with `share`, `delta`, `samples`, `confidenceHint`.
- [x] Render ownership trendline summary in Pulse with clear delta chips.
- [x] Render root-cause ownership breakdown in Explore (which surface is declining and where).
- [x] Add empty/degraded states when rollups are missing.
- [x] Add integration tests for read-path fallback behavior when R2 objects are missing.

### B. Tighten trust surfaces
- [ ] Show extraction confidence badges next to high-impact insights.
- [ ] Annotate low-confidence-derived findings with "directional" copy.
- [ ] Ensure stale data warning is visible in Pulse summary, not only engine payload.
- [ ] Add detector-level health panel for partial failures with module names.

### C. Close remaining Phase 2 and Phase 3 checklist gaps
- [x] Add integration coverage for redirect chain insight in pipeline-level tests.
- [x] Add trend deterioration detector from ownership rollups (7d vs 28d).
- [x] Add positive momentum detector from ownership rollups (7d vs 28d).
- [ ] Update `docs/SEO_CONCEPT_SHEET_63.md` Phase 3 status after trendline + deterioration is live.

## 31-60 Days (Loop Closure Depth)

### D. Reorganize flow into a loop without changing tab names
- [ ] Pulse: only show "what changed" + confidence + impact estimate.
- [ ] Explore: group evidence by cause families (ownership, technical integrity, architecture, intent fit).
- [ ] Action: each task must reference one upstream signal and one expected KPI movement.
- [ ] AI: embed inline reasoning rails in all tabs (keep AI tab for deep interaction).

### E. Introduce action contracts
- [ ] Add hypothesis field per action (what should improve and why).
- [ ] Add validation window (`7d`, `14d`, `28d`) and success threshold.
- [ ] Auto-classify outcomes (`positive`, `neutral`, `negative`) after window.
- [ ] Feed measured outcomes back into action prioritization score.

### F. Visualization upgrades that materially cut analysis time
- [ ] Ownership trendline chart by surface (`geo`, `aeo`, `aio`) with sample counts.
- [ ] Detector evidence chain component (metric -> detector -> URLs/queries).
- [ ] Action impact timeline for completed tasks.
- [ ] High/medium/low confidence visual grammar across cards.

## 61-90 Days (Selective Frontier Depth)

### G. Expand only frontier items that fit loop + trust gates
- [ ] Position-zero won/lost tracker tied to ownership deltas.
- [ ] AIO/GEO displacement signal from trendline + query classes.
- [ ] Opportunity detector for surfaces with high eligible volume but low ownership share.
- [ ] AI-generated tactical playbooks constrained to high-confidence evidence.

### H. Avoid scope creep
- [ ] Do not add new detector families unless they map to Pulse signal, Explore evidence, and Action contract.
- [ ] Defer low-confidence frontier items that cannot produce deterministic remediation.

## Reliability and Ops Gates
- [ ] Add structured logs for ownership snapshot/rollup writes with tenant + period keys.
- [x] Add alerting on ownership rollup generation/persistence failures.
- [ ] Add alerting on stale snapshot age.
- [ ] Validate R2 retention and object naming consistency in production.
- [x] Add integration checks for cockpit rendering when ownership data is absent or malformed.

## Success Metrics (Must Move)
- [ ] Time-to-first-decision in cockpit under 60 seconds for active users.
- [ ] % insights with explicit confidence metadata > 90%.
- [ ] % actions with measurable outcome windows > 80%.
- [ ] False-positive feedback rate reduced week-over-week.
- [ ] Increase in completed actions that produce positive measured impact.

## Definition of Depth Done
- Users can answer four questions quickly and reliably:
  - What changed?
  - Why did it change?
  - What should I do now?
  - Did it work?
- Ownership trendline is visible, trusted, and action-linked.
- Frontier features are additive and do not degrade trust or clarity.
