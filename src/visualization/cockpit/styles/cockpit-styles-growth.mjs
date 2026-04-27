/**
 * Growth Tab Styles
 */

export function getGrowthCSS() {
  return `
/* ══════════════════════════════════════════════════════════
   GROWTH VIEW
══════════════════════════════════════════════════════════ */
.view-growth {
  padding: var(--view-shell-y) var(--view-shell-gutter) calc(var(--view-shell-y) * 2);
}

/* ── Header row ───────────────────────────────────────────── */
.gr-header-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1.5rem;
  flex-wrap: wrap;
}
.gr-main-title {
  font-size: 1.4rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 .2rem;
}
.gr-main-subtitle {
  font-size: .85rem;
  color: var(--text-secondary);
  margin: 0;
}
.gr-header-actions {
  display: flex;
  align-items: center;
  gap: .75rem;
  flex-wrap: wrap;
}
.gr-last-generated {
  font-size: .75rem;
  color: var(--text-secondary);
}
.gr-generate-btn {
  font-size: .82rem;
  padding: .4rem .9rem;
}

/* ── Loading state ────────────────────────────────────────── */
.gr-loading-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: .75rem;
  padding: 3rem 1rem;
  color: var(--text-secondary);
  font-size: .85rem;
}
.gr-spinner {
  width: 28px;
  height: 28px;
  border: 3px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: gr-spin .7s linear infinite;
}
@keyframes gr-spin { to { transform: rotate(360deg); } }

/* ── Data warning ─────────────────────────────────────────── */
.gr-data-warning {
  background: rgba(255, 177, 66, .12);
  border: 1px solid rgba(255, 177, 66, .3);
  border-radius: 8px;
  padding: .65rem .9rem;
  font-size: .82rem;
  color: #e8a030;
  margin-bottom: 1rem;
  display: flex;
  gap: .5rem;
  align-items: center;
}

/* ── Data-lag confidence strip ─────────────────────────────── */
.gr-data-lag-strip {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: .5rem .9rem;
  background: rgba(255, 177, 66, .10);
  border: 1px solid rgba(255, 177, 66, .25);
  border-radius: 8px;
  font-size: .82rem;
  color: #b87a00;
  margin-bottom: 1rem;
}
.gr-dls-text { flex: 1; }
.gr-dls-link {
  background: none;
  border: none;
  cursor: pointer;
  font-size: .78rem;
  color: #b87a00;
  padding: 0;
  text-decoration: underline;
  white-space: nowrap;
}

/* ── Baseline card ────────────────────────────────────────── */
.gr-baseline-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1rem 1.25rem;
  margin-bottom: 1.5rem;
}
.gr-baseline-header {
  display: flex;
  align-items: center;
  gap: .75rem;
  margin-bottom: .85rem;
  flex-wrap: wrap;
}
.gr-baseline-title {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.gr-baseline-note {
  font-size: .75rem;
  color: var(--text-secondary);
  background: var(--bg-hover);
  border-radius: 4px;
  padding: .15rem .45rem;
}
.gr-baseline-stats {
  display: flex;
  gap: 1.5rem;
  flex-wrap: wrap;
}
.gr-baseline-stat {
  display: flex;
  flex-direction: column;
  gap: .15rem;
}
.gr-stat-value {
  font-size: 1.35rem;
  font-weight: 700;
  color: var(--text-primary);
}
.gr-stat-label {
  font-size: .72rem;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: .04em;
}
.gr-trend-up  { color: var(--success, #22c55e); }
.gr-trend-down { color: var(--danger, #ef4444); }

/* ── Paths section ────────────────────────────────────────── */
.gr-paths-section {
  margin-bottom: 1.5rem;
}
.gr-paths-title {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 .25rem;
}
.gr-paths-subtitle {
  font-size: .8rem;
  color: var(--text-secondary);
  margin: 0 0 1rem;
}

/* ── Path card ────────────────────────────────────────────── */
.gr-path-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1rem 1.25rem;
  margin-bottom: .85rem;
  transition: border-color .15s;
}
.gr-path-card:hover {
  border-color: var(--accent);
}
.gr-path-header {
  display: flex;
  align-items: flex-start;
  gap: .75rem;
  margin-bottom: .65rem;
  flex-wrap: wrap;
}
.gr-path-badge {
  font-size: .7rem;
  font-weight: 700;
  letter-spacing: .06em;
  text-transform: uppercase;
  background: var(--accent);
  color: #fff;
  border-radius: 5px;
  padding: .15rem .45rem;
  white-space: nowrap;
  align-self: flex-start;
  margin-top: .15rem;
}
.gr-path-icon {
  font-size: 1.15rem;
  line-height: 1;
  color: var(--accent);
  align-self: flex-start;
  margin-top: .05rem;
}
.gr-path-meta {
  flex: 1;
  min-width: 0;
}
.gr-path-label {
  font-size: .95rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 .15rem;
}
.gr-path-headline {
  font-size: .8rem;
  color: var(--text-secondary);
  margin: 0;
}
.gr-path-tags {
  display: flex;
  gap: .4rem;
  flex-wrap: wrap;
  align-self: flex-start;
  margin-top: .1rem;
}
.gr-path-description {
  font-size: .82rem;
  color: var(--text-secondary);
  margin: 0 0 .85rem;
  line-height: 1.5;
}

/* Effort badges */
.gr-effort-badge {
  font-size: .68rem;
  font-weight: 600;
  border-radius: 4px;
  padding: .1rem .4rem;
  text-transform: uppercase;
  letter-spacing: .04em;
}
.gr-effort-low    { background: rgba(34,197,94,.15);  color: #16a34a; }
.gr-effort-medium { background: rgba(234,179,8,.15);  color: #ca8a04; }
.gr-effort-high   { background: rgba(239,68,68,.15);  color: #dc2626; }
.gr-time-badge {
  font-size: .68rem;
  color: var(--text-secondary);
  background: var(--bg-hover);
  border-radius: 4px;
  padding: .1rem .4rem;
}

/* ── Uplift row ───────────────────────────────────────────── */
.gr-path-uplift-row {
  display: flex;
  align-items: center;
  gap: 1.25rem;
  flex-wrap: wrap;
  margin-bottom: .65rem;
}
.gr-uplift-stat {
  display: flex;
  flex-direction: column;
  gap: .1rem;
}
.gr-uplift-value {
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--success, #22c55e);
}
.gr-clicks-value { color: var(--accent); }
.gr-uplift-label {
  font-size: .68rem;
  text-transform: uppercase;
  letter-spacing: .04em;
  color: var(--text-secondary);
}
.gr-signal-summary {
  display: flex;
  align-items: center;
  gap: .35rem;
  margin-left: auto;
}
.gr-conf-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}
.gr-conf-high   { background: var(--success, #22c55e); }
.gr-conf-medium { background: #f59e0b; }
.gr-conf-low    { background: var(--text-secondary); }
.gr-conf-label {
  font-size: .72rem;
  color: var(--text-secondary);
}
.gr-signal-count {
  font-size: .72rem;
  color: var(--text-secondary);
  margin-left: .2rem;
}

/* ── Signal table toggle ──────────────────────────────────── */
.gr-toggle-signals {
  font-size: .75rem;
  color: var(--text-secondary);
  background: none;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: .2rem .55rem;
  cursor: pointer;
  margin-bottom: .5rem;
}
.gr-toggle-signals:hover { background: var(--bg-hover); color: var(--text-primary); }
.gr-signal-table-wrap {
  overflow-x: auto;
  margin-top: .25rem;
}
.gr-signal-table {
  width: 100%;
  border-collapse: collapse;
  font-size: .78rem;
}
.gr-signal-table th {
  text-align: left;
  font-weight: 600;
  color: var(--text-secondary);
  padding: .35rem .5rem;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.gr-signal-table td {
  padding: .3rem .5rem;
  border-bottom: 1px solid var(--border);
  color: var(--text-primary);
  vertical-align: middle;
}
.gr-signal-table tr:last-child td { border-bottom: none; }
.gr-query-cell {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gr-ctr-actual  { color: var(--danger, #ef4444); }
.gr-ctr-expected { color: var(--success, #22c55e); }
.gr-target-pos  { color: var(--accent); font-weight: 600; }
.gr-uplift-cell { color: var(--success, #22c55e); font-weight: 600; }
.gr-action-type { color: var(--accent); font-size: .72rem; }

/* ── Combined best-case card ─────────────────────────────── */
.gr-combined-card {
  background: linear-gradient(135deg, var(--bg-card), rgba(99,102,241,.06));
  border: 1px solid rgba(99,102,241,.25);
  border-radius: 12px;
  padding: 1rem 1.25rem;
  margin-top: .5rem;
}
.gr-combined-header {
  display: flex;
  align-items: center;
  gap: .75rem;
  margin-bottom: .75rem;
  flex-wrap: wrap;
}
.gr-combined-header h3 {
  font-size: .95rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.gr-combined-note {
  font-size: .72rem;
  color: var(--text-secondary);
}
.gr-combined-stats {
  display: flex;
  gap: 1.5rem;
  flex-wrap: wrap;
}
.gr-combined-value {
  color: var(--accent) !important;
}

/* ── Empty state ──────────────────────────────────────────── */
.gr-empty-state {
  text-align: center;
  padding: 3.5rem 1.5rem;
}
.gr-empty-icon {
  font-size: 2.5rem;
  margin-bottom: .75rem;
  opacity: .4;
}
.gr-empty-state h3 {
  font-size: 1rem;
  color: var(--text-primary);
  margin: 0 0 .4rem;
}
.gr-empty-state p {
  font-size: .82rem;
  color: var(--text-secondary);
  margin: 0 0 1.25rem;
  max-width: 340px;
  margin-left: auto;
  margin-right: auto;
}

/* ── History sparkline ────────────────────────────────────── */
.gr-history-section {
  margin-top: 1.5rem;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1rem 1.25rem;
}
.gr-history-title {
  font-size: .85rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 .65rem;
}
.gr-sparkline-wrap {
  display: flex;
  flex-direction: column;
  gap: .3rem;
}
.gr-sparkline { width: 100%; height: 50px; }
.gr-sparkline-up   polyline { stroke: var(--success, #22c55e); }
.gr-sparkline-down polyline { stroke: var(--danger, #ef4444); }
.gr-sparkline-labels {
  display: flex;
  justify-content: space-between;
  font-size: .7rem;
  color: var(--text-secondary);
}

/* ── Responsive ───────────────────────────────────────────── */
@media (max-width: 640px) {
  .view-growth { padding: .85rem .75rem 2.5rem; }
  .gr-header-row { flex-direction: column; gap: .5rem; }
  .gr-baseline-stats { gap: 1rem; }
  .gr-path-header { gap: .5rem; }
  .gr-path-card { padding: .85rem 1rem; }
  .gr-signal-summary { margin-left: 0; }
}
`;
}
