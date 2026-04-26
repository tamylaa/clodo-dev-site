/**
 * Page Detail Panel — Slide-out panel showing all insights, keywords,
 * agent actions, and impact history for a single page URL.
 *
 * Rendered as a hidden modal shell; populated client-side from __COCKPIT_DATA__.
 */
export function buildPageDetailPanel() {
  return `<!-- ═══════ PAGE DETAIL PANEL ═══════ -->
<div class="page-detail-panel" id="page-detail-panel" style="display:none" role="dialog" aria-modal="true" aria-labelledby="pdp-title">
  <div class="pdp-overlay" data-action="closePageDetail"></div>
  <div class="pdp-content">
    <div class="pdp-header">
      <div class="pdp-title-row">
        <h2 id="pdp-title" class="pdp-page-url">Page detail</h2>
        <a id="pdp-external-link" class="pdp-ext" href="#" target="_blank" rel="noopener" title="Open page">↗</a>
      </div>
      <button class="pdp-close" data-action="closePageDetail" aria-label="Close page detail" title="Close">×</button>
    </div>
    <div class="pdp-health-strip" id="pdp-health-strip"></div>
    <div class="pdp-body">
      <section class="pdp-section" id="pdp-metrics"></section>
      <section class="pdp-section" id="pdp-insights"></section>
      <section class="pdp-section" id="pdp-keywords"></section>
      <section class="pdp-section" id="pdp-actions"></section>
    </div>
  </div>
</div>`;
}

/**
 * Client-side JS for the page detail panel.
 * Aggregates data from __COCKPIT_DATA__.ranked by matching pageDetails URLs.
 */
