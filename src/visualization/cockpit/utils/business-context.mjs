/**
 * Business Context Translator — Outcome Framing Layer
 *
 * Translates search metrics into business-outcome language using
 * ONLY existing data — no user-input conversion rates required.
 *
 * The approach:
 *   1. Use the site's own historical CTR as the "conversion" from
 *      impressions → clicks (we already have this).
 *   2. Frame untapped potential in concrete visitor terms.
 *   3. Translate metric changes into directional business impact
 *      without false-precision lead/revenue projections.
 *
 * If the user has provided a business profile (optional), extend
 * the framing to include lead/revenue estimates. Otherwise, stop
 * at visitor-level impact — which is still actionable.
 *
 * Pure functions — no side effects, designed for unit testing.
 *
 * Used by: narrative-templates.mjs → appended to narrative
 *          contextual-tooltips.mjs → tooltip business line (future)
 */

// ═══════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════

/**
 * Generate a business-context sentence for the narrative paragraph.
 *
 * Returns a single sentence (or empty string) that translates the
 * current week's primary metric story into business terms.
 *
 * @param {Object} params
 * @param {Object} params.pk - Period-scoped KPIs
 * @param {Object|null} params.diagnosis - DiagnosisResult
 * @param {Object|null} params.businessProfile - Optional user-provided profile
 *   { conversionRate: 0.04, revenuePerConversion: 200, businessModel: 'saas' }
 * @returns {string} Plain text sentence (no HTML)
 */
export function composeBusinessContext({ pk, diagnosis, businessProfile = null } = {}) {
  if (!pk) {return '';}

  // If user provided a business profile, use enhanced translation
  if (businessProfile?.conversionRate > 0) {
    return _enhancedTranslation(pk, diagnosis, businessProfile);
  }

  // Otherwise: lightweight translation using only existing metric data
  return _lightweightTranslation(pk, diagnosis);
}

/**
 * Generate a business-context line for a specific KPI card tooltip.
 *
 * @param {'clicks'|'impressions'|'position'|'potential'} metric
 * @param {Object} pk - Period-scoped KPIs
 * @param {Object|null} businessProfile
 * @returns {string} Plain text sentence
 */
export function composeMetricBusinessContext(metric, pk, businessProfile = null) {
  if (!pk) {return '';}

  const hasProfile = businessProfile?.conversionRate > 0;
  const rate = businessProfile?.conversionRate || 0;
  const rev = businessProfile?.revenuePerConversion || 0;

  switch (metric) {
    case 'clicks': {
      const clicks = pk.clicks || 0;
      if (clicks === 0) {return '';}
      if (hasProfile) {
        const leads = Math.round(clicks * rate);
        if (leads < 1) {
          return `At your ${_pct(rate)} conversion rate, you need roughly ${Math.ceil(1 / rate)} weekly visitors from search to generate 1 lead.`;
        }
        const revStr = rev > 0 ? `, worth approximately ${_currency(leads * rev)}` : '';
        return `At your ${_pct(rate)} conversion rate, ${clicks} search visitors typically generate approximately ${leads} lead${leads !== 1 ? 's' : ''} per week${revStr}.`;
      }
      return `These ${clicks} visitors chose your site over every competitor on the page.`;
    }

    case 'impressions': {
      const impressions = pk.impressions || 0;
      const ctr = pk.ctr || 0;
      if (impressions === 0) {return '';}
      const expectedClicks = Math.round(impressions * (ctr / 100));
      if (ctr > 0) {
        return `At your current ${ctr.toFixed(1)}% click rate, ${impressions.toLocaleString()} appearances translate to roughly ${expectedClicks} visitor${expectedClicks !== 1 ? 's' : ''}.`;
      }
      return '';
    }

    case 'potential': {
      const potential = pk.potential || 0;
      if (potential <= 0) {return '';}
      if (hasProfile) {
        const potentialLeads = Math.round(potential * rate);
        const potentialLeadsMonthly = potentialLeads * 4;
        let sentence = `That's approximately ${potentialLeads} additional lead${potentialLeads !== 1 ? 's' : ''} per week, or ${potentialLeadsMonthly} per month`;
        if (rev > 0) {
          sentence += ` — worth roughly ${_currency(potentialLeadsMonthly * rev)}/month`;
        }
        return sentence + '.';
      }
      return `That's ${potential.toLocaleString()} additional people per week who would discover your site.`;
    }

    case 'position':
      return ''; // Position doesn't translate directly to business outcome

    default:
      return '';
  }
}

// ═══════════════════════════════════════════════════════════════════
// LIGHTWEIGHT TRANSLATION (no business profile needed)
// ═══════════════════════════════════════════════════════════════════

