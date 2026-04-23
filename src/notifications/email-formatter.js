/**
 * Email notification formatter
 * Formats recommendations into professional email template
 */

/** Escape HTML special characters to prevent XSS injection */
function escapeHtml(str) {
  if (!str) {
    return '';
  }
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Format recommendations as HTML email
 * @param {import('../types/analysis.js').AIRecommendation[]} recommendations
 * @param {import('../types/analysis.js').ConsolidatedData} consolidatedData
 * @param {Object} [branding] - Branding config from customer config
 * @returns {string} HTML email body
 */
export function formatEmailNotification(recommendations, consolidatedData, branding = {}) {
  const emailHeading = branding.emailHeading || 'SEO Analytics Report';
  const accentColor = branding.primaryColor || '#667eea';
  const headerGradient =
    branding.emailHeaderGradient || 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
  const fontFamily =
    branding.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const fontImport = branding.fontCssImport ? `@import url('${branding.fontCssImport}');` : '';
  const summary = consolidatedData?.summary || {};
  const period = consolidatedData?.period || {};
  const periodStart = period.start ? new Date(period.start).toISOString().split('T')[0] : 'N/A';
  const periodEnd = period.end
    ? new Date(period.end).toISOString().split('T')[0]
    : new Date().toISOString().split('T')[0];

  // Separate recommendations by priority
  const byPriority = {
    critical: recommendations.filter((r) => r.priority === 'critical'),
    high: recommendations.filter((r) => r.priority === 'high'),
    medium: recommendations.filter((r) => r.priority === 'medium'),
    low: recommendations.filter((r) => r.priority === 'low'),
  };

  // Build performance metrics section (only if data exists)
  const hasPerformanceData = summary.avgCTR || summary.avgPosition || summary.totalClicks;
  const performanceSection = hasPerformanceData
    ? `
    <div class="section">
      <div class="section-title">📈 Current Performance</div>
      ${
        summary.topPerformingPages?.length > 0
          ? `
      <div class="metric-box">
        <div class="metric-label">Top Performing Pages</div>
        <div class="metric-value">${summary.topPerformingPages
          .slice(0, 3)
          .map((p) => escapeHtml(p))
          .join(', ')}</div>
      </div>`
          : ''
      }
      ${
        summary.totalClicks
          ? `
      <div class="metric-box">
        <div class="metric-label">Total Clicks / Impressions</div>
        <div class="metric-value">${(summary.totalClicks || 0).toLocaleString()} / ${(summary.totalImpressions || 0).toLocaleString()}</div>
      </div>`
          : ''
      }
      ${
        summary.avgCTR
          ? `
      <div class="metric-box">
        <div class="metric-label">Avg CTR</div>
        <div class="metric-value">${(summary.avgCTR * 100).toFixed(2)}%</div>
      </div>`
          : ''
      }
      ${
        summary.avgPosition
          ? `
      <div class="metric-box">
        <div class="metric-label">Avg Position</div>
        <div class="metric-value">#${summary.avgPosition.toFixed(1)}</div>
      </div>`
          : ''
      }
      ${
        summary.trafficTrend && summary.trafficTrend !== 'insufficient_data'
          ? `
      <div class="metric-box">
        <div class="metric-label">Traffic Trend</div>
        <div class="metric-value">${summary.trafficTrend === 'increasing' ? '📈 Increasing' : summary.trafficTrend === 'decreasing' ? '📉 Decreasing' : '➡️ Stable'}</div>
      </div>`
          : ''
      }
    </div>`
    : '';

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    ${fontImport}
    body { font-family: ${fontFamily}; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: ${headerGradient}; color: white; padding: 30px; border-radius: 8px; }
    .header h1 { margin: 0; font-size: 24px; }
    .header p { margin: 8px 0 0 0; font-size: 14px; opacity: 0.9; }
    .section { margin: 25px 0; }
    .section-title { font-size: 18px; font-weight: bold; color: ${accentColor}; margin-bottom: 15px; border-bottom: 2px solid ${accentColor}; padding-bottom: 10px; }
    .metric-box { background: #f5f5f5; padding: 12px; margin: 8px 0; border-left: 4px solid ${accentColor}; }
    .metric-label { font-size: 12px; color: #666; text-transform: uppercase; }
    .metric-value { font-size: 20px; font-weight: bold; color: #333; }
    .recommendation { background: #fafafa; padding: 15px; margin: 12px 0; border-radius: 6px; border-left: 4px solid ${accentColor}; }
    .recommendation.critical { border-left-color: #e74c3c; background: #fdeaea; }
    .recommendation.high { border-left-color: #f39c12; background: #fef5e7; }
    .recommendation.medium { border-left-color: #3498db; background: #eaf2f8; }
    .recommendation.low { border-left-color: #95a5a6; background: #f4f6f7; }
    .rec-title { font-weight: bold; font-size: 14px; margin-bottom: 8px; }
    .rec-type { display: inline-block; font-size: 11px; padding: 3px 8px; background: rgba(0,0,0,0.1); border-radius: 3px; margin-right: 8px; }
    .rec-priority { display: inline-block; font-size: 11px; padding: 3px 8px; background: rgba(0,0,0,0.1); border-radius: 3px; }
    .action-items { background: #ecf0f1; padding: 15px; margin: 12px 0; border-radius: 6px; }
    .action-item { padding: 8px 0; font-size: 14px; }
    .action-item:before { content: "→ "; color: ${accentColor}; font-weight: bold; }
    .footer { text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 12px; color: #999; }
    .dashboard-link { display: inline-block; margin-top: 15px; padding: 10px 24px; background: ${accentColor}; color: #fff; text-decoration: none; border-radius: 6px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>📊 ${emailHeading}</h1>
      <p>${periodStart} to ${periodEnd} · ${recommendations.length} recommendation${recommendations.length !== 1 ? 's' : ''}</p>
    </div>

    ${performanceSection}

    ${
      byPriority.critical.length > 0
        ? `
    <div class="section">
      <div class="section-title">🚨 Critical Issues (Act Immediately)</div>
      ${byPriority.critical.map((rec) => formatRecommendationBlock(rec)).join('')}
    </div>
    `
        : ''
    }

    ${
      byPriority.high.length > 0
        ? `
    <div class="section">
      <div class="section-title">⚠️ High Priority (This Week)</div>
      ${byPriority.high.map((rec) => formatRecommendationBlock(rec)).join('')}
    </div>
    `
        : ''
    }

    ${
      byPriority.medium.length > 0
        ? `
    <div class="section">
      <div class="section-title">💡 Medium Priority</div>
      ${byPriority.medium.map((rec) => formatRecommendationBlock(rec)).join('')}
    </div>
    `
        : ''
    }

    ${
      byPriority.low.length > 0
        ? `
    <div class="section">
      <div class="section-title">📋 Low Priority</div>
      ${byPriority.low.map((rec) => formatRecommendationBlock(rec)).join('')}
    </div>
    `
        : ''
    }

    <div class="section">
      <div class="section-title">🎯 Quick Wins</div>
      <div class="action-items">
        ${
          recommendations
            .filter((r) => r.priority === 'high' || r.priority === 'critical')
            .slice(0, 5)
            .map((r) => {
              const action = getFirstAction(r);
              return `<div class="action-item">${action}</div>`;
            })
            .join('') || '<div class="action-item">Review the full dashboard for details</div>'
        }
      </div>
    </div>

    <div class="footer">
      <p>Generated at ${new Date().toISOString().split('T')[0]}</p>
      <p>View the full interactive dashboard for details, action buttons, and lifecycle tracking.</p>
    </div>
  </div>
</body>
</html>
  `;

  return html.trim();
}

/**
 * Get the first actionable step from a recommendation (handles both v1 and v2 formats)
 */
function getFirstAction(rec) {
  // v2 format: steps array
  if (rec.steps?.length > 0) {
    return escapeHtml(rec.steps[0]);
  }
  // v1 format: nested recommendations array
  if (rec.recommendations?.length > 0) {
    return escapeHtml(rec.recommendations[0]?.action || rec.recommendations[0]);
  }
  // Fallback
  return escapeHtml(rec.description || rec.title || 'Review recommendation');
}

/**
 * Format a single recommendation block (handles both v1 and v2 formats)
 */
function formatRecommendationBlock(recommendation) {
  const typeLabel = escapeHtml(recommendation.category || recommendation.type || 'seo');
  const priorityLabel = escapeHtml((recommendation.priority || 'medium').toUpperCase());
  const titleText = escapeHtml(recommendation.title || 'Recommendation');
  const descText = escapeHtml(recommendation.description || '');
  const primaryPageText = escapeHtml(recommendation.primaryPage || '');
  const expectedOutcomeText = escapeHtml(recommendation.expectedOutcome || '');

  // Get action steps — v2 uses steps[], v1 uses recommendations[]
  const steps =
    recommendation.steps || (recommendation.recommendations || []).map((a) => a.action || a);

  return `
    <div class="recommendation ${escapeHtml(recommendation.priority || 'medium')}">
      <div class="rec-title">${titleText}</div>
      <div>
        <span class="rec-type">${typeLabel}</span>
        <span class="rec-priority">${priorityLabel}</span>
        ${primaryPageText ? `<span class="rec-type" style="margin-left:4px">📄 ${primaryPageText}</span>` : ''}
      </div>
      <p style="margin: 10px 0; font-size: 13px;">${descText}</p>
      ${
        steps.length > 0
          ? `
        <div style="font-size: 12px; color: #555;">
          <strong>Steps:</strong>
          <ul style="margin: 5px 0; padding-left: 20px;">
            ${steps
              .slice(0, 3)
              .map(
                (s) => `
              <li>${escapeHtml(typeof s === 'string' ? s : s.action || JSON.stringify(s))}</li>
            `
              )
              .join('')}
          </ul>
        </div>
      `
          : ''
      }
      ${
        expectedOutcomeText
          ? `
        <div style="font-size: 12px; color: #667eea; margin-top: 8px;">
          <strong>Expected Impact:</strong> ${expectedOutcomeText}
        </div>
      `
          : ''
      }
    </div>
  `;
}

/**
 * Generate plain text version for email fallback
 */
export function formatEmailNotificationPlainText(recommendations, consolidatedData, branding = {}) {
  const emailHeading = (branding.emailHeading || 'SEO Analytics Report').toUpperCase();
  const summary = consolidatedData?.summary || {};
  const period = consolidatedData?.period || {};
  const periodStart = period.start ? new Date(period.start).toISOString().split('T')[0] : 'N/A';
  const periodEnd = period.end
    ? new Date(period.end).toISOString().split('T')[0]
    : new Date().toISOString().split('T')[0];

  let text = `
${emailHeading}
${periodStart} to ${periodEnd}
`;

  if (summary.avgCTR || summary.avgPosition || summary.totalClicks) {
    text += `
CURRENT PERFORMANCE
-------------------`;
    if (summary.topPerformingPages?.length > 0) {
      text += `\nTop Performing Pages: ${summary.topPerformingPages.slice(0, 3).join(', ')}`;
    }
    if (summary.totalClicks) {
      text += `\nTotal Clicks: ${(summary.totalClicks || 0).toLocaleString()}`;
    }
    if (summary.avgCTR) {
      text += `\nAverage CTR: ${(summary.avgCTR * 100).toFixed(2)}%`;
    }
    if (summary.avgPosition) {
      text += `\nAverage Position: #${summary.avgPosition.toFixed(1)}`;
    }
    if (summary.trafficTrend && summary.trafficTrend !== 'insufficient_data') {
      text += `\nTraffic Trend: ${summary.trafficTrend}`;
    }
    text += '\n';
  }

  const critical = recommendations.filter((r) => r.priority === 'critical');
  if (critical.length > 0) {
    text += `\nCRITICAL ISSUES (ACT IMMEDIATELY)\n`;
    critical.forEach((r) => {
      text += `\n• ${r.title}\n  ${r.description}\n`;
    });
  }

  const high = recommendations.filter((r) => r.priority === 'high');
  if (high.length > 0) {
    text += `\nHIGH PRIORITY\n`;
    high.forEach((r) => {
      text += `\n• ${r.title}\n  ${r.description}\n`;
    });
  }

  const medium = recommendations.filter((r) => r.priority === 'medium');
  if (medium.length > 0) {
    text += `\nMEDIUM PRIORITY\n`;
    medium.forEach((r) => {
      text += `\n• ${r.title}\n  ${r.description}\n`;
    });
  }

  text += `\n---\nGenerated: ${new Date().toISOString().split('T')[0]}\n`;
  text += `View the full interactive dashboard for details.\n`;

  return text;
}

export default {
  formatEmailNotification,
  formatEmailNotificationPlainText,
};
