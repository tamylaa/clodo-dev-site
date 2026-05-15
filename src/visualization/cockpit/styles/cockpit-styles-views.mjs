/**
 * Cockpit CSS - Views Styles
 * Priority cards, quick wins, progress, action view, explore view, buttons, modals, toasts, celebration, empty state, copy, enrichment
 */
export function getViewsCSS() {
  return `
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* PRIORITY CARDS                                                  */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.priority-card {
  display: flex;
  align-items: flex-start;
  gap: var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-sm);
  transition: all 0.2s ease;
  border-left: 4px solid var(--border);
}
.priority-card:hover { box-shadow: var(--shadow-md); border-color: var(--border); }
.priority-card.sev-critical { border-left-color: var(--sev-critical); }
.priority-card.sev-high     { border-left-color: var(--sev-high); }
.priority-card.sev-medium   { border-left-color: var(--sev-medium); }
.priority-card.sev-low      { border-left-color: var(--sev-low); }

.pc-rank {
  font-size: var(--text-sm); font-weight: 700;
  color: var(--text-tertiary);
  min-width: 28px;
  padding-top: 2px;
}

.pc-body { flex: 1; min-width: 0; }
.pc-title {
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: var(--space-xs);
}
.pc-why {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-bottom: var(--space-sm);
  line-height: var(--leading-normal);
}

.pc-meta { display: flex; flex-wrap: wrap; gap: 6px; }
.pc-badge {
  font-size: var(--text-xs);
  padding: 2px 8px;
  border-radius: var(--radius-full);
  font-weight: 500;
}
.pc-impact { background: var(--accent-bg); color: var(--accent); }
.pc-effort { background: var(--bg-inset); color: var(--text-secondary); }
.pc-pages { background: var(--bg-inset); color: var(--text-tertiary); }
.pc-confidence { background: color-mix(in srgb, var(--success) 12%, transparent); color: var(--success); }
.pc-source { background: var(--bg-inset); color: var(--text-tertiary); font-style: italic; }
.pc-reversibility {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: 4px;
  padding-left: 2px;
}

.pc-start {
  flex-shrink: 0;
  padding: 8px 18px;
  border: none; border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--text-inverse);
  font-size: var(--text-sm); font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;
  align-self: center;
}
.pc-start:hover { background: var(--accent-hover); box-shadow: var(--shadow-md); transform: translateY(-1px); }

/* Compressed priority card for Pulse tab */
.priority-compressed {
  padding: var(--space-md);
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  cursor: pointer;
  transition: all 0.2s ease;
}
.priority-compressed:hover {
  background: var(--bg-card-hover);
  transform: translateX(2px);
}
.priority-compressed .pc-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
  flex: 1;
}
.priority-compressed .pc-arrow {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  font-weight: 500;
}

.show-all-btn {
  display: block;
  width: 100%;
  padding: var(--space-md);
  margin-top: var(--space-sm);
  background: transparent;
  border: 1px dashed var(--border);
  border-radius: var(--radius-md);
  color: var(--accent);
  font-size: var(--text-sm); font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}
.show-all-btn:hover { background: var(--accent-bg); border-color: var(--accent); }


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* QUICK WINS                                                      */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.quick-wins { margin-top: var(--space-2xl); }
.qw-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: var(--space-sm);
}
.qw-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  display: flex; flex-direction: column; gap: var(--space-xs);
  transition: all 0.2s ease;
}
.qw-card:hover { box-shadow: var(--shadow-md); }
.qw-path { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent); font-weight: 500; }
.qw-task { font-size: var(--text-sm); color: var(--text-secondary); flex: 1; line-height: var(--leading-normal); }
.qw-footer { display: flex; justify-content: space-between; align-items: center; margin-top: var(--space-xs); }
.qw-time { font-size: var(--text-xs); color: var(--text-tertiary); }
.qw-go {
  font-size: var(--text-xs); font-weight: 600;
  color: var(--accent); background: none; border: none;
  cursor: pointer; padding: 2px 6px; border-radius: var(--radius-sm);
  transition: background 0.15s;
}
.qw-go:hover { background: var(--accent-bg); }
.qw-agent-copy {
  font-size: var(--text-xs); font-weight: 500;
  color: var(--text-tertiary); background: none; border: 1px solid var(--border);
  cursor: pointer; padding: 2px 8px; border-radius: var(--radius-sm);
  transition: all 0.15s;
}
.qw-agent-copy:hover { color: var(--accent); border-color: var(--accent); background: var(--accent-bg); }
.qw-agent-copy--primary {
  color: var(--accent); border-color: var(--accent-muted, var(--accent));
  font-weight: 600; padding: 3px 10px;
}
.qw-agent-copy--primary:hover { background: var(--accent-bg); box-shadow: 0 0 0 1px var(--accent); }
.qw-task-actions { display: flex; align-items: center; gap: var(--space-xs); flex-wrap: wrap; }

/* Agent brief strip in mission-header */
.agent-brief-strip { margin-top: var(--space-sm); }
.btn-agent-brief {
  display: inline-flex; align-items: center; gap: var(--space-xs);
  background: var(--accent-bg, rgba(99,102,241,0.08)); border: 1px solid var(--accent-muted, var(--accent));
  color: var(--accent); border-radius: var(--radius-md); padding: var(--space-xs) var(--space-md);
  cursor: pointer; font-size: var(--text-sm); font-weight: 600; transition: all 0.15s;
}
.btn-agent-brief:hover { background: var(--accent); color: #fff; }
.abi-icon { font-family: var(--font-mono); font-size: var(--text-xs); opacity: 0.85; }
.abi-label { font-weight: 700; }
.abi-hint { font-size: var(--text-xs); color: inherit; opacity: 0.7; margin-left: var(--space-xs); }


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* PROGRESS                                                        */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.progress-ambient {
  margin-top: var(--space-xl);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  transition: all 0.2s ease;
}
.progress-ambient:hover {
  background: var(--bg-hover);
  border-color: var(--border-hover);
}
.progress-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-decoration: none;
  color: inherit;
  cursor: pointer;
}
.progress-bar-mini {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  flex-shrink: 0;
}
.progress-bar-bg {
  width: 60px;
  height: 6px;
  background: var(--bg-inset);
  border-radius: 3px;
  overflow: hidden;
}
.progress-bar-fill {
  height: 100%;
  background: var(--success);
  border-radius: 3px;
  transition: width 0.8s cubic-bezier(0.4, 0, 0.2, 1);
}
.progress-pct {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-secondary);
  min-width: 28px;
}
.progress-numbers {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  font-weight: 500;
}
@media (max-width: 768px) {
  .progress-link {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-xs);
  }
  .progress-bar-mini {
    width: 100%;
  }
}


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* ACTION VIEW                                                     */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.action-empty {
  color: var(--text-secondary);
}
.action-empty-icon { font-size: 2.5rem; margin-bottom: var(--space-md); opacity: 0.4; text-align: center; }
.action-empty h2 { font-size: var(--text-lg); margin-bottom: var(--space-sm); color: var(--text-primary); }
.action-empty p { font-size: var(--text-sm); margin-bottom: var(--space-lg); }

.action-header {
  display: flex; align-items: flex-start; gap: var(--space-md);
  margin-bottom: var(--space-md);
}
.back-link {
  font-size: var(--text-sm); color: var(--accent);
  background: none; border: none; cursor: pointer;
  padding: 4px 0; white-space: nowrap;
  font-weight: 500;
}
.back-link:hover { text-decoration: underline; }
.action-title-area { flex: 1; }
.action-title-area h2 { font-size: var(--text-lg); margin-bottom: 2px; }
.action-meta { font-size: var(--text-xs); color: var(--text-tertiary); }

.action-progress-bar {
  height: 4px; background: var(--bg-inset);
  border-radius: 2px; overflow: hidden;
  margin-bottom: var(--space-xl);
}
.action-progress-fill {
  height: 100%; background: var(--accent);
  border-radius: 2px;
  transition: width 0.5s ease;
}

/* Page card in action view */
.action-page-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-xl);
  margin-bottom: var(--space-lg);
  animation: fadeIn 0.3s ease;
}

.apc-url {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  color: var(--accent);
  font-weight: 500;
  margin-bottom: var(--space-xs);
}
.apc-url a { color: inherit; text-decoration: none; }
.apc-url a:hover { text-decoration: underline; }
.apc-scope { color: var(--text-secondary); font-style: italic; }

.apc-problem {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-bottom: var(--space-lg);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
}

.apc-steps { margin-bottom: var(--space-lg); }
.apc-step {
  display: flex; align-items: flex-start; gap: var(--space-sm);
  padding: var(--space-sm) 0;
  font-size: var(--text-sm);
  color: var(--text-primary);
  line-height: var(--leading-normal);
}
.apc-step-check {
  width: 18px; height: 18px;
  border: 2px solid var(--border);
  border-radius: 4px;
  flex-shrink: 0;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  margin-top: 1px;
  transition: all 0.15s ease;
  background: var(--bg-card);
  font-size: 11px;
  color: transparent;
}
.apc-step-check:hover { border-color: var(--accent); }
.apc-step-check.checked {
  background: var(--success);
  border-color: var(--success);
  color: white;
}
.apc-step-text.checked { text-decoration: line-through; color: var(--text-tertiary); }

.apc-code-block {
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-sm) var(--space-md);
  font-family: 'SF Mono', 'Fira Code', 'Cascadia Code', monospace;
  font-size: 0.75rem;
  line-height: 1.5;
  color: var(--accent);
  white-space: pre-wrap;
  word-break: break-all;
  margin: 0;
  overflow-x: auto;
}

.apc-note-area { margin-top: var(--space-md); }
.apc-note-input {
  width: 100%;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-family: var(--font);
  font-size: var(--text-sm);
  color: var(--text-primary);
  background: var(--bg-card);
  resize: vertical;
  min-height: 42px;
  transition: border-color 0.2s;
}
.apc-note-input:focus { outline: none; border-color: var(--border-focus); box-shadow: var(--shadow-glow); }
.apc-note-input::placeholder { color: var(--text-tertiary); }

.action-nav {
  display: flex; justify-content: flex-end; gap: var(--space-sm);
}


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* EXPLORE VIEW                                                    */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.explore-section {
  margin-bottom: var(--space-2xl);
}
.section-desc {
  font-size: var(--text-sm);
  color: var(--text-tertiary);
  margin-bottom: var(--space-md);
}

.chart-container {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  min-height: 200px;
  overflow-x: auto;
}

.geo-table-container {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.geo-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
}
.geo-table th {
  text-align: left;
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-inset);
  color: var(--text-tertiary);
  font-weight: 600;
  font-size: var(--text-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.geo-table td {
  padding: var(--space-sm) var(--space-md);
  border-top: 1px solid var(--border);
  color: var(--text-primary);
}
.geo-table tr:hover td { background: var(--bg-card-hover); }

/* Geo Opportunities */
.geo-opportunities {
  margin-top: var(--space-md);
}
.geo-opp-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  margin-top: var(--space-sm);
}
.geo-opp-card {
  padding: var(--space-md);
  background: linear-gradient(135deg, rgba(245, 158, 11, 0.05), rgba(245, 158, 11, 0.02));
  border: 1px solid rgba(245, 158, 11, 0.15);
  border-radius: var(--radius-md);
}
.geo-opp-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.geo-opp-gap {
  font-size: var(--text-xs);
  font-weight: 700;
}
.geo-opp-stats {
  display: flex;
  gap: var(--space-md);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-bottom: 6px;
}
.geo-opp-rec {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin: 0;
  line-height: 1.5;
}

.explore-filter-bar {
  display: flex; gap: var(--space-xs);
  margin-bottom: var(--space-md);
}
.filter-btn {
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--text-xs); font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
}
.filter-btn:hover { border-color: var(--accent); color: var(--accent); }
.filter-btn.active { background: var(--accent); color: var(--text-inverse); border-color: var(--accent); }

.explore-row {
  display: flex; align-items: center; gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  border-bottom: 1px solid var(--border);
  transition: background 0.15s;
}
.explore-row:hover { background: var(--bg-card-hover); }
.explore-row:last-child { border-bottom: none; }
.er-dot { font-size: var(--text-sm); flex-shrink: 0; }
.er-title { flex: 1; font-size: var(--text-sm); color: var(--text-primary); font-weight: 500; }
.er-pages { font-size: var(--text-xs); color: var(--text-tertiary); min-width: 60px; text-align: right; }
.er-effort { font-size: var(--text-xs); color: var(--text-tertiary); min-width: 70px; text-align: right; }
.er-start {
  font-size: var(--text-xs); font-weight: 600; color: var(--accent);
  background: none; border: none; cursor: pointer;
  padding: 4px 10px; border-radius: var(--radius-sm);
  transition: background 0.15s;
}
.er-start:hover { background: var(--accent-bg); }

/* Explore row â€” impact & confidence badges */
.er-impact { font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-sm); flex-shrink: 0; }
.er-impact-high { color: color-mix(in srgb, var(--sev-critical) 65%, #000000); background: var(--sev-critical-bg); }
.er-impact-med  { color: var(--sev-medium-text); background: var(--sev-medium-bg); }
.er-impact-low  { color: color-mix(in srgb, var(--success) 65%, #000000); background: var(--success-bg); }
.er-conf { font-size: 10px; font-weight: 500; padding: 2px 6px; border-radius: var(--radius-sm); flex-shrink: 0; }
.er-conf-high        { color: color-mix(in srgb, var(--success) 60%, #000000); background: var(--success-bg); }
.er-conf-moderate    { color: var(--sev-medium-text); background: var(--sev-medium-bg); }
.er-conf-low         { color: var(--sev-medium-text); background: var(--sev-medium-bg); }
.er-conf-exploratory { color: var(--text-tertiary); background: var(--bg-inset); }
.er-status { font-size: var(--text-xs); flex-shrink: 0; min-width: 24px; text-align: center; }

/* Priority card â€” confidence levels */
.pc-conf-high        { color: color-mix(in srgb, var(--success) 60%, #000000); }
.pc-conf-moderate    { color: var(--sev-medium-text); }
.pc-conf-low         { color: var(--sev-medium-text); }
.pc-conf-exploratory { color: var(--text-tertiary); }

/* Weekly mission â€” confidence levels */
.wm-conf-high { color: color-mix(in srgb, var(--success) 60%, #000000); }
.wm-conf-mod  { color: var(--sev-medium-text); }
.wm-conf-low  { color: var(--sev-medium-text); }
.wm-conf-exp  { color: var(--text-tertiary); }

/* Weekly mission â€” evidence & diagnosis */
.wm-evidence { display: flex; align-items: flex-start; gap: 6px; margin: 8px 0; font-size: var(--text-xs); color: var(--text-secondary); background: var(--bg-surface); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); }
.wm-evidence-icon { flex-shrink: 0; }
.wm-evidence-text { line-height: 1.4; }
.wm-diagnosis { display: flex; align-items: flex-start; gap: 6px; margin: 8px 0; font-size: var(--text-xs); color: var(--text-primary); background: var(--sev-medium-bg); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid color-mix(in srgb, var(--sev-medium) 40%, var(--border)); }
.wm-diagnosis-icon { flex-shrink: 0; }
.wm-done-looks-like { display: flex; align-items: flex-start; gap: 6px; margin: 8px 0; font-size: var(--text-xs); color: var(--text-secondary); }
.wm-done-icon { flex-shrink: 0; }

/* Mission card â€” evidence block */
.mc-evidence { display: flex; align-items: flex-start; gap: 6px; margin: 4px 0; font-size: var(--text-xs); color: var(--text-secondary); }

.explore-insights {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  overflow: hidden;
}


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* BUTTONS                                                         */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.btn-primary {
  padding: 10px 22px;
  border: none; border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--text-inverse);
  font-size: var(--text-sm); font-weight: 600; font-family: var(--font);
  cursor: pointer;
  transition: all 0.2s ease;
}
.btn-primary:hover { background: var(--accent-hover); box-shadow: var(--shadow-md); }

.btn-secondary {
  padding: 10px 22px;
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--text-sm); font-weight: 500; font-family: var(--font);
  cursor: pointer;
  transition: all 0.2s ease;
}
.btn-secondary:hover { border-color: var(--text-tertiary); color: var(--text-primary); }


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* MODAL                                                           */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.modal-overlay {
  display: none;
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.4);
  z-index: 200;
  align-items: center; justify-content: center;
  animation: fadeIn 0.15s ease;
}
.modal-overlay.open { display: flex; }

.modal-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: var(--space-xl);
  width: 90%; max-width: 420px;
  box-shadow: var(--shadow-lg);
}
.modal-card h3 { font-size: var(--text-lg); margin-bottom: var(--space-md); }
.modal-card textarea {
  width: 100%;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-family: var(--font);
  font-size: var(--text-sm);
  color: var(--text-primary);
  background: var(--bg-body);
  resize: vertical;
  margin-bottom: var(--space-md);
}
.modal-card textarea:focus { outline: none; border-color: var(--border-focus); box-shadow: var(--shadow-glow); }
.modal-btns { display: flex; justify-content: flex-end; gap: var(--space-sm); }


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* TOAST                                                           */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.toast {
  position: fixed;
  bottom: var(--space-lg); left: 50%;
  transform: translateX(-50%) translateY(80px);
  padding: var(--space-sm) var(--space-lg);
  background: var(--text-primary);
  color: var(--bg-body);
  font-size: var(--text-sm); font-weight: 500;
  border-radius: var(--radius-full);
  box-shadow: var(--shadow-lg);
  opacity: 0;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  z-index: 300;
  pointer-events: none;
}
.toast.show {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
.toast.toast-info { background: var(--text-primary); color: var(--bg-body); }
.toast.toast-success { background: color-mix(in srgb, var(--success) 85%, black); color: #fff; }
.toast.toast-warning { background: color-mix(in srgb, var(--sev-medium-text) 90%, black); color: #fff; }
.toast.toast-error { background: color-mix(in srgb, var(--sev-critical) 90%, black); color: #fff; }
@media (max-width: 640px) {
  .toast { bottom: calc(var(--space-lg) + 60px); max-width: 85vw; text-align: center; }
}


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* CELEBRATION                                                     */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.celebration {
  position: fixed; inset: 0;
  pointer-events: none;
  z-index: 250;
  display: none;
}
.celebration.active { display: block; }
.confetti {
  position: absolute;
  width: 8px; height: 8px;
  border-radius: 2px;
  animation: confettiFall 1.5s ease-out forwards;
}
.confetti-circle {
  border-radius: 50%;
  width: 6px; height: 6px;
}
.confetti-star {
  width: 0; height: 0;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-bottom: 10px solid currentColor;
  background: none !important;
}
.celebration-flash {
  position: absolute;
  top: 50%; left: 50%;
  width: 0; height: 0;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(59,130,246,0.3) 0%, transparent 70%);
  animation: celebrationFlash 0.8s ease-out forwards;
}
.celebration-ring {
  position: absolute;
  top: 50%; left: 50%;
  width: 0; height: 0;
  border-radius: 50%;
  border: 3px solid var(--primary, #3b82f6);
  opacity: 0;
  animation: celebrationRing 1.2s ease-out 0.2s forwards;
}
@keyframes confettiFall {
  0%   { opacity: 1; transform: translateY(0) rotate(0deg) scale(1); }
  100% { opacity: 0; transform: translateY(500px) rotate(720deg) scale(0.2); }
}
@keyframes celebrationFlash {
  0%   { width: 0; height: 0; opacity: 1; transform: translate(-50%, -50%); }
  100% { width: 400px; height: 400px; opacity: 0; transform: translate(-50%, -50%); }
}
@keyframes celebrationRing {
  0%   { width: 0; height: 0; opacity: 1; transform: translate(-50%, -50%); }
  100% { width: 200px; height: 200px; opacity: 0; transform: translate(-50%, -50%); border-width: 1px; }
}


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* EMPTY STATE                                                     */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.empty-state {
  text-align: center;
  padding: var(--space-2xl) var(--space-lg);
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}

/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* COPY BUTTON (for before/after in action view)                   */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.copy-btn {
  font-size: var(--text-xs);
  color: var(--accent);
  background: var(--accent-bg);
  border: none;
  border-radius: var(--radius-sm);
  padding: 2px 8px;
  cursor: pointer;
  font-weight: 500;
  transition: background 0.15s;
  margin-left: var(--space-sm);
}
.copy-btn:hover { background: var(--accent); color: var(--text-inverse); }

.copy-btn-labeled {
  padding: var(--space-xs) var(--space-sm);
  background: var(--accent-bg);
  color: var(--accent);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
  align-self: flex-end;
}

.copy-btn-labeled:hover {
  background: var(--accent);
  color: white;
}

.copy-btn-labeled:active {
  transform: scale(0.98);
}

/* Before/After boxes in action view */
.apc-compare {
  margin-bottom: var(--space-md);
}
.apc-compare-label {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  font-weight: 600;
  margin-bottom: var(--space-xs);
  display: flex;
  align-items: center;
  gap: var(--space-sm);
}
.apc-compare-box {
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}
.apc-compare-box.before {
  background: #fef2f2;
  border-left: 3px solid var(--sev-critical);
  color: #991b1b;
}
.apc-compare-box.after {
  background: #f0fdf4;
  border-left: 3px solid var(--success);
  color: #166534;
}
[data-theme="dark"] .apc-compare-box.before { background: #2a1215; color: #fca5a5; }
[data-theme="dark"] .apc-compare-box.after { background: #0f2a1f; color: #86efac; }


/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* ENRICHMENT: SITE BADGE, KPI CONTEXT, KEYWORD TRENDS, ETC      */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */

.site-badge {
  padding: 2px 10px;
  background: var(--accent-bg);
  color: var(--accent);
  border-radius: var(--radius-full);
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mode-badge {
  background: var(--bg-card);
  color: var(--text-primary);
  border: 1px solid var(--border);
  max-width: none;
}

.property-selector-wrap {
  position: relative;
  max-width: 220px;
}

.property-selector {
  appearance: none;
  max-width: 220px;
  width: 100%;
  padding: 5px 28px 5px 10px;
  border-radius: var(--radius-full);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.property-selector-wrap::after {
  content: '▾';
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-secondary);
  font-size: 0.68rem;
  pointer-events: none;
}

.property-selector:focus-visible {
  outline: 2px solid var(--focus-ring, var(--accent));
  outline-offset: 2px;
}

.hero-meta {
  display: flex; flex-wrap: wrap; gap: var(--space-sm);
  margin-top: var(--space-md);
}
.meta-chip {
  display: inline-flex; align-items: center;
  padding: 3px 10px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  font-size: 0.72rem;
  color: var(--text-secondary);
}

.trend-indicator-area {
  display: flex; flex-direction: column; align-items: center; gap: var(--space-sm);
}
.trend-indicator {
  display: flex; align-items: center; gap: var(--space-xs);
  padding: var(--space-md) var(--space-lg);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  font-size: var(--text-lg);
  font-weight: 600;
}
.trend-arrow {
  font-size: 1.4em;
  color: var(--text-secondary);
}
.trend-status {
  color: var(--text-primary);
}
.trend-explain {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  text-align: center;
  max-width: 220px;
  line-height: 1.45;
}

.kpi-context {
  display: block;
  font-size: 0.68rem;
  color: var(--text-tertiary);
  margin-top: 2px;
  line-height: 1.35;
}

.subsection-heading {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 var(--space-md) 0;
  display: flex;
  align-items: baseline;
  gap: var(--space-sm);
}

.help-text {
  font-size: 0.72rem;
  font-weight: 400;
  color: var(--text-tertiary);
}

.hb-bar-warn {
  background: var(--sev-critical) !important;
}

/* Keyword Trends */
.keyword-trends {
  padding: var(--space-lg);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-lg);
}
.kt-chips {
  display: flex; gap: var(--space-sm); flex-wrap: wrap;
  margin-bottom: var(--space-md);
}
.kt-chip {
  padding: 4px 12px;
  border-radius: var(--radius-full);
  font-size: 0.75rem;
  font-weight: 600;
}
.kt-improving { background: rgba(16,185,129,0.12); color: var(--success); }
.kt-stable { background: var(--bg-inset); color: var(--text-tertiary); }
.kt-declining { background: rgba(239,68,68,0.12); color: var(--sev-critical); }

.top-keywords {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  margin-top: var(--space-sm);
}
.top-keywords.striking { margin-top: var(--space-sm); }
.tk-label {
  font-size: 0.72rem;
  color: var(--text-secondary);
  font-weight: 500;
}
.tk-kw {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 8px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: 0.7rem;
  color: var(--text-primary);
  font-family: var(--font-mono, 'SFMono-Regular', Consolas, monospace);
}
.tk-kw small {
  color: var(--text-tertiary);
  font-size: 0.65rem;
}

/* Site Overview mini-stats */
.kpi-trend-section {
  padding: var(--space-lg);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-lg);
}
.kpi-trend-chart {
  margin: var(--space-md) 0;
}
.kpi-trend-legend {
  display: flex;
  gap: var(--space-lg);
  justify-content: center;
}
.ktl-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.ktl-dot {
  width: 10px;
  height: 3px;
  border-radius: 2px;
}

/* Site Overview mini-stats */
.site-overview {
  padding: var(--space-lg);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-lg);
}
.so-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
  gap: var(--space-md);
}
.so-stat {
  display: flex; flex-direction: column; align-items: center; text-align: center;
}
.so-value {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--text-primary);
}
.so-label {
  font-size: 0.68rem;
  color: var(--text-tertiary);
  margin-top: 2px;
}

/* Pulse Footer */
.pulse-footer {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm);
  padding: var(--space-lg) 0;
  font-size: 0.68rem;
  color: var(--text-tertiary);
  border-top: 1px solid var(--border);
  margin-top: var(--space-lg);
}

/* Empty state card */
.empty-state-card {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: var(--space-xl);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  text-align: center;
}
.empty-icon { font-size: 2rem; margin-bottom: var(--space-sm); }

/* ── Section state cards (section-state-card.mjs) ─────────────────── */
.section-empty-state,
.section-locked-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-sm);
  padding: var(--space-xl) var(--space-lg);
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  text-align: center;
  color: var(--text-secondary);
}
.empty-title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--text-primary);
}
.empty-body,
.locked-body {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  max-width: 36ch;
  line-height: var(--leading-normal, 1.55);
}
.empty-cta {
  display: inline-block;
  margin-top: var(--space-xs);
  padding: 0.45rem 1.1rem;
  background: var(--accent);
  color: var(--text-inverse);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: none;
  transition: background 0.2s;
}
.empty-cta:hover { background: var(--accent-hover); }
.empty-cta:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.upgrade-link {
  display: inline-block;
  margin-top: var(--space-xs);
  padding: 0.45rem 1.1rem;
  background: transparent;
  color: var(--accent);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: none;
  transition: background 0.2s, color 0.2s;
}
.upgrade-link:hover {
  background: var(--accent-bg);
}
.upgrade-link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.locked-icon,
.empty-icon {
  font-size: 2rem;
  margin-bottom: var(--space-xs);
  line-height: 1;
}

/* Action empty improvements */
.action-empty-content {
  max-width: 460px; margin: 0 auto; text-align: center;
}
.action-quick-picks {
  margin-top: var(--space-lg);
  text-align: left;
}
.aqp-label {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: var(--space-sm);
}
.aqp-btn {
  display: flex; align-items: center; gap: var(--space-md);
  width: 100%; padding: var(--space-md);
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--text-sm);
  cursor: pointer;
  transition: all 0.15s ease;
  text-align: left;
  margin-bottom: var(--space-sm);
}
.aqp-btn:hover { border-color: var(--accent); background: var(--accent-bg); }
.aqp-num { font-weight: 700; color: var(--accent); min-width: 24px; }
.aqp-text { flex: 1; }
.aqp-arrow { color: var(--text-tertiary); }

/* Pipeline checklist (Action tab first-run diagnostic) */
.pipeline-checklist { width: 100%; max-width: 400px; margin: var(--space-md) auto; text-align: left; }
.pipeline-progress-track { width: 100%; height: 4px; background: var(--border); border-radius: 2px; margin-bottom: var(--space-md); overflow: hidden; }
.pipeline-progress-fill { height: 100%; background: linear-gradient(90deg, var(--accent), var(--success, #10b981)); border-radius: 2px; transition: width 0.6s ease; }
.pipeline-steps { display: grid; gap: 6px; }
.pipeline-step { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 8px; font-size: 0.82rem; color: var(--text-tertiary); }
.pipeline-step-done { color: var(--success, #10b981); }
.pipeline-step-icon { width: 20px; text-align: center; flex-shrink: 0; }
.pipeline-step-label { flex: 1; }
.pipeline-step-cta { padding: 4px 12px; border: 1px solid var(--accent); border-radius: 6px; background: transparent; color: var(--accent); font-size: 0.72rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: all 0.15s; }
.pipeline-step-cta:hover { background: var(--accent); color: #fff; }
.pipeline-next-hint { font-size: 0.75rem; color: var(--text-secondary); margin-top: var(--space-sm); text-align: center; }
.pipeline-next-btn { margin-top: 4px; padding: 8px 20px; border: none; border-radius: 8px; background: var(--accent); color: #fff; font-size: 0.82rem; font-weight: 600; cursor: pointer; transition: opacity 0.15s; }
.pipeline-next-btn:hover { opacity: 0.88; }

.section-desc {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin: 0 0 var(--space-lg) 0;
  line-height: 1.5;
}

.explore-header {
  margin-bottom: var(--space-lg);
}
.explore-header h2 {
  font-size: 1.25rem;
  margin-bottom: var(--space-xs);
}

/* Section jump-link navigation ribbon */
.explore-section-nav {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  padding: 6px 0;
  margin-bottom: var(--space-md);
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--bg-body);
  border-bottom: 1px solid var(--border);
}
.esn-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  color: var(--text-secondary);
  text-decoration: none;
  background: var(--bg-card);
  border: 1px solid var(--border);
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;
}
.esn-link:hover, .esn-link:focus-visible {
  background: var(--accent-bg);
  color: var(--accent);
  border-color: var(--accent);
}
.esn-icon { font-size: 0.85rem; }
.esn-label { font-weight: 500; }

/* Action context */
.action-context-box {
  padding: var(--space-md);
  background: var(--accent-bg);
  border-left: 3px solid var(--accent);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-bottom: var(--space-lg);
  line-height: 1.5;
}
.action-context-box strong { color: var(--text-primary); }

/* ── Action context strips ─────────────────────────────────── */
.action-context-strip {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  font-size: var(--text-sm);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-sm);
  line-height: 1.4;
}
.action-context-strip--diag {
  background: var(--accent-bg);
  border-left: 3px solid var(--accent);
  color: var(--text-secondary);
}
.action-context-strip--lag {
  background: rgba(255, 177, 66, .10);
  border-left: 3px solid rgba(255, 177, 66, .5);
  color: #b87a00;
}
.action-context-strip--indexing {
  background: rgba(239, 68, 68, .08);
  border-left: 3px solid rgba(239, 68, 68, .4);
  color: var(--sev-critical, #ef4444);
}
.acs-label {
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  flex-shrink: 0;
}
.acs-text { flex: 1; color: inherit; }
.acs-link {
  margin-left: auto;
  font-size: var(--text-xs);
  color: var(--accent);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
}
.acs-link:hover { text-decoration: underline; }

/* ── Explore indexing coverage notice ───────────────────────── */
.explore-index-coverage-notice {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  background: rgba(239, 68, 68, .07);
  border-left: 3px solid rgba(239, 68, 68, .35);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin-bottom: var(--space-md);
  line-height: 1.4;
}
.explore-icn-text { flex: 1; }
.explore-icn-link {
  font-size: var(--text-xs);
  color: var(--accent);
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
.explore-icn-link:hover { text-decoration: underline; }

/* ── AI live signal banner ──────────────────────────────────── */
.ai-live-signal {
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  margin-bottom: var(--space-md);
  font-size: var(--text-sm);
  overflow: hidden;
}
.ai-live-signal--critical {
  border-color: rgba(239, 68, 68, .4);
  background: rgba(239, 68, 68, .06);
}
.ai-live-signal--warning {
  border-color: rgba(255, 177, 66, .4);
  background: rgba(255, 177, 66, .07);
}
.ai-live-signal-summary {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.ai-live-signal-summary::-webkit-details-marker { display: none; }
.ai-live-signal-icon { font-size: 0.85rem; flex-shrink: 0; }
.ai-live-signal-label {
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  flex-shrink: 0;
}
.ai-live-signal-headline {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ai-live-signal-body {
  padding: var(--space-sm) var(--space-md);
  border-top: 1px solid var(--border);
}
.ai-live-signal-body p { margin: 0 0 var(--space-xs); color: var(--text-secondary); }
.ai-live-signal-link {
  font-size: var(--text-xs);
  color: var(--accent);
  text-decoration: none;
  cursor: pointer;
}
.ai-live-signal-link:hover { text-decoration: underline; }

/* ── AI staleness note ──────────────────────────────────────── */
.ai-staleness-note {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: var(--space-sm);
  margin-bottom: var(--space-md);
}
.ai-staleness-text { flex: 1; }
.ai-staleness-link {
  color: var(--accent);
  background: none;
  border: none;
  cursor: pointer;
  font-size: var(--text-xs);
  padding: 0;
  white-space: nowrap;
}
.ai-staleness-link:hover { text-decoration: underline; }

/* Sparklines */
.sparkline-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--space-sm);
}
.spark-card {
  display: flex; align-items: center; gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.spark-card.spark-up { border-left: 3px solid var(--success); }
.spark-card.spark-down { border-left: 3px solid var(--sev-critical); }
.spark-card.spark-stable { border-left: 3px solid var(--text-tertiary); }
.spark-kw {
  font-size: 0.72rem;
  font-weight: 500;
  color: var(--text-primary);
  max-width: 90px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.spark-middle { flex: 1; min-width: 50px; }
.spark-svg { width: 100%; height: 24px; }
.spark-pos {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
}
.spark-dir { font-size: 0.65rem; }
.spark-up .spark-dir { color: var(--success); }
.spark-down .spark-dir { color: var(--sev-critical); }
.spark-stable .spark-dir { color: var(--text-tertiary); }

/* Backlink Sparkline */
.backlink-sparkline-container {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  min-width: 120px;
}
.backlink-sparkline-label {
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.backlink-sparkline {
  width: 100%;
  height: 32px;
  stroke: var(--accent);
  stroke-width: 2;
  fill: none;
}
.backlink-sparkline-stats {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.72rem;
}
.backlink-current-count {
  font-weight: 700;
  color: var(--text-primary);
}
.backlink-trend-indicator {
  font-weight: 600;
}
.backlink-trend-up { color: var(--success); }
.backlink-trend-down { color: var(--sev-critical); }
.backlink-trend-stable { color: var(--text-tertiary); }

/* Chart legend */
.chart-legend {
  display: flex; flex-wrap: wrap; gap: var(--space-md);
  margin-bottom: var(--space-md);
}
.legend-item {
  display: flex; align-items: center; gap: 4px;
  font-size: 0.72rem;
  color: var(--text-secondary);
}
.legend-dot {
  width: 8px; height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.count-badge {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 20px; height: 20px;
  padding: 0 6px;
  background: var(--bg-inset);
  border-radius: var(--radius-full);
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--text-secondary);
}

.badge-time {
  font-size: 0.72rem;
  font-weight: 500;
  color: var(--success);
}

/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* EXECUTIVE SUMMARY                                               */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
.exec-summary-section {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}
.exec-summary-section h3 {
  font-size: 1rem;
  font-weight: 700;
  margin: 0 0 var(--space-md) 0;
  color: var(--text-primary);
}
.exec-verdict {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.6;
  margin-bottom: var(--space-md);
  padding: var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  border-left: 3px solid var(--accent);
}
.exec-findings {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.exec-finding {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: 1.5;
}
.exec-finding-icon {
  flex-shrink: 0;
  font-size: 1rem;
  margin-top: 1px;
}
.exec-finding-detail {
  flex: 1;
}
.exec-finding-detail strong {
  color: var(--text-primary);
}

/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* CONTENT AUDIT                                                   */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
.content-audit-section {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}
.content-audit-section h3 {
  font-size: 1rem;
  font-weight: 700;
  margin: 0 0 var(--space-md) 0;
  color: var(--text-primary);
}
.ca-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--space-md);
}
.ca-card {
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-md);
  display: flex;
  align-items: center;
  gap: var(--space-md);
}
.ca-score {
  font-size: 1.5rem;
  font-weight: 800;
  min-width: 48px;
  text-align: center;
}
.ca-path {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  word-break: break-all;
}
.ca-cta {
  text-align: center;
  padding: var(--space-xl);
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}
.ca-cta button {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-lg);
  background: var(--accent);
  color: #fff;
  border: none;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  margin-top: var(--space-sm);
}
.ca-cta button:hover { opacity: 0.9; }

/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* LIFECYCLE FUNNEL                                                */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
.lifecycle-section {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}
.lifecycle-section h3 {
  font-size: 1rem;
  font-weight: 700;
  margin: 0 0 var(--space-md) 0;
  color: var(--text-primary);
}
.lifecycle-funnel {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.lf-row {
  display: flex;
  align-items: center;
  gap: var(--space-md);
}
.lf-label {
  min-width: 90px;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-secondary);
  text-align: right;
}
.lf-bar-track {
  flex: 1;
  height: 22px;
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.lf-bar-fill {
  height: 100%;
  border-radius: var(--radius-sm);
  transition: width 0.4s ease;
}
.lf-count {
  min-width: 32px;
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--text-primary);
  text-align: right;
}
.lf-kpis {
  display: flex;
  gap: var(--space-lg);
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
}
.lf-kpi {
  text-align: center;
}
.lf-kpi .lf-kpi-val {
  font-size: 1.25rem;
  font-weight: 800;
  color: var(--accent);
}
.lf-kpi .lf-kpi-label {
  font-size: 0.68rem;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
/* WINS & IMPACT ATTRIBUTION                                       */
/* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
.wins-section {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-lg);
  margin-bottom: var(--space-lg);
}
.badge-success {
  display: inline-block;
  background: var(--success);
  color: #fff;
  font-size: var(--text-xs);
  padding: 2px 10px;
  border-radius: var(--radius-full);
  font-weight: 700;
  vertical-align: middle;
  margin-left: var(--space-sm);
}
.impact-kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
}
.impact-kpi {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
}
.impact-kpi-value {
  font-size: 1.5rem;
  font-weight: 800;
  color: var(--accent);
}
.impact-kpi-label {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-top: 2px;
}
.wins-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}
.win-card {
  display: flex;
  align-items: flex-start;
  gap: var(--space-md);
  padding: var(--space-md);
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.06), rgba(16, 185, 129, 0.02));
  border: 1px solid rgba(16, 185, 129, 0.15);
  border-radius: var(--radius-md);
}
.win-card-fail {
  background: linear-gradient(135deg, rgba(245, 158, 11, 0.06), rgba(245, 158, 11, 0.02));
  border: 1px solid rgba(245, 158, 11, 0.15);
}
.win-icon {
  font-size: 1.2rem;
  flex-shrink: 0;
  margin-top: 2px;
}
.win-body {
  flex: 1;
  min-width: 0;
}
.win-narrative {
  font-size: var(--text-sm);
  color: var(--text-primary);
  line-height: 1.5;
}
.win-meta {
  display: flex;
  gap: var(--space-md);
  margin-top: 4px;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.win-category {
  text-transform: capitalize;
  background: var(--bg-inset);
  padding: 1px 8px;
  border-radius: var(--radius-full);
}
.impact-failures {
  margin-top: var(--space-md);
}
.impact-by-category {
  margin-top: var(--space-lg);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
}
.ibc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--space-md);
  margin-top: var(--space-sm);
}
.ibc-card {
  padding: var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
}
.ibc-category {
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: capitalize;
  color: var(--text-secondary);
}
.ibc-stats {
  display: flex;
  align-items: baseline;
  gap: var(--space-sm);
  margin-top: 4px;
}
.ibc-rate {
  font-size: 1.25rem;
  font-weight: 800;
}
.ibc-detail {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}
.ibc-metric {
  display: block;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: 2px;
}
.lf-effectiveness {
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  border-top: 1px solid var(--border);
}
.lf-win {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  padding: 4px 0;
  border-bottom: 1px solid var(--border);
}

/* ── SERP PREVIEW ── */
.apc-serp-preview {
  margin-top: var(--space-md);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
}
.apc-serp-label {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: var(--space-sm);
}
.apc-serp-result {
  font-family: Arial, sans-serif;
}
.apc-serp-breadcrumb {
  font-size: 12px;
  color: #202124;
  line-height: 1.3;
}
.apc-serp-title {
  font-size: 18px;
  color: #1a0dab;
  line-height: 1.2;
  margin: 2px 0;
  text-decoration: none;
  cursor: pointer;
}
.apc-serp-title:hover { text-decoration: underline; }
.apc-serp-desc {
  font-size: 13px;
  color: #4d5156;
  line-height: 1.4;
}
.apc-serp-missing {
  font-weight: 700;
  color: #202124;
}
.apc-serp-note {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: var(--space-xs);
  font-style: italic;
}

/* ── CTR BENCHMARK ── */
.apc-ctr-bench {
  margin-top: var(--space-md);
  padding: var(--space-md);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.apc-bench-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-sm);
}
.apc-bench-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
}
.apc-bench-impact {
  font-size: var(--text-xs);
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
}
.apc-bench-bar-track {
  height: 8px;
  background: var(--border);
  border-radius: 4px;
  position: relative;
  overflow: hidden;
  margin: var(--space-xs) 0;
}
.apc-bench-bar-expected {
  position: absolute;
  top: 0; left: 0; bottom: 0;
  background: var(--text-tertiary);
  opacity: 0.35;
  border-radius: 4px;
}
.apc-bench-bar-actual {
  position: absolute;
  top: 0; left: 0; bottom: 0;
  background: var(--accent);
  border-radius: 4px;
}
.apc-bench-legend {
  display: flex;
  gap: var(--space-md);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  margin-top: var(--space-xs);
}

/* ── INSIGHT EMPTY / PAGE COUNTER ── */
.apc-insight-empty {
  text-align: center;
  padding: var(--space-lg);
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}
.apc-page-counter {
  text-align: center;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  margin-top: var(--space-sm);
}

/* ── COMPLETION MODAL BUTTONS ── */
.completion-continue-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 24px;
  border-radius: var(--radius-md);
  font-weight: 600;
  font-size: var(--text-sm);
  cursor: pointer;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-primary);
  transition: background 0.15s, border-color 0.15s;
}
.completion-continue-btn:hover {
  background: var(--bg);
  border-color: var(--text-tertiary);
}
.completion-share-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 24px;
  border-radius: var(--radius-md);
  font-weight: 600;
  font-size: var(--text-sm);
  cursor: pointer;
  border: none;
  background: var(--accent);
  color: #fff;
  transition: opacity 0.15s;
}
.completion-share-btn:hover { opacity: 0.88; }

/* Copilot Empty State */

.cp-empty-state {
  border: 1px solid var(--border);
  background: linear-gradient(135deg, var(--bg-card), color-mix(in srgb, var(--accent, #2563eb) 4%, var(--bg-card)));
  border-radius: var(--radius-lg);
  padding: var(--space-lg);
}

.cp-empty-content {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.cp-empty-message {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--text-base);
  line-height: 1.5;
}

.cp-empty-steps {
  margin: 0;
  padding-left: 20px;
  list-style: decimal;
  color: var(--text-secondary);
  font-size: var(--text-sm);
  line-height: 1.6;
}

.cp-empty-steps li {
  margin: 6px 0;
}

.cp-empty-steps strong {
  color: var(--text-primary);
  font-weight: 600;
}

.cp-empty-hint {
  margin: 12px 0 0;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--accent, #2563eb) 8%, var(--bg-inset));
  border-left: 3px solid var(--accent);
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-style: italic;
}

/* ADOPTION LOOP VIEW */

.view-loop { display: none; }
.view-loop.active { display: block; }

.adoption-loop-shell {
  max-width: 1120px;
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.al-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-lg);
  padding-bottom: var(--space-lg);
  border-bottom: 1px solid var(--border);
}
.al-eyebrow {
  margin: 0 0 4px;
  color: var(--accent);
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.al-header h2 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-2xl);
  line-height: 1.1;
}
.al-subtitle {
  margin: 6px 0 0;
  color: var(--text-secondary);
  font-size: var(--text-sm);
}
.al-focus-chip {
  margin: 10px 0 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: var(--radius-full);
  border: 1px solid color-mix(in srgb, var(--accent, #2563eb) 35%, var(--border));
  background: color-mix(in srgb, var(--accent, #2563eb) 10%, var(--bg-card));
  color: var(--text-primary);
  font-size: var(--text-xs);
  font-weight: 700;
}
.al-status-pill {
  flex: 0 0 auto;
  min-width: 168px;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.al-status-pill span,
.al-metric-label {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.al-status-pill strong {
  color: var(--text-primary);
  font-size: var(--text-base);
}
.al-metric-strip,
.al-outcome-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--space-sm);
}
.al-metric {
  min-width: 0;
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.al-metric--highlight {
  border-color: var(--success, #16a34a);
  background: color-mix(in srgb, var(--success, #16a34a) 10%, var(--bg-card));
}
.al-metric--attention {
  border-color: var(--warning, #d97706);
  background: color-mix(in srgb, var(--warning, #d97706) 10%, var(--bg-card));
}
.al-metric-value {
  color: var(--text-primary);
  font-size: var(--text-2xl);
  font-weight: 800;
  line-height: 1;
}
.al-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) minmax(280px, 0.8fr);
  gap: var(--space-lg);
  align-items: start;
}
.al-side-stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.al-panel {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  padding: var(--space-lg);
}
.al-panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-md);
  margin-bottom: var(--space-md);
}
.al-panel-head h3 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-base);
  font-weight: 700;
}
.al-panel-head span {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}
.al-telemetry-layout {
  display: grid;
  grid-template-columns: minmax(280px, 0.8fr) minmax(0, 1.2fr);
  gap: var(--space-md);
}
.al-panel--telemetry,
.al-panel--event-flow {
  min-width: 0;
}
.al-telemetry-score {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  margin-bottom: var(--space-md);
}
.al-telemetry-score strong {
  color: var(--text-primary);
  font-size: var(--text-2xl);
  line-height: 1;
}
.al-telemetry-score span {
  color: var(--text-secondary);
  font-size: var(--text-sm);
  font-weight: 700;
}
.al-telemetry-score--ready { border-color: color-mix(in srgb, var(--success, #16a34a) 45%, var(--border)); background: color-mix(in srgb, var(--success, #16a34a) 10%, var(--bg-card)); }
.al-telemetry-score--attention { border-color: color-mix(in srgb, var(--warning, #d97706) 45%, var(--border)); background: color-mix(in srgb, var(--warning, #d97706) 10%, var(--bg-card)); }
.al-telemetry-score--low { border-color: color-mix(in srgb, var(--critical, #b91c1c) 38%, var(--border)); background: color-mix(in srgb, var(--critical, #b91c1c) 8%, var(--bg-card)); }
.al-telemetry-kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-sm);
}
.al-telemetry-kpis .al-metric { padding: var(--space-sm); }
.al-telemetry-kpis .al-metric-value { font-size: var(--text-lg); }
.al-telemetry-caveats {
  margin: var(--space-md) 0 0;
  padding-left: 18px;
  color: var(--text-secondary);
  font-size: var(--text-xs);
}
.al-flow-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
.al-flow-step {
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.al-flow-step--observed {
  border-color: color-mix(in srgb, var(--success, #16a34a) 42%, var(--border));
  background: color-mix(in srgb, var(--success, #16a34a) 8%, var(--bg-inset));
}
.al-flow-node {
  align-self: flex-start;
  padding: 2px 7px;
  border-radius: var(--radius-full);
  background: var(--bg-card);
  color: var(--text-tertiary);
  border: 1px solid var(--border);
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.al-flow-step--observed .al-flow-node {
  color: var(--success, #16a34a);
  border-color: color-mix(in srgb, var(--success, #16a34a) 42%, var(--border));
}
.al-flow-step strong {
  color: var(--text-primary);
  font-size: var(--text-sm);
}
.al-flow-step span,
.al-flow-step em {
  color: var(--text-secondary);
  font-size: var(--text-xs);
  font-style: normal;
}
.al-source-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: var(--space-md);
}
.al-source-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--text-xs);
}
.al-source-chip strong { color: var(--text-primary); }
.al-source-chip--empty { border-style: dashed; }
.al-timeline {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}
.al-step {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr);
  gap: var(--space-md);
}
.al-step-index {
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-full);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  background: var(--bg-inset);
  font-size: var(--text-sm);
  font-weight: 800;
}
.al-step--ready .al-step-index,
.al-step--active .al-step-index {
  border-color: var(--success, #16a34a);
  color: var(--success, #16a34a);
  background: color-mix(in srgb, var(--success, #16a34a) 10%, var(--bg-card));
}
.al-step-body {
  min-width: 0;
  padding-bottom: var(--space-md);
  border-bottom: 1px solid var(--border-subtle, var(--border));
}
.al-step:last-child .al-step-body { border-bottom: 0; padding-bottom: 0; }
.al-step-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: 4px;
}
.al-step-head h3 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 700;
}
.al-step-head span {
  flex: 0 0 auto;
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 700;
}
.al-step-body p {
  margin: 0 0 var(--space-sm);
  color: var(--text-secondary);
  font-size: var(--text-sm);
}
.al-inline-stats,
.al-chip-row,
.al-control-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.al-inline-stats span,
.al-chip,
.al-control-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  background: var(--bg-inset);
  font-size: var(--text-xs);
  font-weight: 600;
}
.al-control-chip {
  cursor: pointer;
  justify-content: space-between;
  min-height: 34px;
  padding: 6px 10px;
  text-align: left;
}
.al-control-chip-label {
  color: var(--text-primary);
  font-size: var(--text-xs);
  font-weight: 700;
}
.al-control-chip-meta {
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 600;
}
.al-control-chip--wired {
  border-color: color-mix(in srgb, var(--accent, #2563eb) 42%, var(--border));
  color: var(--text-primary);
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent, #2563eb) 10%, var(--bg-inset)), var(--bg-card));
  box-shadow: 0 1px 0 color-mix(in srgb, var(--accent, #2563eb) 24%, transparent);
  transition: transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease;
}
.al-control-chip--wired:hover {
  transform: translateY(-1px);
  border-color: color-mix(in srgb, var(--accent, #2563eb) 60%, var(--border));
  box-shadow: 0 8px 18px color-mix(in srgb, var(--accent, #2563eb) 22%, transparent);
}
.al-control-chip--disabled {
  opacity: 0.75;
  cursor: not-allowed;
}
.al-chip strong {
  color: var(--text-tertiary);
  font-weight: 800;
}
.al-chip--ready {
  border-color: color-mix(in srgb, var(--success, #16a34a) 42%, var(--border));
}
.al-chip--ready strong { color: var(--success, #16a34a); }
.al-funnel {
  display: grid;
  grid-template-columns: repeat(5, minmax(58px, 1fr));
  gap: 6px;
}
.al-funnel span {
  min-width: 0;
  padding: 8px 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  text-align: center;
}
.al-funnel strong {
  display: block;
  color: var(--text-primary);
  font-size: var(--text-base);
}
.al-next-move {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.al-next-move span {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.al-next-move strong {
  color: var(--text-primary);
  font-size: var(--text-lg);
  line-height: 1.2;
}
.al-win-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.al-win-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  color: var(--text-secondary);
  font-size: var(--text-sm);
}
.al-win-list strong { color: var(--success, #16a34a); }
.al-empty-text {
  margin: 0;
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}
.al-panel--outcomes { margin-bottom: var(--space-xl); }

@media (max-width: 920px) {
  .al-header { flex-direction: column; align-items: stretch; }
  .al-status-pill { width: 100%; }
  .al-layout { grid-template-columns: 1fr; }
  .al-telemetry-layout { grid-template-columns: 1fr; }
  .al-flow-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .al-metric-strip,
  .al-outcome-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .adoption-loop-shell { gap: var(--space-md); }
  .al-header h2 { font-size: var(--text-xl); }
  .al-metric-strip,
  .al-outcome-strip,
  .al-funnel,
  .al-flow-list,
  .al-telemetry-kpis { grid-template-columns: 1fr; }
  .al-panel { padding: var(--space-md); }
  .al-step { grid-template-columns: 28px minmax(0, 1fr); gap: var(--space-sm); }
  .al-step-index { width: 28px; height: 28px; font-size: var(--text-xs); }
  .al-step-head { align-items: flex-start; flex-direction: column; }
}

/* COPILOT VIEW */

.view-copilot { display: none; }
.view-copilot.active { display: block; }

.copilot-shell {
  max-width: 1120px;
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.cp-header {
  border: 1px solid color-mix(in srgb, var(--accent, #2563eb) 30%, var(--border));
  background:
    radial-gradient(1100px 280px at 0% 0%, color-mix(in srgb, var(--accent, #2563eb) 12%, transparent), transparent),
    linear-gradient(135deg, var(--bg-card), color-mix(in srgb, var(--accent, #2563eb) 6%, var(--bg-card)));
  border-radius: var(--radius-xl);
  padding: var(--space-lg);
}

.cp-eyebrow {
  margin: 0 0 6px;
  color: var(--accent);
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.cp-header h2 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-2xl);
  line-height: 1.08;
}

.cp-subtitle {
  margin: 8px 0 0;
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.cp-ribbon {
  margin: 12px 0 0;
  display: inline-flex;
  padding: 6px 10px;
  border-radius: var(--radius-full);
  border: 1px solid color-mix(in srgb, var(--accent, #2563eb) 35%, var(--border));
  background: color-mix(in srgb, var(--accent, #2563eb) 10%, var(--bg-card));
  color: var(--text-primary);
  font-size: var(--text-xs);
  font-weight: 700;
}

.cp-panel {
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  background: var(--bg-card);
  padding: var(--space-lg);
}

.cp-panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
}

.cp-panel-head h3 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-base);
  font-weight: 700;
}

.cp-panel-sub {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}

.cp-anxiety-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.cp-anxiety-item {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-anxiety-q {
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cp-anxiety-signal {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.cp-anxiety-unit {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}

.cp-badge {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-full);
  font-size: var(--text-xs);
  font-weight: 700;
  border: 1px solid transparent;
}

.cp-badge--good {
  color: var(--success, #16a34a);
  border-color: color-mix(in srgb, var(--success, #16a34a) 45%, var(--border));
  background: color-mix(in srgb, var(--success, #16a34a) 12%, var(--bg-inset));
}

.cp-badge--warn {
  color: var(--warning, #d97706);
  border-color: color-mix(in srgb, var(--warning, #d97706) 45%, var(--border));
  background: color-mix(in srgb, var(--warning, #d97706) 12%, var(--bg-inset));
}

.cp-badge--low {
  color: var(--critical, #b91c1c);
  border-color: color-mix(in srgb, var(--critical, #b91c1c) 40%, var(--border));
  background: color-mix(in srgb, var(--critical, #b91c1c) 10%, var(--bg-inset));
}

.cp-trend { font-size: var(--text-sm); font-weight: 800; }
.cp-trend--up { color: var(--success, #16a34a); }
.cp-trend--down { color: var(--critical, #b91c1c); }
.cp-trend--flat { color: var(--text-tertiary); }

.cp-two-col {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.75fr);
  gap: var(--space-md);
}

.cp-journey-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-journey-col-header {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.cp-journey-row {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 10px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 10px;
  align-items: center;
  background: var(--bg-inset);
}

.cp-journey-row--active {
  border-color: color-mix(in srgb, var(--accent, #2563eb) 52%, var(--border));
  background: color-mix(in srgb, var(--accent, #2563eb) 10%, var(--bg-inset));
}

.cp-journey-row--past { opacity: 0.92; }

.cp-journey-stage {
  display: flex;
  align-items: center;
  gap: 8px;
}

.cp-stage-index {
  width: 24px;
  height: 24px;
  border-radius: var(--radius-full);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
}

.cp-stage-name {
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cp-journey-arrow {
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}

.cp-journey-desc {
  grid-column: 1 / -1;
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.cp-stage-context {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-bottom: var(--space-sm);
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.cp-context-dot { color: var(--accent); }

.cp-control-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.cp-control-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  padding: 10px;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cp-control-card--wired {
  cursor: pointer;
  border-color: color-mix(in srgb, var(--accent, #2563eb) 42%, var(--border));
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent, #2563eb) 10%, var(--bg-inset)), var(--bg-card));
  transition: transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease;
}

.cp-control-card--wired:hover {
  transform: translateY(-1px);
  border-color: color-mix(in srgb, var(--accent, #2563eb) 65%, var(--border));
  box-shadow: 0 8px 18px color-mix(in srgb, var(--accent, #2563eb) 22%, transparent);
}

.cp-control-card--disabled {
  opacity: 0.72;
  border-style: dashed;
}

.cp-control-label {
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 700;
}

.cp-control-context {
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.cp-proof-narrative,
.cp-momentum-line {
  margin: 0 0 var(--space-sm);
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.cp-proof-list,
.cp-wins-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-proof-item {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 10px;
  background: var(--bg-inset);
}

.cp-proof-transition {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.cp-proof-state {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  border: 1px solid var(--border);
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--text-primary);
}

.cp-proof-state--to {
  border-color: color-mix(in srgb, var(--success, #16a34a) 45%, var(--border));
  background: color-mix(in srgb, var(--success, #16a34a) 12%, var(--bg-inset));
}

.cp-proof-arrow { color: var(--text-tertiary); }

.cp-proof-detail {
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.cp-proof-detail strong { color: var(--text-primary); }

.cp-wins-title {
  margin: var(--space-sm) 0 6px;
  color: var(--text-primary);
  font-size: var(--text-sm);
}

.cp-gauge-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.cp-gauge {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  padding: 10px;
}

.cp-gauge-icon {
  color: var(--accent);
  font-size: var(--text-lg);
  margin-bottom: 6px;
}

.cp-gauge-bar-wrap {
  height: 8px;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--text-tertiary) 20%, transparent);
  overflow: hidden;
}

.cp-gauge-bar {
  height: 100%;
  border-radius: var(--radius-full);
  transition: width 0.45s ease;
}

.cp-gauge-bar.cp-badge--good { background: var(--success, #16a34a); }
.cp-gauge-bar.cp-badge--warn { background: var(--warning, #d97706); }
.cp-gauge-bar.cp-badge--low { background: var(--critical, #b91c1c); }

.cp-gauge-meta {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cp-gauge-label {
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 700;
}

.cp-gauge-score {
  font-size: var(--text-xs);
  font-weight: 800;
}

.cp-gauge-desc {
  margin: 6px 0 0;
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.cp-empty {
  margin: 0;
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}

@media (max-width: 920px) {
  .cp-two-col,
  .cp-gauge-row,
  .cp-control-grid,
  .cp-anxiety-list { grid-template-columns: 1fr; }
}

@media (prefers-reduced-motion: reduce) {
  .al-control-chip--wired,
  .cp-control-card--wired,
  .cp-gauge-bar { transition: none; }
}

/* ══════════════════════════════════════════════════════════════════ */
/* OUTCOME DASHBOARD (Impact view)                                    */
/* ══════════════════════════════════════════════════════════════════ */

.view-impact { display: none; }
.view-impact.active { display: block; }

.oid-container {
  max-width: 860px;
  margin: 0 auto;
  padding: var(--space-xl) var(--space-md);
}
.oid-header { margin-bottom: var(--space-lg); }
.oid-title {
  font-size: var(--text-xl);
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: var(--space-xs);
}
.oid-subtitle {
  font-size: var(--text-sm);
  color: var(--text-secondary);
}

/* KPI strip */
.oid-kpi-strip {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-md);
  margin-bottom: var(--space-xl);
}
.oid-kpi {
  flex: 1 1 120px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md) var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.oid-kpi--highlight { border-color: var(--accent); background: var(--accent-bg); }
.oid-kpi-value {
  font-size: var(--text-2xl);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1;
}
.oid-kpi--highlight .oid-kpi-value { color: var(--accent); }
.oid-kpi-label {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

/* Table */
.oid-table-wrap { margin-bottom: var(--space-lg); overflow-x: auto; }
.oid-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
}
.oid-th {
  text-align: left;
  padding: var(--space-xs) var(--space-sm);
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.oid-row td {
  padding: var(--space-sm);
  border-bottom: 1px solid var(--border-subtle, var(--border));
  vertical-align: middle;
}
.oid-type { color: var(--text-primary); font-weight: 500; }
.oid-count { color: var(--text-secondary); text-align: right; }
.oid-rate { font-weight: 600; text-align: right; white-space: nowrap; }
.oid-rate--improved { color: var(--sev-low, #22c55e); }
.oid-pending { color: var(--text-tertiary); text-align: right; }
.oid-bar-cell { min-width: 120px; }

/* Outcome bar */
.oib-bar {
  display: flex;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: var(--bg-subtle, var(--border));
}
.oib-improved { background: var(--sev-low, #22c55e); }
.oib-flat     { background: var(--text-tertiary); }
.oib-declined { background: var(--sev-critical, #ef4444); }
.oib-pending  { background: var(--border); }

/* Legend */
.oid-legend {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  flex-wrap: wrap;
  font-size: var(--text-xs);
  color: var(--text-secondary);
  margin-bottom: var(--space-sm);
}
.oid-legend-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.oid-legend-dot--improved { background: var(--sev-low, #22c55e); }
.oid-legend-dot--flat     { background: var(--text-tertiary); }
.oid-legend-dot--declined { background: var(--sev-critical, #ef4444); }
.oid-legend-dot--pending  { background: var(--border); }

/* Empty state */
.oid-empty {
  text-align: center;
  padding: var(--space-2xl) var(--space-lg);
  color: var(--text-secondary);
}
.oid-empty-icon { font-size: 2.5rem; margin-bottom: var(--space-md); opacity: 0.4; }
.oid-empty-title {
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: var(--space-sm);
}
.oid-empty-desc { font-size: var(--text-sm); max-width: 420px; margin: 0 auto; }

/* Footer note */
.oid-footer { margin-top: var(--space-lg); }
.oid-note {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  line-height: var(--leading-relaxed);
}

/* ══════════════════════════════════════════════════════════════════ */
/* FACTOR CARDS & DRILLDOWN INTERACTIVE UI                            */
/* ══════════════════════════════════════════════════════════════════ */

/* Grid container for factor cards */
.cp-factors-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
}

/* Interactive factor cards in Surface Reminder */
.cp-factor-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  padding: var(--space-md);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-sm);
  transition: all 0.2s ease;
  cursor: pointer;
  position: relative;
  text-align: center;
}

.cp-factor-card h4 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cp-score-display {
  display: flex;
  align-items: baseline;
  gap: 2px;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.cp-score-earned {
  font-size: var(--text-lg);
  font-weight: 700;
  color: var(--accent);
}

.cp-score-sep {
  opacity: 0.5;
}

.cp-score-max {
  font-size: var(--text-sm);
  opacity: 0.7;
}

.cp-score-label {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  line-height: 1.3;
}

.cp-factor-card:hover {
  background: var(--bg-card-hover, color-mix(in srgb, var(--accent, #2563eb) 8%, var(--bg-card)));
  border-color: var(--accent-muted, color-mix(in srgb, var(--accent, #2563eb) 42%, var(--border)));
  transform: translateY(-2px);
  box-shadow: 0 8px 16px color-mix(in srgb, var(--accent, #2563eb) 16%, transparent);
}

.cp-factor-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.cp-factor-card:active {
  transform: translateY(-1px);
}

.cp-factor-card--active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-card));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 50%, transparent);
}

/* Data Health Scoring Component Styles */

.cp-factors-grid--three-col {
  grid-template-columns: repeat(3, 1fr);
}

.cp-data-health-button {
  position: relative;
}

.cp-data-health-button:hover {
  background: var(--bg-card-hover, color-mix(in srgb, #3b82f6 8%, var(--bg-card)));
  border-color: #3b82f6;
}

.cp-data-health-container {
  margin-top: var(--space-lg);
  padding: var(--space-lg);
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  animation: slideDown 0.3s ease;
}

.cp-data-health-container[hidden] {
  display: none;
}

.cp-data-health-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

/* Portfolio Score Header */
.cp-dh-header {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--space-lg);
  align-items: start;
}

.cp-dh-score-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-dh-score-large {
  font-size: 48px;
  font-weight: 800;
  color: var(--accent);
  line-height: 1;
}

.cp-dh-score-bar {
  display: block;
  height: 8px;
  background: var(--border);
  border-radius: 4px;
  overflow: hidden;
  width: 100%;
}

.cp-dh-score-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #10b981, #059669);
  transition: width 0.3s ease;
}

.cp-dh-score-bar[aria-valuenow="< 30"] .cp-dh-score-bar-fill {
  background: linear-gradient(90deg, #ef4444, #dc2626);
}

.cp-dh-score-bar[aria-valuenow="< 60"] .cp-dh-score-bar-fill {
  background: linear-gradient(90deg, #f59e0b, #d97706);
}

.cp-dh-status-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-secondary);
}

.cp-dh-status-label[data-status="healthy"] {
  color: #059669;
}

.cp-dh-status-label[data-status="mixed"] {
  color: #b45309;
}

.cp-dh-status-label[data-status="low"] {
  color: #991b1b;
}

/* Primary Constraint Chip */
.cp-dh-constraint-chip {
  padding: var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-self: start;
}

.cp-dh-constraint-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  color: var(--text-primary);
  font-size: var(--text-sm);
}

.cp-dh-constraint-name {
  text-transform: capitalize;
}

.cp-dh-constraint-weight {
  font-size: var(--text-xs);
  color: var(--text-secondary);
  font-weight: 400;
}

.cp-dh-constraint-reason {
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

/* Portfolio Balance Assessment */
.cp-dh-balance {
  padding: var(--space-md);
  background: color-mix(in srgb, var(--accent) 5%, transparent);
  border-radius: var(--radius-sm);
  border-left: 3px solid var(--accent);
}

.cp-dh-balance-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--text-primary);
  line-height: var(--leading-normal);
}

/* Source Provenance */
.cp-dh-source-provenance {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--accent) 4%, var(--bg-card));
}

.cp-dh-source-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-md);
}

.cp-dh-source-label {
  font-size: var(--text-xs);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-secondary);
  font-weight: 700;
}

.cp-dh-source-title {
  margin: 2px 0 0;
  font-size: var(--text-base);
  color: var(--text-primary);
}

.cp-dh-source-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: var(--text-xs);
  white-space: nowrap;
}

.cp-dh-source-copy {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--text-primary);
  line-height: var(--leading-normal);
}

.cp-dh-source-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.cp-dh-source-metric {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.cp-dh-source-confidence {
  font-style: normal;
  text-transform: lowercase;
  color: var(--text-tertiary);
}

.cp-dh-source-line {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
  font-family: var(--font-mono);
}

.cp-dh-now-card {
  padding: var(--space-md);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: linear-gradient(160deg, color-mix(in srgb, var(--accent) 12%, var(--bg-card)), var(--bg-card));
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-dh-now-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.cp-dh-now-kicker {
  margin: 0;
  font-size: var(--text-xs);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-secondary);
  font-weight: 700;
}

.cp-dh-now-title {
  margin: 0;
  font-size: var(--text-lg);
  color: var(--text-primary);
}

.cp-dh-now-copy {
  margin: 0;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--text-secondary);
}

.cp-dh-now-button {
  align-self: start;
  border: 1px solid var(--accent);
  background: var(--accent);
  color: #fff;
  border-radius: var(--radius-sm);
  padding: 8px 14px;
  font-size: var(--text-xs);
  font-weight: 700;
  cursor: pointer;
}

.cp-dh-impact-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-sm);
}

.cp-dh-impact-card {
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cp-dh-impact-label {
  font-size: var(--text-xs);
  color: var(--text-secondary);
}

.cp-dh-impact-value {
  font-size: var(--text-lg);
  color: var(--text-primary);
  font-weight: 700;
}

.cp-dh-impact-confidence,
.cp-dh-confidence-mini,
.cp-dh-confidence-pill {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  padding: 2px 8px;
  font-size: 11px;
  text-transform: lowercase;
  color: var(--text-secondary);
  background: var(--bg-inset);
}

.cp-dh-bucket-count {
  margin: 2px 0 0;
  font-size: var(--text-xs);
  color: var(--text-secondary);
}

.cp-dh-inline-status-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cp-dh-inline-status-copy {
  font-size: var(--text-xs);
  color: var(--text-secondary);
}

.cp-dh-inline-kpis {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cp-dh-inline-kpi {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 8px;
  border-radius: var(--radius-full);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.cp-dh-inline-kpi em {
  font-style: normal;
  color: var(--text-tertiary);
}

.cp-dh-inline-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

.cp-dh-inline-risk {
  margin: 0;
  font-size: var(--text-xs);
  color: #92400e;
  background: #ffedd5;
  border: 1px solid #fdba74;
  border-radius: var(--radius-sm);
  padding: 6px 8px;
}

.cp-dh-source-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-sm);
}

.cp-dh-source-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: var(--space-sm);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.cp-dh-source-card-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cp-dh-source-card-head h5 {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--text-primary);
}

.cp-dh-source-card-role {
  font-size: var(--text-xs);
  color: var(--text-secondary);
}

.cp-dh-source-card-body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.cp-dh-source-card-column {
  min-width: 0;
}

.cp-dh-source-card-kicker,
.cp-dh-source-actions-title {
  display: block;
  margin-bottom: 4px;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-secondary);
}

.cp-dh-source-card ul,
.cp-dh-source-agenda {
  margin: 0;
  padding-left: 18px;
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.cp-dh-source-card-improve {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--text-primary);
}

.cp-dh-source-actions {
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  border: 1px solid var(--border);
}

@media (max-width: 920px) {
  .cp-dh-source-head {
    flex-direction: column;
  }

  .cp-dh-impact-strip {
    grid-template-columns: 1fr;
  }

  .cp-dh-source-grid {
    grid-template-columns: 1fr;
  }

  .cp-dh-source-card-body {
    grid-template-columns: 1fr;
  }
}

/* Bucket Summary List */
.cp-dh-bucket-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-dh-bucket-row {
  display: grid;
  grid-template-columns: 1fr auto auto auto auto;
  align-items: center;
  gap: var(--space-md);
  padding: var(--space-md);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: all 0.2s ease;
}

.cp-dh-bucket-row:hover {
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-card));
  border-color: var(--accent-muted);
}

.cp-dh-bucket-row[aria-expanded="true"] {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 50%, transparent);
}

.cp-dh-bucket-row--expanded {
  gap: var(--space-sm);
}

.cp-dh-bucket-header {
  display: contents;
}

.cp-dh-row-detail {
  grid-column: 1 / -1;
}

.cp-dh-row-detail[hidden] {
  display: none;
}

.cp-dh-inline-detail {
  border-top: 1px solid var(--border);
  margin-top: 2px;
  padding-top: var(--space-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-dh-inline-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.cp-dh-inline-weight {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--text-secondary);
  font-weight: 600;
}

.cp-dh-inline-subtitle {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

.cp-dh-inline-section {
  padding: var(--space-sm);
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.cp-dh-inline-summary {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cp-dh-inline-kpis--compact .cp-dh-inline-kpi {
  padding: 4px 8px;
  font-size: 11px;
}

.cp-dh-expand-btn {
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.cp-dh-expand-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.cp-dh-inline-details {
  margin-top: var(--space-sm);
  padding-top: var(--space-sm);
  border-top: 1px dashed var(--border);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-dh-inline-details[hidden] {
  display: none;
}

.cp-dh-inline-dimensions {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: var(--space-sm);
  background: var(--bg-card);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-dh-inline-status {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cp-dh-inline-section--volume .cp-dh-volume-note {
  margin: 0;
}

.cp-dh-bucket-name {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
  text-transform: capitalize;
  justify-self: start;
}

/* Quality Ring (Circular Progress) */
.cp-dh-bucket-quality {
  justify-self: center;
}

.cp-dh-quality-ring {
  display: inline-block;
  width: 56px;
  height: 56px;
  position: relative;
}

.cp-dh-quality-ring svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.cp-dh-ring-bg {
  fill: none;
  stroke: var(--border);
  stroke-width: 2;
}

.cp-dh-ring-fill {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-linecap: round;
  transition: stroke-dasharray 0.3s ease;
}

.cp-dh-ring-text {
  font-size: 18px;
  font-weight: 700;
  fill: var(--accent);
  transform: rotate(90deg) translate(0, 0);
}

/* State Pill */
.cp-dh-bucket-state {
  justify-self: center;
}

.cp-dh-state-pill {
  display: inline-block;
  padding: 4px 12px;
  border-radius: var(--radius-full);
  font-size: var(--text-xs);
  font-weight: 600;
  text-transform: capitalize;
  background: var(--bg-inset);
  color: var(--text-secondary);
}

.cp-dh-state-active {
  background: #dcfce7;
  color: #166534;
}

.cp-dh-state-building {
  background: #fed7aa;
  color: #92400e;
}

.cp-dh-state-inactive {
  background: var(--bg-inset);
  color: var(--text-tertiary);
}

/* Volume Pips */
.cp-dh-bucket-volume {
  justify-self: center;
}

.cp-dh-volume-pips {
  display: flex;
  gap: 4px;
  justify-self: center;
}

.cp-dh-pip {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--border);
}

.cp-dh-pip--filled {
  background: var(--accent);
}

/* Expand Trigger */
.cp-dh-expand-trigger {
  justify-self: end;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 16px;
  transition: transform 0.2s ease;
}

.cp-dh-bucket-row[aria-expanded="true"] .cp-dh-expand-trigger {
  transform: rotate(90deg);
}

/* Nudge Card */
.cp-dh-nudge-card {
  padding: var(--space-lg);
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 10%, var(--bg-card)), var(--bg-card));
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-dh-nudge-title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--text-primary);
}

.cp-dh-nudge-copy {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  line-height: var(--leading-normal);
}

.cp-dh-nudge-button {
  align-self: start;
  padding: 8px 16px;
  background: var(--accent);
  color: white;
  border: none;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.cp-dh-nudge-button:hover {
  filter: brightness(1.1);
  transform: translateY(-1px);
}

/* Detail Panel */
.cp-dh-detail-panel {
  margin-top: var(--space-lg);
  padding: var(--space-lg);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  animation: slideDown 0.3s ease;
}

.cp-dh-detail-panel[hidden] {
  display: none;
}

.cp-dh-detail-content {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.cp-dh-detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
  border-bottom: 1px solid var(--border);
  padding-bottom: var(--space-md);
}

.cp-dh-detail-title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 700;
  color: var(--text-primary);
}

.cp-dh-detail-close {
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 20px;
  transition: color 0.2s ease;
}

.cp-dh-detail-close:hover {
  color: var(--text-primary);
}

/* Dimensions */
.cp-dh-dimensions {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.cp-dh-dimensions-title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.cp-dh-dimension-row {
  display: grid;
  grid-template-columns: 120px 1fr 60px;
  align-items: center;
  gap: var(--space-md);
}

.cp-dh-dimension-label {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-secondary);
}

.cp-dh-dimension-bar {
  height: 6px;
  background: var(--bg-inset);
  border-radius: 3px;
  overflow: hidden;
}

.cp-dh-bar {
  height: 100%;
  border-radius: 3px;
  transition: width 0.3s ease;
}

.cp-dh-bar-good {
  background: #10b981;
}

.cp-dh-bar-mixed {
  background: #f59e0b;
}

.cp-dh-bar-low {
  background: #ef4444;
}

.cp-dh-dimension-score {
  text-align: right;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--text-tertiary);
}

/* Volume Section */
.cp-dh-volume-section {
  padding: var(--space-md);
  background: var(--bg-inset);
  border-radius: var(--radius-sm);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-dh-volume-title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.cp-dh-volume-pips-large {
  display: flex;
  gap: 6px;
}

.cp-dh-volume-pips-large .cp-dh-pip {
  width: 8px;
  height: 8px;
}

.cp-dh-volume-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

/* Detail Nudge */
.cp-dh-detail-nudge {
  padding: var(--space-md);
  background: color-mix(in srgb, var(--accent) 5%, transparent);
  border-left: 3px solid var(--accent);
  border-radius: var(--radius-sm);
}

.cp-dh-detail-nudge-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--text-primary);
  line-height: var(--leading-normal);
}

/* Detail Action Button */
.cp-dh-detail-action {
  padding: 10px 20px;
  background: var(--accent);
  color: white;
  border: none;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  align-self: start;
}

.cp-dh-detail-action:hover {
  filter: brightness(1.1);
  transform: translateY(-2px);
  box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) 40%, transparent);
}

@media (max-width: 768px) {
  .cp-factors-grid--three-col {
    grid-template-columns: 1fr 1fr;
  }

  .cp-dh-header {
    grid-template-columns: 1fr;
  }

  .cp-dh-bucket-row {
    grid-template-columns: 1fr auto;
    gap: var(--space-sm);
  }

  .cp-dh-expand-trigger {
    grid-column: 2;
    grid-row: 1;
  }
}

/* Surface hint text for discovery */
.cp-surface-hint {
  margin-top: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  border-left: 3px solid var(--accent);
  color: var(--text-secondary);
  font-size: var(--text-xs);
  line-height: 1.4;
}

.cp-surface-hint--interactive {
  color: var(--accent);
  font-weight: 500;
  animation: subtle-pulse 2s ease-in-out infinite;
}

@keyframes subtle-pulse {
  0%, 100% { opacity: 0.85; }
  50% { opacity: 1; }
}

/* Drilldown panel container */
.cp-drilldown-panel {
  display: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  margin-top: var(--space-sm);
  overflow: hidden;
  animation: slideDown 0.3s ease;
}

.cp-drilldown-panel.open {
  display: block;
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.cp-drilldown-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
  padding: var(--space-md) var(--space-lg);
  border-bottom: 1px solid var(--border);
  background: linear-gradient(135deg, var(--bg-inset), var(--bg-card));
}

.cp-drilldown-title {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 700;
}

.cp-drilldown-close {
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  border-radius: var(--radius-full);
  cursor: pointer;
  font-size: var(--text-xs);
  font-weight: 600;
  padding: 4px 10px;
  transition: all 0.2s ease;
}

.cp-drilldown-close:hover {
  border-color: var(--accent);
  color: var(--text-primary);
}

.cp-drilldown-content {
  padding: var(--space-md);
  display: block;
}

.cp-drilldown-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--space-sm);
}

.cp-drilldown-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  padding: var(--space-sm);
}

.cp-drilldown-card h4 {
  margin: 0 0 6px;
  color: var(--text-primary);
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.01em;
}

.cp-drilldown-card--summary,
.cp-drilldown-card--details,
.cp-drilldown-card--checklist {
  grid-column: 1 / -1;
}

.cp-drilldown-card--checklist {
  border-color: color-mix(in srgb, var(--accent) 24%, var(--border));
}

.cp-drilldown-notice {
  grid-column: 1 / -1;
  border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border));
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-inset));
  color: var(--text-secondary);
  font-size: var(--text-xs);
  line-height: 1.3;
  padding: 6px 10px;
}

.cp-factor-score {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-focus-lines {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cp-focus-line {
  margin: 0;
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr) auto;
  gap: 8px;
  align-items: baseline;
}

.cp-focus-key {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.cp-focus-value {
  color: var(--text-primary);
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1.35;
}

.cp-focus-value--empty {
  color: var(--text-tertiary);
  font-weight: 500;
}

.cp-focus-impact {
  color: var(--success, #10b981);
  font-size: var(--text-xs);
  font-weight: 700;
}

.cp-score-bar {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--border);
  overflow: hidden;
}

.cp-score-progress {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 70%, var(--success, #10b981)));
}

.cp-score-text {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.cp-score-text-sub {
  color: var(--text-tertiary);
  font-weight: 500;
}

.cp-drilldown-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.cp-drilldown-chip {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--text-xs);
  padding: 3px 8px;
}

.cp-drilldown-chip--priority {
  border-color: color-mix(in srgb, var(--warning, #d97706) 40%, var(--border));
  background: color-mix(in srgb, var(--warning, #d97706) 12%, var(--bg-card));
  color: var(--text-primary);
}

.cp-drilldown-details {
  display: block;
}

.cp-drilldown-details > summary {
  cursor: pointer;
  color: var(--text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
  list-style: none;
}

.cp-drilldown-details > summary::-webkit-details-marker {
  display: none;
}

.cp-drilldown-details > summary::before {
  content: '+';
  display: inline-block;
  margin-right: 6px;
  font-weight: 700;
}

.cp-drilldown-details[open] > summary::before {
  content: '−';
}

.cp-drilldown-details-body {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cp-drilldown-card .cp-opportunities-section,
.cp-drilldown-card .cp-timeline-section,
.cp-drilldown-card .cp-presence-checklist {
  gap: var(--space-sm);
}

@media (max-width: 900px) {
  .cp-drilldown-layout {
    grid-template-columns: 1fr;
  }

  .cp-drilldown-card--summary,
  .cp-drilldown-card--details,
  .cp-drilldown-card--checklist {
    grid-column: auto;
  }

  .cp-focus-line {
    grid-template-columns: 64px minmax(0, 1fr);
  }

  .cp-focus-impact {
    grid-column: 2;
  }
}

/* Loading state */
.cp-drilldown-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-sm);
  padding: var(--space-lg);
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.cp-drilldown-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid var(--text-tertiary);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* Error state */
.cp-drilldown-error {
  padding: var(--space-lg);
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: var(--radius-md);
  background: rgba(239, 68, 68, 0.08);
  color: var(--sev-critical, #ef4444);
  font-size: var(--text-sm);
  text-align: center;
}

/* Opportunities section */
.cp-opportunities-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-opp-header {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 6px;
}

.cp-opp-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-opp-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  padding: var(--space-sm);
  transition: all 0.2s ease;
}

.cp-opp-card:hover {
  border-color: color-mix(in srgb, var(--accent) 35%, var(--border));
}

.cp-opp-head {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  margin-bottom: 6px;
}

.cp-opp-title {
  margin: 0 0 6px;
  color: var(--text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cp-opp-description {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--text-xs);
  line-height: 1.35;
}

.cp-opp-impact {
  margin: 6px 0 0;
  color: var(--success, #10b981);
  font-size: var(--text-xs);
  font-weight: 700;
}

.cp-opp-meta-inline {
  margin: 6px 0 0;
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  line-height: 1.3;
}

.cp-opp-more {
  margin: 2px 0 0;
  color: var(--text-tertiary);
  font-size: var(--text-xs);
}

.cp-opp-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

.cp-opp-meta-item {
  display: flex;
  align-items: center;
  gap: 4px;
}

.cp-opp-meta-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--warning, #d97706);
}

.cp-opp-empty {
  padding: var(--space-md);
  text-align: center;
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}

/* Timeline section */
.cp-timeline-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.cp-timeline-header {
  color: var(--text-tertiary);
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: var(--space-sm);
}

.cp-timeline-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cp-timeline-item {
  display: flex;
  align-items: flex-start;
  gap: var(--space-sm);
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  transition: background 0.2s ease;
}

.cp-timeline-item:hover {
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-inset));
}

.cp-timeline-dot {
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  margin-top: 5px;
}

.cp-timeline-content {
  flex: 1;
  min-width: 0;
}

.cp-timeline-date {
  color: var(--text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.cp-timeline-score {
  margin: 2px 0 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--text-xs);
  color: var(--text-primary);
}

.cp-timeline-score-value {
  font-weight: 700;
  font-family: var(--font-mono, monospace);
}

.cp-timeline-ratio {
  color: var(--text-tertiary);
}

.cp-timeline-score-bar {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: var(--border);
  overflow: hidden;
}

.cp-timeline-score-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 70%, var(--success, #10b981)));
  border-radius: 2px;
}

.cp-timeline-empty {
  padding: var(--space-md);
  text-align: center;
  color: var(--text-tertiary);
  font-size: var(--text-sm);
}

/* Milestone indicator (if included) */
.cp-milestone-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: var(--radius-full);
  border: 1px solid var(--success, #10b981);
  background: color-mix(in srgb, var(--success, #10b981) 10%, var(--bg-inset));
  color: var(--success, #10b981);
  font-size: var(--text-xs);
  font-weight: 600;
}

.cp-presence-checklist {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cp-presence-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cp-presence-item {
  border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--border));
  border-radius: 12px;
  background: var(--bg-card);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: 0 1px 0 color-mix(in srgb, var(--accent) 10%, transparent);
}

.cp-presence-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cp-presence-item-head h5 {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  font-weight: 700;
}

.cp-presence-item-badges {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.cp-proof-primary {
  margin: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}

.cp-proof-primary-label {
  margin: 0;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.cp-proof-primary-link,
.cp-proof-primary-value {
  display: inline-block;
  font-size: 11px;
  line-height: 1.3;
}

.cp-proof-primary-link {
  color: var(--text-secondary);
  text-decoration: none;
}

.cp-proof-primary-link:hover {
  color: var(--text-primary);
  text-decoration: underline;
}

.cp-proof-primary-link--verified {
  color: color-mix(in srgb, var(--success, #16a34a) 76%, var(--text-secondary));
}

.cp-proof-primary-value {
  color: var(--text-tertiary);
}

.cp-proof-primary-state {
  font-size: 10px;
  font-weight: 600;
}

.cp-proof-primary-extra {
  font-size: 10px;
  color: var(--text-tertiary);
}

.cp-proof-next-action {
  margin: 0;
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 1.35;
}

.cp-proof-tone--verified {
  color: var(--success, #16a34a);
}

.cp-proof-tone--pending {
  color: var(--warn, #d97706);
}

.cp-proof-tone--failed {
  color: var(--sev-critical, #dc2626);
}

.cp-proof-tone--neutral {
  color: var(--text-tertiary);
}

.cp-proof-status-badge {
  display: inline-flex;
  align-items: center;
  border-radius: var(--radius-full);
  border: 1px solid transparent;
  padding: 3px 8px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.2;
}

.cp-proof-badge--verified {
  color: var(--success, #16a34a);
  background: color-mix(in srgb, var(--success, #16a34a) 12%, var(--bg-card));
  border-color: color-mix(in srgb, var(--success, #16a34a) 45%, var(--border));
}

.cp-proof-badge--pending {
  color: var(--warn, #d97706);
  background: color-mix(in srgb, var(--warn, #d97706) 14%, var(--bg-card));
  border-color: color-mix(in srgb, var(--warn, #d97706) 45%, var(--border));
}

.cp-proof-badge--failed {
  color: var(--sev-critical, #dc2626);
  background: color-mix(in srgb, var(--sev-critical, #dc2626) 10%, var(--bg-card));
  border-color: color-mix(in srgb, var(--sev-critical, #dc2626) 45%, var(--border));
}

.cp-proof-badge--neutral {
  color: var(--text-secondary);
  background: color-mix(in srgb, var(--text-secondary) 10%, var(--bg-card));
  border-color: color-mix(in srgb, var(--text-secondary) 28%, var(--border));
}

.cp-proof-prefill {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cp-proof-prefill-title {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 600;
}

.cp-proof-prefill-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cp-proof-prefill-item {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.cp-proof-suggest {
  border: 1px solid color-mix(in srgb, var(--accent) 38%, var(--border));
  background: color-mix(in srgb, var(--accent) 12%, var(--bg-card));
  color: var(--text-primary);
  border-radius: var(--radius-full);
  padding: 3px 9px;
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}

.cp-proof-suggest:hover {
  border-color: color-mix(in srgb, var(--accent) 64%, var(--border));
  background: color-mix(in srgb, var(--accent) 22%, var(--bg-card));
}

.cp-proof-prefill-link {
  color: var(--text-secondary);
  text-decoration: none;
  font-size: 11px;
}

.cp-proof-prefill-link:hover {
  color: var(--text-primary);
  text-decoration: underline;
}

.cp-proof-prefill-source {
  display: inline-flex;
  align-items: center;
  border-radius: var(--radius-full);
  padding: 2px 7px;
  border: 1px solid color-mix(in srgb, var(--text-secondary) 25%, var(--border));
  color: var(--text-tertiary);
  font-size: 10px;
  text-transform: lowercase;
}

.cp-proof-inputs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-proof-inputs--extra {
  margin-top: 6px;
}

.cp-proof-options-more {
  border-top: 1px dashed color-mix(in srgb, var(--accent) 26%, var(--border));
  padding-top: 6px;
}

.cp-proof-options-summary {
  cursor: pointer;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.cp-proof-options-summary:hover {
  color: var(--text-primary);
}

.cp-proof-entry {
  display: grid;
  grid-template-columns: minmax(140px, 190px) minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
}

.cp-proof-entry-label {
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.cp-proof-url-input {
  width: 100%;
  border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--border));
  background: var(--bg-inset);
  color: var(--text-primary);
  border-radius: 10px;
  padding: 8px 10px;
  font-size: var(--text-xs);
}

.cp-proof-url-input:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--accent) 70%, white);
  outline-offset: 1px;
}

.cp-proof-submit {
  border: none;
  background: var(--accent);
  color: #fff;
  border-radius: 10px;
  padding: 8px 12px;
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 1px 3px color-mix(in srgb, var(--accent) 35%, transparent);
}

.cp-proof-submit:disabled {
  opacity: 0.7;
  cursor: default;
}

.cp-proof-add {
  align-self: flex-end;
  border: 1px dashed color-mix(in srgb, var(--accent) 35%, var(--border));
  background: transparent;
  color: var(--text-secondary);
  border-radius: var(--radius-full);
  padding: 4px 12px;
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.cp-proof-add:hover {
  border-color: color-mix(in srgb, var(--accent) 65%, var(--border));
  color: var(--text-primary);
}

.cp-proof-feedback {
  margin: 0;
  min-height: 1rem;
  font-size: var(--text-xs);
  color: var(--text-tertiary);
}

.cp-proof-feedback--success {
  color: var(--success, #10b981);
}

.cp-proof-feedback--error {
  color: var(--sev-critical, #ef4444);
}

/* Mobile responsive */
@media (max-width: 640px) {
  .cp-drilldown-header {
    padding: var(--space-md);
  }

  .cp-drilldown-content {
    padding: var(--space-md);
  }

  .cp-opp-card,
  .cp-timeline-item {
    padding: var(--space-sm);
  }

  .cp-proof-entry {
    grid-template-columns: 1fr;
    gap: 6px;
  }

  .cp-presence-item-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .cp-presence-item-badges {
    flex-wrap: wrap;
  }

  .cp-proof-primary,
  .cp-proof-prefill-item {
    align-items: flex-start;
  }

  .cp-proof-add {
    align-self: flex-start;
  }
}

/* Accessibility */
@media (prefers-reduced-motion: reduce) {
  .cp-factor-card,
  .cp-drilldown-panel,
  .cp-opp-card,
  .cp-timeline-item,
  .cp-drilldown-spinner {
    animation: none;
    transition: none;
  }
}

`;
}
