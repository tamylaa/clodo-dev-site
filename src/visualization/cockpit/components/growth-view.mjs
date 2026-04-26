/**
 * Growth View Component — Generated Plans, Three Paths, 14-Day Window
 *
 * Sits after the AI tab. Connected to AI insights in that:
 *   - It reads from the same consolidated data that AI analyses
 *   - It surfaces the three ranked paths derived from traction signals
 *   - A "Generate Plan" button triggers /api/my/growth-plan/generate (live data)
 *
 * Layout:
 *   1. Site-wide 14-day projection card (trendline baseline)
 *   2. Three path cards (quick wins / rank climbers / reach expander)
 *   3. Combined best-case card
 *   4. History sparkline (if snapshots exist)
 */

import { esc } from '../utils/escaping.mjs';

// ── Formatting helpers ────────────────────────────────────────────────────────

function fmt(n) {
  if (n == null) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(Math.round(n));
}

function pct(n) {
  if (n == null) return '—';
  const sign = n >= 0 ? '+' : '';
  return `${sign}${parseFloat(n.toFixed(1))}%`;
}

function effortBadge(effort) {
  const map = {
    low: { cls: 'gr-effort-low', label: 'Low effort' },
    medium: { cls: 'gr-effort-medium', label: 'Medium effort' },
    high: { cls: 'gr-effort-high', label: 'High effort' },
  };
  const e = map[effort] || { cls: 'gr-effort-medium', label: effort || '' };
  return `<span class="gr-effort-badge ${esc(e.cls)}">${esc(e.label)}</span>`;
}

function confidenceDot(level) {
  const map = {
    high: { cls: 'gr-conf-high', label: 'High confidence' },
    medium: { cls: 'gr-conf-medium', label: 'Medium confidence' },
    low: { cls: 'gr-conf-low', label: 'Low confidence' },
  };
  const c = map[level] || { cls: 'gr-conf-low', label: level || 'Unknown confidence' };
  return `<span class="gr-conf-dot ${esc(c.cls)}" title="${esc(c.label)}"></span><span class="gr-conf-label">${esc(c.label)}</span>`;
}

function pathSignalTable(path) {
  const signals = path.topSignals || [];
  if (signals.length === 0) return '';

  if (path.id === 'quick-wins') {
    return `
<table class="gr-signal-table">
  <thead><tr><th>Query</th><th>Pos</th><th>Actual CTR</th><th>Expected CTR</th><th>Est. +clicks/14d</th></tr></thead>
  <tbody>
    ${signals
        .map(
          (s) => `<tr>
      <td class="gr-query-cell">${esc(s.query)}</td>
      <td>${s.position}</td>
      <td class="gr-ctr-actual">${s.actualCTR}%</td>
      <td class="gr-ctr-expected">${s.expectedCTR}%</td>
      <td class="gr-uplift-cell">+${s.estimatedClickUplift || 0}</td>
    </tr>`
        )
        .join('')}
  </tbody>
</table>`;
  }

  if (path.id === 'rank-climbers') {
    return `
<table class="gr-signal-table">
  <thead><tr><th>Query</th><th>Now</th><th>Target</th><th>Impressions</th><th>Est. +clicks/14d</th></tr></thead>
  <tbody>
    ${signals
        .map(
          (s) => `<tr>
      <td class="gr-query-cell">${esc(s.query)}</td>
      <td>${s.currentPosition}</td>
      <td class="gr-target-pos">pos ${s.targetPosition}</td>
      <td>${fmt(s.impressions)}</td>
      <td class="gr-uplift-cell">+${s.estimatedClickUplift || 0}</td>
    </tr>`
        )
        .join('')}
  </tbody>
</table>`;
  }

  if (path.id === 'reach-expander') {
    return `
<table class="gr-signal-table">
  <thead><tr><th>Query</th><th>Position</th><th>Impressions/28d</th><th>Action</th></tr></thead>
  <tbody>
    ${signals
        .map(
          (s) => `<tr>
      <td class="gr-query-cell">${esc(s.query)}</td>
      <td>${s.position}</td>
      <td>${fmt(s.impressions)}</td>
      <td class="gr-action-type">${s.type === 'refresh' ? 'Refresh page' : 'New page'}</td>
    </tr>`
        )
        .join('')}
  </tbody>
</table>`;
  }

  return '';
}

