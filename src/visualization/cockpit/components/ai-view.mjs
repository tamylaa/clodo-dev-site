/**
 * AI View Component — Chat, rewrites, forecasts
 */

import { esc } from '../utils/escaping.mjs';
import { sectionGate } from '../utils/data-helpers.mjs';
import { t } from '../../../i18n/index.mjs';
import { COCKPIT_UX } from '../../../config/cockpit-ux-constants.mjs';
import { COCKPIT_AI_COPY } from '../../../config/cockpit-ai-copy.mjs';
import {
  isXrayFlagEnabled,
  COCKPIT_XRAY_FLAG_KEYS,
} from '../../../config/cockpit-xray-flags.mjs';
import { recordRolloutEvent, ROLLOUT_EVENTS } from '../../../config/cockpit-xray-rollout.mjs';
import { getRenderTelemetry } from '../utils/render-telemetry.mjs';

function rwStr(v) {
  if (v == null) {
    return '';
  }
  if (typeof v === 'string') {
    return v;
  }
  if (typeof v === 'object' && v.text) {
    return v.text;
  }
  if (typeof v === 'object' && v.content) {
    return v.content;
  }
  return String(v);
}

const GENERIC_ONE_THING_PATTERNS = [
  /continue monitoring/i,
  /emerging opportunities/i,
  /be ready to act/i,
  /connect more data source/i,         // stale when sources are already connected
  /unlock.*specific.*actionable/i,     // "unlock specific, actionable recommendations"
  /connect.*data.*to unlock/i,         // variant phrasing of the same stale message
];

function getActionableOneThing(aiForecasts) {
  const candidate = rwStr(aiForecasts?.theOneThing || aiForecasts?.overallOutlook || '').trim();
  const isGeneric = GENERIC_ONE_THING_PATTERNS.some((pattern) => pattern.test(candidate));
  if (candidate && !isGeneric) {
    return candidate;
  }

  const topRisk = Array.isArray(aiForecasts?.risks) ? rwStr(aiForecasts.risks[0]).trim() : '';
  const topOpp = Array.isArray(aiForecasts?.opportunities)
    ? rwStr(aiForecasts.opportunities[0]).trim()
    : '';

  if (topRisk && /zero clicks|ctr/i.test(topRisk)) {
    return 'Prioritize rewriting titles and meta descriptions on page-1 zero-click keywords to convert existing visibility into clicks.';
  }
  if (topOpp && /ctr|click/i.test(topOpp)) {
    return 'Run a CTR sprint on top-impression pages this week and measure click lift after updating snippets.';
  }
  if (topRisk) {
    return `Address this first: ${topRisk}`;
  }
  if (topOpp) {
    return `Act on this next: ${topOpp}`;
  }
  return (
    candidate ||
    'Focus on one measurable optimization this week: improve snippets for top-impression pages.'
  );
}

function getForecastSummaryText(aiForecasts) {
  const summary = aiForecasts?.summary;
  let summaryText = '';

  if (typeof summary === 'string') {
    summaryText = summary;
    const trimmed = summaryText.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        const keyInsight = rwStr(parsed?.keyInsight || parsed?.summary || parsed?.message || '');
        if (keyInsight) {
          summaryText = keyInsight;
          if (parsed?.dataPoints && parsed?.forecastHorizon) {
            summaryText += ` (based on ${parsed.dataPoints} data points, ${parsed.forecastHorizon}-day horizon).`;
          }
        }
      } catch {
        // Keep original summary string when not valid JSON.
      }
    }
  } else if (summary && typeof summary === 'object') {
    summaryText = rwStr(
      summary.keyInsight || summary.text || summary.message || summary.summary || ''
    );
    if (!summaryText) {
      try {
        summaryText = JSON.stringify(summary);
      } catch {
        summaryText = '';
      }
    }
  }

  if (!summaryText || summaryText.trim() === '[object Object]') {
    summaryText = rwStr(aiForecasts?.overallOutlook || aiForecasts?.situation || '');
  }

  if (!summaryText || summaryText.trim() === '[object Object]') {
    const firstRisk = Array.isArray(aiForecasts?.risks) ? rwStr(aiForecasts.risks[0]) : '';
    summaryText = firstRisk ? `Top risk: ${firstRisk}` : '';
  }

  return summaryText.trim();
}

function formatAICopy(template, vars = {}) {
  return String(template || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_all, key) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) {
      return '';
    }
    const value = vars[key];
    return value == null ? '' : String(value);
  });
}

function hasAIAccess(aiEngineStatus) {
  return Boolean(aiEngineStatus?.available && aiEngineStatus?.userHasAccess !== false);
}

function isAIAccessBlocked(aiEngineStatus) {
  return aiEngineStatus?.showUpgradePrompt || aiEngineStatus?.userHasAccess === false;
}

function getAIAccessHelpText(aiEngineStatus) {
  if (hasAIAccess(aiEngineStatus)) {
    return '';
  }

  return isAIAccessBlocked(aiEngineStatus)
    ? COCKPIT_AI_COPY.ACCESS_REQUIRED_SECTION_HINT
    : COCKPIT_AI_COPY.OFFLINE_SECTION_HINT;
}

function getAIDisabledTooltip(aiEngineStatus) {
  return isAIAccessBlocked(aiEngineStatus)
    ? COCKPIT_AI_COPY.ACCESS_REQUIRED_TOOLTIP
    : COCKPIT_AI_COPY.ACTIONS_UNAVAILABLE_TOOLTIP;
}

/**
 * Format a timestamp as human-readable relative time ("2 hours ago")
 */
function formatTimeAgo(isoString) {
  if (!isoString) {
    return null;
  }
  try {
    const date = new Date(isoString);
    const now = new Date();
    const ms = now.getTime() - date.getTime();
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (seconds < 60) {
      return 'just now';
    }
    if (minutes < 60) {
      return minutes + 'm ago';
    }
    if (hours < 24) {
      return hours + 'h ago';
    }
    if (days < 7) {
      return days + 'd ago';
    }

    return date.toLocaleDateString();
  } catch (e) {
    return null;
  }
}

function getAIProvenanceLabel(payloadMeta, aiForecasts, aiResultMeta) {
  const source =
    payloadMeta?.families?.aiForecasts?.source ||
    (aiForecasts?.synthesized ? 'deterministic-fallback' : aiForecasts ? 'ai-or-hybrid' : 'none');
  const labelBySource = {
    'deterministic-fallback': COCKPIT_AI_COPY.PROVENANCE_DETERMINISTIC,
    'ai-or-hybrid': COCKPIT_AI_COPY.PROVENANCE_AI_ENRICHED,
    none: COCKPIT_AI_COPY.PROVENANCE_NONE,
  };
  const sourceLabel = labelBySource[source] || 'AI enriched';
  const freshness = formatTimeAgo(aiForecasts?.generatedAt || aiResultMeta?.generatedAt);
  return {
    source,
    sourceLabel,
    freshnessLabel: freshness || COCKPIT_AI_COPY.FRESHNESS_DEFAULT,
  };
}

