/**
 * Dashboard Renderer — Modular HTML dashboard with separate CSS/JS files
 *
 * Generates HTML using template.html with placeholders, serves CSS and JS separately.
 * Uses Chart.js CDN for interactive charts with fallback SVG for non-JS environments.
 * Fetches data from /api/analytics/overview API endpoint.
 */

import {
  renderScatterPlot,
  renderSparklines,
  renderGeoHeatmap,
  renderPageHealthCards,
  renderImpactTimeline,
  renderDonutChart,
  renderBarChart,
  renderKPIStrip
} from './svg-charts.mjs';

import {
  formatScatterPlotData,
  formatSparklineData,
  formatGeoHeatmapData,
  formatPageHealthCards,
  formatImpactTimeline,
  formatKPICards,
  formatDistributionData
} from './data-formatter.mjs';

import { mergeContentWithPerformance } from '../extractors/content-analyzer.mjs';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Render the full analytics dashboard HTML page.
 * Uses template.html with placeholders and serves CSS/JS separately.
 *
 * @param {object} analyticsData - Combined analytics data containing:
 *   - consolidatedData: from consolidator
 *   - opportunities: from opportunity-scorer
 *   - trends: from trend-detector
 *   - clusters: from keyword-clusters
 *   - aiResult: from recommendation-engine-v2 (with dedup)
 *   - recommendationBatches: prior batches from KV_HISTORY
 * @returns {string} Complete HTML page
 */
export function renderDashboard(analyticsData = {}) {
  const data = analyticsData || {};
  const {
    consolidatedData = {},
    opportunities = null,
    trends = null,
    clusters = null,
    aiResult = null,
    recommendationBatches = [],
    contentAudit = null
  } = data;

  // Prepare chart data
  const scatterData = formatScatterPlotData(opportunities, trends);
  const sparklineData = formatSparklineData(trends, consolidatedData);
  const geoData = formatGeoHeatmapData(consolidatedData);
  const pageData = formatPageHealthCards(opportunities, trends, clusters, consolidatedData);
  const timelineData = formatImpactTimeline(recommendationBatches);
  const kpiData = formatKPICards(consolidatedData, opportunities, trends, aiResult);
  const recs = aiResult?.recommendations || [];
  const distData = formatDistributionData(recs);

  // Compute data-driven insights (always available, no AI dependency)
  const computedInsights = computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData);

  // Combine AI recommendations and computed insights for distribution charts
  const allInsights = [
    ...recs,
    ...(computedInsights?.insights || []).map(insight => ({
      id: insight.id,
      category: 'data_driven', // Map computed insights to a category
      priority: insight.severity === 'critical' ? 'high' : insight.severity === 'high' ? 'high' : 'medium'
    }))
  ];
  const updatedDistData = formatDistributionData(allInsights);

  // Build a lookup of recommendation statuses from batches
  const recStatusMap = new Map();
  for (const batch of recommendationBatches) {
    for (const rec of (batch.recommendations || [])) {
      if (rec.id) {
        recStatusMap.set(rec.id, rec);
      }
    }
  }

  // Add computed insights to status map (they start as 'generated')
  for (const insight of (computedInsights?.insights || [])) {
    if (insight.id && !recStatusMap.has(insight.id)) {
      recStatusMap.set(insight.id, {
        id: insight.id,
        status: 'generated',
        title: insight.title,
        source: 'computed-insight'
      });
    }
  }

  // Generate SVG fallbacks (server-side rendering)
  const svgKPIs = renderKPIStrip(kpiData.kpis, { width: 900 });
  const svgScatter = renderScatterPlot(scatterData, { width: 700, height: 450, title: 'Keyword Opportunity Map' });
  const svgSparklines = renderSparklines(sparklineData, { width: 600 });
  const svgGeo = renderGeoHeatmap(geoData, { width: 600 });
  const svgPages = renderPageHealthCards(pageData, { width: 700 });
  const svgTimeline = renderImpactTimeline(timelineData, { width: 600 });
  const svgCategories = renderDonutChart(updatedDistData.categories, { width: 240, title: 'By Category' });
  const svgPriorities = renderDonutChart(updatedDistData.priorities, { width: 240, title: 'By Priority' });

  // Merge content audit with performance data for hyper-specific recommendations
  let contentInsights = null;
  if (contentAudit?.pages?.length) {
    try {
      contentInsights = mergeContentWithPerformance(contentAudit, consolidatedData);
    } catch { /* content analyzer merge failed */ }
  }

  // Serialize chart data for client-side Chart.js interactivity
  const chartDataJSON = JSON.stringify({
    scatter: scatterData,
    sparklines: sparklineData,
    geo: geoData,
    pages: pageData,
    timeline: timelineData,
    kpis: kpiData,
    distribution: updatedDistData,
    contentInsights: contentInsights
  });

  // Read template file
  const templatePath = join(__dirname, 'dashboard', 'template.html');
  let html = readFileSync(templatePath, 'utf8');

  // Replace placeholders with actual content
  const replacements = {
    timestamp: consolidatedData?.metadata?.extractedAt ? new Date(consolidatedData.metadata.extractedAt).toLocaleString() : 'No data yet',
    kpi_strip: renderKPIStripHTML(kpiData),
    executive_summary: renderExecutiveSummary(computedInsights, kpiData, pageData),
    action_plan: renderActionPlanHTML(recs, computedInsights, recStatusMap),
    scatter_svg: svgScatter,
    categories_svg: svgCategories,
    priorities_svg: svgPriorities,
    timeline_svg: svgTimeline,
    geo_svg: svgGeo,
    geo_table: renderGeoTable(geoData),
    page_health: svgPages,
    sparklines_svg: svgSparklines,
    chart_data_json: chartDataJSON,
    data_range: consolidatedData?.metadata?.dateRange || 'Unknown',
    audit_time: contentAudit?.metadata?.scannedAt ? new Date(contentAudit.metadata.scannedAt).toLocaleString() : 'Not audited'
  };

  // Apply replacements
  for (const [placeholder, content] of Object.entries(replacements)) {
    html = html.replace(new RegExp(`{{${placeholder}}}`, 'g'), content);
  }

  return html;
}

