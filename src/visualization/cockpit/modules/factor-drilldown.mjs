export function getFactorDrilldownCode() {
  return `
  (function initFactorDrilldown() {
    var panelId = 'cp-factor-drilldown-panel';
    var contentId = 'cp-drilldown-content';
    var titleId = 'cp-drilldown-title';
    var factorCardSelector = '.cp-factor-card[data-scoring-category]';
    var activeRequestId = 0;
    var activeFactorId = '';
    var activeFactorCard = null;
    var presenceChecklistState = {};
    var verificationRefreshTimer = null;

    function setActiveCard(card) {
      if (activeFactorCard && activeFactorCard !== card) {
        activeFactorCard.classList.remove('cp-factor-card--active');
        activeFactorCard.setAttribute('aria-expanded', 'false');
      }

      activeFactorCard = card || null;

      if (activeFactorCard) {
        activeFactorCard.classList.add('cp-factor-card--active');
        activeFactorCard.setAttribute('aria-expanded', 'true');
      }
    }

    function closeDrilldownPanel() {
      var panel = document.getElementById(panelId);
      if (!panel) return;
      panel.classList.remove('open');
      panel.hidden = true;
      activeFactorId = '';
      setActiveCard(null);
      clearVerificationRefresh();
    }

    function clearVerificationRefresh() {
      if (!verificationRefreshTimer) return;
      clearTimeout(verificationRefreshTimer);
      verificationRefreshTimer = null;
    }

    function scheduleVerificationRefresh(attemptsLeft, delayMs) {
      clearVerificationRefresh();
      if (!activeFactorId || !attemptsLeft || attemptsLeft < 1) return;
      verificationRefreshTimer = setTimeout(function() {
        refreshActiveDrilldown({ silent: true });
        scheduleVerificationRefresh(attemptsLeft - 1, Math.min((delayMs || 1200) * 1.8, 10000));
      }, Math.max(250, Number(delayMs || 1200)));
    }

    function normalizeFactorId(value) {
      if (!value) return '';
      return String(value).trim().toLowerCase();
    }

    function normalizeUrlKey(value) {
      var raw = String(value || '').trim();
      if (!raw) return '';
      try {
        var parsed = new URL(raw);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return raw.toLowerCase();
        var pathname = parsed.pathname || '/';
        if (pathname !== '/') {
          pathname = pathname.replace(/\\/+$/, '');
        }
        return (parsed.protocol + '//' + parsed.hostname + pathname + parsed.search).toLowerCase();
      } catch (_err) {
        return raw.toLowerCase();
      }
    }

    function normalizeHost(value) {
      return String(value || '').trim().toLowerCase().replace(/^www\./, '');
    }

    function readHostKey(rawUrl) {
      try {
        return normalizeHost(new URL(String(rawUrl || '')).hostname);
      } catch (_err) {
        return '';
      }
    }

    function escapeHtml(value) {
      return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function truncateText(value, limit) {
      var text = String(value || '').trim();
      if (!limit || text.length <= limit) return text;
      return text.slice(0, Math.max(0, limit - 3)).trim() + '...';
    }

    function formatNumber(value, decimals) {
      var num = Number(value);
      if (!Number.isFinite(num)) return '';
      var places = Math.max(0, Number(decimals || 0));
      var fixed = num.toFixed(places);
      return fixed.replace(/\\.0+$/, '').replace(/(\\.\\d*[1-9])0+$/, '$1');
    }

    function formatImpact(value) {
      var num = Number(value);
      if (!Number.isFinite(num) || num === 0) return '';
      var magnitude = formatNumber(Math.abs(num), 1);
      if (!magnitude) return '';
      return (num > 0 ? '+' : '-') + magnitude;
    }

    function compactOpportunityDescription(opportunity) {
      var text = String(opportunity && opportunity.description ? opportunity.description : '').trim();
      if (!text) return '';
      text = text.replace(/\\bfor full\\b\\s*/gi, 'for ');
      text = text.replace(/([+-]?\\d+\\.\\d{2,})/g, function(match) {
        return formatNumber(match, 1);
      });
      text = text.replace(/\\s+/g, ' ').trim();
      return truncateText(text, 92);
    }

    function formatCheckTimestamp(value) {
      if (!value) return '';
      var date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      return date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }

    function normalizeStatusLabel(status) {
      if (status === 'active') return 'Live';
      if (status === 'partial') return 'Building';
      return 'Needs setup';
    }

    function statusBadgeClass(label, isComplete) {
      if (isComplete) return 'cp-badge--good';
      if (label === 'Building') return 'cp-badge--warn';
      return 'cp-badge--low';
    }

    function normalizeVerificationLabel(state) {
      if (state === 'verified') return 'Verified';
      if (state === 'failed') return 'Needs retry';
      if (state === 'pending') return 'Checking';
      return 'Not submitted';
    }

    function formatPrefillSourceLabel(source) {
      var value = String(source || '').trim().toLowerCase();
      if (!value) return 'suggested';
      if (value === 'enrichment') return 'detected';
      if (value === 'website') return 'site';
      if (value === 'derived') return 'recommended';
      if (value === 'settings') return 'settings';
      if (value === 'platform-cache') return 'platform';
      return value;
    }

    function verificationBadgeClass(state) {
      if (state === 'verified') return 'cp-proof-badge--verified';
      if (state === 'failed') return 'cp-proof-badge--failed';
      if (state === 'pending') return 'cp-proof-badge--pending';
      return 'cp-proof-badge--neutral';
    }

    function verificationToneClass(state) {
      if (state === 'verified') return 'cp-proof-tone--verified';
      if (state === 'failed') return 'cp-proof-tone--failed';
      if (state === 'pending') return 'cp-proof-tone--pending';
      return 'cp-proof-tone--neutral';
    }

    function getPresenceChecklistState(items) {
      presenceChecklistState = {};
      for (var i = 0; i < items.length; i += 1) {
        var entry = items[i] || {};
        if (!entry.id) continue;
        presenceChecklistState[entry.id] = {
          id: entry.id,
          status: entry.status || 'not_active',
          pageUrlCount: Number(entry.pageUrlCount || 0),
          apiConnectedCount: Number(entry.apiConnectedCount || 0),
          proofUrls: Array.isArray(entry.proofUrls) ? entry.proofUrls.slice(0) : [],
          proofChecks: Array.isArray(entry.proofChecks) ? entry.proofChecks.slice(0) : [],
          verificationState: entry.verificationState || 'none',
          prefillSuggestions: Array.isArray(entry.prefillSuggestions) ? entry.prefillSuggestions.slice(0) : [],
        };
      }
    }

    function compactUrlLabel(rawUrl) {
      var value = String(rawUrl || '').trim();
      if (!value) return '';

      try {
        var parsed = new URL(value);
        var label = (parsed.hostname || '') + (parsed.pathname || '');
        label = label.replace(/\\\/$/, '');
        return truncateText(label || value, 54);
      } catch (_err) {
        return truncateText(value, 54);
      }
    }

    function buildProofEntryHtml(surfaceId, optionLabel, placeholder, saveLabel, rowKey) {
      var safeSurfaceId = escapeHtml(surfaceId || '');
      var safeLabel = escapeHtml(optionLabel || 'Link');
      var safePlaceholder = escapeHtml(placeholder || 'https://example.com/your-profile');
      var safeSaveLabel = escapeHtml(saveLabel || 'Save');
      var inputId = escapeHtml('cp-proof-' + String(surfaceId || 'surface') + '-' + String(rowKey || '0'));

      var html = '<div class="cp-proof-entry">';
      html += '<label class="cp-proof-entry-label" for="' + inputId + '">' + safeLabel + '</label>';
      html += '<input class="cp-proof-url-input" id="' + inputId + '" type="url" data-surface-id="' + safeSurfaceId + '" placeholder="' + safePlaceholder + '" aria-label="' + safeLabel + ' URL" />';
      html += '<button class="cp-proof-submit" type="button" data-surface-id="' + safeSurfaceId + '">' + safeSaveLabel + '</button>';
      html += '</div>';
      return html;
    }

    function addProofInputRow(addButton) {
      var surfaceId = addButton && addButton.dataset ? addButton.dataset.surfaceId : '';
      if (!surfaceId) return;

      var container = document.querySelector('.cp-proof-inputs[data-proof-inputs-for="' + surfaceId + '"]');
      if (!container) return;

      var placeholder = addButton.dataset && addButton.dataset.inputPlaceholder
        ? addButton.dataset.inputPlaceholder
        : 'https://example.com/your-profile';
      var saveLabel = addButton.dataset && addButton.dataset.saveLabel
        ? addButton.dataset.saveLabel
        : 'Save';
      var addedCount = Number(addButton.dataset.addedCount || 0) + 1;
      addButton.dataset.addedCount = String(addedCount);

      var rowLabel = 'Additional link ' + String(addedCount);
      container.insertAdjacentHTML('beforeend', buildProofEntryHtml(surfaceId, rowLabel, placeholder, saveLabel, 'extra-' + String(addedCount)));

      var inputs = container.querySelectorAll('.cp-proof-url-input[data-surface-id="' + surfaceId + '"]');
      if (!inputs || !inputs.length) return;
      var latestInput = inputs[inputs.length - 1];
      if (latestInput && latestInput.focus) {
        latestInput.focus();
      }
    }

    function renderPresenceChecklist(d) {
      if (!d.presenceChecklist || !d.presenceChecklist.length) return '';

      getPresenceChecklistState(d.presenceChecklist);
      var prefillMetaSiteUrl = String(d.prefillMeta && d.prefillMeta.siteUrl ? d.prefillMeta.siteUrl : '').trim();

      var html = '<section class="cp-presence-checklist">';
      html += '<h4>Online Presence Links</h4>';
      html += '<ul class="cp-presence-list">';

      for (var i = 0; i < d.presenceChecklist.length; i += 1) {
        var item = d.presenceChecklist[i] || {};
        var surfaceId = String(item.id || '');
        var id = escapeHtml(surfaceId);
        var title = escapeHtml(item.title || item.id || 'Links');
        var inputPlaceholder = String(item.inputPlaceholder || 'https://example.com/your-profile');
        var saveLabel = String(item.saveLabel || 'Save');
        var proofOptions = Array.isArray(item.proofOptions) ? item.proofOptions : [];
        var recommendedProofOptions = Array.isArray(item.recommendedProofOptions) && item.recommendedProofOptions.length
          ? item.recommendedProofOptions
          : proofOptions.slice(0, 3);
        var primaryProofOptions = recommendedProofOptions.length > 0
          ? [recommendedProofOptions[0]]
          : [];
        var secondaryRecommendedProofOptions = recommendedProofOptions.length > 1
          ? recommendedProofOptions.slice(1)
          : [];
        var additionalProofOptions = Array.isArray(item.additionalProofOptions)
          ? item.additionalProofOptions
          : proofOptions.slice(recommendedProofOptions.length);
        var proofChecks = Array.isArray(item.proofChecks) ? item.proofChecks : [];
        var proofList = Array.isArray(item.proofUrls) ? item.proofUrls.filter(function(url) {
          return typeof url === 'string' && String(url).trim().length > 0;
        }) : [];
        var prefillSuggestions = Array.isArray(item.prefillSuggestions) ? item.prefillSuggestions : [];
        var proofCheckMap = {};
        for (var pc = 0; pc < proofChecks.length; pc += 1) {
          var check = proofChecks[pc] || {};
          var checkKey = normalizeUrlKey(check.url || check.finalUrl || '');
          if (!checkKey || proofCheckMap[checkKey]) continue;
          proofCheckMap[checkKey] = check;
        }

        var setupLabel = normalizeStatusLabel(item.status);
        var setupBadge = statusBadgeClass(setupLabel, !!item.isComplete);
        var verificationSummary = item.verificationSummary && typeof item.verificationSummary === 'object'
          ? item.verificationSummary
          : {};
        var submittedProofCount = Number(verificationSummary.submittedProofCount || proofList.length || 0);
        var verifiedProofCount = Number(verificationSummary.verifiedProofCount || 0);
        var pendingProofCount = Number(verificationSummary.pendingProofCount || 0);
        var failedProofCount = Number(verificationSummary.failedProofCount || 0);
        var verificationState = String(item.verificationState || (proofList.length ? 'pending' : 'none'));
        var verificationLabel = normalizeVerificationLabel(verificationState);
        if (verifiedProofCount > 0) {
          verificationLabel = 'Verified ' + String(verifiedProofCount) + '/' + String(Math.max(submittedProofCount, verifiedProofCount));
        } else if (pendingProofCount > 0) {
          verificationLabel = 'Checking ' + String(pendingProofCount);
        } else if (failedProofCount > 0) {
          verificationLabel = 'Retry ' + String(failedProofCount);
        }
        var verificationClass = verificationBadgeClass(verificationState);
        var confidenceLabel = String(verificationSummary.confidenceLabel || '').toLowerCase();
        var confidenceWeight = Number(verificationSummary.confidenceWeight);
        if (!confidenceLabel) {
          if (Number.isFinite(confidenceWeight) && confidenceWeight >= 0.8) {
            confidenceLabel = 'high';
          } else if (Number.isFinite(confidenceWeight) && confidenceWeight >= 0.5) {
            confidenceLabel = 'medium';
          } else {
            confidenceLabel = 'low';
          }
        }
        var confidenceBadgeClass = confidenceLabel === 'high'
          ? 'cp-badge--good'
          : confidenceLabel === 'medium'
            ? 'cp-badge--warn'
            : 'cp-badge--low';
        var confidenceBadgeText = confidenceLabel === 'high'
          ? 'Confidence High'
          : confidenceLabel === 'medium'
            ? 'Confidence Medium'
            : 'Confidence Low';

        var primaryLabel = surfaceId === 'information_presence' ? 'Website home' : 'Primary link';
        var primaryUrl = '';
        if (surfaceId === 'information_presence' && prefillMetaSiteUrl) {
          primaryUrl = prefillMetaSiteUrl;
        } else if (proofList.length > 0) {
          primaryUrl = String(proofList[0] || '').trim();
        }

        var primaryCheck = primaryUrl ? (proofCheckMap[normalizeUrlKey(primaryUrl)] || null) : null;
        if (!primaryCheck && surfaceId === 'information_presence') {
          var siteHostKey = readHostKey(primaryUrl || prefillMetaSiteUrl);
          if (siteHostKey) {
            for (var sh = 0; sh < proofChecks.length; sh += 1) {
              var siteCheck = proofChecks[sh] || {};
              var checkHostKey = readHostKey(siteCheck.finalUrl || siteCheck.url || '');
              if (!checkHostKey || checkHostKey !== siteHostKey) continue;
              primaryCheck = siteCheck;
              if (String(siteCheck.status || '') === 'verified') break;
            }
          }
        }

        var primaryState = primaryCheck && primaryCheck.status
          ? String(primaryCheck.status)
          : (proofList.length > 0 ? 'pending' : 'none');
        var primaryStatus = normalizeVerificationLabel(primaryState);
        var primaryTone = verificationToneClass(primaryState);

        var extraLinkCount = 0;
        if (proofList.length > 0) {
          var primaryKey = normalizeUrlKey(primaryUrl);
          for (var k = 0; k < proofList.length; k += 1) {
            var linkKey = normalizeUrlKey(proofList[k]);
            if (!linkKey || linkKey === primaryKey) continue;
            extraLinkCount += 1;
          }
        }

        var primaryLinkClass = 'cp-proof-primary-link';
        if (primaryState === 'verified') {
          primaryLinkClass += ' cp-proof-primary-link--verified';
        }

        var primaryRowHtml = '<div class="cp-proof-primary">';
        primaryRowHtml += '<span class="cp-proof-primary-label">' + escapeHtml(primaryLabel) + '</span>';
        if (primaryUrl) {
          primaryRowHtml += '<a class="' + primaryLinkClass + '" href="' + escapeHtml(primaryUrl) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(compactUrlLabel(primaryUrl)) + '</a>';
        } else {
          primaryRowHtml += '<span class="cp-proof-primary-value">No link added</span>';
        }
        primaryRowHtml += '<span class="cp-proof-primary-state ' + primaryTone + '">' + escapeHtml(primaryStatus) + '</span>';
        if (extraLinkCount > 0) {
          primaryRowHtml += '<span class="cp-proof-primary-extra">+' + String(extraLinkCount) + ' link' + (extraLinkCount > 1 ? 's' : '') + '</span>';
        }
        primaryRowHtml += '</div>';

        var nextAction = String(item.nextAction || '').trim();
        var nextActionHtml = nextAction
          ? '<p class="cp-proof-next-action">Next: ' + escapeHtml(nextAction) + '</p>'
          : '';

        var prefillHtml = '';
        if (prefillSuggestions.length > 0) {
          prefillHtml = '<div class="cp-proof-prefill">';
          prefillHtml += '<p class="cp-proof-prefill-title">Suggested links</p>';
          prefillHtml += '<ul class="cp-proof-prefill-list">';
          for (var s = 0; s < prefillSuggestions.length; s += 1) {
            var suggestion = prefillSuggestions[s] || {};
            var suggestionUrl = String(suggestion.url || '').trim();
            if (!suggestionUrl) continue;
            var suggestionSource = String(suggestion.source || 'discovered');
            var suggestionSourceLabel = formatPrefillSourceLabel(suggestionSource);
            prefillHtml += '<li class="cp-proof-prefill-item">';
            prefillHtml += '<button class="cp-proof-suggest" type="button" data-surface-id="' + id + '" data-url="' + escapeHtml(suggestionUrl) + '" data-source="' + escapeHtml(suggestionSource) + '">Use</button>';
            prefillHtml += '<a class="cp-proof-prefill-link" href="' + escapeHtml(suggestionUrl) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(compactUrlLabel(suggestionUrl)) + '</a>';
            prefillHtml += '<span class="cp-proof-prefill-source">' + escapeHtml(suggestionSourceLabel) + '</span>';
            prefillHtml += '</li>';
          }
          prefillHtml += '</ul>';
          prefillHtml += '</div>';
        }

        var inputsHtml = '<div class="cp-proof-inputs" data-proof-inputs-for="' + id + '">';
        if (primaryProofOptions.length > 0) {
          for (var j = 0; j < primaryProofOptions.length; j += 1) {
            var option = primaryProofOptions[j] || {};
            var optionLabel = option.label || ('Link option ' + String(j + 1));
            var optionPlaceholder = option.example || inputPlaceholder;
            inputsHtml += buildProofEntryHtml(surfaceId, optionLabel, optionPlaceholder, item.saveLabel || saveLabel, String(j + 1));
          }
        } else {
          inputsHtml += buildProofEntryHtml(surfaceId, 'Link URL', inputPlaceholder, item.saveLabel || saveLabel, 'default');
        }
        inputsHtml += '</div>';

        var collapsedProofOptions = secondaryRecommendedProofOptions.concat(additionalProofOptions);
        if (collapsedProofOptions.length > 0) {
          inputsHtml += '<details class="cp-proof-options-more">';
          inputsHtml += '<summary class="cp-proof-options-summary">More proof fields</summary>';
          inputsHtml += '<div class="cp-proof-inputs cp-proof-inputs--extra">';
          for (var m = 0; m < collapsedProofOptions.length; m += 1) {
            var additionalOption = collapsedProofOptions[m] || {};
            var additionalOptionLabel = additionalOption.label || ('Link option ' + String(m + 1));
            var additionalOptionPlaceholder = additionalOption.example || inputPlaceholder;
            inputsHtml += buildProofEntryHtml(surfaceId, additionalOptionLabel, additionalOptionPlaceholder, item.saveLabel || saveLabel, 'more-' + String(m + 1));
          }
          inputsHtml += '</div>';
          inputsHtml += '</details>';
        }

        html += '<li class="cp-presence-item">';
        html += '<div class="cp-presence-item-head">';
        html += '<h5>' + title + '</h5>';
        html += '<div class="cp-presence-item-badges">';
        html += '<span class="cp-badge ' + setupBadge + '">' + escapeHtml(setupLabel) + '</span>';
        html += '<span class="cp-proof-status-badge ' + verificationClass + '">' + escapeHtml(verificationLabel) + '</span>';
        html += '<span class="cp-badge ' + confidenceBadgeClass + '">' + escapeHtml(confidenceBadgeText) + '</span>';
        html += '</div>';
        html += '</div>';
        html += primaryRowHtml;
        html += nextActionHtml;
        html += prefillHtml;
        html += inputsHtml;
        html += '<button class="cp-proof-add" type="button" data-surface-id="' + id + '" data-input-placeholder="' + escapeHtml(inputPlaceholder) + '" data-save-label="' + escapeHtml(saveLabel) + '">+ Add another URL</button>';
        html += '<p class="cp-proof-feedback" data-surface-id="' + id + '"></p>';
        html += '</li>';
      }

      html += '</ul>';
      html += '</section>';
      return html;
    }

    function renderActionLine(label, opportunity) {
      if (!opportunity) {
        return '<p class="cp-focus-line"><span class="cp-focus-key">' + escapeHtml(label) + '</span><span class="cp-focus-value cp-focus-value--empty">No action yet</span></p>';
      }

      var description = compactOpportunityDescription(opportunity);
      var impact = formatImpact(opportunity && opportunity.potential);
      var html = '<p class="cp-focus-line">';
      html += '<span class="cp-focus-key">' + escapeHtml(label) + '</span>';
      html += '<span class="cp-focus-value">' + escapeHtml(description || 'Action available') + '</span>';
      if (impact) {
        html += '<span class="cp-focus-impact">' + escapeHtml(impact) + '</span>';
      }
      html += '</p>';
      return html;
    }

    function renderPriorityDigest(d) {
      var current = d && d.current ? d.current : {};
      var opportunities = Array.isArray(d && d.opportunities) ? d.opportunities : [];
      var primary = opportunities[0] || null;
      var secondary = opportunities[1] || null;

      var html = '<section class="cp-drilldown-card cp-drilldown-card--summary">';
      html += '<h4>Focus now</h4>';
      html += '<div class="cp-factor-score">';
      html += '<div class="cp-score-bar"><div class="cp-score-progress" style="width:' + Number(current.percentage || 0) + '%"></div></div>';
      html += '<div class="cp-focus-lines">';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Score</span><strong class="cp-focus-value">' + escapeHtml(String(current.percentage || 0)) + '%</strong></p>';
      html += renderActionLine('Do next', primary);
      if (secondary) {
        html += renderActionLine('Then', secondary);
      }
      html += '</div>';
      html += '</div>';
      html += '</section>';

      return html;
    }

    function renderOpportunities(d, options) {
      options = options || {};
      var html = '<section class="cp-opportunities-section">';
      var header = options.header || 'Top opportunities';
      var showPriority = options.showPriority === true;
      var showMoreHint = options.showMoreHint !== false;
      var limit = Number.isFinite(Number(options.limit)) ? Number(options.limit) : 2;
      html += '<div class="cp-opp-header">' + escapeHtml(header) + '</div>';
      if (!d.opportunities || d.opportunities.length === 0) {
        html += '<div class="cp-opp-empty">No opportunities yet.</div>';
        html += '</section>';
        return html;
      }

      var visibleCount = Math.min(Math.max(1, limit), d.opportunities.length);
      html += '<div class="cp-opp-list">';
      for (var i = 0; i < visibleCount; i += 1) {
        var opp = d.opportunities[i] || {};
        var priority = escapeHtml(String(opp.priority || 'medium').toUpperCase());
        var description = compactOpportunityDescription(opp);
        var impact = formatImpact(opp && opp.potential);
        html += '<article class="cp-opp-card">';
        if (showPriority) {
          html += '<div class="cp-opp-head">';
          html += '<span class="cp-drilldown-chip cp-drilldown-chip--priority">' + priority + '</span>';
          html += '</div>';
        }
        html += '<p class="cp-opp-description">' + escapeHtml(description || 'Action available') + '</p>';
        if (impact) {
          html += '<p class="cp-opp-impact">Impact: ' + escapeHtml(impact) + '</p>';
        }
        if (opp.details) {
          html += '<p class="cp-opp-meta-inline">' + escapeHtml(truncateText(opp.details, 90)) + '</p>';
        }
        html += '</article>';
      }
      html += '</div>';

      if (showMoreHint && d.opportunities.length > visibleCount) {
        html += '<p class="cp-opp-more">+' + String(d.opportunities.length - visibleCount) + ' more</p>';
      }

      html += '</section>';
      return html;
    }

    function renderTimeline(d, options) {
      options = options || {};
      var html = '<section class="cp-timeline-section">';
      var header = options.header || 'Recent history';
      var limit = Number.isFinite(Number(options.limit)) ? Number(options.limit) : 3;
      html += '<div class="cp-timeline-header">' + escapeHtml(header) + '</div>';
      if (!d.timeline || d.timeline.length === 0) {
        html += '<div class="cp-timeline-empty">No score history available yet.</div>';
        html += '</section>';
        return html;
      }

      var entries = d.timeline.slice(0, Math.max(1, limit));
      html += '<ul class="cp-timeline-list">';
      for (var i = 0; i < entries.length; i += 1) {
        var t = entries[i] || {};
        var pct = Math.round((Number(t.earned || 0) / Math.max(1, Number(t.max || 1))) * 100);
        var earnedDisplay = formatNumber(t.earned || 0, 1);
        var maxDisplay = formatNumber(t.max || 0, 1);
        var date = new Date(t.timestamp);
        var dateLabel = Number.isNaN(date.getTime())
          ? '-'
          : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

        html += '<li class="cp-timeline-item">';
        html += '<span class="cp-timeline-dot" aria-hidden="true"></span>';
        html += '<div class="cp-timeline-content">';
        html += '<div class="cp-timeline-date">' + escapeHtml(dateLabel) + '</div>';
        html += '<div class="cp-timeline-score">';
        html += '<span class="cp-timeline-score-value">' + escapeHtml(String(pct)) + '%</span>';
        html += '<span class="cp-timeline-ratio">' + escapeHtml(earnedDisplay) + '/' + escapeHtml(maxDisplay) + '</span>';
        html += '</div>';
        html += '</div>';
        html += '</li>';
      }
      html += '</ul>';
      html += '</section>';
      return html;
    }

    function renderDrilldownDetails(d, milestoneChip) {
      var confidence = escapeHtml(String(d.current && d.current.confidence ? d.current.confidence : 'medium'));
      var earnedDisplay = formatNumber(d.current && d.current.earned, 1);
      var maxDisplay = formatNumber(d.current && d.current.max, 1);

      var html = '<details class="cp-drilldown-details">';
      html += '<summary>Show details</summary>';
      html += '<div class="cp-drilldown-details-body">';
      html += '<div class="cp-drilldown-meta">';
      html += '<span class="cp-drilldown-chip">Confidence: ' + confidence + '</span>';
      if (milestoneChip) {
        html += milestoneChip;
      }
      if (earnedDisplay && maxDisplay) {
        html += '<span class="cp-drilldown-chip">Raw: ' + escapeHtml(earnedDisplay + '/' + maxDisplay + ' pts') + '</span>';
      }
      html += '</div>';
      if (activeFactorId === 'amplification') {
        html += renderAmplificationDiagnostics(d.current || {});
      }
      html += renderOpportunities(d, { header: 'Opportunities', limit: 6, showPriority: false, showMoreHint: false });
      html += renderTimeline(d, { header: 'Recent history', limit: 4 });
      html += '</div>';
      html += '</details>';
      return html;
    }

    function formatRatePercent(value) {
      var num = Number(value);
      if (!Number.isFinite(num) || num <= 0) return '0%';
      return String(Math.round(num * 100)) + '%';
    }

    function formatScorePercent(value, decimals) {
      var num = Number(value);
      if (!Number.isFinite(num) || num < 0) {
        num = 0;
      }

      if (num > 1 && num <= 100) {
        num = num / 100;
      }

      var places = Number.isFinite(Number(decimals)) ? Math.max(0, Number(decimals)) : 0;
      return formatNumber(num * 100, places) + '%';
    }

    function normalizeConfidenceLabel(value, fallbackScore) {
      var label = String(value || '').trim().toLowerCase();
      if (label === 'high' || label === 'medium' || label === 'low') {
        return label;
      }

      var score = Number(fallbackScore);
      if (!Number.isFinite(score)) {
        return 'low';
      }
      if (score >= 0.7) return 'high';
      if (score >= 0.35) return 'medium';
      return 'low';
    }

    function renderAmplificationDiagnostics(current) {
      var components = current && current.components && typeof current.components === 'object'
        ? current.components
        : {};

      var dataScore = Number(components.dataComprehensionScore || 0);
      var reachBreadthScore = Number(components.reachBreadthScore || 0);
      var reachDepthScore = Number(components.reachDepthScore || 0);
      var reachPillarScore = Number(components.reachPillarScore || 0);
      var messageScore = Number(components.messageComprehensivenessScore || 0);
      var signalDensityScore = Number(components.signalDensityScore || 0);

      var confidenceLabel = normalizeConfidenceLabel(current && current.confidence, signalDensityScore);
      var confidenceDisplay = confidenceLabel.charAt(0).toUpperCase() + confidenceLabel.slice(1);

      var totalApiConnections = Math.max(0, Number(components.totalApiConnections || 0));
      var uniqueHostCount = Math.max(0, Number(components.uniqueHostCount || 0));
      var verifiedProofCount = Math.max(0, Number(components.verifiedProofCount || 0));
      var totalProofUrls = Math.max(0, Number(components.totalProofUrls || 0));
      var totalChannels = Math.max(0, Number(components.totalChannels || 0));
      var traditionalChannels = Math.max(0, Number(components.traditionalChannels || 0));
      var nonTraditionalChannels = Math.max(0, Number(components.nonTraditionalChannels || 0));
      var ownedChannels = Math.max(0, Number(components.ownedChannels || 0));
      var provisionedChannels = Math.max(0, Number(components.evidenceBackedChannels || 0));
      var dataProvisionCoverage = Number(components.dataProvisionCoverage || 0);
      var channelMixCoverage = Number(components.channelMixCoverage || 0);
      var provisioningDetail = totalChannels > 0
        ? (String(provisionedChannels) + '/' + String(totalChannels) + ' channels')
        : 'no channels mapped';

      var html = '<section class="cp-opportunities-section cp-opportunities-section--lenses">';
      html += '<div class="cp-opp-header">Amplification lenses</div>';
      html += '<div class="cp-focus-lines">';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Data</span><span class="cp-focus-value">' + escapeHtml(formatScorePercent(dataScore, 0)) + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Reach breadth</span><span class="cp-focus-value">' + escapeHtml(formatScorePercent(reachBreadthScore, 0)) + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Reach depth</span><span class="cp-focus-value">' + escapeHtml(formatScorePercent(reachDepthScore, 0)) + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Message</span><span class="cp-focus-value">' + escapeHtml(formatScorePercent(messageScore, 0)) + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Reach pillar</span><span class="cp-focus-value">' + escapeHtml(formatScorePercent(reachPillarScore, 0)) + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Channel mix</span><span class="cp-focus-value">Traditional ' +
        escapeHtml(String(traditionalChannels)) + ' · Non-traditional ' +
        escapeHtml(String(nonTraditionalChannels)) + ' · Owned ' +
        escapeHtml(String(ownedChannels)) + ' (' +
        escapeHtml(formatScorePercent(channelMixCoverage, 0)) + ')</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Provisioning</span><span class="cp-focus-value">' +
        escapeHtml(formatScorePercent(dataProvisionCoverage, 0) + ' (' + provisioningDetail + ')') + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Confidence</span><span class="cp-focus-value">' + escapeHtml(confidenceDisplay + ' (' + formatScorePercent(signalDensityScore, 0) + ')') + '</span></p>';
      html += '</div>';
      html += '<div class="cp-drilldown-meta">';
      html += '<span class="cp-drilldown-chip">Channels: ' + escapeHtml(String(totalChannels)) + '</span>';
      html += '<span class="cp-drilldown-chip">Connections: ' + escapeHtml(String(totalApiConnections)) + '</span>';
      html += '<span class="cp-drilldown-chip">Unique hosts: ' + escapeHtml(String(uniqueHostCount)) + '</span>';
      html += '<span class="cp-drilldown-chip">Verified signals: ' + escapeHtml(String(verifiedProofCount)) + '/' + escapeHtml(String(totalProofUrls)) + '</span>';
      html += '</div>';
      html += '</section>';

      return html;
    }

    function renderMeasurementReadinessCard(payload) {
      if (!payload || !payload.success || !payload.measurementReadiness) {
        return '<h4>Measurement readiness</h4><p class="cp-empty">Telemetry is temporarily unavailable.</p>';
      }

      var readiness = payload.measurementReadiness || {};
      var pillarScores = readiness.pillarScores || {};
      var diagnostics = readiness.diagnostics || {};
      var coverageRatio = Number(readiness.sourceCoverageRatio || 0);
      var coveragePercent = Number.isFinite(Number(readiness.sourceCoveragePercent))
        ? Number(readiness.sourceCoveragePercent)
        : Math.round(coverageRatio * 100);
      var signals = Array.isArray(readiness.signals) ? readiness.signals : [];
      var marketing = readiness.marketingInteraction || {};
      var scope = payload.scope || {};
      var scopeLabel = String(scope.siteDomain || scope.siteId || 'current site');

      var dataScore = Number(
        diagnostics.dataComprehensionScore != null
          ? diagnostics.dataComprehensionScore
          : (pillarScores.dataComprehension || 0)
      );
      var reachBreadthScore = Number(diagnostics.reachBreadthScore || 0);
      var reachDepthScore = Number(diagnostics.reachDepthScore || 0);
      var messageScore = Number(
        diagnostics.messageComprehensivenessScore != null
          ? diagnostics.messageComprehensivenessScore
          : (pillarScores.message || 0)
      );
      var signalDensityScore = Number(diagnostics.signalDensityScore || 0);
      var confidenceLabel = normalizeConfidenceLabel(
        diagnostics.confidence || (payload.factor && payload.factor.confidence),
        signalDensityScore
      );
      var confidenceDisplay = confidenceLabel.charAt(0).toUpperCase() + confidenceLabel.slice(1);

      var totalApiConnections = Math.max(0, Number(diagnostics.totalApiConnections || 0));
      var uniqueHostCount = Math.max(0, Number(diagnostics.uniqueHostCount || 0));
      var verifiedProofCount = Math.max(0, Number(diagnostics.verifiedProofCount || 0));
      var totalProofUrls = Math.max(0, Number(diagnostics.totalProofUrls || 0));
      var totalChannels = Math.max(0, Number(diagnostics.totalChannels || 0));
      var traditionalChannels = Math.max(0, Number(diagnostics.traditionalChannels || 0));
      var nonTraditionalChannels = Math.max(0, Number(diagnostics.nonTraditionalChannels || 0));
      var ownedChannels = Math.max(0, Number(diagnostics.ownedChannels || 0));
      var provisionedChannels = Math.max(0, Number(diagnostics.evidenceBackedChannels || 0));
      var dataProvisionCoverage = Number(diagnostics.dataProvisionCoverage || 0);
      var channelMixCoverage = Number(diagnostics.channelMixCoverage || 0);
      var provisioningDetail = totalChannels > 0
        ? (String(provisionedChannels) + '/' + String(totalChannels) + ' channels')
        : 'no channels mapped';

      var signalHtml = '';
      for (var i = 0; i < signals.length; i += 1) {
        var signal = signals[i] || {};
        var label = String(signal.label || signal.id || 'source');
        var ready = signal.ready === true;
        signalHtml += '<span class="cp-badge ' + (ready ? 'cp-badge--good' : 'cp-badge--low') + '">' + escapeHtml(label) + ': ' + (ready ? 'ready' : 'missing') + '</span>';
      }

      var html = '<h4>Measurement readiness</h4>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Scope</span><span class="cp-focus-value">' + escapeHtml(scopeLabel) + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Source coverage</span><strong class="cp-focus-value">' + escapeHtml(String(coveragePercent)) + '%</strong></p>';
      html += '<div class="cp-drilldown-meta">' + signalHtml + '</div>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Lens scores</span><span class="cp-focus-value">Data ' +
        escapeHtml(formatScorePercent(dataScore, 0)) + ' · Breadth ' +
        escapeHtml(formatScorePercent(reachBreadthScore, 0)) + ' · Depth ' +
        escapeHtml(formatScorePercent(reachDepthScore, 0)) + ' · Message ' +
        escapeHtml(formatScorePercent(messageScore, 0)) + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Channel mix</span><span class="cp-focus-value">Traditional ' +
        escapeHtml(String(traditionalChannels)) + ' · Non-traditional ' +
        escapeHtml(String(nonTraditionalChannels)) + ' · Owned ' +
        escapeHtml(String(ownedChannels)) + ' (' +
        escapeHtml(formatScorePercent(channelMixCoverage, 0)) + ')</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Provisioning</span><span class="cp-focus-value">' +
        escapeHtml(formatScorePercent(dataProvisionCoverage, 0) + ' (' + provisioningDetail + ')') + '</span></p>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Confidence</span><span class="cp-focus-value">' +
        escapeHtml(confidenceDisplay + ' (' + formatScorePercent(signalDensityScore, 0) + ')') +
        '</span></p>';
      html += '<div class="cp-drilldown-meta">';
      html += '<span class="cp-drilldown-chip">Channels: ' + escapeHtml(String(totalChannels)) + '</span>';
      html += '<span class="cp-drilldown-chip">Connections: ' + escapeHtml(String(totalApiConnections)) + '</span>';
      html += '<span class="cp-drilldown-chip">Unique hosts: ' + escapeHtml(String(uniqueHostCount)) + '</span>';
      html += '<span class="cp-drilldown-chip">Verified signals: ' + escapeHtml(String(verifiedProofCount)) + '/' + escapeHtml(String(totalProofUrls)) + '</span>';
      html += '</div>';
      html += '<p class="cp-focus-line"><span class="cp-focus-key">Marketing interaction</span><span class="cp-focus-value">Open ' +
        escapeHtml(formatRatePercent(marketing.openRate)) + ' · Click ' +
        escapeHtml(formatRatePercent(marketing.clickRate)) + ' · Reply ' +
        escapeHtml(formatRatePercent(marketing.replyRate)) + '</span></p>';

      return html;
    }

    function loadMeasurementReadiness(requestId, content) {
      if (activeFactorId !== 'amplification' || !content) {
        return;
      }

      var panel = content.querySelector('[data-measurement-readiness]');
      if (!panel) {
        return;
      }

      fetch('/api/my/scoring/measurement-readiness')
        .then(function(res) {
          if (!res.ok) {
            throw new Error('Unable to load measurement readiness');
          }
          return res.json();
        })
        .then(function(payload) {
          if (requestId !== activeRequestId || activeFactorId !== 'amplification') return;
          panel.innerHTML = renderMeasurementReadinessCard(payload);
        })
        .catch(function() {
          if (requestId !== activeRequestId || activeFactorId !== 'amplification') return;
          panel.innerHTML = '<h4>Measurement readiness</h4><p class="cp-empty">Telemetry is temporarily unavailable.</p>';
        });
    }

    function refreshActiveDrilldown(options) {
      options = options || {};
      var silent = !!options.silent;
      if (!activeFactorId) return;
      var panel = document.getElementById(panelId);
      var content = document.getElementById(contentId);
      if (!panel || !content) return;

      var requestId = activeRequestId + 1;
      activeRequestId = requestId;
      if (!silent) {
        content.innerHTML = '<p class="cp-loading">Refreshing snapshot...</p>';
      }

      fetch('/api/my/scoring/factor-drilldown/' + encodeURIComponent(activeFactorId))
        .then(function(res) { return res.json(); })
        .then(function(data) {
          if (requestId !== activeRequestId) return;
          renderDrilldown(data, content);
          loadMeasurementReadiness(requestId, content);
        })
        .catch(function() {
          if (requestId !== activeRequestId) return;
          if (!silent) {
            content.innerHTML = '<p class="cp-error">Error loading drilldown. Please try again.</p>';
          }
        });
    }

    function applyPrefillSuggestion(button) {
      var surfaceId = button && button.dataset ? button.dataset.surfaceId : '';
      var suggestedUrl = button && button.dataset ? String(button.dataset.url || '').trim() : '';
      if (!surfaceId || !suggestedUrl) return;

      var container = document.querySelector('.cp-proof-inputs[data-proof-inputs-for="' + surfaceId + '"]');
      if (!container) return;

      var targetInput = null;
      var inputs = container.querySelectorAll('.cp-proof-url-input[data-surface-id="' + surfaceId + '"]');
      for (var i = 0; i < inputs.length; i += 1) {
        var candidate = inputs[i];
        if (!candidate || String(candidate.value || '').trim()) continue;
        targetInput = candidate;
        break;
      }

      if (!targetInput) {
        var addButton = document.querySelector('.cp-proof-add[data-surface-id="' + surfaceId + '"]');
        if (addButton) {
          addProofInputRow(addButton);
          inputs = container.querySelectorAll('.cp-proof-url-input[data-surface-id="' + surfaceId + '"]');
          if (inputs && inputs.length) {
            targetInput = inputs[inputs.length - 1];
          }
        }
      }

      if (!targetInput) return;
      targetInput.value = suggestedUrl;

      var row = targetInput.closest ? targetInput.closest('.cp-proof-entry') : null;
      var submitButton = row ? row.querySelector('.cp-proof-submit[data-surface-id="' + surfaceId + '"]') : null;
      if (submitButton) {
        submitPresenceProof(submitButton);
      }
    }

    function submitPresenceProof(button) {
      var surfaceId = button && button.dataset ? button.dataset.surfaceId : '';
      if (!surfaceId) return;

      var row = button && button.closest ? button.closest('.cp-proof-entry') : null;
      var input = row ? row.querySelector('.cp-proof-url-input[data-surface-id="' + surfaceId + '"]') : null;
      var feedback = document.querySelector('.cp-proof-feedback[data-surface-id="' + surfaceId + '"]');
      if (!input || !feedback) return;

      var rawUrl = String(input.value || '').trim();
      if (!rawUrl) {
        feedback.textContent = 'Enter a URL before saving.';
        feedback.classList.add('cp-proof-feedback--error');
        feedback.classList.remove('cp-proof-feedback--success');
        return;
      }

      var parsedUrl;
      try {
        parsedUrl = new URL(rawUrl);
      } catch (_err) {
        feedback.textContent = 'Invalid URL format.';
        feedback.classList.add('cp-proof-feedback--error');
        feedback.classList.remove('cp-proof-feedback--success');
        return;
      }

      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        feedback.textContent = 'Only http(s) URLs are allowed.';
        feedback.classList.add('cp-proof-feedback--error');
        feedback.classList.remove('cp-proof-feedback--success');
        return;
      }

      parsedUrl.hash = '';
      var normalizedUrl = parsedUrl.toString();

      var current = presenceChecklistState[surfaceId] || {};
      var proofUrls = Array.isArray(current.proofUrls) ? current.proofUrls.slice(0) : [];
      var normalizedKey = normalizeUrlKey(normalizedUrl);
      var dedupedUrls = [normalizedUrl];
      for (var p = 0; p < proofUrls.length; p += 1) {
        var existingUrl = String(proofUrls[p] || '').trim();
        if (!existingUrl) continue;
        if (normalizeUrlKey(existingUrl) === normalizedKey) continue;
        dedupedUrls.push(existingUrl);
      }
      proofUrls = dedupedUrls;
      proofUrls = proofUrls.slice(0, 10);

      var existingProofChecks = Array.isArray(current.proofChecks) ? current.proofChecks.slice(0) : [];
      var proofChecks = [
        {
          url: normalizedUrl,
          status: 'pending',
          httpStatus: null,
          checkedAt: null,
          verifiedAt: null,
          finalUrl: normalizedUrl,
          source: 'manual',
          error: null,
        },
      ];
      for (var c = 0; c < existingProofChecks.length; c += 1) {
        var check = existingProofChecks[c] || {};
        var checkUrl = String(check.url || check.finalUrl || '').trim();
        if (!checkUrl) continue;
        if (normalizeUrlKey(checkUrl) === normalizedKey) continue;
        proofChecks.push(check);
      }
      proofChecks = proofChecks.slice(0, 24);

      presenceChecklistState[surfaceId] = {
        id: surfaceId,
        status: current.status || 'partial',
        pageUrlCount: Math.max(1, Number(current.pageUrlCount || 0)),
        apiConnectedCount: Number(current.apiConnectedCount || 0),
        proofUrls: proofUrls,
        proofChecks: proofChecks,
      };

      var payload = {
        verifyProofUrls: true,
        entries: [
          {
            id: surfaceId,
            status: current.status === 'active' ? 'active' : 'partial',
            pageUrlCount: Math.max(1, Number(current.pageUrlCount || 0)),
            proofUrls: proofUrls,
            proofChecks: proofChecks,
          }
        ]
      };

      button.disabled = true;
      feedback.textContent = 'Saving proof URL...';
      feedback.classList.remove('cp-proof-feedback--error');
      feedback.classList.remove('cp-proof-feedback--success');

      fetch('/api/my/distribution-surfaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(function(res) {
          if (!res.ok) throw new Error('Failed to save proof URL.');
          return res.json();
        })
        .then(function(result) {
          var queued = Number(result && result.meta ? result.meta.verificationQueued || 0 : 0);
          feedback.textContent = queued > 0
            ? 'Link saved. Verifying URL in background...'
            : 'Link saved. Refreshing checklist...';
          feedback.classList.remove('cp-proof-feedback--error');
          feedback.classList.add('cp-proof-feedback--success');
          input.value = '';
          refreshActiveDrilldown({ silent: true });
          if (queued > 0) {
            scheduleVerificationRefresh(4, 1500);
          }
        })
        .catch(function(err) {
          feedback.textContent = err && err.message ? err.message : 'Unable to save proof URL.';
          feedback.classList.add('cp-proof-feedback--error');
          feedback.classList.remove('cp-proof-feedback--success');
        })
        .finally(function() {
          button.disabled = false;
        });
    }

    function renderDrilldown(data, content) {
      if (!data || !data.success || !data.drilldown) {
        content.innerHTML = '<p class="cp-error">No drilldown data available.</p>';
        return;
      }

      var d = data.drilldown;
      var hasMilestone = !!d.milestone;
      var hasChecklist = Array.isArray(d.presenceChecklist) && d.presenceChecklist.length > 0;
      var milestoneChip = '';
      if (hasMilestone) {
        if (d.milestone.next) {
          milestoneChip = '<span class="cp-drilldown-chip">Next: ' + escapeHtml(String(d.milestone.next)) + ' (' + escapeHtml(String(d.milestone.pointsRemaining || 0)) + ' pts)</span>';
        } else {
          milestoneChip = '<span class="cp-drilldown-chip">Stage: ' + escapeHtml(String(d.milestone.current || 'Optimized')) + '</span>';
        }
      }
      var sourceNotice = data.notice
        ? '<div class="cp-drilldown-notice">' + escapeHtml(data.notice) + '</div>'
        : '';
      var html = '<div class="cp-drilldown-layout">';

      html += sourceNotice;

      // Primary: plain-English opportunities
      html += renderPriorityDigest(d);

      // Primary: input forms for adding proof URLs (main user action)
      if (hasChecklist) {
        html += '<section class="cp-drilldown-card cp-drilldown-card--checklist">';
        html += renderPresenceChecklist(d);
        html += '</section>';
      }

      // Secondary (collapsed): technical scoring details for agents / power users
      html += '<details class="cp-drilldown-technical">';
      html += '<summary class="cp-drilldown-technical-summary">Technical details</summary>';
      html += '<section class="cp-drilldown-card cp-drilldown-card--details">';
      html += renderDrilldownDetails(d, milestoneChip);
      html += '</section>';
      if (activeFactorId === 'amplification') {
        html += '<section class="cp-drilldown-card cp-drilldown-card--measurement" data-measurement-readiness>';
        html += '<p class="cp-loading">Loading measurement readiness...</p>';
        html += '</section>';
      }
      html += '</details>';

      html += '</div>';
      content.innerHTML = html;
    }

    function openFactorDrilldown(card) {
      var factorId = normalizeFactorId(card && card.dataset ? card.dataset.scoringCategory : '');
      if (!factorId) return;
      activeFactorId = factorId;
      clearVerificationRefresh();

      var panel = document.getElementById(panelId);
      var content = document.getElementById(contentId);
      var title = document.getElementById(titleId);
      if (!panel || !content || !title) return;

      var factorNames = {
        presence: 'Presence',
        amplification: 'Amplification',
        qualification: 'Qualification',
      };
      title.textContent = factorNames[factorId] || factorId;
      setActiveCard(card);

      panel.hidden = false;
      panel.classList.add('open');
      content.innerHTML = '<p class="cp-loading">Loading snapshot...</p>';
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

      var requestId = activeRequestId + 1;
      activeRequestId = requestId;

      fetch('/api/my/scoring/factor-drilldown/' + encodeURIComponent(factorId))
        .then(function(res) { return res.json(); })
        .then(function(data) {
          if (requestId !== activeRequestId) return;
          renderDrilldown(data, content);
          loadMeasurementReadiness(requestId, content);
        })
        .catch(function() {
          if (requestId !== activeRequestId) return;
          content.innerHTML = '<p class="cp-error">Error loading drilldown. Please try again.</p>';
        });
    }

    document.addEventListener('click', function(e) {
      var suggestBtn = e.target && e.target.closest ? e.target.closest('.cp-proof-suggest') : null;
      if (suggestBtn) {
        applyPrefillSuggestion(suggestBtn);
        return;
      }

      var addBtn = e.target && e.target.closest ? e.target.closest('.cp-proof-add') : null;
      if (addBtn) {
        addProofInputRow(addBtn);
        return;
      }

      var proofBtn = e.target && e.target.closest ? e.target.closest('.cp-proof-submit') : null;
      if (proofBtn) {
        submitPresenceProof(proofBtn);
        return;
      }

      var card = e.target && e.target.closest ? e.target.closest(factorCardSelector) : null;
      if (card) {
        openFactorDrilldown(card);
        return;
      }

      var closeBtn = e.target && e.target.closest ? e.target.closest('.cp-drilldown-close') : null;
      if (closeBtn) {
        closeDrilldownPanel();
      }
    });

    document.addEventListener('keydown', function(e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var card = e.target && e.target.closest ? e.target.closest(factorCardSelector) : null;
      if (!card) return;
      e.preventDefault();
      openFactorDrilldown(card);
    });
  })();
`;
}