function buildAIOutlookBriefing(aiForecasts, kpis, siteStats, ranked, provenance, showProvenanceUi = true) {
  if (
    provenance?.source === 'deterministic-fallback' &&
    !aiForecasts?.situation &&
    !aiForecasts?.overallOutlook
  ) {
    aiForecasts = {
      ...(aiForecasts || {}),
      situation: COCKPIT_AI_COPY.DETERMINISTIC_FALLBACK_SUMMARY,
    };
  }

  if (!aiForecasts?.situation && !aiForecasts?.theOneThing && !aiForecasts?.overallOutlook) {
    return '';
  }

  const oneThingText = getActionableOneThing(aiForecasts);

  const provenanceChipsHtml = showProvenanceUi
    ? `<span class="ai-badge ai-provenance-chip">${esc(provenance?.sourceLabel || COCKPIT_AI_COPY.PROVENANCE_AI_ENRICHED)}</span>
        <span class="ai-badge ai-freshness-chip">${esc(provenance?.freshnessLabel || COCKPIT_AI_COPY.FRESHNESS_DEFAULT)}</span>`
    : '';

  return `
  <section class="ai-briefing-section">
    <div class="ai-briefing-card">
      <div class="ai-briefing-header">
        <span class="ai-briefing-icon">⬡</span>
        <h2 class="ai-briefing-title">AI Briefing</h2>
        <span class="ai-badge">Morning Analysis</span>
        ${provenanceChipsHtml}
      </div>

      <div class="ai-briefing-content">
        <!-- SITUATION -->
        <details class="briefing-section briefing-collapsible" open>
          <summary class="briefing-section-summary">
            <h3 class="briefing-section-title">Situation</h3>
          </summary>
          <div class="briefing-section-content">
            <p class="briefing-text">${esc(aiForecasts.situation)}</p>
          </div>
        </details>

        <!-- CHANGE SINCE LAST BRIEFING -->
        ${aiForecasts.changeSinceLast
      ? `
        <details class="briefing-section briefing-collapsible" open>
          <summary class="briefing-section-summary">
            <h3 class="briefing-section-title">Change Since Last Briefing</h3>
          </summary>
          <div class="briefing-section-content">
            <p class="briefing-text">${esc(aiForecasts.changeSinceLast)}</p>
          </div>
        </details>
        `
      : ''
    }

        <!-- THE ONE THING -->
        <details class="briefing-section briefing-priority briefing-collapsible" open>
          <summary class="briefing-section-summary">
            <h3 class="briefing-section-title">The One Thing</h3>
          </summary>
          <div class="briefing-section-content">
            <p class="briefing-text">${esc(oneThingText || 'No specific recommendation available yet.')}</p>
            ${aiForecasts.taskLink ? `<a href="#" data-action="callFn" data-fn="startPriority" data-arg1="${esc(aiForecasts.taskLink.priorityId || '')}" data-prevent-default="true" class="briefing-task-link">${esc(aiForecasts.taskLink.text || '→ Start this task')}</a>` : ''}
          </div>
        </details>

        <!-- RISKS (collapsed) -->
        ${aiForecasts.risks?.length
      ? `
        <details class="briefing-risks">
          <summary class="briefing-risks-summary">
            <span class="briefing-risks-icon">⚠</span>
            <span>Risks to Monitor (${aiForecasts.risks.length})</span>
          </summary>
          <div class="briefing-risks-content">
            <ul class="briefing-risks-list">
              ${aiForecasts.risks
        .slice(0, 2)
        .map((risk) => `<li>${esc(risk)}</li>`)
        .join('')}
            </ul>
          </div>
        </details>
        `
      : ''
    }
      </div>
    </div>
  </section>`;
}

/**
 * Build Content Depth Analysis section — surfaces heading hierarchy,
 * word count, readability, and internal link data with actionable recommendations.
 */
