/**
 * Contextual Tooltips — Cross-Metric "Why This Matters" System
 *
 * Generates data-aware tooltip text for each KPI card that references
 * the user's actual numbers, cross-references other metrics, and
 * provides specific actionable advice.
 *
 * Unlike the previous single-metric approach, every tooltip generator
 * receives the FULL metric set so it can explain contradictions
 * (e.g., position improved but impressions dropped) and redirect
 * the user to the actual bottleneck when their metric is healthy.
 *
 * Pure functions with no side effects — designed for unit testing.
 *
 * Used by: pulse-view.mjs → KPI card `context` prop
 */

// ═══════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════

/**
 * Generate cross-metric contextual tooltip for any supported metric.
 *
 * @param {'clicks'|'impressions'|'position'} metric
 * @param {Object} pk - Period-scoped KPIs (all metrics)
 * @param {Object} [siteProfile] - { siteTier, page1Keywords, page1ZeroClickCount, nearMissCount }
 * @returns {string} Human-readable tooltip text
 */
export function generateTooltip(metric, pk, siteProfile = {}) {
  if (!pk) {
    return '';
  }
  switch (metric) {
    case 'clicks':
      return _clicksTooltip(pk, siteProfile);
    case 'impressions':
      return _impressionsTooltip(pk, siteProfile);
    case 'position':
      return _positionTooltip(pk, siteProfile);
    default:
      return '';
  }
}

// ═══════════════════════════════════════════════════════════════════
// CLICKS TOOLTIP
// ═══════════════════════════════════════════════════════════════════

function _clicksTooltip(pk, sp) {
  const clicks = pk.clicks || 0;
  const impressions = pk.impressions || 0;
  const ctr = pk.ctr || 0;
  const position = pk.position || 0;
  const page1ZeroClick = sp.page1ZeroClickCount || pk.page1ZeroClickCount || 0;
  const page1Keywords = sp.page1Keywords || pk.page1Keywords || 0;

  // Scenario: No clicks at all
  if (clicks === 0) {
    if (impressions > 0) {
      return (
        `You appeared in ${impressions.toLocaleString()} searches but earned zero clicks. ` +
        `Your titles and descriptions need to be more compelling, or you're ranking ` +
        `too low on the page for searchers to see you. Focus on getting into the top 5 positions.`
      );
    }
    return 'No clicks yet. Focus on getting your first pages indexed and appearing in search results.';
  }

  // Scenario: Low CTR with strong page-1 presence (snippet problem)
  if (ctr < 2 && page1Keywords >= 10 && page1ZeroClick > page1Keywords * 0.5) {
    return (
      `${clicks.toLocaleString()} people chose you, but your ${ctr.toFixed(1)}% click rate is low ` +
      `given you rank on page 1 for ${page1Keywords} searches. ` +
      `${page1ZeroClick} of those page-1 rankings earn zero clicks — ` +
      `improving your search snippets is the highest-leverage fix right now.`
    );
  }

  // Scenario: Low CTR without strong page-1 presence (position problem)
  if (ctr < 2 && page1Keywords < 10) {
    return (
      `${clicks.toLocaleString()} people chose you from ${impressions.toLocaleString()} appearances, ` +
      `but your ${ctr.toFixed(1)}% click rate is below typical because most of your rankings ` +
      `are beyond page 1. Improving your content quality and building authority will move ` +
      `your rankings to page 1 where click rates are 5–10× higher.`
    );
  }

  // Scenario: Clicks growing
  if (pk.clicksDelta != null && pk.clicksDelta > 10) {
    if (pk.impressionsDelta != null && pk.impressionsDelta > 10) {
      return (
        `Clicks are growing — up ${Math.round(pk.clicksDelta)}% this period. ` +
        `Impressions also grew ${Math.round(pk.impressionsDelta)}%, so more people are ` +
        `finding AND choosing you. Keep doing what's working.`
      );
    }
    return (
      `Clicks grew ${Math.round(pk.clicksDelta)}% even though impressions ` +
      `${pk.impressionsDelta != null ? (pk.impressionsDelta > 0 ? 'only grew ' + Math.round(pk.impressionsDelta) + '%' : 'dropped ' + Math.abs(Math.round(pk.impressionsDelta)) + '%') : 'held steady'}. ` +
      `Your snippets are getting more compelling — you're converting a higher share of appearances into visits.`
    );
  }

  // Scenario: Clicks dropping
  if (pk.clicksDelta != null && pk.clicksDelta < -10) {
    // Cross-reference: is it a position problem or CTR problem?
    if (pk.positionDelta != null && pk.positionDelta > 5) {
      return (
        `Clicks dropped ${Math.abs(Math.round(pk.clicksDelta))}% this period, ` +
        `driven by ranking declines (position worsened ${Math.round(pk.positionDelta)}%). ` +
        `Focus on recovering your lost rankings before optimising snippets.`
      );
    }
    if (pk.impressionsDelta != null && pk.impressionsDelta < -10) {
      return (
        `Clicks dropped ${Math.abs(Math.round(pk.clicksDelta))}% because you appeared in ` +
        `${Math.abs(Math.round(pk.impressionsDelta))}% fewer searches. ` +
        `Check whether pages left the index or keyword coverage narrowed.`
      );
    }
    return (
      `Clicks dropped ${Math.abs(Math.round(pk.clicksDelta))}% this period. ` +
      `Check whether rankings or CTR is the cause.`
    );
  }

  // Scenario: Healthy clicks with redirect to actual bottleneck
  if (ctr >= 2.5 && position <= 10) {
    return (
      `${clicks.toLocaleString()} people chose your result over competitors this period ` +
      `with a healthy ${ctr.toFixed(1)}% click rate. Your CTR is doing its job — ` +
      `the limiting factor for more traffic is impression volume. ` +
      `Focus on ranking for more searches rather than optimising existing snippets.`
    );
  }

  // Default
  return `${clicks.toLocaleString()} people chose your result over competitors this period.`;
}