/**
 * Uses only the data we already have — CTR, clicks, potential —
 * to frame the narrative in visitor/traffic terms without making
 * lead/revenue projections.
 */
function _lightweightTranslation(pk, diagnosis) {
  const clicks = pk.clicks || 0;
  const potential = pk.potential || 0;
  const ctr = pk.ctr || 0;

  // Priority 1: Untapped potential — the most actionable framing
  if (potential > 50) {
    const weeklyGain = potential;
    const monthlyGain = weeklyGain * 4;
    return `In practical terms, the improvements suggested below could bring ${weeklyGain.toLocaleString()} more people to your site each week — roughly ${monthlyGain.toLocaleString()} additional visitors per month.`;
  }

  // Priority 2: CTR gap — zero-click page-1 keywords
  const zeroClickPage1 = pk.page1ZeroClickCount || 0;
  const page1Total = pk.page1Keywords || 0;
  if (page1Total >= 10 && zeroClickPage1 > page1Total * 0.4) {
    const fixableCount = Math.round(zeroClickPage1 * 0.3); // conservative: fix 30%
    const estimatedGain = Math.round(fixableCount * 1.5); // ~1.5 clicks per fixed keyword
    if (estimatedGain > 0) {
      return `Fixing search snippets on just ${fixableCount} of your zero-click rankings could add roughly ${estimatedGain} visitors per week — no ranking improvements needed.`;
    }
  }

  // Priority 3: Click growth/decline in visitor terms
  if (pk.clicksDelta != null && Math.abs(pk.clicksDelta) >= 10 && clicks > 0) {
    const absDelta = Math.abs(Math.round(pk.clicksDelta));
    const clickChange = Math.round(clicks * (absDelta / 100));
    if (pk.clicksDelta > 0) {
      return `That growth means roughly ${clickChange} more people found your site through search this week compared to last.`;
    }
    return `That decline means roughly ${clickChange} fewer people found your site through search this week.`;
  }

  return '';
}

// ═══════════════════════════════════════════════════════════════════
// ENHANCED TRANSLATION (with business profile)
// ═══════════════════════════════════════════════════════════════════

/**
 * Extends the lightweight translation with lead and revenue estimates
 * when the user has provided their conversion rate.
 */
function _enhancedTranslation(pk, diagnosis, profile) {
  const rate = profile.conversionRate;
  const rev = profile.revenuePerConversion || 0;
  const clicks = pk.clicks || 0;
  const potential = pk.potential || 0;

  // Priority 1: Untapped potential with lead/revenue math
  if (potential > 50) {
    const weeklyLeads = Math.max(1, Math.round(potential * rate));
    const monthlyLeads = weeklyLeads * 4;
    let sentence = `In business terms, those ${potential.toLocaleString()} additional visitors could generate approximately ${monthlyLeads} ${_conversionNoun(profile.businessModel)}${monthlyLeads !== 1 ? 's' : ''} per month`;
    if (rev > 0) {
      sentence += `, worth roughly ${_currency(monthlyLeads * rev)}/month`;
    }
    return sentence + '.';
  }

  // Priority 2: Current traffic in business terms
  if (clicks > 5) {
    const weeklyLeads = Math.round(clicks * rate);
    if (weeklyLeads >= 1) {
      let sentence = `Your ${clicks} weekly search visitors typically generate approximately ${weeklyLeads} ${_conversionNoun(profile.businessModel)}${weeklyLeads !== 1 ? 's' : ''} per week`;
      if (rev > 0) {
        sentence += ` — roughly ${_currency(weeklyLeads * 4 * rev)}/month from search alone`;
      }
      return sentence + '.';
    }
    // If leads round to 0, frame as path to first lead
    const clicksNeeded = Math.ceil(1 / rate);
    return `At your ${_pct(rate)} conversion rate, you need roughly ${clicksNeeded} weekly search visitors to average 1 ${_conversionNoun(profile.businessModel)} per week. You're at ${clicks} — ${clicks >= clicksNeeded ? 'you should be generating leads' : `${clicksNeeded - clicks} more to go`}.`;
  }

  return '';
}

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

function _pct(rate) {
  return `${(rate * 100).toFixed(rate >= 0.1 ? 0 : 1)}%`;
}

function _currency(amount) {
  if (amount >= 1000) {return `$${(amount / 1000).toFixed(1)}K`;}
  return `$${Math.round(amount)}`;
}

function _conversionNoun(businessModel) {
  const nouns = {
    saas: 'lead',
    ecommerce: 'sale',
    'content/advertising': 'engaged reader',
    'local services': 'inquiry'
  };
  return nouns[businessModel] || 'lead';
}