function buildContentDepthSection(contentInsights, contentAudit) {
  // Merge sources: contentInsights has performance-merged data, contentAudit has raw crawl data
  const pages = contentInsights?.pages || contentAudit?.pages || [];
  if (!pages.length) {
    return `<section class="ai-content-depth-section">
      <h3 class="subsection-heading">Content Depth Analysis <span class="ai-badge">Beyond Meta</span></h3>
      <div class="empty-state-card">
        <span class="empty-icon">📄</span>
        <p>No content audit data available yet.</p>
        <p class="help-text">Content depth analysis requires a site crawl. Run the analytics pipeline to analyze your page structure.</p>
      </div>
    </section>`;
  }

  // Compute site-wide content health metrics
  const totalPages = pages.length;
  let missingH1 = 0,
    multipleH1 = 0,
    thinContent = 0,
    lowReadability = 0;
  let totalWordCount = 0,
    totalH2Count = 0,
    totalInternalLinks = 0;
  const pageIssues = [];

  for (const page of pages) {
    // Support both merged insights shape and raw content-audit shape.
    const seo = page.seoElements || page.elements || page;
    const url = page.url || page.page || '';
    const path = url.replace(/^https?:\/\/[^/]+/, '') || '/';
    const wordCount = seo.wordCount || 0;
    const h1Count = seo.h1Count ?? seo.h1s?.length ?? 0;
    const h2Count = seo.h2Count ?? seo.h2s?.length ?? 0;
    const h3Count = seo.h3Count ?? seo.h3s?.length ?? 0;
    const readability = seo.readabilityScore ?? null;
    const internalLinkCount =
      typeof seo.internalLinks === 'number'
        ? seo.internalLinks
        : (seo.internalLinks?.length ?? seo.internalLinkCount ?? 0);

    totalWordCount += wordCount;
    totalH2Count += h2Count;
    totalInternalLinks += internalLinkCount;

    const issues = [];
    if (h1Count === 0) {
      missingH1++;
      issues.push('Missing H1');
    }
    if (h1Count > 1) {
      multipleH1++;
      issues.push(h1Count + ' H1 tags (should be 1)');
    }
    if (wordCount > 0 && wordCount < 300) {
      thinContent++;
      issues.push('Thin content (' + wordCount + ' words)');
    }
    if (readability !== null && readability < 30) {
      lowReadability++;
      issues.push('Low readability (score ' + Math.round(readability) + ')');
    }
    if (h2Count === 0 && wordCount > 500) {
      issues.push('No H2 headings despite ' + wordCount + '+ word count');
    }
    if (internalLinkCount === 0) {
      issues.push('No internal links — orphan page risk');
    }

    if (issues.length > 0) {
      pageIssues.push({
        path,
        issues,
        wordCount,
        h1Count,
        h2Count,
        h3Count,
        readability,
        internalLinkCount,
      });
    }
  }

  const avgWordCount = totalPages > 0 ? Math.round(totalWordCount / totalPages) : 0;
  const avgH2 = totalPages > 0 ? (totalH2Count / totalPages).toFixed(1) : '0';
  const avgInternal = totalPages > 0 ? (totalInternalLinks / totalPages).toFixed(1) : '0';

  // Score content depth (0–100)
  let depthScore = 100;
  if (missingH1 > 0) {
    depthScore -= Math.min(25, missingH1 * 5);
  }
  if (multipleH1 > 0) {
    depthScore -= Math.min(10, multipleH1 * 3);
  }
  if (thinContent > 0) {
    depthScore -= Math.min(20, thinContent * 5);
  }
  if (lowReadability > 0) {
    depthScore -= Math.min(15, lowReadability * 5);
  }
  if (avgWordCount < 500) {
    depthScore -= 10;
  }
  if (parseFloat(avgH2) < 2) {
    depthScore -= 10;
  }
  depthScore = Math.max(0, Math.min(100, depthScore));

  const scoreColor = depthScore >= 75 ? '#22c55e' : depthScore >= 50 ? '#eab308' : '#ef4444';

  // Build summary stats grid
  const statsHtml = `<div class="content-depth-stats">
    <div class="cd-stat">
      <span class="cd-stat-value">${totalPages}</span>
      <span class="cd-stat-label">Pages Analyzed</span>
    </div>
    <div class="cd-stat">
      <span class="cd-stat-value">${avgWordCount}</span>
      <span class="cd-stat-label">Avg Word Count</span>
    </div>
    <div class="cd-stat">
      <span class="cd-stat-value">${avgH2}</span>
      <span class="cd-stat-label">Avg H2 Headings</span>
    </div>
    <div class="cd-stat">
      <span class="cd-stat-value">${avgInternal}</span>
      <span class="cd-stat-label">Avg Internal Links</span>
    </div>
  </div>`;

  // Build issue summary
  const issueCountHtml =
    missingH1 + multipleH1 + thinContent + lowReadability > 0
      ? `
    <div class="content-depth-issues-summary">
      ${missingH1 > 0 ? `<span class="cd-issue-chip cd-issue-critical">${missingH1} missing H1</span>` : ''}
      ${multipleH1 > 0 ? `<span class="cd-issue-chip cd-issue-warning">${multipleH1} multiple H1s</span>` : ''}
      ${thinContent > 0 ? `<span class="cd-issue-chip cd-issue-critical">${thinContent} thin content</span>` : ''}
      ${lowReadability > 0 ? `<span class="cd-issue-chip cd-issue-warning">${lowReadability} low readability</span>` : ''}
    </div>`
      : '<div class="cd-all-good"><span>✓</span> No critical content issues found</div>';

  // Build per-page issue table (top 10 worst pages)
  const sortedIssues = pageIssues.sort((a, b) => b.issues.length - a.issues.length).slice(0, 10);
  const tableHtml =
    sortedIssues.length > 0
      ? `
    <details class="cd-page-details">
      <summary class="cd-page-details-summary">
        <span>${pageIssues.length} pages with content issues</span>
      </summary>
      <div class="cd-page-table-wrap">
        <table class="cd-page-table">
          <thead>
            <tr><th>Page</th><th>Words</th><th>H1</th><th>H2</th><th>Links</th><th>Issues</th></tr>
          </thead>
          <tbody>
            ${sortedIssues
        .map(
          (p) => `<tr>
              <td class="cd-page-path" title="${esc(p.path)}">${esc(p.path.length > 40 ? '…' + p.path.slice(-38) : p.path)}</td>
              <td>${p.wordCount || '—'}</td>
              <td>${p.h1Count}</td>
              <td>${p.h2Count}</td>
              <td>${p.internalLinkCount}</td>
              <td class="cd-issues-cell">${p.issues.map((i) => `<span class="cd-issue-tag">${esc(i)}</span>`).join(' ')}</td>
            </tr>`
        )
        .join('')}
          </tbody>
        </table>
      </div>
    </details>`
      : '';

  // Build actionable recommendations
  const recommendations = [];
  if (missingH1 > 0) {
    recommendations.push(
      `Add H1 tags to ${missingH1} page${missingH1 > 1 ? 's' : ''} — H1 is a critical ranking signal and accessibility landmark`
    );
  }
  if (thinContent > 0) {
    recommendations.push(
      `Expand ${thinContent} thin page${thinContent > 1 ? 's' : ''} (<300 words) — add depth with examples, data, or FAQs`
    );
  }
  if (avgWordCount < 500 && avgWordCount > 0) {
    recommendations.push(
      `Average word count (${avgWordCount}) is below 500 — consider adding more depth to your core pages`
    );
  }
  if (parseFloat(avgInternal) < 2) {
    recommendations.push(
      `Average internal links (${avgInternal}) is low — add contextual links between related pages to improve crawlability`
    );
  }
  if (multipleH1 > 0) {
    recommendations.push(
      `Fix ${multipleH1} page${multipleH1 > 1 ? 's' : ''} with multiple H1 tags — each page should have exactly one H1`
    );
  }
  if (lowReadability > 0) {
    recommendations.push(
      `Improve readability on ${lowReadability} page${lowReadability > 1 ? 's' : ''} — use shorter sentences, simpler words, and break up long paragraphs`
    );
  }

  const recsHtml =
    recommendations.length > 0
      ? `
    <div class="cd-recommendations">
      <h4 class="cd-recs-heading">Recommendations</h4>
      <ul class="cd-recs-list">
        ${recommendations.map((r) => `<li>${esc(r)}</li>`).join('')}
      </ul>
    </div>`
      : '';

  return `<section class="ai-content-depth-section">
    <h3 class="subsection-heading">Content Depth Analysis <span class="ai-badge">Beyond Meta</span></h3>
    <p class="section-desc">Heading hierarchy, content depth, readability, and internal linking analysis across your crawled pages.</p>
    <div class="content-depth-card">
      <div class="cd-score-row">
        <div class="cd-score-circle" style="--cd-score-color: ${scoreColor}">
          <span class="cd-score-value">${depthScore}</span>
          <span class="cd-score-label">Content<br>Depth</span>
        </div>
        ${statsHtml}
      </div>
      ${issueCountHtml}
      ${tableHtml}
      ${recsHtml}
    </div>
  </section>`;
}

