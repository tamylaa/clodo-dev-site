/**
 * Outbound Workspace — V2 Control Surface for /my/outbound
 *
 * Real control dashboard that lets users:
 * 1. Choose discovery mode (Platform / Global Pool / Custom)
 * 2. Preview pool matches (if global pool mode)
 * 3. Set cadence (10/25/50/100 per day)
 * 4. See funnel goal gradient (discovered → qualified → sent → engaged)
 * 5. Activate / Pause / Edit state
 *
 * UX Philosophy:
 * - Low cognitive load: show value anchor before asking for commitment
 * - Progressive commitment: one opt-in at a time, each feels like an earned unlock
 * - Goal gradient: partial progress (e.g., "51% of daily batch complete") feels like momentum
 * - One primary action per section: Activate, Edit, Pause (state transitions only)
 * - Reversibility: pause is always one click away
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
    if (status === 'active') return '<span class="status-pill status-pill--active">● Active</span>';
    if (status === 'paused') return '<span class="status-pill status-pill--paused">⏸ Paused</span>';
    return '<span class="status-pill status-pill--inactive">Not activated</span>';
}

/**
 * Discovery mode selector — radio group for Platform / Global Pool / Custom
 */
function discoveryModeSelector(currentMode) {
    const modes = [
        {
            id: 'default',
            label: 'Platform sources',
            desc: 'We continuously discover from ProductHunt, HN, Reddit, and Apollo.',
        },
        {
            id: 'global_pool',
            label: 'Global intelligence pool',
            desc: 'Tap into our shared cross-tenant discovery stream. Filter it to your niche.',
        },
        {
            id: 'custom',
            label: 'Your own data',
            desc: 'Upload a CSV or connect an API feed. Full schema ownership. (Advanced)',
        },
    ];

    return `
      <fieldset class="discovery-mode-selector">
        <legend class="discovery-mode-selector__title">How should we find your prospects?</legend>
        ${modes
            .map(
                (mode) => `
          <label class="discovery-mode-option">
            <input 
              type="radio" 
              name="discovery_mode" 
              value="${escapeHtml(mode.id)}" 
              ${currentMode === mode.id ? 'checked' : ''}
              class="discovery-mode-option__radio"
            />
            <span class="discovery-mode-option__label">${escapeHtml(mode.label)}</span>
            <span class="discovery-mode-option__desc">${escapeHtml(mode.desc)}</span>
          </label>
        `
            )
            .join('')}
      </fieldset>`;
}

/**
 * Cadence chip selector — quick choice of daily pull rates
 */
function cadenceChips(currentCadence = 25) {
    const options = [10, 25, 50, 100];
    return `
      <div class="cadence-chips">
        <span class="cadence-chips__label">Daily cadence:</span>
        <div class="cadence-chips__group">
          ${options
              .map(
                  (opt) => `
            <button 
              type="button" 
              class="cadence-chip ${currentCadence === opt ? 'cadence-chip--active' : ''}" 
              data-cadence="${opt}"
              onclick="document.querySelector('input[name=cadence]').value = ${opt}; this.parentElement.querySelectorAll('.cadence-chip').forEach(b => b.classList.remove('cadence-chip--active')); this.classList.add('cadence-chip--active')"
            >
              ${opt}/day
            </button>
          `
              )
              .join('')}
        </div>
      </div>`;
}

/**
 * Pool preview snapshot — shows matching prospects, capacity, and projection
 */
function poolPreview(summary) {
    const poolQualified = summary.pool_qualified || 0;
    const discoveredClaimed = summary.discovered || 0;
    const cadence = summary.cadence || 25;
    const remaining = Math.max(0, poolQualified - discoveredClaimed);
    const daysUntilExhaust = cadence > 0 ? Math.ceil(remaining / cadence) : 0;
    const nextRefresh = summary.next_refresh_days || 7;

    return `
      <section class="pool-preview">
        <h3 class="pool-preview__title">Your pool snapshot</h3>
        <div class="pool-preview__stats">
          <div class="pool-stat">
            <div class="pool-stat__label">Matching records in global pool</div>
            <div class="pool-stat__value">${escapeHtml(String(poolQualified))}</div>
          </div>
          <div class="pool-stat">
            <div class="pool-stat__label">Already in your pipeline</div>
            <div class="pool-stat__value">${escapeHtml(String(discoveredClaimed))}</div>
          </div>
          <div class="pool-stat">
            <div class="pool-stat__label">Available to activate</div>
            <div class="pool-stat__value">${escapeHtml(String(remaining))}</div>
          </div>
        </div>
        <div class="pool-preview__projection">
          <p>At <strong>${cadence}/day</strong>, your initial batch runs for <strong>${daysUntilExhaust} days</strong>.</p>
          <p>Pool is refreshed weekly — you'll receive top-ups every <strong>${nextRefresh} days</strong>.</p>
        </div>
      </section>`;
}

