/**
 * Agent View — System of Record for automated agentic actions.
 *
 * Shows:
 *   1. Pending Approval — agent-proposed fixes waiting for user review
 *   2. In Flight — actions executing or awaiting measurement
 *   3. Wins Ledger — verified impact from completed actions
 *   4. Automation Policy — controls for what agents can do automatically
 *
 * Follows the cockpit view pattern: `buildAgentView(d)` → HTML string.
 */

import { esc } from '../utils/escaping.mjs';
import { t } from '../../../i18n/index.mjs';
import { MODE_PROFILES, OPERATING_MODES } from '../../../config/visibility-modes.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

const STATUS_BADGES = {
  proposed: { label: t('agent.status.proposed'), cls: 'badge-info' },
  pending_approval: { label: t('agent.status.pending_approval'), cls: 'badge-warning' },
  auto_approved: { label: t('agent.status.auto_approved'), cls: 'badge-success' },
  approved: { label: t('agent.status.approved'), cls: 'badge-success' },
  executing: { label: t('agent.status.executing'), cls: 'badge-primary' },
  completed: { label: t('agent.status.completed'), cls: 'badge-primary' },
  measured: { label: t('agent.status.measured'), cls: 'badge-success' },
  rejected: { label: t('agent.status.rejected'), cls: 'badge-muted' },
  policy_denied: { label: t('agent.status.policy_denied'), cls: 'badge-muted' },
  failed: { label: t('agent.status.failed'), cls: 'badge-danger' },
  rolled_back: { label: t('agent.status.rolled_back'), cls: 'badge-muted' },
  expired: { label: t('agent.status.expired'), cls: 'badge-muted' },
};

const RISK_BADGES = {
  low: { label: t('agent.risk.low'), cls: 'risk-low' },
  medium: { label: t('agent.risk.medium'), cls: 'risk-medium' },
  high: { label: t('agent.risk.high'), cls: 'risk-high' },
};

const SEVERITY_DOTS = {
  critical: '#ef4444',
  high: '#f59e0b',
  medium: '#3b82f6',
  low: '#6b7280',
  info: '#9ca3af',
};

function _statusBadge(status) {
  const b = STATUS_BADGES[status] || { label: status, cls: 'badge-muted' };
  return `<span class="agent-badge ${b.cls}">${esc(b.label)}</span>`;
}

function _riskBadge(risk) {
  const b = RISK_BADGES[risk] || RISK_BADGES.medium;
  return `<span class="agent-risk ${b.cls}">${esc(b.label)}</span>`;
}

function _severityDot(severity) {
  const color = SEVERITY_DOTS[severity] || SEVERITY_DOTS.info;
  return `<span class="severity-dot" style="background:${color}" title="${esc(severity)}"></span>`;
}

