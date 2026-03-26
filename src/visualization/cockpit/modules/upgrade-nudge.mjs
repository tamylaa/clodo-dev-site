/**
 * Upgrade Nudge Module — Client-side contextual upgrade prompts.
 *
 * Intercepts 402 PAYMENT_REQUIRED responses from any cockpit API call
 * and shows a contextual inline nudge explaining what feature was blocked,
 * which plan unlocks it, and a direct upgrade CTA.
 *
 * Also shows proactive nudges when users approach tier limits
 * (e.g. credit usage thresholds, site count).
 */

/** @returns {string} Raw JS to inline in the cockpit IIFE */
export function getUpgradeNudgeCode() {
    return `
  // ═══════════════════ UPGRADE NUDGE MODULE ═══════════════════

  const TIER_LABELS = { free: 'Explorer', starter: 'Starter', growth: 'Growth', pro: 'Pro' };
  const TIER_PRICES = { starter: '$6/mo', growth: '$16/mo', pro: '$30/mo' };
  const TIER_ORDER = ['free', 'starter', 'growth', 'pro'];

  /**
   * Get the next tier name above the current one.
   */
  function getNextTier(current) {
    const idx = TIER_ORDER.indexOf(current || 'free');
    return idx >= 0 && idx < TIER_ORDER.length - 1 ? TIER_ORDER[idx + 1] : 'pro';
  }

  /**
   * Show a contextual upgrade nudge toast.
   * @param {Object} opts
   * @param {string} opts.feature - What the user tried to do
   * @param {string} opts.requiredTier - Minimum tier needed
   * @param {string} [opts.message] - Custom message override
   */
  function showUpgradeNudge(opts) {
    // Remove any existing contextual nudge
    const existing = document.getElementById('contextual-upgrade-nudge');
    if (existing) existing.remove();

    const tier = opts.requiredTier || 'starter';
    const tierName = TIER_LABELS[tier] || tier;
    const price = TIER_PRICES[tier] || '';
    const priceText = price ? ' — ' + price : '';
    const feature = opts.feature || 'This feature';
    const message = opts.message || feature + ' requires a ' + tierName + ' plan or higher.';
    const billingUrl = '/my/billing';

    const nudge = document.createElement('div');
    nudge.id = 'contextual-upgrade-nudge';
    nudge.setAttribute('role', 'alert');
    nudge.innerHTML =
      '<div style="display:flex;align-items:flex-start;gap:10px;">' +
        '<span style="font-size:1.3rem;flex-shrink:0;margin-top:1px;">\\u26A1</span>' +
        '<div style="flex:1;">' +
          '<div style="font-weight:600;margin-bottom:4px;">' + message + '</div>' +
          '<a href="' + billingUrl + '" style="display:inline-block;margin-top:6px;padding:6px 14px;' +
            'background:#fff;color:#1e293b;border-radius:8px;font-weight:700;font-size:0.82rem;' +
            'text-decoration:none;transition:opacity 0.2s;">Upgrade to ' + tierName + priceText + '</a>' +
        '</div>' +
        '<button style="background:rgba(255,255,255,0.2);border:none;color:#fff;cursor:pointer;' +
          'border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center;' +
          'font-size:14px;flex-shrink:0;">&times;</button>' +
      '</div>';

    Object.assign(nudge.style, {
      position: 'fixed', bottom: '16px', left: '16px', zIndex: '1001',
      maxWidth: '380px',
      background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
      borderRadius: '14px', padding: '14px 18px',
      boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
      fontFamily: '-apple-system,BlinkMacSystemFont,\\'Segoe UI\\',Roboto,sans-serif',
      fontSize: '0.85rem', color: '#fff', lineHeight: '1.5',
      animation: 'nudgeSlideIn 0.4s ease-out',
    });

    // Dismiss handler
    nudge.querySelector('button').addEventListener('click', function() { nudge.remove(); });

    // Auto-dismiss after 15s
    setTimeout(function() { if (nudge.parentNode) nudge.remove(); }, 15000);

    document.body.appendChild(nudge);
  }

  /**
   * Handle a 402 API response by extracting upgrade context and showing a nudge.
   * Call this from any fetch handler that gets a 402.
   * @param {Response} response - The 402 response
   * @param {string} [featureLabel] - Human label for what was attempted
   * @returns {boolean} true if handled
   */
  function handleUpgradeRequired(response, featureLabel) {
    if (!response || response.status !== 402) return false;

    response.clone().json().then(function(body) {
      const meta = body.meta || {};
      const errorMsg = body.error || '';

      // Extract tier from error message (e.g. "requires a Growth plan")
      var requiredTier = 'starter';
      if (errorMsg.includes('Pro')) requiredTier = 'pro';
      else if (errorMsg.includes('Growth')) requiredTier = 'growth';
      else if (errorMsg.includes('Starter')) requiredTier = 'starter';

      // Check for credit-specific 402
      if (meta.code === 'PAYMENT_REQUIRED' && meta.balance !== undefined) {
        showUpgradeNudge({
          feature: featureLabel || 'AI analysis',
          requiredTier: requiredTier,
          message: 'Not enough AI credits (balance: ' + (meta.balance || 0) +
            '). Top up or upgrade for more monthly credits.',
        });
      } else {
        showUpgradeNudge({
          feature: featureLabel || 'This feature',
          requiredTier: requiredTier,
        });
      }
    }).catch(function() {
      showUpgradeNudge({ feature: featureLabel || 'This feature', requiredTier: 'starter' });
    });
    return true;
  }

  /**
   * Check proactive usage warnings from billing headers.
   * Called after successful API responses.
   * @param {Response} response
   */
  function checkBillingWarnings(response) {
    if (!response || !response.headers) return;

    const warning = response.headers.get('X-Billing-Warning');
    if (!warning) return;

    const warnings = warning.split(',').map(function(w) { return w.trim(); });
    var currentTier = (D.appState && D.appState.subscriptionTier) || 'free';
    var nextTier = getNextTier(currentTier);

    for (var i = 0; i < warnings.length; i++) {
      var w = warnings[i];
      if (w === 'zero_credits') {
        showUpgradeNudge({
          feature: 'AI features',
          requiredTier: nextTier,
          message: 'AI credits depleted. Top up or upgrade to ' +
            (TIER_LABELS[nextTier] || nextTier) + ' for ' +
            getMonthlyCredits(nextTier) + ' monthly credits.',
        });
        break;
      }
      if (w.startsWith('low_credits:')) {
        var remaining = parseInt(w.split(':')[1], 10);
        if (remaining <= 3) {
          showUpgradeNudge({
            feature: 'AI features',
            requiredTier: nextTier,
            message: remaining + ' AI credit' + (remaining !== 1 ? 's' : '') +
              ' remaining. Upgrade for more monthly credits.',
          });
        }
        break;
      }
    }
  }

  function getMonthlyCredits(tier) {
    var map = { free: 5, starter: 50, growth: 200, pro: 500 };
    return map[tier] || 50;
  }

  // Expose for other modules (AI, export, etc.)
  window.__upgradeNudge = {
    show: showUpgradeNudge,
    handleUpgradeRequired: handleUpgradeRequired,
    checkBillingWarnings: checkBillingWarnings,
  };
`;
}
