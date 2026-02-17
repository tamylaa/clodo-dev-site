/**
 * Pulse View Component — Glanceable overview with expandable depth
 * Progressive disclosure: Layer 1 (always visible) + Layer 2 (expandable)
 */

import { esc, rwStr, truncate } from '../utils/escaping.mjs';
import {
  formatCTR,
  formatTrendArrow,
  formatTrendWord,
  formatTrendColor,
  formatHealthExplain,
  formatGreeting,
  formatDynamicGreeting,
  formatJourneyStrength,
  formatJourneyNarrative,
} from '../utils/formatters.mjs';
import {
  getMissedClicks,
  getContentAuditSummary,
  getRankedSummary,
  getJourneyLensData,
} from '../utils/data-helpers.mjs';
import {
  renderKPICard,
  renderPriorityCard,
} from '../utils/component-renderers.mjs';

export function buildPulseView(d) {
  const {
    health,
    kpis,
    ranked,
    quickWins,
    progress,
    meta,
    siteStats,
    keywordTrends,
    verdict,
    findings,
    contentAudit,
    contentRewrites,
    aiEngineStatus,
    aiForecasts,
    impactData,
    kpiTrend,
    wowDeltas,
    geoOpportunities,
    intentAnalysis,
    pageData,
    pageSpeed,
  } = d;

  // Top 3 priorities for display
  const top3 = ranked.slice(0, 3);
  const rest = ranked.slice(3);

  // Helper data
  const hour = new Date().getHours();
  const greeting = formatGreeting(hour);
  const dynamicGreeting = formatDynamicGreeting(hour, kpis, ranked, wowDeltas, meta);
  const healthExplain = formatHealthExplain(health.score);
  const trendArrow = formatTrendArrow(siteStats.trafficTrend);
  const trendWord = formatTrendWord(siteStats.trafficTrend);
  const trendColor = formatTrendColor(siteStats.trafficTrend);
  const missedClicks = getMissedClicks(kpis);
  const { contentIssueCount } = getContentAuditSummary(contentAudit);
  const { activeCount, completedCount, readyCount } = getRankedSummary(ranked);

  // Journey lens (removed from Pulse view)
  // const journeyData = getJourneyLensData(intentAnalysis);
  // const totalIntentQueries = journeyData.totalIntentQueries;
  // const mismatches = intentAnalysis?.intentMismatches || [];
  // const highValueQueries = intentAnalysis?.highValueQueries || (intentAnalysis?.queries?.filter((q) => (q.businessValue || 0) >= 7) || []);
  // const journeyStrength = formatJourneyStrength(journeyData.bottomFunnel, journeyData.topFunnel);
  // const journeyNarrative = formatJourneyNarrative(journeyStrength);

  // ─ LAYER 1: The 5-Second Scan ─
  const pulseLayer1 = `
  <!-- ─── LAYER 1: The 5-Second Scan ─── -->

  <!-- Hero: Greeting + Site context + Health -->
  <section class="pulse-hero">
    <div class="hero-greeting">
      <h1>${dynamicGreeting}</h1>
      <div class="narrative-block">
        <div class="narrative-line">${kpis.impressions.toLocaleString()} people searched for what you offer recently.</div>
        <div class="narrative-line">${kpis.clicks.toLocaleString()} chose you.</div>
        <div class="narrative-line" title="Estimated untapped potential: additional clicks if your CTR reached a 5% industry benchmark (your current CTR: ${(kpis.ctr || 0).toFixed(1)}%)">${missedClicks.toLocaleString()} could have, but didn't. <span class="trend-indicator" style="color:${trendColor}">${trendArrow} ${trendWord}</span></div>
        <div class="narrative-meta">Based on ${meta.dateRange ? esc(meta.dateRange) : esc(meta.timestamp)}</div>
      </div>
    </div>
    <div class="trend-indicator-area">
      <div class="trend-indicator">
        <span class="trend-arrow">${trendArrow}</span>
        <span class="trend-status">${trendWord}</span>
        <a href="#" class="trend-explore-link" onclick="switchView('explore', 'traffic-trend')" title="View detailed trends">◈</a>
      </div>
      <p class="trend-explain">${trendWord === 'Growing' ? 'Your search visibility is improving — keep up the good work!' : trendWord === 'Declining' ? 'Your search traffic is declining. Check the Action tab for priorities to fix.' : 'Your search performance is stable. Monitor trends and optimize when ready.'}</p>
    </div>
  </section>

  <!-- KPI Strip -->
  <section class="kpi-strip">
    ${renderKPICard('People Who Chose You', kpis.clicks, kpis.clicksDelta, '', 'People who clicked your search result instead of competitors. Good: 50+ daily. Moves when: titles and descriptions match what searchers expect to find.')}
    ${renderKPICard('People Who Saw You', kpis.impressions?.toLocaleString() || '0', null, '', 'People who saw your result while searching. Good: 1,000+ daily for established sites. Moves when: you rank higher for relevant searches.', '', "switchView('explore', 'traffic-trend')")}
    ${renderKPICard('Chose You Rate', formatCTR(kpis.ctr), kpis.ctrDelta, '', 'How often people who see your result actually click it. Industry average for informational content: 2–5%. Yours: ' + (kpis.ctr || 0).toFixed(1) + '%. Moves when: you rewrite titles and descriptions to match what searchers expect.', '', "switchView('explore', 'traffic-trend')")}
    ${renderKPICard('How Visible', kpis.position ? kpis.position.toFixed(1) : '—', kpis.positionDelta, 'lower-better', 'Your average position across all searches. Good: below 3.0 (top 3 results). Moves when: content quality and backlinks improve.')}
    ${kpis.potential > 0 ? renderKPICard('Untapped Potential', '+' + kpis.potential, null, '', 'Additional people who would choose you if your almost-top-3 keywords reached the top. Good: any positive number. Moves when: you optimize those near-miss keywords.') : ''}
    ${siteStats.cfVisitors > 0 ? renderKPICard('People Who Already Know You', siteStats.cfVisitors.toLocaleString(), null, '', 'People who came directly to your site or via referral links. Good: growing steadily. Moves when: your brand recognition and referral traffic increase.') : ''}
    ${siteStats.cfCacheHitRate > 0 ? renderKPICard('Page Speed', (siteStats.cfCacheHitRate * 100).toFixed(0) + '%', null, '', 'How often your pages load instantly from cache. Good: 80%+. Moves when: you optimize caching and reduce server response time. Cache hit rate: ' + (siteStats.cfCacheHitRate * 100).toFixed(0) + '%', 'Cache hit rate') : ''}
  </section>

  <!-- Mini Trend Chart (always visible in Layer 1) -->
  ${kpiTrend?.hasData && kpiTrend.days.length >= 3 ? `
  <!-- Mini Trend Chart Skeleton (shown initially, replaced by content) -->
  <div id="mini-trend-skeleton" class="skeleton-container" style="display: block;">
    <section class="mini-trend-section">
      <div class="skeleton-chart">
        <div class="skeleton-chart-bars">
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
          <div class="skeleton-bar"></div>
        </div>
      </div>
      <div class="mini-trend-legend">
        <span class="mtl-item"><span class="mtl-dot" style="background:var(--skeleton)"></span> Loading...</span>
        <span class="mtl-item"><span class="mtl-dot" style="background:var(--skeleton)"></span> Loading...</span>
        <span class="mtl-period">Loading...</span>
      </div>
    </section>
  </div>
  
  <!-- Mini Trend Chart Container (hidden initially, shown after loading) -->
  <div id="mini-trend-container" style="display: none;">
    <section class="mini-trend-section">
      <div class="mini-trend-chart" id="mini-trend-chart"></div>
      <div class="mini-trend-legend">
        <span class="mtl-item"><span class="mtl-dot" style="background:var(--accent)"></span> Clicks</span>
        <span class="mtl-item"><span class="mtl-dot" style="background:var(--sev-medium)"></span> Impressions ÷10</span>
        <span class="mtl-item mtl-period">${kpiTrend.days.length} days</span>
      </div>
    </section>
  </div>` : ''}

  <!-- Week-over-Week Comparison -->
  ${wowDeltas ? buildWowStrip(wowDeltas) : ''}

  <!-- Top Priority -->
  <section class="priorities">
    <h2 class="section-heading">
      What to Fix Next
      <span class="help-text">${ranked.length} opportunities — ranked by how many more people will choose you</span>
    </h2>
    ${ranked.length === 0 ? '<div class="empty-state-card"><span class="empty-icon">🎉</span><p>No gaps found — people searching for what you offer are finding you and clicking through. Keep doing what you\'re doing.</p></div>' : ''}
    
    <!-- Priority Cards Skeleton (shown initially, replaced by content) -->
    <div id="priority-card-skeleton" class="skeleton-container" style="display: block;">
      <div class="skeleton-card priority-skeleton">
        <div class="skeleton-header">
          <div class="skeleton-avatar"></div>
          <div class="skeleton-title"></div>
        </div>
        <div class="skeleton-content">
          <div class="skeleton-line"></div>
          <div class="skeleton-line short"></div>
        </div>
        <div class="skeleton-actions">
          <div class="skeleton-button"></div>
          <div class="skeleton-button small"></div>
        </div>
      </div>
    </div>
    
    <!-- Priority Cards Container (hidden initially, shown after loading) -->
    <div id="priority-cards-container" style="display: none;">
      ${ranked.length > 0 ? renderPriorityCard(ranked[0], 0, true) : ''}
    </div>
  </section>

  <!-- Impact Check-ins -->
  ${impactData?.checkIns?.length > 0 ? `
  <section class="impact-checkins">
    <h2 class="section-heading">📊 Results Check-in</h2>
    ${impactData.checkIns.map(checkIn => `
      <div class="checkin-card" data-checkin-id="${checkIn.id}" data-days="${checkIn.daysAfter}">
        <div class="checkin-header">
          <span class="checkin-icon">${checkIn.success ? '✅' : checkIn.daysAfter >= 14 ? '⏳' : '📊'}</span>
          <h3 class="checkin-title">${checkIn.daysAfter} days since "${esc(checkIn.title)}"</h3>
        </div>
        <div class="checkin-body">
          <p class="checkin-message">${checkIn.message}</p>
          ${checkIn.metrics ? `
            <div class="checkin-metrics">
              ${checkIn.metrics.map(metric => `
                <div class="metric-item">
                  <span class="metric-label">${esc(metric.label)}:</span>
                  <span class="metric-values">
                    <span class="metric-before">${esc(metric.before)}</span>
                    <span class="metric-arrow">→</span>
                    <span class="metric-after ${metric.improved ? 'improved' : 'unchanged'}">${esc(metric.after)}</span>
                    ${metric.change ? `<span class="metric-change">(${metric.change})</span>` : ''}
                  </span>
                </div>
              `).join('')}
            </div>
          ` : ''}
          ${checkIn.recommendation ? `<p class="checkin-recommendation">${esc(checkIn.recommendation)}</p>` : ''}
        </div>
        <div class="checkin-actions">
          <button class="btn btn-secondary" onclick="dismissCheckIn('${checkIn.id}')">Got it</button>
          ${checkIn.applyToSimilar ? `<button class="btn btn-primary" onclick="applyToSimilar('${checkIn.id}', '${esc(checkIn.recommendation || '')}')">Apply to Similar</button>` : ''}
        </div>
      </div>
    `).join('')}
  </section>` : ''}

  <!-- Progress — Ambient Indicator -->
  <section class="progress-ambient">
    <a href="#view-action" class="progress-link" onclick="switchView('action', 'filter-ready')">
      <div class="progress-bar-mini">
        <div class="progress-bar-bg">
          <div class="progress-bar-fill" style="width:${Math.round((completedCount / (readyCount + activeCount + completedCount)) * 100) || 0}%"></div>
        </div>
        <span class="progress-pct">${Math.round((completedCount / (readyCount + activeCount + completedCount)) * 100) || 0}%</span>
      </div>
      <div class="progress-numbers">
        ${completedCount}/${readyCount + activeCount + completedCount} priorities →
      </div>
    </a>
  </section>

  <!-- ─── LAYER 2: Dig Deeper ─── -->
  <div class="pulse-layer2">
    <div class="layer2-divider">
      <span class="layer2-label">Dig deeper</span>
    </div>

    <!-- Layer 2 sections moved to other tabs -->

  </div><!-- end pulse-layer2 -->
  `;

  return `
<!-- ═══════════════════════════════════════════════════════════════
     PULSE VIEW — Progressive Disclosure
     Layer 1: Glanceable overview (always visible)
     Layer 2: Dig deeper sections (collapsed by default)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-pulse active" id="view-pulse" role="tabpanel" aria-labelledby="tab-pulse">
${pulseLayer1}
</main>`;
}