// ═══════════════════════════════════════════════════════════════════
// IMPRESSIONS TOOLTIP
// ═══════════════════════════════════════════════════════════════════

function _impressionsTooltip(pk, sp) {
  const impressions = pk.impressions || 0;
  const position = pk.position || 0;
  const clicks = pk.clicks || 0;
  const siteTier = sp.siteTier || 'nascent';

  // Scenario: No impressions
  if (impressions === 0) {
    return 'No search appearances yet. New sites typically take 2–4 weeks to start appearing.';
  }

  // Scenario: Very low impressions
  if (impressions < 100) {
    return (
      `${impressions.toLocaleString()} appearances is a starting point. ` +
      `Publishing consistently will grow this number as Google indexes more content.`
    );
  }

  // Scenario: Impressions dropped significantly but position held/improved
  if (
    pk.impressionsDelta != null &&
    pk.impressionsDelta < -15 &&
    (pk.positionDelta == null || pk.positionDelta <= 5)
  ) {
    return (
      `Impressions dropped ${Math.abs(Math.round(pk.impressionsDelta))}% ` +
      `while your rankings stayed stable. This almost always means pages left Google's index ` +
      `or keyword coverage narrowed — you're ranking the same on fewer searches. ` +
      `Check your index coverage immediately. This is usually fixable within days.`
    );
  }

  // Scenario: Impressions dropped with position also worsening
  if (
    pk.impressionsDelta != null &&
    pk.impressionsDelta < -15 &&
    pk.positionDelta != null &&
    pk.positionDelta > 5
  ) {
    return (
      `Impressions dropped ${Math.abs(Math.round(pk.impressionsDelta))}% ` +
      `and your average position also worsened by ${Math.round(pk.positionDelta)}%. ` +
      `This broad decline suggests either a Google algorithm change or a competitive shift. ` +
      `Review your top keywords to identify which specific rankings were lost.`
    );
  }

  // Scenario: Impressions grew but clicks didn't (snippet gap)
  if (
    pk.impressionsDelta != null &&
    pk.impressionsDelta > 15 &&
    (pk.clicksDelta == null || pk.clicksDelta < 5)
  ) {
    return (
      `Impressions grew ${Math.round(pk.impressionsDelta)}% but clicks didn't follow. ` +
      `More people see you in search results but aren't choosing to click. ` +
      `This is a snippet quality gap — improving your titles and meta descriptions ` +
      `will convert this new visibility into actual traffic.`
    );
  }

  // Scenario: Impressions grew with position flat (new content discovery)
  if (
    pk.impressionsDelta != null &&
    pk.impressionsDelta > 15 &&
    (pk.positionDelta == null || Math.abs(pk.positionDelta) < 5)
  ) {
    return (
      `Impressions grew ${Math.round(pk.impressionsDelta)}% while your position held steady, ` +
      `which means you're ranking for more searches without improving rank on existing ones. ` +
      `This suggests new content is being discovered. Keep publishing — ` +
      `Google is indexing your new pages.`
    );
  }

  // Scenario: Strong impressions for tier
  if (siteTier === 'nascent' && impressions > 500) {
    return (
      `${impressions.toLocaleString()} search appearances is strong for your site's current stage. ` +
      `Your next milestone is converting more of these appearances into clicks with better snippets.`
    );
  }

  // Default
  return `${impressions.toLocaleString()} times people saw your site in search results this period.`;
}

