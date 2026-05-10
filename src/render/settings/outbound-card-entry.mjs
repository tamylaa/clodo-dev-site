/**
 * Outbound Card — SSR component for the /my/settings outbound section (V1).
 *
 * V1 surface contract:
 *   - Funnel counters shown regardless of activation status (anchoring principle)
 *   - Single CTA: "Activate Outbound" OR "Pause" depending on current status
 *   - Discovery mode: default sources only (toggle shown as informational)
 *   - No source picker, no custom stream upload — those are V2+
 *
 * Designed so the card can be lifted to /my/outbound as a standalone section in V2
 * without changing its internal render contract.
 *
 * @module render/settings/outbound-card-entry
 */

import { escapeHtml } from '../../utils/sanitize.mjs';

// ── Status helpers ─────────────────────────────────────────────────────

function _statusBadge(status) {
    if (status === 'active') {
        return `<span style="display:inline-flex;align-items:center;gap:5px;font-size:0.78rem;font-weight:600;color:#16a34a;">
      <span style="width:8px;height:8px;border-radius:50%;background:#16a34a;flex-shrink:0;"></span>Active
    </span>`;
    }
    if (status === 'paused') {
        return `<span style="display:inline-flex;align-items:center;gap:5px;font-size:0.78rem;font-weight:600;color:#d97706;">
      <span style="width:8px;height:8px;border-radius:50%;background:#d97706;flex-shrink:0;"></span>Paused
    </span>`;
    }
    return `<span style="font-size:0.78rem;color:var(--text-muted);">Not activated</span>`;
}

function _funnelBar(discovered, qualified, sent, engaged) {
    const total = Math.max(discovered, 1);
    const qualPct = Math.round((qualified / total) * 100);
    const sentPct = Math.round((sent / total) * 100);
    const engPct = Math.round((engaged / total) * 100);
    return `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:0.5rem;margin:1rem 0 0.5rem;">
      ${_funnelStep('Discovered', discovered, 100, '#3b82f6')}
      ${_funnelStep('Qualified', qualified, qualPct, '#8b5cf6')}
      ${_funnelStep('Sent', sent, sentPct, '#f59e0b')}
      ${_funnelStep('Engaged', engaged, engPct, '#10b981')}
    </div>`;
}

function _funnelStep(label, count, pct, color) {
    return `<div style="text-align:center;">
    <div style="font-size:1.35rem;font-weight:700;color:${color};">${count}</div>
    <div style="font-size:0.72rem;color:var(--text-muted);margin-bottom:4px;">${label}</div>
    <div style="height:3px;background:var(--border);border-radius:2px;">
      <div style="height:3px;width:${pct}%;background:${color};border-radius:2px;transition:width 0.4s;"></div>
    </div>
  </div>`;
}

// ── Pre-opt-in state ───────────────────────────────────────────────────

function _renderInactiveCard(summary, workerUrl, siteParam) {
    const { discovered = 0, qualified = 0, sent = 0, engaged = 0 } = summary;
  const workspaceHref = `${escapeHtml(workerUrl)}/my/outbound${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}`;
    return `
  <div class="settings-section" id="outbound-card" style="border:1px solid var(--border);border-radius:12px;padding:1.5rem;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:0.5rem;">
      <div>
        <h3 style="margin:0 0 0.25rem;font-size:1rem;font-weight:600;">Outbound Prospecting</h3>
        <p style="margin:0;font-size:0.85rem;color:var(--text-muted);">
          We automatically discover companies researching topics in your niche.
        </p>
      </div>
      <a href="#outbound-learn-more" style="font-size:0.8rem;color:var(--text-muted);text-decoration:none;" onclick="document.getElementById('outbound-learn-more').style.display='block';return false;">Learn more</a>
    </div>

    ${_funnelBar(discovered, qualified, sent, engaged)}

    <p style="font-size:0.8rem;color:var(--text-muted);margin:0.75rem 0 1rem;">
      Sources: Product Hunt · Hacker News · Reddit · Apollo — platform-curated, updated daily.
    </p>

    <div id="outbound-learn-more" style="display:none;padding:0.75rem;background:var(--bg);border-radius:8px;border:1px solid var(--border);font-size:0.82rem;color:var(--text-muted);margin-bottom:1rem;line-height:1.55;">
      The platform discovers companies publicly signalling interest in tools like yours, enriches their profiles,
      scores them against your ICP, and sends a personalised cold email on your behalf. You can pause at any time.
      No sends happen until you activate.
    </div>

    <div style="text-align:right;">
      <a
        href="${workspaceHref}"
        style="display:inline-flex;align-items:center;gap:0.35rem;font-size:0.82rem;font-weight:600;color:#1d4ed8;text-decoration:none;margin-right:0.85rem;">
        Open Outbound Workspace
      </a>
      <button
        class="btn btn-primary"
        id="outbound-activate-btn"
        onclick="activateOutbound('${escapeHtml(workerUrl)}','${escapeHtml(siteParam)}')"
        style="font-size:0.88rem;padding:0.55rem 1.4rem;">
        Activate Outbound →
      </button>
    </div>
  </div>`;
}