function buildPathCard(path, index) {
  const letters = ['A', 'B', 'C'];
  const letter = letters[index] || String(index + 1);
  const iconMap = { 'quick-wins': '⚡', 'rank-climbers': '↑', 'reach-expander': '◎' };
  const icon = iconMap[path.id] || '◈';

  const signalTable = pathSignalTable(path);
  const tableId = `gr-signals-${esc(path.id)}`;

  return `
<div class="gr-path-card" id="gr-path-${esc(path.id)}">
  <div class="gr-path-header">
    <div class="gr-path-badge">Path ${esc(letter)}</div>
    <span class="gr-path-icon">${icon}</span>
    <div class="gr-path-meta">
      <h3 class="gr-path-label">${esc(path.label)}</h3>
      <p class="gr-path-headline">${esc(path.headline)}</p>
    </div>
    <div class="gr-path-tags">
      ${effortBadge(path.effort)}
      <span class="gr-time-badge">⏱ ${esc(path.timeToImpact)}</span>
    </div>
  </div>

  <p class="gr-path-description">${esc(path.description)}</p>

  <div class="gr-path-uplift-row">
    <div class="gr-uplift-stat">
      <span class="gr-uplift-value">+${fmt(path.projectedUplift?.impressions)}</span>
      <span class="gr-uplift-label">impressions / 14d</span>
    </div>
    <div class="gr-uplift-stat">
      <span class="gr-uplift-value gr-clicks-value">+${fmt(path.projectedUplift?.clicks)}</span>
      <span class="gr-uplift-label">clicks / 14d</span>
    </div>
    <div class="gr-signal-summary">
      ${confidenceDot(path.confidence)}
      <span class="gr-signal-count">${path.signalCount || 0} signal${path.signalCount !== 1 ? 's' : ''}</span>
    </div>
  </div>

  ${signalTable
      ? `
  <button class="gr-toggle-signals btn-ghost-sm" data-action="grToggleSignals" data-table-id="${esc(tableId)}" aria-expanded="false" aria-controls="${esc(tableId)}">
    Show signal data ▾
  </button>
  <div class="gr-signal-table-wrap" id="${esc(tableId)}" hidden>
    ${signalTable}
  </div>`
      : ''
    }
</div>`;
}

function buildHistorySparkline(history) {
  const snapshots = history?.snapshots || [];
  if (snapshots.length < 2) return '';

  const vals = snapshots.map((s) => s.dailyImpressions || 0);
  const max = Math.max(...vals, 1);
  const w = 200;
  const h = 50;
  const pts = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * w;
      const y = h - (v / max) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const latest = snapshots[snapshots.length - 1];
  const earliest = snapshots[0];
  const trendDir =
    (latest.dailyImpressions || 0) >= (earliest.dailyImpressions || 0) ? 'up' : 'down';

  return `
<div class="gr-history-section">
  <h4 class="gr-history-title">Impressions Trajectory (${snapshots.length} weeks)</h4>
  <div class="gr-sparkline-wrap">
    <svg viewBox="0 0 ${w} ${h}" class="gr-sparkline gr-sparkline-${esc(trendDir)}" aria-label="14-day baseline impressions over time">
      <polyline points="${esc(pts)}" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <div class="gr-sparkline-labels">
      <span>${earliest.date}</span>
      <span>${latest.date}</span>
    </div>
  </div>
</div>`;
}

function buildEmptyState() {
  return `
<div class="gr-empty-state">
  <div class="gr-empty-icon">◈</div>
  <h3 class="gr-empty-title">No growth plan generated yet</h3>
  <p class="gr-empty-desc">Generate your first 14-day plan — the engine will analyse your traction signals and build three personalised paths.</p>
  <button class="btn-primary gr-generate-btn" data-action="grGeneratePlan">Generate Growth Plan</button>
</div>`;
}

function buildDataWarning(warning) {
  if (!warning) return '';
  return `<div class="gr-data-warning"><span class="gr-warn-icon">⚠</span> ${esc(warning)}</div>`;
}

// ── Main view builder ─────────────────────────────────────────────────────────

/**
 * @param {object} d — cockpit data object (same shape as other view builders)
 */
export function buildGrowthView(d) {
  // growthPlan is fetched client-side on tab activation; initial SSR renders the shell with a loading state
  return `<!-- ═══════ GROWTH VIEW ═══════ -->
<main class="view view-growth" id="view-growth" role="tabpanel" aria-labelledby="tab-growth" aria-hidden="true">
  <div class="view-shell">

  <div class="gr-header-row">
    <div>
      <h2 class="gr-main-title">Growth Plan</h2>
      <p class="gr-main-subtitle">14-day actionable paths based on your live traction signals</p>
    </div>
    <div class="gr-header-actions">
      <button class="btn-primary gr-generate-btn" data-action="grGeneratePlan" id="gr-generate-btn">
        ↺ Generate Plan
      </button>
      <span class="gr-last-generated" id="gr-last-generated"></span>
    </div>
  </div>

  <div id="gr-plan-container">
    <div class="gr-loading-state" id="gr-loading">
      <div class="gr-spinner"></div>
      <p>Loading growth plan…</p>
    </div>
    <div id="gr-content" style="display:none"></div>
  </div>

  </div>
</main>`;
}
