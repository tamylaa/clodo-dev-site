/**
 * Cockpit HTML Template — The Visibility Cockpit experience.
 *
 * Information architecture: Progressive disclosure ("onion peeling")
 *   Layer 1 (always visible): Health, KPIs, narrative, priorities, quick wins, progress
 *   Layer 2 (expand on demand): Deeper data sections with smart summaries
 *
 * Four views:
 *   Pulse   – Glanceable overview with expandable depth
 *   Action  – Mission control + step-by-step guided task flow
 *   Explore – Data laboratory with card-based discovery
 *   AI      – Chat, rewrites, forecasts
 */

import { getCockpitCSS } from './cockpit-styles.mjs';
import { getCockpitJS } from './cockpit-scripts.mjs';

function esc(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

/** Extract a plain string from an AI rewrite field that may be a nested object */
function rwStr(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object') return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || v.title || v.description || JSON.stringify(v);
  return String(v);
}

function formatCTR(val) {
  if (!val || val === 0) return '0%';
  if (val < 0.1) return '< 0.1%';
  if (val < 1) return val.toFixed(2) + '%';
  return val.toFixed(1) + '%';
}

export function buildCockpitHTML(d) {
  const { health, kpis, ranked, quickWins, progress, meta, siteStats, keywordTrends, verdict, findings, contentAudit, contentRewrites, aiEngineStatus, aiForecasts, aiSummary, impactData, kpiTrend, wowDeltas, actionEvents, geoOpportunities, intentAnalysis, serpAnalysis, indexingResults, pageData, contentInsights, opportunities, pageSpeed, backlinks, contentBriefs } = d;
  const top3 = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const healthExplain = health.score >= 80 ? 'People searching for what you offer are finding you and clicking through — keep reinforcing what works.'
    : health.score >= 65 ? 'Searchers can find you, but some are choosing competitors instead. A few targeted fixes will convert attention to action.'
    : health.score >= 50 ? 'You\'re visible but not compelling enough — people see you in results but aren\'t choosing you. The priorities below target that gap.'
    : health.score >= 35 ? 'Many people looking for what you offer can\'t find you yet. Start with the top priority — it\'s the biggest lever.'
    : 'People are searching for exactly what you offer, but they\'re finding your competitors instead. Fixing these gaps will change that.';
  const trendArrow = siteStats.trafficTrend === 'increasing' ? '↑' : siteStats.trafficTrend === 'decreasing' ? '↓' : '→';
  const trendWord = siteStats.trafficTrend === 'increasing' ? 'Growing' : siteStats.trafficTrend === 'decreasing' ? 'Declining' : 'Stable';
  const trendColor = siteStats.trafficTrend === 'increasing' ? 'var(--success)' : siteStats.trafficTrend === 'decreasing' ? 'var(--sev-critical)' : 'var(--text-tertiary)';

  // Pre-compute summary stats for progressive disclosure summaries
  const contentIssueCount = contentAudit?.pages?.reduce((n, p) => n + ((p.issues || p.seoIssues || []).length > 0 ? 1 : 0), 0) || 0;
  const activeCount = ranked.filter(p => p.status === 'acted' || p.status === 'in-progress').length;
  const completedCount = ranked.filter(p => p.status === 'completed').length;
  const readyCount = ranked.filter(p => !p.status || p.status === 'generated' || p.status === 'not-started').length;

  // ── User-Journey & Behavioral Analytics ──
  const intentDist = intentAnalysis?.distribution || {};
  const totalIntentQueries = Object.values(intentDist).reduce((s, v) => s + (typeof v === 'number' ? v : v.count || 0), 0) || 0;
  const transactionalCount = typeof intentDist.transactional === 'number' ? intentDist.transactional : intentDist.transactional?.count || 0;
  const commercialCount = typeof intentDist.commercial === 'number' ? intentDist.commercial : intentDist.commercial?.count || 0;
  const informationalCount = typeof intentDist.informational === 'number' ? intentDist.informational : intentDist.informational?.count || 0;
  const bottomFunnel = transactionalCount + commercialCount;
  const topFunnel = informationalCount;
  const mismatches = intentAnalysis?.intentMismatches || [];
  const highValueQueries = intentAnalysis?.highValueQueries || intentAnalysis?.queries?.filter(q => (q.businessValue || 0) >= 7) || [];
  const missedClicks = kpis.impressions > 0 && kpis.ctr < 5 ? Math.round(kpis.impressions * (0.05 - kpis.ctr / 100)) : 0;
  const journeyStrength = bottomFunnel > topFunnel ? 'conversion' : topFunnel > bottomFunnel * 2 ? 'awareness' : 'balanced';
  const journeyNarrative = journeyStrength === 'conversion'
    ? 'Your visibility is strongest where users are ready to act — you\'re capturing high-intent searchers.'
    : journeyStrength === 'awareness'
    ? 'Most of your visibility is at the awareness stage — users are learning, not yet ready to act. Build content that moves them toward a decision.'
    : 'You have balanced visibility across the user journey — from discovery to decision.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Visibility Cockpit · ${esc(meta.siteDomain)}</title>
  <style>${getCockpitCSS()}</style>
</head>
<body>

<a href="#view-pulse" class="skip-link">Skip to main content</a>
<div id="live-announcer" class="sr-only" aria-live="polite" aria-atomic="true"></div>

<!-- ═══════ TOP BAR ═══════ -->
<header class="topbar" role="banner">
  <div class="topbar-left">
    <span class="logo" aria-hidden="true">◉</span>
    <span class="logo-text">Visibility Cockpit</span>
    <span class="site-badge" title="${esc(meta.siteUrl)}">${esc(meta.siteDomain)}</span>
  </div>
  <nav class="topbar-nav" role="tablist" aria-label="Dashboard views">
    <button class="nav-tab active" data-view="pulse" onclick="switchView('pulse')" role="tab" aria-selected="true" aria-controls="view-pulse" id="tab-pulse">
      <span class="nav-icon" aria-hidden="true">◎</span> Pulse
    </button>
    <button class="nav-tab" data-view="action" onclick="switchView('action')" role="tab" aria-selected="false" aria-controls="view-action" id="tab-action">
      <span class="nav-icon" aria-hidden="true">▶</span> Action
    </button>
    <button class="nav-tab" data-view="explore" onclick="switchView('explore')" role="tab" aria-selected="false" aria-controls="view-explore" id="tab-explore">
      <span class="nav-icon" aria-hidden="true">◈</span> Explore
    </button>
    <button class="nav-tab" data-view="ai" onclick="switchView('ai')" role="tab" aria-selected="false" aria-controls="view-ai" id="tab-ai">
      <span class="nav-icon" aria-hidden="true">⬡</span> AI
    </button>
  </nav>
  <div class="topbar-right">
    ${aiEngineStatus?.available ? '<span class="ai-status-dot ai-online" title="AI Engine connected via ' + esc(aiEngineStatus.connectionMethod || 'http') + '" role="status">⬡ AI</span>' : '<span class="ai-status-dot ai-offline" title="AI Engine offline" role="status">⬡ AI</span>'}
    <button class="icon-btn" onclick="triggerContentCrawl()" title="Scan pages for SEO issues" aria-label="Scan pages">🔍</button>
    <button class="icon-btn" onclick="triggerRefresh()" title="Pull fresh data & re-analyze" aria-label="Refresh data">⟳</button>
    <button class="icon-btn" onclick="openExportMenu()" title="Export / Share" aria-label="Export">↗</button>
    <button class="icon-btn" onclick="toggleCockpitTheme()" title="Toggle dark mode" aria-label="Toggle dark mode">◐</button>
    <a href="/dashboard" class="icon-btn" title="Full dashboard (advanced)" aria-label="Full dashboard">⊞</a>
  </div>
</header>

<!-- ═══════════════════════════════════════════════════════════════
     PULSE VIEW — Progressive Disclosure
     Layer 1: Glanceable overview (always visible)
     Layer 2: Dig deeper sections (collapsed by default)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-pulse active" id="view-pulse" role="tabpanel" aria-labelledby="tab-pulse">

  <!-- ─── LAYER 1: The 5-Second Scan ─── -->

  <!-- Hero: Greeting + Site context + Health -->
  <section class="pulse-hero">
    <div class="hero-greeting">
      <h1>${greeting}.</h1>
      <div class="narrative-block">
        <div class="narrative-line">${kpis.impressions.toLocaleString()} people searched for what you offer recently.</div>
        <div class="narrative-line">${kpis.clicks.toLocaleString()} chose you.</div>
        <div class="narrative-line" title="Estimated untapped potential: additional clicks if your CTR reached a 5% industry benchmark (your current CTR: ${(kpis.ctr || 0).toFixed(1)}%)">${missedClicks.toLocaleString()} could have, but didn't. <span class="trend-indicator" style="color:${trendColor}">${trendArrow} ${trendWord}</span></div>
        <div class="narrative-meta">Based on ${meta.dateRange ? esc(meta.dateRange) : esc(meta.timestamp)}</div>
      </div>
      <div class="hero-meta">
        <span class="meta-chip" title="Data sources: Google Search Console, Bing Webmaster, Cloudflare Analytics">
          ${meta.sourceCount} data source${meta.sourceCount !== 1 ? 's' : ''}
        </span>
      </div>
    </div>
    <div class="health-ring-area">
      <div class="health-ring" data-score="${health.score}">
        <svg viewBox="0 0 120 120" class="ring-svg">
          <circle cx="60" cy="60" r="52" class="ring-bg"/>
          <circle cx="60" cy="60" r="52" class="ring-fill" style="--score: ${health.score}; stroke: ${health.ringColor}"/>
        </svg>
        <div class="ring-label">
          <span class="ring-number">${health.score}</span>
          <span class="ring-grade">${health.grade}</span>
        </div>
      </div>
      <p class="health-explain">${healthExplain}</p>
    </div>
  </section>

  <!-- KPI Strip -->
  <section class="kpi-strip">
    ${renderKPICard('People Who Chose You', kpis.clicks, kpis.clicksDelta, '', kpis.clicks === 0 ? 'Nobody clicked through yet — your search results need to be more compelling' : kpis.clicks < 50 ? kpis.clicks + ' people chose your result over competitors' : kpis.clicks + ' people chose you — each one had alternatives and picked yours')}
    ${renderKPICard('People Who Saw You', kpis.impressions?.toLocaleString() || '0', null, '', kpis.impressions > 1000 ? kpis.impressions.toLocaleString() + ' people saw your result while looking for answers — this is your addressable audience' : 'People who saw your result in search — your potential audience')}
    ${renderKPICard('Chose You Rate', formatCTR(kpis.ctr), kpis.ctrDelta, '', kpis.ctr === 0 ? 'Every person who sees you picks a competitor instead — your titles and descriptions aren\'t giving them a reason to click' : kpis.ctr < 2 ? 'For every 100 people who see you, only ' + Math.round(kpis.ctr) + ' choose you. Industry avg is 2-5% — your snippet isn\'t compelling enough' : kpis.ctr >= 5 ? 'For every 100 people, ' + Math.round(kpis.ctr) + ' choose you over competitors — strong persuasion' : 'For every 100 people, ' + Math.round(kpis.ctr) + ' choose you. Getting to 5%+ means your titles truly resonate')}
    ${renderKPICard('How Visible', kpis.position ? kpis.position.toFixed(1) : '—', kpis.positionDelta, 'lower-better', kpis.position <= 3 ? 'Top 3 — users see you immediately and trust top results (60% of clicks go here)' : kpis.position <= 10 ? 'Page 1 — users can find you, but top 3 results get 60% of all clicks' : kpis.position <= 20 ? 'Page 2 — only 1% of searchers look here. Users have already made their choice on page 1' : 'Beyond page 2 — effectively invisible. Users never scroll this far. Content quality + authority needed')}
    ${kpis.potential > 0 ? renderKPICard('Untapped Potential', '+' + kpis.potential, null, '', kpis.potential + ' additional people would choose you if your almost-page-1 keywords reached the top — these are the easiest wins') : ''}
    ${siteStats.cfVisitors > 0 ? renderKPICard('Direct Visitors', siteStats.cfVisitors.toLocaleString(), null, '', 'People who came directly or via referral — these already know you') : ''}
    ${siteStats.cfCacheHitRate > 0 ? renderKPICard('Speed Score', (siteStats.cfCacheHitRate * 100).toFixed(0) + '%', null, '', 'Cache hit rate: ' + (siteStats.cfCacheHitRate >= 0.8 ? 'Fast — users get instant responses, which Google rewards with better rankings' : 'Slow pages lose 50% of visitors. Improve caching to keep impatient users')) : ''}
  </section>

  <!-- Mini Trend Chart (always visible in Layer 1) -->
  ${kpiTrend?.hasData && kpiTrend.days.length >= 3 ? `
  <section class="mini-trend-section">
    <div class="mini-trend-chart" id="mini-trend-chart"></div>
    <div class="mini-trend-legend">
      <span class="mtl-item"><span class="mtl-dot" style="background:var(--accent)"></span> Clicks</span>
      <span class="mtl-item"><span class="mtl-dot" style="background:var(--sev-medium)"></span> Impressions ÷10</span>
      <span class="mtl-item mtl-period">${kpiTrend.days.length} days</span>
    </div>
  </section>` : ''}

  <!-- Week-over-Week Comparison -->
  ${wowDeltas ? (() => {
    const wowDelta = (d) => d == null ? '<span class="wow-delta wow-new">New</span>' : `<span class="wow-delta ${d >= 0 ? 'positive' : 'negative'}">${d >= 0 ? '+' : ''}${d.toFixed(1)}%</span>`;
    return `
  <section class="wow-strip">
    <h3 class="wow-heading">This Week vs Last Week</h3>
    <div class="wow-cards">
      <div class="wow-card">
        <span class="wow-label">Clicks</span>
        <span class="wow-values">${wowDeltas.clicks.current} <span class="wow-vs">vs</span> ${wowDeltas.clicks.previous}</span>
        ${wowDelta(wowDeltas.clicks.delta)}
      </div>
      <div class="wow-card">
        <span class="wow-label">Impressions</span>
        <span class="wow-values">${wowDeltas.impressions.current.toLocaleString()} <span class="wow-vs">vs</span> ${wowDeltas.impressions.previous.toLocaleString()}</span>
        ${wowDelta(wowDeltas.impressions.delta)}
      </div>
      <div class="wow-card">
        <span class="wow-label">CTR</span>
        <span class="wow-values">${wowDeltas.ctr.current.toFixed(2)}% <span class="wow-vs">vs</span> ${wowDeltas.ctr.previous.toFixed(2)}%</span>
        ${wowDelta(wowDeltas.ctr.delta)}
      </div>
    </div>
  </section>`;
  })() : ''}

  <!-- AI Outlook (from AI Engine forecasts) -->
  ${aiForecasts?.overallOutlook ? `
  <section class="ai-outlook-section">
    <div class="ai-outlook-card">
      <div class="ai-outlook-header">
        <span class="ai-outlook-icon">⬡</span>
        <span class="ai-outlook-title">AI Outlook</span>
        <span class="ai-badge-sm">AI Engine</span>
      </div>
      <p class="ai-outlook-text">${esc(aiForecasts.overallOutlook)}</p>
      ${aiForecasts.risks?.length || aiForecasts.opportunities?.length ? `
      <div class="ai-outlook-signals">
        ${(aiForecasts.risks || []).slice(0, 3).map(r => `<span class="ai-signal ai-signal-risk">⚠ ${esc(r)}</span>`).join('')}
        ${(aiForecasts.opportunities || []).slice(0, 3).map(o => `<span class="ai-signal ai-signal-opp">✦ ${esc(o)}</span>`).join('')}
      </div>` : ''}
    </div>
  </section>` : ''}

  <!-- Executive Summary -->
  ${verdict ? `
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
  </section>` : ''}

  <!-- ─── USER JOURNEY LENS: Where are you in the customer’s mind? ─── -->
  ${totalIntentQueries > 0 ? `
  <section class="journey-lens">
    <h2 class="section-heading">Your User Journey</h2>
    <p class="section-desc">Where in their decision process do people find you? This shapes what content to create next.</p>
    <div class="journey-funnel">
      <div class="jf-stage ${topFunnel > 0 ? 'jf-active' : 'jf-empty'}" style="--stage-pct: ${totalIntentQueries > 0 ? Math.round(topFunnel / totalIntentQueries * 100) : 0}%">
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
  </section>` : ''}

  <!-- ─── INTENT MISMATCHES: Your page says X but the user wants Y ─── -->
  ${mismatches.length > 0 ? `
  <section class="intent-mismatches">
    <h3 class="subsection-heading">⚠️ Journey-Stage Mismatches <span class="count-badge">${mismatches.length}</span></h3>
    <p class="section-desc">Your page answers the wrong question. The user wants one thing, but your page delivers another — that’s why they’re bouncing.</p>
    <div class="mismatch-list">
      ${mismatches.slice(0, 3).map(m => `
      <div class="mismatch-card">
        <div class="mm-header">
          <span class="mm-query">“${esc(m.query)}”</span>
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
  </section>` : ''}

  <!-- Top 3 Priorities -->
  <section class="priorities">
    <h2 class="section-heading">
      What to Fix Next
      <span class="help-text">${ranked.length} opportunities — ranked by how many more people will choose you</span>
    </h2>
    ${top3.length === 0 ? '<div class="empty-state-card"><span class="empty-icon">🎉</span><p>No gaps found — people searching for what you offer are finding you and clicking through. Keep doing what you\'re doing.</p></div>' : ''}
    ${top3.map((p, i) => renderPriorityCard(p, i)).join('')}
    ${rest.length > 0 ? `<button class="show-all-btn" onclick="showAllPriorities()">Show all ${ranked.length} insights →</button>` : ''}
  </section>

  <!-- Hidden: All priorities -->
  <section class="priorities-all" id="priorities-all" style="display:none">
    <h2 class="section-heading">All Insights <span class="count-badge">${ranked.length}</span></h2>
    ${rest.map((p, i) => renderPriorityCard(p, i + 3)).join('')}
    <button class="show-all-btn" onclick="hideAllPriorities()">← Show top 3 only</button>
  </section>

  <!-- Quick Wins -->
  ${quickWins.length > 0 ? `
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
  </section>
  ` : ''}

  <!-- Progress — The Virtuous Cycle -->
  <section class="progress-section">
    <h2 class="section-heading">Your Improvement Cycle</h2>
    <p class="section-desc">${progress.pct === 0 ? 'Start the cycle: fix something → we measure the impact → you learn what works → apply to similar pages.' : progress.pct < 30 ? 'You\'ve started the cycle. Each fix teaches us what works for your audience.' : progress.pct < 70 ? 'The cycle is working — each completed fix informs smarter future recommendations.' : 'Strong momentum. The system is learning from your wins and applying those patterns.'}</p>
    <div class="cycle-steps">
      <div class="cycle-step ${readyCount > 0 ? 'cs-active' : 'cs-done'}">
        <span class="cs-num">1</span>
        <span class="cs-label">Fix</span>
        <span class="cs-detail">${readyCount} ready</span>
      </div>
      <span class="cycle-arrow">→</span>
      <div class="cycle-step ${activeCount > 0 ? 'cs-active' : ''}">
        <span class="cs-num">2</span>
        <span class="cs-label">Measure</span>
        <span class="cs-detail">${activeCount} tracking</span>
      </div>
      <span class="cycle-arrow">→</span>
      <div class="cycle-step ${completedCount > 0 ? 'cs-done' : ''}">
        <span class="cs-num">3</span>
        <span class="cs-label">Learn</span>
        <span class="cs-detail">${completedCount} measured</span>
      </div>
      <span class="cycle-arrow">→</span>
      <div class="cycle-step">
        <span class="cs-num">4</span>
        <span class="cs-label">Apply</span>
        <span class="cs-detail">patterns</span>
      </div>
    </div>
    <div class="progress-bar-container">
      <div class="progress-bar-bg">
        <div class="progress-bar-fill" style="width:${progress.pct}%"></div>
      </div>
      <span class="progress-text">${progress.completed} of ${progress.total} completed${progress.inProgress > 0 ? ' \u00b7 ' + progress.inProgress + ' in progress' : ''}${progress.pct === 0 ? ' \u2014 click \u201cStart \u2192\u201d above to begin' : ''}</span>
    </div>
  </section>


  <!-- ─── LAYER 2: Dig Deeper ─── -->
  <div class="pulse-layer2">
    <div class="layer2-divider">
      <span class="layer2-label">Dig deeper</span>
    </div>

    <!-- Health Score Breakdown -->
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">📊</span>
        <span class="pr-title">Health Score Breakdown</span>
        <span class="pr-hint">${health.breakdown.map(b => b.label + ' ' + b.score + '/' + b.max).join(' · ')}</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <section class="health-breakdown">
          ${health.breakdown.map(b => `
            <div class="hb-item">
              <div class="hb-bar-track"><div class="hb-bar-fill ${b.score < b.max * 0.4 ? 'hb-bar-warn' : ''}" style="width:${Math.round(b.score/b.max*100)}%"></div></div>
              <span class="hb-label">${esc(b.label)}</span>
              <span class="hb-score">${b.score}/${b.max}</span>
            </div>
          `).join('')}
        </section>
      </div>
    </details>

    <!-- Traffic Trend -->
    ${kpiTrend?.hasData ? `
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">📈</span>
        <span class="pr-title">Traffic Trend</span>
        <span class="pr-hint">Last ${kpiTrend.days.length} days · ${trendArrow} ${trendWord}</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <section class="kpi-trend-section">
          <div class="kpi-trend-chart" id="kpi-trend-chart"></div>
          <div class="kpi-trend-legend">
            <span class="ktl-item"><span class="ktl-dot" style="background:var(--accent)"></span> Clicks</span>
            <span class="ktl-item"><span class="ktl-dot" style="background:var(--sev-medium)"></span> Impressions (÷10)</span>
          </div>
        </section>
      </div>
    </details>` : ''}

    <!-- Keyword Intelligence -->
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">🔑</span>
        <span class="pr-title">Keyword Intelligence</span>
        <span class="pr-hint">${keywordTrends.total} keywords · ↑ ${keywordTrends.improving} improving · ↓ ${keywordTrends.declining} declining${siteStats.strikingDistance.length > 0 ? ' · 🎯 ' + siteStats.strikingDistance.length + ' almost page 1' : ''}</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <section class="keyword-trends">
          <div class="kt-chips">
            <span class="kt-chip kt-improving">↑ ${keywordTrends.improving} improving</span>
            <span class="kt-chip kt-stable">→ ${keywordTrends.stable} stable</span>
            <span class="kt-chip kt-declining">↓ ${keywordTrends.declining} declining</span>
          </div>
          ${siteStats.topQueries.length > 0 ? `
          <div class="top-keywords">
            <span class="tk-label">Top keywords:</span>
            ${siteStats.topQueries.map(q => {
              const query = q.query || q;
              const clicks = q.clicks != null ? q.clicks : '';
              const imp = q.impressions != null ? q.impressions : '';
              const ctrVal = q.ctr != null ? formatCTR(q.ctr) : '';
              const detail = [clicks ? clicks + ' clicks' : '', imp ? imp.toLocaleString() + ' imp' : '', ctrVal ? ctrVal + ' CTR' : ''].filter(Boolean).join(' · ');
              return `<span class="tk-kw" ${detail ? 'title="' + esc(detail) + '"' : ''}>${esc(query)}${clicks ? ' <small>(' + clicks + ')</small>' : ''}</span>`;
            }).join('')}
          </div>` : ''}
          ${siteStats.strikingDistance.length > 0 ? `
          <div class="striking-distance-table">
            <span class="tk-label">🎯 Almost page 1 — push these to top 10:</span>
            <div class="sd-grid">
              ${siteStats.strikingDistance.slice(0, 5).map(q => {
                const pos = (q.position || 0).toFixed(1);
                const gap = q.position ? Math.max(0, q.position - 10).toFixed(1) : '?';
                const imp = q.impressions || 0;
                const ctrVal = q.ctr != null ? formatCTR(q.ctr) : '—';
                const projClicks = imp > 0 && q.position > 10 ? Math.round(imp * 0.05) : 0;
                return `<div class="sd-row">
                  <span class="sd-query">${esc(q.query || q)}</span>
                  <span class="sd-pos">pos ${pos}</span>
                  <span class="sd-gap">${gap} positions to page 1</span>
                  <span class="sd-impressions">${imp.toLocaleString()} imp</span>
                  <span class="sd-ctr">${ctrVal}</span>
                  ${projClicks > 0 ? `<span class="sd-projected">+${projClicks} clicks if page 1</span>` : ''}
                </div>`;
              }).join('')}
            </div>
          </div>` : ''}
          ${siteStats.highImpLowCtr?.length > 0 ? `
          <div class="top-keywords high-imp-low-ctr">
            <span class="tk-label">⚠️ High impressions, low CTR — titles/descriptions need work:</span>
            ${siteStats.highImpLowCtr.slice(0, 3).map(q => {
              const query = q.query || q;
              const imp = q.impressions || 0;
              const ctrVal = q.ctr != null ? formatCTR(q.ctr) : '—';
              return `<span class="tk-kw tk-warn" title="${imp.toLocaleString()} impressions, ${ctrVal} CTR">${esc(query)} <small>${imp.toLocaleString()} imp / ${ctrVal}</small></span>`;
            }).join('')}
          </div>` : ''}
        </section>
      </div>
    </details>

    <!-- Site Overview -->
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">🌐</span>
        <span class="pr-title">Site Overview</span>
        <span class="pr-hint">${siteStats.totalPages} pages · ${siteStats.totalQueries} keywords · ${(d.geoData?.rows || []).length} countries${siteStats.cfVisitors > 0 ? ' · ' + siteStats.cfVisitors.toLocaleString() + ' visitors' : ''}</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        <section class="site-overview">
          <div class="so-grid">
            <div class="so-stat"><span class="so-value">${siteStats.totalPages}</span><span class="so-label">Pages indexed</span></div>
            <div class="so-stat"><span class="so-value">${siteStats.totalQueries}</span><span class="so-label">Keywords tracked</span></div>
            <div class="so-stat"><span class="so-value">${(d.geoData?.rows || []).length}</span><span class="so-label">Countries reached</span></div>
            ${siteStats.cfVisitors > 0 ? `<div class="so-stat"><span class="so-value">${siteStats.cfVisitors.toLocaleString()}</span><span class="so-label">Site visitors</span></div>` : ''}
          </div>
        </section>
      </div>
    </details>

    <!-- ═══ IMPACT HERO — What Your Work Achieved ═══ -->
    ${impactData?.recentWins?.length ? `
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
      <div class="impact-hero-wins">
        ${impactData.recentWins.slice(0, 3).map(w => `
        <div class="ih-win">
          <span class="ih-win-icon">✅</span>
          <span class="ih-win-text">${esc(w.narrative || w.title)}</span>
          ${w.measuredAt ? `<span class="ih-win-date">${new Date(w.measuredAt).toLocaleDateString()}</span>` : ''}
        </div>`).join('')}
      </div>
      ${impactData.recentFailures?.length ? `
      <details style="margin-top:var(--space-sm)">
        <summary class="help-text" style="cursor:pointer">⚠️ ${impactData.recentFailures.length} action${impactData.recentFailures.length !== 1 ? 's' : ''} didn't show improvement yet — that's normal, some changes take 2-4 weeks</summary>
        <div class="impact-hero-wins" style="margin-top:var(--space-xs)">
          ${impactData.recentFailures.slice(0, 3).map(f => `
          <div class="ih-win">
            <span class="ih-win-icon">⚠️</span>
            <span class="ih-win-text">${esc(f.narrative || f.title)}</span>
          </div>`).join('')}
        </div>
      </details>` : ''}
      ${Object.keys(impactData.byCategory || {}).length > 1 ? `
      <details style="margin-top:var(--space-sm)">
        <summary class="help-text" style="cursor:pointer">📊 Effectiveness by category</summary>
        <div class="ibc-grid" style="margin-top:var(--space-xs)">
          ${Object.entries(impactData.byCategory).map(([cat, data]) => `
          <div class="ibc-card">
            <span class="ibc-category">${esc(cat.replace(/_/g, ' '))}</span>
            <div class="ibc-stats">
              <span class="ibc-rate" style="color:${data.successRate >= 60 ? 'var(--success)' : data.successRate >= 30 ? 'var(--sev-medium)' : 'var(--sev-critical)'}">${data.successRate}%</span>
              <span class="ibc-detail">${data.successful}/${data.total} successful</span>
            </div>
            ${data.avgPositionDelta ? `<span class="ibc-metric">${data.avgPositionDelta > 0 ? '+' : ''}${data.avgPositionDelta} avg position</span>` : ''}
            ${data.avgClicksDelta ? `<span class="ibc-metric">${data.avgClicksDelta > 0 ? '+' : ''}${data.avgClicksDelta} avg clicks</span>` : ''}
          </div>`).join('')}
        </div>
      </details>` : ''}
    </section>` : impactData?.overall?.total > 0 ? `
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
    </section>` : ''}

    <!-- Content Health (audit + AI rewrites) -->
    ${contentAudit?.pages?.length || contentRewrites?.rewrites?.length ? `
    <details class="pulse-reveal">
      <summary class="pulse-reveal-summary">
        <span class="pr-icon">📝</span>
        <span class="pr-title">Content Health</span>
        <span class="pr-hint">${contentAudit?.pages?.length ? contentAudit.pages.length + ' pages scanned' + (contentIssueCount > 0 ? ' · ' + contentIssueCount + ' with issues' : ' · all clean') : ''}${contentRewrites?.rewrites?.length ? (contentAudit?.pages?.length ? ' · ' : '') + contentRewrites.rewrites.length + ' AI rewrites' : ''}</span>
        <span class="pr-chevron">▸</span>
      </summary>
      <div class="pulse-reveal-body">
        ${contentAudit?.pages?.length ? `
        <section class="content-audit-section">
          <h3 class="subsection-heading">Content Audit <span class="help-text">${contentAudit.pages.length} pages scanned</span></h3>
          <div class="ca-grid-enhanced">
            ${contentAudit.pages.slice(0, 6).map(p => {
              const score = p.seoScore || p.score || 0;
              const color = score >= 80 ? 'var(--success)' : score >= 50 ? 'var(--sev-medium)' : 'var(--sev-critical)';
              const path = (p.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
              const issues = p.issues || p.seoIssues || [];
              const wordCount = p.wordCount || p.contentLength || 0;
              const wordCountCapped = p.wordCountCapped || false;
              const suggestions = p.suggestions || p.recommendations || [];
              const title = p.title || p.pageTitle || '';
              return `<div class="ca-card-enhanced">
                <div class="ca-card-header">
                  <span class="ca-score-ring" style="color:${color}">${score}</span>
                  <div class="ca-card-path">
                    <span class="ca-path">${esc(path)}</span>
                    ${title ? `<span class="ca-title">${esc(title.substring(0, 60))}</span>` : ''}
                  </div>
                </div>
                <div class="ca-card-meta">
                  ${wordCount > 0 ? `<span class="ca-meta-chip" title="${wordCountCapped ? 'Word count capped at 50,000 - content area detection may be too broad' : ''}">${wordCount.toLocaleString()} words${wordCountCapped ? ' ⚠️' : ''}</span>` : ''}
                  ${issues.length > 0 ? `<span class="ca-meta-chip ca-issues">${issues.length} issue${issues.length !== 1 ? 's' : ''}</span>` : '<span class="ca-meta-chip ca-ok">No issues</span>'}
                </div>
                ${issues.length > 0 ? `<div class="ca-issues-list">${issues.slice(0, 3).map(i => `<span class="ca-issue-item">• ${esc(typeof i === 'string' ? i : i.message || i.description || '')}</span>`).join('')}${issues.length > 3 ? `<span class="ca-issue-more">+${issues.length - 3} more</span>` : ''}</div>` : ''}
                ${suggestions.length > 0 ? `<div class="ca-suggestions">${suggestions.slice(0, 2).map(s => `<span class="ca-suggestion">💡 ${esc(typeof s === 'string' ? s : s.text || s.message || '')}</span>`).join('')}</div>` : ''}
              </div>`;
            }).join('')}
          </div>
          ${contentAudit.pages.length > 6 ? '<p class="help-text">Showing top 6 of ' + contentAudit.pages.length + ' pages</p>' : ''}
        </section>` : ''}
        ${contentRewrites?.rewrites?.length ? `
        <section class="ai-rewrites-section">
          <h3 class="subsection-heading">AI Content Rewrites <span class="ai-badge">⬡ AI Engine</span></h3>
          <div class="ai-rewrites-grid">
            ${contentRewrites.rewrites.slice(0, 4).map(rw => {
              const path = (rw.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
              const titleStr = rwStr(rw.title);
              const descStr = rwStr(rw.description);
              return `<div class="ai-rewrite-card">
                <div class="ai-rw-url">${esc(path)}</div>
                ${titleStr ? `<div class="ai-rw-field"><span class="ai-rw-label">Title</span><div class="ai-rw-before">${esc(rwStr(rw.originalTitle) || rwStr(rw.currentTitle) || '—')}</div><div class="ai-rw-after">${esc(titleStr)} <button class="copy-btn" onclick="copySibling(this)">📋</button></div></div>` : ''}
                ${descStr ? `<div class="ai-rw-field"><span class="ai-rw-label">Description</span><div class="ai-rw-before">${esc(rwStr(rw.originalDescription) || rwStr(rw.currentDescription) || '—')}</div><div class="ai-rw-after">${esc(descStr)} <button class="copy-btn" onclick="copySibling(this)">📋</button></div></div>` : ''}
                ${rw.confidence ? (() => { const c = Math.round(rw.confidence > 1 ? rw.confidence : rw.confidence * 100); return `<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ${c}%"></span> ${c}% confidence</div>`; })() : ''}
              </div>`;
            }).join('')}
          </div>
          ${contentRewrites.rewrites.length > 4 ? `<button class="show-all-btn" onclick="switchView('ai')">View all ${contentRewrites.rewrites.length} rewrites in AI tab →</button>` : ''}
        </section>` : ''}
      </div>
    </details>` : `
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
    </details>`}

    <!-- Lifecycle Funnel (loaded on demand) -->
    <section class="lifecycle-section" id="lifecycle-section" style="display:none">
      <h3 class="subsection-heading">Recommendation Lifecycle</h3>
      <div id="lifecycle-content"></div>
    </section>

  </div><!-- end pulse-layer2 -->

  <!-- Data source footer -->
  <footer class="pulse-footer">
    <span>Data: Google Search Console${meta.gscEndDate ? ' (through ' + esc(meta.gscEndDate) + ' — Google has a 2-3 day processing delay, this is normal)' : ''}, Bing Webmaster Tools, Cloudflare Analytics${aiEngineStatus?.available ? ', AI Engine' : ''}</span>
    <span>·</span>
    <span>Last analyzed: ${esc(meta.timestamp)}</span>
  </footer>

</main>


<!-- ═══════════════════════════════════════════════════════════════
     ACTION VIEW — Mission Control
     Default: Dashboard showing active, completed, and ready priorities
     Active: Step-by-step guided task flow (unchanged)
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-action" id="view-action" role="tabpanel" aria-labelledby="tab-action" aria-hidden="true">
  <div class="action-empty" id="action-empty">
    <div class="action-dashboard">

      <!-- Mission Control Header -->
      <div class="mission-header">
        <h2>Your Improvement Cycle</h2>
        <p class="section-desc">Each task you complete teaches the system what works for your audience. Active work gets measured, wins get celebrated, and patterns get applied to future recommendations.</p>
      </div>

      <!-- Mission Stats -->
      <div class="mission-stats">
        <div class="ms-card ${activeCount > 0 ? 'ms-active' : ''}">
          <span class="ms-value">${activeCount}</span>
          <span class="ms-label">In Progress</span>
        </div>
        <div class="ms-card ms-done">
          <span class="ms-value">${completedCount}</span>
          <span class="ms-label">Completed</span>
        </div>
        <div class="ms-card">
          <span class="ms-value">${readyCount}</span>
          <span class="ms-label">Ready</span>
        </div>
        <div class="ms-card">
          <span class="ms-value">${progress.pct}%</span>
          <span class="ms-label">Overall</span>
        </div>
      </div>

      ${ranked.filter(p => p.status === 'acted' || p.status === 'in-progress').length > 0 ? `
      <!-- Active Missions -->
      <div class="mission-section">
        <h3 class="subsection-heading">🔧 In Progress</h3>
        <div class="mission-list">
          ${ranked.filter(p => p.status === 'acted' || p.status === 'in-progress').map(p => `
          <div class="mission-item mission-active">
            <div class="mi-status-dot mi-dot-active"></div>
            <div class="mi-body">
              <span class="mi-title">${esc(p.title)}</span>
              <span class="mi-meta">${p.pageCount > 0 ? p.pageCount + ' pages' : ''} · ${esc(p.effortTime)}</span>
            </div>
            <button class="mi-resume" onclick="startPriority('${esc(p.id)}')">Resume →</button>
          </div>`).join('')}
        </div>
      </div>` : ''}

      ${impactData?.recentWins?.length ? `
      <!-- Recent Wins -->
      <div class="mission-section">
        <h3 class="subsection-heading">✅ Recent Wins</h3>
        <div class="mission-wins">
          ${impactData.recentWins.slice(0, 3).map(w => `
          <div class="mission-win">
            <span class="mw-icon">✅</span>
            <span class="mw-text">${esc(w.narrative || w.title)}</span>
          </div>`).join('')}
        </div>
      </div>` : ''}

      <!-- Impact Ledger — every action → measured result -->
      ${impactData?.overall?.total > 0 ? `
      <div class="mission-section">
        <h3 class="subsection-heading">📊 Impact Ledger</h3>
        <p class="section-desc">Every action you completed → what the data shows after 7, 14, and 28 days.</p>
        <div class="impact-ledger">
          ${impactData.recentWins?.length || impactData.recentFailures?.length ? `
          ${[...(impactData.recentWins || []), ...(impactData.recentFailures || [])].sort((a, b) => new Date(b.measuredAt || 0) - new Date(a.measuredAt || 0)).slice(0, 8).map(entry => `
          <div class="il-entry ${entry.success !== false ? 'il-success' : 'il-failure'}">
            <span class="il-icon">${entry.success !== false ? '✅' : '⚠️'}</span>
            <div class="il-body">
              <div class="il-narrative">${esc(entry.narrative || entry.title)}</div>
              <div class="il-meta">
                <span class="il-category-badge">${esc((entry.category || 'general').replace(/_/g, ' '))}</span>
                ${entry.measuredAt ? `<span>${new Date(entry.measuredAt).toLocaleDateString()}</span>` : ''}
              </div>
            </div>
          </div>`).join('')}
          ` : `
          <div class="il-empty">Measurements are running. Results appear here at 7, 14, and 28 days after each completed action.</div>
          `}
        </div>
      </div>` : `
      <div class="mission-section">
        <div class="impact-pending-note">
          <span class="ipn-icon">📐</span>
          <span>Complete a recommendation to start the measurement cycle. Impact is automatically tracked at 7, 14, and 28 days — you'll see results right here.</span>
        </div>
      </div>`}

      <!-- Ready to Start -->
      <div class="mission-section">
        <h3 class="subsection-heading">🎯 Ready to Start</h3>
        <p class="section-desc">Pick any priority to get step-by-step guidance for each page.</p>
        <div class="mission-list">
          ${top3.map((p, i) => `
          <div class="mission-item">
            <div class="mi-rank">#${i+1}</div>
            <div class="mi-body">
              <span class="mi-title">${esc(truncate(p.title, 60))}</span>
              <span class="mi-meta">
                <span class="mi-severity mi-sev-${p.severity}">${p.severity}</span>
                · ${esc(p.effortTime)}${p.pageCount > 0 ? ' · ' + p.pageCount + ' pages' : ''}
              </span>
            </div>
            <button class="mi-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
          </div>`).join('')}
        </div>
        ${rest.length > 0 ? `
        <details class="mission-more">
          <summary class="show-all-btn">Show all ${ranked.length} priorities</summary>
          <div class="mission-list" style="margin-top:var(--space-sm)">
            ${rest.slice(0, 10).map((p, i) => `
            <div class="mission-item">
              <div class="mi-rank">#${i+4}</div>
              <div class="mi-body">
                <span class="mi-title">${esc(truncate(p.title, 60))}</span>
                <span class="mi-meta">
                  <span class="mi-severity mi-sev-${p.severity}">${p.severity}</span>
                  · ${esc(p.effortTime)}
                </span>
              </div>
              <button class="mi-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
            </div>`).join('')}
          </div>
        </details>` : ''}
      </div>

    </div>
  </div>

  <!-- Filled dynamically when user clicks Start -->
  <div class="action-flow" id="action-flow" style="display:none">
    <div class="action-header">
      <button class="back-link" onclick="exitActionView()">← Back</button>
      <div class="action-title-area">
        <h2 id="action-title"></h2>
        <span class="action-meta" id="action-meta"></span>
      </div>
    </div>
    <div class="action-progress-bar">
      <div class="action-progress-fill" id="action-progress-fill"></div>
    </div>
    <div class="action-context" id="action-context"></div>
    <div class="action-page-card" id="action-page-card">
      <!-- Rendered dynamically per page -->
    </div>
    <div class="action-nav">
      <button class="btn-secondary" id="action-skip" onclick="actionSkipPage()">Skip this page</button>      <button class="btn-small" id="action-note" onclick="addProgressNote()">Add Note</button>      <button class="btn-primary" id="action-done" onclick="actionDonePage()">Done → Next Page</button>
    </div>
  </div>
</main>


<!-- ═══════════════════════════════════════════════════════════════
     EXPLORE VIEW — Data Laboratory
     Card-based discovery: each section has a hook summary
     that expands to reveal full analysis + "so what" action link
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-explore" id="view-explore" role="tabpanel" aria-labelledby="tab-explore" aria-hidden="true">

  <section class="explore-header">
    <h2>Understand Your Audience</h2>
    <p class="section-desc">Every chart here is a window into how real people search, what they expect, and where you’re meeting — or missing — their needs.</p>
  </section>

  <div class="explore-cards">

    <!-- Keyword Ranking Trends (open by default — most visual) -->
    <details class="explore-card" open>
      <summary class="ec-summary">
        <span class="ec-icon">📈</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Ranking Trends</span>
          <span class="ec-hook">${keywordTrends.improving > 0 ? keywordTrends.improving + ' keywords improving' : ''}${keywordTrends.declining > 0 ? (keywordTrends.improving > 0 ? ', ' : '') + keywordTrends.declining + ' declining' : ''}${keywordTrends.improving === 0 && keywordTrends.declining === 0 ? 'Monitoring ' + keywordTrends.total + ' keywords' : ' — click to see which'}</span>
        </div>
        <span class="ec-chevron">▾</span>
      </summary>
      <div class="ec-body">
        <div class="sparkline-container" id="explore-sparklines"></div>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Declining keywords mean users who used to find you are now finding competitors instead. They’re not searching less — they’re choosing someone else. <button class="ec-action-btn" onclick="filterExplore('high', document.querySelector('.filter-btn[data-filter=high]'));switchView('explore')">See which ones →</button></span>
        </div>
      </div>
    </details>

    <!-- Search Intent Distribution -->
    ${intentAnalysis?.distribution || intentAnalysis?.queries?.length ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🧭</span>
        <div class="ec-info">
          <span class="ec-title">Search Intent Distribution</span>
          <span class="ec-hook">${intentAnalysis.distribution ? Object.entries(intentAnalysis.distribution).map(([k,v]) => {
            const count = typeof v === 'number' ? v : v.count || 0;
            return count + ' ' + k;
          }).join(', ') : 'Understanding why users search for you'}${intentAnalysis.queries?.filter(q => (q.businessValue || 0) >= 7)?.length > 0 ? ' · ' + intentAnalysis.queries.filter(q => (q.businessValue || 0) >= 7).length + ' high-value keywords' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        ${intentAnalysis.distribution ? `
        <div class="intent-dist-grid">
          ${Object.entries(intentAnalysis.distribution).map(([intent, data]) => {
            const count = typeof data === 'number' ? data : data.count || 0;
            const pct = typeof data === 'object' && data.percentage ? data.percentage : 0;
            const colors = { informational: 'var(--accent)', navigational: 'var(--sev-medium)', transactional: 'var(--success)', commercial: 'var(--sev-high)' };
            const icons = { informational: 'ℹ️', navigational: '🧭', transactional: '💰', commercial: '🛒' };
            return `<div class="intent-card">
              <div class="intent-icon">${icons[intent] || '🔍'}</div>
              <div class="intent-name">${esc(intent)}</div>
              <div class="intent-count">${count} keyword${count !== 1 ? 's' : ''}${pct ? ' (' + pct.toFixed(0) + '%)' : ''}</div>
              <div class="intent-bar"><div class="intent-bar-fill" style="width:${Math.min(100, pct || (count / Math.max(1, Object.values(intentAnalysis.distribution).reduce((s, v) => s + (typeof v === 'number' ? v : v.count || 0), 0)) * 100))}%;background:${colors[intent] || 'var(--text-tertiary)'}"></div></div>
            </div>`;
          }).join('')}
        </div>` : ''}
        ${intentAnalysis.queries?.filter(q => (q.businessValue || 0) >= 7)?.length > 0 ? `
        <div class="high-value-queries">
          <h3 class="subsection-heading">💎 High-Value Keywords <span class="help-text">business value ≥ 7/10</span></h3>
          <div class="hvq-grid">
            ${intentAnalysis.queries.filter(q => (q.businessValue || 0) >= 7).slice(0, 10).map(q => `
            <div class="hvq-card">
              <span class="hvq-query">${esc(q.query)}</span>
              <span class="hvq-intent">${esc(q.intent || '')}</span>
              <span class="hvq-value">${q.businessValue}/10</span>
              ${q.contentType ? `<span class="hvq-content-type">${esc(q.contentType)}</span>` : ''}
            </div>`).join('')}
          </div>
        </div>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Transactional and commercial keywords are people ready to act — buy, sign up, contact you. If you’re not visible here, competitors close the deal instead. Prioritize these in your content calendar.</span>
        </div>
      </div>
    </details>` : ''}

    <!-- Device Breakdown -->
    ${siteStats.devices || pageData?.cards?.length ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">📱</span>
        <div class="ec-info">
          <span class="ec-title">Device Breakdown</span>
          <span class="ec-hook">${siteStats.devices ? Object.entries(siteStats.devices).map(([dev, data]) => {
            const clicks = typeof data === 'number' ? data : data.clicks || 0;
            return clicks + ' ' + dev.toLowerCase() + ' clicks';
          }).join(' · ') : 'See how users access your site by device'}${pageData?.cards?.length ? ' · ' + pageData.cards.length + ' pages analyzed' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        ${siteStats.devices ? `
        <div class="device-dist-grid">
          ${Object.entries(siteStats.devices).map(([device, data]) => {
            const clicks = typeof data === 'number' ? data : data.clicks || 0;
            const imp = typeof data === 'object' ? data.impressions || 0 : 0;
            const ctr = typeof data === 'object' && data.ctr != null ? data.ctr : 0;
            const pos = typeof data === 'object' && data.position != null ? data.position : 0;
            const icons = { MOBILE: '📱', DESKTOP: '💻', TABLET: '📲', mobile: '📱', desktop: '💻', tablet: '📲' };
            return `<div class="device-card">
              <div class="device-icon">${icons[device] || '🖥️'}</div>
              <div class="device-name">${esc(device.toLowerCase())}</div>
              <div class="device-stats">
                <span>${clicks.toLocaleString()} clicks</span>
                ${imp > 0 ? `<span>${imp.toLocaleString()} imp</span>` : ''}
                ${ctr > 0 ? `<span>${formatCTR(ctr)} CTR</span>` : ''}
                ${pos > 0 ? `<span>pos ${pos.toFixed(1)}</span>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>` : ''}
        ${pageData?.cards?.length ? `
        <details class="device-page-details">
          <summary class="subsection-heading" style="cursor:pointer">Per-page device breakdown (${pageData.cards.length} pages)</summary>
          <div class="device-pages-grid">
            ${pageData.cards.slice(0, 8).map(card => {
              const path = (card.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
              const devices = card.devices || card.deviceBreakdown || {};
              return `<div class="device-page-row">
                <span class="dp-path">${esc(path)}</span>
                <div class="dp-devices">
                  ${Object.entries(devices).map(([dev, stats]) => {
                    const c = typeof stats === 'number' ? stats : stats.clicks || 0;
                    return `<span class="dp-chip">${dev.toLowerCase()}: ${c}</span>`;
                  }).join('')}
                </div>
              </div>`;
            }).join('')}
          </div>
        </details>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>People on phones have less patience and smaller screens. If your mobile CTR is lower than desktop, your titles are too long or your page loads too slowly for them. ${siteStats.devices ? (() => { const mData = siteStats.devices.MOBILE || siteStats.devices.mobile; const dData = siteStats.devices.DESKTOP || siteStats.devices.desktop; const mCtr = typeof mData === 'object' ? mData.ctr || 0 : 0; const dCtr = typeof dData === 'object' ? dData.ctr || 0 : 0; return mCtr > 0 && dCtr > 0 && mCtr < dCtr ? 'Your mobile CTR (' + formatCTR(mCtr) + ') is behind desktop (' + formatCTR(dCtr) + ') — optimize for mobile-first.' : ''; })() : ''}</span>
        </div>
      </div>
    </details>` : ''}

    <!-- Indexing & Crawl Status -->
    ${indexingResults ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🔍</span>
        <div class="ec-info">
          <span class="ec-title">Indexing & Crawl Status</span>
          <span class="ec-hook">${indexingResults.indexed != null ? indexingResults.indexed + ' indexed' : ''}${indexingResults.notIndexed ? ' · ' + indexingResults.notIndexed + ' not indexed' : ''}${indexingResults.errors ? ' · ' + indexingResults.errors + ' errors' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="indexing-summary-grid">
          ${indexingResults.indexed != null ? `<div class="idx-card idx-ok"><span class="idx-value">${indexingResults.indexed}</span><span class="idx-label">Indexed</span></div>` : ''}
          ${indexingResults.notIndexed != null ? `<div class="idx-card idx-warn"><span class="idx-value">${indexingResults.notIndexed}</span><span class="idx-label">Not Indexed</span></div>` : ''}
          ${indexingResults.crawled != null ? `<div class="idx-card"><span class="idx-value">${indexingResults.crawled}</span><span class="idx-label">Crawled</span></div>` : ''}
          ${indexingResults.errors != null ? `<div class="idx-card idx-bad"><span class="idx-value">${indexingResults.errors}</span><span class="idx-label">Errors</span></div>` : ''}
        </div>
        ${indexingResults.mobileUsability ? `
        <div class="idx-detail-row">
          <span class="idx-detail-label">📱 Mobile Usability:</span>
          <span class="idx-detail-value">${indexingResults.mobileUsability.valid || 0} valid / ${indexingResults.mobileUsability.errors || 0} errors</span>
        </div>` : ''}
        ${indexingResults.richResults ? `
        <div class="idx-detail-row">
          <span class="idx-detail-label">⭐ Rich Results:</span>
          <span class="idx-detail-value">${indexingResults.richResults.valid || 0} valid / ${indexingResults.richResults.errors || 0} errors</span>
        </div>` : ''}
        ${indexingResults.sitemaps ? `
        <div class="idx-detail-row">
          <span class="idx-detail-label">🗺️ Sitemaps:</span>
          <span class="idx-detail-value">${Array.isArray(indexingResults.sitemaps) ? indexingResults.sitemaps.length + ' submitted' : typeof indexingResults.sitemaps === 'number' ? indexingResults.sitemaps + ' submitted' : 'Data available'}</span>
        </div>` : ''}
        ${indexingResults.canonicalIssues ? `
        <div class="idx-detail-row">
          <span class="idx-detail-label">🔗 Canonical Issues:</span>
          <span class="idx-detail-value" style="color:var(--sev-high)">${typeof indexingResults.canonicalIssues === 'number' ? indexingResults.canonicalIssues : (indexingResults.canonicalIssues.count || 0)} pages</span>
        </div>` : ''}
        ${indexingResults.pages?.length ? `
        <details class="idx-pages-detail">
          <summary class="subsection-heading" style="cursor:pointer">Page-level indexing status (${indexingResults.pages.length} pages)</summary>
          <div class="idx-pages-grid">
            ${indexingResults.pages.slice(0, 10).map(p => {
              const path = (p.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
              const status = p.coverageState || p.indexingState || p.status || 'unknown';
              const color = status === 'Submitted and indexed' || status === 'indexed' ? 'var(--success)' : 'var(--sev-high)';
              return `<div class="idx-page-row"><span class="idx-page-path">${esc(path)}</span><span class="idx-page-status" style="color:${color}">${esc(status)}</span></div>`;
            }).join('')}
          </div>
        </details>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>If Google hasn’t indexed a page, no one can find it through search — period. It’s like having a shop with no door. Fix indexing errors to let people in.</span>
        </div>
      </div>
    </details>` : ''}

    <!-- Competitor Leaderboard -->
    ${serpAnalysis?.competitors?.length ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🏅</span>
        <div class="ec-info">
          <span class="ec-title">Competitor Leaderboard</span>
          <span class="ec-hook">${serpAnalysis.competitors.length} domains competing for your keywords${serpAnalysis.competitors[0] ? ' · Top: ' + esc(serpAnalysis.competitors[0].domain || '') : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="competitor-grid">
          ${serpAnalysis.competitors.slice(0, 10).map((c, i) => `
          <div class="competitor-card">
            <span class="comp-rank">#${i + 1}</span>
            <span class="comp-domain">${esc(c.domain || c.url || '')}</span>
            <div class="comp-stats">
              ${c.overlapCount != null ? `<span class="comp-stat">${c.overlapCount} shared keywords</span>` : ''}
              ${c.avgPosition != null ? `<span class="comp-stat">avg pos ${c.avgPosition.toFixed(1)}</span>` : ''}
              ${c.frequency != null ? `<span class="comp-stat">${c.frequency}× seen</span>` : ''}
              ${c.threat != null ? `<span class="comp-stat comp-threat" style="color:${c.threat === 'high' ? 'var(--sev-critical)' : c.threat === 'medium' ? 'var(--sev-medium)' : 'var(--success)'}">${c.threat} threat</span>` : ''}
            </div>
          </div>`).join('')}
        </div>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>These domains are competing for the same people you want. Study their top-ranking pages — what questions do they answer that you don’t? What trust signals do they have that you’re missing?</span>
        </div>
      </div>
    </details>` : ''}

    <!-- Keyword Opportunity Map -->
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🗺️</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Opportunity Map</span>
          <span class="ec-hook">Visual map of impressions vs. position — find your biggest opportunities in the bottom-right quadrant</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="chart-legend">
          <span class="legend-item"><span class="legend-dot" style="background:var(--success)"></span> Top 3</span>
          <span class="legend-item"><span class="legend-dot" style="background:var(--sev-medium)"></span> Page 1 (4-10)</span>
          <span class="legend-item"><span class="legend-dot" style="background:var(--sev-high)"></span> Page 2 (11-20)</span>
          <span class="legend-item"><span class="legend-dot" style="background:var(--sev-critical)"></span> Page 3+ (20+)</span>
        </div>
        <div class="chart-container" id="explore-scatter"></div>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Bottom-right dots = people who are searching for what you offer but choosing competitors because your result isn’t on page 1. These are the easiest wins — they’re already looking for you.</span>
        </div>
      </div>
    </details>

    <!-- Geographic Reach -->
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🌍</span>
        <div class="ec-info">
          <span class="ec-title">Geographic Reach</span>
          <span class="ec-hook">${(d.geoData?.rows || []).length} countries${(geoOpportunities || []).length > 0 ? ' · ' + geoOpportunities.length + ' markets with untapped potential' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="geo-table-container" id="explore-geo"></div>
        ${(geoOpportunities || []).length > 0 ? `
        <div class="geo-opportunities">
          <h3 class="subsection-heading" style="margin-top:var(--space-lg)">🌍 Geographic Opportunities</h3>
          <p class="section-desc">Countries where your CTR is significantly below average.</p>
          <div class="geo-opp-list">
            ${geoOpportunities.map(g => `
            <div class="geo-opp-card">
              <div class="geo-opp-header">
                <strong>${esc(g.country)}</strong>
                <span class="geo-opp-gap" style="color:var(--sev-high)">${g.gapPercent}% below avg CTR</span>
              </div>
              <div class="geo-opp-stats">
                <span>${g.impressions.toLocaleString()} impressions</span>
                <span>${g.clicks} clicks</span>
                <span>${(g.ctr * 100).toFixed(1)}% CTR (avg: ${(g.avgCTR * 100).toFixed(1)}%)</span>
              </div>
              <p class="geo-opp-rec">${esc(g.recommendation)}</p>
            </div>`).join('')}
          </div>
        </div>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>People in these countries are interested in what you offer but your search result isn’t resonating in their context. Consider localized titles, cultural references, or language-specific landing pages.</span>
        </div>
      </div>
    </details>

    <!-- Intent Mismatches -->
    ${mismatches.length > 0 ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">⚠️</span>
        <div class="ec-info">
          <span class="ec-title">Journey-Stage Mismatches</span>
          <span class="ec-hook">${mismatches.length} pages where your content doesn’t match what the user actually wants</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <p class="section-desc">When someone searches with buying intent but lands on an informational page (or vice versa), they bounce. These mismatches are your highest-ROI fixes.</p>
        <div class="mismatch-list">
          ${mismatches.map(m => `
          <div class="mismatch-card">
            <div class="mm-header">
              <span class="mm-query">“${esc(m.query)}”</span>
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
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Each mismatch is a broken promise. The searcher expected X, you delivered Y. Aligning content to intent is the single highest-ROI SEO activity.</span>
        </div>
      </div>
    </details>` : ''}

    <!-- Core Web Vitals & Page Speed -->
    ${d.pageSpeed?.pages?.length ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">⚡</span>
        <div class="ec-info">
          <span class="ec-title">Core Web Vitals</span>
          <span class="ec-hook">${d.pageSpeed.pages.length} pages audited${d.pageSpeed.summary?.avgPerformanceScore != null ? ' · Avg score: ' + Math.round(d.pageSpeed.summary.avgPerformanceScore) + '/100' : ''}${d.pageSpeed.summary?.cwvFailing ? ' · ' + d.pageSpeed.summary.cwvFailing + ' pages failing CWV' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="cwv-summary-grid">
          ${d.pageSpeed.pages.slice(0, 8).map(p => {
            const path = p.url ? (() => { try { return new URL(p.url).pathname; } catch { return p.url; } })() : '?';
            const score = p.performanceScore != null ? Math.round(p.performanceScore) : '?';
            const cwv = p.cwv || {};
            const scoreColor = score >= 90 ? 'var(--success)' : score >= 50 ? 'var(--sev-medium)' : 'var(--sev-critical)';
            return `<div class="cwv-page-card">
              <div class="cwv-page-header">
                <span class="cwv-page-path">${esc(path)}</span>
                <span class="cwv-page-score" style="color:${scoreColor}">${score}/100</span>
              </div>
              <div class="cwv-metrics">
                ${cwv.lcp?.value != null ? `<span class="cwv-metric cwv-${cwv.lcp.rating || 'unknown'}">LCP ${(cwv.lcp.value / 1000).toFixed(2)}s</span>` : ''}
                ${cwv.inp?.value != null ? `<span class="cwv-metric cwv-${cwv.inp.rating || 'unknown'}">INP ${Math.round(cwv.inp.value)}ms</span>` : ''}
                ${cwv.cls?.value != null ? `<span class="cwv-metric cwv-${cwv.cls.rating || 'unknown'}">CLS ${cwv.cls.value.toFixed(3)}</span>` : ''}
                ${cwv.fcp?.value != null ? `<span class="cwv-metric">FCP ${(cwv.fcp.value / 1000).toFixed(2)}s</span>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>
        ${d.pageSpeed.summary?.topIssues?.length ? `
        <div class="cwv-opportunities">
          <h3 class="subsection-heading" style="margin-top:var(--space-lg)">🔧 Top Fixable Issues</h3>
          <div class="cwv-opp-list">
            ${d.pageSpeed.summary.topIssues.slice(0, 6).map(issue => `
            <div class="cwv-opp-row">
              <span class="cwv-opp-title">${esc(issue.title)}</span>
              ${issue.count ? `<span class="cwv-opp-pages">${issue.count} pages</span>` : ''}
              ${issue.severity ? `<span class="cwv-opp-savings">${issue.severity}</span>` : ''}
            </div>`).join('')}
          </div>
        </div>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Google uses Core Web Vitals as a ranking signal. Pages scoring below 50 are actively penalized in search results. Fast, smooth pages earn higher positions AND more engagement — people don't wait for slow sites.</span>
        </div>
      </div>
    </details>` : `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">⚡</span>
        <div class="ec-info">
          <span class="ec-title">Core Web Vitals</span>
          <span class="ec-hook">Awaiting first analysis run</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="empty-state-card">
          <div class="empty-state-icon">⚡</div>
          <h3 class="empty-state-title">Page Speed & Core Web Vitals</h3>
          <p class="empty-state-desc">After the next analysis run, this section will show your Lighthouse performance scores, LCP, INP, CLS metrics per page, and the top fixable speed issues across your site.</p>
          <p class="empty-state-hint">Google uses CWV as a ranking signal — slow pages get penalized in search results.</p>
        </div>
      </div>
    </details>`}

    <!-- Domain Authority & Backlinks -->
    ${d.backlinks ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🔗</span>
        <div class="ec-info">
          <span class="ec-title">Domain Authority</span>
          <span class="ec-hook">Authority score: ${d.backlinks.authorityScore != null ? Math.round(d.backlinks.authorityScore) + '/100' : '?'} (${esc(d.backlinks.estimatedAuthority || 'unknown')})${d.backlinks.pageBottlenecks?.length ? ' · ' + d.backlinks.pageBottlenecks.length + ' pages bottlenecked by authority' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="authority-overview">
          <div class="authority-score-ring">
            <span class="authority-score-value" style="color:${d.backlinks.authorityScore >= 60 ? 'var(--success)' : d.backlinks.authorityScore >= 30 ? 'var(--sev-medium)' : 'var(--sev-critical)'}">${Math.round(d.backlinks.authorityScore || 0)}</span>
            <span class="authority-score-label">Authority</span>
          </div>
          <div class="authority-mode-badge">${d.backlinks.mode === 'api' ? '📡 API Data' : '📊 GSC Estimate'}</div>
        </div>
        ${d.backlinks.signals?.length ? `
        <div class="authority-signals">
          <h3 class="subsection-heading">Authority Signals</h3>
          ${d.backlinks.signals.map(sig => `
          <div class="auth-signal-row">
            <span class="auth-signal-name">${esc(sig.signal || sig.name || '')}</span>
            <span class="auth-signal-value">${esc(String(sig.description || sig.value || ''))}</span>
            <span class="auth-signal-interp ${sig.impact === 'positive' ? 'auth-positive' : sig.impact === 'negative' ? 'auth-negative' : ''}">${esc(sig.impact || sig.interpretation || '')}</span>
          </div>`).join('')}
        </div>` : ''}
        ${d.backlinks.pageBottlenecks?.length ? `
        <div class="authority-bottlenecks">
          <h3 class="subsection-heading" style="margin-top:var(--space-lg)">🚧 Authority Bottlenecks</h3>
          <p class="section-desc">Pages where content is good but backlinks are limiting rankings</p>
          ${d.backlinks.pageBottlenecks.slice(0, 6).map(pb => {
            const path = pb.page ? (() => { try { return new URL(pb.page).pathname; } catch { return pb.page; } })() : '?';
            return `<div class="auth-bn-row">
              <span class="auth-bn-path">${esc(path)}</span>
              <span class="auth-bn-pos">pos ${pb.avgPosition?.toFixed(1) || '?'}</span>
              <span class="auth-bn-imp">${(pb.impressions || 0).toLocaleString()} imp</span>
              <span class="auth-bn-reason">${esc(pb.bottleneck || '')}</span>
            </div>`;
          }).join('')}
        </div>` : ''}
        ${d.backlinks.recommendations?.length ? `
        <div class="authority-recs">
          <h3 class="subsection-heading" style="margin-top:var(--space-lg)">📋 Recommendations</h3>
          ${d.backlinks.recommendations.slice(0, 4).map(rec => {
            const isString = typeof rec === 'string';
            const action = isString ? rec : (rec.action || '');
            const priority = isString ? 'medium' : (rec.priority || 'medium');
            return `
          <div class="auth-rec-row">
            <span class="auth-rec-priority" style="color:${priority === 'high' ? 'var(--sev-high)' : priority === 'critical' ? 'var(--sev-critical)' : 'var(--sev-medium)'}">${esc(priority)}</span>
            <span class="auth-rec-action">${esc(action)}</span>
          </div>`;
          }).join('')}
        </div>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Domain authority represents how much others trust your site. High authority = higher rankings for competitive keywords. Build it through quality content others want to reference and strategic outreach to industry sites.</span>
        </div>
      </div>
    </details>` : `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🔗</span>
        <div class="ec-info">
          <span class="ec-title">Domain Authority</span>
          <span class="ec-hook">Awaiting first analysis run</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="empty-state-card">
          <div class="empty-state-icon">🔗</div>
          <h3 class="empty-state-title">Domain Authority & Backlink Analysis</h3>
          <p class="empty-state-desc">After the next analysis, this section will estimate your domain authority score, show authority signals, identify pages bottlenecked by weak backlinks, and give link-building recommendations.</p>
          <p class="empty-state-hint">Authority determines how well you compete for high-value keywords — it's the #1 off-page ranking factor.</p>
        </div>
      </div>
    </details>`}

    <!-- Content Briefs — Gaps to Fill -->
    ${d.contentBriefs?.briefs?.length ? `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">📝</span>
        <div class="ec-info">
          <span class="ec-title">Content Briefs</span>
          <span class="ec-hook">${d.contentBriefs.briefs.length} content opportunities${d.contentBriefs.summary?.estimatedTotalTrafficPotential ? ' · ~' + Math.round(d.contentBriefs.summary.estimatedTotalTrafficPotential).toLocaleString() + ' potential monthly visits' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <p class="section-desc">These are topics your audience searches for but you haven't covered yet. Each brief is a ready-to-write article blueprint.</p>
        <div class="content-briefs-grid">
          ${d.contentBriefs.briefs.slice(0, 6).map(brief => {
            const displayTitle = (brief.titles && brief.titles[0]) || brief.title || brief.primaryKeyword || 'Untitled';
            const intentType = brief.intent?.type || brief.searchIntent || '';
            const traffic = brief.trafficPotential || brief.estimatedTraffic;
            const wordCount = typeof brief.wordCountTarget === 'object' ? brief.wordCountTarget?.target : (brief.wordCountTarget || brief.recommendedWordCount);
            return `
          <div class="cb-card">
            <div class="cb-header">
              <span class="cb-title">${esc(displayTitle)}</span>
              ${intentType ? `<span class="cb-intent cb-intent-${intentType.toLowerCase()}">${esc(intentType)}</span>` : ''}
            </div>
            ${brief.primaryKeyword ? `<div class="cb-keyword">🎯 "${esc(brief.primaryKeyword)}"</div>` : ''}
            <div class="cb-meta">
              ${traffic ? `<span class="cb-traffic">~${Math.round(traffic).toLocaleString()} visits/mo</span>` : ''}
              ${wordCount ? `<span class="cb-length">${wordCount.toLocaleString()} words</span>` : ''}
              ${brief.competitionLevel ? `<span class="cb-comp">${esc(brief.competitionLevel)} competition</span>` : ''}
            </div>
            ${brief.outline?.length ? `
            <div class="cb-outline">
              <strong>Outline:</strong>
              <ol class="cb-outline-list">
                ${brief.outline.slice(0, 4).map(h => `<li>${esc(h.heading || h)}</li>`).join('')}
                ${brief.outline.length > 4 ? `<li class="cb-more">+${brief.outline.length - 4} more sections</li>` : ''}
              </ol>
            </div>` : ''}
            ${brief.relatedKeywords?.length ? `<div class="cb-related">Related: ${brief.relatedKeywords.slice(0, 4).map(k => '<span class="cb-kw-chip">' + esc(k) + '</span>').join('')}</div>` : ''}
          </div>`;
          }).join('')}
        </div>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Each brief represents people who are searching for answers you could provide — but currently can't find you. Creating this content captures traffic your competitors are getting by default. Start with the highest-traffic-potential brief.</span>
        </div>
      </div>
    </details>` : `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">📝</span>
        <div class="ec-info">
          <span class="ec-title">Content Briefs</span>
          <span class="ec-hook">Awaiting first analysis run</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="empty-state-card">
          <div class="empty-state-icon">📝</div>
          <h3 class="empty-state-title">Content Briefs & Opportunities</h3>
          <p class="empty-state-desc">After the next analysis, this section will present ready-to-write article blueprints — complete with titles, outlines, word count targets, and keyword clusters — for topics your audience searches but you haven't covered yet.</p>
          <p class="empty-state-hint">Each brief is a gap where your competitors are capturing traffic by default. Start with the highest-potential one.</p>
        </div>
      </div>
    </details>`}

  </div><!-- end explore-cards -->

  <!-- All Insights — the complete action queue -->
  <section class="explore-section" style="margin-top:var(--space-xl)">
    <h2 class="section-heading">Every Opportunity <span class="count-badge">${ranked.length}</span></h2>
    <p class="section-desc">Each row is a gap between what users want and what they get from you right now. Click "Start →" to close that gap, page by page.</p>
    <div class="explore-filter-bar">
      <button class="filter-btn active" data-filter="all" data-type="severity" onclick="filterExplore('all', this)">All (${ranked.length})</button>
      <button class="filter-btn" data-filter="critical" data-type="severity" onclick="filterExplore('critical', this)">Critical</button>
      <button class="filter-btn" data-filter="high" data-type="severity" onclick="filterExplore('high', this)">High</button>
      <button class="filter-btn" data-filter="medium" data-type="severity" onclick="filterExplore('medium', this)">Medium</button>
      <button class="filter-btn" data-filter="low" data-type="severity" onclick="filterExplore('low', this)">Low</button>
    </div>
    <div class="explore-insights" id="explore-insights">
      ${ranked.map((p, i) => renderExploreRow(p, i)).join('')}
    </div>
    ${ranked.length === 0 ? '<p class="empty-state">No insights yet — click ⟳ in the top bar to run an analysis.</p>' : ''}
  </section>
</main>


<!-- ═══════ AI VIEW ═══════ -->
<main class="view view-ai" id="view-ai" role="tabpanel" aria-labelledby="tab-ai" aria-hidden="true">

  <!-- AI Engine Status -->
  <section class="ai-header-section">
    <div class="ai-header-card">
      <div class="ai-header-icon">⬡</div>
      <div class="ai-header-info">
        <h2>AI Engine</h2>
        <p class="help-text" id="ai-status-text">${aiEngineStatus?.available
          ? 'Connected via ' + esc(aiEngineStatus.connectionMethod || 'http') + ' · ' + (aiEngineStatus.capabilities || []).length + ' capabilities active'
          : 'AI Engine is offline — content analysis and chat are unavailable'}</p>
      </div>
      <span class="ai-live-dot ${aiEngineStatus?.available ? 'ai-online' : 'ai-offline'}"></span>
    </div>
    ${aiEngineStatus?.capabilities?.length ? `
    <div class="ai-capabilities">
      ${aiEngineStatus.capabilities.map(c => `<span class="ai-cap-chip">${esc(typeof c === 'string' ? c : c.name || c.id || 'unknown')}</span>`).join('')}
    </div>` : ''}
  </section>

  <!-- AI Chat -->
  <section class="ai-chat-section">
    <h3 class="subsection-heading">Ask AI About Your Site</h3>
    <p class="section-desc">Chat with the AI Engine about your search visibility, content strategy, or specific SEO questions. It has full context of your analytics data.</p>
    <div class="ai-chat-container" id="ai-chat-container">
      <div class="ai-chat-messages" id="ai-chat-messages">
        <div class="ai-chat-msg ai-msg-system">
          <span class="ai-msg-icon">⬡</span>
          <div class="ai-msg-body">Hi! I'm your AI SEO assistant. I have context on your site's analytics — ask me anything about your search visibility, content strategy, or technical SEO.</div>
        </div>
      </div>
      <div class="ai-chat-input-area">
        <input type="text" class="ai-chat-input" id="ai-chat-input" placeholder="Ask about your site's SEO..." onkeydown="if(event.key==='Enter')sendAIChat()">
        <button class="ai-chat-send" onclick="sendAIChat()" ${!aiEngineStatus?.available ? 'disabled' : ''}>Send</button>
      </div>
      <div class="ai-chat-suggestions">
        <button class="ai-suggest-chip" onclick="askAISuggestion('What are my biggest SEO opportunities right now?')">Biggest opportunities</button>
        <button class="ai-suggest-chip" onclick="askAISuggestion('Which pages should I optimize first for better rankings?')">Pages to optimize</button>
        <button class="ai-suggest-chip" onclick="askAISuggestion('What content strategy would improve my click-through rate?')">Improve CTR</button>
        <button class="ai-suggest-chip" onclick="askAISuggestion('Are there any technical SEO issues I should address?')">Technical issues</button>
      </div>
    </div>
  </section>

  <!-- AI Content Rewrites (full list) -->
  <section class="ai-rewrites-full-section">
    <h3 class="subsection-heading">Content Rewrites <span class="ai-badge">⬡ AI Engine</span></h3>
    <p class="section-desc">AI-generated title and description rewrites based on search intent analysis and keyword data.</p>
    <div class="ai-rewrites-controls">
      <button class="btn-small" onclick="generateContentRewrites()" ${!aiEngineStatus?.available ? 'disabled' : ''}>
        🔄 Generate New Rewrites
      </button>
      <button class="btn-small" onclick="loadContentRewrites()">
        📥 Refresh Rewrites
      </button>
    </div>
    <div class="ai-rewrites-list" id="ai-rewrites-list">
      ${contentRewrites?.rewrites?.length ? contentRewrites.rewrites.map(rw => {
        const path = (rw.url || '').replace(new RegExp('^https?://[^/]+'), '') || '/';
        const titleStr = rwStr(rw.title);
        const descStr = rwStr(rw.description);
        return `<div class="ai-rewrite-card-full">
          <div class="ai-rw-url-full">${rw.url ? '<a href="' + esc(rw.url) + '" target="_blank" rel="noopener">' + esc(path) + '</a>' : esc(path)}</div>
          ${titleStr ? `
          <div class="ai-rw-field">
            <span class="ai-rw-label">Title</span>
            <div class="ai-rw-before">${esc(rwStr(rw.originalTitle) || rwStr(rw.currentTitle) || '—')}</div>
            <div class="ai-rw-after">${esc(titleStr)} <button class="copy-btn" onclick="copySibling(this)">📋</button></div>
          </div>` : ''}
          ${descStr ? `
          <div class="ai-rw-field">
            <span class="ai-rw-label">Description</span>
            <div class="ai-rw-before">${esc(rwStr(rw.originalDescription) || rwStr(rw.currentDescription) || '—')}</div>
            <div class="ai-rw-after">${esc(descStr)} <button class="copy-btn" onclick="copySibling(this)">📋</button></div>
          </div>` : ''}
          ${rw.reasoning ? `<div class="ai-rw-reasoning"><strong>AI Reasoning:</strong> ${esc(rwStr(rw.reasoning))}</div>` : ''}
          ${rw.confidence ? (() => { const c = Math.round(rw.confidence > 1 ? rw.confidence : rw.confidence * 100); return `<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ${c}%"></span> ${c}% confidence</div>`; })() : ''}
        </div>`;
      }).join('') : '<div class="empty-state-card"><span class="empty-icon">⬡</span><p>No content rewrites yet.</p><p class="help-text">Click "Generate New Rewrites" to have the AI Engine optimize your page titles and descriptions.</p></div>'}
    </div>
  </section>

  <!-- AI Forecasts -->
  <section class="ai-forecast-section">
    <h3 class="subsection-heading">AI Traffic Forecasts <span class="ai-badge">⬡ Predictive</span></h3>
    <p class="section-desc">AI-powered predictions for your search traffic based on current trends, seasonality, and optimization potential.</p>
    <div class="ai-forecast-controls">
      <button class="btn-small" onclick="generateForecasts()" ${!aiEngineStatus?.available ? 'disabled' : ''}>
        🔮 Generate Forecasts
      </button>
      <button class="btn-small" onclick="loadForecasts()">
        📥 Refresh Forecasts
      </button>
    </div>
    <div class="ai-forecast-container" id="ai-forecast-container">
      ${aiForecasts?.predictions?.length ? `
      ${aiForecasts.overallOutlook ? `
      <div class="ai-fc-outlook">
        <span class="ai-fc-outlook-icon">⬡</span>
        <p>${esc(aiForecasts.overallOutlook)}</p>
      </div>` : ''}
      <div class="ai-forecast-grid">
        ${aiForecasts.predictions.slice(0, 6).map(f => {
          const pct = f.changePercent || 0;
          // For position, positive change = worse (invert sentiment)
          const isGood = f.invertSentiment ? pct <= 0 : pct >= 0;
          const changeClass = isGood ? 'positive' : 'negative';
          const suffix = f.displaySuffix || '';
          const fmtVal = (v) => v != null ? v.toLocaleString() + suffix : '—';
          const confPct = f.confidence ? Math.round((f.confidence > 1 ? f.confidence : f.confidence * 100)) : 0;
          return `
          <div class="ai-forecast-card">
            <div class="ai-fc-metric">${esc(f.metric || f.keyword || 'Traffic')}</div>
            <div class="ai-fc-values">
              <span class="ai-fc-current">${fmtVal(f.currentValue)}</span>
              <span class="ai-fc-arrow">→</span>
              <span class="ai-fc-predicted">${fmtVal(f.predictedValue)}</span>
            </div>
            <div class="ai-fc-change ${changeClass}">
              ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% predicted${f.invertSentiment && pct > 0 ? ' ⚠' : ''}
            </div>
            ${confPct > 0 ? `<div class="ai-rw-confidence"><span class="ai-confidence-bar" style="--confidence: ${confPct}%"></span> ${confPct}% confidence</div>` : ''}
            ${f.reasoning ? `<div class="ai-fc-reasoning">${esc(f.reasoning)}</div>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${(aiForecasts.risks?.length || aiForecasts.opportunities?.length) ? `
      <div class="ai-fc-signals">
        ${aiForecasts.risks?.length ? `
        <div class="ai-fc-signal-group">
          <h4 class="ai-fc-signal-heading ai-fc-risks-heading">⚠ Risks</h4>
          <ul class="ai-fc-signal-list">${aiForecasts.risks.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
        </div>` : ''}
        ${aiForecasts.opportunities?.length ? `
        <div class="ai-fc-signal-group">
          <h4 class="ai-fc-signal-heading ai-fc-opps-heading">✦ Opportunities</h4>
          <ul class="ai-fc-signal-list">${aiForecasts.opportunities.map(o => `<li>${esc(o)}</li>`).join('')}</ul>
        </div>` : ''}
      </div>` : ''}
      ${aiForecasts.summary ? `<div class="ai-forecast-summary"><strong>Summary:</strong> ${esc(aiForecasts.summary)}</div>` : ''}
      ` : '<div class="empty-state-card"><span class="empty-icon">📊</span><p>No AI forecasts available yet.</p><p class="help-text">Click "🔮 Generate Forecasts" to have the AI Engine predict your traffic trends.</p></div>'}
    </div>
  </section>

  <!-- AI Summary -->
  ${aiSummary ? `
  <section class="ai-summary-section">
    <h3 class="subsection-heading">AI Analysis Summary</h3>
    <div class="ai-summary-content">${esc(aiSummary)}</div>
  </section>` : ''}

</main>


<!-- ═══════ NOTE MODAL ═══════ -->
<div class="modal-overlay" id="note-modal">
  <div class="modal-card">
    <h3 id="note-modal-title">Add a note</h3>
    <textarea id="note-modal-input" rows="3" placeholder="What did you do? Any observations?"></textarea>
    <div class="modal-btns">
      <button class="btn-secondary" onclick="closeNoteModal()">Cancel</button>
      <button class="btn-primary" onclick="submitNote()">Save Note</button>
    </div>
  </div>
</div>

<!-- Toast -->
<div id="cockpit-toast" class="toast"></div>

<!-- Export menu -->
<div class="export-menu" id="export-menu" style="display:none">
  <button onclick="exportPrint()">🖨️ Print / PDF</button>
  <button onclick="exportJSON()">📋 Export JSON</button>
  <button onclick="shareURL()">🔗 Copy Share Link</button>
  <button onclick="closeExportMenu()">Cancel</button>
</div>

<!-- Celebration -->
<div id="celebration" class="celebration"></div>

<!-- Data payload -->
<script>
  window.__cockpitData = ${buildClientDataJSON(d)};
<\/script>
<script>${getCockpitJS()}<\/script>
</body>
</html>`;
}


// ═══════════════════════════════════════════════════════════════════
// COMPONENT RENDERERS
// ═══════════════════════════════════════════════════════════════════

function renderKPICard(label, value, delta, modifier, context) {
  const deltaHTML = delta != null
    ? `<span class="kpi-delta ${modifier === 'lower-better' ? (delta < 0 ? 'positive' : delta > 0 ? 'negative' : '') : (delta > 0 ? 'positive' : delta < 0 ? 'negative' : '')}">${delta > 0 ? '+' : ''}${typeof delta === 'number' ? delta.toFixed(1) : delta}%</span>`
    : '';
  return `
    <div class="kpi-card" ${context ? `title="${esc(context)}"` : ''}>
      <span class="kpi-value">${value}</span>
      <span class="kpi-label">${label} ${deltaHTML}</span>
      ${context ? `<span class="kpi-context">${esc(context)}</span>` : ''}
    </div>`;
}

function renderPriorityCard(p, index, compressed = false) {
  const severityClass = p.severity === 'critical' ? 'sev-critical' : p.severity === 'high' ? 'sev-high' : p.severity === 'medium' ? 'sev-medium' : 'sev-low';

  // Compressed version for Pulse tab
  if (compressed) {
    return `
    <div class="priority-card ${severityClass} priority-compressed" onclick="switchView('action')" style="cursor: pointer;">
      <div class="pc-rank">#${index + 1}</div>
      <div class="pc-title">${esc(truncate(p.title, 60))}</div>
      <div class="pc-arrow">→</div>
    </div>`;
  }

  // Full version for Action tab
  const effortIcon = p.effort === 'low' ? '⚡' : p.effort === 'medium' ? '🔧' : '🏗️';
  const impactLabel = p.estimatedImpact >= 3 ? 'High impact' : p.estimatedImpact >= 2 ? 'Medium impact' : 'Low impact';
  const intentIcons = { transactional: '💰', commercial: '🛒', informational: 'ℹ️', navigational: '🧭' };
  const intentLabels = { transactional: 'Decision stage', commercial: 'Consideration stage', informational: 'Awareness stage', navigational: 'Brand search' };
  const intentBadge = p.keywordIntent ? `<span class="pc-badge pc-intent pc-intent-${p.keywordIntent}">${intentIcons[p.keywordIntent] || ''} ${intentLabels[p.keywordIntent] || p.keywordIntent}</span>` : '';
  const projectedOutcome = p.projectedImpact?.projectedValue && p.projectedImpact?.currentValue
    ? `<div class="pc-outcome"><span class="pc-outcome-icon">🎯</span> Expected: ${p.projectedImpact.metric || 'clicks'} from ${p.projectedImpact.currentValue} → ${p.projectedImpact.projectedValue}${p.projectedImpact.confidence ? ' (' + Math.round(p.projectedImpact.confidence * 100) + '% confidence)' : ''}</div>`
    : p.expectedOutcome ? `<div class="pc-outcome"><span class="pc-outcome-icon">🎯</span> ${esc(truncate(p.expectedOutcome, 120))}</div>` : '';

  return `
    <div class="priority-card ${severityClass}" data-priority-id="${esc(p.id)}" data-severity="${p.severity}">
      <div class="pc-rank">#${index + 1}</div>
      <div class="pc-body">
        <h3 class="pc-title">${esc(p.title)}</h3>
        <p class="pc-why">${esc(truncate(p.why, 160))}</p>
        ${projectedOutcome}
        <div class="pc-meta">
          ${intentBadge}
          <span class="pc-badge pc-impact">${impactLabel}</span>
          <span class="pc-badge pc-effort">${effortIcon} ${esc(p.effortTime)}</span>
          ${p.pageCount > 0 ? `<span class="pc-badge pc-pages">${p.pageCount} page${p.pageCount !== 1 ? 's' : ''}</span>` : ''}
          ${p.businessValueScore >= 7 ? '<span class="pc-badge pc-bv">💎 Revenue-critical</span>' : ''}
        </div>
      </div>
      <button class="pc-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}

function renderExploreRow(p, index) {
  const severityDot = p.severity === 'critical' ? '🔴' : p.severity === 'high' ? '🟠' : p.severity === 'medium' ? '🟡' : '🟢';
  const statusLabel = p.status === 'completed' ? '\u2705' : p.status === 'acted' ? '\ud83d\udfe6' : p.status === 'dismissed' ? '\u274c' : '';
  return `
    <div class="explore-row" data-severity="${p.severity}" data-status="${p.status || 'not-started'}" data-id="${esc(p.id)}">
      <span class="er-dot">${severityDot}</span>
      <span class="er-title">${esc(p.title)}</span>
      <span class="er-status">${statusLabel}</span>
      <span class="er-pages">${p.pageCount > 0 ? p.pageCount + ' pages' : ''}</span>
      <span class="er-effort">${esc(p.effortTime)}</span>
      <button class="er-start" onclick="startPriority('${esc(p.id)}')">Start →</button>
    </div>`;
}

function truncate(str, max) {
  if (!str || str.length <= max) return str || '';
  return str.substring(0, max - 1) + '…';
}

function buildClientDataJSON(d) {
  const payload = {
    ranked: d.ranked.map(p => ({
      id: p.id, type: p.type, title: p.title, why: p.why, severity: p.severity,
      rank: p.rank, effort: p.effort, effortTime: p.effortTime,
      pageCount: p.pageCount, pageDetails: p.pageDetails, status: p.status,
      actions: p.actions, evidence: p.evidence, estimatedImpact: p.estimatedImpact,
      keywordIntent: p.keywordIntent || null,
      category: p.category || null,
      businessValueScore: p.businessValueScore || null,
      expectedOutcome: p.expectedOutcome || null,
      projectedImpact: p.projectedImpact || null,
      affectedKeywords: p.affectedKeywords || []
    })),
    quickWins: d.quickWins,
    scatter: d.scatterData,
    geo: d.geoData,
    sparklines: d.sparklineData,
    health: d.health,
    kpis: d.kpis,
    progress: d.progress,
    meta: d.meta,
    siteStats: d.siteStats || {},
    keywordTrends: d.keywordTrends || {},
    verdict: d.verdict || null,
    aiSummary: d.aiSummary || null,
    aiEngineStatus: d.aiEngineStatus || null,
    contentRewrites: d.contentRewrites || null,
    aiForecasts: d.aiForecasts || null,
    wowDeltas: d.wowDeltas || null,
    impactData: d.impactData || null,
    kpiTrend: d.kpiTrend || null,
    actionEvents: d.actionEvents || [],
    // Newly surfaced data for client-side rendering
    intentAnalysis: d.intentAnalysis || null,
    serpAnalysis: d.serpAnalysis ? { competitors: (d.serpAnalysis.competitors || []).slice(0, 15) } : null,
    indexingResults: d.indexingResults || null,
    geoOpportunities: d.geoOpportunities || [],
    contentInsights: d.contentInsights ? { summary: d.contentInsights.summary || null, pages: (d.contentInsights.pages || []).slice(0, 20) } : null
  };
  return JSON.stringify(payload).replace(/<\//g, '<\\/');
}