// ═══════════════════════════════════════════════════════════════════
// POSITION TOOLTIP
// ═══════════════════════════════════════════════════════════════════

function _positionTooltip(pk, sp) {
  const position = pk.position || 0;
  const impressions = pk.impressions || 0;
  const clicks = pk.clicks || 0;
  const ctr = pk.ctr || 0;
  const siteTier = sp.siteTier || 'nascent';

  // Scenario: No position data
  if (position === 0) {
    return 'Average position will appear once you have search data.';
  }

  // Scenario: Position improved but impressions dropped (contradiction)
  if (
    pk.positionDelta != null &&
    pk.positionDelta < -10 &&
    pk.impressionsDelta != null &&
    pk.impressionsDelta < -10
  ) {
    return (
      `Your average position improved by ${Math.abs(Math.round(pk.positionDelta))}% this week — ` +
      `you're ranking better on the searches where you appear. But impressions dropped ${Math.abs(Math.round(pk.impressionsDelta))}%, ` +
      `which means you're appearing in fewer total searches. ` +
      `This pattern suggests content was removed from the index or keyword coverage narrowed. ` +
      `Check your index status before celebrating the position improvement.`
    );
  }

  // Scenario: Top 3 (prime real estate)
  if (position <= 3) {
    if (ctr < 3) {
      return (
        `Position ${position.toFixed(1)} means you're in the top 3 — prime real estate. ` +
        `But your CTR of ${ctr.toFixed(1)}% is lower than typical for this position range (5–15%). ` +
        `Your ranking is strong; the opportunity is improving your search snippets to convert more viewers into visitors.`
      );
    }
    return (
      `Position ${position.toFixed(1)} means you're in the top 3 — prime real estate. ` +
      `Most clicks go to these results. Your ${ctr.toFixed(1)}% CTR confirms your snippets are working well.`
    );
  }

  // Scenario: Page 1 (4–10) with low CTR
  if (position <= 10 && ctr < 2) {
    return (
      `Position ${position.toFixed(1)} means you're on page 1, but your ${ctr.toFixed(1)}% click-through rate ` +
      `is much lower than typical for page-1 results. ` +
      `Searchers see you but choose competitors. This is a snippet quality problem, not a ranking problem. ` +
      `Focus on meta descriptions and title tags before trying to improve rankings further.`
    );
  }

  // Scenario: Page 1 healthy
  if (position <= 10) {
    return (
      `Position ${position.toFixed(1)} means you're on page 1. ` +
      `Moving into the top 3 would significantly increase your click share. ` +
      `Your ${ctr.toFixed(1)}% CTR is reasonable — focus on content depth and authority to push higher.`
    );
  }

  // Scenario: Page 2
  if (position <= 20) {
    return (
      `Position ${position.toFixed(1)} means you're on page 2. ` +
      `Getting to page 1 (under 10) is the most impactful move. ` +
      `Page-2 results typically get less than 1% of all clicks.`
    );
  }

  // Scenario: Deep pages with low DA context
  if (siteTier === 'nascent' || siteTier === 'emerging') {
    return (
      `An average position of ${position.toFixed(1)} is typical for sites at your current authority level. ` +
      `Moving to page 1 requires both content improvements and building backlinks to increase ` +
      `your site's overall authority. The fastest wins are targeting low-competition long-tail keywords where authority matters less.`
    );
  }

  // Default deep position
  return (
    `Position ${position.toFixed(1)} is beyond page 2. ` +
    `Focus on your strongest keywords first to build momentum.`
  );
}