// ── Active / paused state ──────────────────────────────────────────────

function _renderActiveCard(summary, workerUrl, siteParam) {
    const { status, discovered = 0, qualified = 0, sent = 0, engaged = 0,
        require_approval = 0, pending_approvals = 0 } = summary;
    const isPaused = status === 'paused';
    const approvalOn = require_approval === 1;
  const workspaceHref = `${escapeHtml(workerUrl)}/my/outbound${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}`;

    const primaryBtn = isPaused
        ? `<button class="btn btn-primary" onclick="activateOutbound('${escapeHtml(workerUrl)}','${escapeHtml(siteParam)}')" style="font-size:0.85rem;padding:0.45rem 1.2rem;">Resume</button>`
        : `<button class="btn btn-outline" onclick="pauseOutbound('${escapeHtml(workerUrl)}','${escapeHtml(siteParam)}')" style="font-size:0.85rem;padding:0.45rem 1.2rem;">Pause all sends</button>`;

    const pendingBadge = approvalOn && pending_approvals > 0
        ? `<a href="/my/outbound/pending" style="display:inline-flex;align-items:center;gap:5px;font-size:0.78rem;font-weight:600;color:#d97706;background:#fef3c7;border:1px solid #fcd34d;border-radius:20px;padding:2px 10px;text-decoration:none;">
             <span style="width:7px;height:7px;border-radius:50%;background:#d97706;"></span>
             ${pending_approvals} awaiting review
           </a>`
        : '';

    const approvalToggle = `
    <div style="display:flex;align-items:center;gap:0.75rem;margin-top:1rem;padding:0.65rem 0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;">
      <label style="display:flex;align-items:center;gap:0.55rem;cursor:pointer;flex:1;">
        <div style="position:relative;width:36px;height:20px;flex-shrink:0;">
          <input type="checkbox" id="outbound-approval-toggle"
            ${approvalOn ? 'checked' : ''}
            style="opacity:0;width:0;height:0;position:absolute;"
            onchange="setApprovalToggle('${escapeHtml(workerUrl)}','${escapeHtml(siteParam)}',this.checked)">
          <span id="outbound-approval-track"
            style="position:absolute;inset:0;background:${approvalOn ? '#2563eb' : 'var(--border)'};border-radius:20px;transition:background 0.2s;">
            <span style="position:absolute;top:2px;left:${approvalOn ? '18px' : '2px'};width:16px;height:16px;background:#fff;border-radius:50%;transition:left 0.2s;" id="outbound-approval-thumb"></span>
          </span>
        </div>
        <span style="font-size:0.84rem;">
          <strong>Require approval before sending</strong>
          <br><span style="font-size:0.76rem;color:var(--text-muted);">Prospects are staged for your review. No email fires until you approve.</span>
        </span>
      </label>
      ${pendingBadge}
    </div>`;

    return `
  <div class="settings-section" id="outbound-card" style="border:1px solid var(--border);border-radius:12px;padding:1.5rem;">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
      <div>
        <h3 style="margin:0 0 0.25rem;font-size:1rem;font-weight:600;">Outbound Prospecting</h3>
        <p style="margin:0;font-size:0.82rem;color:var(--text-muted);">Discovery: platform-curated sources</p>
      </div>
      ${_statusBadge(status)}
    </div>

    ${_funnelBar(discovered, qualified, sent, engaged)}

    ${isPaused ? `<p style="font-size:0.82rem;color:#d97706;margin:0.75rem 0 0;padding:0.6rem 0.75rem;background:#fef3c7;border-radius:6px;">Sends are paused. Your pipeline is intact — no data lost. Resume when ready.</p>` : ''}

    ${approvalToggle}

    <div style="display:flex;justify-content:flex-end;align-items:center;gap:0.85rem;margin-top:1.25rem;">
      <a
        href="${workspaceHref}"
        style="display:inline-flex;align-items:center;gap:0.35rem;font-size:0.82rem;font-weight:600;color:#1d4ed8;text-decoration:none;">
        Open Outbound Workspace
      </a>
      ${primaryBtn}
    </div>
  </div>`;
}

