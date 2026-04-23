/**
 * Insights Cards — Cockpit card components for the Insights Engine output
 *
 * Renders InsightResult[] from the insights engine into cockpit-compatible
 * <details> card components matching the existing card-library.mjs pattern.
 *
 * Cards:
 *   - buildInsightsSummaryCard(insights) — Overview of all insights
 *   - buildCannibalizationCard(insights) — Keyword cannibalization detail
 *   - buildContentDecayCard(insights) — Decaying pages alert
 *   - buildQuickWinsCard(insights) — Quick win opportunities
 *   - buildSearchAppearanceCard(insights) — Rich result opportunities
 *   - buildBrandSplitCard(insights) — Brand vs non-brand analysis
 *   - buildLinkProspectsCard(prospects) — Link-building prospects
 *   - buildSemanticCannibalizationCard(insights) — Content-similarity overlap
 *   - buildLinkGraphCard(insights) — Internal link architecture health
 *   - buildOwnershipRootCauseCard(ownershipTrendline) — Surface-level decline diagnosis
 */

import { esc } from '../utils/escaping.mjs';

// ── Severity color/icon mapping ──────────────────────────────────────

const SEV = {
  critical: { color: 'var(--sev-critical, #ef4444)', icon: '🔴', label: 'Critical' },
  high: { color: 'var(--sev-high, #f97316)', icon: '🟠', label: 'High' },
  medium: { color: 'var(--sev-medium, #eab308)', icon: '🟡', label: 'Medium' },
  low: { color: 'var(--sev-low, #3b82f6)', icon: '🔵', label: 'Low' },
  info: { color: 'var(--text-tertiary, #94a3b8)', icon: 'ℹ️', label: 'Info' },
};

// ═══════════════════════════════════════════════════════════════════
// Insights Summary Card
// ═══════════════════════════════════════════════════════════════════

/**
 * Top-level summary card showing all insights grouped by severity.
 * Designed for the Action view (Pulse could also use it).
 *
 * @param {{ insights: import('../../insights/insights-engine.mjs').InsightResult[], summary: Object }} engineOutput
 * @returns {string} HTML
 */