/**
 * Build Schema Markup Generator section — lets users pick pages
 * and generate copy-pasteable JSON-LD structured data.
 */
function buildSchemaGeneratorSection(contentInsights, contentAudit, aiEngineStatus) {
  const pages = contentInsights?.pages || contentAudit?.pages || [];
  const actionsEnabled = hasAIAccess(aiEngineStatus);
  const actionDisabledAttr = actionsEnabled
    ? ''
    : `disabled title="${esc(getAIDisabledTooltip(aiEngineStatus))}"`;
  const actionHelpHtml = actionsEnabled
    ? ''
    : `<p class="help-text">${esc(getAIAccessHelpText(aiEngineStatus))}</p>`;

  // Build page checkboxes — deduplicate by URL before slicing
  const _seenPaths = new Set();
  const uniquePages = pages.filter((p) => {
    const url = p.url || p.page || '';
    if (!url) {
      return false;
    }
    const norm =
      url
        .replace(/^https?:\/\/[^/]+/, '')
        .replace(/\/$/, '')
        .toLowerCase() || '/';
    if (_seenPaths.has(norm)) {
      return false;
    }
    _seenPaths.add(norm);
    return true;
  });
  const pageListHtml =
    uniquePages.length > 0
      ? uniquePages
        .slice(0, 20)
        .map((p, i) => {
          const url = p.url || p.page || '';
          const path = url.replace(/^https?:\/\/[^/]+/, '') || '/';
          const title = esc(p.seoElements?.title || p.title || path);
          const h2Count = p.seoElements?.h2Count ?? p.seoElements?.h2s?.length ?? 0;
          return `<label class="schema-page-option">
      <input type="checkbox" class="schema-page-cb" value="${i}" data-url="${esc(url)}" data-title="${title}" data-h2s='${esc(JSON.stringify((p.seoElements?.h2s || []).slice(0, 8)))}' data-desc="${esc(p.seoElements?.description || p.description || '')}" data-words="${p.seoElements?.wordCount || 0}">
      <span class="schema-page-path">${esc(path)}</span>
      <span class="schema-page-title">${title}</span>
      ${h2Count > 0 ? `<span class="schema-page-meta">${h2Count} H2s</span>` : ''}
    </label>`;
        })
        .join('\n')
      : '';

  const emptyHtml =
    pages.length === 0
      ? `
    <div class="schema-manual-entry">
      <p class="help-text">No crawled pages available. Enter a URL manually:</p>
      <div class="schema-manual-row">
        <input type="text" id="schema-manual-url" class="schema-input" placeholder="https://example.com/page">
        <input type="text" id="schema-manual-title" class="schema-input" placeholder="Page title">
      </div>
    </div>`
      : '';

  return `<section class="ai-schema-section">
    <h3 class="subsection-heading">Schema Markup Generator <span class="ai-badge">⬡ JSON-LD</span></h3>
    <p class="section-desc">Generate structured data markup for your pages. Google uses schema to show rich results — FAQ dropdowns, article cards, how-to steps, and more.</p>

    <div class="schema-gen-card">
      <!-- Page selection -->
      <div class="schema-page-selector">
        <div class="schema-selector-header">
          <h4>Select pages</h4>
          ${pages.length > 1 ? '<button class="btn-ghost-xs" data-action="toggleAllSchemaPages">Select all</button>' : ''}
        </div>
        <div class="schema-page-list" id="schema-page-list">
          ${pageListHtml}
          ${emptyHtml}
        </div>
      </div>

      <!-- Schema type preferences -->
      <div class="schema-type-prefs">
        <h4>Schema types <span class="help-text">(auto-detected if empty)</span></h4>
        <div class="schema-type-chips" id="schema-type-chips">
          <label class="schema-type-chip"><input type="checkbox" value="Article" class="schema-type-cb"> Article</label>
          <label class="schema-type-chip"><input type="checkbox" value="FAQPage" class="schema-type-cb"> FAQ</label>
          <label class="schema-type-chip"><input type="checkbox" value="HowTo" class="schema-type-cb"> How-To</label>
          <label class="schema-type-chip"><input type="checkbox" value="BreadcrumbList" class="schema-type-cb"> Breadcrumbs</label>
          <label class="schema-type-chip"><input type="checkbox" value="Review" class="schema-type-cb"> Review</label>
          <label class="schema-type-chip"><input type="checkbox" value="Product" class="schema-type-cb"> Product</label>
        </div>
      </div>

      <!-- Generate button -->
      <div class="schema-gen-controls">
        <button class="btn-small schema-gen-btn" id="schema-gen-btn" data-action="generateSchemaForSelected" ${actionDisabledAttr}>
          Generate Schema Markup
        </button>
        <span class="schema-gen-hint" id="schema-gen-hint"></span>
      </div>
      ${actionHelpHtml}
    </div>

    <!-- Results container (populated by JS) -->
    <div class="schema-results is-hidden" id="schema-results"></div>
  </section>`;
}

/**
 * Slim live-anomaly signal banner — surfaces the most critical detected anomaly
 * above the AI briefing so users know if live signals contradict the forecast.
 * Collapsed by default via <details> to avoid overwhelming users.
 */
function _buildAILiveSignalBanner(anomalyResults) {
  if (!anomalyResults?.anomalies?.length) {
    return '';
  }
  const actionable = anomalyResults.anomalies.filter(
    (a) => a.severity === 'critical' || a.severity === 'warning'
  );
  if (!actionable.length) {
    return '';
  }
  const top = actionable[0];
  const isDrop =
    top.type === 'position-drop' || top.type === 'ctr-collapse';
  const metricLabel = top.type === 'ctr-collapse' ? 'CTR' : top.type === 'traffic-surge' ? 'Traffic' : 'Rankings';
  const pct = top.magnitude != null ? Math.round(Math.abs(top.magnitude)) : null;
  const days = 7;
  const bodyKey = isDrop ? 'ai.anomaly.drop' : 'ai.anomaly.spike';
  const bodyText = pct != null
    ? t(bodyKey, { metric: metricLabel, pct, days })
    : esc(top.title || top.description || '');
  const severityClass = top.severity === 'critical' ? 'ai-live-signal--critical' : 'ai-live-signal--warning';
  return `<details class="ai-live-signal ${severityClass}">
  <summary class="ai-live-signal-summary">
    <span class="ai-live-signal-icon">${top.severity === 'critical' ? '⚠' : '↕'}</span>
    <span class="ai-live-signal-label">${t('ai.diagOverride.label')}</span>
    <span class="ai-live-signal-headline">${esc(truncateAIText(top.title || metricLabel, 80))}</span>
  </summary>
  <div class="ai-live-signal-body">
    <p>${bodyText}</p>
    <a class="ai-live-signal-link" data-tab-target="explore">${t('ai.anomaly.viewExplore')}</a>
  </div>
</details>`;
}