// ── Client-side script ─────────────────────────────────────────────────

function _renderOutboundScript() {
    return `<script>
  async function activateOutbound(workerUrl, siteParam) {
    const btn = document.getElementById('outbound-activate-btn') || document.activeElement;
    if (btn) { btn.disabled = true; btn.textContent = 'Activating\u2026'; }
    try {
      const res = await fetch(workerUrl + '/my/outbound/activate' + (siteParam ? '?site=' + encodeURIComponent(siteParam) : ''), {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discovery_mode: 'default' })
      });
      if (res.ok) { window.location.reload(); }
      else { if (btn) { btn.disabled = false; btn.textContent = 'Activate Outbound \u2192'; } }
    } catch { if (btn) { btn.disabled = false; btn.textContent = 'Activate Outbound \u2192'; } }
  }
  async function pauseOutbound(workerUrl, siteParam) {
    const btn = document.activeElement;
    if (btn) { btn.disabled = true; btn.textContent = 'Pausing\u2026'; }
    try {
      const res = await fetch(workerUrl + '/my/outbound/pause' + (siteParam ? '?site=' + encodeURIComponent(siteParam) : ''), {
        method: 'POST', credentials: 'same-origin'
      });
      if (res.ok) { window.location.reload(); }
      else { if (btn) { btn.disabled = false; btn.textContent = 'Pause all sends'; } }
    } catch { if (btn) { btn.disabled = false; btn.textContent = 'Pause all sends'; } }
  }
  async function setApprovalToggle(workerUrl, siteParam, enabled) {
    const track = document.getElementById('outbound-approval-track');
    const thumb = document.getElementById('outbound-approval-thumb');
    if (track) track.style.background = enabled ? '#2563eb' : 'var(--border)';
    if (thumb) thumb.style.left = enabled ? '18px' : '2px';
    try {
      const res = await fetch(workerUrl + '/my/outbound/settings' + (siteParam ? '?site=' + encodeURIComponent(siteParam) : ''), {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ require_approval: enabled })
      });
      if (!res.ok) { window.location.reload(); }
    } catch { window.location.reload(); }
  }
  <\/script>`;
}

// ── Public render function ─────────────────────────────────────────────

/**
 * Render the outbound settings card HTML.
 *
 * @param {object} opts
 * @param {object} opts.summary       — result of getOutboundSummary()
 * @param {string} opts.workerUrl     — worker origin (for API calls)
 * @param {string} [opts.siteParam]   — current ?site= query param value
 * @returns {string} HTML fragment (card + inline script)
 */
export function renderOutboundCard({ summary = {}, workerUrl = '', siteParam = '' }) {
    const status = summary.status ?? 'inactive';
    const card =
        status === 'inactive'
            ? _renderInactiveCard(summary, workerUrl, siteParam)
            : _renderActiveCard(summary, workerUrl, siteParam);

    return `
  <!-- Outbound Prospecting Card (V1) -->
  <div style="margin-top:2rem;">
    <h2 style="font-size:0.95rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);margin-bottom:1rem;">Outbound</h2>
    ${card}
  </div>
  ${_renderOutboundScript()}`;
}
