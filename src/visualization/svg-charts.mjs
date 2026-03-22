/**
 * SVG Chart Generators — Pure server-side SVG for email-compatible visualizations
 * 
 * Generates inline SVG strings for: scatter plots, sparklines, geo heatmap tables,
 * page health cards, impact timelines, bar charts, and donut charts.
 * 
 * No external dependencies. Works in email clients and web browsers.
 */

const DEFAULT_PALETTE = {
  bg: '#ffffff',
  grid: '#e5e7eb',
  text: '#374151',
  textLight: '#6b7280',
  axis: '#9ca3af',
  accent: '#3b82f6'
};

// ── Helper: SVG escaping ──────────────────────────────────────────────────

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(str, maxLen = 30) {
  if (!str || str.length <= maxLen) {return str || '';}
  return str.slice(0, maxLen - 1) + '…';
}

// ── Coordinate transforms ─────────────────────────────────────────────────

function mapRange(value, inMin, inMax, outMin, outMax) {
  if (inMax === inMin) {return (outMin + outMax) / 2;}
  return outMin + ((value - inMin) / (inMax - inMin)) * (outMax - outMin);
}

// ── 4.1: Opportunity Scatter Plot ─────────────────────────────────────────

/**
 * Generate an SVG scatter plot of keyword opportunities.
 * X = impressions, Y = position (inverted: position 1 at top).
 * 
 * @param {object} scatterData - From formatScatterPlotData()
 * @param {object} [options] - { width: 600, height: 400, title }
 * @returns {string} SVG markup
 */
