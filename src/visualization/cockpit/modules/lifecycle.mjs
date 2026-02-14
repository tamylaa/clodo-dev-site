/**
 * Cockpit Lifecycle Funnel Module
 */

export function getLifecycleCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // LIFECYCLE FUNNEL
  // ══════════════════════════════════════════════════════════════

  window.loadLifecycleSummary = function() {
    var section = document.getElementById('lifecycle-section');
    var content = document.getElementById('lifecycle-content');
    if (section.style.display !== 'none') {
      section.style.display = 'none';
      return;
    }
    content.innerHTML = '<p class="help-text">Loading lifecycle data…</p>';
    section.style.display = '';

    fetch('/dashboard/actions/summary').then(function(r) { return r.json(); }).then(function(data) {
      if (!data.success) { content.innerHTML = '<p class="help-text">No lifecycle data yet.</p>'; return; }
      var s = data.statusCounts || {};
      var total = data.totalRecommendations || 0;
      var stages = [
        { label: 'Generated', count: s.generated || total || 0 },
        { label: 'Viewed', count: s.viewed || 0 },
        { label: 'In Progress', count: s.acted || 0 },
        { label: 'Completed', count: s.completed || 0 },
        { label: 'Dismissed', count: s.dismissed || 0 }
      ];
      var maxCount = Math.max.apply(null, stages.map(function(st) { return st.count; })) || 1;
      var html = '<div class="lifecycle-funnel">';
      stages.forEach(function(st) {
        var pct = Math.round(st.count / maxCount * 100);
        html += '<div class="lf-row"><span class="lf-label">' + st.label + '</span>';
        html += '<div class="lf-bar-track"><div class="lf-bar-fill" style="width:' + pct + '%"></div></div>';
        html += '<span class="lf-count">' + st.count + '</span></div>';
      });
      html += '</div>';
      var actionRate = total > 0 ? Math.round(((s.acted || 0) + (s.completed || 0)) / total * 100) : 0;
      var completionRate = total > 0 ? Math.round((s.completed || 0) / total * 100) : 0;
      if (actionRate > 0 || completionRate > 0) {
        html += '<div class="lf-kpis">';
        html += '<span class="lf-kpi"><strong>' + actionRate + '%</strong> Action Rate</span>';
        html += '<span class="lf-kpi"><strong>' + completionRate + '%</strong> Completion Rate</span>';
        html += '<span class="lf-kpi"><strong>' + total + '</strong> Total Recommendations</span>';
        html += '</div>';
      }
      var eff = data.effectiveness;
      if (eff && eff.overall && eff.overall.total > 0) {
        html += '<div class="lf-effectiveness">';
        html += '<h4 style="margin:var(--space-md) 0 var(--space-sm);font-size:var(--text-sm)">Impact Effectiveness</h4>';
        html += '<span class="lf-kpi"><strong>' + eff.overall.successRate + '%</strong> Success Rate</span>';
        html += '<span class="lf-kpi"><strong>' + eff.overall.total + '</strong> Impacts Measured</span>';
        if (eff.recentWins && eff.recentWins.length > 0) {
          html += '<div style="margin-top:var(--space-sm)">';
          eff.recentWins.slice(0, 3).forEach(function(w) {
            html += '<div class="lf-win">' + escH(w.narrative || w.title) + '</div>';
          });
          html += '</div>';
        }
        html += '</div>';
      }
      content.innerHTML = html;
    }).catch(function() {
      content.innerHTML = '<p class="help-text">Failed to load lifecycle data.</p>';
    });
  };
`;
}
