/**
 * Section Renderers — HTML rendering for dashboard sections.
 * KPI strip, executive summary, geo table, action plan, content audit, etc.
 * Also exports shared utility functions (escHtml, formatKPIValue, getTrendArrow).
 */

// ── Shared Utility Functions ──────────────────────────────────────────────

export function escHtml(str) {
  if (!str) {
    return '';
  }
  return str.replace(
    /[&<>"']/g,
    (m) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[m]
  );
}

export function formatKPIValue(kpi) {
  if (kpi.format === 'percent') {
    return `${kpi.value.toFixed(1)}%`;
  }
  if (kpi.format === 'number') {
    return kpi.value.toLocaleString();
  }
  if (kpi.format === 'currency') {
    return `$${kpi.value.toLocaleString()}`;
  }
  return kpi.value;
}

export function getTrendArrow(trend) {
  if (trend > 0) {
    return '↗️';
  }
  if (trend < 0) {
    return '↘️';
  }
  return '→';
}

// ── KPI Strip ─────────────────────────────────────────────────────────────

export function renderKPIStripHTML(kpiData) {
  return kpiData.kpis
    .map(
      (kpi) => `
    <div class="kpi-card">
      <div class="kpi-icon">${kpi.icon}</div>
      <div class="kpi-value">${formatKPIValue(kpi)}</div>
      <div class="kpi-label">${escHtml(kpi.label)}</div>
      <div class="kpi-trend" style="color:${kpi.trendColor}">${getTrendArrow(kpi.trend)}</div>
    </div>
  `
    )
    .join('');
}

// ── Executive Summary ─────────────────────────────────────────────────────

export function renderExecutiveSummary(computedInsights, kpiData, pageData) {
  if (!computedInsights) {
    return '';
  }

  const { verdict, findings } = computedInsights;
  if (!verdict) {
    return '';
  }

  return `
    <div class="exec-summary">
      <h2>📋 Executive Summary</h2>
      <div class="exec-verdict">${verdict}</div>
      ${
        findings?.length
          ? `
        <div class="exec-findings">
          ${findings
            .map(
              (f) => `
            <div class="exec-finding">
              <div class="exec-finding-icon">${f.icon}</div>
              <div class="exec-finding-title">${escHtml(f.title)}</div>
              <div class="exec-finding-detail">${f.detail}</div>
            </div>
          `
            )
            .join('')}
        </div>
      `
          : ''
      }
    </div>
  `;
}

// ── Action Plan ───────────────────────────────────────────────────────────

export function renderActionPlanHTML(
  recs,
  computedInsights,
  recStatusMap,
  renderComputedInsights,
  renderAIRecommendations
) {
  const insightCards = renderComputedInsights(computedInsights?.insights || [], recStatusMap);
  const aiSection = renderAIRecommendations(recs, recStatusMap);

  return `
    ${insightCards}
    ${
      aiSection
        ? `<div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 2px solid var(--border);">
      <div style="font-size: 0.85rem; color: var(--text-light); margin-bottom: 1rem; font-weight: 600;">💡 AI-Generated Recommendations</div>
      ${aiSection}
    </div>`
        : ''
    }
  `;
}

// ── Geographic Table ──────────────────────────────────────────────────────

export function renderGeoTable(geoData) {
  if (!geoData?.rows?.length) {
    return '<p>No geographic data available</p>';
  }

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
        ${geoData.rows
          .slice(0, 10)
          .map(
            (row) => `
          <tr>
            <td>${escHtml(row.country || 'Unknown')}</td>
            <td>${row.impressions?.toLocaleString() || 0}</td>
            <td>${row.clicks?.toLocaleString() || 0}</td>
            <td>${row.ctr ? (row.ctr * 100).toFixed(1) + '%' : '0.0%'}</td>
            <td>${row.position?.toFixed(1) || 'N/A'}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

// ── Content Audit Section ─────────────────────────────────────────────────

export function renderContentAuditSection(contentInsights, contentAudit) {
  if (!contentInsights?.pages?.length) {
    return '';
  }

  return `
    <div class="content-audit-section">
      <h3>🔍 Content Audit Results</h3>
      <div class="content-audit-summary">
        <p>Analyzed ${contentInsights.pages.length} pages for SEO opportunities</p>
      </div>
      <div class="content-audit-pages">
        ${contentInsights.pages
          .slice(0, 5)
          .map(
            (page) => `
          <div class="content-audit-page">
            <div class="content-audit-header" onclick="this.nextElementSibling.classList.toggle('open')">
              <span class="content-audit-url">${escHtml(page.url)}</span>
              <span class="content-audit-chevron">▼</span>
            </div>
            <div class="content-audit-details">
              ${
                page.issues
                  ?.map(
                    (issue) => `
                <div class="content-issue severity-${issue.severity}">
                  <strong>${escHtml(issue.title)}</strong>: ${escHtml(issue.description)}
                  ${issue.suggestion ? `<br><em>Suggestion: ${escHtml(issue.suggestion)}</em>` : ''}
                </div>
              `
                  )
                  .join('') || '<p>No issues found</p>'
              }
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

// ── Content CTA Banner ────────────────────────────────────────────────────

export function renderContentCTABanner() {
  return `
    <div class="content-cta">
      <h3>Want hyper-specific SEO recommendations for your actual pages?</h3>
      <p>Get detailed analysis of your content, including title optimization, meta description improvements, and content gap identification.</p>
      <button class="btn btn-primary" onclick="triggerContentCrawl()">🔍 Scan My Website Pages</button>
    </div>
  `;
}
