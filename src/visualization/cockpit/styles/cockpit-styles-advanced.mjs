/**
 * Cockpit CSS - Advanced Styles
 * Action quick wins, impact check-ins, explore stats, keyword map, navigation, skeleton loaders, alerts, schema, content depth, page dashboard, clusters
 */
export function getAdvancedCSS() {
  return `
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* ACTION VIEW - QUICK WINS                                      */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.quick-wins-container {
  display: grid;
  gap: var(--space-md);
  margin-top: var(--space-sm);
}

.qw-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  transition: border-color 0.15s ease;
}

.qw-card:hover {
  border-color: color-mix(in srgb, var(--accent) 25%, var(--border));
}

.qw-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-sm);
}

.qw-path {
  font-weight: 600;
  color: var(--text-primary);
  font-size: var(--text-sm);
  background: var(--bg-inset);
  padding: 2px var(--space-sm);
  border-radius: var(--radius-sm);
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qw-time {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  background: var(--bg-inset);
  padding: 2px var(--space-sm);
  border-radius: var(--radius-sm);
}

.qw-task {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.4;
  margin-bottom: var(--space-md);
}

.qw-go {
  background: var(--accent);
  color: var(--text-inverse);
  border: none;
  border-radius: var(--radius-sm);
  padding: var(--space-sm) var(--space-md);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.qw-go:hover {
  background: var(--accent-hover);
}

/* â”€â”€â”€ Grouped Quick Wins â”€â”€â”€ */
.qw-page-group {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  overflow: hidden;
  transition: border-color 0.15s ease;
}
.qw-page-group:hover {
  border-color: color-mix(in srgb, var(--accent) 25%, var(--border));
}
.qw-page-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-bottom: 1px solid var(--border);
}
.qw-count {
  font-size: var(--text-xs);
  color: var(--accent);
  font-weight: 600;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  padding: 1px var(--space-sm);
  border-radius: var(--radius-sm);
}
.qw-task-row {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-sm) var(--space-md);
}
.qw-task-row + .qw-task-row {
  border-top: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
}
.qw-task-actions {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  flex-shrink: 0;
}

/* â”€â”€â”€ Impact KPI Banner â”€â”€â”€ */
.impact-kpi-banner {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-md) var(--space-lg);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--border));
  border-radius: var(--radius-md);
  margin-bottom: var(--space-lg);
}
.ikb-icon {
  font-size: var(--text-xl);
  flex-shrink: 0;
}
.ikb-text {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.4;
}
.ikb-text strong {
  color: var(--accent);
  font-weight: 700;
  font-size: var(--text-base);
}

@media (max-width: 768px) {
  .quick-wins-container {
    grid-template-columns: 1fr;
  }
  
  .qw-task-row {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-sm);
  }

  .qw-task-actions {
    width: 100%;
    justify-content: space-between;
  }
  
  .qw-path {
    max-width: none;
  }

  .impact-kpi-banner {
    padding: var(--space-sm) var(--space-md);
  }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* IMPACT CHECK-INS                                               */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.impact-checkins {
  margin: var(--space-lg) 0;
}

.impact-checkins .section-heading {
  margin-bottom: var(--space-md);
  color: var(--text-primary);
  font-size: var(--text-lg);
  font-weight: 600;
}

.checkin-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  margin-bottom: var(--space-md);
  box-shadow: var(--shadow-sm);
  transition: all 0.2s ease;
}

.checkin-card:hover {
  box-shadow: var(--shadow-md);
  border-color: var(--accent-light);
}

.checkin-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}

.checkin-icon {
  font-size: var(--text-xl);
  flex-shrink: 0;
}

.checkin-title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--text-primary);
  flex: 1;
}

.checkin-body {
  margin-bottom: var(--space-lg);
}

.checkin-message {
  margin: 0 0 var(--space-md) 0;
  color: var(--text-secondary);
  line-height: 1.5;
}

.checkin-metrics {
  background: var(--bg-secondary);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  margin: var(--space-md) 0;
}

.metric-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--space-xs) 0;
  border-bottom: 1px solid var(--border-light);
}

.metric-item:last-child {
  border-bottom: none;
}

.metric-label {
  font-weight: 500;
  color: var(--text-primary);
}

.metric-values {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.metric-before {
  color: var(--text-tertiary);
}

.metric-arrow {
  color: var(--text-muted);
}

.metric-after.improved {
  color: var(--green);
  font-weight: 600;
}

.metric-after.unchanged {
  color: var(--text-secondary);
}

.metric-change {
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.checkin-recommendation {
  margin: var(--space-md) 0 0 0;
  padding: var(--space-md);
  background: color-mix(in srgb, var(--blue, #3b82f6) 5%, var(--bg-card));
  border-left: 3px solid var(--blue, #3b82f6);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font-style: italic;
}

.checkin-actions {
  display: flex;
  gap: var(--space-sm);
  justify-content: flex-end;
}

.checkin-actions .btn {
  padding: var(--space-xs) var(--space-md);
  font-size: var(--text-sm);
  border-radius: var(--radius-md);
}

.checkin-actions .btn-primary {
  background: var(--accent);
  color: white;
  border: 1px solid var(--accent);
}

.checkin-actions .btn-primary:hover {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}

.checkin-actions .btn-secondary {
  background: transparent;
  color: var(--text-secondary);
  border: 1px solid var(--border);
}

.checkin-actions .btn-secondary:hover {
  background: var(--bg-hover);
  border-color: var(--text-tertiary);
}

/* Mobile responsiveness */
@media (max-width: 768px) {
  .checkin-card {
    padding: var(--space-md);
  }
  
  .checkin-header {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-xs);
  }
  
  .checkin-actions {
    flex-direction: column;
  }
  
  .checkin-actions .btn {
    width: 100%;
  }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   EXPLORE VIEW â€” Stats Bar, Traffic Trend, WoW Table,
   Health Diagnostic, Keyword Intelligence sub-sections
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.explore-stats-bar {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--space-sm);
  margin-bottom: var(--space-lg);
}
.stats-bar-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--space-md) var(--space-sm);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.stats-bar-value {
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1;
}
.stats-bar-label {
  font-size: 0.7rem;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-top: 4px;
}

/* Traffic Trend */
.explore-traffic-trend {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  margin-bottom: var(--space-lg);
}
.explore-trend-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-sm);
}
.explore-trend-title {
  font-size: 0.95rem;
  font-weight: 600;
  margin: 0;
}
.explore-trend-period {
  font-size: 0.75rem;
  color: var(--text-tertiary);
}
.explore-trend-chart {
  min-height: 180px;
}
.explore-trend-legend {
  display: flex;
  gap: var(--space-md);
  margin-top: var(--space-xs);
}

/* Week-on-Week Table */
.explore-wow-table {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  margin-bottom: var(--space-lg);
}
.explore-wow-title {
  font-size: 0.95rem;
  font-weight: 600;
  margin: 0 0 var(--space-sm);
}
.wow-data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.82rem;
}
.wow-data-table th {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-tertiary);
  text-align: left;
  padding: var(--space-xs) var(--space-sm);
  border-bottom: 1px solid var(--border);
}
.wow-data-table td {
  padding: var(--space-sm);
  border-bottom: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
}
.wow-metric-label { font-weight: 600; color: var(--text-primary); }
.wow-metric-value { color: var(--text-secondary); }
.wow-metric-delta { font-weight: 600; }

/* Health Diagnostic */
.health-diagnostic-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.hb-item {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: var(--space-sm);
}
.hb-bar-track {
  height: 6px;
  background: var(--bg-inset);
  border-radius: 3px;
  overflow: hidden;
}
.hb-bar-fill {
  height: 100%;
  border-radius: 3px;
  transition: width 0.3s ease;
}
.hb-bar-good { background: var(--success); }
.hb-bar-warn { background: var(--sev-medium); }
.hb-bar-critical { background: var(--sev-critical); }
.hb-label { font-size: 0.75rem; color: var(--text-secondary); white-space: nowrap; }
.hb-score { font-size: 0.75rem; font-weight: 600; color: var(--text-primary); min-width: 36px; text-align: right; }

/* Keyword Intelligence sub-sections */
.kw-intel-section {
  margin-top: var(--space-lg);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
}
.top-kw-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  margin-top: var(--space-xs);
}
.top-kw-row {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  flex-wrap: wrap;
}
.top-kw-query { font-weight: 600; color: var(--text-primary); flex: 1; min-width: 120px; }
.top-kw-stat { font-size: var(--text-xs); color: var(--text-secondary); }

.hilc-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  margin-top: var(--space-xs);
}
.hilc-row {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  flex-wrap: wrap;
}
.hilc-query { font-weight: 600; color: var(--text-primary); flex: 1; min-width: 120px; }
.hilc-imp { font-size: var(--text-xs); color: var(--text-secondary); }
.hilc-ctr { font-size: var(--text-xs); font-weight: 600; }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   KEYWORD OPPORTUNITY MAP â€” THE BIG INSIGHT
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.keyword-opportunity-map {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}

.kom-header {
  text-align: center;
  margin-bottom: var(--space-lg);
}

.kom-title {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 var(--space-xs);
}

.kom-narrative {
  font-size: 0.95rem;
  color: var(--text-secondary);
  margin: 0;
  font-style: italic;
}

.kom-chart-container {
  position: relative;
  margin-bottom: var(--space-md);
}

.kom-quadrants {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 500px;
  pointer-events: none;
  z-index: 1;
}

.kom-quadrant {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  opacity: 0.7;
}

.kom-quadrant-tl {
  top: 10px;
  left: 10px;
  width: calc(50% - 30px);
  height: calc(50% - 30px);
}

.kom-quadrant-tr {
  top: 10px;
  right: 10px;
  width: calc(50% - 30px);
  height: calc(50% - 30px);
}

.kom-quadrant-bl {
  bottom: 10px;
  left: 10px;
  width: calc(50% - 30px);
  height: calc(50% - 30px);
}

.kom-quadrant-br {
  bottom: 10px;
  right: 10px;
  width: calc(50% - 30px);
  height: calc(50% - 30px);
}

.kom-quadrant-label {
  font-size: 0.75rem;
  color: var(--text-tertiary);
  font-weight: 600;
  line-height: 1.2;
}

.kom-quadrant-label small {
  font-weight: 400;
  font-size: 0.65rem;
}

.kom-callout {
  position: absolute;
  top: -25px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--accent);
  color: white;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  font-size: 0.7rem;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgba(0,0,0,0.15);
}

.kom-callout::after {
  content: '';
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  border: 4px solid transparent;
  border-top-color: var(--accent);
}

.kom-chart {
  width: 100%;
  height: 500px;
  background: var(--bg-primary);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.kom-legend {
  display: flex;
  justify-content: center;
  gap: var(--space-lg);
  flex-wrap: wrap;
}

.kom-legend-item {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  font-size: 0.75rem;
  color: var(--text-secondary);
}

.kom-legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

/* Narrative Styles */
.kom-narrative {
  background: linear-gradient(135deg, rgba(var(--accent-rgb), 0.1), rgba(var(--accent-rgb), 0.05));
  border-left: 3px solid var(--accent);
  padding: var(--space-md);
  margin-bottom: var(--space-md);
  border-radius: var(--radius-sm);
  font-size: 0.95rem;
  line-height: 1.6;
  color: var(--text-primary);
}

.kom-narrative strong {
  color: var(--accent);
  font-weight: 600;
}

/* Modal Styles */
.kom-modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0,0,0,0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.kom-modal {
  background: var(--bg-primary);
  border-radius: var(--radius-md);
  box-shadow: 0 10px 30px rgba(0,0,0,0.3);
  max-width: 400px;
  width: 90%;
  max-height: 80vh;
  overflow-y: auto;
}

.kom-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--space-md);
  border-bottom: 1px solid var(--border);
}

.kom-modal-header h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-primary);
}

.kom-modal-close {
  background: none;
  border: none;
  font-size: 1.5rem;
  color: var(--text-tertiary);
  cursor: pointer;
  padding: 0;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.kom-modal-close:hover {
  color: var(--text-primary);
}

.kom-modal-body {
  padding: var(--space-md);
}

.kom-modal-stat {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--space-xs) 0;
  border-bottom: 1px solid var(--border-light);
}

.kom-modal-stat:last-child {
  border-bottom: none;
}

.kom-modal-label {
  font-size: 0.85rem;
  color: var(--text-secondary);
}

.kom-modal-value {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-primary);
}

.kom-modal-footer {
  padding: var(--space-md);
  border-top: 1px solid var(--border);
  text-align: center;
}

.kom-modal-action {
  background: var(--accent);
  color: white;
  border: none;
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-sm);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s ease;
}

.kom-modal-action:hover {
  background: color-mix(in srgb, var(--accent) 90%, black);
}

/* SVG Interaction Styles */
.kom-chart circle[data-keyword] {
  cursor: pointer;
  transition: r 0.2s ease, fill 0.2s ease;
}

.kom-chart circle[data-keyword]:hover {
  r: 6;
  fill: var(--accent-hover);
}

.kom-chart circle[data-keyword]:active {
  r: 7;
}

@media (max-width: 640px) {
  .explore-stats-bar { grid-template-columns: repeat(2, 1fr); }
  .stats-bar-value { font-size: 1.15rem; }
  .wow-data-table { font-size: 0.75rem; }
  .hb-item { grid-template-columns: 1fr 90px 36px; }
  
  .keyword-opportunity-map {
    padding: var(--space-md);
  }
  
  .kom-chart {
    height: 350px;
  }
  
  .kom-quadrants {
    height: 350px;
  }
  
  .kom-legend {
    gap: var(--space-md);
  }
  
  .kom-legend-item {
    font-size: 0.7rem;
  }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* DATA ATTRIBUTION FOOTER                                        */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.data-attribution-footer {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background: var(--bg-card);
  border-top: 1px solid var(--border);
  padding: var(--space-sm) var(--space-md);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
  box-shadow: 0 -2px 10px rgba(0,0,0,0.1);
}

.data-attribution-btn {
  background: none;
  border: none;
  cursor: pointer;
  padding: var(--space-xs);
  border-radius: var(--radius-sm);
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  gap: var(--space-xs);
}

.data-attribution-btn:hover,
.data-attribution-btn:focus {
  background: var(--bg-inset);
  color: var(--text-secondary);
}

.data-attribution-tooltip {
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
  padding: var(--space-md);
  margin-bottom: var(--space-sm);
  max-width: 300px;
  opacity: 0;
  visibility: hidden;
  transition: all 0.2s ease;
  pointer-events: none;
}

.data-attribution-footer:hover .data-attribution-tooltip,
.data-attribution-tooltip.show {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.data-attribution-content {
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}

.data-sources,
.data-refresh {
  margin-bottom: var(--space-xs);
}

.data-note {
  color: var(--sev-medium-text);
  font-size: var(--text-xs);
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  margin-top: var(--space-sm);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--border);
}

.warning-icon {
  flex-shrink: 0;
  margin-top: 1px;
}

/* Mobile bottom sheet */
@media (max-width: 768px) {
  .data-attribution-tooltip {
    position: fixed;
    bottom: 58px; /* Clear the footer-nav bar height on mobile */
    left: 0;
    right: 0;
    top: auto;
    transform: none;
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    border-bottom: none;
    margin-bottom: 0;
    max-width: none;
    max-height: 55vh;
    overflow-y: auto;
  }
  
  .data-attribution-footer:hover .data-attribution-tooltip {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }
  
  .data-attribution-tooltip.show {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
  }
}

/* Dark theme adjustments */
[data-theme="dark"] .data-attribution-footer {
  background: var(--bg-card);
  border-top-color: var(--border);
}

[data-theme="dark"] .data-attribution-tooltip {
  background: var(--bg-card);
  border-color: var(--border);
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* EMPTY STATE COMPONENT                                          */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.empty-state-card {
  text-align: center;
  padding: var(--space-xl);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
}

.empty-state-icon {
  font-size: 3rem;
  margin-bottom: var(--space-md);
  display: block;
}

.empty-state-heading {
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: var(--space-sm);
  line-height: var(--leading-tight);
}

.empty-state-body {
  font-size: var(--text-base);
  color: var(--text-secondary);
  margin-bottom: var(--space-lg);
  line-height: var(--leading-normal);
  max-width: 480px;
  margin-left: auto;
  margin-right: auto;
}

.empty-state-cta {
  display: inline-block;
  background: var(--primary);
  color: white;
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-sm);
  text-decoration: none;
  font-weight: 500;
  font-size: var(--text-sm);
  transition: background-color 0.2s ease;
  cursor: pointer;
  border: none;
}

.empty-state-cta:hover {
  background: var(--primary-hover);
}

[data-theme="dark"] .empty-state-card {
  background: var(--bg-card);
}

[data-theme="dark"] .empty-state-cta {
  background: var(--primary);
}

[data-theme="dark"] .empty-state-cta:hover {
  background: var(--primary-hover);
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* CROSS-TAB NAVIGATION STYLES                                    */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.nav-highlight {
  animation: nav-highlight-pulse 2s ease-in-out;
  border-left: 3px solid var(--accent);
  padding-left: var(--space-sm);
}

@keyframes nav-highlight-pulse {
  0% { background-color: rgba(59, 130, 246, 0.1); }
  50% { background-color: rgba(59, 130, 246, 0.2); }
  100% { background-color: transparent; }
}

.cross-tab-link {
  color: var(--accent);
  text-decoration: none;
  font-weight: 500;
  transition: all 0.2s ease;
  border-radius: var(--radius-sm);
  padding: 2px 6px;
}

.cross-tab-link:hover {
  background: var(--accent-light);
  color: var(--accent-dark);
  text-decoration: underline;
}

.fix-link {
  background: var(--sev-high-bg);
  color: var(--sev-high);
  font-size: var(--text-sm);
  padding: 4px 8px;
  margin-left: var(--space-sm);
  border-radius: var(--radius-sm);
}

.fix-link:hover {
  background: var(--sev-high);
  color: white;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* KPI EXPLORE LINKS                                              */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.kpi-explore-link {
  display: inline-block;
  margin-left: var(--space-xs);
  color: var(--text-muted);
  text-decoration: none;
  font-size: 0.8em;
  transition: all 0.2s ease;
  opacity: 0.6;
}

.kpi-card:hover .kpi-explore-link {
  opacity: 1;
  color: var(--accent);
}

.kpi-explore-link:hover {
  color: var(--accent);
  transform: scale(1.1);
}

.trend-explore-link {
  display: inline-block;
  margin-left: var(--space-xs);
  color: var(--text-muted);
  text-decoration: none;
  font-size: 0.9em;
  transition: all 0.2s ease;
  opacity: 0.7;
}

.trend-indicator:hover .trend-explore-link {
  opacity: 1;
  color: var(--accent);
}

.trend-explore-link:hover {
  color: var(--accent);
  transform: scale(1.1);
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* MISSION CARD EXPLORE LINKS                                    */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.mc-explore-link {
  display: block;
  margin: var(--space-sm) 0;
  color: var(--accent);
  text-decoration: none;
  font-size: var(--text-sm);
  font-weight: 500;
  transition: all 0.2s ease;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  background: rgba(59, 130, 246, 0.1);
}

.mc-explore-link:hover {
  background: var(--accent);
  color: white;
  text-decoration: none;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* KEYWORD FIX LINKS                                              */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.kw-fix-link {
  display: inline-block;
  margin-left: var(--space-sm);
  color: var(--sev-critical);
  text-decoration: none;
  font-size: var(--text-sm);
  font-weight: 500;
  transition: all 0.2s ease;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  background: rgba(239, 68, 68, 0.1);
}

.kw-fix-link:hover {
  background: var(--sev-critical);
  color: white;
  text-decoration: none;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* MOBILE NAVIGATION (Bottom Tab Bar)                             */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

@media (max-width: 768px) {
  /* Hide topbar nav on mobile â€” footer contains the mobile tabs */
  .topbar-nav { display: none; }
  .topbar { padding: 0 var(--space-sm); }
  .topbar-inner { gap: 4px; }

  /* Footer becomes primary mobile nav container */
  .data-attribution-footer { justify-content: space-between; padding: 8px 12px; gap: 8px; z-index: 1100; }

  .footer-nav { display: flex; gap: 4px; align-items: stretch; flex: 1; justify-content: space-between; }
  .footer-tablist { display: flex; gap: 4px; align-items: stretch; flex: 1; justify-content: space-between; }
  .footer-nav .nav-tab { display: flex; flex: 1 1 0; flex-direction: column; align-items: center; justify-content: center; gap: 1px; padding: 6px 4px; border-radius: var(--radius-sm); background: transparent; border: none; min-width: 0; position: relative; text-align: center; }
  .footer-nav .nav-tab .nav-icon { font-size: 1rem; }
  .footer-nav .nav-tab .nav-label { font-size: 0.68rem; line-height: 1.05; color: var(--text-secondary); font-weight: 600; }
  .footer-nav .nav-tab .nav-subtitle { display: block; font-size: 0.54rem; line-height: 1.1; color: var(--text-muted); max-width: 72px; white-space: normal; }
  .footer-nav .nav-tab.active { background: transparent; color: var(--accent); }
  .footer-nav .nav-tab:active { transform: translateY(1px); }

  /* Keep attribution button compact on mobile */
  .data-attribution-btn { padding: 6px; margin-left: 6px; }

  /* Add safe bottom padding so content never hides behind footer */
  body { padding-bottom: 120px; }

  /* Ensure views don't get hidden behind footer */
  .view { padding-bottom: var(--space-xl); }


  .nav-tab {
    flex: 1;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    padding: var(--space-xs) var(--space-xs);
    min-height: 44px; /* Touch target minimum */
    font-size: 16px; /* Prevent iOS zoom */
    gap: 2px;
  }

  .nav-tab span.nav-icon { display: block; font-size: 1rem; }
  .nav-tab span.nav-label { display: block; font-size: 0.65rem; }
  .nav-tab span.nav-subtitle { display: none; }
  .footer-nav .nav-tab span.nav-subtitle { display: block; }

  /* Hide toolbar text labels at this breakpoint too */
  .icon-btn .btn-label { display: none; }
  .icon-btn { padding: 0; min-width: 44px; min-height: 44px; }

  /* Add padding to body to account for fixed nav (and bottom footer) */
  body { padding-bottom: 120px; }

  /* Ensure views don't get hidden behind nav */
  .view { padding-bottom: var(--space-xl); }

  /* Topbar: hide logo text, compact right section */
  .logo-text { display: none; }
  .topbar-right { gap: 2px; }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* SKELETON LOADERS                                                */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

@keyframes skeleton-pulse {
  0% { opacity: 1; }
  50% { opacity: 0.4; }
  100% { opacity: 1; }
}

.skeleton {
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  animation: skeleton-pulse 1.5s ease-in-out infinite;
}

.skeleton-text {
  height: 1em;
  margin-bottom: var(--space-xs);
}

.skeleton-text:last-child {
  margin-bottom: 0;
  width: 60%;
}

.skeleton-text.wide {
  width: 100%;
}

.skeleton-text.medium {
  width: 80%;
}

.skeleton-text.narrow {
  width: 40%;
}

/* Card skeleton */
.skeleton-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-sm);
}

.skeleton-card-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}

.skeleton-card-header .skeleton {
  height: 24px;
  width: 24px;
  border-radius: 50%;
}

.skeleton-card-header .skeleton-text {
  height: 20px;
  width: 120px;
}

.skeleton-card-body .skeleton-text {
  height: 16px;
  margin-bottom: var(--space-sm);
}

.skeleton-card-body .skeleton-text.wide {
  height: 16px;
  width: 100%;
}

.skeleton-card-body .skeleton-text.medium {
  height: 16px;
  width: 75%;
}

.skeleton-card-body .skeleton-text.narrow {
  height: 16px;
  width: 50%;
}

/* Chart skeleton */
.skeleton-chart {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
  height: 300px;
  display: flex;
  flex-direction: column;
}

.skeleton-chart-header {
  margin-bottom: var(--space-md);
}

.skeleton-chart-header .skeleton-text {
  height: 24px;
  width: 200px;
}

.skeleton-chart-body {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.skeleton-chart-placeholder {
  width: 100%;
  height: 200px;
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
}

.skeleton-chart-placeholder .skeleton {
  width: 60px;
  height: 60px;
  border-radius: 50%;
}

/* Chart skeleton bars (mini trend chart) */
.skeleton-chart-bars {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 80px;
  padding: 0 var(--space-md);
}

.skeleton-bar {
  flex: 1;
  background: var(--bg-inset);
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  animation: skeleton-pulse 1.5s ease-in-out infinite;
}

.skeleton-bar:nth-child(1) { height: 40%; animation-delay: 0s; }
.skeleton-bar:nth-child(2) { height: 65%; animation-delay: 0.1s; }
.skeleton-bar:nth-child(3) { height: 45%; animation-delay: 0.2s; }
.skeleton-bar:nth-child(4) { height: 80%; animation-delay: 0.3s; }
.skeleton-bar:nth-child(5) { height: 55%; animation-delay: 0.4s; }
.skeleton-bar:nth-child(6) { height: 70%; animation-delay: 0.5s; }
.skeleton-bar:nth-child(7) { height: 50%; animation-delay: 0.6s; }

/* Smooth reveal for loaded content */
@keyframes fadeInChart {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

#mini-trend-container[style*="display: block"],
#mini-trend-container[style*="display:block"] {
  animation: fadeInChart 0.3s ease-out;
}

/* Table skeleton */
.skeleton-table {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}

.skeleton-table-header {
  margin-bottom: var(--space-md);
}

.skeleton-table-header .skeleton-text {
  height: 20px;
  width: 150px;
}

.skeleton-table-row {
  display: flex;
  gap: var(--space-md);
  margin-bottom: var(--space-sm);
  padding: var(--space-sm) 0;
  border-bottom: 1px solid var(--border);
}

.skeleton-table-row:last-child {
  border-bottom: none;
  margin-bottom: 0;
}

.skeleton-table-row .skeleton {
  height: 16px;
  flex: 1;
}

.skeleton-table-row .skeleton.narrow {
  flex: 0 0 80px;
}

.skeleton-table-row .skeleton.wide {
  flex: 2;
}

/* Priority card skeleton */
.skeleton-priority-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-sm);
  border-left: 4px solid var(--border);
}

.skeleton-priority-card .skeleton-rank {
  height: 20px;
  width: 28px;
  margin-bottom: var(--space-sm);
}

.skeleton-priority-card .skeleton-title {
  height: 20px;
  width: 100%;
  margin-bottom: var(--space-sm);
}

.skeleton-priority-card .skeleton-description {
  height: 16px;
  width: 100%;
  margin-bottom: var(--space-sm);
}

.skeleton-priority-card .skeleton-description.medium {
  width: 80%;
}

.skeleton-priority-card .skeleton-meta {
  display: flex;
  gap: var(--space-xs);
  margin-bottom: var(--space-md);
}

.skeleton-priority-card .skeleton-meta .skeleton {
  height: 20px;
  width: 60px;
  border-radius: var(--radius-full);
}

.skeleton-priority-card .skeleton-button {
  height: 36px;
  width: 80px;
  border-radius: var(--radius-sm);
}

/* AI chat skeleton */
.skeleton-ai-chat {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
  min-height: 400px;
  display: flex;
  flex-direction: column;
}

.skeleton-ai-chat-messages {
  flex: 1;
  margin-bottom: var(--space-md);
}

.skeleton-ai-chat-message {
  margin-bottom: var(--space-md);
  display: flex;
  gap: var(--space-sm);
}

.skeleton-ai-chat-message.user {
  justify-content: flex-end;
}

.skeleton-ai-chat-message .skeleton-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  flex-shrink: 0;
}

.skeleton-ai-chat-message .skeleton-bubble {
  max-width: 70%;
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
}

.skeleton-ai-chat-message .skeleton-bubble .skeleton-text {
  height: 16px;
  margin-bottom: var(--space-xs);
}

.skeleton-ai-chat-input-area {
  display: flex;
  gap: var(--space-sm);
  align-items: center;
}

.skeleton-ai-chat-input {
  flex: 1;
  height: 44px;
  border-radius: var(--radius-md);
  background: var(--bg-inset);
}

.skeleton-ai-chat-send {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  background: var(--bg-inset);
}

.skeleton-ai-suggestions {
  display: flex;
  gap: var(--space-sm);
  margin-top: var(--space-md);
  overflow-x: auto;
}

.skeleton-ai-suggestions .skeleton {
  height: 36px;
  width: 120px;
  border-radius: var(--radius-md);
  flex-shrink: 0;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   ALERT BANNER â€” Critical Change Alert
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.alert-banner {
  margin: 0 0 var(--space-md) 0;
  border-radius: var(--radius-lg);
  overflow: hidden;
}
.alert-banner-content {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-md);
}
.alert-banner-critical {
  background: color-mix(in srgb, var(--sev-critical) 8%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--sev-critical) 30%, var(--border));
}
.alert-banner-warning {
  background: color-mix(in srgb, var(--sev-medium) 8%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--sev-medium) 30%, var(--border));
}
.alert-icon { font-size: 1.25rem; flex-shrink: 0; margin-top: 1px; }
.alert-body { flex: 1; min-width: 0; }
.alert-title {
  display: block;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 2px;
}
.alert-detail {
  display: block;
  font-size: var(--text-xs);
  color: var(--text-secondary);
  line-height: 1.4;
  margin-bottom: 4px;
}
.alert-action {
  font-size: var(--text-xs);
  color: var(--accent);
  text-decoration: none;
  font-weight: 500;
}
.alert-action:hover { text-decoration: underline; }
.alert-others {
  display: block;
  font-size: 0.65rem;
  color: var(--text-tertiary);
  margin-top: 4px;
}
.alert-dismiss {
  background: none;
  border: none;
  color: var(--text-tertiary);
  font-size: 1rem;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  flex-shrink: 0;
}
.alert-dismiss:hover {
  background: var(--bg-inset);
  color: var(--text-primary);
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   NARRATIVE PARAGRAPH â€” Week-in-Review
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.lede-narrative {
  margin: var(--space-sm) 0 var(--space-md) 0;
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--accent) 4%, var(--bg-card));
  border-left: 3px solid color-mix(in srgb, var(--accent) 30%, var(--border));
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
}
.narrative-text {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   KPI CONTEXT â€” "Why This Matters" tooltip line
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.kpi-card .kpi-context {
  display: block;
  font-size: 0.6rem;
  color: var(--text-tertiary);
  margin-top: 3px;
  line-height: 1.35;
  max-height: 0;
  overflow: hidden;
  opacity: 0;
  transition: max-height 0.2s ease, opacity 0.2s ease;
}
.kpi-card:hover .kpi-context,
.kpi-card:focus-within .kpi-context {
  max-height: 60px;
  opacity: 1;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   SEVERITY DOT in Full List
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.fl-severity {
  text-align: center;
  font-size: 0.85rem;
}
.fl-sev-dot {
  display: inline-block;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   IMPACT RESULTS BANNER â€” Proactive impact narrative
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.impact-results-banner {
  background: color-mix(in srgb, var(--success) 8%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--success) 25%, var(--border));
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}
.irb-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.irb-icon { font-size: 1.5rem; }
.irb-title {
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0;
}
.irb-wins {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.irb-win-card {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  font-size: var(--text-sm);
}
.irb-win-days {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  min-width: 50px;
}
.irb-win-metric { color: var(--text-primary); }
.irb-positive {
  color: var(--success);
  font-weight: 700;
}
.irb-win-visitors {
  color: var(--success);
  font-size: var(--text-xs);
  font-weight: 600;
}
.irb-summary {
  margin-top: var(--space-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
}
.irb-waiting {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-top: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-card));
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
}
.irb-waiting-icon { font-size: 1.1rem; }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   KEYWORD TOPIC CLUSTERS
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.cluster-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-md);
}
.cluster-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  transition: border-color 0.15s ease;
}
.cluster-card:hover {
  border-color: color-mix(in srgb, var(--accent) 30%, var(--border));
}
.cluster-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-sm);
}
.cluster-topic {
  font-weight: 700;
  font-size: 0.95rem;
  color: var(--text-primary);
  text-transform: capitalize;
}
.cluster-count {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  background: var(--bg-inset);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
}
.cluster-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-bottom: var(--space-sm);
}
.cluster-metric {
  font-size: var(--text-xs);
  color: var(--text-secondary);
  background: var(--bg-inset);
  padding: 2px 6px;
  border-radius: var(--radius-sm);
}
.cluster-pos-good { color: var(--success); font-weight: 600; }
.cluster-pos-mid { color: var(--sev-medium-text); font-weight: 600; }
.cluster-pos-low { color: var(--sev-high); font-weight: 600; }
.cluster-intent {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.cluster-keywords {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cluster-kw {
  font-size: var(--text-xs);
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-card));
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  cursor: default;
}
.cluster-more {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  padding: 2px 6px;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* SCHEMA MARKUP GENERATOR                                           */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.ai-schema-section { margin: var(--space-lg) 0; }
.schema-gen-card {
  background: var(--bg-card);
  border-radius: var(--radius-lg);
  border: 1px solid var(--border);
  padding: var(--space-lg);
}
.schema-page-selector { margin-bottom: var(--space-md); }
.schema-selector-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-sm);
}
.schema-selector-header h4 { margin: 0; font-size: var(--text-sm); font-weight: 600; color: var(--text-primary); }
.schema-page-list {
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-xs);
}
.schema-page-option {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: 6px var(--space-sm);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background 0.15s;
}
.schema-page-option:hover { background: var(--bg-hover, rgba(99,102,241,0.06)); }
.schema-page-cb { flex-shrink: 0; }
.schema-page-path {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: #6366f1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 200px;
}
.schema-page-title {
  font-size: var(--text-xs);
  color: var(--text-secondary);
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.schema-page-meta {
  font-size: 10px;
  color: var(--text-tertiary);
  background: var(--bg-input, rgba(99,102,241,0.08));
  padding: 1px 6px;
  border-radius: 8px;
  white-space: nowrap;
}
.schema-type-prefs { margin-bottom: var(--space-md); }
.schema-type-prefs h4 { margin: 0 0 var(--space-xs); font-size: var(--text-sm); font-weight: 600; color: var(--text-primary); }
.schema-type-prefs .help-text { font-weight: 400; font-size: var(--text-xs); color: var(--text-tertiary); }
.schema-type-chips { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
.schema-type-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 16px;
  border: 1px solid var(--border);
  font-size: var(--text-xs);
  cursor: pointer;
  transition: all 0.15s;
  color: var(--text-secondary);
  background: var(--bg-card);
}
.schema-type-chip:hover { border-color: #6366f1; color: #6366f1; }
.schema-type-chip:has(input:checked) {
  background: rgba(99,102,241,0.1);
  border-color: #6366f1;
  color: #6366f1;
  font-weight: 600;
}
.schema-type-cb { width: 0; height: 0; opacity: 0; position: absolute; }
.schema-gen-controls {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
}
.schema-gen-btn {
  background: #6366f1 !important;
  color: #fff !important;
  border: none;
  padding: 8px 18px;
  border-radius: var(--radius-sm);
  font-weight: 600;
  cursor: pointer;
}
.schema-gen-btn:hover { background: #4f46e5 !important; }
.schema-gen-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.schema-gen-hint { font-size: var(--text-xs); color: var(--text-tertiary); }
.schema-manual-entry { padding: var(--space-sm); }
.schema-manual-row { display: flex; gap: var(--space-sm); margin-top: var(--space-xs); }
.schema-input {
  flex: 1;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-input, var(--bg-card));
  color: var(--text-primary);
  font-size: var(--text-sm);
}

/* Schema results */
.schema-results { margin-top: var(--space-md); }
.schema-summary-bar {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: rgba(99,102,241,0.06);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-md);
  font-size: var(--text-sm);
}
.schema-summary-stat { color: var(--text-secondary); }
.schema-summary-types { display: flex; gap: 4px; margin-left: auto; }
.schema-type-tag {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(99,102,241,0.1);
  color: #6366f1;
  border: 1px solid rgba(99,102,241,0.2);
}
.schema-type-primary { background: #6366f1; color: #fff; border-color: #6366f1; }
.schema-result-card {
  background: var(--bg-card);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  border-left: 3px solid #6366f1;
  padding: var(--space-lg);
  margin-bottom: var(--space-md);
}
.schema-result-url {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  margin-bottom: var(--space-sm);
}
.schema-result-url a { color: #6366f1; text-decoration: none; }
.schema-result-url a:hover { text-decoration: underline; }
.schema-detected { display: flex; align-items: center; gap: 6px; margin-bottom: var(--space-md); flex-wrap: wrap; }
.schema-detected-label { font-size: var(--text-xs); color: var(--text-tertiary); }
.schema-markup-block {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-md);
  margin-bottom: var(--space-sm);
  background: var(--bg-input, rgba(0,0,0,0.02));
}
.schema-markup-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
}
.schema-priority {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 8px;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}
.schema-priority-required { background: rgba(34,197,94,0.1); color: #16a34a; }
.schema-priority-recommended { background: rgba(234,179,8,0.1); color: #ca8a04; }
.schema-priority-optional { background: rgba(148,163,184,0.1); color: #64748b; }
.schema-copy-btn { margin-left: auto !important; }
.schema-copy-btn.copied { background: #22c55e !important; color: #fff !important; }
.schema-reason {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-bottom: var(--space-sm);
  line-height: 1.5;
}
.schema-code-details summary {
  font-size: var(--text-xs);
  color: #6366f1;
  cursor: pointer;
  padding: 4px 0;
  user-select: none;
}
.schema-code-block {
  background: var(--bg-code, #1e1e2e);
  color: var(--text-code, #cdd6f4);
  border-radius: var(--radius-sm);
  padding: var(--space-md);
  font-size: 12px;
  line-height: 1.5;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  margin-top: var(--space-xs);
  max-height: 300px;
  overflow-y: auto;
}

/* CMS paste guide */
.schema-paste-guide {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-top: var(--space-md);
}
.schema-paste-guide h4 { margin: 0 0 var(--space-sm); font-size: var(--text-sm); font-weight: 600; }
.schema-cms-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: var(--space-md);
  border-bottom: 1px solid var(--border);
  padding-bottom: 4px;
}
.schema-cms-tab {
  padding: 6px 14px;
  font-size: var(--text-xs);
  font-weight: 500;
  border: none;
  background: none;
  color: var(--text-tertiary);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: all 0.15s;
}
.schema-cms-tab:hover { color: var(--text-primary); }
.schema-cms-tab.active { color: #6366f1; border-bottom-color: #6366f1; font-weight: 600; }
.schema-cms-content {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.6;
}
.schema-cms-content ol { padding-left: 18px; margin: 0; }
.schema-cms-content li { margin-bottom: var(--space-xs); }
.schema-cms-content code { background: rgba(99,102,241,0.1); padding: 1px 4px; border-radius: 3px; font-size: 0.9em; }
.schema-cms-content a { color: #6366f1; }

/* Responsive tweaks */
@media (max-width: 640px) {
  .schema-page-path { max-width: 120px; }
  .schema-manual-row { flex-direction: column; }
  .schema-markup-header { flex-wrap: wrap; }
  .schema-summary-bar { flex-wrap: wrap; }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* CONTENT DEPTH ANALYSIS                                            */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.ai-content-depth-section { margin: var(--space-lg) 0; }
.content-depth-card {
  background: var(--bg-card);
  border-radius: var(--radius-lg);
  border: 1px solid var(--border);
  padding: var(--space-lg);
}
.cd-score-row {
  display: flex;
  align-items: center;
  gap: var(--space-lg);
  flex-wrap: wrap;
}
.cd-score-circle {
  width: 80px; height: 80px;
  border-radius: 50%;
  border: 4px solid var(--cd-score-color, var(--accent));
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  flex-shrink: 0;
}
.cd-score-value {
  font-size: var(--text-xl, 1.5rem);
  font-weight: 700;
  color: var(--cd-score-color, var(--accent));
  line-height: 1;
}
.cd-score-label {
  font-size: var(--text-xs, 0.7rem);
  color: var(--text-tertiary);
  text-align: center;
  line-height: 1.2;
  margin-top: 2px;
}
.content-depth-stats {
  display: flex; gap: var(--space-md); flex-wrap: wrap; flex: 1;
}
.cd-stat {
  display: flex; flex-direction: column;
  align-items: center;
  min-width: 80px;
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset, color-mix(in srgb, var(--bg-card) 90%, var(--border)));
  border-radius: var(--radius-md);
}
.cd-stat-value {
  font-size: var(--text-lg, 1.2rem);
  font-weight: 700;
  color: var(--text-primary);
}
.cd-stat-label {
  font-size: var(--text-xs, 0.7rem);
  color: var(--text-tertiary);
  text-align: center;
}
.content-depth-issues-summary {
  display: flex; gap: var(--space-sm); flex-wrap: wrap;
  margin-top: var(--space-md);
}
.cd-issue-chip {
  font-size: var(--text-xs, 0.75rem);
  padding: 3px 10px;
  border-radius: 999px;
  font-weight: 600;
}
.cd-issue-critical {
  background: color-mix(in srgb, var(--sev-critical, #ef4444) 15%, var(--bg-card));
  color: var(--sev-critical, #ef4444);
}
.cd-issue-warning {
  background: color-mix(in srgb, var(--sev-high, #eab308) 15%, var(--bg-card));
  color: var(--sev-high, #eab308);
}
.cd-all-good {
  margin-top: var(--space-md);
  color: var(--success, #22c55e);
  font-size: var(--text-sm, 0.85rem);
  font-weight: 600;
}
.cd-page-details {
  margin-top: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.cd-page-details-summary {
  padding: var(--space-sm) var(--space-md);
  cursor: pointer;
  font-size: var(--text-sm, 0.85rem);
  color: var(--text-secondary);
  font-weight: 600;
}
.cd-page-table-wrap { overflow-x: auto; }
.cd-page-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-xs, 0.75rem);
}
.cd-page-table th {
  text-align: left;
  padding: var(--space-xs) var(--space-sm);
  color: var(--text-tertiary);
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.cd-page-table td {
  padding: var(--space-xs) var(--space-sm);
  border-bottom: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
  vertical-align: top;
}
.cd-page-path {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--accent);
}
.cd-issues-cell { display: flex; gap: 4px; flex-wrap: wrap; }
.cd-issue-tag {
  font-size: 0.65rem;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--sev-critical, #ef4444) 10%, var(--bg-card));
  color: var(--sev-critical, #ef4444);
  white-space: nowrap;
}
.cd-recommendations {
  margin-top: var(--space-md);
  padding: var(--space-md);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
  border-radius: var(--radius-md);
  border-left: 3px solid var(--accent);
}
.cd-recs-heading {
  font-size: var(--text-sm, 0.85rem);
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 var(--space-sm);
}
.cd-recs-list {
  margin: 0; padding-left: var(--space-md);
  list-style: disc;
}
.cd-recs-list li {
  font-size: var(--text-sm, 0.85rem);
  color: var(--text-secondary);
  margin-bottom: var(--space-xs);
  line-height: 1.5;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* PAGE-LEVEL DASHBOARD                                              */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.page-dashboard-section { margin: var(--space-lg) 0; }
.page-dashboard-controls {
  display: flex; gap: var(--space-sm); align-items: center;
  margin-bottom: var(--space-md); flex-wrap: wrap;
}
.page-search-input {
  flex: 1; min-width: 200px;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--text-sm, 0.85rem);
}
.page-sort-select {
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--text-sm, 0.85rem);
}
.page-health-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: var(--space-md);
}
.page-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-md);
  transition: border-color 0.2s;
}
.page-card:hover { border-color: var(--accent); }
.page-card-header {
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: var(--space-sm);
}
.page-card-url {
  font-size: var(--text-sm, 0.85rem);
  color: var(--accent);
  text-decoration: none;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  max-width: 220px;
}
.page-card-url:hover { text-decoration: underline; }
.page-health-dot {
  width: 10px; height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}
.page-health-dot.green { background: var(--success, #22c55e); }
.page-health-dot.yellow { background: var(--sev-high, #eab308); }
.page-health-dot.red { background: var(--sev-critical, #ef4444); }
.page-metrics-row {
  display: flex; gap: var(--space-sm); flex-wrap: wrap;
  margin-bottom: var(--space-sm);
}
.page-metric {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-secondary);
}
.page-metric strong {
  color: var(--text-primary);
  font-weight: 700;
}
.page-keywords-row {
  display: flex; gap: 4px; flex-wrap: wrap;
}
.page-kw-tag {
  font-size: 0.65rem;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-card));
  color: var(--accent);
  white-space: nowrap;
}
.page-trend-indicator {
  font-size: var(--text-xs, 0.75rem);
  margin-top: var(--space-xs);
}
.page-trend-up { color: var(--success, #22c55e); }
.page-trend-down { color: var(--sev-critical, #ef4444); }
.page-trend-flat { color: var(--text-tertiary); }
.page-card-expand {
  font-size: var(--text-xs, 0.75rem);
  color: var(--accent);
  background: none; border: none; cursor: pointer;
  padding: var(--space-xs) 0;
  margin-top: var(--space-xs);
}
.page-card-expand:hover { text-decoration: underline; }
.page-card-details {
  margin-top: var(--space-sm);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--border);
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-secondary);
}
.page-empty-state {
  text-align: center;
  padding: var(--space-xl);
  color: var(--text-tertiary);
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* CLUSTER ENHANCEMENTS (pages, actions, trends)                     */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.cluster-pages {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  margin-top: var(--space-xs);
  font-size: var(--text-xs, 0.75rem);
}
.cluster-pages-label {
  color: var(--text-tertiary);
  font-weight: 600;
  white-space: nowrap;
}
.cluster-page-link {
  color: var(--accent);
  text-decoration: none;
  padding: 1px 4px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-card));
  white-space: nowrap;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  display: inline-block;
}
.cluster-page-link:hover { text-decoration: underline; }
.cluster-actions {
  display: flex; gap: var(--space-xs); margin-top: var(--space-sm);
  flex-wrap: wrap;
}
.cluster-action-btn {
  font-size: var(--text-xs, 0.75rem);
  padding: 4px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-card));
  color: var(--accent);
  cursor: pointer;
  font-weight: 600;
  transition: background 0.15s;
}
.cluster-action-btn:hover {
  background: color-mix(in srgb, var(--accent) 20%, var(--bg-card));
}
.cluster-action-secondary {
  border-color: var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
}
.cluster-action-secondary:hover {
  background: color-mix(in srgb, var(--border) 30%, var(--bg-card));
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* PROGRESS STRIP (compact orientation bar at top of Action tab)     */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.progress-strip {
  margin-bottom: var(--space-lg);
}
.ps-bar-track {
  height: 6px;
  background: var(--bg-inset);
  border-radius: 3px;
  overflow: hidden;
  margin-bottom: var(--space-sm);
}
.ps-bar-fill {
  height: 100%;
  background: var(--success);
  border-radius: 3px;
  transition: width 0.5s ease;
  min-width: 2px;
}
.ps-stats {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  flex-wrap: wrap;
}
.ps-stat {
  font-variant-numeric: tabular-nums;
}
.ps-stat strong,
.ps-stat:first-child {
  color: var(--text-secondary);
  font-weight: 700;
}
.ps-label {
  font-weight: 400;
}
.ps-divider {
  color: var(--border);
}
.ps-stat-highlight {
  color: var(--sev-critical, #ef4444);
  font-weight: 600;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* AI FEEDBACK HINT (1-line summary above tasks)                     */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.ai-feedback-hint {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--accent) 12%, var(--border));
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-bottom: var(--space-lg);
  line-height: 1.4;
}
.ai-feedback-hint .afh-icon {
  font-size: 1rem;
  flex-shrink: 0;
}
.ai-feedback-hint .afh-text {
  flex: 1;
}
.ai-feedback-hint .afh-cta {
  font-size: var(--text-xs, 0.75rem);
  color: var(--accent);
  cursor: pointer;
  white-space: nowrap;
  text-decoration: none;
}
.ai-feedback-hint .afh-cta:hover {
  text-decoration: underline;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* MISSION CARD â€” reversibility notice                               */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.mc-reversibility {
  font-size: 0.75rem;
  color: var(--text-tertiary);
  margin-top: 4px;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* EXTRACTED INLINE STYLES â†’ CSS CLASSES (renderPageCard)            */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.apc-keywords {
  margin-bottom: var(--space-md);
}
.apc-keywords-label {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  font-weight: 600;
}
.apc-keywords-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.apc-keyword-pill {
  font-size: var(--text-xs);
  padding: 2px 8px;
  background: var(--bg-inset);
  border-radius: var(--radius-full, 9999px);
  color: var(--text-secondary);
}
.apc-keyword-detail {
  opacity: 0.7;
}
.apc-keywords-overflow {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.apc-metrics-row {
  display: flex;
  gap: var(--space-md);
  margin-bottom: var(--space-md);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.apc-page-counter {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.apc-code-wrapper {
  flex: 1;
  position: relative;
}
.apc-code-copy {
  position: absolute;
  top: 4px;
  right: 4px;
}
.apc-insight-fallback {
  padding: var(--space-md);
}
.apc-insight-why {
  color: var(--text-secondary);
  margin-bottom: var(--space-lg);
}
.apc-insight-empty {
  text-align: center;
  padding: var(--space-xl) var(--space-lg);
}
.apc-insight-empty-icon {
  font-size: 2rem;
  margin-bottom: var(--space-sm);
}
.apc-insight-empty-text {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  line-height: 1.5;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* COMPLETION MODAL                                                  */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/* CTR BENCHMARK BAR */
.apc-metric { white-space: nowrap; }
.apc-metric strong { font-weight: 600; color: var(--text-primary); margin-right: 2px; }
.apc-ctr-bench { background: var(--bg-inset); border-radius: var(--radius-sm); padding: var(--space-sm) var(--space-md); margin-bottom: var(--space-md); }
.apc-bench-header { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: var(--space-xs); }
.apc-bench-label { font-size: var(--text-xs); font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; }
.apc-bench-impact { font-size: var(--text-xs); color: var(--sev-critical); font-weight: 600; }
.apc-bench-bar-track { position: relative; height: 8px; background: var(--border); border-radius: 4px; overflow: hidden; margin-bottom: var(--space-xs); }
.apc-bench-bar-expected { position: absolute; top: 0; left: 0; height: 100%; background: var(--text-tertiary); border-radius: 4px; opacity: 0.3; }
.apc-bench-bar-actual { position: absolute; top: 0; left: 0; height: 100%; background: var(--sev-critical); border-radius: 4px; }
.apc-bench-legend { display: flex; justify-content: space-between; font-size: var(--text-xs); color: var(--text-tertiary); }
.apc-bench-you { color: var(--sev-critical); font-weight: 600; }
.apc-bench-avg { color: var(--text-tertiary); }

/* SERP PREVIEW */
.apc-serp-preview { margin-bottom: var(--space-lg); }
.apc-serp-label { font-size: var(--text-xs); font-weight: 600; color: var(--text-tertiary); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: var(--space-xs); }
.apc-serp-result { background: #fff; border: 1px solid #dadce0; border-radius: 8px; padding: var(--space-md); font-family: Arial, sans-serif; }
[data-theme="dark"] .apc-serp-result { background: #202124; border-color: #3c4043; }
.apc-serp-breadcrumb { font-size: 12px; color: #202124; margin-bottom: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-theme="dark"] .apc-serp-breadcrumb { color: #bdc1c6; }
.apc-serp-title { font-size: 18px; color: #1a0dab; line-height: 1.3; margin-bottom: 4px; cursor: pointer; }
[data-theme="dark"] .apc-serp-title { color: #8ab4f8; }
.apc-serp-title:hover { text-decoration: underline; }
.apc-serp-desc { font-size: 13px; color: #4d5156; line-height: 1.4; }
[data-theme="dark"] .apc-serp-desc { color: #bdc1c6; }
.apc-serp-missing { font-style: italic; color: #ea4335; }
[data-theme="dark"] .apc-serp-missing { color: #f28b82; }
.apc-serp-note { font-size: var(--text-xs); color: var(--warning, #f59e0b); margin-top: var(--space-xs); }

/* MISSION CARD — Affected pages + projected clicks */
.mc-affected-pages { margin-top: var(--space-sm); padding-top: var(--space-sm); border-top: 1px solid var(--border); }
.mc-pages-label { font-size: var(--text-xs); color: var(--text-tertiary); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; display: block; margin-bottom: 4px; }
.mc-pages-list { display: flex; flex-wrap: wrap; gap: 4px; }
.mc-page-pill { font-size: 11px; padding: 2px 8px; background: var(--bg-inset); border-radius: 9999px; color: var(--text-secondary); font-family: var(--font-mono); white-space: nowrap; }
.mc-page-pill small { opacity: 0.7; font-family: var(--font-sans, inherit); }
.mc-projected { font-size: var(--text-xs); color: var(--success, #10b981); font-weight: 600; margin-top: var(--space-xs); }
.mc-projected-icon { margin-right: 2px; }

.completion-modal {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0,0,0,0.6);
  opacity: 0;
  transition: opacity 0.3s ease;
  backdrop-filter: blur(4px);
}
.completion-modal-visible {
  opacity: 1;
}
.completion-modal-content {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-2xl) var(--space-xl);
  max-width: 440px;
  width: 90%;
  text-align: center;
  box-shadow: 0 25px 80px rgba(0,0,0,0.35);
  transform: scale(0.9) translateY(20px);
  transition: transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.3s ease;
  opacity: 0;
}
.completion-modal-visible .completion-modal-content {
  transform: scale(1) translateY(0);
  opacity: 1;
}
.completion-header { margin-bottom: var(--space-lg); }
.completion-icon-ring {
  width: 64px; height: 64px;
  margin: 0 auto var(--space-md);
  border-radius: 50%;
  background: linear-gradient(135deg, #10b981, #3b82f6);
  display: flex;
  align-items: center;
  justify-content: center;
  animation: completionPulse 2s ease-in-out infinite;
}
.completion-icon-check {
  font-size: 1.8rem;
  color: #fff;
  font-weight: 700;
}
@keyframes completionPulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(16,185,129,0.4); }
  50% { box-shadow: 0 0 0 12px rgba(16,185,129,0); }
}
.completion-header h3 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.3;
}
.completion-subtitle {
  margin: var(--space-xs) 0 0;
  font-size: var(--text-sm);
  color: var(--text-tertiary);
}
.completion-body {
  margin-bottom: var(--space-lg);
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}
.completion-body p { margin: 0 0 var(--space-xs) 0; }
.completion-meta { color: var(--text-tertiary); font-size: var(--text-xs, 0.75rem); margin-top: var(--space-md); }
.completion-projected {
  background: color-mix(in srgb, var(--accent, #3b82f6) 6%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--accent, #3b82f6) 15%, var(--border));
  border-radius: var(--radius-md);
  padding: var(--space-sm) var(--space-md);
  margin-bottom: var(--space-md);
}
.completion-projected-label {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 2px;
}
.completion-projected-value {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
}
.completion-metric { color: var(--accent, #3b82f6); }
.completion-direction { color: #10b981; font-weight: 700; }
.completion-confidence { color: var(--text-tertiary); font-weight: 400; font-size: var(--text-xs, 0.75rem); }

/* Timeline steps */
.completion-timeline {
  margin: var(--space-md) 0;
  padding: var(--space-sm) 0;
}
.completion-timeline-title {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: var(--space-sm);
}
.completion-timeline-steps {
  display: flex;
  justify-content: space-between;
  position: relative;
}
.completion-timeline-steps::before {
  content: '';
  position: absolute;
  top: 8px;
  left: 12%;
  right: 12%;
  height: 2px;
  background: var(--border);
}
.completion-step {
  position: relative;
  text-align: center;
  flex: 1;
}
.completion-step-dot {
  width: 16px; height: 16px;
  border-radius: 50%;
  background: var(--bg-card);
  border: 2px solid var(--border);
  margin: 0 auto var(--space-xs);
  position: relative;
  z-index: 1;
  transition: all 0.3s ease;
}
.completion-step-active .completion-step-dot {
  background: #10b981;
  border-color: #10b981;
  box-shadow: 0 0 0 4px rgba(16,185,129,0.2);
}
.completion-step-label {
  font-size: var(--text-xs, 0.75rem);
  font-weight: 600;
  color: var(--text-primary);
}
.completion-step-desc {
  font-size: 0.65rem;
  color: var(--text-tertiary);
}

/* Streak badge */
.completion-streak {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  background: color-mix(in srgb, #f59e0b 8%, var(--bg-card));
  border: 1px solid color-mix(in srgb, #f59e0b 20%, var(--border));
  border-radius: 999px;
  padding: 4px 12px;
  margin: var(--space-sm) 0;
}
.completion-streak-emoji { font-size: 1rem; }
.completion-streak-text { font-size: var(--text-xs, 0.75rem); font-weight: 600; color: var(--text-primary); }

.completion-continue-btn {
  min-width: 120px;
  transition: transform 0.15s ease;
}
.completion-continue-btn:hover { transform: scale(1.03); }

.completion-actions {
  display: flex;
  justify-content: center;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* OUTCOME CARD (projected impact in action flow)                    */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.action-outcome-preview {
  margin-bottom: var(--space-lg);
}
.outcome-card {
  background: color-mix(in srgb, var(--accent) 4%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--accent) 15%, var(--border));
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
}
.outcome-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.outcome-header h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--text-primary);
}
.outcome-icon { font-size: 1.2rem; }
.outcome-content {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}
.outcome-metric {
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-sm);
}
.outcome-description {
  font-style: italic;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* STATUS BADGES (full-list rows + mission cards)                    */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.fl-row[data-status="completed"] {
  opacity: 0.5;
  border-left: 3px solid var(--success);
}
.fl-row[data-status="completed"] .fl-start button {
  background: var(--success);
  pointer-events: none;
}
.fl-row[data-status="acted"],
.fl-row[data-status="in-progress"] {
  border-left: 3px solid var(--accent);
}
.fl-status-badge {
  font-size: var(--text-xs, 0.75rem);
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-full, 9999px);
  white-space: nowrap;
}
.fl-status-badge.status-completed {
  background: color-mix(in srgb, var(--success) 15%, var(--bg-card));
  color: var(--success);
}
.fl-status-badge.status-acted {
  background: color-mix(in srgb, var(--accent) 15%, var(--bg-card));
  color: var(--accent);
}
.mission-card[data-status="completed"] {
  opacity: 0.55;
  border-left-color: var(--success) !important;
}
.mission-card[data-status="completed"] .mc-start {
  background: var(--success);
  pointer-events: none;
}
.mission-card[data-status="completed"] .mc-start::after {
  content: ' âœ“';
}
.mission-card[data-status="acted"] {
  border-left-color: var(--accent) !important;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* FILTER EMPTY STATE                                                */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.fl-empty-state {
  text-align: center;
  padding: var(--space-xl) var(--space-lg);
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  display: none;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* DEFINITION OF DONE (whatDoneLooksLike)                             */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.mc-done-looks-like {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  margin-top: var(--space-sm);
  margin-bottom: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--success) 6%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--success) 20%, var(--border));
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.4;
}
.mc-done-icon { font-size: 1rem; flex-shrink: 0; margin-top: 1px; }
.mc-done-text { flex: 1; }
.outcome-done-looks-like {
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--success) 8%, var(--bg-card));
  border-left: 3px solid var(--success);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-md);
}
.outcome-done-label {
  display: block;
  font-weight: 700;
  font-size: var(--text-sm);
  color: var(--success);
  margin-bottom: 4px;
}
.outcome-done-looks-like p {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.4;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* IMPACT AGGREGATION STRIP                                          */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.impact-aggregation {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-md) var(--space-lg);
  margin-bottom: var(--space-lg);
}
.ia-header { margin-bottom: var(--space-sm); }
.ia-stats {
  display: flex;
  gap: var(--space-lg);
  flex-wrap: wrap;
}
.ia-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 80px;
}
.ia-stat-value {
  font-size: 1.5rem;
  font-weight: 800;
  color: var(--text-primary);
}
.ia-stat-label {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  text-align: center;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* ADVANCED FILTERS (search + dropdowns)                             */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.advanced-filters {
  display: flex;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
  flex-wrap: wrap;
}
.af-search {
  flex: 1;
  min-width: 180px;
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  outline: none;
  transition: border-color 0.15s;
}
.af-search:focus {
  border-color: var(--accent);
}
.af-search::placeholder {
  color: var(--text-tertiary);
}
.af-select {
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  cursor: pointer;
  outline: none;
}
.af-select:focus { border-color: var(--accent); }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* IMPACT COLUMN SEVERITY COLORS                                     */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.fl-impact-critical { color: var(--sev-critical); font-weight: 700; }
.fl-impact-high { color: var(--sev-high); font-weight: 600; }
.fl-impact-medium { color: var(--sev-medium-text); font-weight: 500; }
.fl-impact-low { color: var(--success); }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* AI LEARNING TRANSPARENCY + CATEGORY EFFECTIVENESS                 */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.ai-learning-section {
  margin-top: var(--space-lg);
}
.al-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  margin-bottom: var(--space-md);
}
.al-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.al-header h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--text-primary);
}
.al-icon { font-size: 1.2rem; }
.al-body {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}
.al-top-insight {
  margin: 0 0 var(--space-md) 0;
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-card));
  border-left: 3px solid var(--accent);
  border-radius: var(--radius-sm);
  font-style: italic;
}
.al-stat-row {
  display: flex;
  gap: var(--space-lg);
  flex-wrap: wrap;
  margin-bottom: var(--space-md);
}
.al-stat {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
}
.al-stat strong {
  color: var(--text-primary);
  font-size: 1.1rem;
}
.al-calibration {
  margin-top: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
}
.al-cal-label {
  display: block;
  font-weight: 600;
  margin-bottom: 4px;
  color: var(--text-primary);
}
.al-cal-warn {
  display: block;
  color: var(--sev-high);
  font-size: var(--text-sm);
}
.al-cal-good {
  display: block;
  color: var(--success);
  font-size: var(--text-sm);
}
.al-adapt-notice {
  margin-top: var(--space-md);
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  font-style: italic;
}

/* â”€â”€ Category Effectiveness Bars â”€â”€ */
.ce-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.ce-row {
  display: grid;
  grid-template-columns: 140px 1fr 50px 50px;
  gap: var(--space-sm);
  align-items: center;
}
.ce-cat {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ce-bar-track {
  height: 8px;
  background: var(--bg-inset);
  border-radius: 4px;
  overflow: hidden;
}
.ce-bar-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.3s ease;
}
.ce-pct {
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--text-primary);
  text-align: right;
}
.ce-n {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  text-align: right;
}

/* â”€â”€ Impact Result Narratives â”€â”€ */
.ir-section {
  margin-bottom: var(--space-md);
}
.ir-section:last-child { margin-bottom: 0; }
.ir-label {
  display: block;
  font-weight: 700;
  font-size: var(--text-sm);
  margin-bottom: var(--space-xs);
}
.ir-wins-label { color: var(--success); }
.ir-fail-label { color: var(--sev-high); }
.ir-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  margin-bottom: 2px;
  font-size: var(--text-sm);
}
.ir-win {
  background: color-mix(in srgb, var(--success) 6%, var(--bg-card));
}
.ir-fail {
  background: color-mix(in srgb, var(--sev-high) 6%, var(--bg-card));
}
.ir-narrative { flex: 1; color: var(--text-secondary); }
.ir-date {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  margin-left: var(--space-sm);
  flex-shrink: 0;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* ALERT DIAGNOSIS EXPANSION                                         */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.alert-diagnosis {
  margin-top: var(--space-xs);
}
.alert-diagnosis-toggle {
  cursor: pointer;
  font-size: var(--text-sm);
  font-weight: 600;
  color: inherit;
  opacity: 0.9;
}
.alert-diagnosis-toggle:hover { opacity: 1; }
.alert-diagnosis-list {
  margin: var(--space-xs) 0 0 var(--space-md);
  padding: 0;
  list-style: disc;
  font-size: var(--text-sm);
  line-height: 1.5;
  opacity: 0.9;
}
.alert-diagnosis-list li {
  margin-bottom: 2px;
}

/* â”€â”€ Responsive: mobile â”€â”€ */
@media (max-width: 768px) {
  .ia-stats { gap: var(--space-md); }
  .ia-stat { min-width: 60px; }
  .ia-stat-value { font-size: 1.2rem; }
  .advanced-filters { flex-direction: column; }
  .af-search { min-width: 100%; }
  .ce-row { grid-template-columns: 100px 1fr 40px 40px; }
  .al-stat-row { flex-direction: column; gap: var(--space-xs); }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* TRAFFIC SOURCES DETAIL PANEL                                    */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.traffic-sources-detail {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  overflow: hidden;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
  margin-top: var(--space-md);
}
.traffic-sources-detail[open] {
  border-color: color-mix(in srgb, var(--accent) 20%, var(--border));
  box-shadow: 0 2px 12px color-mix(in srgb, var(--accent) 6%, transparent);
}
.traffic-sources-summary {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-md) var(--space-lg);
  cursor: pointer;
  user-select: none;
  font-weight: 600;
  font-size: 0.95rem;
  color: var(--fg);
  list-style: none;
}
.traffic-sources-summary::-webkit-details-marker { display: none; }
.traffic-sources-summary::marker { display: none; content: ''; }
.traffic-sources-toggle-icon {
  display: inline-block;
  transition: transform 0.2s ease;
  font-size: 0.85em;
  color: var(--fg-muted);
}
.traffic-sources-detail[open] .traffic-sources-toggle-icon {
  transform: rotate(90deg);
}
.traffic-sources-content {
  padding: 0 var(--space-lg) var(--space-lg);
  border-top: 1px solid var(--border);
  animation: revealSlide 0.25s ease;
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

/* â”€â”€ Traffic Badges â”€â”€ */
.traffic-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
.traffic-badge-bot {
  background: color-mix(in srgb, var(--severity-watch) 15%, transparent);
  color: var(--severity-watch);
}
.traffic-badge-ai {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent);
}
.traffic-badge-error {
  background: color-mix(in srgb, var(--severity-alert) 15%, transparent);
  color: var(--severity-alert);
}

/* â”€â”€ Source Breakdown Bar â”€â”€ */
.ts-bar-section {
  margin-bottom: var(--space-sm);
}
.ts-bar-section h4 {
  margin: 0 0 var(--space-sm);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--fg-muted);
}
.ts-bar-container {
  display: flex;
  height: 28px;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-inset);
}
.ts-bar-segment {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.7rem;
  font-weight: 600;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0 6px;
  transition: flex-basis 0.4s ease;
}
.ts-bar-organic { background: var(--severity-good, #22c55e); }
.ts-bar-direct  { background: var(--accent, #6366f1); }
.ts-bar-bot     { background: var(--severity-watch, #f59e0b); }
.ts-bar-other   { background: var(--fg-muted, #94a3b8); }
.ts-bar-labels {
  display: flex;
  justify-content: space-between;
  margin-top: var(--space-xs);
  font-size: 0.72rem;
  color: var(--fg-muted);
}
.ts-bar-label {
  display: flex;
  align-items: center;
  gap: 4px;
}
.ts-bar-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

/* â”€â”€ Referrer Categories Grid â”€â”€ */
.ts-cat-section h4 {
  margin: 0 0 var(--space-sm);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--fg-muted);
}
.ts-cat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: var(--space-sm);
}
.ts-cat-card {
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  padding: var(--space-sm) var(--space-md);
  text-align: center;
}
.ts-cat-icon {
  font-size: 1.2rem;
  margin-bottom: 2px;
}
.ts-cat-label {
  font-size: 0.72rem;
  color: var(--fg-muted);
  text-transform: capitalize;
}
.ts-cat-value {
  font-size: 1rem;
  font-weight: 700;
  color: var(--fg);
}

/* â”€â”€ AI Crawler List â”€â”€ */
.ts-ai-section {
  padding: var(--space-md);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-inset));
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in srgb, var(--accent) 15%, transparent);
}
.ts-ai-section h4 {
  margin: 0 0 var(--space-sm);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--accent);
}
.ts-ai-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}
.ts-ai-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
  font-size: 0.75rem;
  font-weight: 600;
}

/* â”€â”€ Top Referrers List â”€â”€ */
.ts-ref-section h4 {
  margin: 0 0 var(--space-sm);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--fg-muted);
}
.ts-ref-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ts-ref-item {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: 0.82rem;
  color: var(--fg);
}
.ts-ref-item:nth-child(odd) {
  background: color-mix(in srgb, var(--bg-inset) 60%, transparent);
}
.ts-ref-domain {
  flex: 1;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ts-ref-count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--fg-muted);
}
.ts-ref-cat {
  font-size: 0.7rem;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--bg-inset);
  color: var(--fg-muted);
  text-transform: capitalize;
}

/* â”€â”€ HTTP Error Alerts â”€â”€ */
.ts-error-section {
  padding: var(--space-md);
  background: color-mix(in srgb, var(--severity-alert) 5%, var(--bg-inset));
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in srgb, var(--severity-alert) 15%, transparent);
}
.ts-error-section h4 {
  margin: 0 0 var(--space-sm);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--severity-alert);
}
.ts-error-bar {
  display: flex;
  gap: var(--space-md);
}
.ts-error-stat {
  text-align: center;
}
.ts-error-stat-value {
  font-size: 1.2rem;
  font-weight: 700;
  color: var(--fg);
}
.ts-error-stat-label {
  font-size: 0.72rem;
  color: var(--fg-muted);
}

/* â”€â”€ Traffic Sources Responsive â”€â”€ */
@media (max-width: 768px) {
  .traffic-sources-content { padding: 0 var(--space-md) var(--space-md); }
  .ts-cat-grid { grid-template-columns: repeat(2, 1fr); }
  .ts-error-bar { flex-direction: column; gap: var(--space-sm); }
}

/* ═══════════════════════════════════════════════════════════════
   Platform Analytics Card — Firebase/GA4, Vercel, Netlify
   ═══════════════════════════════════════════════════════════════ */

/* ── KPI Strip ── */
.platform-kpi-strip {
  display: flex;
  gap: var(--space-md);
  flex-wrap: wrap;
  margin-bottom: var(--space-lg);
}
.platform-kpi {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 80px;
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
}
.platform-kpi-icon { font-size: 1.1rem; margin-bottom: 2px; }
.platform-kpi-num {
  font-size: 1.3rem;
  font-weight: 700;
  color: var(--fg);
  font-variant-numeric: tabular-nums;
}
.platform-kpi-label {
  font-size: 0.7rem;
  color: var(--fg-muted);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

/* ── AI Agent Insight ── */
.platform-ai-insight {
  padding: var(--space-md);
  margin-bottom: var(--space-lg);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-inset));
  border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
  border-radius: var(--radius-md);
}
.platform-ai-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
  flex-wrap: wrap;
}
.platform-ai-badge {
  font-weight: 700;
  font-size: 0.9rem;
  color: var(--accent);
}
.platform-ai-total {
  font-size: 0.82rem;
  color: var(--fg-muted);
}
.platform-ai-explanation {
  font-size: var(--text-sm);
  color: var(--fg-muted);
  line-height: 1.5;
  margin: 0 0 var(--space-sm);
}
.ai-source-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: var(--space-sm);
}
.ai-source-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: 0.82rem;
}
.ai-source-row:nth-child(odd) {
  background: color-mix(in srgb, var(--bg-inset) 70%, transparent);
}
.ai-source-name { font-weight: 500; color: var(--fg); }
.ai-source-count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--fg-muted);
}

/* ── Source Breakdown Bars ── */
.platform-source-breakdown {
  margin-bottom: var(--space-lg);
}
.platform-source-title {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--fg-muted);
  margin-bottom: var(--space-sm);
}
.platform-source-bars {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.source-bar-item {
  display: grid;
  grid-template-columns: 90px 1fr 40px;
  align-items: center;
  gap: var(--space-sm);
  font-size: 0.8rem;
}
.source-bar-label { color: var(--fg-muted); font-weight: 500; }
.source-bar-track {
  height: 8px;
  background: var(--bg-inset);
  border-radius: 4px;
  overflow: hidden;
}
.source-bar-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.3s ease;
}
.source-bar-organic { background: var(--severity-ok, #3ecf8e); }
.source-bar-direct { background: var(--accent, #6366f1); }
.source-bar-ai { background: #a855f7; }
.source-bar-social { background: #f59e0b; }
.source-bar-referral { background: #06b6d4; }
.source-bar-paid { background: #ef4444; }
.source-bar-pct {
  text-align: right;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--fg-muted);
  font-size: 0.78rem;
}

/* ── Vercel Web Vitals ── */
.platform-vitals {
  margin-bottom: var(--space-lg);
}
.platform-vitals-title {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--fg-muted);
  margin-bottom: var(--space-sm);
}
.platform-vitals-grid {
  display: flex;
  gap: var(--space-md);
  flex-wrap: wrap;
}
.pv-metric {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  min-width: 70px;
}
.pv-value {
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--fg);
  font-variant-numeric: tabular-nums;
}
.pv-label {
  font-size: 0.7rem;
  color: var(--fg-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

/* ── Platform Analytics Responsive ── */
@media (max-width: 768px) {
  .platform-kpi-strip { gap: var(--space-sm); }
  .platform-kpi { min-width: 70px; padding: var(--space-xs) var(--space-sm); }
  .platform-kpi-num { font-size: 1.1rem; }
  .source-bar-item { grid-template-columns: 70px 1fr 36px; }
  .platform-vitals-grid { gap: var(--space-sm); }
  .pv-metric { min-width: 60px; }
}

/* ═══════════════════════════════════════════════════════════════ */
/* MULTI-SOURCE COMPARISON CARD                                  */
/* ═══════════════════════════════════════════════════════════════ */

.multi-source-compare {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  margin-bottom: var(--space-md);
}
.msc-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.msc-icon { font-size: 1.1rem; }
.msc-title { font-weight: 700; font-size: var(--text-sm); }
.msc-badge {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  font-size: 10px;
  font-weight: 600;
  background: var(--accent-bg);
  color: var(--accent);
  letter-spacing: 0.3px;
}
.msc-bars { display: flex; flex-direction: column; gap: var(--space-sm); }
.msc-row {
  display: grid;
  grid-template-columns: 110px 1fr auto;
  gap: var(--space-sm);
  align-items: center;
}
.msc-source {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-secondary);
  white-space: nowrap;
}
.msc-source-icon { font-size: 0.9rem; }
.msc-bar-wrap {
  height: 20px;
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.msc-bar {
  height: 100%;
  border-radius: var(--radius-sm);
  min-width: 4px;
  transition: width 0.5s ease;
  opacity: 0.85;
}
.msc-values {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  min-width: 70px;
}
.msc-primary {
  font-weight: 700;
  font-size: var(--text-sm);
  color: var(--text-primary);
}
.msc-label {
  font-size: 10px;
  color: var(--text-tertiary);
}
.msc-narrative {
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
}
.msc-narrative strong { color: var(--text-primary); font-weight: 700; }

@media (max-width: 640px) {
  .msc-row { grid-template-columns: 80px 1fr auto; }
  .msc-source-name { font-size: 10px; }
  .msc-values { min-width: 55px; }
}

/* ═══════════════════════════════════════════════════════════════════ */
/* INSIGHT ROW — base layout + confidence badges                      */
/* ═══════════════════════════════════════════════════════════════════ */

.insight-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-sm);
  margin-bottom: 2px;
  transition: background 0.15s;
}
.insight-row:hover { background: color-mix(in srgb, var(--border) 30%, transparent); }
.insight-row.critical { border-left: 3px solid var(--sev-critical, #ef4444); }
.insight-row.high    { border-left: 3px solid var(--sev-high, #f97316); }
.insight-row.medium  { border-left: 3px solid var(--sev-medium, #eab308); }
.insight-row.low     { border-left: 3px solid var(--sev-low, #22c55e); }
.insight-row.info    { border-left: 3px solid var(--border); }

.ir-icon {
  flex-shrink: 0;
  font-size: 1rem;
  line-height: 1.4;
}
.ir-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ir-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
  line-height: var(--leading-snug);
}
.ir-desc {
  font-size: var(--text-xs);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
}
.ir-impact {
  font-size: var(--text-xs);
  color: var(--success, #22c55e);
  font-weight: 600;
}
.ir-agent {
  flex-shrink: 0;
  font-size: 0.875rem;
  opacity: 0.7;
  margin-left: var(--space-xs);
}

/* Confidence hint badges */
.ir-confidence {
  display: inline-block;
  margin-top: 3px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.6;
}
.ir-conf-low {
  background: color-mix(in srgb, var(--sev-high, #f97316) 10%, transparent);
  color: var(--sev-high, #f97316);
  border: 1px solid color-mix(in srgb, var(--sev-high, #f97316) 25%, transparent);
}
.ir-conf-medium {
  background: color-mix(in srgb, var(--sev-medium, #eab308) 10%, transparent);
  color: color-mix(in srgb, var(--sev-medium, #eab308) 80%, var(--text-primary));
  border: 1px solid color-mix(in srgb, var(--sev-medium, #eab308) 25%, transparent);
}

/* ── Action Contract Form ──────────────────────────────────────────────── */
.action-contract-form {
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  padding: 16px 20px;
  margin: 12px 0 16px;
}
.acf-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.acf-header h3 {
  font-size: 0.9rem;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary);
}
.acf-icon { font-size: 1rem; }
.acf-optional {
  font-size: 0.75rem;
  font-weight: 400;
  color: var(--text-muted);
}
.acf-desc {
  font-size: 0.78rem;
  color: var(--text-muted);
  margin: 0 0 12px;
}
.acf-fields {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 10px;
}
.acf-field-full { grid-column: 1 / -1; }
.acf-label {
  display: block;
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  margin-bottom: 4px;
}
.acf-input, .acf-select {
  width: 100%;
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  color: var(--text-primary);
  -webkit-text-fill-color: var(--text-primary);
  caret-color: var(--text-primary);
  color-scheme: light;
  font-size: 0.82rem;
  padding: 6px 10px;
  box-sizing: border-box;
  transition: border-color 0.15s;
}
[data-theme="dark"] .acf-input,
[data-theme="dark"] .acf-select {
  color-scheme: dark;
}
.acf-input::placeholder {
  color: var(--text-tertiary);
  opacity: 1;
}
.acf-select option {
  background: var(--surface-1);
  color: var(--text-primary);
}
.acf-input:focus, .acf-select:focus {
  outline: none;
  border-color: var(--accent, #6366f1);
}
.acf-input-narrow { max-width: 120px; }
.acf-note {
  font-size: 0.78rem;
  color: var(--sev-low, #22c55e);
  margin: 8px 0 0;
}

/* ── In-progress hypothesis badge ─────────────────────────────────────── */
.mi-hypothesis {
  display: block;
  font-size: 0.75rem;
  color: var(--text-muted);
  margin-top: 4px;
  font-style: italic;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 420px;
}
.mi-due {
  color: var(--sev-medium, #eab308);
  font-style: normal;
  font-weight: 600;
}

/* ── Contract outcome badges ───────────────────────────────────────────── */
.ir-contract-badge {
  display: inline-block;
  font-size: 0.73rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 20px;
  margin: 4px 0;
}
.outcome-positive {
  background: color-mix(in srgb, #22c55e 12%, transparent);
  color: #22c55e;
  border: 1px solid color-mix(in srgb, #22c55e 30%, transparent);
}
.outcome-neutral {
  background: color-mix(in srgb, #eab308 12%, transparent);
  color: #eab308;
  border: 1px solid color-mix(in srgb, #eab308 30%, transparent);
}
.outcome-negative {
  background: color-mix(in srgb, #ef4444 12%, transparent);
  color: #ef4444;
  border: 1px solid color-mix(in srgb, #ef4444 30%, transparent);
}

/* ── Impact Proof Cards & Before/After Visualization ───────────── */
.impact-summary-strip {
  display: flex;
  gap: var(--space-md);
  flex-wrap: wrap;
  margin-bottom: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: var(--surface-2, var(--bg-card));
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
}
.impact-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 70px;
}
.impact-stat-number {
  font-size: 1.3rem;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.2;
}
.impact-stat--positive .impact-stat-number { color: var(--success, #22c55e); }
.impact-stat--clicks .impact-stat-number { color: var(--accent); }
.impact-stat-label {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
}
.proof-cards {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.proof-card {
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg, 12px);
  padding: var(--space-md);
  transition: border-color 0.15s ease;
}
.proof-card--win {
  border-left: 3px solid var(--success, #22c55e);
}
.proof-card--agent {
  border-left: 3px solid var(--accent);
}
.proof-card-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  flex-wrap: wrap;
  margin-bottom: var(--space-xs);
}
.proof-card-icon {
  font-size: 1rem;
  flex-shrink: 0;
}
.proof-card-title {
  font-weight: 600;
  font-size: var(--text-sm);
  color: var(--text-primary);
  flex: 1;
  min-width: 0;
}
.proof-card-narrative {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin: 0 0 var(--space-sm);
  line-height: var(--leading-normal);
}
/* Timeline: action → window → result */
.proof-timeline {
  display: flex;
  align-items: center;
  gap: 0;
  margin: var(--space-xs) 0 var(--space-sm);
  padding: 0 var(--space-sm);
}
.proof-timeline-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--border);
  flex-shrink: 0;
}
.proof-timeline-dot--action { background: var(--accent); }
.proof-timeline-dot--result { background: var(--text-tertiary); }
.proof-timeline-dot--positive { background: var(--success, #22c55e); }
.proof-timeline-line {
  flex: 1;
  height: 2px;
  background: var(--border);
  min-width: 20px;
}
.proof-timeline-window {
  padding: 1px 8px;
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  background: var(--surface-2, var(--bg-body));
  border-radius: 10px;
  border: 1px solid var(--border);
  white-space: nowrap;
}
/* Before/after metric bars */
.proof-metrics {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.proof-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.proof-metric-label {
  font-size: var(--text-xs, 0.75rem);
  font-weight: 600;
  color: var(--text-secondary);
}
.proof-bars {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.proof-bar-row {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
}
.proof-bar-label {
  font-size: 0.65rem;
  color: var(--text-tertiary);
  min-width: 38px;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.proof-bar-track {
  flex: 1;
  height: 8px;
  background: color-mix(in srgb, var(--border) 40%, transparent);
  border-radius: 4px;
  overflow: hidden;
}
.proof-bar {
  height: 100%;
  border-radius: 4px;
  transition: width 0.4s ease;
}
.proof-bar--before {
  background: var(--text-tertiary);
}
.proof-bar--after {
  background: var(--accent);
}
.proof-bar--improved {
  background: var(--success, #22c55e);
}
.proof-bar-value {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-primary);
  min-width: 50px;
  white-space: nowrap;
}
.proof-bar-value .text-success { color: var(--success, #22c55e); }
.proof-bar-value .text-muted { color: var(--text-tertiary); }
.proof-recommendation {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-secondary);
  padding: var(--space-xs) var(--space-sm);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  border-radius: var(--radius-sm);
  margin-top: var(--space-xs);
}
.proof-apply-hint {
  font-size: var(--text-xs, 0.75rem);
  color: var(--accent);
  margin-top: var(--space-xs);
}

/* ── Explore: sticky section nav ─────────────────────────────────── */
.explore-section-nav--sticky {
  position: sticky;
  top: 52px;
  z-index: 50;
  background: var(--bg-body);
  padding: var(--space-xs) var(--space-md);
  margin: 0 calc(-1 * var(--space-md));
  border-bottom: 1px solid var(--border);
  box-shadow: 0 2px 4px color-mix(in srgb, var(--shadow-color, #000) 6%, transparent);
}

/* ── Page Detail Panel ────────────────────────────────────────────── */
.page-detail-panel {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  justify-content: flex-end;
}
.pdp-overlay {
  position: absolute;
  inset: 0;
  background: rgba(0,0,0,0.4);
  backdrop-filter: blur(2px);
}
.pdp-content {
  position: relative;
  width: min(520px, 90vw);
  height: 100%;
  background: var(--bg-body, #fff);
  box-shadow: -4px 0 20px rgba(0,0,0,0.15);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: pdp-slide-in 0.2s ease;
}
@keyframes pdp-slide-in {
  from { transform: translateX(100%); }
  to   { transform: translateX(0); }
}
.pdp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-md);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.pdp-title-row {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
  flex: 1;
}
.pdp-page-url {
  font-size: var(--text-base);
  font-weight: 600;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pdp-ext {
  flex-shrink: 0;
  font-size: 1rem;
  color: var(--accent);
  text-decoration: none;
}
.pdp-close {
  border: none;
  background: none;
  font-size: 1.5rem;
  cursor: pointer;
  color: var(--text-tertiary);
  padding: 4px 8px;
  line-height: 1;
}
.pdp-close:hover { color: var(--text-primary); }
.pdp-health-strip {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-xs) var(--space-md);
  background: var(--surface-2, var(--bg-card));
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}
.pdp-health-badge {
  font-size: var(--text-xs, 0.75rem);
  font-weight: 600;
  padding: 2px 10px;
  border-radius: 20px;
}
.pdp-health-green {
  background: color-mix(in srgb, #22c55e 12%, transparent);
  color: #22c55e;
}
.pdp-health-yellow {
  background: color-mix(in srgb, #eab308 12%, transparent);
  color: #eab308;
}
.pdp-health-red {
  background: color-mix(in srgb, #ef4444 12%, transparent);
  color: #ef4444;
}
.pdp-health-stat {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-secondary);
}
.pdp-body {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-md);
}
.pdp-section { margin-bottom: var(--space-lg); }
.pdp-section-title {
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 var(--space-sm);
}
.pdp-empty {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}
.pdp-insight {
  padding: var(--space-sm);
  margin-bottom: var(--space-sm);
  border-radius: var(--radius-md);
  border-left: 3px solid var(--border);
  background: var(--bg-card);
}
.pdp-insight.sev-critical { border-left-color: var(--sev-critical, #ef4444); }
.pdp-insight.sev-high { border-left-color: var(--sev-high, #f97316); }
.pdp-insight.sev-medium { border-left-color: var(--sev-medium, #eab308); }
.pdp-insight.sev-low { border-left-color: var(--sev-low, #22c55e); }
.pdp-insight-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: 4px;
}
.pdp-insight-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
  flex: 1;
  min-width: 0;
}
.pdp-insight-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm);
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-tertiary);
  margin-bottom: 4px;
}
.pdp-cat {
  text-transform: capitalize;
}
.pdp-insight-why {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-secondary);
  margin: 4px 0;
  line-height: var(--leading-normal);
}
.pdp-steps {
  font-size: var(--text-xs, 0.75rem);
  color: var(--text-secondary);
  margin: 4px 0 0;
  padding-left: 1.2em;
  line-height: var(--leading-relaxed, 1.6);
}
.pdp-insight-actions {
  margin-top: var(--space-xs);
}
.pdp-agent-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-card);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-xs);
  font-size: var(--text-sm);
}
.pdp-kw-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

/* ── AI View: guided workflow step dividers ──────────────────────── */
.ai-workflow-step {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-md) 0;
  margin: var(--space-lg) 0 var(--space-sm);
}
.ai-workflow-step::before,
.ai-workflow-step::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--border);
}
.ai-workflow-step-label {
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-tertiary);
  white-space: nowrap;
}

/* ── Action tab: primary task hero card ──────────────────────────── */
.mission-card-primary {
  border: 2px solid var(--accent) !important;
  background: color-mix(in srgb, var(--accent) 4%, var(--bg-card));
  box-shadow: var(--shadow-md);
  position: relative;
  padding-top: calc(var(--space-lg) + 12px);
}
.mission-card-primary::before {
  content: 'Top Priority';
  position: absolute;
  top: -11px;
  left: var(--space-md);
  font-size: var(--text-xs);
  font-weight: 700;
  color: #fff;
  background: var(--accent);
  padding: 2px 10px;
  border-radius: var(--radius-full);
  letter-spacing: 0.03em;
}

/* ── AI capabilities collapse control ───────────────────────────── */
.ai-caps-details {
  margin-top: var(--space-sm);
}
.ai-caps-summary {
  font-size: var(--text-xs);
  color: var(--accent);
  cursor: pointer;
  list-style: none;
  padding: var(--space-xs) 0;
  user-select: none;
}
.ai-caps-summary::-webkit-details-marker { display: none; }
.ai-caps-summary::marker { display: none; }
`;
}
