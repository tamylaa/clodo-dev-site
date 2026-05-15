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
    var sourceSummaryLoading = false;
    var sourceSummaryHydrated = false;
    var outboundSummaryLoading = false;
    var freeDataMetrics = null;
    var impactMetrics = { acquired: 0, engaged: 0, converted: 0 };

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

    function safeNumber(value) {
      var n = Number(value || 0);
      return Number.isFinite(n) ? n : 0;
    }

    function setFreeDataBucketCount(count) {
      var scorecard = getScorecard();
      if (!scorecard || !Array.isArray(scorecard.buckets)) return;
      for (var i = 0; i < scorecard.buckets.length; i += 1) {
        if (scorecard.buckets[i] && scorecard.buckets[i].type === 'free') {
          scorecard.buckets[i].count = safeNumber(count);
          break;
        }
      }

      var freeRow = document.querySelector('.cp-dh-bucket-row[data-bucket-type="free"]');
      if (!freeRow || !freeRow.querySelector) return;
      var countNode = freeRow.querySelector('.cp-dh-bucket-count');
      if (countNode) {
        countNode.textContent = String(safeNumber(count)) + ' contacts';
      }
    }

    function setFreeDataFromSummary(summary) {
      if (!summary) return;
      var acquired =
        safeNumber(summary.discovered) +
        safeNumber(summary.sent) +
        safeNumber(summary.engaged) +
        safeNumber(summary.converted);
      freeDataMetrics = {
        pool: {
          total: safeNumber(summary.pool_qualified),
          available: safeNumber(summary.pool_qualified) - safeNumber(summary.discovered),
          next_batch: 500,
        },
        tenant: {
          total: acquired,
          high_intent: 0,
          reachable: acquired,
          current_30d: acquired,
          engaged: safeNumber(summary.engaged) + safeNumber(summary.converted),
          quality: {
            intent: acquired > 0 ? Math.round(((safeNumber(summary.engaged) + safeNumber(summary.converted)) / acquired) * 100) : 0,
            accuracy: acquired > 0 ? 100 : 0,
            currentness: acquired > 0 ? 100 : 0,
            reach: acquired > 0 ? Math.round((acquired / Math.max(1, safeNumber(summary.pool_qualified))) * 100) : 0,
          },
        },
      };
      setFreeDataBucketCount(acquired);
    }

    function setImpactMetrics(nextImpact, confidence) {
      impactMetrics = {
        acquired: safeNumber(nextImpact && nextImpact.acquired),
        engaged: safeNumber(nextImpact && nextImpact.engaged),
        converted: safeNumber(nextImpact && nextImpact.converted),
      };

      var host = document.querySelector('[data-dh-impact-cards]');
      if (!host || !host.querySelectorAll) return;
      var labels = ['acquired', 'engaged', 'converted'];
      for (var i = 0; i < labels.length; i += 1) {
        var key = labels[i];
        var metricNode = host.querySelector('[data-impact-metric="' + key + '"]');
        if (metricNode) {
          var value = impactMetrics[key];
          metricNode.textContent = (value >= 0 ? '+' : '') + String(value);
        }
          var confNode = host.querySelector('[data-impact-confidence="' + key + '"]');
          if (confNode) {
            var normalizedConfidence = String(confidence || '').trim();
            confNode.textContent = (normalizedConfidence && normalizedConfidence.toLowerCase() !== 'pending')
              ? normalizedConfidence
              : '';
        }
      }
    }

    function hydrateOutboundSummary() {
      if (outboundSummaryLoading || freeDataMetrics) return;
      outboundSummaryLoading = true;
      fetch('/my/outbound/summary')
        .then(function(res) {
          if (!res.ok) throw new Error('Unable to load outbound summary');
          return res.json();
        })
        .then(function(payload) {
          if (!payload || !payload.ok || !payload.data) return;
          setFreeDataFromSummary(payload.data);
        })
        .catch(function() {
          /* non-critical */
        })
        .finally(function() {
          outboundSummaryLoading = false;
        });
    }

    function renderFreeDataMetrics(bucket) {
      var source = freeDataMetrics;
      var total = safeNumber(source && source.tenant ? source.tenant.total : bucket && bucket.count);
      var highIntent = safeNumber(source && source.tenant ? source.tenant.high_intent : 0);
      var quality = source && source.tenant && source.tenant.quality ? source.tenant.quality : {};
      var pool = source && source.pool ? source.pool : {};
      var poolAvailable = Math.max(0, safeNumber(pool.available));
      var poolTotal = Math.max(poolAvailable, safeNumber(pool.total));
      var intentQuality = safeNumber(quality.intent);
      var confidenceLabel = source ? 'measured' : 'inferred';
      var qualityRisk = intentQuality < 20 && total >= 250
        ? '<p class="cp-dh-inline-risk">Low intent signals. Prioritize quality capture.</p>'
        : '';
      var depletionState = poolAvailable <= 0
        ? '<p class="cp-dh-inline-risk">No free contacts available.</p>'
        : '<p class="cp-dh-inline-note">Pool: ' + poolAvailable + '/' + poolTotal + ' available.</p>';

      return '' +
        '<div class="cp-dh-inline-kpis">' +
          '<span class="cp-dh-inline-kpi">Contacts <strong>' + total + '</strong> <em>' + confidenceLabel + '</em></span>' +
          '<span class="cp-dh-inline-kpi">High-intent <strong>' + highIntent + '</strong> <em>' + confidenceLabel + '</em></span>' +
          '<span class="cp-dh-inline-kpi">Intent <strong>' + safeNumber(quality.intent) + '%</strong> <em>' + confidenceLabel + '</em></span>' +
          '<span class="cp-dh-inline-kpi">Accuracy <strong>' + safeNumber(quality.accuracy) + '%</strong> <em>' + confidenceLabel + '</em></span>' +
          '<span class="cp-dh-inline-kpi">Currentness <strong>' + safeNumber(quality.currentness) + '%</strong> <em>' + confidenceLabel + '</em></span>' +
          '<span class="cp-dh-inline-kpi">Reach <strong>' + safeNumber(quality.reach) + '%</strong> <em>' + confidenceLabel + '</em></span>' +
        '</div>' +
        depletionState +
        qualityRisk;
    }

    function renderFreeDataSummary(bucket) {
      var source = freeDataMetrics;
      var total = safeNumber(source && source.tenant ? source.tenant.total : bucket && bucket.count);
      var quality = source && source.tenant && source.tenant.quality ? source.tenant.quality : {};
      var pool = source && source.pool ? source.pool : {};
      var poolAvailable = Math.max(0, safeNumber(pool.available));
      var poolTotal = Math.max(poolAvailable, safeNumber(pool.total));
      var poolLine = poolAvailable <= 0
        ? '<p class="cp-dh-inline-risk">No free contacts available.</p>'
        : '<p class="cp-dh-inline-note">' + poolAvailable + ' of ' + poolTotal + ' available now.</p>';

      return '' +
        '<div class="cp-dh-inline-kpis cp-dh-inline-kpis--compact">' +
          '<span class="cp-dh-inline-kpi">Contacts <strong>' + total + '</strong></span>' +
          '<span class="cp-dh-inline-kpi">Intent <strong>' + safeNumber(quality.intent) + '%</strong></span>' +
          '<span class="cp-dh-inline-kpi">Reach <strong>' + safeNumber(quality.reach) + '%</strong></span>' +
        '</div>' +
        poolLine;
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

    function getSourceProvenanceHost() {
      var panel = getPanel();
      if (!panel || !panel.querySelector) return null;
      return panel.querySelector('[data-source-provenance]');
    }

    function getSourceMetricNode(host, name) {
      if (!host || !host.querySelector) return null;
      return host.querySelector('[data-source-metric="' + name + '"]');
    }

    function renderSourceAgenda(items) {
      return '<ul class="cp-dh-source-agenda">' + (Array.isArray(items) ? items.map(function(item) {
        return '<li>' + escapeHtml(item) + '</li>';
      }).join('') : '') + '</ul>';
    }

    function updateSourceProvenance(readiness) {
      var host = getSourceProvenanceHost();
      if (!host || !readiness) return;

      var attribution = readiness.attribution || {};
      var live = Number(attribution.touches || 0) > 0 || Number(attribution.conversions || 0) > 0 || Number(attribution.creditedConversions || 0) > 0;
      var windowDays = Number(attribution.windowDays || 30);
      var copyNode = host.querySelector('[data-source-provenance-copy]');
      var pillNode = host.querySelector('.cp-dh-source-pill');

      host.setAttribute('data-source-mode', live ? 'live' : 'preview');
      if (copyNode) {
        copyNode.textContent = live
          ? 'Live attribution summary from the last ' + windowDays + ' days: ' + Number(attribution.touches || 0) + ' touches, ' + Number(attribution.conversions || 0) + ' conversions, ' + Number(attribution.creditedConversions || 0) + ' credited conversions.'
          : 'Preview model only. Live attribution rows are not yet present in the cockpit payload, so the model is using static bucket heuristics.';
      }
      if (pillNode) {
        pillNode.textContent = live ? (windowDays + 'd live window') : 'Static model';
      }

      var metrics = {
        touches: Number(attribution.touches || 0),
        conversions: Number(attribution.conversions || 0),
        creditedConversions: Number(attribution.creditedConversions || 0),
        conversionCoverage: Math.round(Number(attribution.conversionCoverage || 0) * 100),
      };
      Object.keys(metrics).forEach(function(key) {
        var node = getSourceMetricNode(host, key);
        if (node) {
          node.textContent = String(metrics[key]) + (key === 'conversionCoverage' ? '%' : '');
        }
      });

      var confidenceNodes = host.querySelectorAll('.cp-dh-source-confidence');
      if (confidenceNodes && confidenceNodes.forEach) {
        confidenceNodes.forEach(function(node) {
          node.textContent = live ? 'measured' : 'inferred';
        });
      }

      var agendaHost = host.querySelector('.cp-dh-source-actions');
      if (agendaHost) {
        var agendaTitle = agendaHost.querySelector('.cp-dh-source-actions-title');
        if (agendaTitle) {
          agendaTitle.textContent = live ? 'What to improve next' : 'What to wire first';
        }
        agendaHost.innerHTML = '' +
          '<div class="cp-dh-source-actions-title">' + escapeHtml(live ? 'What to improve next' : 'What to wire first') + '</div>' +
          renderSourceAgenda(live
            ? [
                'Raise source coverage by writing more touches into contact_attribution_touches.',
                'Increase conversion coverage so more outcomes map to a contact key.',
                'Keep attribution snapshots fresh by recomputing credit after major touch or conversion batches.',
              ]
            : [
                'Wire touch ingestion so source events land in contact_attribution_touches.',
                'Write conversion events into contact_conversion_events with stable contact keys.',
                'Recompute attribution credit snapshots once both event tables are populated.',
              ]);
      }
    }

    function hydrateSourceProvenance() {
      if (sourceSummaryLoading || sourceSummaryHydrated) return;
      var host = getSourceProvenanceHost();
      if (!host) return;

      sourceSummaryLoading = true;
      fetch('/api/my/scoring/measurement-readiness')
        .then(function(res) {
          if (!res.ok) {
            throw new Error('Unable to load source provenance');
          }
          return res.json();
        })
        .then(function(payload) {
          if (!payload || !payload.success || !payload.measurementReadiness) {
            return;
          }
          updateSourceProvenance(payload.measurementReadiness);
          sourceSummaryHydrated = true;
        })
        .catch(function() {
          var hostNode = getSourceProvenanceHost();
          if (!hostNode) return;
          var copyNode = hostNode.querySelector('[data-source-provenance-copy]');
          if (copyNode && !copyNode.textContent) {
            copyNode.textContent = 'Live attribution rows are unavailable right now, so this remains a preview model.';
          }
        })
        .finally(function() {
          sourceSummaryLoading = false;
        });
    }

    function bucketPrompt(bucket) {
      var type = bucket && bucket.type ? bucket.type : 'contact';
      var title = bucket && bucket.title ? bucket.title : (type + ' contact data');
      var sourceLine = 'Source tables: contact_attribution_touches, contact_conversion_events, attribution_credit_snapshots.';
      return 'Review the ' + title + ' bucket (' + type + ') and tell me whether it is actually backed by live attribution data or only a preview model. Explain the source chain, the table strengths and weaknesses, and the first instrumentation fix that would improve it. ' + sourceLine;
    }

    function nudgePrompt(actionText) {
      var scorecard = getScorecard() || {};
      var provenance = scorecard.sourceProvenance || {};
      var summary = provenance.summary || 'Preview model only.';
      return 'Review the Data Health scorecard and recommend the next instrumentation and attribution improvement. Action: ' + String(actionText || 'review data health') + '. Current source summary: ' + summary + ' Focus on the three backing tables and call out the highest-leverage gap.';
    }

    function openPromptInAI(promptText, toastText) {
      if (!promptText) return;
      if (typeof window.openAIChatPrompt === 'function') {
        window.openAIChatPrompt(promptText, toastText || 'AI prompt ready');
        return;
      }
      if (typeof window.switchView === 'function') {
        window.switchView('ai');
      }
      if (typeof window.askAISuggestion === 'function') {
        window.askAISuggestion(promptText);
      }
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

      var compactStatus = '<span class="cp-dh-state-pill ' + stateClass(bucket.state) + '">' + stateLabel(bucket.state) + '</span>';
      var bucketContacts = safeNumber(bucket.count);
      var summaryMetrics = bucket.type === 'free'
        ? renderFreeDataSummary(bucket)
        : '<div class="cp-dh-inline-kpis cp-dh-inline-kpis--compact">' +
            '<span class="cp-dh-inline-kpi">Contacts <strong>' + bucketContacts + '</strong></span>' +
            '<span class="cp-dh-inline-kpi">Quality <strong>' + safeNumber(bucket.quality) + '/100</strong></span>' +
          '</div>';

      var detailMetrics = bucket.type === 'free'
        ? renderFreeDataMetrics(bucket)
        : '<div class="cp-dh-inline-kpis">' +
            '<span class="cp-dh-inline-kpi">Contacts <strong>' + bucketContacts + '</strong></span>' +
            '<span class="cp-dh-inline-kpi">Intent <strong>' + safeNumber((bucket.dimensions || {}).intentSignal && (bucket.dimensions || {}).intentSignal.score) + '/5</strong></span>' +
            '<span class="cp-dh-inline-kpi">Accuracy <strong>' + safeNumber((bucket.dimensions || {}).accuracy && (bucket.dimensions || {}).accuracy.score) + '/5</strong></span>' +
            '<span class="cp-dh-inline-kpi">Currentness <strong>' + safeNumber((bucket.dimensions || {}).currentness && (bucket.dimensions || {}).currentness.score) + '/5</strong></span>' +
            '<span class="cp-dh-inline-kpi">Reach <strong>' + safeNumber((bucket.dimensions || {}).reachVelocity && (bucket.dimensions || {}).reachVelocity.score) + '/5</strong></span>' +
          '</div>';

      var advancedDetail = bucket.type === 'free'
        ? detailMetrics
        : detailMetrics +
          '<div class="cp-dh-inline-dimensions">' +
            '<h4 class="cp-dh-dimensions-title">Quality details</h4>' +
            dimensionRows(bucket) +
          '</div>';

      var detailHtml = '' +
        '<div class="cp-dh-inline-detail">' +
          '<div class="cp-dh-inline-detail-head">' +
            '<h3 class="cp-dh-detail-title">' + escapeHtml(bucket.title || (bucket.type + ' contact data')) + '</h3>' +
            '<button class="cp-dh-detail-close" type="button" aria-label="Close">×</button>' +
          '</div>' +
          '<div class="cp-dh-inline-status-line">' +
            compactStatus +
            '<span class="cp-dh-inline-status-copy">' + escapeHtml(bucket.type === 'free' ? 'Fastest path to net-new contacts.' : (bucket.subtitle || '')) + '</span>' +
          '</div>' +
          '<div class="cp-dh-inline-summary">' +
            summaryMetrics +
          '</div>' +
          '<div class="cp-dh-inline-section">' +
            '<button class="cp-dh-expand-btn" type="button" aria-expanded="false">Show details</button>' +
            '<div class="cp-dh-inline-details" hidden>' + advancedDetail + '</div>' +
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

      var expandBtn = detailHost.querySelector('.cp-dh-expand-btn');
      var detailsNode = detailHost.querySelector('.cp-dh-inline-details');
      if (expandBtn && detailsNode) {
        expandBtn.addEventListener('click', function(e) {
          e.preventDefault();
          var isOpen = expandBtn.getAttribute('aria-expanded') === 'true';
          if (isOpen) {
            expandBtn.setAttribute('aria-expanded', 'false');
            expandBtn.textContent = 'Show details';
            detailsNode.setAttribute('hidden', '');
          } else {
            expandBtn.setAttribute('aria-expanded', 'true');
            expandBtn.textContent = 'Hide details';
            detailsNode.removeAttribute('hidden');
          }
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
        hydrateSourceProvenance();
        hydrateOutboundSummary();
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

    window.bucketDetailAction = function(bucketType) {
      if (bucketType === 'free') {
        var previousTenant = freeDataMetrics && freeDataMetrics.tenant ? freeDataMetrics.tenant : {};
        var previousTotal = safeNumber(previousTenant.total);
        var previousEngaged = safeNumber(previousTenant.engaged);
        var previousConverted = safeNumber(previousTenant.converted);
        fetch('/my/outbound/acquire-free-data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: 'data-health' }),
        })
          .then(function(res) {
            if (!res.ok) throw new Error('Unable to acquire free data');
            return res.json();
          })
          .then(function(payload) {
            if (!payload || !payload.ok) return;
            if (payload.metrics) {
              freeDataMetrics = payload.metrics;
            }
            if (payload.summary) {
              setFreeDataFromSummary(payload.summary);
            } else if (payload.metrics && payload.metrics.tenant) {
              setFreeDataBucketCount(payload.metrics.tenant.total || 0);
            }

            var nextTenant = payload.metrics && payload.metrics.tenant ? payload.metrics.tenant : {};
            var acquiredDelta = safeNumber(payload.acquired);
            var engagedDelta = Math.max(0, safeNumber(nextTenant.engaged) - previousEngaged);
            var convertedDelta = Math.max(0, safeNumber(nextTenant.converted) - previousConverted);
            if (!nextTenant.converted && payload.summary) {
              convertedDelta = Math.max(0, safeNumber(payload.summary.converted) - previousConverted);
            }
            if (safeNumber(nextTenant.total) > 0 && acquiredDelta === 0 && previousTotal > 0) {
              acquiredDelta = Math.max(0, safeNumber(nextTenant.total) - previousTotal);
            }
            setImpactMetrics({ acquired: acquiredDelta, engaged: engagedDelta, converted: convertedDelta }, 'measured');

            if (expandedBucket && expandedBucket.getAttribute('data-bucket-type') === 'free') {
              renderBucketDetails(expandedBucket);
            }
            if (typeof window.showToast === 'function') {
              var acquired = safeNumber(payload.acquired);
              window.showToast(acquired > 0 ? ('Acquired +' + acquired + ' free contacts') : 'No free contacts available right now', acquired > 0 ? 'success' : 'info');
            }
          })
          .catch(function() {
            if (typeof window.showToast === 'function') {
              window.showToast('Could not acquire free data right now', 'error');
            }
          });
        return;
      }
      var bucket = findBucket(bucketType);
      openPromptInAI(bucketPrompt(bucket), 'AI prompt ready — review the source chain');
    };

    window.nudgeDataHealth = function(actionText) {
      openPromptInAI(nudgePrompt(actionText), 'AI prompt ready — review the data health model');
    };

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
