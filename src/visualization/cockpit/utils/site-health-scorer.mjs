/**
 * Site Health Scorer — Composite technical health indicator for Pulse tab.
 *
 * Produces a single 0–100 integer from three weighted inputs:
 *   - Core Web Vitals (50%)  — Lighthouse perf score
 *   - Technical SEO   (30%)  — issue count/severity → 0–100 subscale
 *   - Server Perf     (20%)  — cache hit rate normalized to 0–100
 *
 * Designed as a standalone module so the same score can be consumed by:
 *   - Pulse tab Site Health card (via cockpit-renderer.mjs)
 *   - Diagnostic Engine as a health regression signal
 *   - Weekly email digest
 *
 * Used by: cockpit-renderer.mjs → renderCockpit()
 */

/**
 * @typedef {Object} SiteHealthInput
 * @property {number|null} cwvScore       - Lighthouse/PageSpeed performance score (0–100)
 * @property {number}      criticalIssues - Count of critical-severity technical SEO issues
 * @property {number}      highIssues     - Count of high-severity technical SEO issues
 * @property {number}      mediumIssues   - Count of medium-severity technical SEO issues
 * @property {number}      cacheHitRate   - Cloudflare cache hit ratio (0–1, e.g. 0.07 for 7%)
 */

/**
 * @typedef {Object} SiteHealthResult
 * @property {number}  score           - Composite score 0–100 (integer)
 * @property {'green'|'amber'|'red'} color - Traffic-light severity
 * @property {string}  statusLine      - One-line explanation driven by weakest subscale
 * @property {Object}  subscales       - Individual subscale scores
 * @property {number}  subscales.cwv   - Core Web Vitals subscale 0–100
 * @property {number}  subscales.tech  - Technical SEO subscale 0–100
 * @property {number}  subscales.server - Server performance subscale 0–100
 * @property {string}  dominantDrag    - Which subscale is weakest: 'cwv'|'tech'|'server'
 */

/**
 * Compute the composite Site Health score.
 *
 * @param {SiteHealthInput} input
 * @returns {SiteHealthResult}
 */
export function computeSiteHealth(input = {}) {
  const {
    cwvScore = null,
    criticalIssues = 0,
    highIssues = 0,
    mediumIssues = 0,
    cacheHitRate = null,
  } = input;

  // ── Subscale 1: Core Web Vitals (0–100) ─────────────────────────
  // Use Lighthouse performance score directly; null → 50 (neutral)
  const cwv = cwvScore != null ? clamp(Math.round(cwvScore), 0, 100) : 50;

  // ── Subscale 2: Technical SEO (0–100) ───────────────────────────
  // Start at 100, deduct for issues by severity
  // 0 critical = 100, 1 critical = 60, 2+ critical = 30
  // Each additional high issue subtracts 5 from the subscale
  // Each medium issue subtracts 2
  let tech = 100;
  if (criticalIssues >= 2) {
    tech = 30;
  } else if (criticalIssues === 1) {
    tech = 60;
  }
  tech -= highIssues * 5;
  tech -= mediumIssues * 2;
  tech = clamp(tech, 0, 100);

  // ── Subscale 3: Server Performance (0–100) ──────────────────────
  // Normalize cache hit rate: 80%+ → 100, linear scale below
  // null → 50 (neutral when no data)
  let server;
  if (cacheHitRate != null) {
    const rate = clamp(cacheHitRate, 0, 1);
    server = rate >= 0.8 ? 100 : Math.round((rate / 0.8) * 100);
  } else {
    server = 50;
  }

  // ── Weighted composite ──────────────────────────────────────────
  const score = Math.round(cwv * 0.5 + tech * 0.3 + server * 0.2);

  // ── Traffic-light color ─────────────────────────────────────────
  const color = score >= 75 ? 'green' : score >= 50 ? 'amber' : 'red';

  // ── Dominant drag → status line ─────────────────────────────────
  const subscales = { cwv, tech, server };
  const dominantDrag =
    cwv <= tech && cwv <= server ? 'cwv' : tech <= cwv && tech <= server ? 'tech' : 'server';

  const statusLine = buildStatusLine(dominantDrag, subscales, criticalIssues, highIssues);

  return { score, color, statusLine, subscales, dominantDrag };
}

/**
 * Build a one-line status string driven by the weakest subscale.
 * Always specific to the actual cause, never generic.
 */
function buildStatusLine(drag, subscales, criticalCount, highCount) {
  const issueCount = criticalCount + highCount;

  switch (drag) {
    case 'cwv':
      if (subscales.cwv >= 75) {
        return 'Page load performance is strong';
      }
      if (subscales.cwv >= 50) {
        return 'Load performance could be improved';
      }
      return 'Load performance needs attention';

    case 'tech':
      if (subscales.tech >= 75) {
        return 'No significant technical issues';
      }
      if (issueCount === 1) {
        return '1 technical issue affecting rankings';
      }
      if (issueCount > 1) {
        return `${issueCount} technical issues affecting rankings`;
      }
      return 'Technical health needs review';

    case 'server':
      if (subscales.server >= 75) {
        return 'Server performance is healthy';
      }
      if (subscales.server >= 40) {
        return 'Caching suboptimal — low ranking impact';
      }
      return 'Caching suboptimal — may affect page load speed';

    default:
      return 'Site health assessment available';
  }
}

/** Clamp a number to [min, max] */
function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/**
 * Render the Site Health KPI card HTML.
 * Replaces the old cache hit rate card in the Pulse KPI strip.
 * Includes an inline drill-down expansion panel (not tab navigation).
 *
 * @param {SiteHealthResult} health
 * @param {Array} [ranked] - Ranked insight list for "Fix this" link
 * @returns {string} HTML
 */