// ─────────────────────────────────────────────────────────────
// Helper Builder Functions
// ─────────────────────────────────────────────────────────────

function buildWowStrip(wowDeltas) {
  // Only show metrics with meaningful changes (>5% threshold)
  const signals = [];
  const threshold = 5;

  if (wowDeltas.impressions?.delta != null && Math.abs(wowDeltas.impressions.delta) >= threshold) {
    const color = wowDeltas.impressions.delta > 0 ? 'var(--success)' : 'var(--sev-critical)';
    const arrow = wowDeltas.impressions.delta > 0 ? '↑' : '↓';
    signals.push(`<span style="color:${color}">Impressions ${arrow}${Math.abs(wowDeltas.impressions.delta).toFixed(0)}%</span>`);
  }

  if (wowDeltas.ctr?.delta != null && Math.abs(wowDeltas.ctr.delta) >= threshold) {
    const color = wowDeltas.ctr.delta > 0 ? 'var(--success)' : 'var(--sev-critical)';
    const arrow = wowDeltas.ctr.delta > 0 ? '↑' : '↓';
    signals.push(`<span style="color:${color}">CTR ${arrow}${Math.abs(wowDeltas.ctr.delta).toFixed(0)}%</span>`);
  }

  if (wowDeltas.clicks?.delta != null && Math.abs(wowDeltas.clicks.delta) >= threshold) {
    const color = wowDeltas.clicks.delta > 0 ? 'var(--success)' : 'var(--sev-critical)';
    const arrow = wowDeltas.clicks.delta > 0 ? '↑' : '↓';
    signals.push(`<span style="color:${color}">Clicks ${arrow}${Math.abs(wowDeltas.clicks.delta).toFixed(0)}%</span>`);
  }

  // Position: lower is better, so invert the color logic
  if (wowDeltas.position?.delta != null && Math.abs(wowDeltas.position.delta) >= threshold) {
    const color = wowDeltas.position.delta < 0 ? 'var(--success)' : 'var(--sev-critical)';
    const arrow = wowDeltas.position.delta < 0 ? '↑' : '↓';
    signals.push(`<span style="color:${color}">Rank ${arrow}${Math.abs(wowDeltas.position.delta).toFixed(0)}%</span>`);
  }

  // If no meaningful changes, show stable message
  if (signals.length === 0) {
    return `
  <section class="wow-strip">
    <div class="wow-compact">
      <span style="color:var(--text-tertiary)">→ Stable week. No significant changes.</span>
      <span class="wow-period">vs last week</span>
    </div>
  </section>`;
  }

  return `
  <section class="wow-strip">
    <div class="wow-compact">
      ${signals.join(' · ')}
      <span class="wow-period">vs last week</span>
    </div>
  </section>`;
}

