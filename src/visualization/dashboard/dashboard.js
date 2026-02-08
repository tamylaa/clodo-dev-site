// Dashboard JavaScript - Interactive functionality for the SEO Analytics Dashboard
/* global Chart */

// ── Tab switching ────────────────────────────────────────────────
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    const parent = tab.closest('.section');
    parent.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    parent.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    const target = document.getElementById(tab.dataset.tab);
    if (target) target.classList.add('active');
  });
});

// ── Collapsible sections (universal — every section title) ──────
function toggleSection(titleEl) {
  const body = titleEl.nextElementSibling;
  if (!body || !body.classList.contains('section-body')) return;
  const isCollapsed = body.classList.contains('collapsed');
  if (isCollapsed) {
    body.classList.remove('collapsed');
    body.style.maxHeight = body.scrollHeight + 'px';
    titleEl.classList.remove('collapsed');
    setTimeout(() => { body.style.maxHeight = 'none'; }, 300);
  } else {
    body.style.maxHeight = body.scrollHeight + 'px';
    requestAnimationFrame(() => {
      body.classList.add('collapsed');
      titleEl.classList.add('collapsed');
    });
  }
}

// Also support old collapsible-trigger class
document.querySelectorAll('.collapsible-trigger').forEach(trigger => {
  trigger.addEventListener('click', () => {
    const targetId = trigger.dataset.collapse;
    const body = document.getElementById(targetId);
    if (!body) return;
    const isCollapsed = body.classList.contains('collapsed');
    if (isCollapsed) {
      body.classList.remove('collapsed');
      body.style.maxHeight = body.scrollHeight + 'px';
      trigger.classList.remove('collapsed');
    } else {
      body.style.maxHeight = body.scrollHeight + 'px';
      requestAnimationFrame(() => {
        body.classList.add('collapsed');
        trigger.classList.add('collapsed');
      });
    }
  });
});

// ── Content audit expand/collapse ────────────────────────────────
document.querySelectorAll('.content-audit-header').forEach(header => {
  header.addEventListener('click', () => {
    const body = header.nextElementSibling;
    const chevron = header.querySelector('.chevron');
    if (!body) return;
    body.classList.toggle('open');
    if (chevron) chevron.classList.toggle('open');
  });
});

// ── Insight filtering ────────────────────────────────────────────
function filterInsights(severity) {
  // Update filter buttons
  document.querySelectorAll('.action-plan-filters .filter-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.filter === severity);
  });
  // Filter cards
  document.querySelectorAll('#action-plan-list .insight-card').forEach(card => {
    if (severity === 'all') {
      card.style.display = '';
    } else {
      card.style.display = card.classList.contains('severity-' + severity) ? '' : 'none';
    }
  });
}