export function getPageDetailPanelJS() {
  return `
(function() {
  'use strict';

  window.openPageDetail = function(pageUrl) {
    var panel = document.getElementById('page-detail-panel');
    if (!panel) return;
    var data = window.__COCKPIT_DATA__;
    if (!data || !data.ranked) return;

    var normUrl = pageUrl.replace(/^https?:\\/\\/[^/]+/, '') || '/';
    var fullUrl = pageUrl;

    // Aggregate all insights that affect this page
    var pageInsights = [];
    var allKeywords = [];
    var agentActions = [];
    (data.ranked || []).forEach(function(item) {
      var pages = item.pageDetails || [];
      var match = pages.find(function(pd) {
        var pdPath = (pd.path || pd.url || '').replace(/^https?:\\/\\/[^/]+/, '');
        return pdPath === normUrl || pd.url === pageUrl;
      });
      if (match) {
        pageInsights.push({
          id: item.id,
          title: item.title,
          severity: item.severity,
          category: item.category,
          effort: item.effortTime || item.effort,
          status: item.status,
          whatToDo: match.whatToDo || [],
          problem: match.problem || item.why || '',
          estimatedImpact: item.estimatedImpact || 0,
          agentQueueItem: item.agentQueueItem || null,
        });
        // Collect keywords from this match
        (match.keywords || []).forEach(function(kw) {
          var kwText = typeof kw === 'string' ? kw : (kw.query || kw.keyword || '');
          if (kwText && allKeywords.indexOf(kwText) === -1) allKeywords.push(kwText);
        });
        if (item.agentQueueItem) agentActions.push(item);
      }
    });

    // Also pull keywords from affectedKeywords on matching ranked items
    pageInsights.forEach(function(pi) {
      var full = (data.ranked || []).find(function(r) { return r.id === pi.id; });
      if (full && full.affectedKeywords) {
        full.affectedKeywords.forEach(function(kw) {
          var kwText = typeof kw === 'string' ? kw : (kw.query || kw.keyword || '');
          if (kwText && allKeywords.indexOf(kwText) === -1) allKeywords.push(kwText);
        });
      }
    });

    // Health: count severities
    var critCount = pageInsights.filter(function(i) { return i.severity === 'critical'; }).length;
    var highCount = pageInsights.filter(function(i) { return i.severity === 'high'; }).length;
    var health = critCount > 0 ? 'red' : highCount > 0 ? 'yellow' : 'green';
    var healthLabel = critCount > 0 ? 'Critical issues' : highCount > 0 ? 'Needs attention' : 'Healthy';

    // Populate header
    document.getElementById('pdp-title').textContent = normUrl;
    var extLink = document.getElementById('pdp-external-link');
    extLink.href = fullUrl.startsWith('http') ? fullUrl : ('https://' + (data.meta?.siteDomain || '') + normUrl);

    // Health strip
    document.getElementById('pdp-health-strip').innerHTML =
      '<span class="pdp-health-badge pdp-health-' + health + '">' + healthLabel + '</span>' +
      '<span class="pdp-health-stat">' + pageInsights.length + ' issue' + (pageInsights.length !== 1 ? 's' : '') + '</span>' +
      '<span class="pdp-health-stat">' + allKeywords.length + ' keyword' + (allKeywords.length !== 1 ? 's' : '') + '</span>';

    // Metrics (from explore page data if available)
    var metricsEl = document.getElementById('pdp-metrics');
    metricsEl.innerHTML = '';

    // Insights list
    var insightsEl = document.getElementById('pdp-insights');
    if (pageInsights.length > 0) {
      var insightsHtml = '<h3 class="pdp-section-title">Issues &amp; Recommendations</h3>';
      pageInsights.forEach(function(pi) {
        var sevClass = pi.severity === 'critical' ? 'sev-critical' : pi.severity === 'high' ? 'sev-high' : pi.severity === 'medium' ? 'sev-medium' : 'sev-low';
        var catLabel = (pi.category || 'general').replace(/_/g, ' ');
        var stepsHtml = (pi.whatToDo || []).map(function(step) {
          return '<li>' + step.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</li>';
        }).join('');
        var agentId = pi.agentQueueItem && pi.agentQueueItem.id
          ? String(pi.agentQueueItem.id).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          : '';
        var agentBtn = pi.agentQueueItem
          ? '<button class="mc-auto-fix" data-action="agentApprove" data-stop-prop="true" data-agent-id="' + agentId + '" title="AI can auto-fix this">🤖 Auto-fix</button>'
          : '';

        insightsHtml += '<div class="pdp-insight ' + sevClass + '">' +
          '<div class="pdp-insight-header">' +
            '<span class="pdp-insight-title">' + pi.title.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</span>' +
            '<span class="mc-sev-pill mc-sev-' + (pi.severity || 'low') + '">' + (pi.severity || 'low') + '</span>' +
          '</div>' +
          '<div class="pdp-insight-meta">' +
            '<span class="pdp-cat">' + catLabel + '</span>' +
            (pi.effort ? '<span>⏱️ ' + pi.effort.toString().replace(/</g, '&lt;') + '</span>' : '') +
            (pi.estimatedImpact > 0 ? '<span>📈 ~' + pi.estimatedImpact + ' clicks</span>' : '') +
          '</div>' +
          (pi.problem ? '<p class="pdp-insight-why">' + pi.problem.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>' : '') +
          (stepsHtml ? '<ol class="pdp-steps">' + stepsHtml + '</ol>' : '') +
          (agentBtn ? '<div class="pdp-insight-actions">' + agentBtn + '</div>' : '') +
        '</div>';
      });
      insightsEl.innerHTML = insightsHtml;
    } else {
      insightsEl.innerHTML = '<h3 class="pdp-section-title">Issues</h3><p class="pdp-empty">No issues found for this page.</p>';
    }

    // Keywords
    var kwEl = document.getElementById('pdp-keywords');
    if (allKeywords.length > 0) {
      var kwHtml = '<h3 class="pdp-section-title">Keywords (' + allKeywords.length + ')</h3><div class="pdp-kw-list">';
      allKeywords.slice(0, 20).forEach(function(kw) {
        kwHtml += '<span class="page-kw-tag">' + kw.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</span>';
      });
      if (allKeywords.length > 20) kwHtml += '<span class="page-kw-tag">+' + (allKeywords.length - 20) + ' more</span>';
      kwHtml += '</div>';
      kwEl.innerHTML = kwHtml;
    } else {
      kwEl.innerHTML = '';
    }

    // Agent actions section
    var actionsEl = document.getElementById('pdp-actions');
    if (agentActions.length > 0) {
      var actHtml = '<h3 class="pdp-section-title">🤖 Available Auto-fixes</h3>';
      agentActions.forEach(function(item) {
        var agentId = item.agentQueueItem && item.agentQueueItem.id
          ? String(item.agentQueueItem.id).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          : '';
        actHtml += '<div class="pdp-agent-action">' +
          '<span>' + item.title.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</span>' +
          '<button class="mc-auto-fix" data-action="agentApprove" data-agent-id="' + agentId + '">Approve Fix</button>' +
        '</div>';
      });
      actionsEl.innerHTML = actHtml;
    } else {
      actionsEl.innerHTML = '';
    }

    panel.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  };

  window.closePageDetail = function() {
    var panel = document.getElementById('page-detail-panel');
    if (panel) panel.style.display = 'none';
    document.body.style.overflow = '';
  };

  // Close on Escape
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') window.closePageDetail();
  });
})();
`;
}