function _timeAgo(timestamp) {
  if (!timestamp) {
    return '';
  }
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 60) {
    return `${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function _originLabel(origin) {
  const key = `agent.origin.${origin}`;
  return t(key) !== key ? t(key) : origin;
}

function _impactArrow(value) {
  if (!value && value !== 0) {
    return '';
  }
  if (value > 0) {
    return `<span class="impact-positive">+${value}</span>`;
  }
  if (value < 0) {
    return `<span class="impact-negative">${value}</span>`;
  }
  return `<span class="impact-neutral">0</span>`;
}

// ── Section: Pending Approval ────────────────────────────────────────────

function _buildPendingSection(items) {
  if (!items || items.length === 0) {
    return `<div class="agent-empty">${t('agent.empty.queue')}</div>`;
  }

  const cards = items
    .map(
      (item) => `
    <div class="agent-card agent-card--pending" data-item-id="${esc(item.id)}">
      <div class="agent-card-header">
        ${_severityDot(item.severity)}
        <span class="agent-card-title">${esc(item.title)}</span>
        ${_riskBadge(item.riskLevel)}
        ${_statusBadge(item.status)}
      </div>
      <p class="agent-card-desc">${esc(item.description)}</p>
      <div class="agent-card-meta">
        <span class="agent-origin">${_originLabel(item.origin)}</span>
        <span class="agent-impact">${item.projectedImpact > 0 ? `+${item.projectedImpact} clicks/mo est.` : ''}</span>
        <span class="agent-time">${_timeAgo(item.createdAt)}</span>
      </div>
      ${item.affectedPages.length > 0
          ? `<div class="agent-pages">${item.affectedPages
            .slice(0, 3)
            .map((p) => `<code>${esc(p)}</code>`)
            .join(' ')}</div>`
          : ''
        }
      <div class="agent-card-actions">
        <button class="btn btn-approve" onclick="window.agentApprove('${esc(item.id)}')">${t('agent.action.approve')}</button>
        <button class="btn btn-reject" onclick="window.agentReject('${esc(item.id)}')">${t('agent.action.reject')}</button>
        <button class="btn btn-detail" onclick="window.agentDetail('${esc(item.id)}')">${t('agent.action.viewDetails')}</button>
      </div>
    </div>`
    )
    .join('\n');

  return `
    <div class="agent-pending-list">
      ${cards}
      ${items.length > 1 ? `<button class="btn btn-approve-all" onclick="window.agentApproveAll()">${t('agent.action.approveAll')}</button>` : ''}
    </div>`;
}

// ── Section: In Flight ───────────────────────────────────────────────────

function _buildInFlightSection(items) {
  if (!items || items.length === 0) {
    return `<div class="agent-empty">${t('agent.empty.inFlight')}</div>`;
  }

  const cards = items
    .map(
      (item) => `
    <div class="agent-card agent-card--inflight" data-item-id="${esc(item.id)}">
      <div class="agent-card-header">
        ${_severityDot(item.severity)}
        <span class="agent-card-title">${esc(item.title)}</span>
        ${_statusBadge(item.status)}
      </div>
      <div class="agent-card-meta">
        <span class="agent-origin">${_originLabel(item.origin)}</span>
        ${item.contractId ? '<span class="agent-measuring">📊 Measuring impact…</span>' : ''}
        <span class="agent-time">${_timeAgo(item.updatedAt)}</span>
      </div>
      ${item.status === 'completed' || item.status === 'executing' ? `<div class="agent-card-actions"><button class="btn btn-rollback" onclick="window.agentRollback('${esc(item.id)}')">${t('agent.action.rollback')}</button></div>` : ''}
    </div>`
    )
    .join('\n');

  return `<div class="agent-inflight-list">${cards}</div>`;
}

// ── Section: Wins Ledger ─────────────────────────────────────────────────

function _buildWinsLedger(ledger, cumulativeImpact) {
  if (!ledger || ledger.length === 0) {
    return `<div class="agent-empty">${t('agent.empty.ledger')}</div>`;
  }

  const summaryHtml = cumulativeImpact
    ? `<div class="agent-wins-summary">
        <div class="wins-stat wins-stat--positive">
          <span class="wins-number">${cumulativeImpact.positiveCount}</span>
          <span class="wins-label">${t('agent.impact.positive')}</span>
        </div>
        <div class="wins-stat wins-stat--neutral">
          <span class="wins-number">${cumulativeImpact.neutralCount}</span>
          <span class="wins-label">${t('agent.impact.neutral')}</span>
        </div>
        <div class="wins-stat wins-stat--negative">
          <span class="wins-number">${cumulativeImpact.negativeCount}</span>
          <span class="wins-label">${t('agent.impact.negative')}</span>
        </div>
        <div class="wins-stat wins-stat--total">
          <span class="wins-number">${_impactArrow(cumulativeImpact.totalClicksGained)}</span>
          <span class="wins-label">clicks/mo total</span>
        </div>
      </div>`
    : '';

  const rows = ledger
    .slice(0, 20)
    .map(
      (entry) => `
    <tr>
      <td>${esc(entry.title || entry.agentAction)}</td>
      <td>${esc(entry.insightType || '')}</td>
      <td>${entry.outcome ? `<span class="outcome-${entry.outcome.classification}">${esc(entry.outcome.classification)}</span>` : '—'}</td>
      <td>${_impactArrow(entry.outcome?.actualDelta)}</td>
      <td>${_timeAgo(entry.completedAt)}</td>
    </tr>`
    )
    .join('\n');

  return `
    ${summaryHtml}
    <table class="agent-ledger-table">
      <thead>
        <tr>
          <th>Action</th>
          <th>Type</th>
          <th>Outcome</th>
          <th>Impact</th>
          <th>When</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

// ── Section: Trust Ladder ─────────────────────────────────────────────

const TRUST_LEVELS = [
  {
    key: 'manual',
    label: 'Manual',
    icon: '\ud83d\udc41\ufe0f',
    desc: 'Show me',
    detail: 'Recommendations only. You act on them yourself.',
    threshold: 0,
  },
  {
    key: 'guided',
    label: 'Guided',
    icon: '\ud83e\uddf0',
    desc: 'Help me',
    detail: 'One-click fix buttons. Approve each action individually.',
    threshold: 1,
  },
  {
    key: 'batch',
    label: 'Batch',
    icon: '\u26a1',
    desc: 'Fix these',
    detail: 'Approve groups of similar fixes at once.',
    threshold: 5,
  },
  {
    key: 'autonomous',
    label: 'Autonomous',
    icon: '\ud83e\udd16',
    desc: 'Handle it',
    detail: 'Low-risk actions auto-execute. Weekly digest of changes.',
    threshold: 15,
  },
];

function _deriveTrustLevel(impact, policy) {
  // If policy explicitly sets approval mode, map it
  const mode = policy?.approvalMode || 'manual';
  if (mode === 'full_auto') {
    return 3;
  }
  if (mode === 'semi_auto') {
    return 2;
  }

  // Otherwise derive from success history
  const successes = impact?.positiveCount || 0;
  if (successes >= 15) {
    return 3;
  }
  if (successes >= 5) {
    return 2;
  }
  if (successes >= 1) {
    return 1;
  }
  return 0;
}

function _buildTrustLadder(impact, policy) {
  const currentLevel = _deriveTrustLevel(impact, policy);
  const successes = impact?.positiveCount || 0;
  const nextLevel = currentLevel < 3 ? TRUST_LEVELS[currentLevel + 1] : null;
  const remaining = nextLevel ? Math.max(0, nextLevel.threshold - successes) : 0;

  const stepsHtml = TRUST_LEVELS.map((level, idx) => {
    const isActive = idx === currentLevel;
    const isUnlocked = idx <= currentLevel;
    const cls = isActive
      ? 'tl-step tl-step--active'
      : isUnlocked
        ? 'tl-step tl-step--unlocked'
        : 'tl-step tl-step--locked';
    return `<div class="${cls}">
      <div class="tl-step-marker">${isUnlocked ? level.icon : '\ud83d\udd12'}</div>
      <div class="tl-step-info">
        <span class="tl-step-label">${esc(level.label)}</span>
        <span class="tl-step-desc">${esc(level.desc)}</span>
      </div>
      ${isActive ? '<span class="tl-current-badge">Current</span>' : ''}
    </div>`;
  }).join('<div class="tl-connector"></div>');

  const progressHtml = nextLevel
    ? `<div class="tl-progress">
      <span class="tl-progress-text">${remaining} more successful fix${remaining !== 1 ? 'es' : ''} to unlock <strong>${esc(nextLevel.label)}</strong></span>
      <div class="tl-progress-bar"><div class="tl-progress-fill" style="width:${Math.min(100, Math.round(((successes - TRUST_LEVELS[currentLevel].threshold) / (nextLevel.threshold - TRUST_LEVELS[currentLevel].threshold)) * 100))}%"></div></div>
    </div>`
    : `<div class="tl-progress"><span class="tl-progress-text">\u2705 Maximum trust level reached</span></div>`;

  return `<div class="trust-ladder">
    <div class="tl-steps">${stepsHtml}</div>
    ${progressHtml}
    <p class="tl-hint">${esc(TRUST_LEVELS[currentLevel].detail)}</p>
  </div>`;
}

// ── Section: Operating Mode ──────────────────────────────────────────────

const _MODE_ORDER = [
  OPERATING_MODES.ESSENTIAL,
  OPERATING_MODES.SURVIVAL,
  OPERATING_MODES.SUSTENANCE,
  OPERATING_MODES.GROWTH,
];

function _modeCopy(mode, field) {
  const key = `agent.operatingMode.mode.${mode}.${field}`;
  const resolved = t(key);
  if (resolved && resolved !== key) {
    return resolved;
  }
  const profile = MODE_PROFILES[mode];
  if (!profile) {
    return '';
  }
  return field === 'label' ? profile.label : profile.summary;
}

function _sourceCopy(source) {
  const key = `agent.operatingMode.source.${source || 'fallback'}`;
  const resolved = t(key);
  return resolved && resolved !== key ? resolved : '';
}

function _buildOperatingModeSection(meta) {
  const activeMode = meta?.operatingMode || null;
  const profile = activeMode ? MODE_PROFILES[activeMode] : null;
  if (!profile) {
    return `<div class="empty-state-card agent-op-mode-empty" role="status">
      <span class="empty-state-icon" aria-hidden="true">⚙️</span>
      <p class="empty-state-body">${esc(t('agent.section.operatingMode.desc'))}</p>
    </div>`;
  }

  const modeLabel = meta.operatingModeLabel || _modeCopy(activeMode, 'label') || profile.label;
  const modeSummary = _modeCopy(activeMode, 'summary') || profile.summary;
  const sourceLabel = _sourceCopy(meta.operatingModeSource);
  const rationale = meta.operatingModeRationale || '';

  const compareRows = _MODE_ORDER.filter((mode) => MODE_PROFILES[mode])
    .map((mode) => {
      const p = MODE_PROFILES[mode];
      const isActive = mode === activeMode;
      const label = _modeCopy(mode, 'label') || p.label;
      const summary = _modeCopy(mode, 'summary') || p.summary;
      const rowAriaLabel = isActive
        ? t('agent.operatingMode.activeRowLabel', { label })
        : '';
      const activeAttrs = isActive
        ? ` aria-current="true"${rowAriaLabel ? ` aria-label="${esc(rowAriaLabel)}"` : ''}`
        : '';
      return `
        <tr class="op-mode-row${isActive ? ' op-mode-row--active' : ''}"${activeAttrs}>
          <th scope="row" class="op-mode-cell op-mode-cell--name">
            <span class="op-mode-name">${esc(label)}</span>
            ${isActive ? `<span class="op-mode-active-pill" aria-hidden="true">${esc(t('agent.operatingMode.current'))}</span>` : ''}
          </th>
          <td class="op-mode-cell op-mode-cell--threshold">${p.minConfidence}%</td>
          <td class="op-mode-cell op-mode-cell--summary">${esc(summary)}</td>
        </tr>`;
    })
    .join('');

  const settingsAria = t('agent.operatingMode.settingsLinkAria');
  const settingsAriaAttr =
    settingsAria && settingsAria !== 'agent.operatingMode.settingsLinkAria'
      ? ` aria-label="${esc(settingsAria)}"`
      : '';

  return `
    <div class="agent-op-mode" role="group" aria-labelledby="op-mode-heading">
      <div class="op-mode-header">
        <div class="op-mode-headline">
          <span class="op-mode-badge" id="op-mode-heading">${esc(modeLabel)}</span>
          <span class="op-mode-summary">${esc(modeSummary)}</span>
        </div>
        <dl class="op-mode-meta">
          <div class="op-mode-meta-row">
            <dt>${esc(t('agent.operatingMode.confidenceThreshold'))}</dt>
            <dd><strong>${profile.minConfidence}%</strong></dd>
          </div>
          ${sourceLabel
      ? `
          <div class="op-mode-meta-row">
            <dt>${esc(t('agent.operatingMode.current'))}</dt>
            <dd title="${esc(rationale)}">${esc(sourceLabel)}</dd>
          </div>`
      : ''
    }
        </dl>
        <p class="op-mode-hint">${esc(t('agent.operatingMode.confidenceHint'))}</p>
      </div>

      <div class="op-mode-compare">
        <h4 class="op-mode-compare-title" id="op-mode-compare-title">${esc(t('agent.operatingMode.compareHeading'))}</h4>
        <table class="op-mode-table" aria-labelledby="op-mode-compare-title">
          <thead>
            <tr>
              <th scope="col">${esc(t('agent.operatingMode.compare.mode'))}</th>
              <th scope="col">${esc(t('agent.operatingMode.confidenceThreshold'))}</th>
              <th scope="col">${esc(t('agent.operatingMode.compare.focus'))}</th>
            </tr>
          </thead>
          <tbody>${compareRows}</tbody>
        </table>
      </div>

      <p class="op-mode-change-hint">
        ${esc(t('agent.operatingMode.changeHint'))}
        <a class="op-mode-settings-link" href="/my/settings"${settingsAriaAttr}>${esc(t('agent.operatingMode.openSettings'))}</a>
      </p>
    </div>`;
}

// ── Section: Automation Policy ───────────────────────────────────────────

function _buildPolicySection(policy) {
  if (!policy) {
    return `<div class="agent-policy-placeholder">
      <p>${t('agent.section.policy.desc')}</p>
      <p class="agent-muted">Automation policy will appear here once configured.</p>
    </div>`;
  }

  const approvalModeKey = `agent.approvalMode.${policy.approvalMode || 'manual'}`;
  const approvalModeLabel = t(approvalModeKey) !== approvalModeKey ? t(approvalModeKey) : 'Manual';

  return `
    <div class="agent-policy">
      <div class="policy-toggle">
        <label class="switch">
          <input type="checkbox" ${policy.enabled ? 'checked' : ''}
            onchange="window.agentTogglePolicy(this.checked)">
          <span class="slider"></span>
        </label>
        <span class="policy-label">${policy.enabled ? t('agent.policy.enabled') : t('agent.policy.disabled')}</span>
      </div>
      <div class="policy-grid">
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.approvalMode')}</span>
          <span class="policy-value">${esc(approvalModeLabel)}</span>
        </div>
        ${policy.quietHoursStart != null
      ? `
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.quietHours')}</span>
          <span class="policy-value">${policy.quietHoursStart}:00 — ${policy.quietHoursEnd}:00</span>
        </div>`
      : ''
    }
        ${policy.dailyLimit
      ? `
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.dailyLimit')}</span>
          <span class="policy-value">${policy.dailyLimit} actions/day</span>
        </div>`
      : ''
    }
        ${policy.cooldownMinutes
      ? `
        <div class="policy-item">
          <span class="policy-key">${t('agent.policy.cooldown')}</span>
          <span class="policy-value">${policy.cooldownMinutes} min</span>
        </div>`
      : ''
    }
      </div>
    </div>`;
}

// ── Client-side JavaScript ───────────────────────────────────────────────

function _buildAgentScript() {
  return `
  <script>
  (function() {
    function _agentFetch(path, method, body) {
      var opts = { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' };
      if (body) opts.body = JSON.stringify(body);
      return fetch('/api/agent/queue/' + path, opts).then(function(r) { return r.json(); });
    }

    window.agentApprove = function(id) {
      _agentFetch(id + '/approve', 'POST').then(function(r) {
        if (r.success || r.ok) {
          var card = document.querySelector('[data-item-id="' + id + '"]');
          if (card) {
            card.classList.add('agent-card--approved');
            card.querySelector('.agent-card-actions').innerHTML =
              '<span class="agent-badge badge-success">Approved — executing</span>';
          }
        }
      });
    };

    window.agentReject = function(id) {
      _agentFetch(id + '/reject', 'POST').then(function(r) {
        if (r.success || r.ok) {
          var card = document.querySelector('[data-item-id="' + id + '"]');
          if (card) card.remove();
        }
      });
    };

    window.agentRollback = function(id) {
      if (!confirm('Rollback this action? The previous state will be restored.')) return;
      _agentFetch(id + '/rollback', 'POST').then(function(r) {
        if (r.success || r.ok) {
          var card = document.querySelector('[data-item-id="' + id + '"]');
          if (card) {
            card.classList.add('agent-card--rolledback');
            card.querySelector('.agent-card-actions').innerHTML =
              '<span class="agent-badge badge-muted">Rolled back</span>';
          }
        }
      });
    };

    window.agentApproveAll = function() {
      var cards = document.querySelectorAll('.agent-card--pending');
      cards.forEach(function(card) {
        var id = card.getAttribute('data-item-id');
        if (id) window.agentApprove(id);
      });
    };

    window.agentDetail = function(id) {
      _agentFetch(id, 'GET').then(function(r) {
        var data = r.data || r;
        var detail = document.getElementById('agent-detail-overlay');
        if (!detail) return;
        detail.innerHTML = '<div class="agent-detail-content">' +
          '<button class="agent-detail-close" onclick="this.parentElement.parentElement.style.display=\\'none\\'">&times;</button>' +
          '<h3>' + (data.title || data.agentAction || 'Details') + '</h3>' +
          '<pre>' + JSON.stringify(data, null, 2) + '</pre>' +
          '</div>';
        detail.style.display = 'flex';
      });
    };

    window.agentTogglePolicy = function(enabled) {
      fetch('/api/v1/automation/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ enabled: enabled }),
      });
    };

    // Load agent data on tab activation
    window._loadAgentData = function() {
      if (window.__agentLoaded) return;
      window.__agentLoaded = true;

      fetch('/api/agent/queue?scope=active', { credentials: 'same-origin' })
        .then(function(r) { return r.json(); })
        .then(function(data) {
          if (!data) return;
          var count = (data.pendingApproval || []).length;
          var dot = document.getElementById('agent-notification-dot-footer');
          if (dot && count > 0) {
            dot.style.display = 'inline-block';
            dot.textContent = count;
          }
        })
        .catch(function() {});
    };
  })();
  </script>`;
}

// ── Styles ───────────────────────────────────────────────────────────────

function _buildAgentStyles() {
  return `
  <style>
  /* ── Agent View ─────────────────────────────── */
  .agent-section { margin-bottom: 2rem; }
  .agent-section-header {
    display: flex; align-items: center; gap: 0.5rem;
    margin-bottom: 0.75rem; padding-bottom: 0.5rem;
    border-bottom: 1px solid var(--border, #e5e7eb);
  }
  .agent-section-title { font-size: 1.05rem; font-weight: 600; }
  .agent-section-desc { font-size: 0.82rem; color: var(--muted, #6b7280); }
  .agent-section-count {
    background: var(--accent, #3b82f6); color: #fff;
    border-radius: 10px; padding: 0.1rem 0.5rem;
    font-size: 0.75rem; font-weight: 600;
  }

  /* Cards */
  .agent-card {
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 8px; padding: 1rem; margin-bottom: 0.75rem;
    transition: border-color 0.2s, opacity 0.3s;
  }
  .agent-card--pending { border-left: 3px solid #f59e0b; }
  .agent-card--inflight { border-left: 3px solid #3b82f6; }
  .agent-card--approved { opacity: 0.7; border-left-color: #22c55e; }
  .agent-card--rolledback { opacity: 0.5; }
  .agent-card-header { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .agent-card-title { font-weight: 600; flex: 1; min-width: 0; }
  .agent-card-desc { font-size: 0.88rem; color: var(--muted, #6b7280); margin: 0.4rem 0; }
  .agent-card-meta {
    display: flex; gap: 0.75rem; font-size: 0.78rem;
    color: var(--muted, #6b7280); margin: 0.4rem 0;
  }
  .agent-card-actions { display: flex; gap: 0.5rem; margin-top: 0.5rem; }
  .agent-pages { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.3rem; }
  .agent-pages code {
    font-size: 0.75rem; background: var(--bg-secondary, #f3f4f6);
    padding: 0.1rem 0.4rem; border-radius: 3px;
  }

  /* Badges */
  .agent-badge {
    font-size: 0.72rem; padding: 0.15rem 0.45rem;
    border-radius: 4px; font-weight: 500; white-space: nowrap;
  }
  .badge-info { background: #dbeafe; color: #1e40af; }
  .badge-warning { background: #fef3c7; color: #92400e; }
  .badge-success { background: #dcfce7; color: #166534; }
  .badge-primary { background: #dbeafe; color: #1d4ed8; }
  .badge-danger { background: #fee2e2; color: #991b1b; }
  .badge-muted { background: #f3f4f6; color: #6b7280; }

  .agent-risk {
    font-size: 0.7rem; padding: 0.1rem 0.35rem;
    border-radius: 3px; font-weight: 500;
  }
  .risk-low { background: #dcfce7; color: #166534; }
  .risk-medium { background: #fef3c7; color: #92400e; }
  .risk-high { background: #fee2e2; color: #991b1b; }

  .severity-dot {
    width: 8px; height: 8px; border-radius: 50%;
    display: inline-block; flex-shrink: 0;
  }

  /* Buttons */
  .agent-card-actions .btn {
    font-size: 0.82rem; padding: 0.35rem 0.8rem;
    border-radius: 5px; border: 1px solid var(--border, #e5e7eb);
    cursor: pointer; background: #fff; transition: all 0.2s;
  }
  .btn-approve { background: #22c55e; color: #fff; border-color: #22c55e; }
  .btn-approve:hover { background: #16a34a; }
  .btn-reject { background: #fff; color: #ef4444; border-color: #ef4444; }
  .btn-reject:hover { background: #fef2f2; }
  .btn-rollback { background: #fff; color: #f59e0b; border-color: #f59e0b; }
  .btn-detail { background: transparent; color: var(--muted, #6b7280); }
  .btn-approve-all {
    width: 100%; padding: 0.5rem; margin-top: 0.5rem;
    background: #22c55e; color: #fff; border: none;
    border-radius: 6px; cursor: pointer; font-weight: 600;
  }

  /* Wins Ledger */
  .agent-wins-summary {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 0.75rem; margin-bottom: 1rem;
  }
  .wins-stat {
    text-align: center; padding: 0.75rem; border-radius: 8px;
    background: var(--bg-secondary, #f9fafb);
  }
  .wins-number { display: block; font-size: 1.4rem; font-weight: 700; }
  .wins-label { font-size: 0.75rem; color: var(--muted, #6b7280); }
  .wins-stat--positive .wins-number { color: #16a34a; }
  .wins-stat--neutral .wins-number { color: #f59e0b; }
  .wins-stat--negative .wins-number { color: #ef4444; }
  .impact-positive { color: #16a34a; font-weight: 600; }
  .impact-negative { color: #ef4444; font-weight: 600; }
  .impact-neutral { color: #6b7280; }
  .outcome-positive { color: #16a34a; font-weight: 500; }
  .outcome-neutral { color: #f59e0b; font-weight: 500; }
  .outcome-negative { color: #ef4444; font-weight: 500; }

  .agent-ledger-table {
    width: 100%; border-collapse: collapse; font-size: 0.85rem;
  }
  .agent-ledger-table th {
    text-align: left; padding: 0.5rem; border-bottom: 2px solid var(--border, #e5e7eb);
    font-weight: 600; font-size: 0.78rem; color: var(--muted, #6b7280);
  }
  .agent-ledger-table td {
    padding: 0.5rem; border-bottom: 1px solid var(--border, #f3f4f6);
  }

  /* Policy */
  .agent-policy { padding: 0.5rem 0; }
  .policy-toggle { display: flex; align-items: center; gap: 0.75rem; margin-bottom: 1rem; }
  .policy-label { font-weight: 500; }
  .policy-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem 1.5rem; }
  .policy-item { display: flex; flex-direction: column; }
  .policy-key { font-size: 0.78rem; color: var(--muted, #6b7280); }
  .policy-value { font-weight: 500; }

  .switch { position: relative; display: inline-block; width: 42px; height: 24px; }
  .switch input { opacity: 0; width: 0; height: 0; }
  .slider {
    position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0;
    background: #ccc; border-radius: 24px; transition: 0.3s;
  }
  .slider:before {
    content: ''; position: absolute; height: 18px; width: 18px;
    left: 3px; bottom: 3px; background: #fff; border-radius: 50%; transition: 0.3s;
  }
  input:checked + .slider { background: #22c55e; }
  input:checked + .slider:before { transform: translateX(18px); }

  /* Empty states */
  .agent-empty {
    padding: 1.5rem; text-align: center;
    color: var(--muted, #6b7280); font-size: 0.9rem;
    background: var(--bg-secondary, #f9fafb); border-radius: 8px;
  }

  .agent-measuring {
    display: inline-flex; align-items: center; gap: 0.3rem;
    color: #3b82f6; font-weight: 500;
  }

  /* Detail overlay */
  #agent-detail-overlay {
    display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    background: rgba(0,0,0,0.4); z-index: 1000;
    justify-content: center; align-items: center;
  }
  .agent-detail-content {
    background: #fff; border-radius: 12px; padding: 1.5rem;
    max-width: 600px; width: 90%; max-height: 80vh; overflow: auto;
    position: relative;
  }
  .agent-detail-close {
    position: absolute; top: 0.5rem; right: 0.75rem;
    background: none; border: none; font-size: 1.5rem; cursor: pointer;
    color: var(--muted, #6b7280);
  }
  .agent-detail-content pre {
    font-size: 0.78rem; background: #f9fafb; padding: 0.75rem;
    border-radius: 6px; overflow: auto; max-height: 50vh;
  }

  /* Trust Ladder */
  .trust-ladder { padding: 0.5rem 0; }
  .tl-steps {
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .tl-step {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.75rem;
    border-radius: 8px;
    transition: all 0.2s;
  }
  .tl-step--active {
    background: color-mix(in srgb, var(--accent, #3b82f6) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent, #3b82f6) 25%, transparent);
  }
  .tl-step--unlocked { opacity: 0.7; }
  .tl-step--locked { opacity: 0.35; }
  .tl-step-marker {
    font-size: 1.2rem;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: var(--bg-secondary, #f9fafb);
    flex-shrink: 0;
  }
  .tl-step--active .tl-step-marker {
    background: var(--accent, #3b82f6);
    color: #fff;
    font-size: 1rem;
  }
  .tl-step-info { display: flex; flex-direction: column; }
  .tl-step-label { font-weight: 600; font-size: 0.9rem; }
  .tl-step-desc { font-size: 0.78rem; color: var(--muted, #6b7280); }
  .tl-current-badge {
    margin-left: auto;
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--accent, #3b82f6);
    padding: 0.1rem 0.5rem;
    border-radius: 10px;
    background: color-mix(in srgb, var(--accent, #3b82f6) 10%, transparent);
  }
  .tl-connector {
    width: 2px;
    height: 12px;
    background: var(--border, #e5e7eb);
    margin-left: 1.1rem;
  }
  .tl-progress {
    margin-top: 0.75rem;
    padding: 0.5rem 0.75rem;
    background: var(--bg-secondary, #f9fafb);
    border-radius: 8px;
  }
  .tl-progress-text { font-size: 0.82rem; color: var(--text-secondary, #4b5563); }
  .tl-progress-bar {
    height: 6px;
    background: var(--border, #e5e7eb);
    border-radius: 3px;
    margin-top: 0.4rem;
    overflow: hidden;
  }
  .tl-progress-fill {
    height: 100%;
    background: var(--accent, #3b82f6);
    border-radius: 3px;
    transition: width 0.4s ease;
  }
  .tl-hint {
    font-size: 0.82rem;
    color: var(--muted, #6b7280);
    margin: 0.5rem 0 0;
    font-style: italic;
  }

  /* Trust Ladder */
  .trust-ladder { padding: 0.5rem 0; }
  .tl-steps {
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .tl-step {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.75rem;
    border-radius: 8px;
    transition: all 0.2s;
  }
  .tl-step--active {
    background: color-mix(in srgb, var(--accent, #3b82f6) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent, #3b82f6) 25%, transparent);
  }
  .tl-step--unlocked { opacity: 0.7; }
  .tl-step--locked { opacity: 0.35; }
  .tl-step-marker {
    font-size: 1.2rem;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: var(--bg-secondary, #f9fafb);
    flex-shrink: 0;
  }
  .tl-step--active .tl-step-marker {
    background: var(--accent, #3b82f6);
    color: #fff;
    font-size: 1rem;
  }
  .tl-step-info { display: flex; flex-direction: column; }
  .tl-step-label { font-weight: 600; font-size: 0.9rem; }
  .tl-step-desc { font-size: 0.78rem; color: var(--muted, #6b7280); }
  .tl-current-badge {
    margin-left: auto;
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--accent, #3b82f6);
    padding: 0.1rem 0.5rem;
    border-radius: 10px;
    background: color-mix(in srgb, var(--accent, #3b82f6) 10%, transparent);
  }
  .tl-connector {
    width: 2px;
    height: 12px;
    background: var(--border, #e5e7eb);
    margin-left: 1.1rem;
  }
  .tl-progress {
    margin-top: 0.75rem;
    padding: 0.5rem 0.75rem;
    background: var(--bg-secondary, #f9fafb);
    border-radius: 8px;
  }
  .tl-progress-text { font-size: 0.82rem; color: var(--text-secondary, #4b5563); }
  .tl-progress-bar {
    height: 6px;
    background: var(--border, #e5e7eb);
    border-radius: 3px;
    margin-top: 0.4rem;
    overflow: hidden;
  }
  .tl-progress-fill {
    height: 100%;
    background: var(--accent, #3b82f6);
    border-radius: 3px;
    transition: width 0.4s ease;
  }
  .tl-hint {
    font-size: 0.82rem;
    color: var(--muted, #6b7280);
    margin: 0.5rem 0 0;
    font-style: italic;
  }

  /* Operating Mode */
  .agent-op-mode {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }
  .op-mode-header {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .op-mode-headline {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.6rem;
  }
  .op-mode-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    background: rgba(59, 130, 246, 0.12);
    color: var(--accent, #3b82f6);
    font-weight: 600;
    font-size: 0.85rem;
    letter-spacing: 0.02em;
  }
  .op-mode-summary {
    font-size: 0.9rem;
    color: var(--fg, #111);
  }
  .op-mode-meta {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.4rem 1rem;
    margin: 0.25rem 0 0;
  }
  .op-mode-meta-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.5rem;
    margin: 0;
  }
  .op-mode-meta-row dt {
    font-size: 0.78rem;
    color: var(--muted, #6b7280);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin: 0;
  }
  .op-mode-meta-row dd {
    margin: 0;
    font-size: 0.9rem;
  }
  .op-mode-hint {
    margin: 0;
    font-size: 0.82rem;
    color: var(--muted, #6b7280);
  }
  .op-mode-compare-title {
    font-size: 0.82rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted, #6b7280);
    margin: 0 0 0.4rem;
  }
  .op-mode-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }
  .op-mode-table thead th {
    text-align: left;
    font-weight: 600;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted, #6b7280);
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid var(--border, #e5e7eb);
  }
  .op-mode-row td {
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--border, #f1f5f9);
    vertical-align: top;
  }
  .op-mode-row--active {
    background: rgba(59, 130, 246, 0.06);
  }
  .op-mode-cell--name {
    font-weight: 600;
    white-space: nowrap;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .op-mode-active-pill {
    display: inline-flex;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: var(--accent, #3b82f6);
    color: #fff;
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 600;
  }
  .op-mode-cell--threshold {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .op-mode-cell--summary {
    color: var(--muted, #6b7280);
  }
  .op-mode-change-hint {
    margin: 0;
    font-size: 0.82rem;
    color: var(--muted, #6b7280);
  }
  .op-mode-settings-link {
    color: var(--accent, #3b82f6);
    text-decoration: none;
    font-weight: 600;
    margin-left: 0.25rem;
    display: inline-block;
    min-height: 2.25rem;
    line-height: 2.25rem;
    padding: 0 0.35rem;
  }
  .op-mode-settings-link:hover,
  .op-mode-settings-link:focus-visible {
    text-decoration: underline;
  }
  .op-mode-settings-link:focus-visible {
    outline: 2px solid var(--accent, #3b82f6);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .op-mode-compare {
    /* Give the table a horizontal scroll buffer when columns get tight
       on narrow viewports, without clipping the active-row highlight. */
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
  .op-mode-table {
    min-width: 0;
  }
  @media (max-width: 640px) {
    .op-mode-cell--summary {
      display: none;
    }
    .op-mode-table {
      font-size: 0.78rem;
    }
    .op-mode-row td,
    .op-mode-table thead th {
      padding: 0.35rem 0.4rem;
    }
  }
  @media (max-width: 480px) {
    .op-mode-headline {
      flex-direction: column;
      align-items: flex-start;
      gap: 0.3rem;
    }
    .op-mode-meta {
      grid-template-columns: 1fr;
    }
    .op-mode-meta-row {
      justify-content: flex-start;
      gap: 0.4rem;
    }
    .op-mode-badge {
      font-size: 0.8rem;
    }
    .op-mode-summary {
      font-size: 0.85rem;
    }
    .op-mode-active-pill {
      font-size: 0.62rem;
    }
    .op-mode-cell--name {
      white-space: normal;
    }
  }
  </style>`;
}

// ── Main builder ─────────────────────────────────────────────────────────

/**
 * Build the Agent tab view.
 *
 * @param {object} d — cockpit data bundle
 * @param {object[]} [d.agentQueue] — active queue items
 * @param {object[]} [d.agentLedger] — wins ledger entries
 * @param {object} [d.agentCumulativeImpact] — computed cumulative impact
 * @param {object} [d.automationPolicy] — tenant automation policy
 * @returns {string} HTML
 */
export function buildAgentView(d) {
  const queue = d.agentQueue || [];
  const ledger = d.agentLedger || [];
  const impact = d.agentCumulativeImpact || null;
  const policy = d.automationPolicy || null;
  const meta = d.meta || null;

  const pending = queue.filter((i) => i.status === 'pending_approval');
  const inFlight = queue.filter((i) =>
    ['auto_approved', 'approved', 'executing', 'completed'].includes(i.status)
  );

  // Compute recent wins (measured in last 7 days) for notification
  const recentWins = ledger.filter(
    (e) => e.completedAt && Date.now() - e.completedAt < 7 * 86400000
  );
  const notificationCount = pending.length + recentWins.length;

  return `
    <div class="view" id="view-agent" aria-hidden="true">
      ${_buildAgentStyles()}

      ${notificationCount > 0
      ? `<script>
      (function() {
        var dot = document.getElementById('agent-notification-dot-footer');
        if (dot) { dot.style.display = 'inline-block'; dot.textContent = '${notificationCount}'; }
      })();
      </script>`
      : ''
    }

      <div class="agent-header" style="margin-bottom:1.5rem;">
        <h2 style="font-size:1.2rem;font-weight:700;margin:0;">${t('agent.heading')}</h2>
        <p style="color:var(--muted,#6b7280);font-size:0.88rem;margin:0.25rem 0 0;">${t('agent.subheading')}</p>
      </div>

      <!-- Pending Approval -->
      <div class="agent-section">
        <div class="agent-section-header">
          <span class="agent-section-title">${t('agent.section.pendingApproval')}</span>
          ${pending.length > 0 ? `<span class="agent-section-count">${pending.length}</span>` : ''}
        </div>
        ${_buildPendingSection(pending)}
      </div>

      <!-- In Flight -->
      <div class="agent-section">
        <div class="agent-section-header">
          <span class="agent-section-title">${t('agent.section.inFlight')}</span>
          ${inFlight.length > 0 ? `<span class="agent-section-count">${inFlight.length}</span>` : ''}
        </div>
        ${_buildInFlightSection(inFlight)}
      </div>

      <!-- Wins Ledger -->
      <div class="agent-section">
        <div class="agent-section-header">
          <span class="agent-section-title">${t('agent.section.winsLedger')}</span>
          ${ledger.length > 0 ? `<span class="agent-section-count">${ledger.length}</span>` : ''}
        </div>
        ${_buildWinsLedger(ledger, impact)}
      </div>

      <!-- Trust Ladder -->
      <div class="agent-section">
        <div class="agent-section-header">
          <span class="agent-section-title">Automation Trust Level</span>
        </div>
        ${_buildTrustLadder(impact, policy)}
      </div>

      <!-- Operating Mode -->
      <div class="agent-section">
        <div class="agent-section-header">
          <span class="agent-section-title">${t('agent.section.operatingMode')}</span>
        </div>
        ${_buildOperatingModeSection(meta)}
      </div>

      <!-- Automation Policy -->
      <div class="agent-section">
        <div class="agent-section-header">
          <span class="agent-section-title">${t('agent.section.policy')}</span>
        </div>
        ${_buildPolicySection(policy)}
      </div>

      <!-- Detail overlay -->
      <div id="agent-detail-overlay"></div>

      ${_buildAgentScript()}
    </div>`;
}