function searchInsights(query) {
  const q = query.toLowerCase();
  document.querySelectorAll('#action-plan-list .insight-card').forEach(card => {
    card.style.display = card.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
  // Reset filter buttons
  document.querySelectorAll('.action-plan-filters .filter-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.filter === 'all');
  });
}

// ── Copy to clipboard ────────────────────────────────────────────
function copyText(text, btn) {
  navigator.clipboard.writeText(text).then(() => {
    const original = btn.textContent;
    btn.textContent = '✓ Copied';
    setTimeout(() => { btn.textContent = original; }, 1500);
  }).catch(() => {
    // Fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    const original = btn.textContent;
    btn.textContent = '✓ Copied';
    setTimeout(() => { btn.textContent = original; }, 1500);
  });
}

// ── Content Crawl Trigger (no token needed from dashboard) ─────
async function triggerContentCrawl() {
  // Find button by onclick attribute or use event target
  const btn = event?.target || document.querySelector('button[onclick*="triggerContentCrawl"]');
  if (!btn) { alert('Could not find scan button'); return; }
  
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Scanning...';

  try {
    const resp = await fetch('/dashboard/crawl-content', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!resp.ok) {
      throw new Error('HTTP ' + resp.status + ': ' + resp.statusText);
    }
    
    const result = await resp.json();

    if (result.success) {
      btn.textContent = '✅ ' + (result.pagesAnalyzed || 0) + ' pages scanned! Reloading...';
      btn.style.background = '#dcfce7';
      btn.style.color = '#16a34a';
      btn.style.borderColor = '#bbf7d0';
      setTimeout(() => location.reload(), 2000);
    } else {
      throw new Error(result.error || 'Unknown error');
    }
  } catch (e) {
    alert('Scan failed: ' + e.message);
    btn.disabled = false;
    btn.textContent = originalText;
    console.error('Scan error:', e);
  }
}

// ── Reset Data ───────────────────────────────────────────────────
function openResetModal() {
  document.getElementById('reset-modal').classList.add('open');
}

function closeResetModal() {
  document.getElementById('reset-modal').classList.remove('open');
  document.getElementById('reset-status').style.display = 'none';
}

async function executeReset() {
  const scopes = Array.from(document.querySelectorAll('input[name="reset-scope"]:checked')).map(c => c.value);
  if (scopes.length === 0) { alert('Select at least one category to reset.'); return; }

  if (!confirm('Are you sure you want to reset the selected data? This cannot be undone.')) return;

  const statusEl = document.getElementById('reset-status');
  const btn = document.getElementById('reset-confirm-btn');
  if (!statusEl || !btn) { alert('Modal elements not found'); return; }
  
  btn.disabled = true;
  statusEl.style.display = 'block';
  statusEl.textContent = '⏳ Resetting...';
  statusEl.style.color = 'var(--text-light)';

  try {
    const resp = await fetch('/dashboard/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scopes })
    });
    
    if (!resp.ok) {
      throw new Error('HTTP ' + resp.status + ': ' + resp.statusText);
    }
    
    const result = await resp.json();

    if (result.success) {
      statusEl.textContent = '✅ Reset complete! ' + (result.deleted || 0) + ' items removed. Reloading...';
      statusEl.style.color = '#16a34a';
      setTimeout(() => location.reload(), 2000);
    } else {
      throw new Error(result.error || 'Unknown error');
    }
  } catch (e) {
    statusEl.textContent = '❌ Reset failed: ' + e.message;
    statusEl.style.color = '#dc2626';
    btn.disabled = false;
    console.error('Reset error:', e);
  }
}

// Close modal on overlay click (with safe initialization)
function initializeModals() {
  const resetModal = document.getElementById('reset-modal');
  if (resetModal) {
    resetModal.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeResetModal();
    });
  }
}

// Initialize modals when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeModals);
} else {
  initializeModals();
}

// ── Toggle dark/light theme ──────────────────────────────────────
function toggleTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const newTheme = isDark ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', newTheme);
  localStorage.setItem('dashboard-theme', newTheme);
}

