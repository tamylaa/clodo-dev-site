/**
 * Outbound Workspace — dedicated V2 SSR page for /my/outbound.
 *
 * This page turns the outbound summary into a single operating surface:
 * - outcome-first hero
 * - visible funnel metrics
 * - status, discovery mode, and approval controls
 * - a direct path to the pending queue
 *
 * @module render/outbound/outbound-workspace-entry
 */

import { escapeHtml } from '../../utils/sanitize.mjs';

function formatDate(value) {
    if (!value) return 'Not yet activated';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Not yet activated';
    return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

function statusPill(status) {
    if (status === 'active') {
        return '<span class="status-pill status-pill--active">Active</span>';
    }
    if (status === 'paused') {
        return '<span class="status-pill status-pill--paused">Paused</span>';
    }
    return '<span class="status-pill status-pill--inactive">Not activated</span>';
}

function metricCard({ label, value, note, accent = 'blue' }) {
    return `
      <article class="metric-card metric-card--${accent}">
        <div class="metric-label">${escapeHtml(label)}</div>
        <div class="metric-value">${escapeHtml(String(value))}</div>
        <div class="metric-note">${escapeHtml(note)}</div>
      </article>`;
}

function stageRow(label, value, max, tone) {
    const pct = Math.max(0, Math.min(100, Math.round((Number(value) / Math.max(1, Number(max))) * 100)));
    return `
      <div class="stage-row">
        <div class="stage-row__head">
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(String(value))}</strong>
        </div>
        <div class="stage-track"><div class="stage-fill stage-fill--${tone}" style="width:${pct}%"></div></div>
      </div>`;
}

function renderPrimaryAction(summary, workerUrl, siteParam) {
    const status = summary.status ?? 'inactive';
    const discoveryMode = summary.discovery_mode ?? 'default';
    const actionLabel = status === 'active' ? 'Pause all sends' : status === 'paused' ? 'Resume outbound' : 'Activate outbound';
    const actionHandler = status === 'active' ? 'pauseOutbound' : 'activateOutbound';
    const actionKind = status === 'active' ? 'secondary' : 'primary';

    return `
      <div class="hero-action-stack">
        <div class="hero-action-copy">
          <div class="hero-action-copy__label">Discovery mode</div>
          <div class="hero-action-copy__value">${escapeHtml(discoveryMode === 'global_pool' ? 'Global intelligence pool' : 'Platform sources')}</div>
          <div class="hero-action-copy__note">The V2 page still keeps the default, low-friction path front and center.</div>
        </div>
        <button id="outbound-primary-action" class="action-btn action-btn--${actionKind}" onclick="${actionHandler}('${escapeHtml(workerUrl)}','${escapeHtml(siteParam)}')">${escapeHtml(actionLabel)}</button>
      </div>`;
}

function renderApprovalSwitch(summary, workerUrl, siteParam) {
    const approvalEnabled = Number(summary.require_approval ?? 0) === 1;
    return `
      <div class="control-card">
        <div class="control-card__row">
          <div>
            <div class="control-card__title">Review gate</div>
            <div class="control-card__note">Stage prospects for approval before any send fires.</div>
          </div>
          <label class="toggle" aria-label="Require approval before sending">
            <input id="outbound-approval-toggle" type="checkbox" ${approvalEnabled ? 'checked' : ''} onchange="setApprovalToggle('${escapeHtml(workerUrl)}','${escapeHtml(siteParam)}',this.checked)">
            <span class="toggle__track"><span class="toggle__thumb"></span></span>
          </label>
        </div>
        <div class="control-card__footer">${approvalEnabled ? 'Approval is required before outbound sends leave the queue.' : 'Outbound can send automatically until you turn on approval.'}</div>
      </div>`;
}

function renderHero(summary, workerUrl, siteParam) {
    const status = summary.status ?? 'inactive';
    const pendingApprovals = Number(summary.pending_approvals ?? 0);
    const poolQualified = Number(summary.pool_qualified ?? 0);
    const converted = Number(summary.converted ?? 0);

    return `
      <section class="hero-panel" id="overview">
        <div class="hero-copy">
          <div class="eyebrow">Outbound / V2</div>
          <h1>Outbound workspace</h1>
          <p class="hero-copy__text">
            A dedicated operating surface for outbound prospecting. See the funnel, watch the queue,
            and keep every state transition reversible.
          </p>
          <div class="hero-meta">
            ${statusPill(status)}
            <span class="meta-chip">${escapeHtml(String(poolQualified))} in the shared pool</span>
            <span class="meta-chip">${escapeHtml(String(pendingApprovals))} pending reviews</span>
            <span class="meta-chip">${escapeHtml(String(converted))} converted</span>
          </div>
          ${renderPrimaryAction(summary, workerUrl, siteParam)}
        </div>
        <aside class="hero-summary">
          <div class="hero-summary__title">Current posture</div>
          <div class="hero-summary__value">${escapeHtml(status === 'active' ? 'Outbound is running' : status === 'paused' ? 'Outbound is paused' : 'Outbound is inactive')}</div>
          <div class="hero-summary__note">Activated: ${escapeHtml(formatDate(summary.activated_at))}</div>
          <a class="queue-link" href="${escapeHtml(workerUrl)}/my/outbound/pending${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}">Open pending queue →</a>
        </aside>
      </section>`;
}

function renderFunnel(summary) {
    const discovered = Number(summary.discovered ?? 0);
    const qualified = Number(summary.qualified ?? 0);
    const sent = Number(summary.sent ?? 0);
    const engaged = Number(summary.engaged ?? 0);
    const max = Math.max(discovered, qualified, sent, engaged, 1);

    return `
      <section class="panel" id="data">
        <div class="panel-head">
          <div>
            <div class="panel-kicker">Funnel</div>
            <h2>Visibility-first metrics</h2>
          </div>
          <div class="panel-help">The first V2 screen should answer: what’s live, what’s queued, and what’s next?</div>
        </div>
        <div class="stage-list">
          ${stageRow('Discovered', discovered, max, 'blue')}
          ${stageRow('Qualified', qualified, max, 'violet')}
          ${stageRow('Sent', sent, max, 'amber')}
          ${stageRow('Engaged', engaged, max, 'green')}
        </div>
      </section>`;
}

function renderStats(summary) {
    return `
      <section class="stats-grid" aria-label="Outbound summary metrics">
        ${metricCard({ label: 'Shared pool', value: summary.pool_qualified ?? 0, note: 'Qualified prospects available to any tenant', accent: 'blue' })}
        ${metricCard({ label: 'Discovered', value: summary.discovered ?? 0, note: 'Tenant-qualified prospects earmarked', accent: 'violet' })}
        ${metricCard({ label: 'Sent', value: summary.sent ?? 0, note: 'Outbound sends already emitted', accent: 'amber' })}
        ${metricCard({ label: 'Engaged', value: summary.engaged ?? 0, note: 'Replies and positive signals captured', accent: 'green' })}
        ${metricCard({ label: 'Converted', value: summary.converted ?? 0, note: 'Prospects turned into wins', accent: 'slate' })}
        ${metricCard({ label: 'Pending reviews', value: summary.pending_approvals ?? 0, note: 'Awaiting approval before send', accent: 'rose' })}
      </section>`;
}

function renderNextSteps(summary, workerUrl, siteParam) {
    const pendingApprovals = Number(summary.pending_approvals ?? 0);
    const queueHref = `${workerUrl}/my/outbound/pending${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}`;
    return `
      <section class="panel panel--split" id="outreach">
        <div>
          <div class="panel-kicker">Outreach</div>
          <h2>Controls that stay out of the way</h2>
          <div class="control-stack">
            ${renderApprovalSwitch(summary, workerUrl, siteParam)}
            <div class="control-card">
              <div class="control-card__row">
                <div>
                  <div class="control-card__title">Queue</div>
                  <div class="control-card__note">${pendingApprovals > 0 ? `${pendingApprovals} prospects are ready for review.` : 'No prospects are waiting in the queue.'}</div>
                </div>
                <a class="action-btn action-btn--ghost" href="${queueHref}">Open queue</a>
              </div>
              <div class="control-card__footer">The queue is the first V2 path beyond the summary card. It keeps review one click away.</div>
            </div>
          </div>
        </div>
        <aside class="panel-side">
          <div class="panel-kicker">Results</div>
          <h2>What comes next</h2>
          <ul class="roadmap-list">
            <li>Keep the default discovery path low-friction.</li>
            <li>Review pending prospects before activation spikes.</li>
            <li>Use the queue as the natural handoff into results.</li>
          </ul>
          <a class="action-btn action-btn--primary" href="${queueHref}">Review pending prospects</a>
        </aside>
      </section>`;
}

function renderOutboundScript() {
    return `<script>
      async function activateOutbound(workerUrl, siteParam) {
        const button = document.getElementById('outbound-primary-action');
        if (button) { button.disabled = true; button.textContent = 'Activating…'; }
        try {
          const res = await fetch(workerUrl + '/my/outbound/activate' + (siteParam ? '?site=' + encodeURIComponent(siteParam) : ''), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ discovery_mode: 'default' })
          });
          if (res.ok) { window.location.reload(); }
          else if (button) { button.disabled = false; button.textContent = 'Activate outbound'; }
        } catch {
          if (button) { button.disabled = false; button.textContent = 'Activate outbound'; }
        }
      }

      async function pauseOutbound(workerUrl, siteParam) {
        const button = document.getElementById('outbound-primary-action');
        if (button) { button.disabled = true; button.textContent = 'Pausing…'; }
        try {
          const res = await fetch(workerUrl + '/my/outbound/pause' + (siteParam ? '?site=' + encodeURIComponent(siteParam) : ''), {
            method: 'POST',
            credentials: 'same-origin'
          });
          if (res.ok) { window.location.reload(); }
          else if (button) { button.disabled = false; button.textContent = 'Pause all sends'; }
        } catch {
          if (button) { button.disabled = false; button.textContent = 'Pause all sends'; }
        }
      }

      async function setApprovalToggle(workerUrl, siteParam, enabled) {
        const toggle = document.getElementById('outbound-approval-toggle');
        try {
          const res = await fetch(workerUrl + '/my/outbound/settings' + (siteParam ? '?site=' + encodeURIComponent(siteParam) : ''), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ require_approval: enabled })
          });
          if (!res.ok) { window.location.reload(); }
        } catch {
          window.location.reload();
        }
        if (toggle) toggle.checked = enabled;
      }
    <\/script>`;
}

export function renderOutboundWorkspacePage({ summary = {}, workerUrl = '', siteParam = '' }) {
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Outbound Workspace</title>
  <style>
    :root {
      --bg: #0b1020;
      --panel: rgba(15, 23, 42, 0.84);
      --panel-strong: rgba(17, 24, 39, 0.96);
      --text: #e5eefc;
      --muted: #9fb1ce;
      --border: rgba(148, 163, 184, 0.24);
      --accent: #7dd3fc;
      --accent-strong: #38bdf8;
      --shadow: 0 24px 70px rgba(2, 8, 23, 0.42);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: var(--text);
      background:
        radial-gradient(circle at top left, rgba(56, 189, 248, 0.18), transparent 36%),
        radial-gradient(circle at top right, rgba(168, 85, 247, 0.16), transparent 32%),
        linear-gradient(180deg, #030712 0%, var(--bg) 44%, #050816 100%);
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    a { color: inherit; }
    .workspace {
      max-width: 1280px;
      margin: 0 auto;
      padding: 24px 20px 64px;
    }
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      margin-bottom: 24px;
      padding: 12px 16px;
      border: 1px solid var(--border);
      border-radius: 18px;
      background: rgba(2, 6, 23, 0.5);
      backdrop-filter: blur(14px);
      box-shadow: var(--shadow);
    }
    .topbar__brand {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      text-decoration: none;
      font-weight: 700;
    }
    .topbar__glyph {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      display: grid;
      place-items: center;
      background: linear-gradient(135deg, rgba(56,189,248,.3), rgba(168,85,247,.25));
      border: 1px solid rgba(125, 211, 252, 0.28);
      color: #dbeafe;
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.08);
    }
    .topbar__links { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
    .topbar__links a {
      text-decoration: none;
      color: var(--muted);
      font-size: 0.92rem;
    }
    .topbar__links a:hover { color: var(--text); }
    .hero-panel, .panel, .metric-card, .hero-summary, .control-card {
      border: 1px solid var(--border);
      background: var(--panel);
      backdrop-filter: blur(14px);
      box-shadow: var(--shadow);
    }
    .hero-panel {
      border-radius: 28px;
      padding: 28px;
      display: grid;
      grid-template-columns: minmax(0, 1.55fr) minmax(280px, 0.85fr);
      gap: 18px;
      margin-bottom: 18px;
    }
    .eyebrow, .panel-kicker, .hero-summary__title {
      text-transform: uppercase;
      letter-spacing: 0.14em;
      font-size: 0.72rem;
      color: var(--muted);
      font-weight: 700;
    }
    h1, h2, p { margin: 0; }
    h1 {
      font-size: clamp(2rem, 4vw, 3.6rem);
      line-height: 1.02;
      margin-top: 10px;
      margin-bottom: 14px;
    }
    h2 { font-size: 1.35rem; margin-top: 8px; }
    .hero-copy__text {
      max-width: 62ch;
      font-size: 1rem;
      line-height: 1.7;
      color: var(--muted);
      margin-bottom: 16px;
    }
    .hero-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 22px;
    }
    .status-pill, .meta-chip {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 12px;
      border-radius: 999px;
      font-size: 0.84rem;
      border: 1px solid var(--border);
    }
    .status-pill--active { color: #bbf7d0; background: rgba(16, 185, 129, 0.12); }
    .status-pill--paused { color: #fde68a; background: rgba(245, 158, 11, 0.12); }
    .status-pill--inactive { color: #dbeafe; background: rgba(59, 130, 246, 0.12); }
    .meta-chip { color: var(--muted); background: rgba(15, 23, 42, 0.4); }
    .hero-action-stack {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      align-items: center;
    }
    .hero-action-copy {
      min-width: 250px;
      flex: 1;
      padding: 14px 16px;
      border-radius: 18px;
      border: 1px solid rgba(125, 211, 252, 0.14);
      background: linear-gradient(180deg, rgba(15, 23, 42, 0.8), rgba(15, 23, 42, 0.42));
    }
    .hero-action-copy__label, .control-card__title { font-weight: 700; margin-bottom: 6px; }
    .hero-action-copy__value { font-size: 1.02rem; margin-bottom: 4px; }
    .hero-action-copy__note, .control-card__note, .control-card__footer, .panel-help, .hero-summary__note {
      color: var(--muted);
      font-size: 0.9rem;
      line-height: 1.6;
    }
    .action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-decoration: none;
      border-radius: 14px;
      padding: 12px 16px;
      border: 1px solid transparent;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease;
      min-height: 46px;
    }
    .action-btn:hover { transform: translateY(-1px); }
    .action-btn--primary {
      color: #02111e;
      background: linear-gradient(135deg, #7dd3fc, #38bdf8);
      border-color: rgba(125, 211, 252, 0.56);
    }
    .action-btn--secondary {
      color: var(--text);
      background: rgba(15, 23, 42, 0.82);
      border-color: rgba(148, 163, 184, 0.24);
    }
    .action-btn--ghost {
      color: var(--text);
      background: rgba(2, 6, 23, 0.22);
      border-color: rgba(125, 211, 252, 0.24);
    }
    .hero-summary {
      border-radius: 22px;
      padding: 22px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 18px;
      background: var(--panel-strong);
    }
    .hero-summary__value { font-size: 1.5rem; line-height: 1.15; font-weight: 800; margin: 10px 0 8px; }
    .queue-link {
      display: inline-flex;
      margin-top: auto;
      color: #93c5fd;
      text-decoration: none;
      font-weight: 700;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .metric-card {
      border-radius: 18px;
      padding: 16px;
      min-height: 122px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .metric-label { color: var(--muted); font-size: 0.84rem; font-weight: 600; }
    .metric-value { font-size: clamp(1.6rem, 2vw, 2.2rem); font-weight: 800; line-height: 1; }
    .metric-note { color: var(--muted); font-size: 0.82rem; line-height: 1.45; }
    .metric-card--blue { border-color: rgba(56, 189, 248, 0.34); }
    .metric-card--violet { border-color: rgba(167, 139, 250, 0.34); }
    .metric-card--amber { border-color: rgba(251, 191, 36, 0.34); }
    .metric-card--green { border-color: rgba(52, 211, 153, 0.34); }
    .metric-card--slate { border-color: rgba(148, 163, 184, 0.34); }
    .metric-card--rose { border-color: rgba(244, 114, 182, 0.34); }
    .panel {
      border-radius: 24px;
      padding: 22px;
      margin-bottom: 18px;
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      margin-bottom: 18px;
      flex-wrap: wrap;
    }
    .stage-list { display: grid; gap: 14px; }
    .stage-row { display: grid; gap: 8px; }
    .stage-row__head { display: flex; justify-content: space-between; gap: 10px; color: var(--text); font-size: 0.9rem; }
    .stage-track { width: 100%; height: 10px; border-radius: 999px; background: rgba(148, 163, 184, 0.16); overflow: hidden; }
    .stage-fill { height: 100%; border-radius: inherit; }
    .stage-fill--blue { background: linear-gradient(90deg, #38bdf8, #0ea5e9); }
    .stage-fill--violet { background: linear-gradient(90deg, #c084fc, #8b5cf6); }
    .stage-fill--amber { background: linear-gradient(90deg, #fbbf24, #f59e0b); }
    .stage-fill--green { background: linear-gradient(90deg, #34d399, #10b981); }
    .panel--split {
      display: grid;
      grid-template-columns: minmax(0, 1.25fr) minmax(260px, 0.75fr);
      gap: 18px;
    }
    .control-stack { display: grid; gap: 12px; margin-top: 8px; }
    .control-card {
      border-radius: 18px;
      padding: 16px;
      background: rgba(2, 6, 23, 0.35);
    }
    .control-card__row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .control-card__footer { margin-top: 10px; }
    .panel-side {
      border-radius: 18px;
      padding: 18px;
      background: linear-gradient(180deg, rgba(2, 6, 23, 0.38), rgba(15, 23, 42, 0.66));
      border: 1px solid rgba(148, 163, 184, 0.18);
    }
    .roadmap-list {
      margin: 14px 0 18px;
      padding-left: 18px;
      color: var(--muted);
      line-height: 1.75;
    }
    .toggle {
      position: relative;
      display: inline-flex;
      align-items: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .toggle input {
      position: absolute;
      opacity: 0;
      width: 0;
      height: 0;
    }
    .toggle__track {
      width: 44px;
      height: 26px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.35);
      position: relative;
      transition: background 0.2s ease;
    }
    .toggle__thumb {
      position: absolute;
      top: 3px;
      left: 3px;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: white;
      transition: left 0.2s ease;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.4);
    }
    .toggle input:checked + .toggle__track { background: linear-gradient(135deg, #38bdf8, #7dd3fc); }
    .toggle input:checked + .toggle__track .toggle__thumb { left: 21px; }
    @media (max-width: 1080px) {
      .stats-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .hero-panel, .panel--split { grid-template-columns: 1fr; }
    }
    @media (max-width: 720px) {
      .workspace { padding-inline: 14px; }
      .stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .topbar { align-items: flex-start; flex-direction: column; }
      .topbar__links { justify-content: flex-start; }
    }
  </style>
</head>
<body>
  <main class="workspace outbound-workspace">
    <header class="topbar">
      <a class="topbar__brand" href="${escapeHtml(workerUrl)}/my/settings${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}">
        <span class="topbar__glyph">⇆</span>
        <span>Outbound workspace</span>
      </a>
      <nav class="topbar__links" aria-label="Outbound workspace navigation">
        <a href="${escapeHtml(workerUrl)}/my/settings${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}">Settings</a>
        <a href="#data">Data</a>
        <a href="#outreach">Outreach</a>
        <a href="${escapeHtml(workerUrl)}/my/outbound/pending${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}">Queue</a>
      </nav>
    </header>

    ${renderHero(summary, workerUrl, siteParam)}
    ${renderStats(summary)}
    ${renderFunnel(summary)}
    ${renderNextSteps(summary, workerUrl, siteParam)}
  </main>
  ${renderOutboundScript()}
</body>
</html>`;
}