function buildExecutiveSummary(verdict, findings) {
  return `
  <section class="exec-summary-section">
    <h3 class="subsection-heading">Executive Summary</h3>
    <div class="exec-verdict">${verdict}</div>
    ${findings?.length ? `
    <div class="exec-findings">
      ${findings.map(f => `
        <div class="exec-finding">
          <span class="exec-finding-icon">${f.icon || '\u2022'}</span>
          <div><strong>${esc(f.title || '')}</strong><br><span class="exec-finding-detail">${f.detail || ''}</span></div>
        </div>
      `).join('')}
    </div>` : ''}
  </section>`;
}

function buildJourneyLens(journeyData, journeyNarrative, highValueQueries) {
  const { totalIntentQueries, informationalCount, commercialCount, transactionalCount } = journeyData;
  return `
  <section class="journey-lens">
    <h2 class="section-heading">Your User Journey</h2>
    <p class="section-desc">Where in their decision process do people find you? This shapes what content to create next.</p>
    <div class="journey-funnel">
      <div class="jf-stage ${informationalCount > 0 ? 'jf-active' : 'jf-empty'}" style="--stage-pct: ${totalIntentQueries > 0 ? Math.round(informationalCount / totalIntentQueries * 100) : 0}%">
        <div class="jf-bar"><div class="jf-fill jf-awareness"></div></div>
        <div class="jf-label">
          <strong>Awareness</strong>
          <span class="jf-count">${informationalCount} keyword${informationalCount !== 1 ? 's' : ''}</span>
        </div>
        <span class="jf-desc">People learning, researching, asking questions</span>
      </div>
      <div class="jf-stage ${commercialCount > 0 ? 'jf-active' : 'jf-empty'}" style="--stage-pct: ${totalIntentQueries > 0 ? Math.round(commercialCount / totalIntentQueries * 100) : 0}%">
        <div class="jf-bar"><div class="jf-fill jf-consideration"></div></div>
        <div class="jf-label">
          <strong>Consideration</strong>
          <span class="jf-count">${commercialCount} keyword${commercialCount !== 1 ? 's' : ''}</span>
        </div>
        <span class="jf-desc">Comparing options, reading reviews, evaluating</span>
      </div>
      <div class="jf-stage ${transactionalCount > 0 ? 'jf-active' : 'jf-empty'}" style="--stage-pct: ${totalIntentQueries > 0 ? Math.round(transactionalCount / totalIntentQueries * 100) : 0}%">
        <div class="jf-bar"><div class="jf-fill jf-decision"></div></div>
        <div class="jf-label">
          <strong>Decision</strong>
          <span class="jf-count">${transactionalCount} keyword${transactionalCount !== 1 ? 's' : ''}</span>
        </div>
        <span class="jf-desc">Ready to act, buy, sign up, or contact</span>
      </div>
    </div>
    <div class="journey-narrative">
      <span class="jn-icon">🧠</span>
      <p>${journeyNarrative}${highValueQueries.length > 0 ? ' <strong>' + highValueQueries.length + ' high-value keyword' + (highValueQueries.length !== 1 ? 's' : '') + '</strong> where you\'re underperforming — these are decision-stage searches where you should be winning.' : ''}</p>
    </div>
  </section>`;
}