/**
 * One-liner staleness note below the AI briefing.
 * Only shown when data lag exceeds the staleDataWarningDays threshold.
 */
function _buildAIStalenessNote(meta, aiResultMeta) {
  const lagDays = meta?.dataLagDays;
  if (!lagDays || lagDays <= COCKPIT_UX.staleDataWarningDays) {
    return '';
  }
  // If the forecast was generated recently, the lag is less material — suppress
  const forecastAge = aiResultMeta?.generatedAt
    ? Math.floor((Date.now() - new Date(aiResultMeta.generatedAt).getTime()) / 86400000)
    : lagDays;
  if (forecastAge <= COCKPIT_UX.staleDataWarningDays) {
    return '';
  }
  return `<div class="ai-staleness-note" role="note">
  <span class="ai-staleness-text">${t('ai.staleness.strip', { days: lagDays })}</span>
  <button class="ai-staleness-link" data-action="triggerRefresh">${t('ai.staleness.refresh')}</button>
</div>`;
}

/** Inline text truncation for AI banner copy — keeps headlines concise. */
function truncateAIText(str, max) {
  if (!str || str.length <= max) {
    return str || '';
  }
  return str.slice(0, max - 1) + '\u2026';
}

export function buildAIView(d) {
  const {
    aiEngineStatus,
    contentRewrites,
    aiForecasts,
    aiResultMeta,
    kpis,
    siteStats,
    ranked,
    contentInsights,
    contentAudit,
    payloadMeta,
  } = d;
  const anomalyResults = d.anomalyResults || null;
  const diagnosis = d.diagnosis || null;
  const meta = d.meta || null;
  const aiProvenance = getAIProvenanceLabel(payloadMeta, aiForecasts, aiResultMeta);

  // ── XRAY-019: resolve feature flags and emit rollout metrics ─────────
  const xrayFlags = d.xrayFlags || {};
  const showProvenanceUi = isXrayFlagEnabled(xrayFlags, COCKPIT_XRAY_FLAG_KEYS.PROVENANCE_UI);
  const emitRolloutMetrics = isXrayFlagEnabled(xrayFlags, COCKPIT_XRAY_FLAG_KEYS.ROLLOUT_METRICS);
  const telemetry = getRenderTelemetry(d);

  if (emitRolloutMetrics && telemetry) {
    // Record whether provenance chips rendered or were suppressed
    if (showProvenanceUi) {
      recordRolloutEvent(telemetry, ROLLOUT_EVENTS.PROVENANCE_CHIP_RENDERED, {
        source: aiProvenance.source,
      });
    } else {
      recordRolloutEvent(telemetry, ROLLOUT_EVENTS.PROVENANCE_CHIP_SUPPRESSED, {
        source: aiProvenance.source,
      });
    }
    // Record AI content vs deterministic fallback rate
    if (aiProvenance.source === 'deterministic-fallback') {
      recordRolloutEvent(telemetry, ROLLOUT_EVENTS.AI_FALLBACK_SERVED, {
        synthesized: Boolean(aiForecasts?.synthesized),
      });
    } else if (aiProvenance.source === 'ai-or-hybrid') {
      recordRolloutEvent(telemetry, ROLLOUT_EVENTS.AI_CONTENT_SERVED, {
        hasBriefing: Boolean(aiForecasts?.situation),
        hasPredictions: Boolean(aiForecasts?.predictions?.length),
      });
    }
  }
  const showUpgrade = aiEngineStatus?.showUpgradePrompt;
  const aiActionsEnabled = hasAIAccess(aiEngineStatus);
  const aiDisabledTooltip = esc(getAIDisabledTooltip(aiEngineStatus));
  const aiChatDisabledAttr = aiActionsEnabled ? '' : `disabled title="${aiDisabledTooltip}"`;
  const aiSuggestionDisabledAttr = aiChatDisabledAttr;
  const aiActionHelpText = getAIAccessHelpText(aiEngineStatus);
  const aiActionHelpHtml = aiActionsEnabled
    ? ''
    : `<p class="help-text">${esc(aiActionHelpText)}</p>`;
  const aiChatHelpHtml = aiActionsEnabled
    ? ''
    : `<p class="help-text help-text-padded">${esc(aiActionHelpText)}</p>`;
  const aiChatPlaceholder = aiActionsEnabled
    ? "Ask about your site's SEO..."
    : isAIAccessBlocked(aiEngineStatus)
      ? COCKPIT_AI_COPY.ACCESS_REQUIRED_INPUT_PLACEHOLDER
      : COCKPIT_AI_COPY.OFFLINE_INPUT_PLACEHOLDER;
  const rewriteGenerateAttr = aiActionsEnabled
    ? 'title="Re-runs the AI with your latest ranking and CTR data."'
    : `disabled title="${aiDisabledTooltip}"`;
  const rewriteReviewDisabledAttr = aiActionsEnabled ? '' : `disabled title="${aiDisabledTooltip}"`;
  const forecastRefreshAttr = aiActionsEnabled
    ? 'title="Refresh from cache"'
    : `disabled title="${aiDisabledTooltip}"`;
  const forecastLoadAttr = aiActionsEnabled
    ? 'title="Load cached forecasts"'
    : `disabled title="${aiDisabledTooltip}"`;
  const forecastGenerateAttr = aiActionsEnabled ? '' : `disabled title="${aiDisabledTooltip}"`;
  const aiStatusText = aiActionsEnabled
    ? formatAICopy(COCKPIT_AI_COPY.STATUS_CONNECTED, {
      count: (aiEngineStatus?.capabilities || []).length,
    })
    : isAIAccessBlocked(aiEngineStatus)
      ? COCKPIT_AI_COPY.STATUS_ACCESS_REQUIRED
      : COCKPIT_AI_COPY.STATUS_OFFLINE;

  if (!aiEngineStatus?.available) {
    const upgradeHtml = showUpgrade
      ? `
  <section class="ai-upgrade-section">
    <div class="ai-credits-exhausted-card">
      <h3 class="ai-credits-exhausted-title">AI Credits Exhausted</h3>
      <p class="ai-credits-exhausted-body">Your AI analysis credits have been used. Upgrade your plan to continue receiving AI-powered insights.</p>
      <a href="/upgrade" class="ai-credits-exhausted-cta">Upgrade Plan</a>
    </div>
  </section>`
      : '';
    return `<!-- ═══════ AI VIEW ═══════ -->
<main class="view view-ai" id="view-ai" role="tabpanel" aria-labelledby="tab-ai" aria-hidden="true">
  <div class="view-shell">
  <section class="ai-header-section">
    <div class="ai-header-card">
      <div class="ai-header-icon">⬡</div>
      <div class="ai-header-info">
        <h2>AI Engine</h2>
        <p class="help-text">${showUpgrade ? 'AI credits exhausted — upgrade to restore AI analysis' : 'AI Engine is offline — content analysis and chat are unavailable'}</p>
      </div>
      <span class="ai-live-dot ai-offline"></span>
    </div>
  </section>
  ${upgradeHtml}
  </div>
</main>`;
  }

  // Build capabilities chip list
  const _capCount = aiEngineStatus?.capabilities?.length || 0;
  const capabilitiesHtml =
    _capCount > 0
      ? `<details class="ai-caps-details">
    <summary class="ai-caps-summary">${_capCount} capabilities active ▸</summary>
    <div class="ai-capabilities">
      ${aiEngineStatus.capabilities
        .map((c) => {
          const capName = typeof c === 'string' ? c : c.name || c.id || 'unknown';
          return `<span class="ai-cap-chip">${esc(capName)}</span>`;
        })
        .join('')}
    </div>
  </details>`
      : '';

  // Build content rewrites
  const rewritesHtml = contentRewrites?.rewrites?.length
    ? contentRewrites.rewrites
      .map((rw) => {
        const path = (rw.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
        const titleStr = rwStr(rw.title);
        const descStr = rwStr(rw.description);
        const confPct = rw.confidence
          ? Math.round(rw.confidence > 1 ? rw.confidence : rw.confidence * 100)
          : 0;

        let html = `<div class="ai-rewrite-card-full">
      <div class="ai-rw-url-full">${rw.url ? `<a href="${esc(rw.url)}" target="_blank" rel="noopener">${esc(path)}</a>` : esc(path)}</div>`;

        if (titleStr) {
          html += `<div class="ai-rw-field">
        <div class="ai-rw-column">
          <span class="ai-rw-label">Current</span>
          <div class="ai-rw-before">${esc(rwStr(rw.originalTitle) || rwStr(rw.currentTitle) || '—')}</div>
        </div>
        <div class="ai-rw-column">
          <span class="ai-rw-label">Suggested</span>
          <div class="ai-rw-after">${esc(titleStr)}</div>
          <button class="copy-btn-labeled" data-action="callFnWithEl" data-fn="copyText" data-arg1="${esc(titleStr)}">Copy title</button>
        </div>
      </div>`;
        }

        if (descStr) {
          html += `<div class="ai-rw-field">
        <div class="ai-rw-column">
          <span class="ai-rw-label">Current</span>
          <div class="ai-rw-before">${esc(rwStr(rw.originalDescription) || rwStr(rw.currentDescription) || '—')}</div>
        </div>
        <div class="ai-rw-column">
          <span class="ai-rw-label">Suggested</span>
          <div class="ai-rw-after">${esc(descStr)}</div>
          <button class="copy-btn-labeled" data-action="callFnWithEl" data-fn="copyText" data-arg1="${esc(descStr)}">Copy description</button>
        </div>
      </div>`;
        }

        if (rw.reasoning) {
          html += `<div class="ai-rw-reasoning"><strong>AI Reasoning:</strong> ${esc(rwStr(rw.reasoning))}</div>`;
        }

        if (confPct > 0) {
          html += `<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ${confPct}%"></span> ${confPct}% confidence</div>`;
        }

        html += `</div>`;
        return html;
      })
      .join('')
    : '<div class="empty-state-card"><span class="empty-icon">⬡</span><p>No content rewrites yet.</p><p class="help-text">Click "Generate New Rewrites" to have the AI Engine optimize your page titles and descriptions.</p></div>';

  // Build forecasts
  const forecastsHtml = aiForecasts?.predictions?.length
    ? (() => {
      let html = '';

      if (aiForecasts.overallOutlook) {
        html += `<div class="ai-fc-outlook">
        <span class="ai-fc-outlook-icon">⬡</span>
        <p>${esc(aiForecasts.overallOutlook)}</p>
      </div>`;
      }

      html += `<div class="ai-forecast-grid">`;
      html += aiForecasts.predictions
        .slice(0, 6)
        .map((f) => {
          const pct = Number.isFinite(f.changePercent) ? f.changePercent : 0;
          const isGood = f.invertSentiment ? pct <= 0 : pct >= 0;
          const changeClass = isGood ? 'positive' : 'negative';
          const suffix = f.displaySuffix || '';
          const fmtVal = (v) => (v != null ? v.toLocaleString() + suffix : '—');
          const confPct = f.confidence
            ? Math.round(f.confidence > 1 ? f.confidence : f.confidence * 100)
            : 0;

          let fHtml = `<div class="ai-forecast-card">
        <div class="ai-fc-metric">${esc(f.metric || f.keyword || 'Traffic')}</div>
        <div class="ai-fc-values">
          <span class="ai-fc-current">${fmtVal(f.currentValue)}</span>
          <span class="ai-fc-arrow">→</span>
          <span class="ai-fc-predicted">${fmtVal(f.predictedValue)}</span>
        </div>
        <div class="ai-fc-change ${changeClass}">
          ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% predicted${f.invertSentiment && pct > 0 ? ' ⚠' : ''}
        </div>`;

          if (confPct > 0) {
            fHtml += `<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ${confPct}%"></span> ${confPct}% confidence</div>`;
          }

          if (f.reasoning) {
            fHtml += `<div class="ai-fc-reasoning">${esc(f.reasoning)}</div>`;
          }

          fHtml += `</div>`;
          return fHtml;
        })
        .join('');
      html += `</div>`;

      if (aiForecasts.risks?.length || aiForecasts.opportunities?.length) {
        html += `<div class="ai-fc-signals">`;

        if (aiForecasts.risks?.length) {
          html += `<div class="ai-fc-signal-group">
          <h4 class="ai-fc-signal-heading ai-fc-risks-heading">⚠ Risks</h4>
          <ul class="ai-fc-signal-list">${aiForecasts.risks.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        </div>`;
        }

        if (aiForecasts.opportunities?.length) {
          html += `<div class="ai-fc-signal-group">
          <h4 class="ai-fc-signal-heading ai-fc-opps-heading">✦ Opportunities</h4>
          <ul class="ai-fc-signal-list">${aiForecasts.opportunities.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
        </div>`;
        }

        html += `</div>`;
      }

      const summaryText = getForecastSummaryText(aiForecasts);
      if (summaryText) {
        html += `<div class="ai-forecast-summary"><strong>Summary:</strong> ${esc(summaryText)}</div>`;
      }

      return html;
    })()
    : `<div class="empty-state-card">
    <div class="empty-state-icon">📈</div>
    <h3 class="empty-state-heading">7-day visitor predictions with confidence ranges</h3>
    <p class="empty-state-body">AI-powered forecasts help you anticipate trends and plan content calendar adjustments.</p>
    <button class="empty-state-cta" data-action="generateForecasts" ${forecastGenerateAttr}>Generate forecasts →</button>
  </div>`;

  const rewritesHtmlWithAccessState = rewritesHtml
    .replace(
      /(<button class="rw-accept-btn"[^>]*data-action="callFn"[^>]*data-fn="acceptRewrite"[^>]*data-arg1="[^"]+")>/g,
      `$1 ${rewriteReviewDisabledAttr}>`
    )
    .replace(
      /(<button class="rw-reject-btn"[^>]*data-action="callFn"[^>]*data-fn="rejectRewrite"[^>]*data-arg1="[^"]+")>/g,
      `$1 ${rewriteReviewDisabledAttr}>`
    );

  const liveSignalBanner = _buildAILiveSignalBanner(anomalyResults);
  const stalenessNote = _buildAIStalenessNote(meta, aiResultMeta);

  return `<!-- ═══════ AI VIEW ═══════ -->
<main class="view view-ai" id="view-ai" role="tabpanel" aria-labelledby="tab-ai" aria-hidden="true">
  <div class="view-shell">

  ${liveSignalBanner}

  <!-- AI Briefing (compact, at very top) -->
  <!-- AI Outlook Skeleton (shown initially, replaced by content) -->
  <div id="ai-outlook-skeleton" class="skeleton-container">
    <section class="ai-briefing-section">
      <div class="skeleton-card ai-briefing-skeleton">
        <div class="skeleton-header">
          <div class="skeleton-avatar small"></div>
          <div class="skeleton-title"></div>
          <div class="skeleton-badge"></div>
        </div>
        <div class="skeleton-content">
          <div class="skeleton-line"></div>
          <div class="skeleton-line medium"></div>
          <div class="skeleton-line short"></div>
        </div>
        <div class="skeleton-details">
          <div class="skeleton-line"></div>
          <div class="skeleton-line medium"></div>
        </div>
      </div>
    </section>
  </div>
  
  <!-- ── Step 1: Briefing — read what the AI found ─────────────────── -->
  <div class="ai-workflow-step" role="presentation">
    <span class="ai-workflow-step-label">01 · Briefing</span>
  </div>

  <!-- AI Outlook: rendered SSR-visible (no JS required to see it) -->
  <div id="ai-outlook-container">
    ${buildAIOutlookBriefing(aiForecasts, kpis, siteStats, ranked, aiProvenance, showProvenanceUi)}
  </div>
  ${stalenessNote}

  <!-- ── Step 2: Ask — interact with AI chat ──────────────────────── -->
  <div class="ai-workflow-step" role="presentation">
    <span class="ai-workflow-step-label">02 · Ask AI</span>
  </div>

  <!-- AI Chat (prominent, 50% viewport height) -->
  <section class="ai-chat-section ai-chat-primary">
    <div class="ai-credit-indicator">
      <span id="ai-credit-balance" class="text-muted"></span>
    </div>
    <div class="ai-chat-container" id="ai-chat-container">
      <div class="ai-chat-messages" id="ai-chat-messages">
        <!-- Proactive message will be added dynamically on tab activation -->
      </div>
      <div class="ai-chat-input-area">
        <input type="text" class="ai-chat-input" id="ai-chat-input" placeholder="${esc(aiChatPlaceholder)}" data-keydown-action="callFnWithElAndEvent" data-fn="sendAIChatOnEnter" ${aiChatDisabledAttr}>
        <button class="ai-chat-send" data-action="sendAIChat" ${aiChatDisabledAttr}>Send</button>
      </div>
      <div class="ai-chat-suggestions">
        <button class="ai-suggest-chip" data-action="callFn" data-fn="askAISuggestion" data-arg1="What are my biggest SEO opportunities right now?" ${aiSuggestionDisabledAttr}>Biggest opportunities</button>
        <button class="ai-suggest-chip" data-action="callFn" data-fn="askAISuggestion" data-arg1="Which pages should I optimize first for better rankings?" ${aiSuggestionDisabledAttr}>Pages to optimize</button>
        <button class="ai-suggest-chip" data-action="callFn" data-fn="askAISuggestion" data-arg1="What content strategy would improve my click-through rate?" ${aiSuggestionDisabledAttr}>Improve CTR</button>
        <button class="ai-suggest-chip" data-action="callFn" data-fn="askAISuggestion" data-arg1="Are there any technical SEO issues I should address?" ${aiSuggestionDisabledAttr}>Technical issues</button>
        <button class="ai-suggest-chip" data-action="callFn" data-fn="askAISuggestion" data-arg1="What changed this week in my search performance?" ${aiSuggestionDisabledAttr}>What changed this week?</button>
        <button class="ai-suggest-chip" data-action="callFn" data-fn="askAISuggestion" data-arg1="What's my single biggest lever right now for improving search visibility?" ${aiSuggestionDisabledAttr}>What's my single biggest lever right now?</button>
      </div>
      ${aiChatHelpHtml}
    </div>
  </section>

  <!-- ── Step 3: Apply — use AI tools to improve your site ─────────── -->
  <div class="ai-workflow-step" role="presentation">
    <span class="ai-workflow-step-label">03 · Apply</span>
  </div>

  <!-- AI Content Rewrites (below the fold) -->
  ${sectionGate(
    'aiContentRewrites',
    d,
    () => `<section class="ai-rewrites-full-section">
    <h3 class="subsection-heading">Content Rewrites <span class="ai-badge">⬡ AI Engine</span></h3>
    <p class="section-desc">AI-generated title and description rewrites based on search intent analysis and keyword data.</p>
    <div class="ai-rewrites-controls">
        <button 
        class="btn-small" 
        data-action="generateContentRewrites" 
        ${rewriteGenerateAttr}
      >
        Generate fresh suggestions
      </button>
    </div>
    ${aiActionHelpHtml}
    <div class="ai-rewrites-list" id="ai-rewrites-list">
      ${rewritesHtmlWithAccessState}
    </div>
  </section>`,
    {
      lockedText:
        'AI content rewrites require a Pro plan. Upgrade to unlock AI-powered title and description suggestions.',
      emptyHtml: `<section class="ai-preview-section">
  <h3 class="subsection-heading">Content Rewrites <span class="ai-badge">⬡ Pro Feature</span></h3>
  <div class="ai-feature-preview">
    <div class="ai-preview-icon">✏️</div>
    <h4 class="ai-preview-heading">AI rewrites titles and descriptions to win more clicks</h4>
    <p class="ai-preview-body">Once you upgrade, the AI engine scans your top search pages and suggests optimised meta titles and descriptions — each one tuned to the exact queries already bringing you impressions.</p>
    <ul class="ai-preview-bullets">
      <li>✓ Rewrite suggestions for every page with impressions</li>
      <li>✓ Before / after comparison with projected CTR lift</li>
      <li>✓ One-click apply or export to your editor</li>
    </ul>
    <a href="/my/billing" class="ai-preview-cta">Unlock Content Rewrites →</a>
  </div>
</section>`,
    }
  )}

  <!-- Schema Markup Generator + Content Depth (collapsed when both empty) -->
  ${(() => {
      const schemaState = d.appState?.sections?.aiSchemaGenerator;
      const depthState = d.appState?.sections?.aiContentDepth;
      const schemaHtml = sectionGate(
        'aiSchemaGenerator',
        d,
        () => buildSchemaGeneratorSection(contentInsights, contentAudit, aiEngineStatus),
        {
          lockedText: 'Schema markup generation requires a Pro plan.',
          emptyHtml: `<section class="ai-preview-section">
  <h3 class="subsection-heading">Schema Markup Generator <span class="ai-badge">⧡ Pro Feature</span></h3>
  <div class="ai-feature-preview">
    <div class="ai-preview-icon">🧾</div>
    <h4 class="ai-preview-heading">Auto-generate schema that earns rich results</h4>
    <p class="ai-preview-body">The AI reads your page content and produces valid JSON-LD structured data — Article, FAQ, Product, BreadcrumbList — ready to paste. Rich results get more clicks at the same ranking position.</p>
    <ul class="ai-preview-bullets">
      <li>✓ Schema generated per page from live content audit</li>
      <li>✓ Google Rich Results Test validation built in</li>
      <li>✓ Copy to clipboard or download as a snippet</li>
    </ul>
    <a href="/my/billing" class="ai-preview-cta">Unlock Schema Generator →</a>
  </div>
</section>`,
        }
      );
      const depthHtml = sectionGate(
        'aiContentDepth',
        d,
        () => buildContentDepthSection(contentInsights, contentAudit),
        {
          lockedText: 'Content depth analysis requires a Pro plan.',
          emptyHtml: `<section class="ai-preview-section">
  <h3 class="subsection-heading">Content Depth Analysis <span class="ai-badge">⧡ Pro Feature</span></h3>
  <div class="ai-feature-preview">
    <div class="ai-preview-icon">📊</div>
    <h4 class="ai-preview-heading">See exactly where your content falls short of the top result</h4>
    <p class="ai-preview-body">We score each page against the top-ranking pages for its target queries — word count, topical coverage, heading structure, internal links. You get a prioritised list of gaps to close.</p>
    <ul class="ai-preview-bullets">
      <li>✓ Per-page depth score vs. SERP average</li>
      <li>✓ Missing entities and subtopics surfaced automatically</li>
      <li>✓ Prioritised by traffic opportunity</li>
    </ul>
    <a href="/my/billing" class="ai-preview-cta">Unlock Content Depth →</a>
  </div>
</section>`,
        }
      );
      // If both are empty (first-visit free tier), the individual preview cards already render above
      // so we just return them combined rather than a generic placeholder
      if (schemaState === 'empty' && depthState === 'empty') {
        return schemaHtml + depthHtml;
      }
      return schemaHtml + depthHtml;
    })()}

  <!-- ── Step 4: Monitor — forecasts and outcome tracking ───────────── -->
  <div class="ai-workflow-step" role="presentation">
    <span class="ai-workflow-step-label">04 · Monitor</span>
  </div>

  <!-- AI Forecasts -->
  ${sectionGate(
      'aiForecasts',
      d,
      () => `<section class="ai-forecast-section">
    <h3 class="subsection-heading">AI Visitor Forecasts <span class="ai-badge">⬡ Predictive</span></h3>
    <p class="section-desc">AI-powered predictions for your search visitors based on current trends, seasonality, and optimization potential.</p>
    ${aiForecasts && (aiForecasts.predictions?.length || aiForecasts.overallOutlook)
          ? `<div class="ai-forecast-meta">
        <span class="ai-forecast-sync">✓ ${esc(aiProvenance.sourceLabel)} · ${esc(aiProvenance.freshnessLabel)}</span>
        <button class="btn-small-ghost" data-action="loadForecasts" ${forecastRefreshAttr}>
          📥 Refresh
        </button>
      </div>`
          : `<div class="ai-forecast-controls">
        <button class="btn-small" data-action="loadForecasts" ${forecastLoadAttr}>
          📥 Refresh Forecasts
        </button>
      </div>`
        }
    ${aiActionHelpHtml}
    <div class="ai-forecast-container" id="ai-forecast-container">
      ${forecastsHtml}
    </div>
  </section>`,
      {
        lockedText:
          'AI visitor forecasts require a Pro plan. Upgrade to unlock predictive analytics.',
        emptyHtml: `<section class="ai-preview-section">
  <h3 class="subsection-heading">AI Visitor Forecasts <span class="ai-badge">⬡ Pro Feature</span></h3>
  <div class="ai-feature-preview">
    <div class="ai-preview-icon">📈</div>
    <h4 class="ai-preview-heading">Know next week's traffic before it happens</h4>
    <p class="ai-preview-body">AI forecasts predict your next 7 days of visitor volume using your historical trend, seasonality patterns, and the impact of recent optimisations. Know whether to expect a dip before it hits.</p>
    <ul class="ai-preview-bullets">
      <li>✓ 7-day visitor predictions with confidence ranges</li>
      <li>✓ Seasonality and trend decomposition built in</li>
      <li>✓ Auto-refreshes daily — always forward-looking</li>
    </ul>
    <a href="/my/billing" class="ai-preview-cta">Unlock Forecasts →</a>
  </div>
</section>`,
      }
    )}

  <!-- AI Engine Status (minimal, bottom of tab) -->
  <section class="ai-status-minimal">
    <div class="ai-status-card">
      <span class="ai-status-icon">⬡</span>
      <span class="ai-status-text">${esc(aiStatusText)}</span>
      ${capabilitiesHtml}
    </div>
  </section>

  </div>
</main>`;
}