// ── Helper functions for template rendering ────────────────────────────────

function renderKPIStripHTML(kpiData) {
  return kpiData.kpis.map(kpi => `
    <div class="kpi-card">
      <div class="kpi-icon">${kpi.icon}</div>
      <div class="kpi-value">${formatKPIValue(kpi)}</div>
      <div class="kpi-label">${escHtml(kpi.label)}</div>
      <div class="kpi-trend" style="color:${kpi.trendColor}">${getTrendArrow(kpi.trend)}</div>
    </div>
  `).join('');
}

function renderActionPlanHTML(recs, computedInsights, recStatusMap) {
  const insightCards = renderComputedInsights(computedInsights?.insights || [], recStatusMap);
  const aiSection = renderAIRecommendations(recs, recStatusMap);

  return `
    ${insightCards}
    ${aiSection ? `<div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 2px solid var(--border);">
      <div style="font-size: 0.85rem; color: var(--text-light); margin-bottom: 1rem; font-weight: 600;">💡 AI-Generated Recommendations</div>
      ${aiSection}
    </div>` : ''}
  `;
}

function renderGeoTable(geoData) {
  if (!geoData?.rows?.length) return '<p>No geographic data available</p>';

  return `
    <table class="geo-table">
      <thead>
        <tr>
          <th>Country</th>
          <th>Impressions</th>
          <th>Clicks</th>
          <th>CTR</th>
          <th>Position</th>
        </tr>
      </thead>
      <tbody>
        ${geoData.rows.slice(0, 10).map(row => `
          <tr>
            <td>${escHtml(row.country || 'Unknown')}</td>
            <td>${row.impressions?.toLocaleString() || 0}</td>
            <td>${row.clicks?.toLocaleString() || 0}</td>
            <td>${row.ctr ? (row.ctr * 100).toFixed(1) + '%' : '0.0%'}</td>
            <td>${row.position?.toFixed(1) || 'N/A'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

// ── Utility functions ─────────────────────────────────────────────────────

function formatKPIValue(kpi) {
  if (kpi.format === 'percent') return `${kpi.value.toFixed(1)}%`;
  if (kpi.format === 'number') return kpi.value.toLocaleString();
  if (kpi.format === 'currency') return `$${kpi.value.toLocaleString()}`;
  return kpi.value;
}

function getTrendArrow(trend) {
  if (trend > 0) return '↗️';
  if (trend < 0) return '↘️';
  return '→';
}

function escHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

function renderExecutiveSummary(computedInsights, kpiData, pageData) {
  if (!computedInsights) return '';

  const { verdict, findings } = computedInsights;
  if (!verdict) return '';

  return `
    <div class="exec-summary">
      <h2>📋 Executive Summary</h2>
      <div class="exec-verdict">${verdict}</div>
      ${findings?.length ? `
        <div class="exec-findings">
          ${findings.map(f => `
            <div class="exec-finding">
              <div class="exec-finding-icon">${f.icon}</div>
              <div class="exec-finding-title">${escHtml(f.title)}</div>
              <div class="exec-finding-detail">${f.detail}</div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}
/**
 * Compute data-driven insights directly from the analytics data.
 * These are always available when data exists — no AI dependency.
 */
function computeDataDrivenInsights(scatterData, pageData, sparklineData, geoData, kpiData, consolidatedData) {
  const insights = [];
  const findings = [];
  const kpis = kpiData?.kpis || [];

  const totalClicks = kpis.find(k => k.label === 'Total Clicks')?.value || 0;
  const totalImpressions = kpis.find(k => k.label === 'Total Impressions')?.value || 0;
  const avgPosition = kpis.find(k => k.label === 'Avg Position')?.value || 0;
  const avgCTR = kpis.find(k => k.label === 'Avg CTR')?.value || 0;
  const potentialClicks = kpis.find(k => k.label === 'Potential Clicks')?.value || 0;

  const pages = pageData?.pages || [];
  const points = scatterData?.points || [];

  if (!totalImpressions && !points.length) {
    return { verdict: null, findings: [], insights: [] };
  }

  // ── Build Executive Summary Verdict ──────────────────────────────────

  let verdictParts = [];

  // CTR Crisis Detection
  if (totalImpressions > 50 && totalClicks === 0) {
    verdictParts.push(
      `Your site received <span class="metric-highlight">${totalImpressions.toLocaleString()} impressions</span> but <span class="metric-highlight">zero clicks</span>. ` +
      `This means Google is showing your pages in search results, but <strong>nobody is clicking through</strong>. ` +
      `The most likely causes are: uncompelling page titles, missing or weak meta descriptions, or content that doesn't match search intent.`
    );
  } else if (totalImpressions > 0 && avgCTR < 1) {
    verdictParts.push(
      `Your site has a <span class="metric-highlight">${avgCTR.toFixed(1)}% CTR</span> across ${totalImpressions.toLocaleString()} impressions. ` +
      `This is significantly below the typical 2-5% for informational content. <strong>Your titles and meta descriptions need work.</strong>`
    );
  }

  // Position analysis
  if (avgPosition > 0 && avgPosition < 50) {
    const positionTrend = kpis.find(k => k.label === 'Avg Position');
    if (positionTrend?.trend === 'improving') {
      verdictParts.push(
        `Your average position is <span class="metric-positive">${avgPosition.toFixed(1)}</span> and improving — ` +
        `Google is beginning to trust your content. But <strong>visibility without clicks means wasted potential</strong>.`
      );
    }
  }

  // Page-1 keywords with no clicks
  const page1NoClicks = points.filter(p => p.y <= 10 && p.x >= 5);
  if (page1NoClicks.length > 0) {
    verdictParts.push(
      `You have <strong>${page1NoClicks.length} keywords on page 1</strong> of Google that are generating <strong>zero clicks</strong>. ` +
      `These are your biggest immediate opportunities — small title/description changes could start driving traffic right away.`
    );
  }

  // Potential clicks
  if (potentialClicks > 10) {
    verdictParts.push(
      `Based on your current positions and impressions, there are an estimated <span class="metric-positive">${potentialClicks} potential clicks per month</span> being left on the table.`
    );
  }

  const verdict = verdictParts.join('<br><br>');

  // ── Build Findings (summary cards) ──────────────────────────────────

  // Finding: CTR
  if (totalImpressions > 0) {
    if (totalClicks === 0) {
      findings.push({
        icon: '🚨',
        title: 'Zero Click-Through Rate',
        detail: `<strong>${totalImpressions}</strong> impressions → <strong>0</strong> clicks. Your search snippets (titles + descriptions) aren't persuading users to click.`
      });
    } else {
      findings.push({
        icon: '🎯',
        title: `${avgCTR.toFixed(1)}% Click-Through Rate`,
        detail: `${totalClicks} clicks from ${totalImpressions} impressions. ${avgCTR < 2 ? 'Below average — room for improvement.' : 'Decent, but look for optimization opportunities.'}`
      });
    }
  }

  // Finding: Page-1 presence
  if (page1NoClicks.length > 0) {
    const topQueries = page1NoClicks
      .sort((a, b) => b.x - a.x)
      .slice(0, 3)
      .map(p => `"${p.query}"`)
      .join(', ');
    findings.push({
      icon: '🔑',
      title: `${page1NoClicks.length} Page-1 Keywords`,
      detail: `Keywords ranking in positions 1-10 with no clicks. Top: ${topQueries}. <strong>Fix titles/descriptions for these first.</strong>`
    });
  }

  // Finding: Pages needing attention
  const criticalPages = pages.filter(p => p.health?.level === 'critical');
  const warningPages = pages.filter(p => p.health?.level === 'warning');
  if (criticalPages.length > 0 || warningPages.length > 0) {
    findings.push({
      icon: '📄',
      title: `${criticalPages.length} Critical Pages`,
      detail: `${criticalPages.length} pages in critical state, ${warningPages.length} need attention. Focus on pages with the most impressions first.`
    });
  }

  // Finding: Geographic concentration
  const geoRows = geoData?.rows || [];
  if (geoRows.length > 0) {
    const topCountry = geoRows[0];
    const topPct = totalImpressions > 0 ? ((topCountry.impressions / totalImpressions) * 100).toFixed(0) : 0;
    findings.push({
      icon: '🌍',
      title: `${geoRows.length} Countries Reached`,
      detail: `${topPct}% of impressions from ${topCountry.country?.toUpperCase()}. ${topCountry.clicks === 0 ? '<strong>Zero clicks from any country</strong> — this is a global snippet problem, not geo-specific.' : ''}`
    });
  }

  // ── Build Actionable Insights ──────────────────────────────────────

  // Insight 1: CTR Crisis (if applicable)
  if (totalImpressions >= 50 && totalClicks === 0) {
    insights.push({
      id: 'insight-ctr-crisis',
      severity: 'critical',
      title: 'Fix Your Search Snippets — You\'re Invisible Despite Ranking',
      why: `Google is showing your pages ${totalImpressions} times but nobody clicks. Your page titles and meta descriptions aren't compelling enough to earn clicks. This is the #1 thing holding your site back right now.`,
      actions: [
        'Audit every page title — make them specific, benefit-oriented, and include your target keyword naturally',
        'Write unique meta descriptions (150-160 chars) for every page that include a clear value proposition and call-to-action',
        'Add structured data (FAQ schema, How-to schema) to earn rich snippets that stand out in search results',
        'Study the top-ranking competitors for your keywords — what do their titles and descriptions say that yours don\'t?',
        'Consider adding the current year, numbers, or power words ("Complete Guide", "Step-by-Step") to titles'
      ],
      evidence: `${totalImpressions} impressions, 0 clicks, 0.0% CTR across all pages and all countries`
    });
  }

  // Insight 2: Page-1 keyword opportunities
  if (page1NoClicks.length > 0) {
    const topOps = page1NoClicks.sort((a, b) => b.x - a.x).slice(0, 5);
    const keywordList = topOps.map(p => `"${p.query}" (pos ${p.y.toFixed(1)}, ${p.x} imp)`);

    insights.push({
      id: 'insight-page1-keywords',
      severity: 'high',
      title: 'Optimize Titles for Your Page-1 Keywords',
      why: `You have ${page1NoClicks.length} keywords ranking on page 1 with zero clicks. These are your fastest path to traffic — they already rank well, they just need better search snippets.`,
      actions: [
        ...keywordList.map(kw => `Rewrite title/description for: ${kw}`),
        'For each keyword, search Google yourself and compare your snippet against competitors — what makes theirs more clickable?'
      ],
      evidence: `${page1NoClicks.length} page-1 keywords generating ${page1NoClicks.reduce((s, p) => s + p.x, 0)} impressions with 0 clicks`
    });
  }

  // Insight 3: Critical pages
  if (criticalPages.length > 0) {
    const pageActions = criticalPages.slice(0, 3).map(p => {
      const url = p.page.replace(/^https?:\/\/[^/]+/, '');
      const reason = p.metrics.clicks === 0 && p.metrics.impressions > 0
        ? `${p.metrics.impressions} impressions, 0 clicks — rewrite title and meta description`
        : `Position ${p.metrics.position?.toFixed(1)} — improve content depth and internal linking`;
      return `${url}: ${reason}`;
    });

    insights.push({
      id: 'insight-critical-pages',
      severity: 'high',
      title: `${criticalPages.length} Pages Need Urgent Attention`,
      why: `These pages are underperforming significantly — declining positions, zero CTR, or both. Without action, they'll continue to lose visibility.`,
      actions: pageActions,
      evidence: `${criticalPages.length} pages flagged as critical based on position trends, CTR, and impression volume`
    });
  }

  // Insight 4: Content-intent mismatch (high position, high impressions, 0 clicks)
  const harvestOpps = points.filter(p => p.quadrant === 'HARVEST' || (p.y <= 3 && p.x >= 10));
  if (harvestOpps.length > 0) {
    insights.push({
      id: 'insight-intent-mismatch',
      severity: 'medium',
      title: 'Top-3 Rankings Not Converting to Clicks',
      why: `You have ${harvestOpps.length} keywords in the top 3 positions that aren't generating clicks. This usually means the search result snippet doesn't match what the searcher is looking for, or competitors have richer snippets (FAQ dropdowns, star ratings, etc).`,
      actions: [
        'Search for these keywords in Google and screenshot your result vs competitors',
        'Add FAQ schema markup to pages ranking for question-based queries',
        'Ensure your page titles exactly match the search intent — informational queries need "What is..." or "How to..." phrasing',
        'Check if Google is showing a featured snippet above your result — if so, format your content to win it'
      ],
      evidence: `${harvestOpps.length} top-3 keywords: ${harvestOpps.slice(0, 3).map(p => `"${p.query}"`).join(', ')}`
    });
  }

  // Insight 5: Striking distance keywords
  const strikingDistance = points.filter(p => p.y > 10 && p.y <= 20 && p.x >= 5);
  if (strikingDistance.length > 0) {
    insights.push({
      id: 'insight-striking-distance',
      severity: 'medium',
      title: `${strikingDistance.length} Keywords in Striking Distance (Positions 11-20)`,
      why: `These keywords are just off page 1. Pushing them onto page 1 could dramatically increase visibility and clicks, since page 1 results get ~90% of all clicks.`,
      actions: [
        'Add more comprehensive, in-depth content to the pages ranking for these keywords',
        'Build internal links from your stronger pages pointing to these pages using the target keyword as anchor text',
        'Update the content with fresh data, examples, or case studies to signal relevance to Google',
        ...strikingDistance.slice(0, 3).map(p => `Target: "${p.query}" (currently position ${p.y.toFixed(1)}, ${p.x} impressions)`)
      ],
      evidence: `${strikingDistance.length} keywords on page 2, total ${strikingDistance.reduce((s, p) => s + p.x, 0)} impressions`
    });
  }

  // Insight 6: Declining keywords
  const decliningKeywords = (sparklineData?.sparklines || []).filter(s => s.direction === 'declining' || s.direction === 'slightly_declining');
  if (decliningKeywords.length >= 3) {
    insights.push({
      id: 'insight-declining-keywords',
      severity: 'medium',
      title: `${decliningKeywords.length} Keywords Are Losing Position`,
      why: `${decliningKeywords.length} keywords show a declining position trend. If this continues, you'll lose impressions and any chance of earning clicks from these terms.`,
      actions: [
        'Refresh the content for pages ranking for declining keywords — add new sections, update statistics, improve examples',
        'Check if competitors have published newer, better content for these topics',
        'Strengthen internal linking to pages with declining keywords',
        ...decliningKeywords.slice(0, 3).map(s => `Declining: "${s.query}" — currently position ${s.currentPosition?.toFixed(1)}`)
      ],
      evidence: `${decliningKeywords.length} of ${sparklineData?.sparklines?.length || 0} tracked keywords showing negative position trends`
    });
  }

  return { verdict, findings, insights };
}

function renderComputedInsights(insights, recStatusMap) {
  if (!insights?.length) return '';

  return insights.map(insight => {
    const status = recStatusMap.get(insight.id);
    const statusClass = status?.status ? `rec-status-${status.status}` : 'rec-status-generated';
    const statusLabel = status?.status === 'completed' ? '✅ Completed' :
                       status?.status === 'acted' ? '🔧 In Progress' :
                       status?.status === 'dismissed' ? '⏭ Dismissed' : '🆕 New';

    return `
      <div class="insight-card severity-${insight.severity}" data-rec-status="${status?.status || 'generated'}">
        <div class="insight-header">
          <div class="insight-title">${escHtml(insight.title)}</div>
          <div class="rec-status-badge ${statusClass}">${statusLabel}</div>
        </div>
        <div class="insight-evidence">${insight.evidence}</div>
        <div class="insight-actions">
          ${insight.actions?.slice(0, 3).map(action => `<div class="action-step">• ${escHtml(action)}</div>`).join('') || ''}
        </div>
        <div class="rec-lifecycle-bar">
          ${status?.status === 'generated' ? `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${insight.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insight.id}', this)">⏭ Dismiss</button>
          ` : status?.status === 'acted' ? `
            <button class="rec-btn rec-btn-progress" onclick="recAddNote('${insight.id}', this)">📝 Add Note</button>
            <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${insight.id}', this)">✅ Mark Complete</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${insight.id}', this)">⏭ Dismiss</button>
          ` : status?.status === 'completed' ? `
            <span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact will be measured at 7, 14, and 28 days</span>
          ` : status?.status === 'dismissed' ? `
            <span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ${escHtml(status.reason || 'not specified')}</span>
          ` : ''}
        </div>
        ${status?.progressNotes?.length ? `
          <div class="rec-progress-notes">
            <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
            ${status.progressNotes.map(note => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${new Date(note.timestamp).toLocaleDateString()}</span>
                <span>${escHtml(note.note)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function renderAIRecommendations(recommendations, recStatusMap) {
  if (!recommendations?.length) return '';

  return recommendations.map(rec => {
    const status = recStatusMap.get(rec.id);
    const statusClass = status?.status ? `rec-status-${status.status}` : 'rec-status-generated';
    const statusLabel = status?.status === 'completed' ? '✅ Completed' :
                       status?.status === 'acted' ? '🔧 In Progress' :
                       status?.status === 'dismissed' ? '⏭ Dismissed' : '🆕 New';

    return `
      <div class="insight-card severity-${rec.priority === 'high' ? 'high' : rec.priority === 'medium' ? 'medium' : 'low'}" data-rec-status="${status?.status || 'generated'}">
        <div class="insight-header">
          <div class="insight-title">${escHtml(rec.title || rec.recommendation)}</div>
          <div class="rec-status-badge ${statusClass}">${statusLabel}</div>
        </div>
        <div class="insight-evidence">${escHtml(rec.rationale || rec.explanation || 'AI-generated recommendation')}</div>
        <div class="insight-actions">
          ${rec.implementation_steps?.slice(0, 3).map(step => `<div class="action-step">• ${escHtml(step)}</div>`).join('') || ''}
        </div>
        <div class="rec-lifecycle-bar">
          ${status?.status === 'generated' ? `
            <button class="rec-btn rec-btn-start" onclick="recAction('start', '${rec.id}', this)">🚀 Start Working</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          ` : status?.status === 'acted' ? `
            <button class="rec-btn rec-btn-progress" onclick="recAddNote('${rec.id}', this)">📝 Add Note</button>
            <button class="rec-btn rec-btn-complete" onclick="recAction('complete', '${rec.id}', this)">✅ Mark Complete</button>
            <button class="rec-btn rec-btn-dismiss" onclick="recAction('dismiss', '${rec.id}', this)">⏭ Dismiss</button>
          ` : status?.status === 'completed' ? `
            <span style="font-size: 0.8rem; color: var(--text-light);">🎯 Impact will be measured at 7, 14, and 28 days</span>
          ` : status?.status === 'dismissed' ? `
            <span style="font-size: 0.8rem; color: var(--text-light);">Dismissed: ${escHtml(status.reason || 'not specified')}</span>
          ` : ''}
        </div>
        ${status?.progressNotes?.length ? `
          <div class="rec-progress-notes">
            <div style="font-size: 0.75rem; font-weight: 600; color: var(--text-light); margin-bottom: 0.3rem;">📝 Progress Notes</div>
            ${status.progressNotes.map(note => `
              <div class="rec-progress-note">
                <span class="rec-note-time">${new Date(note.timestamp).toLocaleDateString()}</span>
                <span>${escHtml(note.note)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function renderContentAuditSection(contentInsights, contentAudit) {
  if (!contentInsights?.pages?.length) return '';

  return `
    <div class="content-audit-section">
      <h3>🔍 Content Audit Results</h3>
      <div class="content-audit-summary">
        <p>Analyzed ${contentInsights.pages.length} pages for SEO opportunities</p>
      </div>
      <div class="content-audit-pages">
        ${contentInsights.pages.slice(0, 5).map(page => `
          <div class="content-audit-page">
            <div class="content-audit-header" onclick="this.nextElementSibling.classList.toggle('open')">
              <span class="content-audit-url">${escHtml(page.url)}</span>
              <span class="content-audit-chevron">▼</span>
            </div>
            <div class="content-audit-details">
              ${page.issues?.map(issue => `
                <div class="content-issue severity-${issue.severity}">
                  <strong>${escHtml(issue.title)}</strong>: ${escHtml(issue.description)}
                  ${issue.suggestion ? `<br><em>Suggestion: ${escHtml(issue.suggestion)}</em>` : ''}
                </div>
              `).join('') || '<p>No issues found</p>'}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function renderContentCTABanner() {
  return `
    <div class="content-cta">
      <h3>Want hyper-specific SEO recommendations for your actual pages?</h3>
      <p>Get detailed analysis of your content, including title optimization, meta description improvements, and content gap identification.</p>
      <button class="btn btn-primary" onclick="triggerContentCrawl()">🔍 Scan My Website Pages</button>
    </div>
  `;
}