function buildIntentMismatches(mismatches) {
  return `
  <section class="intent-mismatches">
    <h3 class="subsection-heading">⚠️ Journey-Stage Mismatches <span class="count-badge">${mismatches.length}</span></h3>
    <p class="section-desc">Your page answers the wrong question. The user wants one thing, but your page delivers another — that's why they're bouncing.</p>
    <div class="mismatch-list">
      ${mismatches.slice(0, 3).map(m => `
      <div class="mismatch-card">
        <div class="mm-header">
          <span class="mm-query">"${esc(m.query)}"</span>
          <span class="mm-type mm-type-${(m.intent || '').toLowerCase()}">${esc(m.intent || '')}</span>
        </div>
        <div class="mm-explanation">${esc(m.explanation || '')}</div>
        <div class="mm-fix">
          <span class="mm-fix-icon">🛠️</span>
          <span>${esc(m.fix || '')}</span>
        </div>
        ${m.impressions ? `<span class="mm-impact">${m.impressions.toLocaleString()} people search this way</span>` : ''}
      </div>`).join('')}
    </div>
    ${mismatches.length > 3 ? `<button class="show-all-btn" onclick="switchView('explore')">See all ${mismatches.length} mismatches →</button>` : ''}
  </section>`;
}

function buildQuickWins(quickWins) {
  return `
  <section class="quick-wins">
    <h2 class="section-heading">Quick Wins <span class="badge-time">⚡ under 15 min each</span></h2>
    <p class="section-desc">Small changes that can improve your search presence right away.</p>
    <div class="qw-grid">
      ${quickWins.map(qw => `
        <div class="qw-card" data-severity="${qw.severity}">
          <span class="qw-path">${esc(qw.path)}</span>
          <span class="qw-task">${esc(qw.task)}</span>
          <div class="qw-footer">
            <span class="qw-time">⚡ ${esc(qw.time)}</span>
            <button class="qw-go" onclick="startQuickWin('${esc(qw.insightId)}', '${esc(qw.url)}')">Do it →</button>
          </div>
        </div>
      `).join('')}
    </div>
  </section>`;
}