/**
 * Funnel goal gradient — visual bar chart showing progress through stages
 */
function funnelGoalGradient(summary) {
    const discovered = summary.discovered || 0;
    const qualified = summary.qualified || 0;
    const sent = summary.sent || 0;
    const engaged = summary.engaged || 0;
    const converted = summary.converted || 0;

    // Compute percentages relative to discovered (the widest bucket)
    const max = Math.max(discovered, 1);
    const qualPct = Math.round((qualified / max) * 100);
    const sentPct = Math.round((sent / max) * 100);
    const engagedPct = Math.round((engaged / max) * 100);
    const convertedPct = Math.round((converted / max) * 100);

    return `
      <section class="funnel-gradient">
        <h3 class="funnel-gradient__title">Your prospect journey</h3>
        <div class="funnel-gradient__chart">
          <div class="funnel-stage">
            <div class="funnel-stage__label">Discovered</div>
            <div class="funnel-stage__bar" style="width: 100%">
              <span class="funnel-stage__value">${escapeHtml(String(discovered))}</span>
            </div>
          </div>
          <div class="funnel-stage">
            <div class="funnel-stage__label">Qualified</div>
            <div class="funnel-stage__bar" style="width: ${qualPct}%">
              <span class="funnel-stage__value">${escapeHtml(String(qualified))}</span>
            </div>
          </div>
          <div class="funnel-stage">
            <div class="funnel-stage__label">Sent</div>
            <div class="funnel-stage__bar" style="width: ${sentPct}%">
              <span class="funnel-stage__value">${escapeHtml(String(sent))}</span>
            </div>
          </div>
          <div class="funnel-stage">
            <div class="funnel-stage__label">Engaged</div>
            <div class="funnel-stage__bar" style="width: ${engagedPct}%">
              <span class="funnel-stage__value">${escapeHtml(String(engaged))}</span>
            </div>
          </div>
          <div class="funnel-stage">
            <div class="funnel-stage__label">Converted</div>
            <div class="funnel-stage__bar" style="width: ${convertedPct}%">
              <span class="funnel-stage__value">${escapeHtml(String(converted))}</span>
            </div>
          </div>
        </div>
      </section>`;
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

/**
 * Prompt input for global pool filtering (optional, shows only when mode is global_pool)
 */
function poolPromptSection(currentPrompt = '') {
    return `
      <section class="pool-prompt-section" style="display: none;">
        <h3 class="pool-prompt-section__title">Describe your ideal prospect (optional)</h3>
        <textarea 
          id="outbound-pool-prompt" 
          class="pool-prompt-input" 
          placeholder="e.g., B2B SaaS companies with a blog, fewer than 100 employees"
          maxlength="500"
        >${escapeHtml(currentPrompt)}</textarea>
        <div class="pool-prompt-footer">Leave blank to receive a broad cross-industry sample.</div>
        <button type="button" class="btn btn--secondary" onclick="previewPoolSnapshot()">Preview →</button>
      </section>
      <input type="hidden" name="cadence" value="25" />`;
}

/**
 * Active state display — shows current cadence, capacity, pause button
 */
function activeStateDisplay(summary) {
    const cadence = summary.cadence || 25;
    const discoveredClaimed = summary.discovered || 0;
    const discoveredMax = summary.pool_qualified || 0;
    const remaining = Math.max(0, discoveredMax - discoveredClaimed);
    const pct = discoveredMax > 0 ? Math.round((discoveredClaimed / discoveredMax) * 100) : 0;
    const daysRemaining = cadence > 0 ? Math.ceil(remaining / cadence) : 0;

    return `
      <section class="active-state">
        <div class="active-state__header">
          ${statusPill(summary.status)}
          <span class="active-state__cadence">${cadence}/day</span>
        </div>
        <div class="active-state__progress">
          <div class="progress-label">Received this batch: <strong>${discoveredClaimed} / ${discoveredMax}</strong> <span class="progress-pct">${pct}%</span></div>
          <div class="progress-bar">
            <div class="progress-bar__fill" style="width: ${pct}%"></div>
          </div>
          <div class="progress-note">~${daysRemaining} days remaining</div>
        </div>
        <div class="active-state__next">
          <span class="next-label">Next top-up:</span>
          <span class="next-value">${summary.next_refresh_days || 7} days (pool refresh)</span>
        </div>
      </section>`;
}

/**
 * Next steps footer — link to pending queue and results
 */
function nextStepsFooter(summary, workerUrl, siteParam) {
    return `
      <section class="next-steps">
        <h3 class="next-steps__title">What's next?</h3>
        <div class="next-steps__links">
          <a href="${escapeHtml(workerUrl)}/my/outbound/pending" class="step-link">
            <span class="step-link__icon">📋</span>
            <span class="step-link__text">Review pending queue</span>
            <span class="step-link__note">${summary.pending_count || 0} prospects awaiting action</span>
          </a>
          <a href="${escapeHtml(workerUrl)}/my/outbound/results" class="step-link">
            <span class="step-link__icon">📊</span>
            <span class="step-link__text">View engagement results</span>
            <span class="step-link__note">Opens, clicks, and replies</span>
          </a>
        </div>
      </section>`;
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
          <div class="hero-action-copy__note">Edit your discovery settings below.</div>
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
        const modeRadio = document.querySelector('input[name="discovery_mode"]:checked');
        const discoveryMode = modeRadio ? modeRadio.value : 'default';
        const prompt = document.getElementById('outbound-pool-prompt') ? document.getElementById('outbound-pool-prompt').value : '';
        const cadence = document.querySelector('input[name="cadence"]')?.value || 25;
        
        if (button) { button.disabled = true; button.textContent = 'Activating…'; }
        try {
          const res = await fetch(workerUrl + '/my/outbound/activate' + (siteParam ? '?site=' + encodeURIComponent(siteParam) : ''), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ discovery_mode: discoveryMode, pool_prompt: prompt, cadence: parseInt(cadence) })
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

      function previewPoolSnapshot() {
        const prompt = document.getElementById('outbound-pool-prompt')?.value || '';
        console.log('Preview pool with prompt:', prompt);
        // In V3, this will call an API to fetch matching prospects from the pool
        // For now, just alert the prompt
        alert('Pool preview for: ' + (prompt || '(broad sample)'));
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
      
      // Show/hide pool preview section when discovery mode changes
      document.addEventListener('DOMContentLoaded', function() {
        const modeRadios = document.querySelectorAll('input[name="discovery_mode"]');
        modeRadios.forEach(radio => {
          radio.addEventListener('change', function() {
            const poolSection = document.querySelector('.pool-prompt-section');
            if (poolSection) {
              poolSection.style.display = this.value === 'global_pool' ? 'block' : 'none';
            }
          });
        });
      });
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
    
    /* Discovery mode selector */
    .discovery-mode-selector {
      display: grid;
      gap: 12px;
      margin-bottom: 14px;
      border: none;
      padding: 0;
    }
    .discovery-mode-selector__title {
      margin: 0 0 14px 0;
      font-size: 0.95rem;
      font-weight: 500;
      color: var(--muted);
    }
    .discovery-mode-option {
      display: grid;
      gap: 6px;
      padding: 14px 16px;
      border: 1px solid rgba(148, 163, 184, 0.24);
      border-radius: 12px;
      cursor: pointer;
      background: rgba(2, 6, 23, 0.28);
      transition: all 0.2s ease;
    }
    .discovery-mode-option:hover {
      border-color: rgba(125, 211, 252, 0.4);
      background: rgba(2, 6, 23, 0.42);
    }
    .discovery-mode-option:has(:checked) {
      border-color: #38bdf8;
      background: rgba(56, 189, 248, 0.15);
    }
    .discovery-mode-option__radio {
      width: 20px;
      height: 20px;
      cursor: pointer;
      accent-color: #38bdf8;
    }
    .discovery-mode-option__label {
      font-weight: 500;
      color: var(--text);
      display: block;
    }
    .discovery-mode-option__desc {
      font-size: 0.85rem;
      color: var(--muted);
      display: block;
    }
    
    /* Cadence chips */
    .cadence-chips {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 16px 0;
      flex-wrap: wrap;
    }
    .cadence-chips__label {
      font-weight: 500;
      color: var(--text);
      font-size: 0.9rem;
    }
    .cadence-chips__group {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .cadence-chip {
      padding: 8px 14px;
      border: 1px solid rgba(148, 163, 184, 0.32);
      border-radius: 999px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      font-size: 0.85rem;
      transition: all 0.15s ease;
    }
    .cadence-chip:hover {
      border-color: rgba(125, 211, 252, 0.5);
      color: var(--accent);
    }
    .cadence-chip--active {
      border-color: #38bdf8;
      background: rgba(56, 189, 248, 0.2);
      color: #38bdf8;
      font-weight: 600;
    }
    
    /* Pool preview */
    .pool-preview {
      margin: 16px 0;
      padding: 16px;
      border-radius: 12px;
      background: rgba(2, 6, 23, 0.28);
      border: 1px solid rgba(148, 163, 184, 0.18);
    }
    .pool-preview__title {
      margin: 0 0 12px 0;
      font-size: 0.95rem;
      font-weight: 500;
      color: var(--text);
    }
    .pool-preview__stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 12px;
      margin-bottom: 14px;
    }
    .pool-stat {
      text-align: center;
    }
    .pool-stat__label {
      font-size: 0.8rem;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .pool-stat__value {
      font-size: 1.3rem;
      font-weight: 700;
      color: var(--accent-strong);
    }
    .pool-preview__projection {
      font-size: 0.88rem;
      color: var(--muted);
      line-height: 1.6;
    }
    .pool-preview__projection p {
      margin: 6px 0;
    }
    .pool-preview__projection strong {
      color: var(--text);
    }
    
    /* Pool prompt section */
    .pool-prompt-section {
      margin: 14px 0;
      padding: 16px;
      border-radius: 12px;
      background: rgba(2, 6, 23, 0.2);
    }
    .pool-prompt-section__title {
      margin: 0 0 10px 0;
      font-size: 0.9rem;
      font-weight: 500;
      color: var(--text);
    }
    .pool-prompt-input {
      width: 100%;
      min-height: 80px;
      padding: 12px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.06);
      color: var(--text);
      font-family: inherit;
      font-size: 0.9rem;
      resize: vertical;
    }
    .pool-prompt-input::placeholder {
      color: rgba(229, 238, 252, 0.4);
    }
    .pool-prompt-footer {
      margin: 8px 0 12px 0;
      font-size: 0.8rem;
      color: var(--muted);
    }
    
    /* Funnel goal gradient */
    .funnel-gradient {
      margin: 20px 0;
      padding: 22px;
      border-radius: 18px;
      background: rgba(2, 6, 23, 0.35);
      border: 1px solid rgba(148, 163, 184, 0.12);
    }
    .funnel-gradient__title {
      margin: 0 0 16px 0;
      font-size: 1rem;
      font-weight: 600;
      color: var(--text);
    }
    .funnel-gradient__chart {
      display: grid;
      gap: 14px;
    }
    .funnel-stage {
      display: grid;
      gap: 6px;
    }
    .funnel-stage__label {
      font-size: 0.85rem;
      font-weight: 500;
      color: var(--muted);
    }
    .funnel-stage__bar {
      height: 32px;
      border-radius: 8px;
      background: linear-gradient(90deg, rgba(56, 189, 248, 0.2), rgba(56, 189, 248, 0.08));
      border: 1px solid rgba(56, 189, 248, 0.25);
      display: flex;
      align-items: center;
      padding-left: 12px;
      position: relative;
      overflow: hidden;
    }
    .funnel-stage__bar::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      background: linear-gradient(90deg, rgba(56, 189, 248, 0.4), rgba(56, 189, 248, 0.1));
      width: 100%;
      z-index: -1;
    }
    .funnel-stage__value {
      font-weight: 600;
      color: var(--accent-strong);
      font-size: 0.9rem;
    }
    
    /* Active state display */
    .active-state {
      margin: 18px 0;
      padding: 18px;
      border-radius: 12px;
      background: linear-gradient(180deg, rgba(56, 189, 248, 0.08), rgba(168, 85, 247, 0.06));
      border: 1px solid rgba(56, 189, 248, 0.25);
    }
    .active-state__header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
      flex-wrap: wrap;
    }
    .active-state__cadence {
      font-weight: 600;
      color: var(--accent-strong);
      font-size: 0.95rem;
    }
    .active-state__progress {
      margin-bottom: 12px;
    }
    .progress-label {
      font-size: 0.85rem;
      color: var(--muted);
      margin-bottom: 6px;
    }
    .progress-pct {
      font-weight: 600;
      color: var(--text);
    }
    .progress-bar {
      height: 8px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      overflow: hidden;
    }
    .progress-bar__fill {
      height: 100%;
      background: linear-gradient(90deg, #38bdf8, #0ea5e9);
      border-radius: inherit;
    }
    .progress-note {
      margin-top: 4px;
      font-size: 0.8rem;
      color: var(--muted);
    }
    .active-state__next {
      display: flex;
      gap: 8px;
      font-size: 0.85rem;
    }
    .next-label {
      color: var(--muted);
    }
    .next-value {
      color: var(--text);
      font-weight: 500;
    }
    
    /* Next steps section */
    .next-steps {
      margin: 20px 0;
      padding: 22px;
      border-radius: 18px;
      background: rgba(2, 6, 23, 0.35);
      border: 1px solid rgba(148, 163, 184, 0.12);
    }
    .next-steps__title {
      margin: 0 0 14px 0;
      font-size: 0.95rem;
      font-weight: 600;
      color: var(--text);
    }
    .next-steps__links {
      display: grid;
      gap: 12px;
    }
    .step-link {
      display: grid;
      gap: 8px;
      padding: 14px;
      border-radius: 10px;
      background: rgba(2, 6, 23, 0.3);
      border: 1px solid rgba(148, 163, 184, 0.16);
      text-decoration: none;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .step-link:hover {
      border-color: rgba(125, 211, 252, 0.4);
      background: rgba(2, 6, 23, 0.45);
    }
    .step-link__icon {
      font-size: 1.1rem;
    }
    .step-link__text {
      font-weight: 500;
      color: var(--text);
    }
    .step-link__note {
      font-size: 0.8rem;
      color: var(--muted);
    }
    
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
    
    /* Action button variants */
    .btn, .action-btn {
      padding: 10px 18px;
      border: 1px solid rgba(148, 163, 184, 0.32);
      border-radius: 10px;
      background: transparent;
      color: var(--text);
      cursor: pointer;
      font-weight: 500;
      font-size: 0.9rem;
      transition: all 0.2s ease;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn--secondary, .action-btn--secondary {
      border-color: rgba(125, 211, 252, 0.4);
      color: var(--accent);
    }
    .btn--secondary:hover, .action-btn--secondary:hover {
      border-color: rgba(125, 211, 252, 0.6);
      background: rgba(56, 189, 248, 0.1);
    }
    .btn--primary, .action-btn--primary {
      background: linear-gradient(135deg, rgba(56, 189, 248, 0.3), rgba(56, 189, 248, 0.15));
      border-color: #38bdf8;
      color: #dbeafe;
      font-weight: 600;
    }
    .btn--primary:hover, .action-btn--primary:hover {
      background: linear-gradient(135deg, rgba(56, 189, 248, 0.4), rgba(56, 189, 248, 0.25));
      border-color: #7dd3fc;
    }
    .action-btn--ghost {
      border-color: rgba(148, 163, 184, 0.24);
      color: var(--muted);
      background: transparent;
    }
    .action-btn--ghost:hover {
      border-color: rgba(125, 211, 252, 0.4);
      color: var(--accent);
      background: rgba(56, 189, 248, 0.08);
    }
    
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
        <a href="#discovery-settings">Discovery</a>
        <a href="#outreach">Outreach</a>
        <a href="${escapeHtml(workerUrl)}/my/outbound/pending${siteParam ? `?site=${encodeURIComponent(siteParam)}` : ''}">Queue</a>
      </nav>
    </header>

    ${renderHero(summary, workerUrl, siteParam)}
    
    <!-- Discovery mode selector: low cognitive load, opt-in anchor -->
    <section class="panel" id="discovery-settings">
      <div class="panel-head">
        <div>
          <div class="panel-kicker">Configuration</div>
          <h2>Choose your discovery path</h2>
        </div>
      </div>
      ${discoveryModeSelector(summary.discovery_mode || 'default')}
      
      <!-- Global pool specific: prompt + preview + cadence -->
      ${summary.discovery_mode === 'global_pool' ? poolPromptSection(summary.pool_prompt || '') : ''}
      ${summary.discovery_mode === 'global_pool' ? poolPreview(summary) : ''}
      ${summary.discovery_mode === 'global_pool' ? cadenceChips(summary.cadence || 25) : ''}
    </section>
    
    <!-- Funnel goal gradient: show progress through journey (discovered → qualified → sent → engaged) -->
    ${funnelGoalGradient(summary)}
    
    <!-- Active state display (only when status === active): capacity, next refresh, pause button -->
    ${summary.status === 'active' ? activeStateDisplay(summary) : ''}
    
    <!-- Outreach controls: approval gate, queue link -->
    ${renderNextSteps(summary, workerUrl, siteParam)}
    
    <!-- Next steps: direct path to pending queue + results -->
    ${nextStepsFooter(summary, workerUrl, siteParam)}
  </main>
  ${renderOutboundScript()}
</body>
</html>`;
}