export function renderSiteHealthCard(health, ranked) {
  if (!health) {
    return '';
  }

  const { score, color, statusLine, subscales } = health;

  const accentColor =
    color === 'green'
      ? 'var(--success)'
      : color === 'amber'
        ? 'var(--sev-medium)'
        : 'var(--sev-critical)';

  // Find the top actionable technical issue for the drill-down
  const topTechFix = _findTopTechFix(ranked);

  return `
    <div class="kpi-card site-health-card" data-health-color="${color}"
         style="border-left: 3px solid ${accentColor};">
       <div class="sh-card-clickable" data-action="toggleSiteHealthPanel" 
           role="button" tabindex="0" aria-expanded="false"
           title="Click to expand health breakdown">
        <span class="kpi-value">${score}<small class="kpi-denominator">/100</small></span>
        <span class="kpi-label">Site Health <span class="sh-expand-hint" aria-hidden="true">▾</span></span>
        <span class="kpi-sublabel" style="color:${accentColor}">${statusLine}</span>
        <div class="site-health-bars">
          <div class="sh-bar" title="Core Web Vitals: ${subscales.cwv}/100">
            <span class="sh-bar-label">CWV</span>
            <div class="sh-bar-track"><div class="sh-bar-fill" style="width:${subscales.cwv}%;background:${subscaleColor(subscales.cwv)}"></div></div>
          </div>
          <div class="sh-bar" title="Technical SEO: ${subscales.tech}/100">
            <span class="sh-bar-label">Tech</span>
            <div class="sh-bar-track"><div class="sh-bar-fill" style="width:${subscales.tech}%;background:${subscaleColor(subscales.tech)}"></div></div>
          </div>
          <div class="sh-bar" title="Server Performance: ${subscales.server}/100">
            <span class="sh-bar-label">Server</span>
            <div class="sh-bar-track"><div class="sh-bar-fill" style="width:${subscales.server}%;background:${subscaleColor(subscales.server)}"></div></div>
          </div>
        </div>
      </div>
      <!-- Inline drill-down expansion panel (hidden by default) -->
      <div class="sh-drilldown is-hidden" id="site-health-drilldown">
        <div class="sh-drilldown-inner">
          <table class="sh-subscale-table">
            <tr data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="pagespeed" class="sh-subscale-row" title="View Core Web Vitals details">
              <td class="sh-subscale-name">Core Web Vitals</td>
              <td class="sh-subscale-score">${subscales.cwv}/100</td>
              <td><span class="sh-subscale-dot" style="background:${subscaleColor(subscales.cwv)}"></span></td>
            </tr>
            <tr data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="technical-seo" class="sh-subscale-row" title="View Technical SEO details">
              <td class="sh-subscale-name">Technical SEO</td>
              <td class="sh-subscale-score">${subscales.tech}/100</td>
              <td><span class="sh-subscale-dot" style="background:${subscaleColor(subscales.tech)}"></span></td>
            </tr>
            <tr data-action="callFn" data-fn="switchView" data-arg1="explore" data-arg2="pagespeed" class="sh-subscale-row" title="View Server Performance details">
              <td class="sh-subscale-name">Server Performance</td>
              <td class="sh-subscale-score">${subscales.server}/100</td>
              <td><span class="sh-subscale-dot" style="background:${subscaleColor(subscales.server)}"></span></td>
            </tr>
          </table>
          <div class="sh-drilldown-overall">
            <span>Overall</span>
            <strong>${score}/100</strong>
          </div>
          ${topTechFix
      ? `
          <div class="sh-drilldown-fix">
            <span class="sh-fix-label">${_escHtml(topTechFix.title)}</span>
            <a href="#" class="sh-fix-link" data-action="callFn" data-fn="switchView" data-arg1="action" data-arg2="task-${topTechFix.index + 1}" data-prevent-default="true">Fix this →</a>
          </div>`
      : ''
    }
        </div>
      </div>
    </div>`;
}

/**
 * Find the top actionable technical/health-related issue from ranked priorities.
 * @param {Array} ranked
 * @returns {{ title: string, index: number }|null}
 */
function _findTopTechFix(ranked) {
  if (!ranked?.length) {
    return null;
  }
  for (let i = 0; i < ranked.length; i++) {
    const r = ranked[i];
    const cat = (r.category || r.title || '').toLowerCase();
    const sev = r.severity || '';
    // Match technical, performance, CWV, indexing, or speed-related issues
    if (
      cat.includes('technical') ||
      cat.includes('cwv') ||
      cat.includes('speed') ||
      cat.includes('index') ||
      cat.includes('mobile') ||
      cat.includes('performance') ||
      cat.includes('core web') ||
      cat.includes('cache') ||
      cat.includes('vitals') ||
      sev === 'critical' ||
      sev === 'high'
    ) {
      return { title: (r.title || 'Fix technical issue').substring(0, 60), index: i };
    }
  }
  // Fallback: just use the first ranked item if nothing matches
  return ranked[0]
    ? { title: (ranked[0].title || 'Top priority').substring(0, 60), index: 0 }
    : null;
}

/** Minimal HTML escaping for inline text */
function _escHtml(str) {
  if (!str) {
    return '';
  }
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Color for a subscale bar based on its score */
function subscaleColor(score) {
  if (score >= 75) {
    return 'var(--success)';
  }
  if (score >= 50) {
    return 'var(--sev-medium)';
  }
  return 'var(--sev-critical)';
}
