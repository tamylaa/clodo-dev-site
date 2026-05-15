/**
 * Cockpit AI Module
 * Chat, content rewrites, and forecast generation
 */

import { COCKPIT_AI_COPY } from '../../../config/cockpit-ai-copy.mjs';

export function getAICode() {
  const aiCopyJSON = JSON.stringify(COCKPIT_AI_COPY).replace(/<\//g, '<\\/');
  return `
  // ══════════════════════════════════════════════════════════════
  // AI ENGINE — Chat, Content Rewrites, Forecasts
  // ══════════════════════════════════════════════════════════════

  var AI_COPY = ${aiCopyJSON};

  function formatCopy(template, vars) {
    var input = String(template || '');
    var map = vars || {};
    return input.replace(/\{([a-zA-Z0-9_]+)\}/g, function(_, key) {
      return Object.prototype.hasOwnProperty.call(map, key) ? String(map[key]) : '';
    });
  }

  function formatSuffix(value) {
    return Number(value) === 1 ? '' : 's';
  }

  var aiChatHistory = [];

  // ── Billing Error Handler ─────────────────────────────────────
  // Handles 402 (insufficient credits) and 403 (no subscription) responses
  // from the AI gate, showing upgrade/top-up prompts instead of generic errors.
  function handleBillingError(response, featureLabel) {
    return response.json().then(function(data) {
      // Support both old format (data.balance) and new envelope (data.meta.balance)
      var meta = data.meta || {};
      var balance = data.balance || meta.balance || 0;
      var cost = data.cost || meta.cost || 1;
      var topUpUrl = data.topUpUrl || meta.topUpUrl || '/my/billing';
      var upgradeUrl = data.upgradeUrl || meta.upgradeUrl || '/my/billing';
      var feature = featureLabel || AI_COPY.FEATURE_CHAT;

      if (response.status === 402) {
        // Insufficient credits — show top-up prompt
        return {
          isBillingError: true,
          html: '<div class="ai-billing-nudge">' +
            '<div class="ai-billing-icon">&#x1F4B3;</div>' +
            '<strong>' + escH(AI_COPY.BILLING_INSUFFICIENT_TITLE) + '</strong><br>' +
            '<span class="ai-billing-note">' +
            escH(formatCopy(AI_COPY.BILLING_INSUFFICIENT_BODY, {
              feature: feature,
              balance: balance,
              cost: cost,
              creditSuffix: formatSuffix(cost)
            })) +
            '</span><br>' +
            '<a href="' + escH(topUpUrl) + '" class="ai-billing-btn">' + escH(AI_COPY.BILLING_TOP_UP_CTA) + '</a>' +
            '</div>',
          toast: AI_COPY.BILLING_INSUFFICIENT_TOAST
        };
      } else if (response.status === 403) {
        // No active subscription — show upgrade prompt
        return {
          isBillingError: true,
          html: '<div class="ai-billing-nudge">' +
            '<div class="ai-billing-icon">&#x1F512;</div>' +
            '<strong>' + escH(AI_COPY.BILLING_PLAN_REQUIRED_TITLE) + '</strong><br>' +
            '<span class="ai-billing-note">' +
            escH(AI_COPY.BILLING_PLAN_REQUIRED_BODY) +
            '</span><br>' +
            '<a href="' + escH(upgradeUrl) + '" class="ai-billing-btn">' + escH(AI_COPY.BILLING_UPGRADE_CTA) + '</a>' +
            '</div>',
          toast: AI_COPY.BILLING_PLAN_REQUIRED_TOAST
        };
      }
      return { isBillingError: false };
    }).catch(function() {
      return {
        isBillingError: true,
        html: '',
        toast: response.status === 403 ? AI_COPY.BILLING_PLAN_REQUIRED_TOAST : AI_COPY.BILLING_INSUFFICIENT_TOAST
      };
    });
  }

  // Read billing headers from successful AI responses for credit balance display
  function updateCreditDisplay(response) {
    var balance = response.headers.get('X-Credit-Balance');
    var warning = response.headers.get('X-Billing-Warning');
    if (balance !== null) {
      var balanceNum = parseInt(balance, 10);
      var indicator = document.getElementById('ai-credit-balance');
      if (indicator && !Number.isNaN(balanceNum)) {
        indicator.textContent = formatCopy(AI_COPY.CREDIT_BALANCE_LABEL, { balance: balanceNum });
        indicator.style.color = balanceNum <= 5 ? 'var(--warn)' : 'var(--muted)';
      }
    }
    if (warning) {
      var handledByUpgradeNudge = false;
      if (window.__upgradeNudge && typeof window.__upgradeNudge.checkBillingWarnings === 'function') {
        window.__upgradeNudge.checkBillingWarnings(response);
        handledByUpgradeNudge = true;
      }
      var warnings = warning.split(',');
      for (var i = 0; i < warnings.length; i++) {
        var currentWarning = warnings[i].trim();
        if (currentWarning === 'zero_credits') {
          if (!handledByUpgradeNudge) {
            showToast(AI_COPY.CREDIT_WARNING_ZERO);
          }
        } else if (currentWarning.indexOf('low_credits:') === 0) {
          var remainingCredits = parseInt(currentWarning.split(':')[1], 10);
          if (!handledByUpgradeNudge && !Number.isNaN(remainingCredits)) {
            showToast(formatCopy(AI_COPY.CREDIT_WARNING_LOW, {
              remaining: remainingCredits,
              creditSuffix: formatSuffix(remainingCredits)
            }));
          }
        } else if (currentWarning.indexOf('expiring_soon:') === 0) {
          var remainingDays = parseInt(currentWarning.split(':')[1], 10);
          if (!Number.isNaN(remainingDays)) {
            showToast(formatCopy(AI_COPY.CREDIT_WARNING_EXPIRING, {
              days: remainingDays,
              daySuffix: formatSuffix(remainingDays)
            }));
          }
        }
      }
    }
  }

  // Generate proactive opening message based on real data analysis
  function generateProactiveOpeningMessage() {
    var kpis = D.kpis || {};
    var siteStats = D.siteStats || {};
    var ranked = D.ranked || [];
    var health = D.health || {};

    // Calculate key metrics
    var impressions = kpis.impressions || 0;
    var clicks = kpis.clicks || 0;
    var ctr = kpis.ctr || 0;
    var position = kpis.position || 0;
    var potential = kpis.potential || 0;
    var cfVisitors = siteStats.cfVisitors || 0;
    var cfCacheHitRate = siteStats.cfCacheHitRate || 0;

    // Analyze the biggest opportunity
    var messages = [];

    // Message 1: Low CTR issue (most common problem)
    if (impressions > 1000 && ctr < 0.02) {
      var missedClicks = Math.round(impressions * 0.05 - clicks); // Assuming 5% is good CTR
      messages.push(impressions.toLocaleString() + ' people saw your results this period. Only ' + clicks.toLocaleString() + ' clicked through. The gap isn\\'t your ranking — it\\'s your titles. Want me to rewrite the worst 3 offenders right now?');
    }

    // Message 2: Traffic decline
    if (siteStats.trafficTrend === 'declining' || (kpis.clicksDelta && kpis.clicksDelta < -10)) {
      var declinePct = Math.abs(kpis.clicksDelta || kpis.impressionsDelta || 0);
      messages.push('Traffic dropped ' + declinePct.toFixed(0) + '% this week. I\\'ve traced it to a likely cause — want to see what I found?');
    }

    // Message 3: Page 1 keywords with zero clicks
    var page1Keywords = ranked.filter(function(r) {
      return r.position && r.position <= 10 && r.clicks === 0;
    });
    if (page1Keywords.length > 5) {
      messages.push('You have ' + page1Keywords.length + ' keywords ranking on page 1 generating zero clicks. That\\'s actually good news — you\\'re ranking, just not converting. I can fix this. Where do you want to start?');
    }

    // Message 4: High potential untapped
    if (potential > 50) {
      messages.push('You could get ' + potential + ' more visitors if your almost-top-3 keywords reached the top spot. These are low-hanging fruit ready to pick. Want me to show you which ones?');
    }

    // Message 5: Cache performance issue
    if (cfCacheHitRate > 0 && cfCacheHitRate < 0.7) {
      messages.push('Your cache hit rate is only ' + (cfCacheHitRate * 100).toFixed(0) + '%. That\\'s adding avoidable load time. I can show you what to optimize first.');
    }

    // Message 6: Generic but data-driven fallback
    if (messages.length === 0) {
      if (ranked.length > 0) {
        var topIssue = ranked[0];
        messages.push('Your biggest opportunity right now is fixing "' + (topIssue.title || 'content issue') + '". It could bring you ' + (topIssue.potentialClicks || 10) + ' more visitors per day. Want to tackle this together?');
      } else {
        messages.push(formatCopy(AI_COPY.PROACTIVE_FALLBACK_NO_DATA, { ctrPct: (ctr * 100).toFixed(1) }));
      }
    }

    // Return random message from available options
    return messages[Math.floor(Math.random() * messages.length)];
  }

  window.initializeAIChat = function() {
    var messages = document.getElementById('ai-chat-messages');
    if (!messages) return;

    // Clear any existing messages and add proactive opening
    messages.innerHTML = '';

    var proactiveMessage = generateProactiveOpeningMessage();

    var proactiveDiv = document.createElement('div');
    proactiveDiv.className = 'ai-chat-msg ai-msg-system';
    proactiveDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">' + escH(proactiveMessage) + '</div>';
    messages.appendChild(proactiveDiv);

    // Add to history for context
    aiChatHistory = [{
      role: 'assistant',
      content: proactiveMessage
    }];

    // Setup mobile scroll-to-input behavior
    var input = document.getElementById('ai-chat-input');
    if (input) {
      input.addEventListener('focus', function() {
        // Delay to allow keyboard to appear
        setTimeout(function() {
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
      });
    }
  };

  // Client-side response formatter: escapes HTML, adds line breaks and basic formatting
  function processAIResponse(text) {
    if (!text || typeof text !== 'string') return text || '';
    // Escape HTML entities first (reuse cockpit escH helper)
    var safe = escH(text);
    // Convert markdown bold **text** → <strong>
    safe = safe.replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>');
    // Convert double newlines to paragraph breaks, single to <br>
    safe = safe.replace(/\\n\\n/g, '<br><br>');
    safe = safe.replace(/\\n/g, '<br>');
    return safe;
  }

  window.sendAIChat = function() {
    var input = document.getElementById('ai-chat-input');
    if (!input || input.disabled) {
      showToast(AI_COPY.ACCESS_REQUIRED_TOAST);
      return;
    }
    var msg = (input.value || '').trim();
    if (!msg) return;
    input.value = '';

    var messages = document.getElementById('ai-chat-messages');

    // Add user message
    var userDiv = document.createElement('div');
    userDiv.className = 'ai-chat-msg ai-msg-user';
    userDiv.innerHTML = '<span class="ai-msg-icon">You</span><div class="ai-msg-body">' + escH(msg) + '</div>';
    messages.appendChild(userDiv);
    messages.scrollTop = messages.scrollHeight;

    // Add loading indicator
    var loadDiv = document.createElement('div');
    loadDiv.className = 'ai-chat-msg ai-msg-system ai-msg-loading';
    loadDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body"><span class="ai-typing">Thinking…</span></div>';
    messages.appendChild(loadDiv);
    messages.scrollTop = messages.scrollHeight;

    aiChatHistory.push({ role: 'user', content: msg });

    fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: msg,
        history: aiChatHistory.slice(-10), // Last 10 messages for context
        context: {
          // Current session data
          health: D.health,
          kpis: D.kpis,
          siteStats: D.siteStats,
          keywordTrends: D.keywordTrends,
          ranked: D.ranked,

          // GSC data and rankings (from consolidatedData)
          gscData: D.consolidatedData && D.consolidatedData.gsc || null,
          keywordRankings: D.ranked,
          domainAuthority: null,

          // All opportunity items
          opportunities: D.opportunities,

          // Completed tasks and action items (derived from ranked)
          completedTasks: (D.ranked || []).filter(function(r) { return r.status === 'completed' || r.status === 'verified'; }),
          actionItems: D.ranked,

          // Recent forecasts and predictions
          aiForecasts: D.aiForecasts,

          // Session history (not available client-side)
          sessionHistory: []
        }
      })
    }).then(function(r) {
      // Check for billing errors (402/403) before parsing success response
      if (r.status === 402 || r.status === 403) {
        return handleBillingError(r, AI_COPY.FEATURE_CHAT).then(function(billing) {
          messages.removeChild(loadDiv);
          var nudgeDiv = document.createElement('div');
          nudgeDiv.className = 'ai-chat-msg ai-msg-system ai-msg-billing';
          nudgeDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">' + (billing.html || escH(billing.toast)) + '</div>';
          messages.appendChild(nudgeDiv);
          messages.scrollTop = messages.scrollHeight;
          return null; // Signal to skip normal handling
        });
      }
      updateCreditDisplay(r);
      return r.json();
    }).then(function(data) {
      if (!data) return; // Billing error already handled
      messages.removeChild(loadDiv);
      var reply = (data.response || data.message || data.reply || 'Sorry, I could not generate a response.').trim();
      aiChatHistory.push({ role: 'assistant', content: reply });

      // Process AI response to add task links and formatting
      var processedReply = processAIResponse(reply);

      var aiDiv = document.createElement('div');
      aiDiv.className = 'ai-chat-msg ai-msg-system';
      aiDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">' + processedReply + '</div>';
      messages.appendChild(aiDiv);
      messages.scrollTop = messages.scrollHeight;
    }).catch(function(err) {
      messages.removeChild(loadDiv);
      var errDiv = document.createElement('div');
      errDiv.className = 'ai-chat-msg ai-msg-system ai-msg-error';
      errDiv.innerHTML = '<span class="ai-msg-icon">⬡</span><div class="ai-msg-body">Failed to reach AI Engine. Please try again.</div>';
      messages.appendChild(errDiv);
      messages.scrollTop = messages.scrollHeight;
    });
  };

  window.sendAIChatOnEnter = function(_el, event) {
    if (!event || event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    window.sendAIChat();
  };

  window.askAISuggestion = function(text) {
    var input = document.getElementById('ai-chat-input');
    if (!input || input.disabled) {
      showToast(AI_COPY.ACCESS_REQUIRED_TOAST);
      return;
    }
    input.value = text;
    sendAIChat();
  };

  window.openAIChatPrompt = async function(promptText, toastText) {
    if (typeof window.switchView === 'function') {
      await window.switchView('ai');
    }

    var input = document.getElementById('ai-chat-input');
    if (!input || input.disabled) {
      showToast(AI_COPY.ACCESS_REQUIRED_TOAST);
      return;
    }

    input.value = String(promptText || '');
    input.focus();
    if (toastText) {
      showToast(toastText);
    }
  };

  window.startContentBrief = function(keyword) {
    // Switch to AI view and pre-fill the chat with a content brief request
    if (typeof switchView === 'function') switchView('ai');
    var input = document.getElementById('ai-chat-input');
    if (input && input.disabled) {
      showToast(AI_COPY.ACCESS_REQUIRED_TOAST);
      return;
    }
    if (input) {
      input.value = 'Create a content brief for the keyword: ' + keyword;
      input.focus();
    }
    showToast('Content brief request ready — press Enter to send');
  };

  var lastRewriteGenerationTime = 0;
  var rewriteGenerationInProgress = false;

  window.generateContentRewrites = function() {
    // Debounce: prevent more than one request every 10 seconds
    var now = Date.now();
    if (rewriteGenerationInProgress) {
      showToast('Generation already in progress…');
      return;
    }
    if (now - lastRewriteGenerationTime < 10000) {
      var waitTime = Math.ceil((10000 - (now - lastRewriteGenerationTime)) / 1000);
      showToast('Please wait ' + waitTime + 's before generating again');
      return;
    }

    rewriteGenerationInProgress = true;
    showToast('Generating AI content rewrites…');
    var btn = document.querySelector('.ai-rewrites-controls .btn-small');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }

    fetch('/api/ai/generate-rewrites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }).then(function(r) { 
      if (r.status === 402 || r.status === 403) {
        return handleBillingError(r, AI_COPY.FEATURE_REWRITES).then(function(billing) {
          showToast(billing.toast);
          if (btn) { btn.disabled = false; btn.textContent = 'Generate fresh suggestions'; }
          rewriteGenerationInProgress = false;
          return null;
        });
      }
      updateCreditDisplay(r);
      if (r.status === 429) {
        throw new Error('Rate limited by AI Engine. Please wait a minute and try again.');
      }
      if (!r.ok) {
        throw new Error(AI_COPY.REWRITE_REQUEST_FAILED);
      }
      return r.json(); 
    }).then(function(data) {
      if (!data) return; // Billing error already handled
      lastRewriteGenerationTime = Date.now();
      if (data.success && data.rewrites) {
        renderRewritesList(data.rewrites);
        showToast('Content rewrites generated — ' + (data.rewrites.length || 0) + ' pages');
      } else {
        showToast(data.error || 'Failed to generate rewrites');
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Generate fresh suggestions'; }
      rewriteGenerationInProgress = false;
    }).catch(function(err) {
      lastRewriteGenerationTime = Date.now();
      showToast(err.message || 'Unable to generate content rewrites right now.');
      if (btn) { btn.disabled = false; btn.textContent = 'Generate fresh suggestions'; }
      rewriteGenerationInProgress = false;
    });
  };


  function renderRewritesList(rewrites) {
    var container = document.getElementById('ai-rewrites-list');
    if (!container) return;
    if (!rewrites || rewrites.length === 0) {
      container.innerHTML = '<div class="empty-state-card"><span class="empty-icon">⬡</span><p>No content rewrites available.</p></div>';
      return;
    }
    var html = '';
    rewrites.forEach(function(rw, idx) {
      var path = (rw.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
      var titleVal = rwStr(rw.title);
      var descVal = rwStr(rw.description);
      
      // Try multiple fields for original title
      var origTitle = rwStr(rw.originalTitle) 
        || rwStr(rw.currentTitle) 
        || rwStr(rw.current_title)
        || rwStr(rw.before_title) 
        || (rw.hasPrevious ? rwStr(rw.previous_title) : '')
        || '(No previous record)';
      
      // Try multiple fields for original description
      var origDesc = rwStr(rw.originalDescription) 
        || rwStr(rw.currentDescription)
        || rwStr(rw.current_description)
        || rwStr(rw.before_description)
        || (rw.hasPrevious ? rwStr(rw.previous_description) : '')
        || '(No previous record)';
      
      var reasonVal = rwStr(rw.reasoning);
      var rewriteId = rw.id || ('rw-' + idx);
      
      html += '<div class="ai-rewrite-card-full" id="rw-' + rewriteId + '">';
      html += '<div class="ai-rw-url-full">' + (rw.url ? '<a href="' + escH(rw.url) + '" target="_blank" rel="noopener">' + escH(path) + '</a>' : escH(path)) + '</div>';
      
      if (titleVal) {
        html += '<div class="ai-rw-field"><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Current</span>';
        html += '<div class="ai-rw-before">' + escH(origTitle) + '</div>';
        html += '</div><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Suggested</span>';
        html += '<div class="ai-rw-after">' + escH(titleVal) + '</div>';
        html += '<button class="copy-btn-labeled" data-copy-text="' + escH(titleVal) + '" data-action="callFnWithEl" data-fn="copyText" data-arg1="' + escH(titleVal) + '">Copy title</button>';
        html += '</div></div>';
      }
      
      if (descVal) {
        html += '<div class="ai-rw-field"><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Current</span>';
        html += '<div class="ai-rw-before">' + escH(origDesc) + '</div>';
        html += '</div><div class="ai-rw-column">';
        html += '<span class="ai-rw-label">Suggested</span>';
        html += '<div class="ai-rw-after">' + escH(descVal) + '</div>';
        html += '<button class="copy-btn-labeled" data-copy-text="' + escH(descVal) + '" data-action="callFnWithEl" data-fn="copyText" data-arg1="' + escH(descVal) + '">Copy description</button>';
        html += '</div></div>';
      }
      
      if (reasonVal) {
        html += '<div class="ai-rw-reasoning"><strong>AI Reasoning:</strong> ' + escH(reasonVal) + '</div>';
      }
      if (rw.confidence) {
        var rwC = Math.round(rw.confidence > 1 ? rw.confidence : rw.confidence * 100);
        html += '<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ' + rwC + '%"></span> ' + rwC + '% confidence</div>';
      }
      if (rw.duplicateNote) {
        html += '<div class="ai-rw-note">' + escH(rw.duplicateNote) + '</div>';
      }
      html += '<div class="ai-rw-actions">';
      html += '<button class="rw-accept-btn" data-rewrite-id="' + escH(rewriteId) + '" data-action="callFn" data-fn="acceptRewrite" data-arg1="' + escH(rewriteId) + '">✓ Accept</button>';
      html += '<button class="rw-reject-btn" data-rewrite-id="' + escH(rewriteId) + '" data-action="callFn" data-fn="rejectRewrite" data-arg1="' + escH(rewriteId) + '">✗ Reject</button>';
      html += '</div>';
      html += '</div>';
    });
    container.innerHTML = html;
  }

  var lastForecastGenerationTime = 0;
  var forecastGenerationInProgress = false;

  window.generateForecasts = function() {
    // Debounce: prevent more than one request every 10 seconds
    var now = Date.now();
    if (forecastGenerationInProgress) {
      showToast('Forecast generation already in progress…');
      return;
    }
    if (now - lastForecastGenerationTime < 10000) {
      var waitTime = Math.ceil((10000 - (now - lastForecastGenerationTime)) / 1000);
      showToast('Please wait ' + waitTime + 's before generating again');
      return;
    }

    forecastGenerationInProgress = true;
    showToast('Generating AI forecasts…');
    var btn = document.querySelector('.ai-forecast-controls .btn-small');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }

    fetch('/api/ai/generate-forecasts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }).then(function(r) { 
      if (r.status === 402 || r.status === 403) {
        return handleBillingError(r, AI_COPY.FEATURE_FORECASTS).then(function(billing) {
          showToast(billing.toast);
          if (btn) { btn.disabled = false; btn.textContent = '🔮 Generate Forecasts'; }
          forecastGenerationInProgress = false;
          return null;
        });
      }
      updateCreditDisplay(r);
      if (r.status === 429) {
        throw new Error('Rate limited by AI Engine. Please wait a minute and try again.');
      }
      if (!r.ok) {
        throw new Error(AI_COPY.FORECAST_REQUEST_FAILED);
      }
      return r.json(); 
    }).then(function(data) {
      if (!data) return; // Billing error already handled
      lastForecastGenerationTime = Date.now();
      if (data.success) {
        var forecasts = data.forecasts || {};
        if (typeof forecasts !== 'object' || Array.isArray(forecasts)) forecasts = { predictions: Array.isArray(forecasts) ? forecasts : [] };
        if (data.predictions && !forecasts.predictions) forecasts.predictions = data.predictions;
        if (data.opportunities && !forecasts.opportunities) forecasts.opportunities = data.opportunities;
        if ((forecasts.predictions && forecasts.predictions.length) || (Array.isArray(data.forecasts) && data.forecasts.length)) {
          renderForecastCards(forecasts);
          showToast('Forecasts generated successfully');
        } else {
          showToast(data.message || 'Forecast generated but no prediction data returned');
        }
      } else {
        showToast(data.error || 'Failed to generate forecasts');
      }
      if (btn) { btn.disabled = false; btn.textContent = '🔮 Generate Forecasts'; }
      forecastGenerationInProgress = false;
    }).catch(function(err) {
      lastForecastGenerationTime = Date.now();
      showToast(err.message || 'Unable to generate forecasts right now.');
      if (btn) { btn.disabled = false; btn.textContent = '🔮 Generate Forecasts'; }
      forecastGenerationInProgress = false;
    });
  };

  window.loadForecasts = function() {
    showToast('Loading forecasts…');
    fetch('/api/ai/forecasts').then(function(r) {
      if (r.status === 402 || r.status === 403) {
        return handleBillingError(r, AI_COPY.FEATURE_FORECASTS).then(function(billing) {
          showToast(billing.toast);
          return null;
        });
      }
      updateCreditDisplay(r);
      return r.json();
    }).then(function(data) {
      if (!data) return;
      if (data.success) {
        var forecasts = data.forecasts || {};
        if (typeof forecasts !== 'object' || Array.isArray(forecasts)) forecasts = { predictions: Array.isArray(forecasts) ? forecasts : [] };
        if (data.predictions && !forecasts.predictions) forecasts.predictions = data.predictions;
        if (data.opportunities && !forecasts.opportunities) forecasts.opportunities = data.opportunities;
        if ((forecasts.predictions && forecasts.predictions.length) || (Array.isArray(data.forecasts) && data.forecasts.length)) {
          renderForecastCards(forecasts);
          showToast('Forecasts loaded');
        } else {
          showToast('No forecasts available yet');
        }
      } else {
        showToast('No forecasts available yet');
      }
    }).catch(function() {
      showToast('Failed to load forecasts');
    });
  };

  function renderForecastCards(forecasts) {
    var container = document.getElementById('ai-forecast-container');
    if (!container) return;
    var preds = forecasts.predictions || (Array.isArray(forecasts) ? forecasts : []);
    if (!Array.isArray(preds)) preds = [];
    if (!preds.length) {
      container.innerHTML = '<div class="empty-state-card"><span class="empty-icon">📊</span><p>No predictions in the forecast data.</p></div>';
      return;
    }

    var html = '';

    if (forecasts.overallOutlook) {
      html += '<div class="ai-fc-outlook"><span class="ai-fc-outlook-icon">⬡</span><p>' + escH(forecasts.overallOutlook) + '</p></div>';
    }

    html += '<div class="ai-forecast-grid">';
    preds.slice(0, 6).forEach(function(f) {
      var pct = f.changePercent || 0;
      var isGood = f.invertSentiment ? pct <= 0 : pct >= 0;
      var changeClass = isGood ? 'positive' : 'negative';
      var sign = pct >= 0 ? '+' : '';
      var suffix = f.displaySuffix || '';
      var fmtVal = function(v) { return v != null ? v.toLocaleString() + suffix : '—'; };
      var confPct = f.confidence ? Math.round(f.confidence > 1 ? f.confidence : f.confidence * 100) : 0;
      html += '<div class="ai-forecast-card">';
      html += '<div class="ai-fc-metric">' + escH(f.metric || f.keyword || 'Traffic') + '</div>';
      html += '<div class="ai-fc-values">';
      html += '<span class="ai-fc-current">' + fmtVal(f.currentValue) + '</span>';
      html += '<span class="ai-fc-arrow">→</span>';
      html += '<span class="ai-fc-predicted">' + fmtVal(f.predictedValue) + '</span>';
      html += '</div>';
      html += '<div class="ai-fc-change ' + changeClass + '">' + sign + pct.toFixed(1) + '% predicted' + (f.invertSentiment && pct > 0 ? ' ⚠' : '') + '</div>';
      if (confPct > 0) {
        html += '<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ' + confPct + '%"></span> ' + confPct + '% confidence</div>';
      }
      if (f.reasoning) {
        html += '<div class="ai-fc-reasoning">' + escH(f.reasoning) + '</div>';
      }
      html += '</div>';
    });
    html += '</div>';

    var risks = forecasts.risks || [];
    var opps = forecasts.opportunities || [];
    if (risks.length || opps.length) {
      html += '<div class="ai-fc-signals">';
      if (risks.length) {
        html += '<div class="ai-fc-signal-group"><h4 class="ai-fc-signal-heading ai-fc-risks-heading">⚠ Risks</h4><ul class="ai-fc-signal-list">';
        risks.forEach(function(r) { html += '<li>' + escH(r) + '</li>'; });
        html += '</ul></div>';
      }
      if (opps.length) {
        html += '<div class="ai-fc-signal-group"><h4 class="ai-fc-signal-heading ai-fc-opps-heading">✦ Opportunities</h4><ul class="ai-fc-signal-list">';
        opps.forEach(function(o) { html += '<li>' + escH(o) + '</li>'; });
        html += '</ul></div>';
      }
      html += '</div>';
    }

    var summaryText = '';
    if (typeof forecasts.summary === 'string') {
      summaryText = forecasts.summary;
      var trimmedSummary = String(summaryText).trim();
      if (trimmedSummary.charAt(0) === '{' && trimmedSummary.charAt(trimmedSummary.length - 1) === '}') {
        try {
          var parsedSummary = JSON.parse(trimmedSummary);
          var keyInsight = parsedSummary.keyInsight || parsedSummary.summary || parsedSummary.message || '';
          if (keyInsight) {
            summaryText = keyInsight;
            if (parsedSummary.dataPoints && parsedSummary.forecastHorizon) {
              summaryText += ' (based on ' + parsedSummary.dataPoints + ' data points, ' + parsedSummary.forecastHorizon + '-day horizon).';
            }
          }
        } catch (_jsonErr) {
          // Keep original text when the string is not valid JSON.
        }
      }
    } else if (forecasts.summary && typeof forecasts.summary === 'object') {
      summaryText = forecasts.summary.keyInsight || forecasts.summary.text || forecasts.summary.message || forecasts.summary.summary || '';
      if (!summaryText) {
        try {
          summaryText = JSON.stringify(forecasts.summary);
        } catch (_err) {
          summaryText = '';
        }
      }
    }
    if (!summaryText || String(summaryText).trim() === '[object Object]') {
      summaryText = forecasts.overallOutlook || forecasts.situation || '';
    }
    if (summaryText) {
      html += '<div class="ai-forecast-summary"><strong>Summary:</strong> ' + escH(summaryText) + '</div>';
    }
    container.innerHTML = html;
  }

  window.acceptRewrite = function(rewriteId) {
    fetch('/api/ai/approve-rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rewriteId: rewriteId })
    }).then(function(r) {
      if (r.status === 402 || r.status === 403) {
        return handleBillingError(r, AI_COPY.FEATURE_REWRITE_FEEDBACK).then(function(billing) {
          showToast(billing.toast);
          return null;
        });
      }
      updateCreditDisplay(r);
      return r.json();
    }).then(function(data) {
      if (!data) return;
      if (data.success) {
        var card = document.getElementById('rw-' + rewriteId);
        if (card) { card.classList.add('accepted'); }
        showToast('Rewrite accepted & added to Action tab');
      } else {
        showToast(data.error || 'Failed to accept rewrite');
      }
    }).catch(function() {
      showToast(AI_COPY.REWRITE_SAVE_FAILED);
    });
  };

  window.rejectRewrite = function(rewriteId) {
    var card = document.getElementById('rw-' + rewriteId);
    var feedback = prompt('What should be different? (optional)');
    
    fetch('/api/ai/reject-rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rewriteId: rewriteId, feedback: feedback || '' })
    }).then(function(r) {
      if (r.status === 402 || r.status === 403) {
        return handleBillingError(r, AI_COPY.FEATURE_REWRITE_FEEDBACK).then(function(billing) {
          showToast(billing.toast);
          return null;
        });
      }
      updateCreditDisplay(r);
      return r.json();
    }).then(function(data) {
      if (!data) return;
      if (data.success) {
        if (card) {
          card.style.opacity = '0.5';
          card.style.pointerEvents = 'none';
        }
        showToast('Rewrite skipped');
      } else {
        showToast(data.error || 'Failed to reject rewrite');
      }
    }).catch(function() {
      showToast(AI_COPY.REWRITE_FEEDBACK_FAILED);
    });
  };

  // ══════════════════════════════════════════════════════════════
  // SCHEMA MARKUP GENERATOR
  // ══════════════════════════════════════════════════════════════

  var schemaGenerationInProgress = false;

  window.toggleAllSchemaPages = function() {
    var cbs = document.querySelectorAll('.schema-page-cb');
    var allChecked = Array.from(cbs).every(function(cb) { return cb.checked; });
    cbs.forEach(function(cb) { cb.checked = !allChecked; });
  };

  window.generateSchemaForSelected = function() {
    if (schemaGenerationInProgress) {
      showToast('Schema generation already in progress…');
      return;
    }

    // Collect selected pages
    var selectedCbs = document.querySelectorAll('.schema-page-cb:checked');
    var pages = [];

    if (selectedCbs.length > 0) {
      selectedCbs.forEach(function(cb) {
        var h2sRaw = cb.getAttribute('data-h2s');
        var h2s = [];
        try { h2s = JSON.parse(h2sRaw || '[]'); } catch(e) {}
        pages.push({
          url: cb.getAttribute('data-url') || '',
          title: cb.getAttribute('data-title') || '',
          description: cb.getAttribute('data-desc') || '',
          h2s: h2s,
          wordCount: parseInt(cb.getAttribute('data-words') || '0', 10)
        });
      });
    } else {
      // Manual entry fallback
      var manualUrl = document.getElementById('schema-manual-url');
      var manualTitle = document.getElementById('schema-manual-title');
      if (manualUrl && manualUrl.value.trim()) {
        pages.push({
          url: manualUrl.value.trim(),
          title: (manualTitle && manualTitle.value.trim()) || '',
          description: '',
          h2s: []
        });
      }
    }

    if (pages.length === 0) {
      showToast('Select at least one page to generate schema for');
      return;
    }

    // Collect selected schema types
    var typeCbs = document.querySelectorAll('.schema-type-cb:checked');
    var schemaTypes = Array.from(typeCbs).map(function(cb) { return cb.value; });

    schemaGenerationInProgress = true;
    var btn = document.getElementById('schema-gen-btn');
    var hint = document.getElementById('schema-gen-hint');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }
    if (hint) { hint.textContent = 'Analyzing ' + pages.length + ' page' + (pages.length > 1 ? 's' : '') + '…'; }

    var payload = { pages: pages, enhance: true };
    if (schemaTypes.length > 0) payload.schemaTypes = schemaTypes;

    fetch('/api/ai/generate-schema', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function(r) {
      if (r.status === 402 || r.status === 403) {
        return handleBillingError(r, AI_COPY.FEATURE_SCHEMA).then(function(billing) {
          showToast(billing.toast);
          if (btn) { btn.disabled = false; btn.textContent = 'Generate Schema Markup'; }
          if (hint) { hint.textContent = ''; }
          schemaGenerationInProgress = false;
          return null;
        });
      }
      updateCreditDisplay(r);
      if (r.status === 429) throw new Error('Rate limited. Please wait a minute.');
      if (!r.ok) throw new Error(AI_COPY.SCHEMA_REQUEST_FAILED);
      return r.json();
    }).then(function(data) {
      if (!data) return; // Billing error already handled
      if (data.success && data.schemas) {
        renderSchemaResults(data.schemas, data.summary);
        showToast('Schema markup generated — ' + (data.summary?.totalSchemas || 0) + ' schemas for ' + (data.summary?.totalPages || 0) + ' page(s)');
      } else {
        showToast(data.error || 'Schema generation failed');
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Generate Schema Markup'; }
      if (hint) { hint.textContent = ''; }
      schemaGenerationInProgress = false;
    }).catch(function(err) {
      showToast(err.message || 'Unable to generate schema right now.');
      if (btn) { btn.disabled = false; btn.textContent = 'Generate Schema Markup'; }
      if (hint) { hint.textContent = ''; }
      schemaGenerationInProgress = false;
    });
  };

  function renderSchemaResults(schemas, summary) {
    var container = document.getElementById('schema-results');
    if (!container) return;

    var html = '';

    // Summary bar
    if (summary) {
      html += '<div class="schema-summary-bar">';
      html += '<span class="schema-summary-stat"><strong>' + (summary.totalSchemas || 0) + '</strong> schemas</span>';
      html += '<span class="schema-summary-stat"><strong>' + (summary.totalPages || 0) + '</strong> page' + ((summary.totalPages || 0) !== 1 ? 's' : '') + '</span>';
      if (summary.typesGenerated && summary.typesGenerated.length) {
        html += '<span class="schema-summary-types">' + summary.typesGenerated.map(function(t) { return '<span class="schema-type-tag">' + escH(t) + '</span>'; }).join('') + '</span>';
      }
      html += '</div>';
    }

    // Per-page schema results
    schemas.forEach(function(pageResult) {
      var url = pageResult.url || '';
      var path = url.replace(/^https?:\\/\\/[^/]+/, '') || '/';

      html += '<div class="schema-result-card">';
      html += '<div class="schema-result-url">' + (url ? '<a href="' + escH(url) + '" target="_blank" rel="noopener">' + escH(path) + '</a>' : escH(path)) + '</div>';

      // Detected types badge
      if (pageResult.detected) {
        html += '<div class="schema-detected">';
        html += '<span class="schema-detected-label">Detected:</span> ';
        html += '<span class="schema-type-tag schema-type-primary">' + escH(pageResult.detected.primary) + '</span>';
        if (pageResult.detected.secondary && pageResult.detected.secondary.length) {
          pageResult.detected.secondary.forEach(function(s) {
            html += '<span class="schema-type-tag">' + escH(s) + '</span>';
          });
        }
        html += '</div>';
      }

      // Generated schemas
      if (pageResult.generated && pageResult.generated.length) {
        pageResult.generated.forEach(function(schema, idx) {
          html += '<div class="schema-markup-block">';
          html += '<div class="schema-markup-header">';
          html += '<span class="schema-type-tag schema-type-primary">' + escH(schema.type) + '</span>';
          html += '<span class="schema-priority schema-priority-' + (schema.priority || 'optional') + '">' + escH(schema.priority || 'optional') + '</span>';
          html += '<button class="copy-btn-labeled schema-copy-btn" data-action="callFnWithEl" data-fn="copySchemaMarkup" data-schema-markup="' + escH(schema.markup) + '">Copy markup</button>';
          html += '</div>';

          // Reason / business value
          if (schema.reason) {
            html += '<div class="schema-reason">' + escH(schema.reason) + '</div>';
          }

          // The actual markup in a code block
          html += '<details class="schema-code-details">';
          html += '<summary>View JSON-LD code</summary>';
          html += '<pre class="schema-code-block"><code>' + escH(schema.markup) + '</code></pre>';
          html += '</details>';

          html += '</div>'; // .schema-markup-block
        });
      }

      html += '</div>'; // .schema-result-card
    });

    // CMS paste instructions
    html += '<div class="schema-paste-guide">';
    html += '<h4>How to add schema to your site</h4>';
    html += '<div class="schema-cms-tabs">';
    html += '<button class="schema-cms-tab active" data-action="callFnWithEl" data-fn="showCMSGuide" data-arg1="wordpress" data-cms="wordpress">WordPress</button>';
    html += '<button class="schema-cms-tab" data-action="callFnWithEl" data-fn="showCMSGuide" data-arg1="shopify" data-cms="shopify">Shopify</button>';
    html += '<button class="schema-cms-tab" data-action="callFnWithEl" data-fn="showCMSGuide" data-arg1="squarespace" data-cms="squarespace">Squarespace</button>';
    html += '<button class="schema-cms-tab" data-action="callFnWithEl" data-fn="showCMSGuide" data-arg1="html" data-cms="html">Raw HTML</button>';
    html += '</div>';
    html += '<div class="schema-cms-content" id="schema-cms-content">';
    html += getCMSGuideHTML('wordpress');
    html += '</div>';
    html += '</div>';

    container.innerHTML = html;
    container.style.display = 'block';
  }

  function getCMSGuideHTML(cms) {
    var guides = {
      wordpress: '<ol><li>Go to <strong>Appearance \u2192 Theme Editor</strong> (or use a plugin like "Insert Headers and Footers")</li><li>Paste the <code>&lt;script type="application/ld+json"&gt;</code> block into your page\u2019s <code>&lt;head&gt;</code></li><li>For per-page schema, use a plugin like <strong>Rank Math</strong> or <strong>Yoast SEO</strong> \u2192 paste into the "Custom Schema" field</li></ol>',
      shopify: '<ol><li>Go to <strong>Online Store \u2192 Themes \u2192 Edit Code</strong></li><li>Open <code>theme.liquid</code> and paste the markup just before <code>&lt;/head&gt;</code></li><li>For page-specific schema, edit the relevant template (e.g. <code>article.liquid</code>)</li></ol>',
      squarespace: '<ol><li>Go to <strong>Settings \u2192 Advanced \u2192 Code Injection</strong></li><li>Paste the markup into the <strong>Header</strong> section</li><li>For per-page: Edit page \u2192 Settings (gear icon) \u2192 Advanced \u2192 Page Header Code Injection</li></ol>',
      html: '<ol><li>Open your HTML file in a code editor</li><li>Paste the <code>&lt;script type="application/ld+json"&gt;</code> block inside the <code>&lt;head&gt;</code> section</li><li>Deploy &amp; validate at <a href="https://search.google.com/test/rich-results" target="_blank" rel="noopener">Google Rich Results Test</a></li></ol>'
    };
    return guides[cms] || guides.html;
  }

  window.showCMSGuide = function(btn, cms) {
    // Toggle active tab
    var tabs = document.querySelectorAll('.schema-cms-tab');
    tabs.forEach(function(t) { t.classList.remove('active'); });
    btn.classList.add('active');
    // Show guide
    var content = document.getElementById('schema-cms-content');
    if (content) content.innerHTML = getCMSGuideHTML(cms);
  };

  window.copySchemaMarkup = function(btn) {
    var markup = btn.getAttribute('data-schema-markup');
    if (!markup) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(markup).then(function() {
        var orig = btn.textContent;
        btn.textContent = '✓ Copied!';
        btn.classList.add('copied');
        setTimeout(function() { btn.textContent = orig; btn.classList.remove('copied'); }, 2000);
      });
    } else {
      // Fallback
      var ta = document.createElement('textarea');
      ta.value = markup;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      var orig = btn.textContent;
      btn.textContent = '✓ Copied!';
      setTimeout(function() { btn.textContent = orig; }, 2000);
    }
  };

  /** Extract a plain string from an AI field that may be a nested object */
  function rwStr(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || v.title || v.description || JSON.stringify(v);
    return String(v);
  }
`;
}
