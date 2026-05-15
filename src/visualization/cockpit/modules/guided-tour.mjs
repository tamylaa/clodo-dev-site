/**
 * Guided Tour Module — Interactive overlay for demo cockpit
 *
 * Shows a 4-step tooltip tour highlighting the Pulse, Action, Explore,
 * and AI tabs when the cockpit is in demo mode (no authenticated user).
 *
 * Features:
 *   - "Skip tour" button, dismissal persisted in localStorage
 *   - Adaptive tooltip positioning (above/below depending on viewport)
 *   - Mobile-friendly with responsive sizing
 *   - Keyboard support: Enter/Space to advance, Escape to dismiss
 *   - Spotlight overlay highlighting the active tab
 *
 * @module guided-tour
 */

export function getGuidedTourCode() {
  return `
// ═══════════════════════════════════════════════════════════════════════════
// GUIDED TOUR — Demo cockpit interactive walkthrough
// ═══════════════════════════════════════════════════════════════════════════

(function initGuidedTour() {
  // Only show for unauthenticated (demo) cockpit
  if (D.authContext && D.authContext.isAuthenticated) return;
  if (localStorage.getItem('cockpit-tour-dismissed')) return;

  var ALL_STEPS = [
    {
      target: '#tab-pulse',
      view: 'pulse',
      title: 'Overview',
      text: 'This is <strong>Overview</strong> — your weekly headline. One glance tells you what changed and why it matters.',
      icon: '\\u25C9'
    },
    {
      target: '#tab-action',
      view: 'action',
      title: 'Work',
      text: '<strong>Work</strong> shows today\\u2019s tasks and agent activity. Fix issues, approve agent actions, and track impact.',
      icon: '\\u26A1'
    },
    {
      target: '#tab-explore',
      view: 'explore',
      title: 'Deep Dive',
      text: '<strong>Deep Dive</strong> is your analysis lab — keywords, pages, AI forecasts, content rewrites, and growth paths.',
      icon: '\\uD83D\\uDD0D'
    }
  ];

  // In shared views, only show tour steps for tabs that exist in the share scopes
  var TOUR_STEPS = ALL_STEPS;
  if (D.authContext && D.authContext.isSharedView && D.authContext.shareScopes) {
    var scopeViews = D.authContext.shareScopes.map(function(s) {
      return s.indexOf(':') !== -1 ? s.split(':')[0] : s;
    });
    TOUR_STEPS = ALL_STEPS.filter(function(step) {
      return scopeViews.indexOf(step.view) !== -1;
    });
  }
  if (TOUR_STEPS.length === 0) return;

  let currentStep = 0;
  let userSelectedView = false;

  function getActiveView() {
    var active = document.querySelector('.view.active');
    if (!active || !active.id) {
      return null;
    }
    return String(active.id).replace(/^view-/, '');
  }

  // ── Create overlay elements ──
  const overlay = document.createElement('div');
  overlay.id = 'tour-overlay';
  overlay.innerHTML = '<div class="tour-backdrop"></div>';
  document.body.appendChild(overlay);

  const tooltip = document.createElement('div');
  tooltip.id = 'tour-tooltip';
  tooltip.setAttribute('role', 'dialog');
  tooltip.setAttribute('aria-label', 'Guided tour');
  document.body.appendChild(tooltip);

  // ── Inject styles ──
  const style = document.createElement('style');
  style.textContent = \`
    .tour-backdrop {
      position: fixed; inset: 0; z-index: 9998;
      background: rgba(0,0,0,0.6);
      transition: opacity 0.3s ease;
    }
    #tour-tooltip {
      position: fixed; z-index: 10000;
      background: #1e293b; border: 1px solid #3b82f6;
      border-radius: 12px; padding: 1rem 1.25rem;
      max-width: 320px; width: calc(100vw - 32px);
      box-shadow: 0 12px 40px rgba(0,0,0,0.5);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: #e2e8f0;
      animation: tourFadeIn 0.3s ease;
      transition: top 0.3s ease, left 0.3s ease;
    }
    #tour-tooltip .tour-step-icon {
      font-size: 1.5rem; margin-bottom: 0.25rem;
    }
    #tour-tooltip .tour-step-title {
      font-size: 0.9rem; font-weight: 700; color: #f8fafc;
      margin-bottom: 0.35rem;
    }
    #tour-tooltip .tour-step-text {
      font-size: 0.82rem; color: #cbd5e1; line-height: 1.5;
      margin-bottom: 0.75rem;
    }
    #tour-tooltip .tour-step-text strong { color: #93c5fd; }
    #tour-tooltip .tour-nav {
      display: flex; align-items: center; justify-content: space-between;
      gap: 0.5rem;
    }
    #tour-tooltip .tour-dots {
      display: flex; gap: 4px;
    }
    #tour-tooltip .tour-dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: #475569; transition: background 0.2s;
    }
    #tour-tooltip .tour-dot.active { background: #3b82f6; }
    #tour-tooltip .tour-btn {
      background: #3b82f6; color: #fff; border: none;
      padding: 0.35rem 0.75rem; border-radius: 6px;
      font-size: 0.78rem; font-weight: 600; cursor: pointer;
      transition: background 0.2s;
    }
    #tour-tooltip .tour-btn:hover { background: #2563eb; }
    #tour-tooltip .tour-skip {
      background: none; border: none; color: #64748b;
      font-size: 0.75rem; cursor: pointer; padding: 0.25rem;
      transition: color 0.2s;
    }
    #tour-tooltip .tour-skip:hover { color: #e2e8f0; }
    .tour-highlight {
      position: relative; z-index: 9999 !important;
      box-shadow: 0 0 0 4px rgba(59,130,246,0.5), 0 0 20px rgba(59,130,246,0.3);
      border-radius: 8px;
    }
    #tour-tooltip .tour-arrow {
      position: absolute; width: 12px; height: 12px;
      background: #1e293b; border: 1px solid #3b82f6;
      transform: rotate(45deg);
    }
    #tour-tooltip .tour-arrow.arrow-up {
      top: -7px; border-right: none; border-bottom: none;
    }
    #tour-tooltip .tour-arrow.arrow-down {
      bottom: -7px; border-left: none; border-top: none;
    }
    @keyframes tourFadeIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @media (max-width: 640px) {
      #tour-tooltip {
        max-width: calc(100vw - 24px);
        left: 12px !important; right: 12px;
      }
    }
  \`;
  document.head.appendChild(style);

  function showStep(idx) {
    currentStep = idx;
    const step = TOUR_STEPS[idx];
    const el = document.querySelector(step.target);
    if (!el) { dismissTour(); return; }

    // Remove previous highlights
    document.querySelectorAll('.tour-highlight').forEach(function(h) {
      h.classList.remove('tour-highlight');
    });
    el.classList.add('tour-highlight');

    // Never override a manually selected tab.
    // This avoids racing user navigation/tests where Action/Copilot is selected
    // before the delayed tour starts.
    var activeView = getActiveView();
    if (idx === 0 && activeView && activeView !== step.view) {
      userSelectedView = true;
    }
    if (!userSelectedView && el.dataset && el.dataset.view && window.switchView) {
      window.switchView(el.dataset.view);
    }

    // Position tooltip relative to target
    var rect = el.getBoundingClientRect();
    var spaceBelow = window.innerHeight - rect.bottom;
    var showBelow = spaceBelow > 200;

    var dots = TOUR_STEPS.map(function(_, i) {
      return '<span class="tour-dot' + (i === idx ? ' active' : '') + '"></span>';
    }).join('');

    var isLast = idx === TOUR_STEPS.length - 1;
    tooltip.innerHTML =
      '<div class="tour-arrow ' + (showBelow ? 'arrow-up' : 'arrow-down') + '" style="left:24px;"></div>' +
      '<div class="tour-step-icon">' + step.icon + '</div>' +
      '<div class="tour-step-title">' + step.title + '</div>' +
      '<div class="tour-step-text">' + step.text + '</div>' +
      '<div class="tour-nav">' +
        '<button class="tour-skip" data-action="_tourDismiss">Skip tour</button>' +
        '<div class="tour-dots">' + dots + '</div>' +
        '<button class="tour-btn" data-action="_tourNext">' + (isLast ? 'Done' : 'Next →') + '</button>' +
      '</div>';

    // Position
    var top = showBelow ? rect.bottom + 12 : rect.top - tooltip.offsetHeight - 12;
    tooltip.style.top = Math.max(8, top) + 'px';
    tooltip.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 340)) + 'px';
  }

  function dismissTour() {
    localStorage.setItem('cockpit-tour-dismissed', '1');
    overlay.remove();
    tooltip.remove();
    document.querySelectorAll('.tour-highlight').forEach(function(h) {
      h.classList.remove('tour-highlight');
    });
  }

  window._tourNext = function() {
    if (currentStep < TOUR_STEPS.length - 1) {
      showStep(currentStep + 1);
    } else {
      dismissTour();
    }
  };

  window._tourDismiss = dismissTour;

  // Keyboard support
  document.addEventListener('keydown', function(e) {
    if (!document.getElementById('tour-overlay')) return;
    if (e.key === 'Escape') { dismissTour(); }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      window._tourNext();
    }
  });

  // If the user explicitly changes tabs, keep tour informational only.
  document.addEventListener('click', function(e) {
    var tab = e.target && e.target.closest ? e.target.closest('.nav-tab[data-view]') : null;
    if (tab) {
      userSelectedView = true;
    }
  }, true);

  // Start tour after a short delay for page to settle
  setTimeout(function() { showStep(0); }, 800);
})();
`;
}