// ═══════════════════════════════════════════════════════════════
// buildHealthBreakdown, buildTrafficTrend, buildKeywordIntelligence,
// buildTopKeywords, buildStrikingDistance, buildHighImpLowCtr,
// buildSiteOverview — migrated to explore-view.mjs (local) and
// card-library.mjs (shared reusable cards)
// ═══════════════════════════════════════════════════════════════

function buildImpactHero(impactData) {
  if (!impactData) return '';
  if (impactData.recentWins?.length) {
    return `
    <section class="impact-hero">
      <div class="impact-hero-header">
        <span class="impact-hero-icon">🏆</span>
        <span class="impact-hero-title">Your Work Is Paying Off</span>
        <span class="impact-hero-subtitle">${impactData.overall.total} actions measured over ${impactData.overall.total > 3 ? 'the last 90 days' : 'recent weeks'}</span>
      </div>
      <div class="impact-hero-kpis">
        <div class="ih-kpi">
          <span class="ih-kpi-value positive">${impactData.overall.successRate}%</span>
          <span class="ih-kpi-label">Success Rate</span>
        </div>
        <div class="ih-kpi">
          <span class="ih-kpi-value positive">${impactData.overall.successful || 0}</span>
          <span class="ih-kpi-label">Proven Wins</span>
        </div>
        <div class="ih-kpi">
          <span class="ih-kpi-value neutral">${impactData.overall.total}</span>
          <span class="ih-kpi-label">Actions Measured</span>
        </div>
        <div class="ih-kpi">
          <span class="ih-kpi-value neutral">${Math.round((impactData.overall.avgConfidence || 0) * 100)}%</span>
          <span class="ih-kpi-label">Avg Confidence</span>
        </div>
      </div>
      <!-- Additional content trimmed for brevity - see original file for full section -->
    </section>`;
  }
  if (impactData.overall?.total > 0) {
    return `
    <section class="impact-hero" style="border-color: color-mix(in srgb, var(--accent) 15%, var(--border));">
      <div class="impact-hero-header">
        <span class="impact-hero-icon">📊</span>
        <span class="impact-hero-title">Impact Measurement Active</span>
      </div>
      <p class="section-desc" style="margin:0">
        ${impactData.overall.total} action${impactData.overall.total !== 1 ? 's' : ''} being tracked.
        ${impactData.overall.successRate}% success rate so far.
        Complete more recommendations — the system measures results at 7, 14, and 28 days automatically.
      </p>
    </section>`;
  }
  return '';
}

function buildContentHealth(contentAudit, contentRewrites, contentIssueCount) {
  if (!contentAudit?.pages?.length && !contentRewrites?.rewrites?.length) {
    return `
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">📝</span>
        <span class="pr-title">Content Health</span>
        <span class="pr-hint">No pages scanned yet</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <section class="content-audit-section">
          <div class="empty-state-card"><p>No pages scanned yet.</p><button class="btn-small" onclick="triggerContentCrawl()">Scan My Pages</button></div>
        </section>
      </div>
    </details>`;
  }
  return `
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">📝</span>
        <span class="pr-title">Content Health</span>
        <span class="pr-hint">${contentAudit?.pages?.length ? contentAudit.pages.length + ' pages scanned' + (contentIssueCount > 0 ? ' · ' + contentIssueCount + ' with issues' : ' · all clean') : ''}${contentRewrites?.rewrites?.length ? (contentAudit?.pages?.length ? ' · ' : '') + contentRewrites.rewrites.length + ' AI rewrites' : ''}</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <!-- Trimmed for brevity - full content in original file -->
      </div>
    </details>`;
}
