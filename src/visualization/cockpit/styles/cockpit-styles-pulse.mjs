/**
 * Cockpit CSS - Pulse Styles
 * Pulse view, KPI cards, sparklines, milestones, period toggle, lede, mini trend, WoW, AI outlook
 */
export function getPulseCSS() {
  return `

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* PULSE VIEW                                                      */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.pulse-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-xl);
}

.hero-greeting h1 {
  font-size: var(--text-hero);
  color: var(--text-primary);
  margin-bottom: var(--space-xs);
}
.narrative-block {
  font-size: var(--text-xl);
  color: var(--text-primary);
  line-height: 1.4;
  margin-bottom: var(--space-md);
  font-weight: 500;
}
.narrative-line {
  margin-bottom: var(--space-xs);
}
.narrative-meta {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: var(--space-sm);
}
.trend-indicator {
  font-size: var(--text-sm);
  font-weight: 600;
  margin-left: var(--space-sm);
}
.hero-sub {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
}

/* Health ring */
.health-ring {
  position: relative;
  width: 100px;
  height: 100px;
  flex-shrink: 0;
}
.ring-svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.ring-bg {
  fill: none;
  stroke: var(--bg-inset);
  stroke-width: 8;
}
.ring-fill {
  fill: none;
  stroke-width: 8;
  stroke-linecap: round;
  stroke-dasharray: 326.7;
  stroke-dashoffset: calc(326.7 - (326.7 * var(--score) / 100));
  stroke: var(--ring-good);
  transition: stroke-dashoffset 1.2s cubic-bezier(0.4, 0, 0.2, 1);
}
/* Ring color is now set via inline style from the renderer */

.ring-label {
  position: absolute; top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  text-align: center;
  line-height: 1;
}
.ring-number { display: block; font-size: 1.6rem; font-weight: 700; color: var(--text-primary); }
.ring-grade { display: block; font-size: var(--text-xs); color: var(--text-tertiary); font-weight: 500; margin-top: 2px; }


/* KPI strip */
.kpi-strip {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: var(--space-sm);
  margin-bottom: var(--space-xl);
}
.kpi-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  text-align: center;
}
.kpi-value { display: block; font-size: 1.25rem; font-weight: 700; color: var(--text-primary); }
.kpi-label { display: block; font-size: var(--text-xs); color: var(--text-tertiary); margin-top: 2px; }
.kpi-sublabel { display: block; font-size: 0.65rem; color: var(--text-tertiary); margin-top: 1px; font-weight: 500; }
.kpi-delta { display: block; font-size: var(--text-xs); font-weight: 600; margin-top: 2px; }
.kpi-delta.positive { color: var(--success); }
.kpi-delta.negative { color: var(--sev-critical); }
.kpi-delta.neutral { color: var(--sev-medium-text); }

/* â”€â”€ KPI Card Sparkline â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.kpi-sparkline { display: block; margin: 4px auto 2px; }

/* â”€â”€ KPI Card Milestone â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.kpi-milestone {
  display: block;
  font-size: 0.6rem;
  color: var(--accent);
  margin-top: 4px;
  font-weight: 500;
  line-height: 1.3;
}

/* â”€â”€ KPI Card Action Link â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.kpi-action-link {
  display: block;
  font-size: 0.6rem;
  color: var(--accent);
  text-decoration: none;
  margin-top: 6px;
  font-weight: 500;
  opacity: 0;
  transition: opacity 0.2s;
}
.kpi-card:hover .kpi-action-link { opacity: 1; }
.kpi-action-link:hover { text-decoration: underline; }

/* â”€â”€ Unconverted Rankings (CTR) Card â€” Amber Treatment â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.kpi-card-amber {
  border-left: 3px solid var(--sev-medium);
  background: color-mix(in srgb, var(--sev-medium) 4%, var(--bg-card));
}
.kpi-card-amber .kpi-value { color: var(--sev-medium-text); }
.kpi-card-amber .kpi-action-link { opacity: 1; color: var(--sev-medium-text); }

/* â”€â”€ Untapped Potential â€” Elevated Anchor Card â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.kpi-card-untapped {
  grid-column: span 2;
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 6%, var(--bg-card)), var(--bg-card));
  border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--border));
  text-align: left;
  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.kpi-value-hero { font-size: 2rem !important; font-weight: 800 !important; color: var(--accent) !important; }
.kpi-label-hero { font-size: var(--text-sm) !important; color: var(--text-secondary) !important; font-weight: 600 !important; }
.kpi-explanation {
  font-size: 0.7rem !important;
  color: var(--text-tertiary) !important;
  line-height: 1.5 !important;
  margin-top: 4px !important;
}
.kpi-card-untapped .kpi-action-link {
  opacity: 1;
  font-size: 0.72rem;
  margin-top: 8px;
}
.kpi-card-untapped .kpi-delta { font-size: 0.72rem; }

/* â”€â”€ Weekly Mission Card â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.weekly-mission {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
  margin-bottom: var(--space-md);
  transition: box-shadow 0.2s;
}
.weekly-mission:hover { box-shadow: 0 4px 16px rgba(0,0,0,0.06); }

.wm-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-md);
}
.wm-badge {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-card));
  padding: 3px 10px;
  border-radius: 12px;
}
.wm-badge-complete {
  color: var(--success);
  background: color-mix(in srgb, var(--success) 10%, var(--bg-card));
}
.wm-progress-dots { display: flex; gap: 6px; }
.wm-dot {
  width: 8px; height: 8px;
  border-radius: 50%;
  background: var(--bg-inset);
  transition: background 0.3s;
}
.wm-dot-done { background: var(--success); }
.wm-dot-active { background: var(--accent); }

.wm-title {
  font-size: 1rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 8px 0;
}
.wm-meta {
  display: flex;
  gap: var(--space-md);
  flex-wrap: wrap;
  margin-bottom: var(--space-md);
}
.wm-meta-item {
  font-size: 0.75rem;
  color: var(--text-secondary);
}
.wm-start-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 20px;
  background: var(--accent);
  color: #fff;
  border: none;
  border-radius: var(--radius-md);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s;
}
.wm-start-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(59,130,246,0.25);
}

/* Weekly Mission â€” Expansion Panel */
.wm-expansion {
  border-top: 1px solid var(--border);
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  animation: wm-expand 0.3s ease;
}
@keyframes wm-expand {
  from { opacity: 0; max-height: 0; }
  to { opacity: 1; max-height: 800px; }
}
.wm-expansion-inner { padding: 0 var(--space-sm); }
.wm-why {
  font-size: 0.85rem;
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0 0 var(--space-md) 0;
}
.wm-pages {
  font-size: 0.8rem;
  margin-bottom: var(--space-sm);
}
.wm-page-link {
  display: inline-block;
  color: var(--accent);
  text-decoration: none;
  font-size: 0.75rem;
  margin-right: 8px;
}
.wm-page-link:hover { text-decoration: underline; }
.wm-warning {
  font-size: 0.8rem;
  color: var(--sev-medium-text);
  background: color-mix(in srgb, var(--sev-medium) 8%, var(--bg-card));
  padding: 8px 12px;
  border-radius: var(--radius-md);
  margin-bottom: var(--space-sm);
}
.wm-steps {
  list-style: none;
  padding: 0;
  margin: 0 0 var(--space-md) 0;
  counter-reset: wm-step;
}
.wm-step {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 0;
  font-size: 0.85rem;
  color: var(--text-primary);
  border-bottom: 1px solid var(--bg-inset);
}
.wm-step:last-child { border-bottom: none; }
.wm-step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px; height: 22px;
  background: var(--accent);
  color: #fff;
  border-radius: 50%;
  font-size: 0.7rem;
  font-weight: 700;
  flex-shrink: 0;
}
.wm-complete-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 20px;
  background: var(--success);
  color: #fff;
  border: none;
  border-radius: var(--radius-md);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.15s;
}
.wm-complete-btn:hover { transform: translateY(-1px); }

/* Weekly Mission â€” Complete State */
.weekly-mission-complete {
  border-color: color-mix(in srgb, var(--success) 30%, var(--border));
  background: color-mix(in srgb, var(--success) 3%, var(--bg-card));
}
.wm-complete-message {
  font-size: 0.9rem;
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0 0 var(--space-sm) 0;
}
.wm-action-link {
  font-size: 0.8rem;
  color: var(--accent);
  text-decoration: none;
  font-weight: 500;
}
.wm-action-link:hover { text-decoration: underline; }

/* â”€â”€ KPI Section Headings â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.kpi-section { margin-bottom: var(--space-lg); }
.kpi-section .kpi-strip { margin-bottom: 0; }
.kpi-section-heading {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-secondary);
  margin: 0 0 var(--space-sm) 0;
  display: flex;
  align-items: baseline;
  gap: var(--space-sm);
}
.kpi-section-period {
  font-weight: 400;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.kpi-section-secondary {
  padding-top: var(--space-md);
  border-top: 1px dashed var(--border);
}
.kpi-section-explainer {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin: -4px 0 var(--space-sm) 0;
  line-height: 1.4;
}
.kpi-strip-compact {
  grid-template-columns: repeat(2, 1fr);
}

/* â”€â”€ Traffic Breakdown Card â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.traffic-breakdown {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 0.65rem;
  color: var(--text-tertiary);
}
.tb-segment { font-weight: 500; }
.tb-organic { color: var(--accent); }
.tb-direct { color: var(--text-secondary); }
.tb-sep { opacity: 0.5; }

/* â”€â”€ Site Health Card â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.site-health-card { text-align: left; position: relative; }
.site-health-bars { margin-top: 8px; display: flex; flex-direction: column; gap: 4px; }
.sh-bar { display: flex; align-items: center; gap: 6px; }
.sh-bar-label { font-size: 0.6rem; font-weight: 600; color: var(--text-tertiary); width: 36px; flex-shrink: 0; }
.sh-bar-track { flex: 1; height: 4px; background: var(--bg-inset); border-radius: 2px; overflow: hidden; }
.sh-bar-fill { height: 100%; border-radius: 2px; transition: width 0.6s ease; }

/* â”€â”€ Toolbar Button Labels â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.icon-btn .btn-label {
  font-size: 0.65rem;
  font-weight: 500;
  margin-left: 4px;
  color: inherit;
}
.icon-btn .btn-icon { flex-shrink: 0; }

/* â”€â”€ Refresh Animation â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.icon-btn.refreshing .btn-icon { animation: spin 1s linear infinite; }
.icon-btn.refresh-done { border-color: var(--success); color: var(--success); }
.icon-btn.refresh-done .btn-label { color: var(--success); }
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* PERIOD TOGGLE                                                    */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.period-toggle-bar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: var(--space-sm);
}
.period-toggle {
  display: inline-flex;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.period-btn {
  padding: 6px 16px;
  font-size: var(--text-xs);
  font-weight: 600;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s ease;
}
.period-btn:hover {
  color: var(--text-primary);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.period-btn.active {
  background: var(--accent);
  color: #fff;
}

/* Explicit period-vs-period comparison strip (D2). */
.period-compare-strip {
  margin-bottom: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.pcs-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
  flex-wrap: wrap;
}
.pcs-title {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--text-primary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.pcs-window {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.pcs-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-xs);
}
.pcs-metric {
  padding: var(--space-xs) var(--space-sm);
  background: var(--bg-inset);
  border: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
  border-radius: var(--radius-sm);
}
.pcs-metric-label {
  display: block;
  font-size: 0.65rem;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 2px;
}
.pcs-values {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 2px;
}
.pcs-current {
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--text-primary);
}
.pcs-sep {
  font-size: 0.65rem;
  color: var(--text-tertiary);
  text-transform: uppercase;
}
.pcs-previous {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-secondary);
}
.pcs-delta {
  display: block;
  font-size: 0.65rem;
  font-weight: 600;
}
.pcs-delta.positive { color: var(--success); }
.pcs-delta.negative { color: var(--sev-critical); }
.pcs-delta.neutral { color: var(--text-tertiary); }

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* PULSE LEDE â€” Headline + Diagnosis + Badge + Meta                */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.pulse-lede {
  margin-bottom: var(--space-xl);
  padding: var(--space-lg);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  border-left: 4px solid var(--success);
  transition: border-color 0.3s ease;
}
.pulse-lede[data-severity="needs_attention"] {
  border-left-color: var(--sev-critical);
}
.pulse-lede[data-severity="watch_this"] {
  border-left-color: var(--sev-medium);
}
.pulse-lede[data-severity="on_track"] {
  border-left-color: var(--success);
}

.lede-greeting {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  margin-bottom: var(--space-xs);
  font-weight: 500;
}

.lede-headline {
  font-size: var(--text-hero);
  color: var(--text-primary);
  margin: 0 0 var(--space-sm) 0;
  line-height: 1.2;
  font-weight: 700;
}

.lede-diagnosis {
  font-size: var(--text-base);
  color: var(--text-secondary);
  line-height: 1.5;
  margin: 0 0 var(--space-sm) 0;
}

.lede-secondary {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  font-style: italic;
  margin-bottom: var(--space-sm);
  padding-left: var(--space-sm);
  border-left: 2px solid var(--border);
}

.lede-context {
  margin-bottom: var(--space-sm);
}
.lede-numbers {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  font-weight: 500;
}

/* Status badge */
.lede-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  padding: 6px 14px;
  border-radius: var(--radius-full, 99px);
  font-size: var(--text-xs);
  font-weight: 600;
  margin-bottom: var(--space-md);
}
.lede-badge-needs-attention {
  background: color-mix(in srgb, var(--sev-critical) 12%, var(--bg-card));
  color: var(--sev-critical);
  border: 1px solid color-mix(in srgb, var(--sev-critical) 30%, transparent);
}
.lede-badge-watch-this {
  background: color-mix(in srgb, var(--sev-medium) 12%, var(--bg-card));
  color: var(--sev-medium-text);
  border: 1px solid color-mix(in srgb, var(--sev-medium) 30%, transparent);
}
.lede-badge-on-track {
  background: color-mix(in srgb, var(--success) 12%, var(--bg-card));
  color: var(--success);
  border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);
}
.badge-icon { font-size: 0.9rem; }
.badge-label { font-weight: 700; }
.badge-summary { font-weight: 400; opacity: 0.85; }
.badge-confidence {
  font-size: 0.65rem;
  opacity: 0.6;
  font-style: italic;
  margin-left: var(--space-xs);
}

/* Metadata line */
.lede-meta {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  flex-wrap: wrap;
}
.lede-period {
  font-weight: 600;
  color: var(--text-secondary);
}
.lede-sources {
  padding: 2px 8px;
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  font-weight: 500;
}
.lede-refresh { opacity: 0.7; }

/* â”€â”€ Freshness Indicator (replaces .lede-refresh) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.freshness-indicator {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
}
.freshness-indicator .freshness-time { opacity: 0.7; }
.freshness-refresh-btn {
  background: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 1px 6px;
  font-size: var(--text-xs);
  color: var(--accent);
  cursor: pointer;
  opacity: 0.7;
  transition: opacity 0.2s, border-color 0.2s;
}
.freshness-refresh-btn:hover {
  opacity: 1;
  border-color: var(--accent);
}
.freshness-stale {
  color: var(--sev-medium-text);
  font-weight: 600;
  opacity: 1 !important;
}

/* â”€â”€ GSC Delay Note â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.gsc-delay-note {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  margin-bottom: var(--space-md);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  line-height: 1.4;
}
.gsc-delay-icon { flex-shrink: 0; }

/* ── Stale Data Chip ──────────────────────────────────────────────── */
.stale-data-chip {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  margin-bottom: var(--space-md);
  background: color-mix(in srgb, var(--sev-high, #f97316) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--sev-high, #f97316) 28%, transparent);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  line-height: 1.4;
}
.stale-data-chip .sdc-icon { flex-shrink: 0; }
.stale-data-chip .sdc-text strong { color: var(--sev-high, #f97316); }

/* â”€â”€ First-Visit Banner â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
.first-visit-banner {
  display: none; /* shown via JS after localStorage check */
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  margin-bottom: var(--space-md);
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 8%, var(--bg-card)), color-mix(in srgb, var(--accent) 3%, var(--bg-card)));
  border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}
.first-visit-banner .fvb-text { flex: 1; }
.first-visit-dismiss {
  background: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 4px 12px;
  font-size: var(--text-xs);
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.2s, color 0.2s;
}
.first-visit-dismiss:hover {
  border-color: var(--accent);
  color: var(--accent);
}

/* Sparkline for trend visualization */
.sparkline {
  display: inline-block;
  vertical-align: middle;
  margin-left: var(--space-xs);
}
.sparkline-placeholder {
  display: inline-block;
  width: 60px;
  height: 20px;
  text-align: center;
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  line-height: 20px;
}


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* MINI TREND CHART (Pulse Layer 1 â€” always visible)               */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.mini-trend-section {
  margin-bottom: var(--space-lg);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.mini-trend-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-xs);
}
.mini-trend-title {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-secondary);
  letter-spacing: 0.02em;
}
.chart-range-selector {
  display: flex;
  gap: 2px;
  background: var(--bg-body);
  border-radius: var(--radius-sm);
  padding: 2px;
}
.chart-controls {
  display: flex;
  gap: var(--space-sm);
  align-items: center;
}
.chart-view-toggle {
  display: flex;
  gap: 2px;
  background: var(--bg-body);
  border-radius: var(--radius-sm);
  padding: 2px;
}
.view-btn {
  background: none;
  border: none;
  padding: 2px 8px;
  font-size: 0.65rem;
  font-weight: 500;
  color: var(--text-tertiary);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all 0.15s ease;
}
.view-btn:hover {
  color: var(--text-secondary);
  background: var(--bg-card);
}
.view-btn.active {
  background: var(--accent);
  color: #fff;
}
.chart-tooltip {
  position: absolute;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 8px 12px;
  font-size: 0.72rem;
  color: var(--text-primary);
  line-height: 1.5;
  box-shadow: 0 4px 12px rgba(0,0,0,0.12);
  pointer-events: none;
  z-index: 100;
  max-width: 260px;
  white-space: nowrap;
}
#mini-trend-container {
  position: relative;
}
.range-btn {
  background: none;
  border: none;
  padding: 2px 8px;
  font-size: 0.65rem;
  font-weight: 500;
  color: var(--text-tertiary);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all 0.15s ease;
}
.range-btn:hover {
  color: var(--text-secondary);
  background: var(--bg-card);
}
.range-btn.active {
  background: var(--accent);
  color: #fff;
}
.mini-trend-chart {
  margin-bottom: 2px;
}
.mini-trend-legend {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  justify-content: center;
}
.mtl-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 0.65rem;
  color: var(--text-tertiary);
}
.mtl-dot {
  width: 10px;
  height: 2px;
  border-radius: 1px;
}
.mtl-dot-accent { background: var(--accent); }
.mtl-dot-medium { background: var(--sev-medium); }
.mtl-period {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.skeleton-chart-compact {
  height: auto;
  border: none;
  padding: var(--space-sm) var(--space-md);
}



@media (max-width: 768px) {
  .pulse-lede {
    padding: var(--space-md);
  }
  .lede-headline {
    font-size: 1.25rem;
  }
  .lede-meta {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-xs);
  }
  .period-toggle-bar {
    justify-content: center;
  }
  .period-compare-strip {
    padding: var(--space-sm);
  }
  .pcs-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .pcs-window {
    width: 100%;
  }
}


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* AI OUTLOOK CARD (Pulse â€” from AI Engine forecasts)              */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.ai-outlook-section {
  margin-bottom: var(--space-lg);
}
.ai-outlook-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-left: 3px solid #6366f1;
  border-radius: var(--radius-md);
  padding: var(--space-md) var(--space-lg);
}
.ai-outlook-header {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
}
.ai-outlook-icon {
  font-size: var(--text-lg);
  color: #6366f1;
}
.ai-outlook-title {
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--text-primary);
}
.ai-badge-sm {
  font-size: 0.6rem;
  font-weight: 600;
  color: #6366f1;
  background: rgba(99, 102, 241, 0.1);
  padding: 1px 6px;
  border-radius: var(--radius-full);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.ai-outlook-text {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
  margin-bottom: var(--space-sm);
}
.ai-outlook-signals {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}
.ai-signal {
  font-size: var(--text-xs);
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  line-height: 1.3;
}
.ai-signal-risk {
  color: var(--sev-high);
  background: rgba(245, 158, 11, 0.08);
  border: 1px solid rgba(245, 158, 11, 0.2);
}
.ai-signal-opp {
  color: var(--success);
  background: rgba(16, 185, 129, 0.08);
  border: 1px solid rgba(16, 185, 129, 0.2);
}


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* AI FORECAST OUTLOOK & SIGNALS (in AI View)                      */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.ai-fc-outlook {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-md);
  border-left: 3px solid #6366f1;
}
.ai-fc-outlook-icon {
  font-size: var(--text-lg);
  color: #6366f1;
  flex-shrink: 0;
  margin-top: 1px;
}
.ai-fc-outlook p {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
  margin: 0;
}
.ai-fc-signals {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-md);
  margin-top: var(--space-md);
  margin-bottom: var(--space-md);
}
.ai-fc-signal-group {
  padding: var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.ai-fc-signal-heading {
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: var(--space-sm);
}
.ai-fc-risks-heading {
  color: var(--sev-high);
}
.ai-fc-opps-heading {
  color: var(--success);
}
.ai-fc-signal-list {
  margin: 0;
  padding-left: var(--space-md);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  line-height: 1.6;
}
.ai-fc-signal-list li {
  margin-bottom: 2px;
}


/* Health breakdown */
.health-breakdown {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-sm) var(--space-lg);
  margin-bottom: var(--space-2xl);
}
.hb-item { display: flex; align-items: center; gap: var(--space-sm); }
.hb-bar-track { flex: 1; height: 6px; background: var(--bg-inset); border-radius: 3px; overflow: hidden; }
.hb-bar-fill { height: 100%; background: var(--accent); border-radius: 3px; transition: width 0.8s ease; }
.hb-label { font-size: var(--text-xs); color: var(--text-secondary); min-width: 100px; }
.hb-score { font-size: var(--text-xs); color: var(--text-tertiary); font-variant-numeric: tabular-nums; }

/* Health diagnostic panel (Explore tab) */
.health-overall {
  text-align: center;
  margin-bottom: var(--space-xl);
  padding: var(--space-lg);
  background: var(--bg-inset);
  border-radius: var(--radius-lg);
}
.health-score-display {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}
.health-score-number {
  font-size: 2.5rem;
  font-weight: 700;
  color: var(--text-primary);
}
.health-score-grade {
  font-size: 1.5rem;
  font-weight: 600;
  color: var(--text-secondary);
}
.health-path-to-c {
  font-size: var(--text-sm);
  color: var(--text-primary);
  line-height: 1.4;
}

.health-breakdown-detailed {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
  margin-bottom: var(--space-xl);
}
.hb-detailed-item {
  padding: var(--space-md);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.hb-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-sm);
}
.hb-detailed-item .hb-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
}
.hb-detailed-item .hb-score {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
.hb-detailed-item .hb-bar-track {
  height: 8px;
  background: var(--bg-inset);
  border-radius: 4px;
  overflow: hidden;
  margin-bottom: var(--space-md);
}
.hb-detailed-item .hb-bar-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.8s ease;
}
.hb-bar-critical { background: var(--sev-critical); }
.hb-bar-warn { background: var(--sev-high); }
.hb-bar-good { background: var(--success); }
.hb-meaning {
  font-size: var(--text-sm);
  color: var(--text-primary);
  line-height: 1.4;
  margin-bottom: var(--space-sm);
}
.hb-action {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.4;
  margin-bottom: var(--space-sm);
  font-style: italic;
}
.health-task-link {
  font-size: var(--text-xs);
  color: var(--primary);
  text-decoration: none;
  font-weight: 500;
}
.health-task-link:hover {
  text-decoration: underline;
}

/* Section headings */
.section-heading {
  font-size: var(--text-lg);
  color: var(--text-primary);
  margin-bottom: var(--space-md);
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px var(--space-sm);
  line-height: 1.35;
}
.section-heading .help-text {
  display: inline-block;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--text-tertiary);
}
.count-badge {
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--bg-inset); color: var(--text-tertiary);
  font-size: var(--text-xs); font-weight: 600;
  min-width: 22px; height: 22px;
  border-radius: var(--radius-full);
  padding: 0 6px;
  margin-left: 6px;
  vertical-align: middle;
}
.badge-time {
  font-size: var(--text-xs); font-weight: 500; color: var(--text-tertiary);
  margin-left: 6px;
}


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* AI BRIEFING COLLAPSIBLE SECTIONS                               */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.briefing-collapsible {
  margin-bottom: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  overflow: hidden;
}

.briefing-collapsible[open] {
  box-shadow: var(--shadow-sm);
}

.briefing-section-summary {
  display: flex;
  align-items: center;
  padding: var(--space-md) var(--space-lg);
  background: var(--bg-inset);
  border: none;
  cursor: pointer;
  transition: background-color 0.2s ease;
  list-style: none;
}

.briefing-section-summary:hover {
  background: var(--bg-card-hover);
}

.briefing-section-summary::-webkit-details-marker {
  display: none;
}

.briefing-section-summary::before {
  content: "\\25B6";
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  margin-right: var(--space-sm);
  transition: transform 0.2s ease;
  width: 12px;
  flex-shrink: 0;
}

.briefing-collapsible[open] .briefing-section-summary::before {
  transform: rotate(90deg);
}

.briefing-section-title {
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
  flex: 1;
}

.briefing-priority .briefing-section-title {
  color: var(--accent);
}

.briefing-section-content {
  padding: var(--space-md) var(--space-lg) var(--space-lg);
  border-top: 1px solid var(--border);
}

.briefing-text {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
  margin: 0 0 var(--space-md) 0;
}

.briefing-task-link {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--accent);
  text-decoration: none;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--radius-sm);
  background: var(--accent-bg);
  transition: all 0.2s ease;
}

.briefing-task-link:hover {
  background: var(--accent);
  color: var(--text-inverse);
  text-decoration: none;
}

/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* AI BRIEFING COMPACT                                            */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.ai-briefing-compact {
  margin-bottom: var(--space-lg);
}

.ai-briefing-card-compact {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.ai-briefing-header-compact {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-md);
  background: var(--bg-inset);
  border-bottom: 1px solid var(--border);
}

.ai-briefing-title-compact {
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}

.ai-briefing-content-compact {
  padding: var(--space-md);
  display: flex;
  align-items: center;
  gap: var(--space-md);
}

.briefing-text-compact {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
  margin: 0;
  flex: 1;
}

.briefing-expand-link {
  font-size: var(--text-sm);
  color: var(--accent);
  text-decoration: none;
  font-weight: 500;
  white-space: nowrap;
}

.briefing-expand-link:hover {
  text-decoration: underline;
}

/* ── Pulse Layer 2: detail cards (collapsible, pulse-native) ── */
.pulse-detail-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  margin: var(--space-sm) 0;
  overflow: hidden;
  transition: box-shadow 0.2s ease;
}
.pulse-detail-card[open] {
  box-shadow: var(--shadow-sm);
}
.pulse-detail-card[open] .pdc-chevron {
  transform: rotate(90deg);
}
.pdc-summary {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.pdc-summary::-webkit-details-marker { display: none; }
.pdc-summary:hover { background: var(--bg-hover); }
.pdc-icon {
  font-size: var(--text-base);
  flex-shrink: 0;
}
.pdc-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pdc-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
}
.pdc-hook {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.pdc-chevron {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  transition: transform 0.2s ease;
  flex-shrink: 0;
}
.pdc-body {
  padding: var(--space-sm) var(--space-md) var(--space-md);
  border-top: 1px solid var(--border);
}

/* ── Outbound funnel bars (Pulse Layer 2) ── */
.ob-funnel {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}
.ob-stage {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  font-size: var(--text-xs);
}
.ob-label {
  width: 80px;
  flex-shrink: 0;
  color: var(--text-secondary);
  font-weight: 500;
}
.ob-bar-track {
  flex: 1;
  height: 6px;
  background: var(--bg-body);
  border-radius: var(--radius-full);
  overflow: hidden;
}
.ob-bar-fill {
  height: 100%;
  background: var(--accent);
  border-radius: var(--radius-full);
  transition: width 0.5s ease;
}
.ownership-stage .ob-bar-fill {
  background: var(--success);
}
.ob-count {
  width: 36px;
  text-align: right;
  color: var(--text-secondary);
}

.outbound-control-row {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  flex-wrap: wrap;
  margin-bottom: var(--space-sm);
}

.outbound-control-row-actions {
  margin-bottom: var(--space-xs);
}

.outbound-control-row-actions .btn-primary,
.outbound-control-row-actions .btn-secondary {
  white-space: normal;
}

.outbound-status-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-full);
  padding: 0.2rem 0.55rem;
  font-size: var(--text-xs);
  font-weight: 600;
  border: 1px solid transparent;
}

.outbound-status-positive {
  background: color-mix(in srgb, var(--success) 14%, transparent);
  color: var(--success);
  border-color: color-mix(in srgb, var(--success) 35%, transparent);
}

.outbound-status-warning {
  background: color-mix(in srgb, var(--warning) 14%, transparent);
  color: var(--warning);
  border-color: color-mix(in srgb, var(--warning) 35%, transparent);
}

.outbound-status-neutral {
  background: var(--bg-hover);
  color: var(--text-secondary);
  border-color: var(--border);
}

.outbound-meta-text {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

.outbound-discovery-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-xs);
  width: 100%;
}

.outbound-discovery-opt {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-hover);
  color: var(--text-secondary);
  font-size: var(--text-xs);
  padding: 0.4rem 0.5rem;
}

.outbound-discovery-opt input {
  margin: 0;
}

.outbound-pool-v2 {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-hover);
  padding: var(--space-sm);
  margin-bottom: var(--space-sm);
}

.outbound-field-label {
  font-size: var(--text-xs);
  color: var(--text-secondary);
  font-weight: 600;
  margin-bottom: 6px;
}

.outbound-pool-prompt {
  width: 100%;
  min-height: 74px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  padding: 0.55rem;
  resize: vertical;
  margin-bottom: var(--space-xs);
}

.outbound-cadence-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: var(--space-xs);
}

.outbound-cadence-chip {
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--text-xs);
  padding: 0.25rem 0.65rem;
  cursor: pointer;
}

.outbound-cadence-chip--active {
  border-color: var(--accent);
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.outbound-inline-link {
  color: var(--accent);
  font-size: var(--text-xs);
  font-weight: 600;
  text-decoration: none;
}

.outbound-inline-link:hover {
  text-decoration: underline;
}

.outbound-approval-toggle-wrap {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  margin-bottom: var(--space-sm);
}

@media (max-width: 640px) {
  .outbound-discovery-grid {
    grid-template-columns: 1fr;
  }

  .outbound-control-row-actions {
    display: grid;
    grid-template-columns: 1fr;
    width: 100%;
  }

  .outbound-control-row-actions .btn-primary,
  .outbound-control-row-actions .btn-secondary {
    width: 100%;
  }

  .outbound-meta-text {
    width: 100%;
  }
}

/* ═════════════════════════════════════════════════════════════ */
/* NARRATIVE STACK (Phase D1) — diagnosis + lede + health + streak */
/* ═════════════════════════════════════════════════════════════ */
.narrative-stack {
  margin: 0 0 var(--space-xl);
  padding: var(--space-md) var(--space-lg);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  border-left: 4px solid var(--success);
  transition: border-color 0.2s ease;
}
.narrative-stack[data-severity="needs_attention"] { border-left-color: var(--sev-critical); }
.narrative-stack[data-severity="watch_this"] { border-left-color: var(--sev-medium); }
.narrative-stack[data-severity="on_track"] { border-left-color: var(--success); }

.narrative-stack .ns-summary {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-md);
  flex-wrap: wrap;
}
.narrative-stack .ns-summary-text { flex: 1 1 auto; min-width: 0; }
.narrative-stack .ns-headline {
  margin: 0 0 var(--space-xs);
  font-size: var(--text-lg, 1.125rem);
  font-weight: 600;
  line-height: 1.35;
  color: var(--text-primary);
}
.narrative-stack .ns-summary-pills {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.narrative-stack .ns-severity,
.narrative-stack .ns-health,
.narrative-stack .ns-streak {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: var(--text-xs, 0.75rem);
  font-weight: 600;
  line-height: 1.4;
  white-space: nowrap;
}
.narrative-stack .ns-severity-needs_attention { background: rgba(220, 38, 38, 0.08); color: var(--sev-critical); }
.narrative-stack .ns-severity-watch_this { background: rgba(234, 179, 8, 0.1); color: var(--sev-medium); }
.narrative-stack .ns-severity-on_track { background: rgba(34, 197, 94, 0.1); color: var(--success); }
.narrative-stack .ns-health-green { background: rgba(34, 197, 94, 0.1); color: var(--success); }
.narrative-stack .ns-health-amber { background: rgba(234, 179, 8, 0.1); color: var(--sev-medium); }
.narrative-stack .ns-health-red { background: rgba(220, 38, 38, 0.08); color: var(--sev-critical); }
.narrative-stack .ns-health-neutral { background: rgba(0,0,0,0.04); color: var(--text-secondary); }
.narrative-stack .ns-health-score { font-weight: 700; }
.narrative-stack .ns-streak { background: rgba(249, 115, 22, 0.1); color: #c2410c; }

.narrative-stack .ns-toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--text-xs, 0.75rem);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.narrative-stack .ns-toggle:hover,
.narrative-stack .ns-toggle:focus-visible {
  background: rgba(0,0,0,0.04);
  color: var(--text-primary);
  outline: none;
}
.narrative-stack .ns-toggle-chevron { transition: transform 0.2s ease; display: inline-block; }
.narrative-stack[data-expanded="true"] .ns-toggle-chevron { transform: rotate(180deg); }

.narrative-stack .ns-body {
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-md);
}
.narrative-stack .ns-body[hidden] { display: none; }

/* Soften nested cards so the stack doesn't read as "boxes inside a box". */
.narrative-stack .ns-body .pulse-lede {
  margin: 0;
  border: none;
  border-left: none;
  background: transparent;
  padding: 0;
}
.narrative-stack .ns-body .site-health-card { margin: 0; }
`;
}