export function buildInsightsSummaryCard(engineOutput) {
  const raw = engineOutput || {};
  const insights = Array.isArray(raw.insights) ? raw.insights : [];
  const summary = raw.summary || {};
  const canUseAutoFix = Boolean(raw.authContext?.isAuthenticated);

  if (insights.length === 0) {
    return `<details class="explore-card" open>
      <summary class="ec-summary">
        <span class="ec-icon">🔍</span>
        <div class="ec-info">
          <span class="ec-title">Insights Engine</span>
          <span class="ec-hook">No issues detected — your site looks healthy</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="ec-so-what"><span class="ec-sw-icon">✅</span><span>No significant SEO issues detected in the latest analysis. We'll keep monitoring and alert you when action is needed.</span></div>
      </div>
    </details>`;
  }

  const byType = {};
  for (const i of insights) {
    const type = i.type || 'other';
    if (!byType[type]) {
      byType[type] = [];
    }
    byType[type].push(i);
  }

  const typeLabels = {
    cannibalization: '🔄 Keyword Cannibalization',
    'content-decay': '📉 Content Decay',
    'quick-win': '⚡ Quick Wins',
    'search-appearance': '✨ Search Appearance',
    'brand-analysis': '🏷️ Brand Analysis',
    'link-prospect': '🔗 Link Prospects',
    'cross-signal': '🔗 Decay + Cannibalization',
    'emd-risk': '⚠️ EMD Over-Optimization',
    'thin-content': '📄 Thin Content Clusters',
    'disappearing-pages': '👻 Disappearing Pages',
    'seo-experiment': '🧪 SEO Experiments',
    'migration-tracker': '📦 Migration Recovery',
    'semantic-cannibalization': '🧬 Semantic Overlap',
    'link-graph': '🕸️ Link Architecture',
    'technical-integrity': '🔧 Technical Integrity',
    'index-quality': '📋 Index Quality',
    'serp-ownership': '🏆 SERP Ownership',
    'ownership-deterioration': '📉 Ownership Deterioration',
    'ownership-momentum': '📈 Ownership Momentum',
    'sitemap-health': '🗺️ Sitemap Health',
    'platform-readiness': '⚙️ Platform Readiness',
    'render-parity': '👁️ Render Parity',
    'cwv-root-cause': '⚡ Core Web Vitals',
    'entity-authority': '🏛️ Entity Authority',
    'factual-contradiction': '⚠️ Factual Contradictions',
    'vernacular-intent-gap': '🌍 Vernacular Intent Gap',
    'data-freshness': '📅 Data Freshness',
  };

  const high = insights.filter((i) => i.severity === 'critical' || i.severity === 'high').length;
  const med = insights.filter((i) => i.severity === 'medium').length;
  const totalImpact =
    summary.totalProjectedImpact || insights.reduce((s, i) => s + (i.projectedImpact || 0), 0);

  const hookParts = [];
  if (high > 0) {
    hookParts.push(`${high} high-priority`);
  }
  if (med > 0) {
    hookParts.push(`${med} medium`);
  }
  if (totalImpact > 0) {
    hookParts.push(`+${totalImpact} projected clicks`);
  }
  const hook = hookParts.join(' · ') || `${insights.length} insights`;

  let typeSections = '';
  for (const [type, items] of Object.entries(byType)) {
    const label = typeLabels[type] || esc(String(type));
    typeSections += `<div class="insights-type-group">
      <h3 class="subsection-heading">${label} <span class="help-text">${items.length} insight${items.length > 1 ? 's' : ''}</span></h3>
      <div class="insights-list">
        ${items
          .slice(0, 5)
          .map((i) => renderInsightRow(i, { canUseAutoFix }))
          .join('')}
      </div>
    </div>`;
  }

  // Detector health status
  const detectors = summary.detectors || {};
  const detectorNames = Object.keys(detectors);
  const failedDetectors = detectorNames.filter((n) => detectors[n].error);
  const detectorHealthHtml =
    failedDetectors.length > 0
      ? `<div class="ec-detector-health" style="margin-bottom:12px;padding:8px 12px;background:rgba(255,180,0,.08);border-radius:6px;font-size:13px;color:#b8860b;">
        <span>⚠️ ${detectorNames.length - failedDetectors.length} of ${detectorNames.length} analysis modules completed · ${failedDetectors.length} failed: ${failedDetectors.join(', ')}</span>
      </div>`
      : detectorNames.length > 0
        ? `<div class="ec-detector-health" style="margin-bottom:12px;padding:8px 12px;background:rgba(0,180,80,.06);border-radius:6px;font-size:13px;color:#2e7d32;">
          <span>✅ All ${detectorNames.length} analysis modules completed${summary.elapsedMs ? ` in ${(summary.elapsedMs / 1000).toFixed(1)}s` : ''}</span>
        </div>`
        : '';

  // Extraction confidence indicator (Phase 1 DoD: confidence visible in cockpit)
  const conf = engineOutput.confidenceSummary;
  const confidenceHtml =
    conf && conf.low > 0
      ? `<div class="ec-detector-health" style="margin-bottom:12px;padding:8px 12px;background:rgba(255,160,0,.07);border-radius:6px;font-size:13px;color:#b8860b;">
        <span>🔍 Crawl confidence: ${conf.high} high, ${conf.medium} medium, ${conf.low} low out of ${conf.total} pages. Some detector findings are suppressed on low-confidence pages to avoid false positives.</span>
      </div>`
      : '';

  return `<details class="explore-card" open>
    <summary class="ec-summary">
      <span class="ec-icon">🔍</span>
      <div class="ec-info">
        <span class="ec-title">Insights Engine</span>
        <span class="ec-hook">${hook}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${detectorHealthHtml}
      ${confidenceHtml}
      ${typeSections}
      <div class="ec-so-what">
        <span class="ec-sw-icon">🎯</span>
        <span>These insights are auto-detected from your GSC data. ${engineOutput.agentActionable?.length || summary.agentActionable || 0} can be acted on by agents automatically. Focus on high-severity items first for maximum impact.</span>
      </div>
      ${renderShareButtons('Insights Engine', hook)}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Cannibalization Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights - filtered to type='cannibalization'
 */
export function buildCannibalizationCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'cannibalization');
  if (items.length === 0) {
    return '';
  }

  const critical = items.filter((i) => i.severity === 'critical' || i.severity === 'high');
  const totalProjected = items.reduce((s, i) => s + (i.projectedImpact || 0), 0);

  return `<details class="explore-card"${critical.length > 0 ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">🔄</span>
      <div class="ec-info">
        <span class="ec-title">Keyword Cannibalization</span>
        <span class="ec-hook">${items.length} cannibalized keyword${items.length > 1 ? 's' : ''}${totalProjected > 0 ? ' · +' + totalProjected + ' potential clicks' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="insights-list">
        ${items
          .map((i) => {
            const d = i.data || {};
            const allPages = d.winner ? [{ ...d.winner, isWinner: true }, ...(d.losers || [])] : [];
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>${esc(d.query || i.title)}</strong></span>
              <span class="insight-severity">${i.severity}</span>
            </div>
            <div class="insight-description">${esc(i.description)}</div>
            ${
              allPages.length > 0
                ? `<div class="insight-pages">
              ${allPages
                .map(
                  (p) => `<div class="insight-page-row">
                <span class="ip-url">${esc(p.page || p)}</span>
                ${p.clicks != null ? `<span class="ip-stat">${p.clicks} clicks</span>` : ''}
                ${p.isWinner ? '<span class="ip-badge winner">Winner</span>' : '<span class="ip-badge loser">Consolidate</span>'}
              </div>`
                )
                .join('')}
            </div>`
                : ''
            }
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>When multiple pages compete for the same keyword, Google can't decide which to rank — hurting both. Consolidate by setting canonicals or merging content.</span>
      </div>      ${renderShareButtons('Keyword Cannibalization', items.length + ' keyword' + (items.length > 1 ? 's' : '') + ' competing')}    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Content Decay Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildContentDecayCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'content-decay');
  if (items.length === 0) {
    return '';
  }

  const severe = items.filter((i) => i.severity === 'critical' || i.severity === 'high');
  const totalLoss = items.reduce((s, i) => s + (i.projectedImpact || 0), 0);

  return `<details class="explore-card"${severe.length > 0 ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">📉</span>
      <div class="ec-info">
        <span class="ec-title">Content Decay Alert</span>
        <span class="ec-hook">${items.length} page${items.length > 1 ? 's' : ''} losing traffic${totalLoss > 0 ? ' · ~' + totalLoss + ' monthly clicks at risk' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="insights-list">
        ${items
          .map((i) => {
            const d = i.data || {};
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>${esc(d.page || i.title)}</strong></span>
              <span class="insight-severity">${esc(d.declinePercent ? (d.declinePercent * 100).toFixed(0) + '% decline' : i.severity)}</span>
            </div>
            <div class="insight-description">${esc(i.description)}</div>
            ${
              d.cause
                ? `<div class="insight-cause"><strong>Cause:</strong> ${esc(
                    d.cause === 'ranking drop'
                      ? 'Position is dropping'
                      : d.cause === 'content staleness'
                        ? 'Content losing relevance (staleness)'
                        : 'CTR is declining'
                  )}</div>`
                : ''
            }
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Content decay is natural — pages lose relevance over time. Refresh top-traffic pages before they slide off page 1. Prioritize pages with the largest absolute traffic loss.</span>
      </div>
      ${renderShareButtons('Content Decay Alert', items.length + ' page' + (items.length > 1 ? 's' : '') + ' losing traffic')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Quick Wins Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildQuickWinsCard(insights, options = {}) {
  const items = (insights || []).filter((i) => i.type === 'quick-win');
  if (items.length === 0) {
    return '';
  }

  const canUseAutoFix = Boolean(options.authContext?.isAuthenticated);
  const totalGain = items.reduce((s, i) => s + (i.projectedImpact || 0), 0);
  const strikingDistance = items.filter((i) => i.data?.category === 'striking-distance');
  const lowCTR = items.filter((i) => i.data?.category === 'ctr-gap');

  return `<details class="explore-card" open>
    <summary class="ec-summary">
      <span class="ec-icon">⚡</span>
      <div class="ec-info">
        <span class="ec-title">Quick Wins</span>
        <span class="ec-hook">${items.length} opportunities · +${totalGain} projected monthly clicks</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${strikingDistance.length > 0 ? `<h3 class="subsection-heading">🎯 Striking Distance <span class="help-text">Position 4-10, high impressions</span></h3>` : ''}
      ${strikingDistance
        .slice(0, 5)
        .map((i) => renderInsightRow(i, { canUseAutoFix }))
        .join('')}
      ${lowCTR.length > 0 ? `<h3 class="subsection-heading">👁️ High Impressions, Low CTR <span class="help-text">Being seen but not clicked</span></h3>` : ''}
      ${lowCTR
        .slice(0, 5)
        .map((i) => renderInsightRow(i, { canUseAutoFix }))
        .join('')}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Quick wins are the fastest path to more traffic. Striking distance keywords need a small ranking boost (internal links, content refresh). Low-CTR keywords need better titles and descriptions.</span>
      </div>
      ${renderShareButtons('Quick Wins', items.length + ' opportunities · +' + totalGain + ' clicks')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Search Appearance Opportunities Card
// ═══════════════════════════════════════════════════════════════════

export function buildSearchAppearanceCard(insights, options = {}) {
  const items = (insights || []).filter((i) => i.type === 'search-appearance');
  if (items.length === 0) {
    return '';
  }

  const canUseAutoFix = Boolean(options.authContext?.isAuthenticated);
  const opportunities = items.filter((i) => i.severity !== 'info');
  const existing = items.filter((i) => i.severity === 'info');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">✨</span>
      <div class="ec-info">
        <span class="ec-title">Rich Result Opportunities</span>
        <span class="ec-hook">${opportunities.length} missing types · ${existing.length} active</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${opportunities.map((i) => renderInsightRow(i, { canUseAutoFix })).join('')}
      ${
        existing.length > 0
          ? `<h3 class="subsection-heading">✅ Active Rich Results</h3>
        ${existing.map((i) => `<div class="insight-row info"><span class="ir-icon">✅</span><span class="ir-text">${esc(i.title)}</span></div>`).join('')}`
          : ''
      }
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Rich results (FAQ, HowTo, Product stars) boost CTR by 10-35%. Adding schema markup is a high-ROI optimization with no content changes needed.</span>
      </div>
      ${renderShareButtons('Rich Result Opportunities', opportunities.length + ' missing types')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Brand vs Non-Brand Card
// ═══════════════════════════════════════════════════════════════════

export function buildBrandSplitCard(insights, options = {}) {
  const items = (insights || []).filter((i) => i.type === 'brand-analysis');
  if (items.length === 0) {
    return '';
  }

  const canUseAutoFix = Boolean(options.authContext?.isAuthenticated);
  const splitInsight = items.find((i) => i.title?.includes('Split'));
  const splitData = splitInsight?.data || {};

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🏷️</span>
      <div class="ec-info">
        <span class="ec-title">Brand vs Non-Brand</span>
        <span class="ec-hook">${splitData.nonBrandShare ? splitData.nonBrandShare + '% non-brand discovery' : 'Keyword classification'}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${
        splitInsight
          ? `
        <div class="brand-split-visual">
          <div class="brand-bar">
            <div class="brand-fill" style="width: ${100 - (splitData.nonBrandShare || 50)}%; background: var(--accent, #3b82f6)">
              <span>Brand ${(100 - (splitData.nonBrandShare || 50)).toFixed(0)}%</span>
            </div>
            <div class="nonbrand-fill" style="width: ${splitData.nonBrandShare || 50}%; background: var(--success, #22c55e)">
              <span>Non-brand ${(splitData.nonBrandShare || 50).toFixed(0)}%</span>
            </div>
          </div>
        </div>
        <div class="brand-stats-grid">
          <div class="brand-stat-box">
            <div class="bsb-label">Brand Queries</div>
            <div class="bsb-value">${splitData.brand?.queryCount || 0}</div>
            <div class="bsb-detail">${splitData.brand?.clicks || 0} clicks · ${splitData.brand?.avgCtr || 0}% CTR</div>
          </div>
          <div class="brand-stat-box">
            <div class="bsb-label">Non-Brand Queries</div>
            <div class="bsb-value">${splitData.nonBrand?.queryCount || 0}</div>
            <div class="bsb-detail">${splitData.nonBrand?.clicks || 0} clicks · ${splitData.nonBrand?.avgCtr || 0}% CTR</div>
          </div>
        </div>
      `
          : ''
      }
      ${items
        .filter((i) => i !== splitInsight)
        .map((i) => renderInsightRow(i, { canUseAutoFix }))
        .join('')}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>${esc(splitInsight?.suggestedAction || 'Monitor the brand/non-brand ratio monthly to track organic discovery growth.')}</span>
      </div>
      ${renderShareButtons('Brand vs Non-Brand', (splitData.nonBrandShare || 50) + '% non-brand discovery')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Link Prospects Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {{ prospects: Array, metadata: Object }} prospectData - Output of identifyLinkProspects()
 */
export function buildLinkProspectsCard(prospectData) {
  const prospects = prospectData?.prospects || [];
  if (prospects.length === 0) {
    return '';
  }

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🔗</span>
      <div class="ec-info">
        <span class="ec-title">Link-Building Prospects</span>
        <span class="ec-hook">${prospects.length} qualified prospect${prospects.length > 1 ? 's' : ''} identified</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="prospects-list">
        ${prospects
          .slice(0, 5)
          .map(
            (p, i) => `
          <div class="prospect-card">
            <div class="prospect-rank">#${i + 1}</div>
            <div class="prospect-info">
              <div class="prospect-domain"><strong>${esc(p.domain)}</strong> <span class="prospect-da">~DA ${p.estimatedDA}</span></div>
              <div class="prospect-rationale">${esc(p.rationale)}</div>
              <div class="prospect-keywords">Shared keywords: ${(p.sharedKeywords || [])
                .slice(0, 3)
                .map((k) => '<span class="kw-chip">' + esc(k) + '</span>')
                .join(' ')}</div>
              <div class="prospect-actions">
                <span class="prospect-email" title="Primary contact">${esc(p.contact?.primaryEmail || '')}</span>
                <span class="prospect-angle">${esc(p.outreach?.angle || '')}</span>
              </div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>These prospects were identified from your SERP competitors. They rank for the same keywords and are likely to link to complementary content. Start with the #1 prospect using the suggested outreach angle.</span>
      </div>
      ${renderShareButtons('Link-Building Prospects', prospects.length + ' prospect' + (prospects.length > 1 ? 's' : '') + ' identified')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Cross-Signal Card (Decay + Cannibalization)
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildCrossSignalCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'cross-signal');
  if (items.length === 0) {
    return '';
  }

  const critical = items.filter((i) => i.severity === 'critical' || i.severity === 'high');
  const totalLoss = items.reduce((s, i) => s + (i.projectedImpact || 0), 0);

  return `<details class="explore-card"${critical.length > 0 ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">🔗</span>
      <div class="ec-info">
        <span class="ec-title">Decay + Cannibalization</span>
        <span class="ec-hook">${items.length} ${items.length === 1 ? 'page' : 'pages'} affected${totalLoss > 0 ? ' · ~' + totalLoss + ' monthly clicks at risk' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="insights-list">
        ${items
          .map((i) => {
            const d = i.data || {};
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>${esc(i.title)}</strong></span>
              <span class="insight-severity">${esc(i.severity)}</span>
            </div>
            <div class="insight-description">${esc(i.description)}</div>
            ${d.competingPage ? `<div class="insight-cause"><strong>Competing with:</strong> ${esc(d.competingPage)}</div>` : ''}
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>When a page is both losing traffic AND competing with another page for the same keyword, internal competition is likely accelerating the decline. Consolidating competing pages resolves both issues at once.</span>
      </div>
      ${renderShareButtons('Decay + Cannibalization', items.length + ' page' + (items.length !== 1 ? 's' : '') + ' affected')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// EMD Over-Optimization Risk Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildEmdRiskCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'emd-risk');
  if (items.length === 0) {
    return '';
  }

  const siteWide = items.find((i) => i.data?.overOptPct);
  const pageItems = items.filter((i) => i.data?.url);

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">⚠️</span>
      <div class="ec-info">
        <span class="ec-title">EMD Over-Optimization Risk</span>
        <span class="ec-hook">${items.length} ${items.length === 1 ? 'issue' : 'issues'}${siteWide ? ' · site-wide pattern' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${
        siteWide
          ? `<div class="emd-site-summary">
        <div class="emd-pct-bar">
          <div class="emd-pct-fill" style="width: ${Math.min(100, siteWide.data.overOptPct)}%; background: ${SEV[siteWide.severity]?.color || '#eab308'}"></div>
          <span class="emd-pct-label">${siteWide.data.overOptPct}% of pages over-optimized</span>
        </div>
        <div class="emd-tokens">Domain keywords: ${(siteWide.data.domainTokens || []).map((t) => '<span class="kw-chip">' + esc(t) + '</span>').join(' ')}</div>
      </div>`
          : ''
      }
      <div class="insights-list">
        ${pageItems
          .slice(0, 5)
          .map((i) => {
            const d = i.data || {};
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>${esc(d.url || i.title)}</strong></span>
              ${d.isThin ? '<span class="ip-badge loser">Thin content</span>' : ''}
            </div>
            <div class="insight-description">${esc(i.description)}</div>
            ${d.title ? `<div class="insight-cause"><strong>Title:</strong> ${esc(d.title)}</div>` : ''}
            ${d.h1 ? `<div class="insight-cause"><strong>H1:</strong> ${esc(d.h1)}</div>` : ''}
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Repeating domain keywords across title, H1, and meta description signals over-optimization. Diversify with synonyms, user-focused language, and natural variations to avoid Google's EMD penalty.</span>
      </div>
      ${renderShareButtons('EMD Over-Optimization Risk', items.length + ' issue' + (items.length > 1 ? 's' : '') + ' detected')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Thin Content Clusters Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildThinContentCard(insights, options = {}) {
  const items = (insights || []).filter((i) => i.type === 'thin-content');
  if (items.length === 0) {
    return '';
  }

  const canUseAutoFix = Boolean(options.authContext?.isAuthenticated);
  const summary = items.find((i) => i.data?.clusterCount || i.data?.totalThinPages);
  const clusterItems = items.filter((i) => i.data?.pattern);

  return `<details class="explore-card"${items.some((i) => i.severity === 'critical') ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">📄</span>
      <div class="ec-info">
        <span class="ec-title">Thin Content Clusters</span>
        <span class="ec-hook">${summary?.data?.totalThinPages || items.length} thin ${(summary?.data?.totalThinPages || items.length) === 1 ? 'page' : 'pages'}${summary?.data?.clusterCount ? ' across ' + summary.data.clusterCount + ' URL patterns' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${
        summary?.data?.sitePct
          ? `<div class="thin-site-summary">
        <div class="emd-pct-bar">
          <div class="emd-pct-fill" style="width: ${Math.min(100, summary.data.sitePct)}%; background: ${SEV[summary.severity]?.color || '#eab308'}"></div>
          <span class="emd-pct-label">${summary.data.sitePct}% of pages are thin (< 300 words)</span>
        </div>
      </div>`
          : ''
      }
      <div class="insights-list">
        ${clusterItems
          .slice(0, 3)
          .map((i) => {
            const d = i.data || {};
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>Pattern: ${esc(d.pattern || '?')}</strong></span>
              <span class="insight-severity">${d.pageCount || 0} pages · avg ${d.avgWordCount || 0} words</span>
            </div>
            <div class="insight-description">${esc(i.description)}</div>
            ${
              d.pages?.length
                ? `<div class="insight-pages">
              ${d.pages
                .slice(0, 3)
                .map(
                  (p) => `<div class="insight-page-row">
                <span class="ip-url">${esc(p.url || '')}</span>
                <span class="ip-stat">${p.wordCount || 0} words</span>
              </div>`
                )
                .join('')}
            </div>`
                : ''
            }
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
        ${items
          .filter((i) => !i.data?.pattern && !i.data?.clusterCount)
          .slice(0, 2)
          .map((i) => renderInsightRow(i, { canUseAutoFix }))
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Google's Helpful Content system evaluates site-wide quality. A high proportion of thin, templated pages suppresses rankings for ALL content — not just the thin pages. Consolidate or expand these pages.</span>
      </div>
      ${renderShareButtons('Thin Content Clusters', (summary?.data?.totalThinPages || items.length) + ' thin pages found')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Disappearing Pages Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildDisappearingPagesCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'disappearing-pages');
  if (items.length === 0) {
    return '';
  }

  const summary = items.find((i) => i.data?.pagesDisappearing > 2);
  const pageItems = items.filter((i) => i.data?.page);
  const totalLoss = items.reduce((s, i) => s + (i.projectedImpact || 0), 0);

  return `<details class="explore-card"${items.some((i) => i.severity === 'high') ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">👻</span>
      <div class="ec-info">
        <span class="ec-title">Disappearing Pages</span>
        <span class="ec-hook">${summary?.data?.pagesDisappearing || pageItems.length} page${(summary?.data?.pagesDisappearing || pageItems.length) !== 1 ? 's' : ''} silently deindexed${totalLoss > 0 ? ' · ~' + totalLoss + ' clicks/month at risk' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="insights-list">
        ${pageItems
          .slice(0, 8)
          .map((i) => {
            const d = i.data || {};
            const stateLabel = d.indexingState
              ? {
                  DISCOVERED_CURRENTLY_NOT_INDEXED: 'Discovered, not indexed',
                  CRAWLED_CURRENTLY_NOT_INDEXED: 'Crawled, not indexed',
                  URL_IS_UNKNOWN_TO_GOOGLE: 'Unknown to Google',
                }[d.indexingState] || d.indexingState
              : 'Zero impressions';
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>${esc(d.page ? _shortUrl(d.page) : i.title)}</strong></span>
              <span class="insight-severity">${esc(stateLabel)}</span>
            </div>
            <div class="insight-description">${esc(i.description)}</div>
            <div class="insight-stats-row">
              <span class="ip-stat">Was: ${d.priorAvgImpressions || 0} imp/day</span>
              <span class="ip-stat">Lost: ~${d.estimatedMonthlyLoss || 0} clicks/mo</span>
              <span class="ip-stat">Zero for: ${d.zeroDays || 0}+ days</span>
            </div>
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Pages can silently disappear from Google's index due to noindex tags, robots.txt changes, redirect chains, or quality signals. Early detection prevents prolonged traffic loss.</span>
      </div>
      ${renderShareButtons('Disappearing Pages', (summary?.data?.pagesDisappearing || pageItems.length) + ' pages silently deindexed')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// SEO Experiment (A/B Test) Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildSEOExperimentCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'seo-experiment');
  if (items.length === 0) {
    return '';
  }

  const summary = items.find((i) => i.data?.totalExperiments);
  const pageItems = items.filter((i) => i.data?.page);
  const improvements = pageItems.filter(
    (i) => i.data?.direction === 'improvement' && i.data?.isSignificant
  );
  const regressions = pageItems.filter(
    (i) => i.data?.direction === 'regression' && i.data?.isSignificant
  );

  return `<details class="explore-card"${regressions.length > 0 ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">🧪</span>
      <div class="ec-info">
        <span class="ec-title">SEO Experiments</span>
        <span class="ec-hook">${summary?.data?.totalExperiments || pageItems.length} detected · ${improvements.length} win${improvements.length !== 1 ? 's' : ''} · ${regressions.length} regression${regressions.length !== 1 ? 's' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${regressions.length > 0 ? '<h3 class="subsection-heading">🔴 Regressions (Revert Recommended)</h3>' : ''}
      ${regressions
        .slice(0, 3)
        .map((i) => _renderExperimentRow(i))
        .join('')}
      ${improvements.length > 0 ? '<h3 class="subsection-heading">🟢 Confirmed Improvements</h3>' : ''}
      ${improvements
        .slice(0, 3)
        .map((i) => _renderExperimentRow(i))
        .join('')}
      ${pageItems.filter((i) => !i.data?.isSignificant).length > 0 ? '<h3 class="subsection-heading">⏳ Inconclusive (Needs More Data)</h3>' : ''}
      ${pageItems
        .filter((i) => !i.data?.isSignificant)
        .slice(0, 3)
        .map((i) => _renderExperimentRow(i))
        .join('')}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>SEO experiments require 200+ impressions in both baseline and test periods for reliable results. A p-value below 0.05 means there's less than a 5% chance the change was random — it's statistically real.</span>
      </div>
      ${renderShareButtons('SEO Experiments', (summary?.data?.totalExperiments || pageItems.length) + ' detected · ' + improvements.length + ' wins')}
    </div>
  </details>`;
}

function _renderExperimentRow(insight) {
  const d = insight.data || {};
  const arrow = d.direction === 'improvement' ? '↑' : '↓';
  const color =
    d.direction === 'improvement' ? 'var(--success, #22c55e)' : 'var(--sev-high, #f97316)';
  return `<div class="insight-detail-card" style="border-left: 3px solid ${d.isSignificant ? color : 'var(--text-tertiary, #94a3b8)'}">
    <div class="insight-header">
      <span>${d.isSignificant ? (d.direction === 'improvement' ? '✅' : '🔴') : '⏳'} <strong>${esc(d.page ? _shortUrl(d.page) : insight.title)}</strong></span>
      <span class="insight-severity" style="color: ${color}">${arrow} ${Math.abs(d.ctrChangePP || 0)}pp CTR</span>
    </div>
    <div class="insight-description">${esc(insight.description)}</div>
    <div class="insight-stats-row">
      <span class="ip-stat">Baseline: ${d.baselineCTR || 0}% CTR</span>
      <span class="ip-stat">Test: ${d.testCTR || 0}% CTR</span>
      <span class="ip-stat">p = ${d.pValue || '?'}</span>
      <span class="ip-stat">${d.confidenceLabel || ''}</span>
    </div>
    <div class="insight-action">${esc(insight.suggestedAction)}</div>
  </div>`;
}

// ═══════════════════════════════════════════════════════════════════
// Migration Tracker Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildMigrationTrackerCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'migration-tracker');
  if (items.length === 0) {
    return '';
  }

  const overview = items.find((i) => i.data?.recoveryCurve);
  const lossItem = items.find((i) => i.data?.topLosses && !i.data?.recoveryCurve);
  const winItem = items.find((i) => i.data?.topWins && !i.data?.recoveryCurve);

  if (!overview) {
    return '';
  }

  const d = overview.data || {};
  const recoveryColor =
    d.clickRecoveryPct >= 90
      ? 'var(--success, #22c55e)'
      : d.clickRecoveryPct >= 70
        ? 'var(--sev-medium, #eab308)'
        : 'var(--sev-high, #f97316)';

  // Build mini recovery curve visualization (CSS bars — no JS charting needed)
  const curve = d.recoveryCurve || [];
  const maxRecovery = Math.max(100, ...curve.map((c) => c.clickRecoveryPct || 0));
  const curveHTML =
    curve.length > 0
      ? `<div class="migration-curve">
        <div class="mc-label">Daily recovery % (clicks vs baseline)</div>
        <div class="mc-bars">${curve
          .map((c) => {
            const pct = c.clickRecoveryPct || 0;
            const barColor =
              pct >= 90
                ? 'var(--success, #22c55e)'
                : pct >= 70
                  ? 'var(--sev-medium, #eab308)'
                  : 'var(--sev-high, #f97316)';
            return `<div class="mc-bar" title="${esc(String(c.date || ''))}: ${pct}%" style="height: ${Math.max(2, (pct / maxRecovery) * 100)}%; background: ${barColor}"></div>`;
          })
          .join('')}</div>
        <div class="mc-baseline" style="bottom: ${(100 / maxRecovery) * 100}%"><span>100% baseline</span></div>
      </div>`
      : '';

  return `<details class="explore-card"${overview.severity === 'high' ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">📦</span>
      <div class="ec-info">
        <span class="ec-title">Migration Recovery</span>
        <span class="ec-hook">${d.clickRecoveryPct || 0}% recovered · Day ${d.daysSinceMigration || 0}${d.monthlyClickDelta ? ' · ' + (d.monthlyClickDelta >= 0 ? '+' : '') + d.monthlyClickDelta + ' clicks/mo' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="migration-overview">
        <div class="migration-recovery-gauge" style="--recovery-pct: ${Math.min(100, d.clickRecoveryPct || 0)}%; --recovery-color: ${recoveryColor}">
          <div class="mrg-label">${d.clickRecoveryPct || 0}%</div>
          <div class="mrg-sublabel">${d.recoveryLabel || 'Unknown'} recovery · ${d.daysSinceMigration || 0} days since ${d.migrationDate || 'migration'}</div>
        </div>
        <div class="migration-stats-grid">
          <div class="brand-stat-box">
            <div class="bsb-label">Clicks Recovery</div>
            <div class="bsb-value" style="color: ${recoveryColor}">${d.clickRecoveryPct || 0}%</div>
            <div class="bsb-detail">${d.preAvgClicks || 0} → ${d.postAvgClicks || 0} avg/day</div>
          </div>
          <div class="brand-stat-box">
            <div class="bsb-label">Impressions Recovery</div>
            <div class="bsb-value">${d.impressionRecoveryPct || 0}%</div>
          </div>
          <div class="brand-stat-box">
            <div class="bsb-label">Pages Lost</div>
            <div class="bsb-value">${d.pagesLost || 0}</div>
          </div>
          <div class="brand-stat-box">
            <div class="bsb-label">Pages Gained</div>
            <div class="bsb-value" style="color: var(--success, #22c55e)">${d.pagesGained || 0}</div>
          </div>
        </div>
      </div>
      ${curveHTML}
      ${
        lossItem?.data?.topLosses?.length
          ? `<h3 class="subsection-heading">📉 Top Losses</h3>
        <div class="insights-list">${lossItem.data.topLosses
          .slice(0, 5)
          .map(
            (p) =>
              `<div class="insight-page-row">
            <span class="ip-url">${esc(_shortUrl(p.page))}</span>
            <span class="ip-stat" style="color: var(--sev-high, #f97316)">${p.monthlyDelta} clicks/mo</span>
          </div>`
          )
          .join('')}</div>`
          : ''
      }
      ${
        winItem?.data?.topWins?.length
          ? `<h3 class="subsection-heading">📈 Top Gains</h3>
        <div class="insights-list">${winItem.data.topWins
          .slice(0, 5)
          .map(
            (p) =>
              `<div class="insight-page-row">
            <span class="ip-url">${esc(_shortUrl(p.page))}</span>
            <span class="ip-stat" style="color: var(--success, #22c55e)">+${p.monthlyDelta} clicks/mo</span>
          </div>`
          )
          .join('')}</div>`
          : ''
      }
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>${esc(overview.suggestedAction)}</span>
      </div>
      ${renderShareButtons('Migration Recovery', (d.clickRecoveryPct || 0) + '% recovered · Day ' + (d.daysSinceMigration || 0))}
    </div>
  </details>`;
}

function _shortUrl(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url.length > 60 ? url.slice(0, 57) + '...' : url;
  }
}

// ═══════════════════════════════════════════════════════════════════
// Semantic Cannibalization Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildSemanticCannibalizationCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'semantic-cannibalization');
  if (items.length === 0) {
    return '';
  }

  const critical = items.filter((i) => i.severity === 'critical' || i.severity === 'high');
  const totalProjected = items.reduce((s, i) => s + (i.projectedImpact || 0), 0);

  return `<details class="explore-card"${critical.length > 0 ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">🧬</span>
      <div class="ec-info">
        <span class="ec-title">Semantic Content Overlap</span>
        <span class="ec-hook">${items.length} page pair${items.length > 1 ? 's' : ''} with high similarity${totalProjected > 0 ? ' · +' + totalProjected + ' potential clicks' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="insights-list">
        ${items
          .map((i) => {
            const d = i.data || {};
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>${d.similarityPct || '?'}% overlap</strong></span>
              <span class="insight-severity">${i.severity}</span>
            </div>
            <div class="insight-pages">
              <div class="insight-page-row">
                <span class="ip-url">${esc(d.pageA?.url || '')}</span>
                ${d.pageA?.impressions != null ? `<span class="ip-stat">${d.pageA.impressions} imp</span>` : ''}
              </div>
              <div style="text-align:center;font-size:12px;color:var(--text-tertiary,#94a3b8);padding:2px 0">↕ ${d.similarityPct}% similar</div>
              <div class="insight-page-row">
                <span class="ip-url">${esc(d.pageB?.url || '')}</span>
                ${d.pageB?.impressions != null ? `<span class="ip-stat">${d.pageB.impressions} imp</span>` : ''}
              </div>
            </div>
            ${d.isAlsoKeywordCannibalized ? '<div class="insight-cause" style="margin-top:4px"><strong>⚠️ Also keyword-cannibalised</strong> — GSC confirms these pages compete for shared queries.</div>' : '<div class="insight-cause" style="margin-top:4px">📡 <em>Proactive detection</em> — not yet visible in GSC data.</div>'}
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Semantic overlap means two pages cover the same topic — even if they don't target the same keyword. Search engines may split ranking signals between them. Consolidate or differentiate.</span>
      </div>
      ${renderShareButtons('Semantic Content Overlap', items.length + ' page pair' + (items.length > 1 ? 's' : '') + ' detected')}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Link Architecture Card
// ═══════════════════════════════════════════════════════════════════

/**
 * @param {import('../../insights/insights-engine.mjs').InsightResult[]} insights
 */
export function buildLinkGraphCard(insights) {
  const items = (insights || []).filter((i) => i.type === 'link-graph');
  if (items.length === 0) {
    return '';
  }

  // Find the health summary item
  const healthItem = items.find((i) => i.data?.healthScore != null && i.data?.totalPages);
  const orphanItems = items.filter((i) => i.data?.orphanCount > 0 && i.severity !== 'info');
  const score = healthItem?.data?.healthScore ?? null;

  const scoreColor =
    score === null
      ? '#94a3b8'
      : score >= 70
        ? 'var(--success, #22c55e)'
        : score >= 40
          ? 'var(--sev-medium, #eab308)'
          : 'var(--sev-high, #f97316)';

  return `<details class="explore-card"${orphanItems.some((i) => i.severity === 'high') ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">🕸️</span>
      <div class="ec-info">
        <span class="ec-title">Link Architecture</span>
        <span class="ec-hook">${score !== null ? `Health: ${score}/100` : 'Analysis'}${orphanItems.length > 0 ? ` · ${orphanItems.reduce((s, i) => s + (i.data?.orphanCount || 0), 0)} orphan pages` : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${
        score !== null
          ? `<div class="brand-stat-boxes" style="display:flex;gap:12px;margin-bottom:12px">
        <div class="brand-stat-box">
          <div class="bsb-label">Health Score</div>
          <div class="bsb-value" style="color:${scoreColor};font-size:24px">${score}/100</div>
        </div>
        <div class="brand-stat-box">
          <div class="bsb-label">Pages</div>
          <div class="bsb-value">${healthItem.data.totalPages}</div>
        </div>
        <div class="brand-stat-box">
          <div class="bsb-label">Internal Links</div>
          <div class="bsb-value">${healthItem.data.totalInternalLinks}</div>
        </div>
        <div class="brand-stat-box">
          <div class="bsb-label">Avg/Page</div>
          <div class="bsb-value">${healthItem.data.avgLinksPerPage}</div>
        </div>
      </div>`
          : ''
      }
      <div class="insights-list">
        ${items
          .filter((i) => i !== healthItem)
          .map((i) => {
            const d = i.data || {};
            return `<div class="insight-detail-card" style="border-left: 3px solid ${SEV[i.severity]?.color || '#94a3b8'}">
            <div class="insight-header">
              <span>${SEV[i.severity]?.icon || ''} <strong>${esc(i.title)}</strong></span>
              <span class="insight-severity">${i.severity}</span>
            </div>
            <div class="insight-description">${esc(i.description)}</div>
            ${
              d.orphans?.length
                ? `<div class="insight-pages">
              ${d.orphans
                .slice(0, 3)
                .map(
                  (o) => `<div class="insight-page-row">
                <span class="ip-url">${esc(o.path)}</span>
                ${o.impressions ? `<span class="ip-stat">${o.impressions} imp</span>` : ''}
                <span class="ip-badge">${o.inlinks} inlink${o.inlinks !== 1 ? 's' : ''}</span>
              </div>`
                )
                .join('')}
            </div>`
                : ''
            }
            ${
              d.suggestions?.length
                ? `<div style="margin-top:6px;font-size:12px;color:var(--text-secondary,#64748b)">
              <strong>Suggestions:</strong>
              ${d.suggestions
                .slice(0, 2)
                .map(
                  (s) =>
                    `<div style="margin-top:2px">→ Link from <code>${esc(s.from)}</code> to <code>${esc(s.to)}</code></div>`
                )
                .join('')}
            </div>`
                : ''
            }
            <div class="insight-action">${esc(i.suggestedAction)}</div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Internal links distribute ranking signals across your site. Orphan pages are invisible to site-wide link equity. Connect them to hub content to boost crawl discovery and rankings.</span>
      </div>
      ${renderShareButtons('Link Architecture', (score !== null ? score + '/100 health' : 'analysis') + (orphanItems.length > 0 ? ' · orphans found' : ''))}
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Ownership Root-Cause Card
// ═══════════════════════════════════════════════════════════════════

/**
 * Root-cause breakdown for answer-surface ownership trendline.
 * Diagnoses which surface is declining and whether the drift is daily, weekly, or monthly.
 *
 * @param {Object|null} ownershipTrendline
 * @returns {string}
 */
export function buildOwnershipRootCauseCard(ownershipTrendline) {
  const daily = ownershipTrendline?.rollups?.daily;
  const weekly = ownershipTrendline?.rollups?.weekly;
  const monthly = ownershipTrendline?.rollups?.monthly;
  const groups = daily?.groups;

  if (!groups) {
    return `<details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🏆</span>
        <div class="ec-info">
          <span class="ec-title">Ownership Root Cause</span>
          <span class="ec-hook">Trendline is warming up</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <p class="section-desc">Daily ownership rollups are not available yet. As data accumulates, this section will identify which surface is declining and where the decline persists.</p>
      </div>
    </details>`;
  }

  const surfaces = ['geo', 'aeo', 'aio'];
  const horizonLabel = {
    daily: 'daily momentum',
    weekly: 'weekly trend',
    monthly: 'monthly baseline',
  };

  const rows = surfaces
    .map((surface) => {
      const d = groups?.[surface] || {};
      const w = weekly?.groups?.[surface] || {};
      const m = monthly?.groups?.[surface] || {};

      const horizonDeltas = [
        { key: 'daily', value: _finiteNumber(d.delta) },
        { key: 'weekly', value: _finiteNumber(w.delta) },
        { key: 'monthly', value: _finiteNumber(m.delta) },
      ];

      horizonDeltas.sort((a, b) => a.value - b.value);
      const strongestDrop = horizonDeltas[0];

      const sharePct = Math.round(_finiteNumber(d.share) * 100);
      const dailyDeltaPct = Math.round(_finiteNumber(d.delta) * 100);
      const dailyDeltaClass =
        dailyDeltaPct > 0 ? 'positive' : dailyDeltaPct < 0 ? 'negative' : 'neutral';
      const dailyDeltaLabel = dailyDeltaPct > 0 ? `+${dailyDeltaPct}%` : `${dailyDeltaPct}%`;
      const where =
        strongestDrop.value < 0
          ? `${Math.abs(Math.round(strongestDrop.value * 100))}% decline in ${horizonLabel[strongestDrop.key]}`
          : 'No persistent decline detected';

      const rawConfidence = String(
        d.confidenceHint || w.confidenceHint || m.confidenceHint || 'low'
      ).toLowerCase();
      const confidence =
        rawConfidence === 'high' || rawConfidence === 'medium' || rawConfidence === 'low'
          ? rawConfidence
          : 'low';
      const samples = Math.max(0, Math.round(_finiteNumber(d.samples)));

      return {
        surface,
        sharePct,
        dailyDeltaClass,
        dailyDeltaLabel,
        where,
        confidence,
        samples,
        severityScore: Math.min(0, strongestDrop.value),
      };
    })
    .sort((a, b) => a.severityScore - b.severityScore);

  const topDeclining = rows.filter((r) => r.severityScore < 0).slice(0, 2);
  const periodKey = daily?.periodKey || ownershipTrendline?.periods?.daily || '';

  return `<details class="explore-card" open>
    <summary class="ec-summary">
      <span class="ec-icon">🧭</span>
      <div class="ec-info">
        <span class="ec-title">Ownership Root Cause</span>
        <span class="ec-hook">Surface-level diagnosis · ${esc(periodKey)}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="insights-list">
        ${rows
          .map(
            (
              r
            ) => `<div class="insight-detail-card" style="border-left:3px solid ${r.severityScore < 0 ? 'var(--sev-high, #f97316)' : 'var(--border-color, #e2e8f0)'}">
          <div class="insight-header">
            <span><strong>${r.surface.toUpperCase()}</strong> · ${r.sharePct}% share</span>
            <span class="kpi-delta ${r.dailyDeltaClass}">${r.dailyDeltaLabel}</span>
          </div>
          <div class="insight-description">${esc(r.where)}</div>
          <div class="insight-cause" style="margin-top:6px">Samples: ${esc(String(r.samples ?? ''))} · Confidence: ${esc(r.confidence)}</div>
        </div>`
          )
          .join('')}
      </div>
      ${
        topDeclining.length > 0
          ? `<div class="ec-so-what">
            <span class="ec-sw-icon">🎯</span>
            <span>Top decline driver${topDeclining.length > 1 ? 's' : ''}: ${topDeclining.map((r) => `${r.surface.toUpperCase()} (${r.where})`).join(' · ')}. Focus remediation on these surfaces first.</span>
          </div>`
          : `<div class="ec-so-what">
            <span class="ec-sw-icon">✅</span>
            <span>No surface shows persistent decline across horizons in the current period.</span>
          </div>`
      }
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// Shared Render Helpers
// ═══════════════════════════════════════════════════════════════════

/**
 * Build share buttons (Twitter / LinkedIn) for an insight card.
 * Uses Web Intents — no JS SDK needed.
 *
 * @param {string} title — Card title (e.g. "Content Decay Alert")
 * @param {string} hook — Short summary text (e.g. "3 pages losing traffic")
 * @returns {string} HTML
 */
function renderShareButtons(title, hook) {
  const text = `${title}: ${hook}`;
  const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
  const linkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent('https://visibility.clodo.dev')}&summary=${encodeURIComponent(text)}`;
  return `<div class="insight-share-buttons" style="display:flex;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border-color, #e2e8f0)">
    <a href="${tweetUrl}" target="_blank" rel="noopener noreferrer" class="share-btn share-twitter" title="Share on Twitter" style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:500;color:#1d9bf0;background:#f0f9ff;text-decoration:none;border:1px solid #bfdbfe">𝕏 Share</a>
    <a href="${linkedInUrl}" target="_blank" rel="noopener noreferrer" class="share-btn share-linkedin" title="Share on LinkedIn" style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:500;color:#0a66c2;background:#f0f5ff;text-decoration:none;border:1px solid #93c5fd">in Share</a>
  </div>`;
}

function _finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function _encodeInsightPayload(insight) {
  try {
    return encodeURIComponent(
      JSON.stringify({
        type: insight?.type || null,
        severity: insight?.severity || null,
        title: insight?.title || null,
        agentAction: insight?.agentAction || null,
        data: insight?.data || {},
      })
    );
  } catch {
    return '';
  }
}

function renderInsightRow(insight, options = {}) {
  const sev = SEV[insight.severity] || SEV.info;
  const canUseAutoFix = Boolean(options.canUseAutoFix);
  const confHint = insight.data?.confidenceHint;
  const confBadge =
    confHint === 'low' || confHint === 'medium'
      ? `<span class="ir-confidence ir-conf-${confHint}" title="Directional — based on ${confHint}-confidence data. Treat as indicative, not definitive.">${confHint === 'low' ? '⚡ Directional' : '📊 Medium confidence'}</span>`
      : '';
  return `<div class="insight-row ${insight.severity}">
    <span class="ir-icon">${sev.icon}</span>
    <div class="ir-content">
      <span class="ir-title">${esc(insight.title)}</span>
      <span class="ir-desc">${esc(insight.description)}</span>
      ${insight.projectedImpact > 0 ? `<span class="ir-impact">+${insight.projectedImpact} projected clicks</span>` : ''}
      ${confBadge}
    </div>
    ${
      insight.agentAction && canUseAutoFix
        ? `<div class="ir-actions" style="display:flex;align-items:center;gap:8px;margin-left:8px">
        <span class="ir-agent" title="Agent can act on this">🤖</span>
        <button class="ir-fix-btn" onclick="requestInsightAutoFix('${_encodeInsightPayload(insight)}', event)" style="border:1px solid var(--border-color,#e2e8f0);background:var(--surface-elevated,#fff);color:var(--text-primary,#0f172a);padding:6px 10px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap">Generate Fix</button>
      </div>`
        : ''
    }
  </div>`;
}

// ═══════════════════════════════════════════════════════════════════
// Detector Health Panel
// ═══════════════════════════════════════════════════════════════════

/**
 * Standalone detector health panel for the Explore view.
 * Shows per-detector status (completed / failed / timed out) with duration.
 * Collapsed by default — only relevant for debugging partial pipeline failures.
 *
 * @param {{ detectors: Record<string, { count: number, error: string|null, durationMs: number }>, elapsedMs: number }} engineSummary
 * @param {{ total: number, high: number, medium: number, low: number }|null} confidenceSummary
 * @returns {string} HTML — empty string if no detectors recorded
 */
export function buildDetectorHealthPanel(engineSummary, confidenceSummary) {
  const detectors = engineSummary?.detectors || {};
  const names = Object.keys(detectors);
  if (names.length === 0) {
    return '';
  }

  const failed = names.filter((n) => detectors[n].error);
  const timedOut = names.filter((n) => detectors[n].error?.includes('timed out'));
  const slow = names.filter((n) => !detectors[n].error && detectors[n].durationMs > 2000);
  const ok = names.filter((n) => !detectors[n].error);

  const hasIssues = failed.length > 0 || slow.length > 0;
  const elapsedSec = engineSummary?.elapsedMs ? (engineSummary.elapsedMs / 1000).toFixed(1) : null;

  const hook =
    failed.length > 0
      ? `${failed.length} module${failed.length > 1 ? 's' : ''} failed · ${ok.length} completed`
      : `All ${names.length} modules completed${elapsedSec ? ` in ${elapsedSec}s` : ''}`;

  const rows = names
    .sort((a, b) => {
      // Sort: failed first, then slow, then ok
      const rankA = detectors[a].error ? 0 : detectors[a].durationMs > 2000 ? 1 : 2;
      const rankB = detectors[b].error ? 0 : detectors[b].durationMs > 2000 ? 1 : 2;
      return rankA - rankB;
    })
    .map((name) => {
      const s = detectors[name];
      const isTimedOut = s.error?.includes('timed out');
      const isFailed = Boolean(s.error);
      const isSlow = !isFailed && s.durationMs > 2000;
      const icon = isFailed ? (isTimedOut ? '⏱️' : '❌') : isSlow ? '🐢' : '✅';
      const statusText = isFailed
        ? isTimedOut
          ? `timed out (${s.durationMs}ms)`
          : `failed: ${esc(s.error)}`
        : `${s.count} insight${s.count !== 1 ? 's' : ''} · ${s.durationMs}ms`;
      return `<tr class="dh-row ${isFailed ? 'dh-fail' : isSlow ? 'dh-slow' : 'dh-ok'}">
        <td class="dh-icon">${icon}</td>
        <td class="dh-name"><code>${esc(name)}</code></td>
        <td class="dh-status">${statusText}</td>
      </tr>`;
    })
    .join('');

  const confRow =
    confidenceSummary && (confidenceSummary.low > 0 || confidenceSummary.medium > 0)
      ? `<div class="dh-confidence">
        🔍 Extraction confidence: ${confidenceSummary.high} high / ${confidenceSummary.medium} medium / ${confidenceSummary.low} low across ${confidenceSummary.total} crawled pages.
        ${confidenceSummary.low > 0 ? 'Low-confidence pages are excluded from detector scoring to prevent false positives.' : ''}
      </div>`
      : '';

  return `<details class="explore-card" id="explore-detector-health"${hasIssues ? ' open' : ''}>
    <summary class="ec-summary">
      <span class="ec-icon">${hasIssues ? '⚠️' : '🔬'}</span>
      <div class="ec-info">
        <span class="ec-title">Analysis Module Health</span>
        <span class="ec-hook">${hook}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${confRow}
      <table class="dh-table" style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px">
        <thead>
          <tr style="color:var(--text-tertiary,#94a3b8);font-size:11px;text-transform:uppercase;letter-spacing:.05em">
            <th style="width:28px;padding:4px 0"></th>
            <th style="text-align:left;padding:4px 6px">Module</th>
            <th style="text-align:left;padding:4px 6px">Status</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      ${
        timedOut.length > 0
          ? `<div class="ec-so-what" style="margin-top:10px">
        <span class="ec-sw-icon">⏱️</span>
        <span>${timedOut.length} module${timedOut.length > 1 ? 's' : ''} timed out after the 5s budget. Check that data sources are responding; consider reducing sample sizes for time-sensitive detectors.</span>
      </div>`
          : ''
      }
      ${
        failed.length > 0 && timedOut.length === 0
          ? `<div class="ec-so-what" style="margin-top:10px">
        <span class="ec-sw-icon">🔍</span>
        <span>Failed modules produce no insights for their detector type this run. The pipeline continues with all other modules. Check Worker logs for stack traces.</span>
      </div>`
          : ''
      }
    </div>
  </details>`;
}
