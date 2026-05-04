/**
 * Cockpit CSS - Components Styles
 * Export menu, filters, responsive, AI engine, progressive disclosure, user journey
 */
export function getComponentsCSS() {
  return `
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* EXPORT MENU                                                     */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.export-menu {
  display: none;
  position: fixed;
  top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  z-index: 1000;
  box-shadow: 0 8px 32px rgba(0,0,0,0.3);
  min-width: 260px;
}
.export-menu h3 {
  margin: 0 0 var(--space-md) 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--text-primary);
}
.export-menu button {
  display: block;
  width: 100%;
  padding: var(--space-sm) var(--space-md);
  margin-bottom: var(--space-sm);
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: var(--text-sm);
  cursor: pointer;
  text-align: left;
  transition: all 0.15s ease;
}
.export-menu button:hover {
  border-color: var(--accent);
  background: var(--accent-bg);
}
.export-menu button:last-child {
  margin-top: var(--space-sm);
  background: transparent;
  border-color: transparent;
  color: var(--text-tertiary);
  text-align: center;
  font-size: 0.72rem;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* EXPLORE FILTERS & SEARCH                                        */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.explore-search {
  width: 100%;
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: var(--text-sm);
  margin-bottom: var(--space-md);
  outline: none;
  transition: border-color 0.15s ease;
}
.explore-search:focus {
  border-color: var(--accent);
}
.explore-search::placeholder {
  color: var(--text-tertiary);
}
.filter-divider {
  width: 1px;
  height: 20px;
  background: var(--border);
  margin: 0 var(--space-xs);
  display: inline-block;
  vertical-align: middle;
}
.er-status {
  font-size: 0.68rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: var(--bg-inset);
  color: var(--text-secondary);
  white-space: nowrap;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* UTILITY: SMALL BUTTONS & PROGRESS ACTIONS                       */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.btn-small {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}
.btn-small:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-bg);
}
.btn-small-ghost {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: transparent;
  border: none;
  color: var(--text-muted);
  font-size: 0.72rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}
.btn-small-ghost:hover {
  color: var(--accent);
}
.ai-forecast-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
  padding: var(--space-sm) 0;
  margin-bottom: var(--space-md);
  border-bottom: 1px solid var(--border);
  font-size: 0.8rem;
}
.ai-forecast-sync {
  color: var(--text-muted);
  font-size: 0.75rem;
}
.progress-actions {
  display: flex;
  gap: var(--space-sm);
  margin-top: var(--space-md);
}

.summary-clickable { cursor: pointer; }
.text-sev-high { color: var(--sev-high); }
.text-sev-medium { color: var(--sev-medium-text); }
.text-success { color: var(--success); }
.subsection-top-gap { margin-top: var(--space-lg); }

.ec-detector-health {
  margin-bottom: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 13px;
}
.ec-detector-health-warning {
  background: color-mix(in srgb, var(--sev-medium) 8%, transparent);
  color: var(--sev-medium-text);
}
.ec-detector-health-success {
  background: color-mix(in srgb, var(--success) 8%, transparent);
  color: color-mix(in srgb, var(--success) 60%, #000000);
}
.ec-detector-health-caution {
  background: color-mix(in srgb, var(--sev-high) 8%, transparent);
  color: var(--sev-medium-text);
}

.brand-fill-accent { background: var(--accent, #3b82f6); }
.nonbrand-fill-success { background: var(--success, #22c55e); }

.insight-severity-up { color: var(--success, #22c55e); }
.insight-severity-down { color: var(--sev-high, #f97316); }
.dot-accent { background: var(--accent); }
.dot-success { background: var(--success); }
.dot-sev-medium { background: var(--sev-medium); }
.dot-sev-high { background: var(--sev-high); }
.dot-sev-critical { background: var(--sev-critical); }
.text-xxs { font-size: 0.6rem; }
.text-muted { color: var(--text-muted); }
.help-text-padded { padding: .5rem .75rem 0; }
.ai-upgrade-section { padding: 1.2rem; }
.ai-credits-exhausted-card { background: linear-gradient(135deg, #1e1e2e, #2a2a3e); border: 1px solid rgba(168,130,255,.3); border-radius: 12px; padding: 1.5rem; text-align: center; }
.ai-credits-exhausted-title { color: #a882ff; margin: 0 0 .5rem; }
.ai-credits-exhausted-body { color: rgba(255,255,255,0.7); font-size: .85rem; margin: 0 0 1rem; }
.ai-credits-exhausted-cta { display: inline-block; background: #a882ff; color: #ffffff; padding: .6rem 1.5rem; border-radius: 8px; text-decoration: none; font-weight: 600; }
.ai-credit-indicator { text-align: right; padding: .25rem .75rem 0; font-size: .75rem; }
/* pulse-view */
.impact-hero-accent-border { border-color: color-mix(in srgb, var(--accent) 15%, var(--border)); }
.m-0 { margin: 0; }
.mt-space-md { margin-top: var(--space-md); }
.ts-ai-note { font-size: 0.82rem; color: var(--fg-muted); margin-bottom: var(--space-sm); }
/* explore-charts */
.text-accent { color: var(--accent); }
.kom-chart-svg { width: 100%; height: 500px; }
.chart-svg-fluid { width: 100%; height: auto; }
.chart-svg-crosshair { cursor: crosshair; }
.chart-empty-state { display: flex; align-items: center; justify-content: center; height: 200px; color: var(--text-muted); font-size: 0.95rem; text-align: center; padding: 2rem; }
.chart-empty-icon { font-size: 2rem; margin-bottom: 0.5rem; }
.chart-empty-hint { font-size: 0.85rem; opacity: 0.7; }
/* generated-fix modal */
.gfm-card { max-width: 860px; margin: 32px auto; background: var(--bg-card); color: var(--text-primary); border-radius: 16px; box-shadow: 0 20px 60px rgba(15,23,42,.25); border: 1px solid var(--border); overflow: hidden; }
.gfm-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 18px; border-bottom: 1px solid var(--border); }
.gfm-title { font-size: 16px; font-weight: 700; }
.gfm-subtitle { font-size: 12px; color: var(--text-secondary); margin-top: 2px; }
.gfm-close-btn { border: 0; background: transparent; font-size: 22px; cursor: pointer; line-height: 1; color: var(--text-tertiary); }
.gfm-content { padding: 16px 18px; }
.gfm-meta { margin-bottom: 12px; font-size: 12px; color: var(--text-secondary); }
.gfm-pre { white-space: pre-wrap; word-break: break-word; background: var(--bg-inset); border: 1px solid var(--border); border-radius: 12px; padding: 14px; font-size: 12px; line-height: 1.55; max-height: 60vh; overflow: auto; }
.gfm-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.gfm-copy-btn { border: 1px solid var(--border); background: var(--bg-card); padding: 8px 12px; border-radius: 10px; cursor: pointer; color: var(--text-primary); }
.gfm-confirm-btn { border: 0; background: var(--text-primary); color: var(--text-inverse); padding: 8px 12px; border-radius: 10px; cursor: pointer; }
/* site-health-scorer */
.kpi-denominator { font-size: 0.55em; color: var(--text-tertiary); }
/* pagespeed */
.loading-placeholder { text-align: center; padding: var(--space-md); color: var(--text-tertiary); }
/* ai billing nudge */
.ai-billing-note { color: var(--text-muted); font-size: .85em; }
.ai-billing-btn { margin-top: .5rem; display: inline-block; background: linear-gradient(135deg, var(--cta-gradient-start, #3b82f6), var(--cta-gradient-end, #8b5cf6)); color: #fff; padding: .4rem 1rem; border-radius: 6px; text-decoration: none; font-size: .85em; font-weight: 600; }

/* upgrade nudge */
.upgrade-nudge-row { display: flex; align-items: flex-start; gap: 10px; }
.upgrade-nudge-icon { font-size: 1.3rem; flex-shrink: 0; margin-top: 1px; }
.upgrade-nudge-body { flex: 1; }
.upgrade-nudge-title { font-weight: 600; margin-bottom: 4px; }
.upgrade-nudge-cta { display: inline-block; margin-top: 6px; padding: 6px 14px; background: var(--bg-card); color: var(--text-primary); border-radius: 8px; font-weight: 700; font-size: 0.82rem; text-decoration: none; transition: opacity 0.2s; }
.upgrade-nudge-close { background: rgba(255,255,255,0.2); border: none; color: #fff; cursor: pointer; border-radius: 50%; width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; font-size: 14px; flex-shrink: 0; }

/* agent view — full header styles live in agent-view.mjs _buildAgentStyles() */

/* data health strip */
.data-health-strip { background: var(--dh-bg); border: 1px solid var(--dh-border); border-left: 3px solid var(--dh-accent); border-radius: 6px; padding: 10px 14px; margin: 8px 0; font-size: 13px; color: var(--text-secondary, #475569); }
.data-health-strip[data-severity="warn"] { --dh-accent: var(--warning, #f59e0b); --dh-bg: rgba(245,158,11,0.08); --dh-border: rgba(245,158,11,0.35); }
.data-health-strip[data-severity="info"] { --dh-accent: var(--info, #38bdf8); --dh-bg: rgba(56,189,248,0.08); --dh-border: rgba(56,189,248,0.35); }
.data-health-strip-title { font-weight: 600; color: var(--dh-accent); margin-bottom: 4px; }
.data-health-strip-list { margin: 0; padding-left: 18px; }
.data-health-strip-item { margin: 2px 0; }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* RESPONSIVE                                                      */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/* â”€â”€ Tablet breakpoint â”€â”€ */
@media (max-width: 1024px) {
  .kpi-strip { grid-template-columns: repeat(3, 1fr); }
  .kpi-card-untapped { grid-column: span 2; }
  .ai-forecast-grid { grid-template-columns: repeat(2, 1fr); }
  .ai-rewrites-grid { grid-template-columns: 1fr; }
  .ca-grid { grid-template-columns: 1fr; }
  .ai-fc-signals { grid-template-columns: 1fr; }

  /* Full-list table responsive â€” hide low-value columns */
  .full-list-table { min-width: 0; overflow-x: auto; }
  .fl-header, .fl-row {
    grid-template-columns: 40px 30px 1fr 70px 80px;
  }
  .fl-time, .fl-pages { display: none; }

  /* Action page card responsive */
  .action-page-card { padding: var(--space-md); }
  .apc-keywords-list { gap: 3px; }
  .apc-metrics-row { flex-wrap: wrap; gap: var(--space-sm); }
}

.kom-mobile-summary { display: none; }
.mobile-more-opportunities { display: none; }

@media (max-width: 640px) {
  /* Nav + topbar + labels handled by 768px bottom-bar breakpoint */
  /* Only content layout overrides here */
  .kpi-strip { grid-template-columns: repeat(2, 1fr); }
  .kpi-strip-compact { grid-template-columns: 1fr; }
  .kpi-card-untapped { grid-column: span 2; }
  .kpi-value-hero { font-size: 1.5rem !important; }
  .wm-meta { flex-direction: column; gap: 4px; }
  .health-breakdown { grid-template-columns: 1fr; }
  .pulse-hero { flex-direction: column-reverse; align-items: center; text-align: center; gap: var(--space-md); }
  .priority-card { flex-direction: column; }
  .pc-rank { display: none; }
  .pc-start { align-self: stretch; text-align: center; }

  /* Pulse mobile enhancements */
  .narrative-block {
    font-size: var(--text-2xl);
    line-height: 1.3;
    margin-bottom: var(--space-lg);
  }
  .narrative-line {
    margin-bottom: var(--space-sm);
    font-weight: 600;
  }
  .trend-indicator-area {
    margin-top: var(--space-md);
  }
  .progress-tracker {
    font-size: var(--text-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .progress-text { display: none; }

  .qw-grid { grid-template-columns: 1fr; }
  .explore-row { flex-wrap: wrap; }
  .er-pages, .er-effort { display: none; }
  .ca-grid { grid-template-columns: 1fr; }
  .lf-kpis { flex-wrap: wrap; gap: var(--space-md); }
  .lf-label { min-width: 60px; font-size: 0.68rem; }
  .exec-findings { gap: var(--space-xs); }
  .ai-forecast-grid { grid-template-columns: 1fr; }
  .ai-fc-signals { grid-template-columns: 1fr; }
  .ai-rewrites-grid { grid-template-columns: 1fr; }
  .ai-chat-suggestions { flex-wrap: wrap; }
  .ai-suggest-chip { font-size: var(--text-xs); }

  /* Action tab mobile styles */
  .mission-cards { gap: var(--space-sm); }
  .mission-card { width: 100%; }
  .action-nav {
    flex-direction: column;
    gap: var(--space-sm);
    width: 100%;
  }
  .action-nav button {
    min-height: 44px;
    font-size: 16px;
    padding: var(--space-sm) var(--space-md);
  }
  .full-list-container { display: none !important; } /* Hide full list on mobile */
  .expand-control { display: none; } /* Hide expand control on mobile */
  .mobile-more-opportunities { display: block; }
  .mobile-more-opportunities-details {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .mobile-more-opportunities-summary {
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    padding: var(--space-md);
    cursor: pointer;
  }
  .mobile-more-opportunities-summary::-webkit-details-marker { display: none; }
  .mobile-more-opportunities-summary::marker { display: none; content: ''; }
  .mobile-more-opportunities-heading {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .mobile-more-opportunities-title {
    color: var(--text-primary);
    font-weight: 600;
  }
  .mobile-more-opportunities-subtitle {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.4;
  }
  .mobile-more-opportunities-chevron {
    color: var(--text-tertiary);
    transition: transform 0.2s ease;
  }
  .mobile-more-opportunities-details[open] .mobile-more-opportunities-chevron {
    transform: rotate(180deg);
  }
  .mobile-more-opportunities-list {
    display: grid;
    gap: var(--space-sm);
    padding: 0 var(--space-md) var(--space-md);
  }
  .mobile-more-opportunity-card {
    background: rgba(255,255,255,0.03);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: var(--space-sm);
  }
  .mobile-more-opportunity-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    margin-bottom: 8px;
  }
  .mobile-more-opportunity-rank {
    color: var(--text-tertiary);
    font-size: var(--text-xs);
    font-weight: 700;
  }
  .mobile-more-opportunity-severity {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: var(--text-xs);
    font-weight: 600;
  }
  .mobile-more-opportunity-severity-critical { background: rgba(239,68,68,0.12); color: var(--sev-critical); }
  .mobile-more-opportunity-severity-high { background: rgba(249,115,22,0.12); color: var(--sev-high); }
  .mobile-more-opportunity-severity-medium { background: rgba(245,158,11,0.12); color: var(--sev-medium-text); }
  .mobile-more-opportunity-severity-low { background: rgba(16,185,129,0.12); color: var(--success); }
  .mobile-more-opportunity-title {
    color: var(--text-primary);
    font-weight: 600;
    line-height: 1.4;
  }
  .mobile-more-opportunity-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    margin-top: 8px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }
  .mobile-more-opportunity-actions {
    display: flex;
    gap: var(--space-sm);
    margin-top: var(--space-sm);
  }
  .mobile-more-opportunity-share,
  .mobile-more-opportunity-start {
    flex: 1;
    min-height: 40px;
    border-radius: 10px;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .mobile-more-opportunity-share {
    background: transparent;
    color: var(--text-primary);
    border: 1px solid var(--border);
  }
  .mobile-more-opportunity-start {
    background: var(--accent);
    color: #fff;
    border: none;
  }

  /* Action page card mobile */
  .action-page-card { padding: var(--space-sm); }
  .apc-compare-box { font-size: var(--text-xs); padding: var(--space-xs) var(--space-sm); }
  .apc-code-block { font-size: 0.68rem; overflow-x: auto; }
  .apc-keywords-list { gap: 2px; }
  .apc-keyword-pill { font-size: 0.65rem; padding: 1px 5px; }
  .apc-metrics-row { flex-direction: column; gap: 2px; }

  /* Explore tab mobile styles */
  .keyword-opportunity-map .kom-chart-container { display: none; }
  .keyword-opportunity-map .kom-mobile-summary {
    display: block;
    margin-top: var(--space-md);
    padding: var(--space-md);
    background: var(--bg-inset);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }
  .kom-mobile-intro,
  .kom-mobile-note {
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--text-secondary);
  }
  .kom-mobile-intro { margin: 0; }
  .kom-mobile-note { margin: var(--space-sm) 0 0; }
  .kom-mobile-list {
    display: grid;
    gap: var(--space-sm);
    margin-top: var(--space-sm);
  }
  .kom-mobile-card {
    display: flex;
    gap: var(--space-sm);
    align-items: flex-start;
    padding: var(--space-sm);
    background: rgba(255,255,255,0.03);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .kom-mobile-rank {
    min-width: 32px;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    background: rgba(59,130,246,0.14);
    color: var(--accent);
    font-size: var(--text-xs);
    font-weight: 700;
  }
  .kom-mobile-copy {
    flex: 1;
    min-width: 0;
  }
  .kom-mobile-keyword {
    color: var(--text-primary);
    font-weight: 600;
    line-height: 1.35;
    word-break: break-word;
  }
  .kom-mobile-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    margin-top: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .explore-section { overflow-x: auto; } /* Allow horizontal scrolling for charts */

  /* AI tab mobile styles */
  .ai-chat-primary {
    min-height: 100vh;
    margin: 0;
  }
  .ai-chat-primary .ai-chat-container {
    min-height: 100vh;
  }
  .ai-chat-primary .ai-chat-messages {
    min-height: calc(100vh - 160px);
  }
  .ai-chat-input {
    font-size: 16px; /* Prevent iOS zoom */
    min-height: 44px; /* Touch target minimum */
  }
  .ai-chat-send {
    min-height: 44px;
    min-width: 44px;
  }
  .ai-chat-suggestions {
    overflow-x: auto;
    flex-wrap: nowrap;
    -webkit-overflow-scrolling: touch;
  }
  .ai-suggest-chip {
    flex-shrink: 0;
    font-size: 16px; /* Prevent iOS zoom */
    min-height: 44px;
    padding: var(--space-sm) var(--space-md);
  }
}

@media print {
  .topbar, .action-nav, .pc-start, .qw-go, .er-start, .show-all-btn, .filter-btn { display: none !important; }
  .view { display: block !important; max-width: 100%; }
  .priority-card { break-inside: avoid; }
  .ai-chat-section, .ai-chat-container { display: none !important; }

  /* ── Share-specific print rules ──────────────────────────────── */
  .share-cta-bar { display: none !important; }
  .share-banner { break-inside: avoid; border: 1px solid #ccc; background: #fff !important; }
  .share-banner a { color: #000 !important; text-decoration: underline; }
  .export-menu, #export-menu { display: none !important; }
  body { font-size: 10pt; }
  .section, .metric-card { break-inside: avoid; page-break-inside: avoid; }
  .metric-card { box-shadow: none; border: 1px solid #ddd; }
  .er-table th, .er-table td { padding: 4px 8px; font-size: 9pt; }
}


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* AI ENGINE COMPONENTS                                             */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/* AI status dot in topbar */
.ai-status-dot {
  font-size: var(--text-xs);
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.ai-status-dot.ai-online {
  background: rgba(16, 185, 129, 0.1);
  color: var(--success);
}
.ai-status-dot.ai-offline {
  background: rgba(239, 68, 68, 0.1);
  color: var(--sev-critical);
}

/* AI badge */
.ai-badge {
  font-size: var(--text-xs);
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-full);
  background: rgba(99, 102, 241, 0.1);
  color: #6366f1;
  margin-left: var(--space-xs);
}

/* AI Content Rewrites in Pulse view */
.ai-rewrites-section {
  margin-bottom: var(--space-xl);
}
.ai-rewrites-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--space-md);
}
.ai-rewrite-card {
  background: var(--bg-card);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-left: 3px solid #6366f1;
}
.ai-rw-url {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  margin-bottom: var(--space-sm);
}
.ai-rw-field {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-lg);
  align-items: start;
  margin-bottom: var(--space-md);
  padding-bottom: var(--space-md);
  border-bottom: 1px solid var(--border);
}

.ai-rw-field:last-of-type {
  border-bottom: none;
  margin-bottom: 0;
  padding-bottom: 0;
}

.ai-rw-column {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.ai-rw-label {
  display: block;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: 2px;
}

.ai-rw-before {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  opacity: 0.7;
  padding: var(--space-sm);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  line-height: var(--leading-normal);
  min-height: 40px;
  display: flex;
  align-items: center;
}

.ai-rw-after {
  font-size: var(--text-sm);
  color: var(--text-primary);
  font-weight: 500;
  padding: var(--space-sm);
  background: var(--bg-body);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  line-height: var(--leading-normal);
  min-height: 40px;
  display: flex;
  align-items: center;
}
.ai-rw-confidence {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: var(--space-xs);
}
.ai-confidence-bar {
  display: inline-block;
  width: 60px;
  height: 4px;
  background: var(--bg-inset);
  border-radius: var(--radius-full);
  position: relative;
  overflow: hidden;
}
.ai-confidence-bar::after {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  height: 100%;
  width: var(--confidence, 70%);
  background: #6366f1;
  border-radius: var(--radius-full);
}
.ai-rw-reasoning {
  font-size: var(--text-xs);
  color: var(--text-secondary);
  margin-top: var(--space-sm);
  padding: var(--space-sm);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  line-height: var(--leading-normal);
}

/* AI Engine Status in Pulse */
.ai-status-section {
  margin-bottom: var(--space-xl);
}
.ai-status-card {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-md);
  background: var(--bg-card);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
}
.ai-status-indicator {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.ai-status-indicator.ai-online {
  background: var(--success);
  box-shadow: 0 0 6px rgba(16, 185, 129, 0.4);
}
.ai-status-indicator.ai-offline {
  background: var(--sev-critical);
}
.ai-status-info {
  flex: 1;
}
.ai-status-info strong {
  font-size: var(--text-base);
}

/* â”€â”€ AI VIEW â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.ai-header-section {
  margin-bottom: var(--space-xl);
}
.ai-header-card {
  display: flex;
  align-items: center;
  gap: var(--space-lg);
  padding: var(--space-lg);
  background: var(--bg-card);
  border-radius: var(--radius-lg);
  border: 1px solid var(--border);
}
.ai-header-icon {
  font-size: 2rem;
  color: #6366f1;
}
.ai-header-info h2 {
  margin: 0;
  font-size: var(--text-lg);
}
.ai-live-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}
.ai-live-dot.ai-online {
  background: var(--success);
  box-shadow: 0 0 8px rgba(16, 185, 129, 0.5);
  animation: ai-pulse 2s ease-in-out infinite;
}
.ai-live-dot.ai-offline {
  background: var(--sev-critical);
}
@keyframes ai-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
.ai-capabilities {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-top: var(--space-sm);
}
.ai-cap-chip {
  font-size: var(--text-xs);
  padding: 2px 8px;
  background: var(--bg-inset);
  border-radius: var(--radius-full);
  color: var(--text-secondary);
}

/* AI Chat */
.ai-chat-section {
  margin-bottom: var(--space-xl);
}
.ai-chat-container {
  background: var(--bg-card);
  border-radius: var(--radius-lg);
  border: 1px solid var(--border);
  overflow: hidden;
}
.ai-chat-messages {
  max-height: 400px;
  overflow-y: auto;
  padding: var(--space-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.ai-chat-msg {
  display: flex;
  gap: var(--space-sm);
  align-items: flex-start;
}
.ai-msg-icon {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: var(--text-xs);
  font-weight: 700;
}
.ai-msg-system .ai-msg-icon {
  background: rgba(99, 102, 241, 0.1);
  color: #6366f1;
}
.ai-msg-user .ai-msg-icon {
  background: rgba(59, 130, 246, 0.1);
  color: #3b82f6;
}
.ai-msg-body {
  flex: 1;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--text-primary);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-md);
}
.ai-msg-system .ai-msg-body {
  background: var(--bg-inset);
}
.ai-msg-user .ai-msg-body {
  background: rgba(59, 130, 246, 0.08);
}
.ai-msg-error .ai-msg-body {
  background: rgba(239, 68, 68, 0.08);
  color: var(--sev-critical);
}
.ai-typing {
  display: inline-block;
  animation: ai-blink 1s ease-in-out infinite;
  color: var(--text-tertiary);
}
@keyframes ai-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}
.ai-chat-input-area {
  display: flex;
  gap: var(--space-sm);
  padding: var(--space-md);
  border-top: 1px solid var(--border);
}
.ai-chat-input {
  flex: 1;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  font-size: var(--text-sm);
  background: var(--bg-body);
  color: var(--text-primary);
  outline: none;
}
.ai-chat-input:focus {
  border-color: #6366f1;
  box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.15);
}
.ai-chat-send {
  padding: var(--space-sm) var(--space-lg);
  background: #6366f1;
  color: white;
  border: none;
  border-radius: var(--radius-full);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s;
}
.ai-chat-send:hover:not(:disabled) {
  background: #4f46e5;
}
.ai-chat-send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.ai-chat-suggestions {
  display: flex;
  gap: var(--space-xs);
  padding: 0 var(--space-md) var(--space-md);
  flex-wrap: wrap;
}
.ai-suggest-chip {
  font-size: var(--text-xs);
  padding: 4px 10px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}
.ai-suggest-chip:hover {
  background: rgba(99, 102, 241, 0.08);
  border-color: #6366f1;
  color: #6366f1;
}

/* AI Chat Primary (50% viewport height) */
.ai-chat-primary {
  margin: var(--space-xl) 0;
  flex: 1;
  min-height: 50vh;
  display: flex;
  flex-direction: column;
}

.ai-chat-primary .ai-chat-container {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 50vh;
}

.ai-chat-primary .ai-chat-messages {
  flex: 1;
  max-height: none;
  min-height: calc(50vh - 120px);
}

/* AI Status Minimal (bottom of tab) */
.ai-status-minimal {
  margin-top: var(--space-2xl);
  padding-top: var(--space-lg);
  border-top: 1px solid var(--border);
}

.ai-status-card {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

.ai-status-icon {
  font-size: var(--text-sm);
  color: #6366f1;
}

.ai-status-text {
  flex: 1;
}

/* AI Rewrites full list */
.ai-rewrites-full-section {
  margin-bottom: var(--space-xl);
}
.ai-rewrites-controls {
  display: flex;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.ai-rewrite-card-full {
  background: var(--bg-card);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  border: 1px solid var(--border);
  border-left: 3px solid #6366f1;
  margin-bottom: var(--space-md);
}
.ai-rw-url-full {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  margin-bottom: var(--space-md);
}
.ai-rw-url-full a {
  color: #6366f1;
  text-decoration: none;
}
.ai-rw-url-full a:hover {
  text-decoration: underline;
}

.rw-accept-btn,
.rw-reject-btn {
  padding: var(--space-xs) var(--space-sm);
  border: none;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
  flex: 1;
}

.rw-accept-btn {
  background: var(--success);
  color: white;
}

.rw-accept-btn:hover {
  opacity: 0.9;
  transform: translateY(-1px);
}

.rw-reject-btn {
  background: var(--bg-inset);
  color: var(--text-secondary);
  border: 1px solid var(--border);
}

.rw-reject-btn:hover {
  background: var(--bg-card-hover);
  border-color: var(--text-tertiary);
}

.ai-rw-actions {
  display: flex;
  gap: var(--space-sm);
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
}

.ai-rw-note {
  font-size: var(--text-xs);
  color: var(--accent);
  background: rgba(99, 102, 241, 0.05);
  border: 1px solid rgba(99, 102, 241, 0.1);
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  margin-top: var(--space-md);
  font-style: italic;
  line-height: var(--leading-normal);
}

.ai-rewrite-card-full.accepted {
  opacity: 0.6;
  background: var(--success-bg);
  border-left-color: var(--success);
}

/* AI Forecasts */
.ai-forecast-section {
  margin-bottom: var(--space-xl);
}
.ai-forecast-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: var(--space-md);
}
.ai-forecast-card {
  background: var(--bg-card);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  border: 1px solid var(--border);
  text-align: center;
}
.ai-fc-metric {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: var(--space-sm);
}
.ai-fc-values {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
}
.ai-fc-current {
  font-size: var(--text-base);
  color: var(--text-secondary);
}
.ai-fc-arrow {
  color: var(--text-tertiary);
}
.ai-fc-predicted {
  font-size: var(--text-lg);
  font-weight: 700;
  color: var(--text-primary);
}
.ai-fc-change {
  font-size: var(--text-sm);
  font-weight: 600;
}
.ai-fc-change.positive {
  color: var(--success);
}
.ai-fc-change.negative {
  color: var(--sev-critical);
}
.ai-fc-reasoning {
  font-size: var(--text-xs);
  color: var(--text-secondary);
  margin-top: var(--space-sm);
  line-height: var(--leading-normal);
}
.ai-forecast-summary {
  margin-top: var(--space-md);
  padding: var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
}

/* AI Summary */
.ai-summary-section {
  margin-bottom: var(--space-xl);
}
.ai-summary-content {
  padding: var(--space-md);
  background: var(--bg-card);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--text-secondary);
  white-space: pre-line;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   NEW SECTIONS â€” Full data surface
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/* Enhanced Content Audit */
.ca-grid-enhanced {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--space-md);
}
.ca-card-enhanced {
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
}
.ca-card-header {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  margin-bottom: var(--space-sm);
}
.ca-score-ring {
  font-size: 1.4rem;
  font-weight: 800;
  min-width: 42px;
  text-align: center;
}
.ca-card-path { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ca-title { font-size: var(--text-xs); color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ca-card-meta { display: flex; gap: var(--space-sm); flex-wrap: wrap; margin-bottom: var(--space-sm); }
.ca-meta-chip {
  font-size: var(--text-xs);
  padding: 2px 8px;
  border-radius: 12px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}
.ca-meta-chip.ca-issues { color: var(--sev-high); border-color: var(--sev-high); }
.ca-meta-chip.ca-ok { color: var(--success); border-color: var(--success); }
.ca-issues-list { display: flex; flex-direction: column; gap: 2px; margin-bottom: var(--space-xs); }
.ca-issue-item { font-size: var(--text-xs); color: var(--sev-high); }
.ca-issue-more { font-size: var(--text-xs); color: var(--text-tertiary); font-style: italic; }
.ca-suggestions { display: flex; flex-direction: column; gap: 2px; }
.ca-suggestion { font-size: var(--text-xs); color: var(--success); }

/* Striking Distance Table */
.striking-distance-table { margin-top: var(--space-sm); }
.sd-grid { display: flex; flex-direction: column; gap: var(--space-xs); margin-top: var(--space-xs); }
.sd-row {
  display: flex; align-items: center; gap: var(--space-md);
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  flex-wrap: wrap;
}
.sd-query { font-weight: 600; color: var(--text-primary); min-width: 120px; flex: 1; }
.sd-pos { color: var(--sev-medium-text); font-weight: 600; min-width: 60px; }
.sd-gap { color: var(--text-tertiary); font-size: var(--text-xs); min-width: 120px; }
.sd-impressions { color: var(--text-secondary); font-size: var(--text-xs); }
.sd-ctr { color: var(--text-secondary); font-size: var(--text-xs); }
.sd-projected { color: var(--success); font-size: var(--text-xs); font-weight: 600; }

/* High Impressions Low CTR */
.high-imp-low-ctr { margin-top: var(--space-sm); }
.tk-kw.tk-warn { border-color: var(--sev-high); color: var(--sev-high); }
.tk-kw.tk-warn small { color: var(--text-tertiary); }

/* Intent Distribution */
.intent-dist-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
}
.intent-card {
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  text-align: center;
}
.intent-icon { font-size: 1.5rem; margin-bottom: var(--space-xs); }
.intent-name { font-weight: 700; text-transform: capitalize; color: var(--text-primary); margin-bottom: var(--space-xs); }
.intent-count { font-size: var(--text-sm); color: var(--text-secondary); margin-bottom: var(--space-sm); }
.intent-bar {
  height: 6px;
  background: var(--bg-card);
  border-radius: 3px;
  overflow: hidden;
}
.intent-bar-fill {
  height: 100%;
  border-radius: 3px;
  transition: width 0.3s ease;
}

/* High Value Queries */
.high-value-queries { margin-top: var(--space-lg); }
.hvq-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--space-sm);
  margin-top: var(--space-sm);
}
.hvq-card {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}
.hvq-query { font-weight: 600; color: var(--text-primary); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hvq-intent { font-size: var(--text-xs); color: var(--text-tertiary); text-transform: capitalize; }
.hvq-value { font-weight: 800; color: var(--success); }
.hvq-content-type { font-size: var(--text-xs); color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); padding: 1px 6px; border-radius: 8px; }

/* Device Breakdown */
.device-dist-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--space-md);
  margin-bottom: var(--space-md);
}
.device-card {
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  text-align: center;
}
.device-icon { font-size: 2rem; margin-bottom: var(--space-xs); }
.device-name { font-weight: 700; text-transform: capitalize; color: var(--text-primary); margin-bottom: var(--space-sm); }
.device-stats { display: flex; flex-direction: column; gap: 2px; font-size: var(--text-sm); color: var(--text-secondary); }
.device-page-details { margin-top: var(--space-md); }
.device-pages-grid { display: flex; flex-direction: column; gap: var(--space-xs); margin-top: var(--space-sm); }
.device-page-row {
  display: flex; align-items: center; gap: var(--space-md);
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}
.dp-path { font-weight: 600; color: var(--text-primary); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dp-devices { display: flex; gap: var(--space-xs); flex-wrap: wrap; }
.dp-chip {
  font-size: var(--text-xs);
  padding: 2px 6px;
  border-radius: 8px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}

/* Indexing Details */
.indexing-summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: var(--space-md);
  margin-bottom: var(--space-md);
}
.idx-card {
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  text-align: center;
}
.idx-card.idx-ok { border-color: var(--success); }
.idx-card.idx-warn { border-color: var(--sev-high); }
.idx-card.idx-bad { border-color: var(--sev-critical); }
.idx-value { font-size: 1.5rem; font-weight: 800; display: block; color: var(--text-primary); }
.idx-label { font-size: var(--text-sm); color: var(--text-secondary); }
.idx-detail-row {
  display: flex; align-items: center; gap: var(--space-md);
  padding: var(--space-sm) 0;
  border-bottom: 1px solid var(--border);
  font-size: var(--text-sm);
}
.idx-detail-label { color: var(--text-secondary); min-width: 180px; }
.idx-detail-value { color: var(--text-primary); font-weight: 600; }
.idx-pages-detail { margin-top: var(--space-md); }
.idx-pages-grid { display: flex; flex-direction: column; gap: var(--space-xs); margin-top: var(--space-sm); }
.idx-page-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}
.idx-page-path { color: var(--text-primary); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.idx-page-status { font-size: var(--text-xs); font-weight: 600; flex-shrink: 0; }

/* Competitor Leaderboard */
.competitor-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.competitor-card {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.comp-rank { font-weight: 800; color: var(--text-tertiary); min-width: 32px; }
.comp-domain { font-weight: 600; color: var(--text-primary); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comp-stats { display: flex; gap: var(--space-sm); flex-wrap: wrap; }
.comp-stat { font-size: var(--text-xs); padding: 2px 8px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border); color: var(--text-secondary); }
.comp-stat.comp-threat { border-color: currentColor; font-weight: 600; }

/* Responsive adjustments for new sections */
@media (max-width: 640px) {
  .intent-dist-grid { grid-template-columns: repeat(2, 1fr); }
  .device-dist-grid { grid-template-columns: repeat(2, 1fr); }
  .hvq-grid { grid-template-columns: 1fr; }
  .ca-grid-enhanced { grid-template-columns: 1fr; }
  .indexing-summary-grid { grid-template-columns: repeat(2, 1fr); }
  .sd-row { flex-direction: column; align-items: flex-start; gap: var(--space-xs); }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   PROGRESSIVE DISCLOSURE â€” Pulse Layer 2, Explore Cards,
   Mission Control (Action Dashboard)
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/* â”€â”€â”€ Pulse Layer 2 Divider â”€â”€â”€ */
.pulse-layer2 {
  margin-top: var(--space-xl);
}
.layer2-divider {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.layer2-divider::before,
.layer2-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: linear-gradient(to right, transparent, var(--border), transparent);
}
.layer2-label { white-space: nowrap; }

/* â”€â”€â”€ Pulse Reveal (collapsible <details>) â”€â”€â”€ */
.pulse-reveal {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  margin-bottom: var(--space-md);
  overflow: hidden;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.pulse-reveal:hover {
  border-color: color-mix(in srgb, var(--accent) 30%, var(--border));
}
.pulse-reveal[open] {
  border-color: color-mix(in srgb, var(--accent) 25%, var(--border));
  box-shadow: 0 2px 12px color-mix(in srgb, var(--accent) 6%, transparent);
}
.pulse-reveal-summary {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-md) var(--space-lg);
  cursor: pointer;
  user-select: none;
  list-style: none;
  transition: background 0.15s ease;
}
.pulse-reveal-summary::-webkit-details-marker { display: none; }
.pulse-reveal-summary::marker { display: none; content: ''; }
.pulse-reveal-summary:hover {
  background: color-mix(in srgb, var(--accent) 4%, transparent);
}
.pr-icon {
  font-size: 1.25rem;
  flex-shrink: 0;
  width: 28px;
  text-align: center;
}
.pr-title {
  font-weight: 700;
  color: var(--text-primary);
  font-size: var(--text-base);
}
.pr-hint {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pr-chevron {
  color: var(--text-tertiary);
  font-size: 1rem;
  flex-shrink: 0;
  transition: transform 0.25s ease;
  margin-left: auto;
}
.pulse-reveal[open] > .pulse-reveal-summary .pr-chevron {
  transform: rotate(90deg);
}
.pulse-reveal-body {
  padding: 0 var(--space-lg) var(--space-lg) var(--space-lg);
  border-top: 1px solid var(--border);
  animation: revealSlide 0.25s ease;
}
@keyframes revealSlide {
  from { opacity: 0; transform: translateY(-6px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* â”€â”€â”€ Explore Cards (collapsible <details>) â”€â”€â”€ */
.explore-cards {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.explore-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  overflow: hidden;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.explore-card:hover {
  border-color: color-mix(in srgb, var(--accent) 30%, var(--border));
}
.explore-card[open] {
  border-color: color-mix(in srgb, var(--accent) 20%, var(--border));
  box-shadow: 0 2px 12px color-mix(in srgb, var(--accent) 6%, transparent);
}
.ec-summary {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-md) var(--space-lg);
  cursor: pointer;
  user-select: none;
  list-style: none;
  transition: background 0.15s ease;
}
.ec-summary::-webkit-details-marker { display: none; }
.ec-summary::marker { display: none; content: ''; }
.ec-summary:hover {
  background: color-mix(in srgb, var(--accent) 4%, transparent);
}
.ec-icon {
  font-size: 1.5rem;
  flex-shrink: 0;
  width: 32px;
  text-align: center;
}
.ec-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ec-title {
  font-weight: 700;
  color: var(--text-primary);
  font-size: var(--text-base);
}
.ec-hook {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ec-chevron {
  color: var(--text-tertiary);
  font-size: 1rem;
  flex-shrink: 0;
  transition: transform 0.25s ease;
  margin-left: var(--space-sm);
}
.explore-card[open] > .ec-summary .ec-chevron {
  transform: rotate(90deg);
}
.ec-body {
  padding: 0 var(--space-lg) var(--space-lg) var(--space-lg);
  border-top: 1px solid var(--border);
  animation: revealSlide 0.25s ease;
}
.ec-so-what {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  margin-top: var(--space-lg);
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  border-left: 3px solid var(--accent);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}
.ec-sw-icon {
  flex-shrink: 0;
  font-size: 1rem;
  margin-top: 1px;
}
.ec-action-btn {
  background: none;
  border: none;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
  padding: 0;
  font-size: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.ec-action-btn:hover {
  color: var(--text-primary);
}

/* â”€â”€â”€ Keyword Ranking Table â”€â”€â”€ */
.kw-filter-tabs {
  display: flex;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
  flex-wrap: wrap;
  font-size: var(--text-xsm);
}
.kw-filter-btn {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-xs) var(--space-sm);
  color: var(--text-secondary);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}
.kw-filter-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-secondary));
}
.kw-filter-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: white;
}
.kw-ranking-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
}
.kw-ranking-table thead th {
  background: var(--bg-secondary);
  padding: var(--space-sm) var(--space-md);
  text-align: center;
  font-weight: 600;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border);
  font-size: var(--text-xsm);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
/* Keyword column header: left-align for readability */
.kw-ranking-table thead th:nth-child(1) { text-align: left; }

.kw-row {
  border-bottom: 1px solid var(--border);
  transition: background-color 0.15s ease;
}
.kw-row:hover {
  background: color-mix(in srgb, var(--text-primary) 3%, transparent);
}
.kw-row td {
  padding: var(--space-sm) var(--space-md);
  color: var(--text-primary);
}
.kw-row-declining {
  border-left: 3px solid var(--danger);
}
.kw-row-declining td:first-child {
  color: var(--danger);
  font-weight: 600;
}
.kw-row-improving {
  border-left: 3px solid var(--success);
}
.kw-row-improving td:first-child {
  color: var(--success);
  font-weight: 600;
}
.kw-col-keyword {
  min-width: 150px;
  font-weight: 500;
}
.kw-col-position {
  text-align: center;
  min-width: 80px;
}
.kw-col-change {
  text-align: center;
  min-width: 70px;
  font-family: var(--font-mono);
  font-weight: 600;
}
.kw-col-impressions {
  text-align: right;
  min-width: 90px;
  font-family: var(--font-mono);
}
.kw-col-clicks {
  text-align: right;
  min-width: 70px;
  font-family: var(--font-mono);
}
.kw-col-ctr {
  text-align: right;
  min-width: 70px;
  font-family: var(--font-mono);
}
.kw-col-intent {
  min-width: 100px;
  text-align: center;
}

/* Intent badges in keyword table */
.kw-intent-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 10px;
  font-size: var(--text-xsm);
  font-weight: 600;
  text-transform: capitalize;
  letter-spacing: 0.02em;
}
.kw-intent-transactional {
  background: color-mix(in srgb, var(--success) 15%, transparent);
  color: var(--success);
}
.kw-intent-commercial {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent);
}
.kw-intent-informational {
  background: color-mix(in srgb, var(--info, #60a5fa) 15%, transparent);
  color: var(--info, #60a5fa);
}
.kw-intent-navigational {
  background: color-mix(in srgb, var(--warning, #fbbf24) 15%, transparent);
  color: var(--warning, #fbbf24);
}

.kw-col-action {
  text-align: center;
  min-width: 120px;
}
.kw-optimize-btn {
  background: none;
  border: none;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
  padding: 0;
  font-size: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  transition: color 0.15s ease;
}
.kw-optimize-btn:hover {
  color: var(--text-primary);
}
.kw-critical-view {
  border: 1px solid var(--danger);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--danger) 4%, var(--bg-card));
  padding: var(--space-md);
  margin-bottom: var(--space-md);
}
.kw-critical-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
  font-weight: 700;
  color: var(--danger);
  font-size: var(--text-sm);
}
.kw-critical-icon {
  font-size: 1.2em;
  line-height: 1;
}
.kw-critical-message {
  font-size: var(--text-xsm);
  color: var(--text-secondary);
  line-height: 1.5;
}

/* â”€â”€â”€ Pagination Controls â”€â”€â”€ */
.kw-pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-md);
  margin-top: var(--space-lg);
  padding: var(--space-md);
  border-top: 1px solid var(--border);
  font-size: var(--text-xsm);
}
.kw-page-btn {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-xs) var(--space-sm);
  color: var(--text-secondary);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
  font-size: var(--text-xsm);
}
.kw-page-btn:hover:not(:disabled) {
  background: var(--bg-tertiary);
  border-color: var(--accent);
  color: var(--accent);
}
.kw-page-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.kw-page-info {
  color: var(--text-secondary);
  font-weight: 500;
  min-width: 50px;
  text-align: center;
}

/* â”€â”€â”€ Mobile Responsiveness â”€â”€â”€ */
.kw-table-container {
  position: relative;
  overflow-x: auto;
  overflow-y: visible;
  -webkit-overflow-scrolling: touch;
  border-radius: var(--radius-md);
}
.kw-ranking-table {
  min-width: 100%;
  width: 100%;
}
@media (max-width: 768px) {
  .kw-ranking-table {
    font-size: var(--text-xsm);
  }
  .kw-col-keyword {
    min-width: 120px;
  }
  .kw-col-position {
    min-width: 60px;
  }
  .kw-col-change {
    min-width: 50px;
  }
  .kw-col-impressions,
  .kw-col-clicks {
    min-width: 70px;
  }
  .kw-col-ctr {
    min-width: 50px;
  }
  .kw-col-intent {
    min-width: 70px;
  }
  .kw-col-action {
    min-width: 80px;
  }
  .kw-optimize-btn {
    font-size: var(--text-xsm);
    padding: 2px 4px;
  }
}
@media (max-width: 480px) {
  .kw-filter-tabs {
    flex-direction: column;
    gap: var(--space-xs);
  }
  .kw-filter-btn {
    width: 100%;
    text-align: center;
  }
  .kw-pagination {
    flex-wrap: wrap;
    gap: var(--space-sm);
  }
  .kw-page-btn {
    flex: 1;
    min-width: 60px;
  }
}

/* â”€â”€â”€ Column Headers (Sortable) â”€â”€â”€ */
.kw-col-header {
  cursor: pointer;
  user-select: none;
  position: relative;
}
.kw-col-header:hover {
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-secondary));
}
.kw-col-header::after {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-left: 4px;
  vertical-align: middle;
  opacity: 0.3;
}

/* â”€â”€â”€ Empty State â”€â”€â”€ */
.kw-empty-state {
  text-align: center;
  padding: var(--space-lg) !important;
  color: var(--text-secondary);
  font-style: italic;
}

/* â”€â”€â”€ Tooltip Support â”€â”€â”€ */
/* Browsers with title attribute auto-show tooltips; this adds styling */
td[title]::after,
th[title]::after {
  content: '';
}

/* â”€â”€â”€ Explore Header â”€â”€â”€ */
.explore-header {
  margin-bottom: var(--space-lg);
}
.explore-header h2 {
  font-size: 1.4rem;
  font-weight: 800;
  color: var(--text-primary);
  margin: 0 0 var(--space-xs) 0;
}

/* â”€â”€â”€ Mission Control (Action Dashboard) â”€â”€â”€ */
.action-dashboard {
  padding: 0;
  max-width: none;
}
.mission-header {
  margin-bottom: var(--space-lg);
}
.mission-header h2 {
  font-size: 1.4rem;
  font-weight: 800;
  color: var(--text-primary);
  margin: 0 0 var(--space-xs) 0;
}
.mission-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--space-md);
  margin-bottom: var(--space-xl);
}
.ms-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-md) var(--space-lg);
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}
.ms-card.ms-active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-card));
}
.ms-card.ms-done {
  border-color: var(--success);
  background: color-mix(in srgb, var(--success) 6%, var(--bg-card));
}
.ms-value {
  font-size: 1.75rem;
  font-weight: 800;
  color: var(--text-primary);
  line-height: 1;
}
.ms-label {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  font-weight: 500;
}

/* â”€â”€â”€ Mission Sections & Items â”€â”€â”€ */
.mission-section {
  margin-bottom: var(--space-xl);
}
.mission-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.mission-item {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.mission-item:hover {
  border-color: color-mix(in srgb, var(--accent) 25%, var(--border));
  box-shadow: 0 1px 6px color-mix(in srgb, var(--accent) 8%, transparent);
}
.mission-item.mission-active {
  border-left: 3px solid var(--accent);
}
.mi-status-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--text-tertiary);
  flex-shrink: 0;
}
.mi-dot-active {
  background: var(--accent);
  box-shadow: 0 0 6px color-mix(in srgb, var(--accent) 40%, transparent);
  animation: dotPulse 2s ease-in-out infinite;
}
@keyframes dotPulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
.mi-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mi-title {
  font-weight: 600;
  color: var(--text-primary);
  font-size: var(--text-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mi-meta {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  flex-wrap: wrap;
}
.mi-rank {
  font-weight: 800;
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  min-width: 28px;
  text-align: center;
  flex-shrink: 0;
}
.mi-resume,
.mi-start {
  padding: var(--space-xs) var(--space-md);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  border: none;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background 0.15s ease, color 0.15s ease;
}
.mi-resume {
  background: var(--accent);
  color: #fff;
}
.mi-resume:hover {
  background: color-mix(in srgb, var(--accent) 85%, #000);
}
.mi-start {
  background: var(--bg-inset);
  color: var(--accent);
  border: 1px solid var(--border);
}
.mi-start:hover {
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-inset));
  border-color: var(--accent);
}
.mi-severity {
  padding: 1px 8px;
  border-radius: 8px;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.mi-sev-critical { background: color-mix(in srgb, var(--sev-critical) 15%, transparent); color: var(--sev-critical); }
.mi-sev-high { background: color-mix(in srgb, var(--sev-high) 15%, transparent); color: var(--sev-high); }
.mi-sev-medium { background: color-mix(in srgb, var(--sev-medium) 15%, transparent); color: var(--sev-medium-text); }
.mi-sev-low { background: color-mix(in srgb, var(--sev-low, var(--success)) 15%, transparent); color: var(--sev-low, var(--success)); }

/* â”€â”€â”€ Mission Wins â”€â”€â”€ */
.mission-wins {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.mission-win {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--success) 6%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--success) 20%, var(--border));
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
}
.mw-icon {
  flex-shrink: 0;
  font-size: 1rem;
}
.mw-text {
  flex: 1;
  line-height: 1.4;
}

/* â”€â”€â”€ Mission More (<details>) â”€â”€â”€ */
.mission-more {
  margin-top: var(--space-sm);
}
.mission-more > summary {
  cursor: pointer;
}

/* â”€â”€â”€ Today's Mission Cards â”€â”€â”€ */
.mission-cards {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.mission-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.mission-card:hover {
  border-color: color-mix(in srgb, var(--accent) 25%, var(--border));
  box-shadow: 0 2px 12px color-mix(in srgb, var(--accent) 8%, transparent);
}
.mission-card.sev-critical {
  border-left: 4px solid var(--sev-critical);
}
.mission-card.sev-high {
  border-left: 4px solid var(--sev-high);
}
.mission-card.sev-medium {
  border-left: 4px solid var(--sev-medium);
}
.mission-card.sev-low {
  border-left: 4px solid var(--sev-low, var(--success));
}
.mc-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-md);
  margin-bottom: var(--space-sm);
}
.mc-title {
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0;
  flex: 1;
  line-height: 1.3;
}
.mc-rank {
  font-weight: 800;
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  background: var(--bg-inset);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  flex-shrink: 0;
}
.mc-why {
  font-size: var(--text-base);
  color: var(--text-secondary);
  margin: 0 0 var(--space-md) 0;
  line-height: 1.4;
}
.mc-details {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  margin-bottom: var(--space-lg);
}
.mc-detail {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  font-size: var(--text-sm);
  color: var(--text-tertiary);
}
.mc-detail-icon {
  font-size: 1rem;
  flex-shrink: 0;
}
.mc-outcome {
  color: var(--text-primary);
  font-weight: 600;
}
.mc-start {
  flex: 1;
  min-width: 0;
  padding: var(--space-sm) var(--space-md);
  background: var(--accent);
  color: white;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--text-base);
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease;
}
.mc-start:hover {
  background: color-mix(in srgb, var(--accent) 15%, black);
}
.mc-auto-fix {
  padding: var(--space-sm) var(--space-md);
  background: var(--success, #22c55e);
  color: white;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--text-base);
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease;
  white-space: nowrap;
}
.mc-auto-fix:hover {
  background: color-mix(in srgb, var(--success, #22c55e) 15%, black);
}

/* â”€â”€â”€ Mission Card Summary Meta (always-visible compact strip) â”€â”€â”€ */
.mc-summary-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
  font-size: var(--text-sm);
  color: var(--text-tertiary);
}
.mc-meta-item {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}
.mc-sev-pill {
  padding: 1px 8px;
  border-radius: 8px;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.mc-sev-critical { background: color-mix(in srgb, var(--sev-critical) 15%, transparent); color: var(--sev-critical); }
.mc-sev-high { background: color-mix(in srgb, var(--sev-high) 15%, transparent); color: var(--sev-high); }
.mc-sev-medium { background: color-mix(in srgb, var(--sev-medium) 15%, transparent); color: var(--sev-medium-text); }
.mc-sev-low { background: color-mix(in srgb, var(--sev-low, var(--success)) 15%, transparent); color: var(--sev-low, var(--success)); }

/* Share Status Badge */
.share-status-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  margin: 4px 0;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 500;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
}

/* â”€â”€â”€ Mission Card Expand (collapsible <details>) â”€â”€â”€ */
.mc-expand {
  margin-bottom: var(--space-md);
  border: none;
}
.mc-expand-toggle {
  cursor: pointer;
  font-size: var(--text-sm);
  color: var(--accent);
  font-weight: 500;
  padding: var(--space-xs) 0;
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  list-style: none;
  user-select: none;
}
.mc-expand-toggle::-webkit-details-marker { display: none; }
.mc-expand-toggle::marker { display: none; content: ''; }
.mc-expand-toggle:hover { color: color-mix(in srgb, var(--accent) 80%, #000); }
.mc-expand-chevron {
  transition: transform 0.2s ease;
  font-size: 0.75rem;
}
.mc-expand[open] .mc-expand-chevron { transform: rotate(180deg); }
.mc-expand-body {
  padding: var(--space-sm) 0 0 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  animation: mcExpandIn 0.15s ease;
}
@keyframes mcExpandIn {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

/* â”€â”€â”€ Action Flow: Keyword Collapse â”€â”€â”€ */
.apc-kw-more {
  display: inline;
}
.apc-kw-toggle {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  font-size: var(--text-xs);
  color: var(--accent);
  font-weight: 600;
  padding: 3px 10px;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-inset));
  border: 1px solid color-mix(in srgb, var(--accent) 15%, transparent);
  list-style: none;
  user-select: none;
  transition: all 0.15s ease;
}
.apc-kw-toggle::-webkit-details-marker { display: none; }
.apc-kw-toggle::marker { display: none; content: ''; }
.apc-kw-toggle:hover {
  background: color-mix(in srgb, var(--accent) 15%, var(--bg-inset));
  border-color: var(--accent);
}
.apc-kw-expanded {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-top: var(--space-xs);
  animation: mcExpandIn 0.15s ease;
}

/* â”€â”€â”€ Action Flow: Steps Collapse â”€â”€â”€ */
.apc-steps-more {
  border: none;
  margin-top: var(--space-xs);
}
.apc-steps-toggle {
  cursor: pointer;
  font-size: var(--text-sm);
  color: var(--accent);
  font-weight: 500;
  padding: var(--space-xs) var(--space-sm);
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  list-style: none;
  user-select: none;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--accent) 5%, transparent);
  transition: all 0.15s ease;
}
.apc-steps-toggle::-webkit-details-marker { display: none; }
.apc-steps-toggle::marker { display: none; content: ''; }
.apc-steps-toggle:hover {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.apc-steps-extra {
  animation: mcExpandIn 0.15s ease;
}

/* â”€â”€â”€ Expand Control â”€â”€â”€ */
.expand-control {
  text-align: center;
  margin: var(--space-lg) 0;
}
.expand-btn {
  background: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-sm) var(--space-lg);
  font-size: var(--text-base);
  color: var(--text-primary);
  cursor: pointer;
  transition: all 0.15s ease;
}
.expand-btn:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
}

/* â”€â”€â”€ Full List Table â”€â”€â”€ */
.full-list-table {
  margin-top: var(--space-lg);
  min-width: 600px;
}
.fl-header {
  display: grid;
  grid-template-columns: 60px 40px 1fr 80px 80px 80px 100px;
  gap: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: var(--space-sm);
}
.fl-row {
  display: grid;
  grid-template-columns: 60px 40px 1fr 80px 80px 80px 100px;
  gap: var(--space-md);
  padding: var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  align-items: center;
  transition: border-color 0.15s ease;
}
.fl-row:hover {
  border-color: color-mix(in srgb, var(--accent) 25%, var(--border));
}
.fl-rank {
  font-weight: 800;
  color: var(--text-tertiary);
  text-align: center;
}
.fl-title {
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 200px;
}
.fl-impact {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fl-time {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fl-pages {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fl-start {
  text-align: center;
}
.fl-start button {
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  border: none;
  background: var(--accent);
  color: white;
  transition: background 0.15s ease;
}
.fl-start button:hover {
  background: color-mix(in srgb, var(--accent) 15%, black);
}

/* â”€â”€â”€ Filter Tabs â”€â”€â”€ */
.filter-tabs {
  display: flex;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.filter-tab {
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  transition: all 0.15s ease;
}
.filter-tab.active,
.filter-tab:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
  color: var(--text-primary);
}

/* â”€â”€â”€ Responsive â€” Mission Control â”€â”€â”€ */
@media (max-width: 640px) {
  .mission-stats { grid-template-columns: repeat(2, 1fr); }
  .mission-item { flex-wrap: wrap; }
  .mi-resume, .mi-start { width: 100%; text-align: center; margin-top: var(--space-xs); }
  .action-dashboard { padding: 0; }
  .pulse-reveal-summary { padding: var(--space-sm) var(--space-md); }
  .ec-summary { padding: var(--space-sm) var(--space-md); }
  .pulse-reveal-body { padding: 0 var(--space-md) var(--space-md) var(--space-md); }
  .ec-body { padding: 0 var(--space-md) var(--space-md) var(--space-md); }
  .ec-hook { white-space: normal; }
  .pr-hint { white-space: normal; }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   USER JOURNEY â€” Funnel, Intent Mismatches, Virtuous Cycle,
   Priority Card Enrichment
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/* â”€â”€â”€ Journey Funnel â”€â”€â”€ */
.journey-lens {
  margin-bottom: var(--space-xl);
}
.journey-funnel {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  margin: var(--space-md) 0;
}
.jf-stage {
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-rows: auto auto;
  gap: 2px var(--space-md);
  align-items: center;
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  transition: border-color 0.2s ease;
}
.jf-stage.jf-active {
  border-color: color-mix(in srgb, var(--accent) 40%, var(--border));
}
.jf-bar {
  grid-column: 1 / -1;
  height: 6px;
  background: var(--bg-inset);
  border-radius: 3px;
  overflow: hidden;
}
.jf-fill {
  height: 100%;
  width: var(--stage-pct);
  border-radius: 3px;
  transition: width 0.5s ease;
}
.jf-awareness { background: var(--accent); }
.jf-consideration { background: var(--sev-medium); }
.jf-decision { background: var(--success); }
.jf-label {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
}
.jf-label strong {
  font-size: var(--text-base);
  color: var(--text-primary);
}
.jf-count {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
}
.jf-desc {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  grid-column: 1 / -1;
}

/* â”€â”€â”€ Journey Narrative â”€â”€â”€ */
.journey-narrative {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-md);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--accent) 15%, var(--border));
  border-left: 3px solid var(--accent);
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.6;
}
.jn-icon {
  font-size: 1.25rem;
  flex-shrink: 0;
  margin-top: 2px;
}
.journey-narrative p { margin: 0; }
.journey-narrative strong { color: var(--text-primary); }

/* â”€â”€â”€ Intent Mismatches â”€â”€â”€ */
.intent-mismatches {
  margin-bottom: var(--space-xl);
}
.mismatch-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  margin-top: var(--space-sm);
}
.mismatch-card {
  background: var(--bg-card);
  border: 1px solid color-mix(in srgb, var(--sev-high) 20%, var(--border));
  border-left: 3px solid var(--sev-high);
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
  padding: var(--space-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}
.mm-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  flex-wrap: wrap;
}
.mm-query {
  font-weight: 700;
  color: var(--text-primary);
  font-size: var(--text-base);
}
.mm-type {
  font-size: var(--text-xs);
  padding: 1px 8px;
  border-radius: 8px;
  font-weight: 600;
  text-transform: capitalize;
}
.mm-type-transactional { background: color-mix(in srgb, var(--success) 15%, transparent); color: var(--success); }
.mm-type-commercial { background: color-mix(in srgb, var(--sev-medium) 15%, transparent); color: var(--sev-medium-text); }
.mm-type-informational { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
.mm-type-navigational { background: color-mix(in srgb, var(--text-tertiary) 15%, transparent); color: var(--text-secondary); }
.mm-explanation {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}
.mm-fix {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  font-size: var(--text-sm);
  color: var(--success);
  font-weight: 500;
  padding: var(--space-xs) var(--space-sm);
  background: color-mix(in srgb, var(--success) 5%, transparent);
  border-radius: var(--radius-sm);
}
.mm-fix-icon { flex-shrink: 0; }
.mm-impact {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  font-style: italic;
}

/* â”€â”€â”€ Virtuous Cycle Steps â”€â”€â”€ */
.cycle-steps {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  margin-bottom: var(--space-lg);
  flex-wrap: wrap;
  justify-content: center;
}
.cycle-step {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  min-width: 72px;
  text-align: center;
  transition: border-color 0.2s ease, background 0.2s ease;
}
.cycle-step.cs-active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-card));
}
.cycle-step.cs-done {
  border-color: var(--success);
  background: color-mix(in srgb, var(--success) 6%, var(--bg-card));
}
.cs-num {
  font-size: var(--text-xs);
  font-weight: 800;
  color: var(--text-tertiary);
  width: 20px;
  height: 20px;
  line-height: 20px;
  text-align: center;
  border-radius: 50%;
  background: var(--bg-inset);
}
.cs-active .cs-num { background: var(--accent); color: #fff; }
.cs-done .cs-num { background: var(--success); color: #fff; }
.cs-label {
  font-weight: 700;
  font-size: var(--text-sm);
  color: var(--text-primary);
}
.cs-detail {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.cycle-arrow {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  font-weight: 600;
}

/* â”€â”€â”€ Priority Card Enrichment â”€â”€â”€ */
.pc-outcome {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  margin: var(--space-xs) 0;
  padding: var(--space-xs) var(--space-sm);
  background: color-mix(in srgb, var(--success) 5%, transparent);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--success);
  line-height: 1.4;
}
.pc-outcome-icon { flex-shrink: 0; }
.pc-intent {
  font-size: var(--text-xs);
  font-weight: 600;
}
.pc-intent-transactional { background: color-mix(in srgb, var(--success) 12%, transparent); color: var(--success); }
.pc-intent-commercial { background: color-mix(in srgb, var(--sev-medium) 12%, transparent); color: var(--sev-medium-text); }
.pc-intent-informational { background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); }
.pc-intent-navigational { background: color-mix(in srgb, var(--text-tertiary) 12%, transparent); color: var(--text-secondary); }
.pc-bv {
  background: color-mix(in srgb, var(--success) 10%, transparent);
  color: var(--success);
  font-weight: 700;
}

/* â”€â”€â”€ Responsive â€” Journey & Cycle â”€â”€â”€ */
@media (max-width: 640px) {
  .journey-funnel { gap: var(--space-xs); }
  .jf-stage { padding: var(--space-xs) var(--space-sm); }
  .cycle-steps { gap: var(--space-xs); }
  .cycle-step { min-width: 56px; padding: var(--space-xs) var(--space-sm); }
  .mismatch-card { padding: var(--space-sm); }
  .mm-query { font-size: var(--text-sm); }
}

/* â”€â”€â”€ Forecast Controls â”€â”€â”€ */
.ai-forecast-controls {
  display: flex;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
  flex-wrap: wrap;
}

/* â”€â”€â”€ Impact Hero Card â”€â”€â”€ */
.impact-hero {
  background: linear-gradient(135deg, color-mix(in srgb, var(--success) 8%, var(--bg-card)), color-mix(in srgb, var(--accent) 5%, var(--bg-card)));
  border: 1px solid color-mix(in srgb, var(--success) 20%, var(--border));
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}
.impact-hero-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.impact-hero-icon { font-size: 1.6rem; }
.impact-hero-title {
  font-size: var(--text-lg);
  font-weight: 700;
  color: var(--text-primary);
}
.impact-hero-subtitle {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-left: auto;
}
.impact-hero-kpis {
  display: flex;
  gap: var(--space-md);
  flex-wrap: wrap;
  margin-bottom: var(--space-md);
}
.ih-kpi {
  flex: 1;
  min-width: 100px;
  text-align: center;
  padding: var(--space-sm);
  background: var(--bg-card);
  border-radius: var(--radius-md);
}
.ih-kpi-value {
  font-size: var(--text-xl);
  font-weight: 700;
  display: block;
}
.ih-kpi-value.positive { color: var(--success); }
.ih-kpi-value.neutral { color: var(--text-secondary); }
.ih-kpi-label {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.impact-hero-wins {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}
.ih-win {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-sm);
  background: color-mix(in srgb, var(--success) 5%, transparent);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}
.ih-win-icon { flex-shrink: 0; }
.ih-win-text { color: var(--text-primary); line-height: 1.4; }
.ih-win-date {
  margin-left: auto;
  white-space: nowrap;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

/* â”€â”€â”€ Impact Ledger (Action View) â”€â”€â”€ */
.impact-ledger {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  margin-top: var(--space-lg);
}
.impact-ledger-title {
  font-size: var(--text-base);
  font-weight: 700;
  margin-bottom: var(--space-md);
  display: flex;
  align-items: center;
  gap: var(--space-sm);
}
.il-empty {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
  text-align: center;
  padding: var(--space-lg);
}
.il-entry {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-sm) 0;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
}
.il-entry:last-child { border-bottom: none; }
.il-icon { font-size: 1.1rem; flex-shrink: 0; margin-top: 2px; }
.il-body { flex: 1; }
.il-narrative { font-size: var(--text-sm); color: var(--text-primary); line-height: 1.4; }
.il-meta {
  display: flex;
  gap: var(--space-sm);
  margin-top: var(--space-xs);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.il-confidence {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.il-confidence-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.il-success .il-confidence-dot { background: var(--success); }
.il-failure .il-confidence-dot { background: var(--sev-medium); }
.il-category-badge {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent);
  padding: 1px 6px;
  border-radius: var(--radius-sm);
}

/* â”€â”€â”€ Action Complete Impact Toast â”€â”€â”€ */
.impact-pending-note {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--border));
  border-radius: var(--radius-md);
  margin-top: var(--space-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
}
.impact-pending-note .ipn-icon { font-size: 1.2rem; flex-shrink: 0; }

/* â”€â”€ Save indicator (fixed bottom-right) â”€â”€ */
.save-indicator {
  position: fixed;
  bottom: var(--space-md);
  right: var(--space-md);
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  z-index: 1000;
  transition: opacity .3s, transform .3s;
  pointer-events: none;
}
.si-saving {
  background: color-mix(in srgb, var(--accent) 15%, var(--bg-card));
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border));
}
.si-saved {
  background: color-mix(in srgb, var(--green, #22c55e) 15%, var(--bg-card));
  color: var(--green, #22c55e);
  border: 1px solid color-mix(in srgb, var(--green, #22c55e) 30%, var(--border));
}
.si-failed {
  background: color-mix(in srgb, var(--red, #ef4444) 15%, var(--bg-card));
  color: var(--red, #ef4444);
  border: 1px solid color-mix(in srgb, var(--red, #ef4444) 30%, var(--border));
}

/* â”€â”€ AI Rewrite badge & inline suggestions â”€â”€ */
.apc-ai-rewrite-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 15%, var(--bg-card)), color-mix(in srgb, var(--accent) 8%, var(--bg-card)));
  border: 1px solid color-mix(in srgb, var(--accent) 25%, var(--border));
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--accent);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: var(--space-xs);
}
.apc-ai-confidence {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-card));
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  color: var(--accent);
  font-weight: 500;
  margin-left: var(--space-sm);
}
.apc-ai-reasoning {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  font-style: italic;
  padding: var(--space-xs) var(--space-sm);
  background: color-mix(in srgb, var(--accent) 4%, var(--bg-card));
  border-left: 2px solid color-mix(in srgb, var(--accent) 30%, var(--border));
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  margin-top: var(--space-xs);
  line-height: 1.4;
}
.apc-ai-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 6px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: 0.65rem;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all .15s;
}
.apc-ai-copy-btn:hover {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}
.apc-rewrite-current {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-decoration: line-through;
  opacity: 0.7;
}
.apc-rewrite-suggested {
  font-size: var(--text-sm);
  color: var(--text-primary);
  font-weight: 500;
}

/* â”€â”€ Pattern Propagation â”€â”€ */
.pattern-propagation {
  margin-top: var(--space-md);
  padding: var(--space-md);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
  border: 1px dashed color-mix(in srgb, var(--accent) 30%, var(--border));
  border-radius: var(--radius-md);
}
.pp-header {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  font-size: var(--text-sm);
  color: var(--text-primary);
}
.pp-icon { font-size: 1.1rem; }
.pp-desc {
  margin: var(--space-xs) 0;
  font-size: var(--text-xs);
  color: var(--text-secondary);
}
.pp-pages {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: var(--space-sm) 0;
}
.pp-page {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: 4px var(--space-sm);
  background: var(--bg-card);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
}
.pp-page-path {
  font-family: var(--font-mono, monospace);
  color: var(--accent);
}
.pp-page-problem {
  color: var(--text-tertiary);
  font-size: 0.65rem;
}
.pp-more {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  padding-left: var(--space-sm);
}
.pp-actions {
  display: flex;
  gap: var(--space-sm);
  margin-top: var(--space-sm);
}
.pp-apply {
  background: var(--accent) !important;
  color: #fff !important;
}
.pp-dismiss {
  background: transparent !important;
  color: var(--text-secondary) !important;
  border: 1px solid var(--border) !important;
}

/* â”€â”€ Toast enhancements â”€â”€ */
.toast-container {
  position: fixed;
  bottom: calc(var(--space-md) + 30px);
  right: var(--space-md);
  z-index: 999;
}

/* ── Freshness Banner ── */
@keyframes slideUp {
  from { opacity: 0; transform: translate(-50%, 20px); }
  to   { opacity: 1; transform: translate(-50%, 0); }
}
.freshness-banner {
  position: fixed;
  bottom: var(--space-lg, 16px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: var(--space-sm, 8px);
  padding: var(--space-sm, 8px) var(--space-md, 16px);
  background: var(--bg-card, #1e1e2e);
  border: 1px solid var(--accent, #6366f1);
  border-radius: var(--radius-md, 8px);
  box-shadow: 0 4px 16px rgba(0,0,0,0.3);
  z-index: 9999;
  font-size: 0.88rem;
  color: var(--fg, #e2e8f0);
  animation: slideUp 0.3s ease;
}
.freshness-banner-text { white-space: nowrap; }
.freshness-banner-btn {
  background: var(--accent, #6366f1);
  color: #fff;
  border: none;
  border-radius: var(--radius-sm, 4px);
  padding: 4px 12px;
  font-weight: 600;
  font-size: 0.82rem;
  cursor: pointer;
}
.freshness-banner-btn:hover { filter: brightness(1.15); }
.freshness-banner-dismiss {
  background: none;
  border: none;
  color: var(--fg-muted, #94a3b8);
  font-size: 1.1rem;
  cursor: pointer;
  padding: 0 2px;
  line-height: 1;
}
.freshness-banner-dismiss:hover { color: var(--fg, #e2e8f0); }

/* â”€â”€ Skip to content (a11y) â”€â”€ */
.skip-link {
  position: absolute;
  top: -100%;
  left: var(--space-sm);
  background: var(--accent);
  color: #fff;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  z-index: 10000;
  font-size: var(--text-sm);
}
.skip-link:focus {
  top: var(--space-sm);
}

/* â”€â”€ Trend chart hover dots â”€â”€ */
.trend-hover-dot {
  cursor: pointer;
  transition: r 0.15s ease;
}
.trend-hover-dot:hover {
  r: 4;
  fill: var(--accent);
  opacity: 0.8;
}

/* â”€â”€ Severity color contrast fix (WCAG AA) â”€â”€ */
.sev-medium, .mm-type-commercial {
  color: #92400e; /* darker amber for AA contrast on light backgrounds */
}
[data-theme="dark"] .sev-medium,
[data-theme="dark"] .mm-type-commercial {
  color: #fbbf24; /* brighter amber on dark backgrounds */
}

/* â”€â”€ Focus visible outlines (keyboard navigation) â”€â”€ */
.nav-tab:focus-visible,
.icon-btn:focus-visible,
button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  box-shadow: 0 0 0 4px rgba(var(--accent-rgb), 0.5);
}

/* â”€â”€ Tooltips for title attributes â”€â”€ */
[title] {
  position: relative;
  cursor: help;
}

/* â”€â”€ Live region for dynamic content â”€â”€ */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 640px) {
  .impact-hero-kpis { gap: var(--space-sm); }
  .ih-kpi { min-width: 80px; }
  .ih-kpi-value { font-size: var(--text-lg); }
  .il-entry { flex-direction: column; }
  .save-indicator { bottom: var(--space-sm); right: var(--space-sm); }
  .pattern-propagation { padding: var(--space-sm); }
  .pp-actions { flex-direction: column; }
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   CORE WEB VITALS
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.cwv-summary-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: var(--space-md); }
.cwv-page-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: var(--space-md); }
.cwv-page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-sm); }
.cwv-page-path { font-weight: 600; font-size: var(--text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 75%; }
.cwv-page-score { font-weight: 800; font-size: var(--text-lg); }
.cwv-metrics { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
.cwv-metric { font-size: var(--text-xs); padding: 2px 8px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border); }
.cwv-metric.cwv-good { color: var(--success); border-color: var(--success); }
.cwv-metric.cwv-needs-improvement { color: var(--sev-medium-text); border-color: var(--sev-medium); }
.cwv-metric.cwv-poor { color: var(--sev-critical); border-color: var(--sev-critical); }
.cwv-opportunities { margin-top: var(--space-md); }
.cwv-opp-list { display: flex; flex-direction: column; gap: var(--space-xs); }
.cwv-opp-row { display: flex; align-items: center; gap: var(--space-sm); padding: var(--space-sm); background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); font-size: var(--text-sm); }
.cwv-opp-title { flex: 1; font-weight: 500; }
.cwv-opp-pages { font-size: var(--text-xs); color: var(--text-tertiary); }
.cwv-opp-savings { font-size: var(--text-xs); color: var(--sev-medium-text); font-weight: 600; }

/* CWV Toolbar â€” retest, strategy toggle, custom URL */
.cwv-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-sm); margin-bottom: var(--space-md); padding-bottom: var(--space-sm); border-bottom: 1px solid var(--border); }
.cwv-toolbar-left { display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap; }
.cwv-toolbar-right { display: flex; align-items: center; }
.cwv-strategy-toggle { display: flex; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
.cwv-strat-btn { padding: 4px 10px; font-size: var(--text-xs); border: none; background: var(--bg-card); color: var(--text-secondary); cursor: pointer; transition: all 0.15s; }
.cwv-strat-btn.active { background: var(--accent); color: white; font-weight: 600; }
.cwv-strat-btn:hover:not(.active) { background: var(--bg-hover); }
.cwv-retest-btn, .cwv-trend-btn { padding: 4px 12px; font-size: var(--text-xs); border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-card); color: var(--text-secondary); cursor: pointer; transition: all 0.15s; }
.cwv-retest-btn:hover, .cwv-trend-btn:hover { background: var(--bg-hover); color: var(--text-primary); }
.cwv-retest-btn:disabled, .cwv-trend-btn:disabled { opacity: 0.5; cursor: wait; }
.cwv-url-form { display: flex; gap: 4px; }
.cwv-url-input { width: 200px; padding: 4px 8px; font-size: var(--text-xs); border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-card); color: var(--text-primary); }
.cwv-url-input:focus { outline: none; border-color: var(--accent); }
.cwv-url-go { padding: 4px 10px; font-size: var(--text-xs); border: 1px solid var(--accent); border-radius: var(--radius); background: var(--accent); color: white; cursor: pointer; font-weight: 600; }
.cwv-url-go:hover { opacity: 0.85; }
.cwv-freshness { color: var(--text-tertiary); font-size: var(--text-xs); }

/* CWV Custom result badge */
.cwv-custom-badge { display: inline-block; font-size: 9px; padding: 1px 6px; border-radius: 4px; background: var(--accent); color: white; vertical-align: middle; margin-left: 4px; font-weight: 600; text-transform: uppercase; }
.cwv-custom-result { border-width: 2px; }

/* CWV Trend area */
.cwv-trend-area { margin-bottom: var(--space-md); }
.cwv-trend-empty { text-align: center; padding: var(--space-md); color: var(--text-tertiary); font-size: var(--text-sm); }
.cwv-trend-header { display: flex; align-items: center; justify-content: space-between; gap: var(--space-sm); margin-bottom: var(--space-sm); flex-wrap: wrap; }
.cwv-trend-summary { font-size: var(--text-sm); color: var(--text-secondary); }
.cwv-trend-chart { position: relative; margin-bottom: var(--space-sm); }
.cwv-sparkline-svg { width: 100%; height: 80px; display: block; }
.cwv-trend-dates { display: flex; justify-content: space-between; position: relative; font-size: 10px; color: var(--text-tertiary); padding: 0 5px; }
.cwv-trend-dates span { position: absolute; transform: translateX(-50%); }
.cwv-trend-pages { overflow-x: auto; margin-top: var(--space-md); }
.cwv-trend-table { width: 100%; border-collapse: collapse; font-size: var(--text-xs); }
.cwv-trend-table th, .cwv-trend-table td { padding: 4px 8px; border-bottom: 1px solid var(--border); text-align: center; white-space: nowrap; }
.cwv-trend-table th { font-weight: 600; color: var(--text-secondary); background: var(--bg-card); position: sticky; top: 0; }
.cwv-trend-table th:first-child, .cwv-trend-table td:first-child { text-align: left; }
.cwv-trend-page-path { max-width: 180px; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
.cwv-trend-na { color: var(--text-tertiary); }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   DOMAIN AUTHORITY / BACKLINKS
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.authority-overview { display: flex; align-items: center; gap: var(--space-lg); margin-bottom: var(--space-md); }
.authority-score-ring { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 80px; height: 80px; border-radius: 50%; border: 3px solid var(--border); background: var(--bg-card); }
.authority-score-value { font-size: var(--text-2xl); font-weight: 800; line-height: 1; }
.authority-score-label { font-size: var(--text-xs); color: var(--text-tertiary); margin-top: 2px; }
.authority-mode-badge { font-size: var(--text-xs); padding: 4px 10px; border-radius: 999px; background: var(--bg-card); border: 1px solid var(--border); color: var(--text-secondary); }
.authority-signals { margin-top: var(--space-md); }
.auth-signal-row { display: flex; align-items: center; gap: var(--space-sm); padding: var(--space-xs) 0; border-bottom: 1px solid var(--border); font-size: var(--text-sm); }
.auth-signal-name { font-weight: 600; min-width: 140px; }
.auth-signal-value { font-weight: 500; min-width: 60px; }
.auth-signal-interp { color: var(--text-secondary); flex: 1; }
.authority-bottlenecks { margin-top: var(--space-md); }
.auth-bn-row { display: flex; align-items: center; gap: var(--space-sm); padding: var(--space-xs) var(--space-sm); font-size: var(--text-sm); border-bottom: 1px solid var(--border); }
.auth-bn-path { font-weight: 500; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.auth-bn-pos { color: var(--sev-medium-text); font-weight: 600; }
.auth-bn-imp { color: var(--text-tertiary); }
.auth-bn-reason { color: var(--sev-high); font-size: var(--text-xs); }
.authority-recs { margin-top: var(--space-md); }
.auth-rec-row { display: flex; gap: var(--space-sm); padding: var(--space-sm) 0; border-bottom: 1px solid var(--border); font-size: var(--text-sm); }
.auth-rec-priority { font-weight: 700; text-transform: uppercase; font-size: var(--text-xs); min-width: 60px; }
.auth-rec-action { flex: 1; }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   CONTENT BRIEFS
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.content-briefs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--space-md); }
.cb-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: var(--space-md); display: flex; flex-direction: column; gap: var(--space-xs); }
.cb-header { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-sm); }
.cb-title { font-weight: 700; font-size: var(--text-base); line-height: 1.3; flex: 1; }
.cb-intent { font-size: var(--text-xs); padding: 2px 8px; border-radius: 8px; font-weight: 600; text-transform: capitalize; white-space: nowrap; }
.cb-intent-informational { background: color-mix(in srgb, var(--accent) 15%, var(--bg-card)); color: var(--accent); }
.cb-intent-transactional { background: color-mix(in srgb, var(--success) 15%, var(--bg-card)); color: var(--success); }
.cb-intent-commercial { background: color-mix(in srgb, var(--sev-high) 15%, var(--bg-card)); color: var(--sev-high); }
.cb-intent-navigational { background: color-mix(in srgb, var(--sev-medium) 15%, var(--bg-card)); color: var(--sev-medium-text); }
.cb-keyword { font-size: var(--text-sm); color: var(--text-secondary); }
.cb-meta { display: flex; gap: var(--space-sm); flex-wrap: wrap; font-size: var(--text-xs); color: var(--text-tertiary); }
.cb-meta span { padding: 2px 6px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 6px; }
.cb-traffic { color: var(--success) !important; font-weight: 600; }
.cb-outline { font-size: var(--text-sm); margin-top: var(--space-xs); }
.cb-outline-list { margin: var(--space-xs) 0 0; padding-left: 1.2em; }
.cb-outline-list li { margin-bottom: 2px; }
.cb-more { color: var(--text-tertiary); font-style: italic; }
.cb-related { display: flex; flex-wrap: wrap; gap: 4px; font-size: var(--text-xs); }
.cb-kw-chip { padding: 2px 8px; background: color-mix(in srgb, var(--accent) 10%, var(--bg-card)); border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--border)); border-radius: 999px; color: var(--text-secondary); }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   ACTION TAB CONTENT BRIEFS
   â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
.content-briefs-container { display: flex; flex-direction: column; gap: var(--space-md); }
.content-brief-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
.cbc-summary { display: flex; justify-content: space-between; align-items: center; padding: var(--space-md); cursor: pointer; background: var(--bg-card); border: none; width: 100%; text-align: left; }
.cbc-summary:hover { background: color-mix(in srgb, var(--bg-hover) 50%, var(--bg-card)); }
.cbc-header { display: flex; flex-direction: column; gap: 4px; flex: 1; }
.cbc-keyword { font-weight: 600; font-size: var(--text-base); color: var(--text-primary); line-height: 1.3; }
.cbc-volume { font-size: var(--text-sm); color: var(--text-secondary); }
.cbc-ceiling { font-size: var(--text-sm); color: var(--success); font-weight: 500; }
.cbc-chevron { font-size: var(--text-lg); color: var(--text-tertiary); transition: transform 0.2s ease; margin-left: var(--space-sm); }
.content-brief-card[open] .cbc-chevron { transform: rotate(180deg); }
.cbc-body { padding: var(--space-md); border-top: 1px solid var(--border); background: var(--bg-secondary); }
.cbc-section { margin-bottom: var(--space-lg); }
.cbc-section h4 { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); margin: 0 0 var(--space-xs) 0; text-transform: uppercase; letter-spacing: 0.5px; }
.cbc-section p { margin: 0; color: var(--text-primary); line-height: 1.5; }
.cbc-section ul { margin: var(--space-xs) 0 0; padding-left: 1.2em; }
.cbc-section li { margin-bottom: 4px; color: var(--text-primary); line-height: 1.4; }
.cbc-section ol { margin: var(--space-xs) 0 0; padding-left: 1.2em; }
.traffic-ceiling { display: flex; gap: var(--space-md); flex-wrap: wrap; }
.tc-item { display: flex; flex-direction: column; gap: 2px; }
.tc-label { font-size: var(--text-xs); color: var(--text-tertiary); font-weight: 500; }
.tc-value { font-size: var(--text-sm); color: var(--text-primary); font-weight: 600; }
.cbc-actions { margin-top: var(--space-lg); padding-top: var(--space-md); border-top: 1px solid var(--border-light); }
.cbc-actions .btn-primary { width: 100%; }

/* â”€â”€ Empty state cards â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.empty-state-card { text-align: center; padding: var(--space-xl) var(--space-lg); }
.empty-state-icon { font-size: 3rem; margin-bottom: var(--space-md); opacity: 0.5; }
.empty-state-title { font-size: var(--text-lg); font-weight: 600; color: var(--text-primary); margin: 0 0 var(--space-sm); }
.empty-state-desc { color: var(--text-secondary); font-size: var(--text-sm); line-height: 1.6; max-width: 520px; margin: 0 auto var(--space-md); }
.empty-state-hint { font-size: var(--text-xs); color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--bg-card)); padding: var(--space-sm) var(--space-md); border-radius: var(--radius-md); display: inline-block; max-width: 480px; line-height: 1.5; }

/* ════════════════════════════════════════════════════════════════
   ACTION BUTTON LAYOUT — Primary + Secondary inline grouping
   ════════════════════════════════════════════════════════════════ */

/* Shared layout: all action containers use flex row */
.mc-actions, .pc-actions, .wm-actions, .mi-actions,
.pc-compressed-actions, .action-header-actions {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-top: var(--space-sm);
}

/* Secondary actions group (share + JSON) */
.mc-secondary-actions, .pc-secondary-actions, .wm-secondary-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

/* ── Ghost buttons (all share/JSON buttons) ────────────────── */
.mc-share, .mc-share-json,
.pc-share, .pc-share-json,
.wm-share-btn, .wm-share-json-btn,
.mi-share, .qw-share, .fl-share,
.action-share-btn, .action-share-json-btn,
.action-nav-share, .pc-share-mini {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
  line-height: 1.2;
}

/* Hover: accent tint */
.mc-share:hover, .mc-share-json:hover,
.pc-share:hover, .pc-share-json:hover,
.wm-share-btn:hover, .wm-share-json-btn:hover,
.mi-share:hover, .qw-share:hover, .fl-share:hover,
.action-share-btn:hover, .action-share-json-btn:hover,
.action-nav-share:hover, .pc-share-mini:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}

/* Active/pressed */
.mc-share:active, .mc-share-json:active,
.pc-share:active, .pc-share-json:active,
.wm-share-btn:active, .wm-share-json-btn:active,
.mi-share:active, .qw-share:active, .fl-share:active,
.action-share-btn:active, .action-share-json-btn:active {
  transform: scale(0.96);
}

/* Compact variants: icon-only buttons */
.pc-share-mini, .mi-share, .qw-share, .fl-share,
.action-share-btn, .action-share-json-btn {
  padding: 5px 8px;
  font-size: 13px;
}

/* ── Quick win row actions ─────────────────────────────────── */
.qw-task-actions {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  flex-shrink: 0;
}

/* ── Full list start cell layout ───────────────────────────── */
.fl-start {
  display: flex;
  align-items: center;
  gap: 4px;
}

/* ── Compressed priority card actions ──────────────────────── */
.pc-compressed-actions {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  flex-shrink: 0;
}
.pc-arrow {
  color: var(--accent);
  font-weight: 600;
  font-size: var(--text-sm);
  white-space: nowrap;
}

/* ── Weekly mission actions ────────────────────────────────── */
.wm-actions {
  flex-wrap: wrap;
}
.wm-complete-btn {
  flex: 1;
  min-width: 120px;
}

/* ════════════════════════════════════════════════════════════════
   SHARE MENU POPOVER — Multi-channel sharing
   ════════════════════════════════════════════════════════════════ */
.share-menu-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 500;
  opacity: 0;
  transition: opacity 0.2s ease;
  backdrop-filter: blur(2px);
}
.share-menu-overlay.share-menu-visible {
  opacity: 1;
}
.share-menu {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl, 16px);
  box-shadow: var(--shadow-xl, 0 20px 60px rgba(0,0,0,0.3));
  width: min(380px, 92vw);
  overflow: hidden;
  transform: scale(0.95) translateY(10px);
  transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.share-menu-visible .share-menu {
  transform: scale(1) translateY(0);
}
.share-menu-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-md) var(--space-lg);
  border-bottom: 1px solid var(--border);
}
.share-menu-title {
  font-weight: 700;
  font-size: var(--text-base);
  color: var(--text-primary);
}
.share-menu-close {
  background: none;
  border: none;
  font-size: 1.4rem;
  color: var(--text-tertiary);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  line-height: 1;
  transition: all 0.15s ease;
}
.share-menu-close:hover {
  color: var(--text-primary);
  background: color-mix(in srgb, var(--text-primary) 8%, transparent);
}
.share-menu-task-preview {
  padding: var(--space-sm) var(--space-lg);
  border-bottom: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
}
.share-menu-task-name {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.share-menu-channels {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: var(--space-sm);
}
.share-channel-btn {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-md);
  background: transparent;
  border: none;
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
  text-align: left;
}
.share-channel-btn:hover {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  color: var(--accent);
}
.share-channel-btn:active {
  transform: scale(0.97);
}
.share-channel-icon {
  font-size: 1.3rem;
  width: 28px;
  text-align: center;
  flex-shrink: 0;
}
.share-channel-label {
  white-space: nowrap;
}

/* Email input inside the share menu */
.share-menu-email-input {
  display: flex;
  gap: var(--space-xs);
  padding: 0 var(--space-lg) var(--space-md);
  animation: shareEmailSlide 0.2s ease;
}
@keyframes shareEmailSlide {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}
.share-email-field {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-body);
  color: var(--text-primary);
  font-size: var(--text-sm);
  outline: none;
  transition: border-color 0.15s ease;
}
.share-email-field:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 15%, transparent);
}
.share-email-send {
  padding: 8px 16px;
  background: var(--accent);
  color: white;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}
.share-email-send:hover {
  background: color-mix(in srgb, var(--accent) 15%, black);
}
.share-email-send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ════════════════════════════════════════════════════════════════
   RESPONSIVE: Action buttons
   ════════════════════════════════════════════════════════════════ */
@media (max-width: 640px) {
  .mc-actions, .pc-actions, .wm-actions {
    flex-direction: column;
    gap: var(--space-xs);
  }
  .mc-start { width: 100%; flex: none; }
  .mc-secondary-actions, .pc-secondary-actions, .wm-secondary-actions {
    width: 100%;
    justify-content: center;
  }
  .share-menu-channels {
    grid-template-columns: 1fr;
  }
  .mi-actions {
    flex-direction: row;
  }
}

@media (max-width: 640px) {
  .cwv-summary-grid { grid-template-columns: 1fr; }
  .cwv-toolbar { flex-direction: column; align-items: stretch; }
  .cwv-toolbar-left { justify-content: center; }
  .cwv-toolbar-right { justify-content: center; }
  .cwv-url-input { width: 100%; min-width: 0; }
  .cwv-url-form { flex: 1; }
  .cwv-trend-table { font-size: 10px; }
  .cwv-trend-page-path { max-width: 100px; }
  .content-briefs-grid { grid-template-columns: 1fr; }
  .authority-overview { flex-direction: column; align-items: flex-start; }
  .auth-signal-row { flex-direction: column; align-items: flex-start; gap: 2px; }
  .auth-bn-row { flex-direction: column; align-items: flex-start; gap: 2px; }
}

/* ─── Mission Tabs (Top 5 vs All Recommendations) ─── */
.mission-tabs {
  display: flex;
  gap: var(--space-sm);
  margin-bottom: var(--space-lg);
  border-bottom: 1px solid var(--border);
  padding-bottom: 0;
}
.mission-tab {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--text-base);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
  border-bottom: 2px solid transparent;
}
.mission-tab:hover {
  color: var(--text-primary);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-surface));
}
.mission-tab.active {
  color: var(--accent);
  font-weight: 600;
  border-bottom-color: var(--accent);
}
.mission-tab-icon {
  font-size: var(--text-lg);
}
.mission-tab-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: var(--radius-full);
  background: var(--bg-inset);
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 600;
}
.mission-tab.active .mission-tab-count {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent);
}
.mission-tab-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: var(--radius-full);
  background: var(--accent);
  color: white;
  font-size: var(--text-xs);
  font-weight: 700;
  margin-left: 4px;
}
.mission-tab-content {
  animation: fadeIn 0.3s ease;
}
.mission-tab-content[aria-hidden="true"] {
  display: none;
}
@keyframes fadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
.skeleton-grid {
  display: grid;
  gap: var(--space-md);
  margin-top: var(--space-md);
}
.skeleton-card {
  height: 120px;
  background: linear-gradient(90deg, var(--bg-inset) 0%, color-mix(in srgb, var(--bg-inset) 80%, white) 50%, var(--bg-inset) 100%);
  background-size: 200% 100%;
  animation: skeleton-loading 1.5s ease-in-out infinite;
  border-radius: var(--radius-md);
}
@keyframes skeleton-loading {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.load-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-xl);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  text-align: center;
}
.load-error .error-icon {
  font-size: 48px;
}
.load-error p {
  color: var(--text-secondary);
  margin: 0;
}
.load-error button {
  padding: var(--space-sm) var(--space-lg);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}
.load-error button:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
}
.all-recommendations-wrapper {
  margin-top: var(--space-md);
}

/* ══════════════════════════════════════════════════════════════════ */
/* MCP CONFIG MODAL                                                   */
/* ══════════════════════════════════════════════════════════════════ */

.mcp-modal-content {
  max-width: 580px;
  width: 100%;
}

.mcp-modal-body { padding: var(--space-lg); }
.mcp-intro {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-bottom: var(--space-lg);
  line-height: var(--leading-relaxed);
}

.mcp-field-group { margin-bottom: var(--space-md); }
.mcp-field-label {
  display: block;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: var(--space-xs);
}
.mcp-copy-row {
  display: flex;
  gap: var(--space-xs);
  align-items: center;
}
.mcp-field-input {
  flex: 1;
  font-size: var(--text-sm);
  font-family: var(--font-mono, monospace);
  color: var(--text-primary);
  background: var(--bg-subtle, var(--bg-card));
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-xs) var(--space-sm);
  min-width: 0;
}
.mcp-key-input { letter-spacing: 0.1em; }
.mcp-copy-btn {
  font-size: var(--text-xs);
  font-weight: 600;
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--accent);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s;
}
.mcp-copy-btn:hover { background: var(--accent-bg); }
.mcp-key-toggle-btn { font-size: var(--text-sm); }
.mcp-key-status {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: 4px;
  min-height: 1.2em;
}
.mcp-rotate-btn {
  margin-top: var(--space-xs);
  font-size: var(--text-xs);
  color: var(--accent);
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
  text-decoration: underline;
}
.mcp-rotate-btn:hover { opacity: 0.75; }

.mcp-config-block-wrap {
  position: relative;
}
.mcp-config-pre {
  font-family: var(--font-mono, monospace);
  font-size: var(--text-xs);
  color: var(--text-primary);
  background: var(--bg-subtle, var(--bg-card));
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-md);
  white-space: pre;
  overflow-x: auto;
  margin: 0;
  max-height: 200px;
  overflow-y: auto;
}
.mcp-copy-config-btn {
  margin-top: var(--space-xs);
  display: block;
  width: 100%;
  text-align: center;
}

.mcp-docs-link {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-decoration: none;
  margin-right: auto;
}
.mcp-docs-link:hover { color: var(--accent); }

/* Connect agent button (agent view header) */
.mcp-connect-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  margin-top: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  font-size: var(--text-sm);
  font-weight: 600;
  background: var(--accent-bg);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  color: var(--accent);
  cursor: pointer;
  transition: background 0.15s;
}
.mcp-connect-btn:hover { background: var(--accent); color: #fff; }
.mcp-connect-icon { font-size: var(--text-base); font-family: var(--font-mono, monospace); }

`;
}