// Initialize theme from localStorage
function initializeTheme() {
  const savedTheme = localStorage.getItem('dashboard-theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
}
initializeTheme();

// ── Recommendation lifecycle actions ─────────────────────────────
async function recAction(action, recId, btn) {
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳...';

  // Find the parent card (works for both .action-item and .insight-card)
  const card = btn.closest('.action-item') || btn.closest('.insight-card');
  const cardTitle = card ? (card.querySelector('.action-title') || card.querySelector('.insight-title'))?.textContent : '';

  try {
    let body = {};
    if (action === 'complete') {
      const notes = prompt('Completion notes (what did you do?):');
      if (notes === null) { btn.disabled = false; btn.textContent = originalText; return; }
      body = { notes };
    } else if (action === 'dismiss') {
      const reason = prompt('Why are you dismissing this? (e.g. not relevant, already done, too complex)');
      if (reason === null) { btn.disabled = false; btn.textContent = originalText; return; }
      body = { reason };
    } else if (action === 'start') {
      const desc = prompt('Brief description of what you plan to do (optional):') || 'Started from dashboard';
      body = { description: desc, title: cardTitle };
    }

    const resp = await fetch('/dashboard/actions/' + action + '/' + recId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    
    if (!resp.ok) {
      throw new Error('HTTP ' + resp.status + ': ' + resp.statusText);
    }
    
    const result = await resp.json();

    if (result.success) {
      // Update the card visually
      if (card) {
        const badge = card.querySelector('.rec-status-badge');
        const statusMap = { start: 'acted', complete: 'completed', dismiss: 'dismissed' };
        const labelMap = { start: '🔧 In Progress', complete: '✅ Completed', dismiss: '⏭ Dismissed' };
        const newStatus = statusMap[action];

        if (badge) {
          badge.className = 'rec-status-badge rec-status-' + newStatus;
          badge.textContent = labelMap[action];
        }
        card.dataset.recStatus = newStatus;

        // Update buttons
        const bar = card.querySelector('.rec-lifecycle-bar');
        if (bar) {
          if (action === 'complete') {
            bar.innerHTML = '<span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact will be measured at 7, 14, and 28 days</span>';
            card.style.opacity = '0.7';
          } else if (action === 'dismiss') {
            bar.innerHTML = '<span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ' + escHtmlJS(body.reason || 'not specified') + '</span>';
            card.style.opacity = '0.7';
          } else if (action === 'start') {
            bar.innerHTML = '<button class="rec-btn rec-btn-progress" onclick="recAddNote(\'' + recId + '\', this)">📝 Add Note</button>' +
              '<button class="rec-btn rec-btn-complete" onclick="recAction(\'complete\', \'' + recId + '\', this)">✅ Mark Complete</button>' +
              '<button class="rec-btn rec-btn-dismiss" onclick="recAction(\'dismiss\', \'' + recId + '\', this)">⏭ Dismiss</button>';
          }
        }

        if (result.message) {
          const msg = document.createElement('div');
          msg.style.cssText = 'font-size: 0.8rem; color: #15803d; padding: 0.5rem; background: #f0fdf4; border-radius: 6px; margin-top: 0.5rem;';
          msg.textContent = '✓ ' + result.message;
          card.appendChild(msg);
          setTimeout(() => msg.remove(), 5000);
        }
      }
    } else {
      alert('Action failed: ' + (result.error || 'Unknown error'));
      btn.disabled = false;
      btn.textContent = originalText;
    }
  } catch (e) {
    alert('Error: ' + e.message);
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

async function recAddNote(recId, btn) {
  const note = prompt('Add a progress note:');
  if (!note) return;

  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳...';

  try {
    const resp = await fetch('/dashboard/actions/progress/' + recId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note })
    });
    
    if (!resp.ok) {
      throw new Error('HTTP ' + resp.status + ': ' + resp.statusText);
    }
    
    const result = await resp.json();

    if (result.success) {
      // Add note to the card (works for both .action-item and .insight-card)
      const card = btn.closest('.action-item') || btn.closest('.insight-card');
      let notesContainer = card.querySelector('.rec-progress-notes');
      if (!notesContainer) {
        notesContainer = document.createElement('div');
        notesContainer.className = 'rec-progress-notes';
        notesContainer.innerHTML = '<div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>';
        const outcome = card.querySelector('.action-outcome') || card.querySelector('.insight-evidence');
        if (outcome) { outcome.after(notesContainer); }
        else {
          const steps = card.querySelector('.action-steps') || card.querySelector('.insight-actions');
          if (steps) steps.after(notesContainer);
        }
      }
      const noteEl = document.createElement('div');
      noteEl.className = 'rec-progress-note';
      noteEl.innerHTML = '<span class="rec-note-time">just now</span><span>' + escHtmlJS(note) + '</span>';
      notesContainer.appendChild(noteEl);

      btn.disabled = false;
      btn.textContent = originalText;
    } else {
      alert('Failed to add note: ' + (result.error || 'Unknown'));
      btn.disabled = false;
      btn.textContent = originalText;
    }
  } catch (e) {
    alert('Error: ' + e.message);
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

function escHtmlJS(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ── Load recommendation lifecycle summary ────────────────────────
async function loadLifecycleSummary() {
  const container = document.getElementById('lifecycle-content');
  if (!container) return;

  try {
    const resp = await fetch('/dashboard/actions/summary');
    if (!resp.ok) {
      throw new Error('HTTP ' + resp.status + ': ' + resp.statusText);
    }
    const data = await resp.json();

    if (!data.success) {
      container.innerHTML = '<p style="color: var(--text-light); padding: 0.5rem 0;">Failed to load lifecycle data: ' + (data.error || 'Unknown error') + '</p>';
      return;
    }

    if (data.totalRecommendations === 0) {
      container.innerHTML = '<p style="color: var(--text-light); padding: 0.5rem 0;">No recommendations tracked yet. Once the AI generates recommendations and you start acting on them, the full lifecycle loop will be visible here.</p>';
      return;
    }

    const sc = data.statusCounts || {};
    const q = data.quality;
    const lifecycle = q?.lifecycle || {};
    const eff = data.effectiveness;

    // Funnel visualization
    const totalRecs = data.totalRecommendations;
    const funnel = [
      { label: 'Generated', count: totalRecs, icon: '🆕' },
      { label: 'Viewed', count: sc.viewed + sc.acted + sc.completed, icon: '👁' },
      { label: 'In Progress', count: sc.acted, icon: '🔧' },
      { label: 'Completed', count: sc.completed, icon: '✅' },
      { label: 'Impact Measured', count: lifecycle.completed || 0, icon: '📊' }
    ];

    let html = '<div style="margin-bottom: 1.5rem;">';
    html += '<div style="font-size: 0.85rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.75rem;">RECOMMENDATION → ACTION → IMPACT → LEARNING LOOP</div>';
    html += '<div class="lifecycle-funnel">';
    funnel.forEach((stage, i) => {
      html += '<div class="funnel-stage' + (stage.count > 0 ? ' funnel-stage-active' : '') + '">';
      html += '<div class="funnel-count">' + stage.count + '</div>';
      html += '<div class="funnel-label">' + stage.icon + ' ' + stage.label + '</div>';
      html += '</div>';
      if (i < funnel.length - 1) html += '<div class="funnel-arrow">→</div>';
    });
    html += '</div>';

    // Dismissal & expiry stats
    if (sc.dismissed > 0 || sc.expired > 0) {
      html += '<div style="font-size: 0.8rem; color: var(--text-light); margin-top: 0.25rem;">';
      if (sc.dismissed) html += '⏭ ' + sc.dismissed + ' dismissed';
      if (sc.dismissed && sc.expired) html += ' · ';
      if (sc.expired) html += '⏰ ' + sc.expired + ' expired';
      html += '</div>';
    }
    html += '</div>';

    // Quality scores (if available)
    if (lifecycle.totalRecommendations > 0) {
      html += '<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.75rem; margin-bottom: 1.5rem;">';
      const metrics = [
        { label: 'Action Rate', value: lifecycle.actionRate?.toFixed(0) + '%', color: lifecycle.actionRate > 30 ? '#15803d' : '#dc2626' },
        { label: 'Completion Rate', value: lifecycle.completionRate?.toFixed(0) + '%', color: lifecycle.completionRate > 20 ? '#15803d' : '#d97706' },
        { label: 'Avg Time to Action', value: lifecycle.avgTimeToAction ? lifecycle.avgTimeToAction.toFixed(1) + 'd' : 'N/A', color: 'var(--text)' },
        { label: 'Avg Time to Complete', value: lifecycle.avgTimeToCompletion ? lifecycle.avgTimeToCompletion.toFixed(1) + 'd' : 'N/A', color: 'var(--text)' }
      ];
      metrics.forEach(m => {
        html += '<div class="kpi-card"><div class="kpi-value" style="color:' + m.color + ';">' + m.value + '</div><div class="kpi-label">' + m.label + '</div></div>';
      });
      html += '</div>';
    }

    // Learning memory status
    if (q?.learningMemory) {
      const lm = q.learningMemory;
      html += '<div style="background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 1rem; font-size: 0.85rem;">';
      html += '<div style="font-weight: 600; margin-bottom: 0.5rem;">🧠 AI Learning Memory</div>';
      html += '<div style="color: var(--text-light);">The AI learns from your actions. ';
      if (lm.topInsight) {
        html += escHtmlJS(lm.topInsight);
      } else {
        html += 'Start completing recommendations to build the learning loop.';
      }
      html += '</div>';
      if (lm.actionabilityScore) {
        html += '<div style="margin-top: 0.5rem;">Actionability score: <strong>' + (lm.actionabilityScore * 100).toFixed(0) + '%</strong></div>';
      }
      html += '</div>';
    }

    // Impact effectiveness
    if (eff?.overall?.total > 0) {
      html += '<div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 1rem; font-size: 0.85rem; margin-top: 0.75rem;">';
      html += '<div style="font-weight: 600; margin-bottom: 0.5rem;">📈 Impact Effectiveness</div>';
      html += '<div>' + eff.overall.successful + ' of ' + eff.overall.total + ' measured recommendations showed positive impact';
      html += ' (' + ((eff.overall.successful / eff.overall.total) * 100).toFixed(0) + '% success rate)</div>';

      if (eff.recentWins?.length > 0) {
        html += '<div style="margin-top: 0.5rem; color: #15803d;">Recent wins: ' + eff.recentWins.slice(0, 3).map(w => escHtmlJS(w.title || w.recommendationId)).join(', ') + '</div>';
      }
      html += '</div>';
    }

    container.innerHTML = html;
  } catch (e) {
    container.innerHTML = '<p style="color: var(--text-light); padding: 0.5rem 0;">Could not load lifecycle data: ' + e.message + '</p>';
    console.warn('Lifecycle load failed:', e);
  }
}

// ── Initialize dashboard with chart data ────────────────────────
function initializeDashboard(chartData) {
  // Validate chart data structure
  if (!chartData) {
    console.warn('No chart data provided to initializeDashboard');
    return;
  }

  // Load lifecycle data on page load
  loadLifecycleSummary();

  // Chart.js interactive charts
  // Scatter Plot
  try {
    const scatterCtx = document.getElementById('scatterChart');
    if (scatterCtx && chartData.scatter?.points?.length > 0) {
      const quadrantColors = {
        QUICK_WINS: 'rgba(34,197,94,0.7)',
        HARVEST: 'rgba(59,130,246,0.7)',
        LONG_SHOTS: 'rgba(245,158,11,0.7)',
        MAINTAIN: 'rgba(107,114,128,0.5)'
      };

      // Group by quadrant
      const datasets = {};
      for (const p of chartData.scatter.points) {
        if (!datasets[p.quadrant]) {
          datasets[p.quadrant] = {
            label: chartData.scatter.quadrants?.[p.quadrant]?.label || p.quadrant,
            data: [],
            backgroundColor: quadrantColors[p.quadrant] || 'rgba(107,114,128,0.5)',
            pointRadius: [],
            pointHoverRadius: []
          };
        }
        datasets[p.quadrant].data.push({ x: p.x, y: p.y, query: p.query, score: p.score });
        datasets[p.quadrant].pointRadius.push(Math.max(4, p.size || 5));
        datasets[p.quadrant].pointHoverRadius.push(Math.max(6, (p.size || 5) + 2));
      }

      new Chart(scatterCtx, {
        type: 'scatter',
        data: { datasets: Object.values(datasets) },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          plugins: {
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const d = ctx.raw;
                  return (d.query || 'Unknown') + ' — Pos: ' + d.y.toFixed(1) + ', Imp: ' + d.x;
                }
              }
            },
            legend: { position: 'top' }
          },
          scales: {
            x: { title: { display: true, text: 'Impressions' }, beginAtZero: true },
            y: { title: { display: true, text: 'Position (lower = better)' }, reverse: true, beginAtZero: true }
          }
        }
      });
    }
  } catch (e) { console.warn('Scatter chart failed:', e); }

  // Category Donut
  try {
    const catCtx = document.getElementById('categoryChart');
    if (catCtx && chartData.distribution?.categories?.length > 0) {
      new Chart(catCtx, {
        type: 'doughnut',
        data: {
          labels: chartData.distribution.categories.map(c => c.name || 'Unknown'),
          datasets: [{
            data: chartData.distribution.categories.map(c => c.count || 0),
            backgroundColor: chartData.distribution.categories.map(c => c.color || '#ccc'),
            borderWidth: 2,
            borderColor: '#fff'
          }]
        },
        options: {
          responsive: true,
          plugins: { legend: { position: 'bottom' } }
        }
      });
    }
  } catch (e) { console.warn('Category chart failed:', e); }

  // Priority Donut
  try {
    const priCtx = document.getElementById('priorityChart');
    if (priCtx && chartData.distribution?.priorities?.length > 0) {
      new Chart(priCtx, {
        type: 'doughnut',
        data: {
          labels: chartData.distribution.priorities.map(p => p.name || 'Unknown'),
          datasets: [{
            data: chartData.distribution.priorities.map(p => p.count || 0),
            backgroundColor: chartData.distribution.priorities.map(p => p.color || '#ccc'),
            borderWidth: 2,
            borderColor: '#fff'
          }]
        },
        options: {
          responsive: true,
          plugins: { legend: { position: 'bottom' } }
        }
      });
    }
  } catch (e) { console.warn('Priority chart failed:', e); }
}