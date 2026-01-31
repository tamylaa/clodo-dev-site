/**
 * Email notification formatter
 * Formats recommendations into professional email template
 */

/**
 * Format recommendations as HTML email
 * @param {import('../types/analysis.js').AIRecommendation[]} recommendations
 * @param {import('../types/analysis.js').ConsolidatedData} consolidatedData
 * @returns {string} HTML email body
 */
export function formatEmailNotification(recommendations, consolidatedData) {
  const { summary, period } = consolidatedData;
  
  // Separate recommendations by priority
  const byPriority = {
    critical: recommendations.filter(r => r.priority === 'critical'),
    high: recommendations.filter(r => r.priority === 'high'),
    medium: recommendations.filter(r => r.priority === 'medium'),
    low: recommendations.filter(r => r.priority === 'low')
  };

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 8px; }
    .header h1 { margin: 0; font-size: 24px; }
    .header p { margin: 8px 0 0 0; font-size: 14px; opacity: 0.9; }
    .section { margin: 25px 0; }
    .section-title { font-size: 18px; font-weight: bold; color: #667eea; margin-bottom: 15px; border-bottom: 2px solid #667eea; padding-bottom: 10px; }
    .metric-box { background: #f5f5f5; padding: 12px; margin: 8px 0; border-left: 4px solid #667eea; }
    .metric-label { font-size: 12px; color: #666; text-transform: uppercase; }
    .metric-value { font-size: 20px; font-weight: bold; color: #333; }
    .recommendation { background: #fafafa; padding: 15px; margin: 12px 0; border-radius: 6px; border-left: 4px solid #667eea; }
    .recommendation.critical { border-left-color: #e74c3c; background: #fdeaea; }
    .recommendation.high { border-left-color: #f39c12; background: #fef5e7; }
    .recommendation.medium { border-left-color: #3498db; background: #eaf2f8; }
    .recommendation.low { border-left-color: #95a5a6; background: #f4f6f7; }
    .rec-title { font-weight: bold; font-size: 14px; margin-bottom: 8px; }
    .rec-type { display: inline-block; font-size: 11px; padding: 3px 8px; background: rgba(0,0,0,0.1); border-radius: 3px; margin-right: 8px; }
    .rec-priority { display: inline-block; font-size: 11px; padding: 3px 8px; background: rgba(0,0,0,0.1); border-radius: 3px; }
    .action-items { background: #ecf0f1; padding: 15px; margin: 12px 0; border-radius: 6px; }
    .action-item { padding: 8px 0; font-size: 14px; }
    .action-item:before { content: "→ "; color: #667eea; font-weight: bold; }
    .footer { text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 12px; color: #999; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>📊 Weekly SEO & Analytics Recommendations</h1>
      <p>Week of ${period.start} to ${period.end}</p>
    </div>

    <div class="section">
      <div class="section-title">📈 Current Performance</div>
      <div class="metric-box">
        <div class="metric-label">Top Performing Pages</div>
        <div class="metric-value">${summary.topPerformingPages.slice(0, 3).join(', ')}</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Avg CTR</div>
        <div class="metric-value">${(summary.avgCTR * 100).toFixed(2)}%</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Avg Position</div>
        <div class="metric-value">#${summary.avgPosition.toFixed(1)}</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Traffic Trend</div>
        <div class="metric-value">${summary.trafficTrend === 'increasing' ? '📈 Increasing' : summary.trafficTrend === 'decreasing' ? '📉 Decreasing' : '➡️ Stable'}</div>
      </div>
    </div>

    ${byPriority.critical.length > 0 ? `
    <div class="section">
      <div class="section-title">🚨 Critical Issues (Act Immediately)</div>
      ${byPriority.critical.map(rec => formatRecommendationBlock(rec)).join('')}
    </div>
    ` : ''}

    ${byPriority.high.length > 0 ? `
    <div class="section">
      <div class="section-title">⚠️ High Priority (This Week)</div>
      ${byPriority.high.map(rec => formatRecommendationBlock(rec)).join('')}
    </div>
    ` : ''}

    ${byPriority.medium.length > 0 ? `
    <div class="section">
      <div class="section-title">💡 Medium Priority (Next Week)</div>
      ${byPriority.medium.map(rec => formatRecommendationBlock(rec)).join('')}
    </div>
    ` : ''}

    <div class="section">
      <div class="section-title">🎯 Quick Wins This Week</div>
      <div class="action-items">
        ${recommendations
          .filter(r => r.priority === 'high' || r.priority === 'critical')
          .slice(0, 5)
          .map(r => `<div class="action-item">${r.recommendations[0]?.action || 'Review recommendations'}</div>`)
          .join('')}
      </div>
    </div>

    <div class="footer">
      <p>Generated at ${new Date().toISOString().split('T')[0]}</p>
      <p>This report is generated automatically. Contact your analytics team for questions.</p>
    </div>
  </div>
</body>
</html>
  `;

  return html.trim();
}

/**
 * Format a single recommendation block
 */
function formatRecommendationBlock(recommendation) {
  return `
    <div class="recommendation ${recommendation.priority}">
      <div class="rec-title">${recommendation.title}</div>
      <div>
        <span class="rec-type">${recommendation.type}</span>
        <span class="rec-priority">${recommendation.priority.toUpperCase()}</span>
      </div>
      <p style="margin: 10px 0; font-size: 13px;">${recommendation.description}</p>
      ${recommendation.recommendations.length > 0 ? `
        <div style="font-size: 12px; color: #555;">
          <strong>Actions:</strong>
          <ul style="margin: 5px 0; padding-left: 20px;">
            ${recommendation.recommendations.slice(0, 2).map(a => `
              <li>${a.action}</li>
            `).join('')}
          </ul>
        </div>
      ` : ''}
    </div>
  `;
}

/**
 * Generate plain text version for email fallback
 */
export function formatEmailNotificationPlainText(recommendations, consolidatedData) {
  const { summary, period } = consolidatedData;
  
  let text = `
WEEKLY SEO & ANALYTICS RECOMMENDATIONS
Week of ${period.start} to ${period.end}

CURRENT PERFORMANCE
-------------------
Top Performing Pages: ${summary.topPerformingPages.slice(0, 3).join(', ')}
Average CTR: ${(summary.avgCTR * 100).toFixed(2)}%
Average Position: #${summary.avgPosition.toFixed(1)}
Traffic Trend: ${summary.trafficTrend}

CRITICAL ISSUES (ACT IMMEDIATELY)
`;

  const critical = recommendations.filter(r => r.priority === 'critical');
  if (critical.length === 0) {
    text += 'None - Great job maintaining site health!\n';
  } else {
    critical.forEach(r => {
      text += `\n• ${r.title}\n  ${r.description}\n`;
    });
  }

  text += `\nHIGH PRIORITY (THIS WEEK)
`;
  const high = recommendations.filter(r => r.priority === 'high');
  high.forEach(r => {
    text += `\n• ${r.title}\n  ${r.description}\n`;
  });

  text += `\n---\nGenerated: ${new Date().toISOString().split('T')[0]}\n`;

  return text;
}

export default {
  formatEmailNotification,
  formatEmailNotificationPlainText
};
