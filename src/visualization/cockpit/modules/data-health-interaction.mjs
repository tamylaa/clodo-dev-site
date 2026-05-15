/**
 * Data Health Scorer Interaction Handler
 * 
 * Handles:
 * - Data Health button toggle (show/hide portfolio view)
 * - Bucket row clicks (expand/collapse detail)
 * - Detail panel close
 */

export function getDataHealthInteractionCode() {
  return `
  (function initDataHealthInteraction() {
    var containerId = 'cp-data-health-container';
    var panelSelector = '[data-component="data-health-scorer"]';
    var toggleSelector = '[data-component="data-health-toggle"]';
    var bucketRowSelector = '.cp-dh-bucket-row';
    var expandedBucket = null;
    var scorecardCache = null;

    function getContainer() {
      return document.getElementById(containerId);
    }

    function getPanel() {
      return document.querySelector(panelSelector);
    }

    function getScorecard() {
      if (scorecardCache) return scorecardCache;
      var panel = getPanel();
      if (!panel) return null;
      var raw = panel.getAttribute('data-scorecard');
      if (!raw) return null;
      try {
        scorecardCache = JSON.parse(decodeURIComponent(raw));
        return scorecardCache;
      } catch (_err) {
        return null;
      }
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function findBucket(bucketType) {
      var scorecard = getScorecard();
      if (!scorecard || !Array.isArray(scorecard.buckets)) return null;
      for (var i = 0; i < scorecard.buckets.length; i += 1) {
        if (scorecard.buckets[i] && scorecard.buckets[i].type === bucketType) {
          return scorecard.buckets[i];
        }
      }
      return null;
    }

    function stateLabel(state) {
      if (state === 'active') return 'Active';
      if (state === 'building') return 'Building';
      return 'Inactive';
    }

    function stateClass(state) {
      if (state === 'active') return 'cp-dh-state-active';
      if (state === 'building') return 'cp-dh-state-building';
      return 'cp-dh-state-inactive';
    }

    function dimensionRows(bucket) {
      var dims = bucket && bucket.dimensions ? bucket.dimensions : {};
      var order = ['intentSignal', 'accuracy', 'currentness', 'difficultyValue', 'reachVelocity'];
      var html = '';
      for (var i = 0; i < order.length; i += 1) {
        var key = order[i];
        var d = dims[key] || { label: key, score: 0, max: 5 };
        var percent = Math.max(0, Math.min(100, Math.round((Number(d.score || 0) / Math.max(1, Number(d.max || 5))) * 100)));
        var colorClass = percent >= 80 ? 'cp-dh-bar-good' : (percent >= 50 ? 'cp-dh-bar-mixed' : 'cp-dh-bar-low');
        html += '' +
          '<div class="cp-dh-dimension-row">' +
            '<div class="cp-dh-dimension-label">' + escapeHtml(d.label) + '</div>' +
            '<div class="cp-dh-dimension-bar"><div class="cp-dh-bar ' + colorClass + '" style="width:' + percent + '%"></div></div>' +
            '<div class="cp-dh-dimension-score">' + escapeHtml(d.score) + '/' + escapeHtml(d.max) + '</div>' +
          '</div>';
      }
      return html;
    }

    function getInlineDetailHost(bucketRow) {
      if (!bucketRow || !bucketRow.querySelector) return null;
      return bucketRow.querySelector('[data-bucket-inline-detail]');
    }

    function renderBucketDetails(bucketRow) {
      var detailHost = getInlineDetailHost(bucketRow);
      if (!detailHost) return;

      var bucketType = bucketRow.getAttribute('data-bucket-type');
      var bucket = findBucket(bucketType);
      if (!bucket) {
        detailHost.innerHTML = '<p class="cp-loading">No bucket details available.</p>';
        detailHost.removeAttribute('hidden');
        return;
      }

      var statuses = ['inactive', 'building', 'active'];
      var statusHtml = '';
      for (var i = 0; i < statuses.length; i += 1) {
        var s = statuses[i];
        var current = bucket.state === s;
        statusHtml += '<span class="cp-dh-state-pill ' + stateClass(s) + '"' + (current ? ' aria-current="true"' : '') + '>' + stateLabel(s) + '</span>';
      }

      var detailHtml = '' +
        '<div class="cp-dh-inline-detail">' +
          '<div class="cp-dh-inline-detail-head">' +
            '<h3 class="cp-dh-detail-title">' + escapeHtml(bucket.title || (bucket.type + ' contact data')) + '</h3>' +
            '<button class="cp-dh-detail-close" type="button" aria-label="Close">x</button>' +
          '</div>' +
          '<p class="cp-dh-inline-weight">' + escapeHtml(bucket.weight) + 'x weight</p>' +
          '<p class="cp-dh-inline-subtitle">' + escapeHtml(bucket.subtitle || '') + '</p>' +
          '<div class="cp-dh-inline-section">' +
            '<h4 class="cp-dh-dimensions-title">Your status</h4>' +
            '<div class="cp-dh-inline-status">' + statusHtml + '</div>' +
          '</div>' +
          '<div class="cp-dh-inline-section">' +
            '<h4 class="cp-dh-dimensions-title">Quality breakdown</h4>' +
            dimensionRows(bucket) +
          '</div>' +
          '<div class="cp-dh-inline-section cp-dh-inline-section--volume">' +
            '<h4 class="cp-dh-volume-title">Volume ceiling</h4>' +
            '<p class="cp-dh-volume-note">' + escapeHtml(bucket.narrative || '') + '</p>' +
          '</div>' +
          '<button class="cp-dh-detail-action" type="button" data-action="callFn" data-fn="bucketDetailAction" data-arg1="' + escapeHtml(bucket.type) + '">' +
            escapeHtml((bucket.actionLabel || ('Start ' + bucket.type)) + ' ↗') +
          '</button>' +
        '</div>';

      detailHost.innerHTML = detailHtml;
      detailHost.removeAttribute('hidden');

      var closeBtn = detailHost.querySelector('.cp-dh-detail-close');
      if (closeBtn) {
        closeBtn.addEventListener('click', function(e) {
          e.preventDefault();
          collapseBucket();
        });
      }
    }

    function toggleDataHealth() {
      var container = getContainer();
      var toggleBtn = document.querySelector(toggleSelector);
      if (!container) return;

      var isHidden = container.hasAttribute('hidden');
      if (isHidden) {
        container.removeAttribute('hidden');
        if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true');
      } else {
        container.setAttribute('hidden', '');
        if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
        collapseBucket();
      }
    }

    function collapseBucket() {
      if (!expandedBucket) return;
      expandedBucket.setAttribute('aria-expanded', 'false');
      expandedBucket.classList.remove('cp-dh-bucket-row--expanded');
      var detailHost = getInlineDetailHost(expandedBucket);
      if (detailHost) {
        detailHost.innerHTML = '';
        detailHost.setAttribute('hidden', '');
      }
      expandedBucket = null;
    }

    function expandBucket(bucketRow) {
      if (!bucketRow) return;

      var isExpanded = bucketRow.getAttribute('aria-expanded') === 'true';
      if (isExpanded) {
        collapseBucket();
        return;
      }

      if (expandedBucket && expandedBucket !== bucketRow) {
        collapseBucket();
      }

      bucketRow.setAttribute('aria-expanded', 'true');
      bucketRow.classList.add('cp-dh-bucket-row--expanded');
      expandedBucket = bucketRow;
      renderBucketDetails(bucketRow);
    }

    // Setup event listeners
    function init() {
      // Data Health button toggle
      var toggleBtn = document.querySelector(toggleSelector);
      if (toggleBtn) {
        toggleBtn.addEventListener('click', function(e) {
          e.preventDefault();
          toggleDataHealth();
        });
      }

      // Bucket rows
      var bucketRows = document.querySelectorAll(bucketRowSelector);
      bucketRows.forEach(function(row) {
        row.addEventListener('click', function(e) {
          var target = e.target;
          if (!target) return;

          // Keep inline detail interactions local; don't toggle row on button/link clicks.
          if (target.closest('.cp-dh-inline-detail')) {
            if (target.closest('.cp-dh-detail-close')) {
              e.preventDefault();
              collapseBucket();
            }
            return;
          }

          if (target.closest('.cp-dh-detail-action') || target.closest('a, input, textarea, select, summary')) {
            return;
          }

          e.preventDefault();
          expandBucket(row);
        });

        // Keyboard accessibility
        row.addEventListener('keydown', function(e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            expandBucket(row);
          }
        });
      });
    }

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }

    // Expose for manual refresh if needed
    window.__dataHealthInteraction = {
      toggle: toggleDataHealth,
      expandBucket: expandBucket,
      collapseBucket: collapseBucket,
    };
  })();
  `;
}
