/**
 * Cockpit Lifecycle Funnel Module
 * Now also powers: AI Learning Transparency, Category Effectiveness, Impact Narratives
 */

export function getLifecycleCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // LIFECYCLE FUNNEL + AI LEARNING + EFFECTIVENESS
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

      // Also populate the AI Learning section on the Action tab
      window._renderAILearningPanel(data);
    }).catch(function() {
      content.innerHTML = '<p class="help-text">Failed to load lifecycle data.</p>';
    });
  };

  // ══════════════════════════════════════════════════════════════
  // AI LEARNING PANEL — Auto-load on Action tab visit
  // ══════════════════════════════════════════════════════════════

  window._aiLearnLoaded = false;
  window._loadAILearningOnce = function() {
    if (window._aiLearnLoaded) return;
    window._aiLearnLoaded = true;
    fetch('/dashboard/actions/summary').then(function(r) { return r.json(); }).then(function(data) {
      if (data.success) {
        window._renderAIFeedbackHint(data);
        window._renderAILearningPanel(data);
      }
    }).catch(function() {});
  };

  // ── AI Feedback Hint — 1-line summary above tasks ────────
  window._renderAIFeedbackHint = function(data) {
    var hint = document.getElementById('ai-feedback-hint');
    if (!hint) return;

    var q = data.quality;
    var eff = data.effectiveness;
    var msg = '';

    // Minimum sample threshold — suppress noisy low-n signals
    var totalSamples = (q && q.learningMemory && q.learningMemory.totalSamples) || 0;
    if (totalSamples < 5) { return; } // Too few data points for meaningful signal

    // Build a meaningful 1-liner from the data
    if (q && q.learningMemory && q.learningMemory.topInsight) {
      msg = q.learningMemory.topInsight;
    } else if (eff && eff.recentWins && eff.recentWins.length > 0) {
      msg = 'Your recent actions are showing results — keep going!';
    } else if (q && q.learningMemory && q.learningMemory.overallSuccessRate != null) {
      var rate = q.learningMemory.overallSuccessRate;
      if (rate === 0) {
        return; // 0% with low n is noise — don't show
      } else if (rate < 30) {
        msg = rate + '% of past actions showed impact. Focus on high-confidence tasks first.';
      } else {
        msg = rate + '% of actions showed measurable impact. Your strategy is working.';
      }
    }

    if (!msg) { return; }

    hint.innerHTML = '<span class="afh-icon">💡</span>'
      + '<span class="afh-text">' + escH(msg) + '</span>'
      + '<a class="afh-cta" onclick="document.getElementById(\\'ai-learning-section\\').scrollIntoView({behavior:\\'smooth\\'})">See details ↓</a>';
    hint.style.display = '';
  };

  window._renderAILearningPanel = function(data) {
    var section = document.getElementById('ai-learning-section');
    var container = document.getElementById('ai-learning-content');
    if (!section || !container) return;

    var q = data.quality;
    var eff = data.effectiveness;
    var hasQuality = q && q.learningMemory;
    var hasEff = eff && eff.overall && eff.overall.total > 0;
    if (!hasQuality && !hasEff) { return; } // Nothing to show yet

    // Suppress noisy signals when sample size < 5
    var totalSamples = (q && q.learningMemory && q.learningMemory.totalSamples) || 0;
    var effTotal = (eff && eff.overall && eff.overall.total) || 0;
    if (totalSamples < 5 && effTotal < 5) { return; }

    var html = '';

    // ── AI Learning Transparency ─────────────────────────
    if (hasQuality && totalSamples >= 5) {
      var lm = q.learningMemory;
      html += '<div class="al-card">';
      html += '<div class="al-header"><span class="al-icon">🧠</span><h3>What the AI Learned From Your Actions</h3></div>';
      html += '<div class="al-body">';
      if (lm.topInsight) {
        html += '<p class="al-top-insight">' + escH(lm.topInsight) + '</p>';
      }
      if (lm.actionabilityScore != null) {
        html += '<div class="al-stat-row">';
        html += '<span class="al-stat"><strong>' + lm.actionabilityScore + '%</strong> of recommendations acted on</span>';
        if (lm.overallSuccessRate != null) {
          html += '<span class="al-stat"><strong>' + lm.overallSuccessRate + '%</strong> showed positive impact</span>';
        }
        html += '</div>';
      }

      // Priority calibration warnings
      var priInsights = lm.priorityInsights || [];
      var miscalibrated = priInsights.filter(function(p) { return p.calibration === 'over_prioritized' || p.calibration === 'under_prioritized'; });
      if (miscalibrated.length > 0) {
        html += '<div class="al-calibration">';
        html += '<span class="al-cal-label">⚖️ Priority Calibration:</span>';
        miscalibrated.forEach(function(p) {
          if (p.calibration === 'over_prioritized') {
            html += '<span class="al-cal-warn">"' + p.priority + '" tasks have only ' + p.successRate + '% success — AI is adjusting</span>';
          } else {
            html += '<span class="al-cal-good">"' + p.priority + '" tasks have ' + p.successRate + '% success — outperforms expectations, AI will prioritize more</span>';
          }
        });
        html += '</div>';
      }

      html += '<p class="al-adapt-notice">The AI automatically adjusts its recommendations based on what works for your site.</p>';
      html += '</div></div>';
    }

    // ── Category Effectiveness ───────────────────────────
    if (hasEff && eff.byCategory && Object.keys(eff.byCategory).length > 0) {
      html += '<div class="al-card">';
      html += '<div class="al-header"><span class="al-icon">📊</span><h3>What Works For Your Site</h3></div>';
      html += '<div class="al-body">';
      html += '<div class="ce-grid">';

      var cats = Object.entries(eff.byCategory)
        .sort(function(a, b) { return b[1].successRate - a[1].successRate; });
      cats.forEach(function(entry) {
        var cat = entry[0];
        var stats = entry[1];
        var barColor = stats.successRate >= 60 ? 'var(--success)' : stats.successRate >= 30 ? 'var(--sev-medium)' : 'var(--sev-critical)';
        var catLabel = cat.replace(/_/g, ' ').replace(/\\b[a-z]/g, function(l) { return l.toUpperCase(); });
        html += '<div class="ce-row">';
        html += '<span class="ce-cat">' + escH(catLabel) + '</span>';
        html += '<div class="ce-bar-track"><div class="ce-bar-fill" style="width:' + Math.min(stats.successRate, 100) + '%;background:' + barColor + '"></div></div>';
        html += '<span class="ce-pct">' + stats.successRate + '%</span>';
        html += '<span class="ce-n">n=' + stats.total + '</span>';
        html += '</div>';
      });

      html += '</div></div></div>';
    }

    // ── Recent Impact Narratives ─────────────────────────
    if (hasEff && (eff.recentWins?.length > 0 || eff.recentFailures?.length > 0)) {
      html += '<div class="al-card">';
      html += '<div class="al-header"><span class="al-icon">📈</span><h3>Recent Impact Results</h3></div>';
      html += '<div class="al-body">';

      if (eff.recentWins && eff.recentWins.length > 0) {
        html += '<div class="ir-section">';
        html += '<span class="ir-label ir-wins-label">✅ Actions That Worked</span>';
        eff.recentWins.slice(0, 5).forEach(function(w) {
          html += '<div class="ir-item ir-win">';
          html += '<span class="ir-narrative">' + escH(w.narrative || w.title) + '</span>';
          if (w.measuredAt) {
            var daysAgo = Math.floor((Date.now() - new Date(w.measuredAt).getTime()) / (1000*60*60*24));
            html += '<span class="ir-date">' + daysAgo + 'd ago</span>';
          }
          html += '</div>';
        });
        html += '</div>';
      }

      if (eff.recentFailures && eff.recentFailures.length > 0) {
        html += '<div class="ir-section">';
        html += '<span class="ir-label ir-fail-label">⚠️ No Measurable Impact</span>';
        eff.recentFailures.slice(0, 3).forEach(function(f) {
          html += '<div class="ir-item ir-fail">';
          html += '<span class="ir-narrative">' + escH(f.narrative || f.title) + '</span>';
          html += '</div>';
        });
        html += '</div>';
      }

      html += '</div></div>';
    }

    if (html) {
      container.innerHTML = html;
      section.style.display = '';
    }
  };
`;
}