export function renderScatterPlot(scatterData, options = {}) {
  const { width = 600, height = 400, title = 'Keyword Opportunity Map' } = options;
  const { points = [], bounds = {}, quadrants = {} } = scatterData;

  const margin = { top: 40, right: 20, bottom: 50, left: 60 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const { minX = 0, maxX = 100, minY = 0, maxY = 50 } = bounds;

  // Position is inverted (lower = better = higher on chart)
  const toX = v => margin.left + mapRange(v, minX, maxX, 0, plotW);
  const toY = v => margin.top + mapRange(v, minY, maxY, plotH, 0); // Inverted

  // Quadrant dividers
  const midX = toX(maxX / 2);
  const positionLine = toY(10); // Position 10 divider

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  // Title
  svg += `<text x="${width / 2}" y="20" text-anchor="middle" font-size="14" font-weight="600" fill="${DEFAULT_PALETTE.text}">${esc(title)}</text>`;

  // Quadrant backgrounds (subtle)
  svg += `<rect x="${margin.left}" y="${margin.top}" width="${midX - margin.left}" height="${positionLine - margin.top}" fill="#f0fdf4" opacity="0.5"/>`;
  svg += `<rect x="${midX}" y="${margin.top}" width="${width - margin.right - midX}" height="${positionLine - margin.top}" fill="#eff6ff" opacity="0.5"/>`;
  svg += `<rect x="${margin.left}" y="${positionLine}" width="${midX - margin.left}" height="${margin.top + plotH - positionLine}" fill="#fef3c7" opacity="0.3"/>`;
  svg += `<rect x="${midX}" y="${positionLine}" width="${width - margin.right - midX}" height="${margin.top + plotH - positionLine}" fill="#f9fafb" opacity="0.3"/>`;

  // Quadrant labels
  const labelSize = 10;
  svg += `<text x="${margin.left + 5}" y="${margin.top + 15}" font-size="${labelSize}" fill="#22c55e" opacity="0.7">Quick Wins</text>`;
  svg += `<text x="${midX + 5}" y="${margin.top + 15}" font-size="${labelSize}" fill="#3b82f6" opacity="0.7">Harvest</text>`;
  svg += `<text x="${margin.left + 5}" y="${positionLine + 15}" font-size="${labelSize}" fill="#f59e0b" opacity="0.7">Long Shots</text>`;
  svg += `<text x="${midX + 5}" y="${positionLine + 15}" font-size="${labelSize}" fill="#6b7280" opacity="0.7">Maintain</text>`;

  // Grid lines
  const xTicks = 5;
  const yTicks = 5;
  for (let i = 0; i <= xTicks; i++) {
    const xVal = minX + (maxX - minX) * (i / xTicks);
    const x = toX(xVal);
    svg += `<line x1="${x}" y1="${margin.top}" x2="${x}" y2="${margin.top + plotH}" stroke="${DEFAULT_PALETTE.grid}" stroke-width="0.5"/>`;
    svg += `<text x="${x}" y="${height - 10}" text-anchor="middle" font-size="9" fill="${DEFAULT_PALETTE.textLight}">${Math.round(xVal)}</text>`;
  }
  for (let i = 0; i <= yTicks; i++) {
    const yVal = minY + (maxY - minY) * (i / yTicks);
    const y = toY(yVal);
    svg += `<line x1="${margin.left}" y1="${y}" x2="${margin.left + plotW}" y2="${y}" stroke="${DEFAULT_PALETTE.grid}" stroke-width="0.5"/>`;
    svg += `<text x="${margin.left - 5}" y="${y + 3}" text-anchor="end" font-size="9" fill="${DEFAULT_PALETTE.textLight}">${Math.round(yVal)}</text>`;
  }

  // Axis labels
  svg += `<text x="${width / 2}" y="${height - 2}" text-anchor="middle" font-size="10" fill="${DEFAULT_PALETTE.text}">Impressions</text>`;
  svg += `<text x="12" y="${height / 2}" text-anchor="middle" font-size="10" fill="${DEFAULT_PALETTE.text}" transform="rotate(-90, 12, ${height / 2})">Position (lower = better)</text>`;

  // Plot border
  svg += `<rect x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}" fill="none" stroke="${DEFAULT_PALETTE.axis}" stroke-width="1"/>`;

  // Data points
  for (const point of points) {
    const cx = toX(point.x);
    const cy = toY(point.y);
    const r = Math.max(3, Math.min(15, point.size || 5));

    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${point.trendColor || point.quadrantColor}" opacity="0.7" stroke="${DEFAULT_PALETTE.bg}" stroke-width="1">`;
    svg += `<title>${esc(point.query)}\nPos: ${point.y.toFixed(1)} | Imp: ${point.x} | CTR gap: ${(point.ctrGap * 100).toFixed(1)}%</title>`;
    svg += `</circle>`;
  }

  svg += `</svg>`;
  return svg;
}

// ── 4.2: Keyword Trend Sparklines ─────────────────────────────────────────

/**
 * Generate SVG sparklines for keyword position trends.
 * Returns a vertical stack of labeled sparklines.
 * 
 * @param {object} sparklineData - From formatSparklineData()
 * @param {object} [options] - { width: 500, rowHeight: 32, maxRows: 15 }
 * @returns {string} SVG markup
 */
export function renderSparklines(sparklineData, options = {}) {
  const { width = 500, rowHeight = 32, maxRows = 15 } = options;
  const { sparklines = [] } = sparklineData;

  const displayLines = sparklines.slice(0, maxRows);
  const height = 40 + displayLines.length * rowHeight;
  const sparkWidth = 120;
  const sparkX = width - sparkWidth - 100;
  const labelWidth = sparkX - 10;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  svg += `<text x="10" y="20" font-size="13" font-weight="600" fill="${DEFAULT_PALETTE.text}">Keyword Position Trends</text>`;

  for (let i = 0; i < displayLines.length; i++) {
    const line = displayLines[i];
    const y = 35 + i * rowHeight;

    // Background stripe
    if (i % 2 === 0) {
      svg += `<rect x="0" y="${y}" width="${width}" height="${rowHeight}" fill="#f9fafb"/>`;
    }

    // Query label (truncated)
    svg += `<text x="10" y="${y + rowHeight / 2 + 4}" font-size="10" fill="${DEFAULT_PALETTE.text}">${esc(truncate(line.query, 35))}</text>`;

    // Current position
    svg += `<text x="${sparkX - 40}" y="${y + rowHeight / 2 + 4}" font-size="10" text-anchor="end" fill="${DEFAULT_PALETTE.textLight}">${line.currentPosition?.toFixed(1) || '–'}</text>`;

    // Sparkline
    if (line.values && line.values.length > 1) {
      svg += renderMiniSparkline(line.values, sparkX, y + 4, sparkWidth, rowHeight - 8, line.color);
    }

    // Direction indicator
    const dirX = sparkX + sparkWidth + 10;
    svg += `<text x="${dirX}" y="${y + rowHeight / 2 + 4}" font-size="10" fill="${line.color}">${getDirectionArrow(line.direction)}</text>`;

    // Trend label
    svg += `<text x="${dirX + 18}" y="${y + rowHeight / 2 + 4}" font-size="9" fill="${line.color}">${formatDirection(line.direction)}</text>`;
  }

  svg += `</svg>`;
  return svg;
}

function renderMiniSparkline(values, x, y, w, h, color) {
  if (!values.length) {return '';}

  // Position: lower number = better, so invert Y
  const min = Math.min(...values);
  const max = Math.max(...values);

  const points = values.map((v, i) => {
    const px = x + (i / (values.length - 1)) * w;
    const py = y + mapRange(v, min, max, h, 0); // Inverted for position
    return `${px.toFixed(1)},${py.toFixed(1)}`;
  });

  return `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/>`;
}

function getDirectionArrow(direction) {
  if (direction === 'improving' || direction === 'slightly_improving') {return '↑';}
  if (direction === 'declining' || direction === 'slightly_declining') {return '↓';}
  return '→';
}

function formatDirection(direction) {
  return (direction || 'stable').replace(/_/g, ' ');
}

// ── 4.3: Geo Performance Heatmap Table ────────────────────────────────────

/**
 * Generate an SVG heatmap-style table for geographic performance.
 * Each row = country, colored by opportunity gap.
 * 
 * @param {object} geoData - From formatGeoHeatmapData()
 * @param {object} [options] - { width: 500, maxRows: 20 }
 * @returns {string} SVG markup
 */
export function renderGeoHeatmap(geoData, options = {}) {
  const { width = 500, maxRows = 20 } = options;
  const { rows = [], stats = {} } = geoData;

  const displayRows = rows.slice(0, maxRows);
  const rowH = 28;
  const headerH = 55;
  const height = headerH + displayRows.length * rowH + 10;

  const cols = [
    { label: 'Country', x: 10, w: 80, align: 'start' },
    { label: 'Clicks', x: 100, w: 60, align: 'end' },
    { label: 'Impressions', x: 170, w: 80, align: 'end' },
    { label: 'Avg Pos', x: 260, w: 60, align: 'end' },
    { label: 'CTR', x: 330, w: 60, align: 'end' },
    { label: 'Gap', x: 400, w: 80, align: 'start' } // Visual bar
  ];

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  // Title
  svg += `<text x="10" y="20" font-size="13" font-weight="600" fill="${DEFAULT_PALETTE.text}">Geographic Performance</text>`;

  // Header row
  const hdrY = 38;
  for (const col of cols) {
    svg += `<text x="${col.align === 'end' ? col.x + col.w : col.x}" y="${hdrY}" font-size="9" font-weight="600" fill="${DEFAULT_PALETTE.textLight}" text-anchor="${col.align === 'end' ? 'end' : 'start'}">${col.label}</text>`;
  }
  svg += `<line x1="5" y1="${hdrY + 5}" x2="${width - 5}" y2="${hdrY + 5}" stroke="${DEFAULT_PALETTE.grid}" stroke-width="1"/>`;

  // Data rows
  for (let i = 0; i < displayRows.length; i++) {
    const row = displayRows[i];
    const y = headerH + i * rowH;

    // Row background with intensity color
    svg += `<rect x="0" y="${y}" width="${width}" height="${rowH}" fill="${row.color}" opacity="0.08"/>`;

    const textY = y + rowH / 2 + 4;

    svg += `<text x="10" y="${textY}" font-size="10" fill="${DEFAULT_PALETTE.text}" font-weight="500">${esc(row.country)}</text>`;
    svg += `<text x="${100 + 60}" y="${textY}" text-anchor="end" font-size="10" fill="${DEFAULT_PALETTE.text}">${row.clicks.toLocaleString()}</text>`;
    svg += `<text x="${170 + 80}" y="${textY}" text-anchor="end" font-size="10" fill="${DEFAULT_PALETTE.text}">${row.impressions.toLocaleString()}</text>`;
    svg += `<text x="${260 + 60}" y="${textY}" text-anchor="end" font-size="10" fill="${DEFAULT_PALETTE.text}">${row.avgPosition.toFixed(1)}</text>`;
    svg += `<text x="${330 + 60}" y="${textY}" text-anchor="end" font-size="10" fill="${DEFAULT_PALETTE.text}">${(row.avgCTR * 100).toFixed(1)}%</text>`;

    // Opportunity gap bar
    const barWidth = Math.min(70, row.intensity * 70);
    svg += `<rect x="400" y="${y + 6}" width="${barWidth}" height="${rowH - 12}" rx="3" fill="${row.color}" opacity="0.6"/>`;
  }

  svg += `</svg>`;
  return svg;
}

// ── 4.4: Page Health Cards ────────────────────────────────────────────────

/**
 * Generate SVG page health cards in a vertical layout.
 * Each card shows page URL, health status, key metrics, and trend indicators.
 * 
 * @param {object} pageData - From formatPageHealthCards()
 * @param {object} [options] - { width: 600, maxCards: 10 }
 * @returns {string} SVG markup
 */
export function renderPageHealthCards(pageData, options = {}) {
  const { width = 600, maxCards = 10 } = options;
  const { pages = [] } = pageData;

  const displayPages = pages.slice(0, maxCards);
  const cardH = 80;
  const gap = 8;
  const height = 35 + displayPages.length * (cardH + gap);

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  svg += `<text x="10" y="20" font-size="13" font-weight="600" fill="${DEFAULT_PALETTE.text}">Page Health Overview</text>`;

  for (let i = 0; i < displayPages.length; i++) {
    const page = displayPages[i];
    const y = 30 + i * (cardH + gap);

    // Card background
    svg += `<rect x="5" y="${y}" width="${width - 10}" height="${cardH}" rx="6" fill="${DEFAULT_PALETTE.bg}" stroke="${DEFAULT_PALETTE.grid}" stroke-width="1"/>`;

    // Health indicator bar (left side)
    svg += `<rect x="5" y="${y}" width="4" height="${cardH}" rx="2" fill="${page.health.color}"/>`;

    // Page URL
    svg += `<text x="20" y="${y + 18}" font-size="11" font-weight="600" fill="${DEFAULT_PALETTE.text}">${esc(truncate(page.page, 60))}</text>`;

    // Health badge
    const badgeX = width - 100;
    svg += `<rect x="${badgeX}" y="${y + 6}" width="85" height="18" rx="9" fill="${page.health.color}" opacity="0.15"/>`;
    svg += `<text x="${badgeX + 42}" y="${y + 19}" text-anchor="middle" font-size="9" font-weight="500" fill="${page.health.color}">${page.health.label}</text>`;

    // Metrics row
    const metricsY = y + 38;
    const metrics = [
      { label: 'Pos', value: page.metrics.position?.toFixed(1) || '–' },
      { label: 'Clicks', value: page.metrics.clicks || 0 },
      { label: 'Imp', value: page.metrics.impressions || 0 },
      { label: 'CTR', value: ((page.metrics.ctr || 0) * 100).toFixed(1) + '%' },
      { label: 'Keywords', value: page.metrics.keywordCount || 0 },
      { label: 'Score', value: page.metrics.opportunityScore?.toFixed(0) || '–' }
    ];

    const metricSpacing = (width - 40) / metrics.length;
    for (let m = 0; m < metrics.length; m++) {
      const mx = 20 + m * metricSpacing;
      svg += `<text x="${mx}" y="${metricsY}" font-size="8" fill="${DEFAULT_PALETTE.textLight}">${metrics[m].label}</text>`;
      svg += `<text x="${mx}" y="${metricsY + 14}" font-size="10" font-weight="500" fill="${DEFAULT_PALETTE.text}">${metrics[m].value}</text>`;
    }

    // Trend arrows
    const trendY = y + 65;
    svg += `<text x="20" y="${trendY}" font-size="9" fill="${DEFAULT_PALETTE.textLight}">Position: </text>`;
    svg += `<text x="70" y="${trendY}" font-size="9" fill="${getTrendColorFromDirection(page.positionTrend)}">${getDirectionArrow(page.positionTrend)} ${formatDirection(page.positionTrend)}</text>`;
    svg += `<text x="200" y="${trendY}" font-size="9" fill="${DEFAULT_PALETTE.textLight}">Clicks: </text>`;
    svg += `<text x="235" y="${trendY}" font-size="9" fill="${getTrendColorFromDirection(page.clicksTrend)}">${getDirectionArrow(page.clicksTrend)} ${formatDirection(page.clicksTrend)}</text>`;
  }

  svg += `</svg>`;
  return svg;
}

function getTrendColorFromDirection(direction) {
  if (direction === 'improving' || direction === 'slightly_improving' || direction === 'growing' || direction === 'slightly_growing') {return '#22c55e';}
  if (direction === 'declining' || direction === 'slightly_declining') {return '#ef4444';}
  return '#6b7280';
}

// ── 4.5: Impact Timeline ──────────────────────────────────────────────────

/**
 * Generate an SVG vertical timeline of recommendations and their impacts.
 * 
 * @param {object} timelineData - From formatImpactTimeline()
 * @param {object} [options] - { width: 500, maxEntries: 15 }
 * @returns {string} SVG markup
 */
export function renderImpactTimeline(timelineData, options = {}) {
  const { width = 500, maxEntries = 15 } = options;
  const { entries = [], stats = {} } = timelineData;

  const displayEntries = entries.slice(0, maxEntries);
  const entryH = 50;
  const height = 50 + displayEntries.length * entryH;
  const lineX = 30;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  // Title
  svg += `<text x="10" y="20" font-size="13" font-weight="600" fill="${DEFAULT_PALETTE.text}">Recommendation Timeline</text>`;

  // Stats summary
  svg += `<text x="${width - 10}" y="20" text-anchor="end" font-size="9" fill="${DEFAULT_PALETTE.textLight}">${stats.total || 0} total · ${stats.acted || 0} acted · ${stats.completed || 0} completed</text>`;

  // Timeline line
  if (displayEntries.length > 0) {
    svg += `<line x1="${lineX}" y1="40" x2="${lineX}" y2="${height - 10}" stroke="${DEFAULT_PALETTE.grid}" stroke-width="2"/>`;
  }

  for (let i = 0; i < displayEntries.length; i++) {
    const entry = displayEntries[i];
    const y = 45 + i * entryH;

    // Timeline dot
    svg += `<circle cx="${lineX}" cy="${y + 12}" r="6" fill="${entry.priorityColor}" stroke="${DEFAULT_PALETTE.bg}" stroke-width="2"/>`;
    svg += `<text x="${lineX}" y="${y + 16}" text-anchor="middle" font-size="7" fill="white">${entry.statusIcon}</text>`;

    // Date
    const dateStr = entry.date ? new Date(entry.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
    svg += `<text x="${lineX + 15}" y="${y + 8}" font-size="8" fill="${DEFAULT_PALETTE.textLight}">${dateStr}</text>`;

    // Title
    svg += `<text x="${lineX + 15}" y="${y + 22}" font-size="10" font-weight="500" fill="${DEFAULT_PALETTE.text}">${esc(truncate(entry.title, 50))}</text>`;

    // Category badge
    svg += `<text x="${lineX + 15}" y="${y + 36}" font-size="8" fill="${DEFAULT_PALETTE.textLight}">${esc(entry.category.replace(/_/g, ' '))} · ${entry.complexity} effort</text>`;

    // Status
    svg += `<text x="${width - 10}" y="${y + 22}" text-anchor="end" font-size="9" fill="${entry.priorityColor}">${entry.status}</text>`;

    // Impact result (if available)
    if (entry.impact) {
      svg += `<text x="${width - 10}" y="${y + 36}" text-anchor="end" font-size="8" fill="#22c55e">Impact: ${esc(String(entry.impact))}</text>`;
    }
  }

  svg += `</svg>`;
  return svg;
}

// ── Donut Chart ───────────────────────────────────────────────────────────

/**
 * Generate a simple SVG donut chart.
 * 
 * @param {Array} data - [{ name, count, color }]
 * @param {object} [options] - { width: 200, title }
 * @returns {string} SVG markup
 */
export function renderDonutChart(data, options = {}) {
  const { width = 200, title = '' } = options;
  const height = width + (title ? 30 : 0) + data.length * 18;
  const cx = width / 2;
  const cy = (title ? 30 : 0) + width / 2;
  const outerR = width / 2 - 20;
  const innerR = outerR * 0.6;

  const total = data.reduce((s, d) => s + d.count, 0);
  if (total === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><text x="${cx}" y="${cy}" text-anchor="middle" fill="${DEFAULT_PALETTE.textLight}" font-size="12">No data</text></svg>`;
  }

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  if (title) {
    svg += `<text x="${cx}" y="18" text-anchor="middle" font-size="12" font-weight="600" fill="${DEFAULT_PALETTE.text}">${esc(title)}</text>`;
  }

  // Draw arcs
  let cumAngle = -Math.PI / 2; // Start from top
  for (const item of data) {
    const angle = (item.count / total) * 2 * Math.PI;
    const startAngle = cumAngle;
    const endAngle = cumAngle + angle;

    const x1o = cx + outerR * Math.cos(startAngle);
    const y1o = cy + outerR * Math.sin(startAngle);
    const x2o = cx + outerR * Math.cos(endAngle);
    const y2o = cy + outerR * Math.sin(endAngle);
    const x1i = cx + innerR * Math.cos(endAngle);
    const y1i = cy + innerR * Math.sin(endAngle);
    const x2i = cx + innerR * Math.cos(startAngle);
    const y2i = cy + innerR * Math.sin(startAngle);

    const largeArc = angle > Math.PI ? 1 : 0;

    svg += `<path d="M ${x1o} ${y1o} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2o} ${y2o} L ${x1i} ${y1i} A ${innerR} ${innerR} 0 ${largeArc} 0 ${x2i} ${y2i} Z" fill="${item.color}" opacity="0.85">`;
    svg += `<title>${esc(item.name)}: ${item.count} (${((item.count / total) * 100).toFixed(0)}%)</title>`;
    svg += `</path>`;

    cumAngle = endAngle;
  }

  // Center text (total)
  svg += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="18" font-weight="700" fill="${DEFAULT_PALETTE.text}">${total}</text>`;
  svg += `<text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="9" fill="${DEFAULT_PALETTE.textLight}">total</text>`;

  // Legend
  const legendY = cy + outerR + 25;
  for (let i = 0; i < data.length; i++) {
    const ly = legendY + i * 18;
    svg += `<rect x="20" y="${ly - 8}" width="10" height="10" rx="2" fill="${data[i].color}"/>`;
    svg += `<text x="36" y="${ly}" font-size="10" fill="${DEFAULT_PALETTE.text}">${esc(data[i].name)}</text>`;
    svg += `<text x="${width - 20}" y="${ly}" text-anchor="end" font-size="10" fill="${DEFAULT_PALETTE.textLight}">${data[i].count}</text>`;
  }

  svg += `</svg>`;
  return svg;
}

// ── Bar Chart ─────────────────────────────────────────────────────────────

/**
 * Generate a horizontal bar chart.
 * 
 * @param {Array} data - [{ name, value, color }]
 * @param {object} [options] - { width: 400, barHeight: 24, title }
 * @returns {string} SVG markup
 */
export function renderBarChart(data, options = {}) {
  const { width = 400, barHeight = 24, title = '' } = options;
  const gap = 6;
  const labelWidth = 140;
  const valueWidth = 50;
  const barAreaWidth = width - labelWidth - valueWidth - 20;
  const titleH = title ? 30 : 0;
  const height = titleH + data.length * (barHeight + gap) + 10;

  const maxVal = Math.max(1, ...data.map(d => d.value));

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  if (title) {
    svg += `<text x="10" y="18" font-size="12" font-weight="600" fill="${DEFAULT_PALETTE.text}">${esc(title)}</text>`;
  }

  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    const y = titleH + i * (barHeight + gap);
    const barW = (item.value / maxVal) * barAreaWidth;

    // Label
    svg += `<text x="${labelWidth - 5}" y="${y + barHeight / 2 + 4}" text-anchor="end" font-size="10" fill="${DEFAULT_PALETTE.text}">${esc(truncate(item.name, 20))}</text>`;

    // Bar
    svg += `<rect x="${labelWidth}" y="${y + 2}" width="${barW}" height="${barHeight - 4}" rx="3" fill="${item.color || DEFAULT_PALETTE.accent}" opacity="0.8"/>`;

    // Value
    svg += `<text x="${labelWidth + barW + 5}" y="${y + barHeight / 2 + 4}" font-size="10" fill="${DEFAULT_PALETTE.text}">${item.value}</text>`;
  }

  svg += `</svg>`;
  return svg;
}

// ── KPI Card Strip ────────────────────────────────────────────────────────

/**
 * Generate a horizontal strip of KPI metric cards.
 * 
 * @param {Array} kpis - From formatKPICards().kpis
 * @param {object} [options] - { width: 700 }
 * @returns {string} SVG markup
 */
export function renderKPIStrip(kpis, options = {}) {
  const { width = 700 } = options;
  if (!kpis?.length) {return '';}

  const cardW = Math.min(120, (width - 10) / kpis.length - 8);
  const height = 80;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:${DEFAULT_PALETTE.bg}">`;

  for (let i = 0; i < kpis.length; i++) {
    const kpi = kpis[i];
    const x = 5 + i * (cardW + 8);

    // Card background
    svg += `<rect x="${x}" y="5" width="${cardW}" height="${height - 10}" rx="6" fill="#f9fafb" stroke="${DEFAULT_PALETTE.grid}" stroke-width="1"/>`;

    // Icon
    svg += `<text x="${x + cardW / 2}" y="25" text-anchor="middle" font-size="14">${kpi.icon || '📊'}</text>`;

    // Value
    let displayValue;
    if (kpi.format === 'percent') {displayValue = `${kpi.value.toFixed(1)}%`;}
    else if (kpi.format === 'decimal') {displayValue = kpi.value.toFixed(1);}
    else {displayValue = Number(kpi.value).toLocaleString();}

    svg += `<text x="${x + cardW / 2}" y="45" text-anchor="middle" font-size="15" font-weight="700" fill="${DEFAULT_PALETTE.text}">${displayValue}</text>`;

    // Label
    svg += `<text x="${x + cardW / 2}" y="60" text-anchor="middle" font-size="8" fill="${DEFAULT_PALETTE.textLight}">${esc(kpi.label)}</text>`;

    // Trend arrow
    svg += `<text x="${x + cardW / 2}" y="${height - 10}" text-anchor="middle" font-size="9" fill="${kpi.trendColor}">${getDirectionArrow(kpi.trend === 'opportunity' ? 'improving' : kpi.trend)}</text>`;
  }

  svg += `</svg>`;
  return svg;
}
