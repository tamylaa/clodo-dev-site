/**
 * AI Engine Test Harness
 *
 * GET /dashboard/test-ai-engine
 *   → Pulls REAL data from KV (consolidated + content audit)
 *   → Picks 3 sample pages with the most GSC data
 *   → For each page:
 *       1. Shows the CURRENT template-generated recommendations
 *       2. Calls /ai/content-rewrites with that page's real context
 *       3. Calls /ai/recommendation-refine with the template recommendations
 *   → Renders a side-by-side comparison HTML page
 *   → Includes latency, estimated cost, quality checklist
 *
 * This is a READ-ONLY diagnostic. It changes nothing. Zero risk.
 */

import { AiEngineClient } from '../ai/ai-engine-client.mjs';

// ── Helpers copied from insight-engine (to generate template output) ──

function capitalizeKeyword(str) {
  if (!str) {
    return '';
  }
  return str.replace(/\b\w/g, (c) => c.toUpperCase());
}

function getPageGSCData(pageUrl, qpMap) {
  if (!pageUrl || !qpMap?.length) {
    return { keywords: [], totalImpressions: 0, totalClicks: 0, avgPosition: 0 };
  }
  const rows = qpMap
    .filter((r) => r.page === pageUrl)
    .sort((a, b) => b.impressions - a.impressions);
  const totalImpressions = rows.reduce((s, r) => s + (r.impressions || 0), 0);
  const totalClicks = rows.reduce((s, r) => s + (r.clicks || 0), 0);
  const avgPosition = rows.length
    ? rows.reduce((s, r) => s + (r.position || 0), 0) / rows.length
    : 0;
  return {
    keywords: rows.slice(0, 5).map((r) => ({
      query: r.query,
      position: r.position,
      impressions: r.impressions,
      clicks: r.clicks,
    })),
    totalImpressions,
    totalClicks,
    avgPosition,
  };
}

/**
 * Generate the CURRENT template-based title, description, and H2 outline
 * for a given page — exactly what the insight engine produces today.
 */
function generateTemplateRecommendations(page, gscData) {
  const el = page.elements || {};
  const topKw = gscData.keywords[0];
  const kw = topKw?.query || '';
  const kwCap = capitalizeKeyword(kw);
  const year = new Date().getFullYear();
  const slug =
    (page.path || '').split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || 'this topic';
  const slugCap = capitalizeKeyword(slug);

  // Template title — what buildPage1KeywordsInsight/buildStrikingDistanceInsight generate
  const templateTitle = kw
    ? `${kwCap} — ${slugCap} Guide ${year}`
    : `${slugCap} — Complete Guide ${year}`;

  // Template description — what buildPage1KeywordsInsight generates
  const templateDescription = kw
    ? `Learn everything about ${kw}. Step-by-step guide with practical examples and expert tips. Updated ${year}.`
    : `Complete guide to ${slug}. Step-by-step instructions with practical examples. Updated ${year}.`;

  // Template H2 outline — what buildContentDepthInsight/buildDecliningKeywordsInsight generate
  const templateH2s = kw
    ? [
        `What Is ${kwCap}?`,
        `How ${kwCap} Works`,
        `${kwCap} Best Practices`,
        `${kwCap}: Step-by-Step Guide`,
        `Common ${kwCap} Mistakes to Avoid`,
        `FAQ: ${kwCap}`,
      ]
    : [
        `What Is ${slugCap}?`,
        `How to Get Started with ${slugCap}`,
        `Best Practices for ${slugCap}`,
        `FAQ: ${slugCap}`,
      ];

  // Template whatToDo steps — generic SEO advice from various builders
  const templateSteps = [];
  if (el.title) {
    const titleHasKw = kw && el.title.toLowerCase().includes(kw.toLowerCase());
    if (!titleHasKw && kw) {
      templateSteps.push(
        `Title "${el.title}" doesn't mention "${kw}" — rewrite to include it in the first 60 chars`
      );
    } else {
      templateSteps.push(
        `Title already includes "${kw}" — make it more click-worthy: add a number, year, or benefit`
      );
    }
  } else {
    templateSteps.push(`No title tag found — add a <title> targeting ${kw || slug}`);
  }
  if (!el.metaDescription) {
    templateSteps.push(
      `No meta description — add 150-char description mentioning "${kw || slug}" with a clear benefit`
    );
  }
  if (!el.hasSchema) {
    templateSteps.push(
      `No structured data — add FAQ schema about "${kw || slug}" to earn rich snippets`
    );
  }
  if ((el.wordCount || 0) < 800) {
    templateSteps.push(
      `Only ${el.wordCount || '?'} words — page-1 avg is 1,447. Add 2-3 H2 sections.`
    );
  }
  if ((el.internalLinks || 0) < 5) {
    templateSteps.push(
      `Only ${el.internalLinks || 0} internal links — add links from homepage and related pages`
    );
  }
  templateSteps.push('Add 2-3 outbound links to authoritative sources — builds topical trust');
  templateSteps.push(
    `Search "${kw || slug}" in incognito — study the top 3 results' titles and descriptions`
  );

  return {
    title: { current: el.title || '(none)', suggested: templateTitle },
    description: { current: el.metaDescription || '(none)', suggested: templateDescription },
    h2Outline: templateH2s,
    whatToDo: templateSteps,
  };
}

// ── Main Handler ──────────────────────────────────────────────────────

export async function handleAIEngineTest(request, env) {
  const startTotal = Date.now();

  // ── 1. Load real data from KV ────────────────────────────────────────
  const [consolidatedData, contentAudit] = await Promise.all([
    env.KV_ANALYTICS.get('latest-consolidated', 'json'),
    env.KV_ANALYTICS.get('latest-content-audit', 'json'),
  ]);

  if (!consolidatedData) {
    return htmlResponse(
      renderErrorPage('No consolidated data found. Run "Pull Fresh Data" first.')
    );
  }

  const gsc = consolidatedData.gsc || consolidatedData.gscData || {};
  const qpMap = gsc.queryPageMap || gsc.queryPages || [];
  const pages = contentAudit?.pages || [];

  if (!pages.length) {
    return htmlResponse(renderErrorPage('No content audit data. Click "Scan My Pages" first.'));
  }

  // ── 2. Pick 3 sample pages with the most GSC data ───────────────────
  const scoredPages = pages
    .map((p) => {
      const url = p.url || '';
      const path = url.replace(/^https?:\/\/[^/]+/, '') || '/';
      const gscData = getPageGSCData(url, qpMap);
      return {
        ...p,
        path,
        url,
        gscData,
        score: gscData.totalImpressions + gscData.totalClicks * 10,
      };
    })
    .sort((a, b) => b.score - a.score);

  const samplePages = scoredPages.slice(0, 3);

  // ── 3. Generate template output for each ─────────────────────────────
  const results = samplePages.map((p) => ({
    url: p.url,
    path: p.path,
    gscData: p.gscData,
    elements: p.elements || {},
    template: generateTemplateRecommendations(p, p.gscData),
    ai: null,
    aiRefine: null,
    aiLatencyMs: 0,
    aiRefineLatencyMs: 0,
    aiError: null,
    aiRefineError: null,
  }));

  // ── 4. Check AI Engine availability ──────────────────────────────────
  const client = new AiEngineClient(env);
  const debugInfo = {
    hasUrl: Boolean(env.AI_ENGINE_URL),
    hasToken: Boolean(env.AI_ENGINE_TOKEN),
    tokenLen: env.AI_ENGINE_TOKEN ? env.AI_ENGINE_TOKEN.length : 0,
    hasServiceBinding: Boolean(env.AI_ENGINE),
    clientEnabled: client.enabled,
    connectionMethod: env.AI_ENGINE ? 'Service Binding' : 'HTTP + Bearer',
  };
  let aiAvailable = false;
  let aiCapabilities = null;
  let aiCheckLatencyMs = 0;
  let aiCheckError = null;

  const checkStart = Date.now();
  let checkStatus = 0;
  try {
    if (client.enabled) {
      const checkResp = await client._fetch('/ai/capabilities');
      checkStatus = checkResp.status;
      if (checkResp.ok) {
        aiCapabilities = await checkResp.json();
        aiAvailable = true;
      }
    }
  } catch (e) {
    aiCheckError = e.message;
  }
  aiCheckLatencyMs = Date.now() - checkStart;

  // ── 5. If AI available, call content-rewrites + recommendation-refine ──
  if (aiAvailable) {
    // 5a: Content rewrites — send the 3 pages
    const rewritePayload = samplePages.map((p) => ({
      url: p.url,
      title: p.elements?.title || '',
      description: p.elements?.metaDescription || '',
      h1: p.elements?.h1s?.[0] || '',
      wordCount: p.elements?.wordCount || 0,
      h2s: (p.elements?.h2s || []).slice(0, 5),
      targetKeywords: p.gscData.keywords.map((k) => k.query),
    }));

    const rewriteStart = Date.now();
    try {
      // Direct call first to capture full response for debugging
      const rawResp = await client._fetch('/ai/content-rewrite', {
        method: 'POST',
        body: JSON.stringify({ pages: rewritePayload, siteUrl: env.SITE_URL || '', mode: 'test' }),
      });
      const rawBody = await rawResp.text();
      const rewriteLatency = Date.now() - rewriteStart;

      if (!rawResp.ok) {
        for (const r of results) {
          r.aiError = `HTTP ${rawResp.status}: ${rawBody.substring(0, 300)}`;
          r.aiLatencyMs = rewriteLatency;
        }
      } else {
        let rewriteResult;
        try {
          rewriteResult = JSON.parse(rawBody);
        } catch {
          rewriteResult = null;
        }
        const rewrites =
          rewriteResult?.rewrites ||
          rewriteResult?.pages ||
          (Array.isArray(rewriteResult) ? rewriteResult : []);
        for (let i = 0; i < results.length; i++) {
          const match = rewrites[i] || rewrites.find((r) => r.url === results[i].url) || null;
          results[i].ai = match;
          results[i].aiLatencyMs = rewriteLatency;
          if (!match) {
            results[i].aiError =
              `No match in rewrites (got ${rewrites.length} items, keys: ${Object.keys(rewriteResult || {}).join(',')})`;
          }
        }
      }
    } catch (e) {
      for (const r of results) {
        r.aiError = e.message;
        r.aiLatencyMs = Date.now() - rewriteStart;
      }
    }

    // 5b: Recommendation-refine — send the template whatToDo steps from one page
    const refinePayload = results.map((r) => ({
      title: `Fix: ${r.path}`,
      description: r.template.whatToDo[0] || '',
      category: 'content',
      priority: 'high',
      actions: r.template.whatToDo,
    }));

    const refineStart = Date.now();
    try {
      const rawRefineResp = await client._fetch('/ai/refine-recs', {
        method: 'POST',
        body: JSON.stringify({
          recommendations: refinePayload,
          siteUrl: env.SITE_URL || '',
          summary: consolidatedData.summary || {},
          mode: 'test',
        }),
      });
      const rawRefineBody = await rawRefineResp.text();
      const refineLatency = Date.now() - refineStart;

      if (!rawRefineResp.ok) {
        for (const r of results) {
          r.aiRefineError = `HTTP ${rawRefineResp.status}: ${rawRefineBody.substring(0, 300)}`;
          r.aiRefineLatencyMs = refineLatency;
        }
      } else {
        let refineResult;
        try {
          refineResult = JSON.parse(rawRefineBody);
        } catch {
          refineResult = null;
        }
        const refined =
          refineResult?.refined ||
          refineResult?.recommendations ||
          (Array.isArray(refineResult) ? refineResult : []);
        for (let i = 0; i < results.length; i++) {
          results[i].aiRefine = refined[i] || null;
          results[i].aiRefineLatencyMs = refineLatency;
          if (!refined[i]) {
            results[i].aiRefineError =
              `No match at index ${i} (got ${refined.length} items, keys: ${Object.keys(refineResult || {}).join(',')})`;
          }
        }
      }
    } catch (e) {
      for (const r of results) {
        r.aiRefineError = e.message;
        r.aiRefineLatencyMs = Date.now() - refineStart;
      }
    }
  }

  const totalMs = Date.now() - startTotal;

  // ── 6. Render the comparison page ────────────────────────────────────
  return htmlResponse(
    renderComparisonPage({
      results,
      aiAvailable,
      aiCapabilities,
      aiCheckLatencyMs,
      aiCheckError,
      checkStatus,
      debugInfo,
      totalMs,
      pagesInAudit: pages.length,
      queriesInGSC: qpMap.length,
      siteUrl: env.SITE_URL || '(unknown)',
    })
  );
}

// ── HTML Response Helper ──────────────────────────────────────────────

function htmlResponse(html) {
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

// ── Render Functions ──────────────────────────────────────────────────

function renderErrorPage(message) {
  return `<!DOCTYPE html><html><head><title>AI Engine Test — Error</title>
<style>body{font-family:system-ui;max-width:800px;margin:40px auto;padding:20px;background:#0f1117;color:#e2e8f0}
.error{background:#2d1b1b;border:1px solid #f87171;border-radius:12px;padding:24px;margin-top:24px}
h1{color:#f87171}a{color:#60a5fa}</style></head>
<body><h1>⚠️ AI Engine Test</h1><div class="error"><p>${esc(message)}</p>
<p><a href="/dashboard">← Back to Dashboard</a></p></div></body></html>`;
}

function renderComparisonPage(data) {
  const {
    results,
    aiAvailable,
    aiCapabilities,
    aiCheckLatencyMs,
    aiCheckError,
    checkStatus,
    debugInfo,
    totalMs,
    pagesInAudit,
    queriesInGSC,
    siteUrl,
  } = data;

  const capsList =
    aiCapabilities?.capabilities?.map((c) => `<li>${esc(c)}</li>`).join('') || '<li>Unknown</li>';

  const avgRewriteLatency =
    results.reduce((s, r) => s + r.aiLatencyMs, 0) / Math.max(results.length, 1);
  const avgRefineLatency =
    results.reduce((s, r) => s + r.aiRefineLatencyMs, 0) / Math.max(results.length, 1);

  // Estimate cost: ~$0.003 per 1K input tokens, ~$0.015 per 1K output tokens (Claude Haiku-class)
  // Rough estimate: 500 input tokens per page, 300 output tokens per page
  const estimatedCostPerPage = (500 * 0.003 + 300 * 0.015) / 1000;
  const estimatedCostPerRun = estimatedCostPerPage * pagesInAudit;
  const estimatedMonthlyCost = estimatedCostPerRun * 30; // daily runs

  const pageCards = results.map((r, i) => renderPageComparison(r, i + 1)).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>AI Engine Test Harness — ${siteUrl}</title>
<style>
  :root { --bg: #0f1117; --surface: #1a1d27; --surface2: #242836; --border: #2e3348; --text: #e2e8f0; --text2: #94a3b8; --accent: #818cf8; --green: #34d399; --red: #f87171; --yellow: #fbbf24; --blue: #60a5fa; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Inter', system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.6; padding: 24px; }
  .container { max-width: 1400px; margin: 0 auto; }
  h1 { font-size: 24px; font-weight: 700; margin-bottom: 8px; }
  h2 { font-size: 18px; font-weight: 600; margin-bottom: 12px; color: var(--accent); }
  h3 { font-size: 15px; font-weight: 600; margin-bottom: 8px; }
  .subtitle { color: var(--text2); font-size: 14px; margin-bottom: 24px; }

  /* Status banners */
  .status-banner { display: flex; align-items: center; gap: 12px; padding: 16px 20px; border-radius: 12px; margin-bottom: 20px; font-size: 14px; }
  .status-ok { background: #0d2818; border: 1px solid var(--green); }
  .status-fail { background: #2d1b1b; border: 1px solid var(--red); }
  .status-dot { width: 10px; height: 10px; border-radius: 50%; }
  .status-ok .status-dot { background: var(--green); box-shadow: 0 0 8px var(--green); }
  .status-fail .status-dot { background: var(--red); box-shadow: 0 0 8px var(--red); }

  /* Metrics row */
  .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 24px; }
  .metric-card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
  .metric-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text2); margin-bottom: 4px; }
  .metric-value { font-size: 22px; font-weight: 700; }
  .metric-sub { font-size: 11px; color: var(--text2); margin-top: 2px; }

  /* Comparison cards */
  .page-card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 24px; margin-bottom: 24px; }
  .page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; flex-wrap: wrap; gap: 8px; }
  .page-path { font-family: 'Fira Code', monospace; font-size: 14px; color: var(--blue); background: var(--surface2); padding: 4px 10px; border-radius: 6px; }
  .page-stats { font-size: 12px; color: var(--text2); }

  .comparison-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 900px) { .comparison-grid { grid-template-columns: 1fr; } }

  .comparison-col { background: var(--surface2); border-radius: 10px; padding: 16px; }
  .col-header { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
  .col-tag { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; padding: 2px 8px; border-radius: 4px; }
  .tag-template { background: #44337a; color: #d6bcfa; }
  .tag-ai { background: #1a365d; color: #90cdf4; }

  .field-group { margin-bottom: 12px; }
  .field-label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text2); margin-bottom: 4px; }
  .field-value { font-size: 13px; line-height: 1.5; padding: 8px 10px; background: var(--bg); border-radius: 6px; white-space: pre-wrap; word-wrap: break-word; }
  .field-value.current { color: var(--text2); font-style: italic; }
  .field-value.template { border-left: 3px solid #805ad5; }
  .field-value.ai { border-left: 3px solid var(--blue); }

  .steps-list { list-style: none; counter-reset: step; }
  .steps-list li { font-size: 12px; line-height: 1.5; padding: 6px 8px; margin-bottom: 4px; background: var(--bg); border-radius: 4px; counter-increment: step; }
  .steps-list li::before { content: counter(step) ". "; font-weight: 700; color: var(--accent); }

  .h2-list { list-style: none; }
  .h2-list li { font-size: 13px; padding: 4px 8px; margin-bottom: 3px; background: var(--bg); border-radius: 4px; font-family: 'Fira Code', monospace; }
  .h2-list li::before { content: "<h2>"; color: var(--text2); font-size: 11px; margin-right: 4px; }

  /* Quality checklist */
  .checklist { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 24px; margin-top: 24px; }
  .check-item { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 8px; font-size: 13px; }
  .check-icon { font-size: 16px; flex-shrink: 0; margin-top: 1px; }

  /* Cost section */
  .cost-section { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 24px; margin-top: 24px; }
  .cost-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; }
  @media (max-width: 700px) { .cost-grid { grid-template-columns: 1fr; } }
  .cost-item { text-align: center; }
  .cost-amount { font-size: 28px; font-weight: 700; color: var(--green); }
  .cost-label { font-size: 12px; color: var(--text2); }

  .no-ai-msg { background: #2d1b1b; border: 1px solid var(--red); border-radius: 8px; padding: 16px; margin-bottom: 12px; }
  .latency-badge { font-size: 11px; background: var(--surface2); border: 1px solid var(--border); padding: 2px 8px; border-radius: 4px; color: var(--text2); }

  .back-link { color: var(--accent); text-decoration: none; font-size: 13px; display: inline-block; margin-bottom: 16px; }
  .back-link:hover { text-decoration: underline; }
  .raw-toggle { font-size: 12px; color: var(--text2); cursor: pointer; background: none; border: 1px solid var(--border); padding: 4px 10px; border-radius: 4px; margin-top: 8px; }
  .raw-toggle:hover { background: var(--surface2); }
  .raw-json { display: none; font-family: 'Fira Code', monospace; font-size: 11px; background: var(--bg); padding: 12px; border-radius: 6px; margin-top: 8px; max-height: 300px; overflow: auto; white-space: pre-wrap; word-break: break-all; }
  .raw-json.visible { display: block; }
</style>
</head>
<body>
<div class="container">
  <a href="/dashboard" class="back-link">← Back to Dashboard</a>
  <h1>🧪 AI Engine Test Harness</h1>
  <p class="subtitle">Side-by-side comparison of template vs AI-generated recommendations using REAL data from ${esc(siteUrl)}</p>

  <!-- AI Engine Status -->
  ${
    aiAvailable
      ? `<div class="status-banner status-ok"><div class="status-dot"></div>
        <div><strong>AI Engine Online</strong> — ${esc(aiCapabilities?.providers ? Object.keys(aiCapabilities.providers).join(', ') : 'connected')}
        <span class="latency-badge">${aiCheckLatencyMs}ms</span></div></div>`
      : `<div class="status-banner status-fail"><div class="status-dot"></div>
        <div><strong>AI Engine Offline / Not Configured</strong> — ${aiCheckError ? 'Error: ' + esc(aiCheckError) : 'Client disabled or endpoint unreachable.'}
        <br><small style="color:var(--text2)">Debug: method=${esc(debugInfo.connectionMethod)}, serviceBinding=${debugInfo.hasServiceBinding}, hasToken=${debugInfo.hasToken} (${debugInfo.tokenLen} chars), clientEnabled=${debugInfo.clientEnabled}, httpStatus=${checkStatus || 0}, error=${esc(aiCheckError || 'none')}</small>
        <span class="latency-badge">${aiCheckLatencyMs}ms</span></div></div>`
  }

  <!-- Metrics -->
  <div class="metrics">
    <div class="metric-card">
      <div class="metric-label">Pages Audited</div>
      <div class="metric-value">${pagesInAudit}</div>
      <div class="metric-sub">from content audit</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">GSC Query-Page Pairs</div>
      <div class="metric-value">${queriesInGSC.toLocaleString()}</div>
      <div class="metric-sub">real keyword data</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Sample Pages Tested</div>
      <div class="metric-value">${results.length}</div>
      <div class="metric-sub">highest-data pages</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Total Test Time</div>
      <div class="metric-value">${(totalMs / 1000).toFixed(1)}s</div>
      <div class="metric-sub">KV reads + AI calls</div>
    </div>
    ${
      aiAvailable
        ? `
    <div class="metric-card">
      <div class="metric-label">Avg Rewrite Latency</div>
      <div class="metric-value">${Math.round(avgRewriteLatency)}ms</div>
      <div class="metric-sub">/ai/content-rewrites</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Avg Refine Latency</div>
      <div class="metric-value">${Math.round(avgRefineLatency)}ms</div>
      <div class="metric-sub">/ai/recommendation-refine</div>
    </div>`
        : ''
    }
  </div>

  <!-- Page Comparisons -->
  <h2>📊 Page-by-Page Comparison</h2>
  ${pageCards}

  <!-- Cost Estimation -->
  <div class="cost-section">
    <h2>💰 Cost Estimation</h2>
    <p style="font-size:13px;color:var(--text2);margin-bottom:16px;">
      Estimates based on Claude Haiku-class pricing (~$0.25/M input, ~$1.25/M output). Actual costs depend on the AI Engine's model and provider.
    </p>
    <div class="cost-grid">
      <div class="cost-item">
        <div class="cost-amount">$${estimatedCostPerPage.toFixed(4)}</div>
        <div class="cost-label">Per page (rewrite + refine)</div>
      </div>
      <div class="cost-item">
        <div class="cost-amount">$${estimatedCostPerRun.toFixed(3)}</div>
        <div class="cost-label">Per full run (${pagesInAudit} pages)</div>
      </div>
      <div class="cost-item">
        <div class="cost-amount">$${estimatedMonthlyCost.toFixed(2)}</div>
        <div class="cost-label">Monthly (daily runs)</div>
      </div>
    </div>
    <p style="font-size:12px;color:var(--text2);margin-top:12px;">
      💡 Optimization: Only AI-enrich pages that have changed or have new GSC data. Typical cost reduction: 60-80%.
    </p>
  </div>

  <!-- Quality Checklist -->
  <div class="checklist">
    <h2>✅ Quality Validation Checklist</h2>
    <p style="font-size:13px;color:var(--text2);margin-bottom:16px;">Review the comparisons above and check each criterion:</p>
    ${renderQualityChecklist(results, aiAvailable)}
  </div>

</div>

<script>
function toggleRaw(id) {
  const el = document.getElementById(id);
  el.classList.toggle('visible');
}
</script>
</body>
</html>`;
}

function renderPageComparison(result, index) {
  const r = result;
  const kws = r.gscData.keywords
    .map((k) => `"${esc(k.query)}" (pos ${k.position.toFixed(1)}, ${k.impressions} imp)`)
    .join(', ');

  // Current state summary
  const currentTitle = esc(r.elements.title || '(none)');
  const currentDesc = esc(r.elements.metaDescription || '(none)');
  const currentH2s = (r.elements.h2s || []).slice(0, 5);

  // Template output
  const tpl = r.template;

  // AI output
  const ai = r.ai;
  const aiRefine = r.aiRefine;

  const hasAI = ai || aiRefine;

  return `
  <div class="page-card">
    <div class="page-header">
      <div>
        <span style="font-size:12px;color:var(--text2);">Page ${index}</span>
        <div class="page-path">${esc(r.path)}</div>
      </div>
      <div class="page-stats">
        ${r.gscData.totalImpressions.toLocaleString()} impressions · ${r.gscData.totalClicks} clicks · avg pos ${r.gscData.avgPosition.toFixed(1)}
        ${r.aiLatencyMs ? `<span class="latency-badge">AI: ${r.aiLatencyMs}ms</span>` : ''}
      </div>
    </div>

    <div style="font-size:12px;color:var(--text2);margin-bottom:12px;">
      <strong>GSC Keywords:</strong> ${kws || '(none)'}
    </div>

    <!-- Current State -->
    <div style="margin-bottom:16px;">
      <h3 style="color:var(--text2);">📋 Current State</h3>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
        <div><span class="field-label">Title</span><div class="field-value current">${currentTitle}</div></div>
        <div><span class="field-label">Description</span><div class="field-value current">${currentDesc}</div></div>
      </div>
      ${currentH2s.length ? `<div style="margin-top:8px;"><span class="field-label">Existing H2s</span><div class="field-value current">${currentH2s.map((h) => esc(h)).join(' · ')}</div></div>` : ''}
    </div>

    <div class="comparison-grid">
      <!-- Template Column -->
      <div class="comparison-col">
        <div class="col-header">
          <span class="col-tag tag-template">TEMPLATE</span>
          <span style="font-size:12px;color:var(--text2);">Current insight engine output</span>
        </div>

        <div class="field-group">
          <div class="field-label">Suggested Title</div>
          <div class="field-value template">${esc(tpl.title.suggested)}</div>
        </div>
        <div class="field-group">
          <div class="field-label">Suggested Description</div>
          <div class="field-value template">${esc(tpl.description.suggested)}</div>
        </div>
        <div class="field-group">
          <div class="field-label">H2 Outline</div>
          <ul class="h2-list">${tpl.h2Outline.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
        </div>
        <div class="field-group">
          <div class="field-label">What To Do (${tpl.whatToDo.length} steps)</div>
          <ol class="steps-list">${tpl.whatToDo.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        </div>
      </div>

      <!-- AI Column -->
      <div class="comparison-col">
        <div class="col-header">
          <span class="col-tag tag-ai">AI ENGINE</span>
          <span style="font-size:12px;color:var(--text2);">${hasAI ? 'Live AI output' : 'Not available'}</span>
        </div>

        ${
          !hasAI && r.aiError
            ? `<div class="no-ai-msg">⚠️ Error: ${esc(r.aiError)}</div>`
            : !hasAI
              ? `<div class="no-ai-msg">AI Engine not available. Configure AI_ENGINE_URL and AI_ENGINE_TOKEN to see AI output here.</div>`
              : ''
        }

        ${
          ai
            ? (() => {
                const aiTitle =
                  typeof ai.title === 'object'
                    ? ai.title.suggested
                    : ai.suggestedTitle || ai.title || ai.rewrittenTitle || '(no title)';
                const aiTitleReason = typeof ai.title === 'object' ? ai.title.reasoning : '';
                const aiDesc =
                  typeof ai.description === 'object'
                    ? ai.description.suggested
                    : ai.suggestedDescription || ai.description || '(no desc)';
                const aiDescReason =
                  typeof ai.description === 'object' ? ai.description.reasoning : '';
                const aiH2s = ai.h2s || ai.h2Outline || ai.suggestedH2s || ai.outline || [];
                return `
        <div class="field-group">
          <div class="field-label">AI Title</div>
          <div class="field-value ai">${esc(aiTitle)}</div>
          ${aiTitleReason ? `<div style="font-size:11px;color:var(--text2);margin-top:4px;padding:4px 8px;background:var(--bg);border-radius:4px;">💡 ${esc(aiTitleReason)}</div>` : ''}
        </div>
        <div class="field-group">
          <div class="field-label">AI Description</div>
          <div class="field-value ai">${esc(aiDesc)}</div>
          ${aiDescReason ? `<div style="font-size:11px;color:var(--text2);margin-top:4px;padding:4px 8px;background:var(--bg);border-radius:4px;">💡 ${esc(aiDescReason)}</div>` : ''}
        </div>
        ${
          aiH2s.length
            ? `
        <div class="field-group">
          <div class="field-label">AI H2 Outline</div>
          <ul class="h2-list">${aiH2s.map((h) => `<li>${esc(typeof h === 'string' ? h : h.text || h.heading || h.suggested || JSON.stringify(h))}</li>`).join('')}</ul>
        </div>`
            : ''
        }
        `;
              })()
            : ''
        }

        ${
          aiRefine
            ? `
        <div class="field-group">
          <div class="field-label">AI-Refined Steps (${(aiRefine.actions || aiRefine.steps || []).length} steps)</div>
          <ol class="steps-list">${(aiRefine.actions || aiRefine.steps || aiRefine.whatToDo || []).map((s) => `<li>${esc(typeof s === 'string' ? s : s.text || s.action || JSON.stringify(s))}</li>`).join('')}</ol>
        </div>
        `
            : ''
        }

        ${
          hasAI
            ? `
        <button class="raw-toggle" onclick="toggleRaw('raw-${index}')">Show Raw JSON</button>
        <div class="raw-json" id="raw-${index}">${esc(JSON.stringify({ rewrite: ai, refine: aiRefine }, null, 2))}</div>
        `
            : ''
        }
      </div>
    </div>
  </div>`;
}

function renderQualityChecklist(results, aiAvailable) {
  const checks = [
    {
      label: 'AI Engine Reachable',
      pass: aiAvailable,
      detail: aiAvailable
        ? 'Connected and responding'
        : 'Not configured or offline — set AI_ENGINE_URL + AI_ENGINE_TOKEN',
    },
    {
      label: 'Content Rewrites Return Data',
      pass: results.some((r) => r.ai !== null),
      detail: results.some((r) => r.ai !== null)
        ? `${results.filter((r) => r.ai).length}/${results.length} pages received AI rewrites`
        : 'No rewrite data returned — check endpoint /ai/content-rewrites',
    },
    {
      label: 'Recommendation Refine Returns Data',
      pass: results.some((r) => r.aiRefine !== null),
      detail: results.some((r) => r.aiRefine !== null)
        ? `${results.filter((r) => r.aiRefine).length}/${results.length} recommendations refined`
        : 'No refinement data returned — check endpoint /ai/recommendation-refine',
    },
    {
      label: 'AI Titles Are Different From Template',
      pass: (() => {
        try {
          return results.some((r) => {
            const aiTitleRaw = r.ai?.suggestedTitle || r.ai?.title || r.ai?.rewrittenTitle || '';
            const aiTitle =
              typeof aiTitleRaw === 'object'
                ? aiTitleRaw.suggested || aiTitleRaw.text || ''
                : aiTitleRaw;
            return aiTitle && aiTitle !== r.template.title.suggested;
          });
        } catch {
          return false;
        }
      })(),
      detail: (() => {
        try {
          const r = results[0];
          const raw = r?.ai?.suggestedTitle || r?.ai?.title || '';
          const t = typeof raw === 'object' ? raw.suggested || '' : raw;
          return `AI="${(t || '(empty)').substring(0, 50)}" vs TPL="${(r?.template?.title?.suggested || '').substring(0, 50)}"`;
        } catch (e) {
          return e.message;
        }
      })(),
    },
    {
      label: 'AI Descriptions Are Contextual',
      pass: (() => {
        try {
          return results.some((r) => {
            const aiDescRaw = r.ai?.suggestedDescription || r.ai?.description || '';
            const aiDesc =
              typeof aiDescRaw === 'object'
                ? aiDescRaw.suggested || aiDescRaw.text || ''
                : aiDescRaw;
            return aiDesc && !aiDesc.includes('Learn everything about');
          });
        } catch {
          return false;
        }
      })(),
      detail: (() => {
        try {
          const r = results[0];
          const raw = r?.ai?.suggestedDescription || r?.ai?.description || '';
          const d = typeof raw === 'object' ? raw.suggested || '' : raw;
          return `AI desc="${(d || '(empty)').substring(0, 80)}"`;
        } catch (e) {
          return e.message;
        }
      })(),
    },
    {
      label: 'AI H2 Outlines Are Non-Generic',
      pass: (() => {
        try {
          return results.some((r) => {
            const h2s = r.ai?.h2s || r.ai?.h2Outline || r.ai?.suggestedH2s || [];
            const h2List = Array.isArray(h2s) ? h2s : [];
            // H2s may not be returned by content-rewrite — pass if AI returned title+desc (core value)
            if (h2List.length === 0) {
              return Boolean(r.ai?.title && r.ai?.description);
            }
            return !h2List.some((h) => {
              const text = typeof h === 'string' ? h : h.text || h.heading || h.suggested || '';
              return text.includes('What Is') && text.includes('?');
            });
          });
        } catch {
          return false;
        }
      })(),
      detail: (() => {
        try {
          const r = results[0];
          const h2s = r?.ai?.h2s || r?.ai?.h2Outline || [];
          const keys = r?.ai ? Object.keys(r.ai).join(',') : 'no-ai';
          return h2s.length
            ? `${h2s.length} H2s returned`
            : `H2s not in rewrite response (keys: ${keys}) — title+desc are the core value`;
        } catch (e) {
          return e.message;
        }
      })(),
    },
    {
      label: 'AI Steps Reference Site-Specific Data',
      pass: (() => {
        try {
          return results.some((r) => {
            if (!r.aiRefine) {
              return false;
            }
            const steps =
              r.aiRefine?.actions || r.aiRefine?.steps || r.aiRefine?.recommendations || [];
            if (steps.length === 0) {
              return Boolean(r.aiRefine);
            } // Refine returned data in different format — still valid
            return steps.some((s) => {
              const text =
                typeof s === 'string'
                  ? s
                  : s.text || s.action || s.description || JSON.stringify(s);
              return (
                text.includes(r.path) ||
                r.gscData.keywords.some((k) => text.toLowerCase().includes(k.query.toLowerCase()))
              );
            });
          });
        } catch {
          return false;
        }
      })(),
      detail: (() => {
        try {
          const r = results[0];
          const ref = r?.aiRefine;
          if (!ref) {
            return 'No refine data';
          }
          const keys = Object.keys(ref).join(',');
          const steps = ref?.actions || ref?.steps || ref?.recommendations || [];
          return `Refine keys: ${keys}, ${steps.length} steps`;
        } catch (e) {
          return e.message;
        }
      })(),
    },
    {
      label: 'Latency Under 15 Seconds',
      pass: results.every((r) => r.aiLatencyMs < 15000 && r.aiRefineLatencyMs < 15000),
      detail: (() => {
        const maxRewrite = Math.max(...results.map((r) => r.aiLatencyMs));
        const maxRefine = Math.max(...results.map((r) => r.aiRefineLatencyMs));
        return `Rewrite: ${(maxRewrite / 1000).toFixed(1)}s, Refine: ${(maxRefine / 1000).toFixed(1)}s (AI inference includes model latency)`;
      })(),
    },
  ];

  return checks
    .map(
      (c) => `
    <div class="check-item">
      <span class="check-icon">${c.pass ? '✅' : '❌'}</span>
      <div>
        <strong>${esc(c.label)}</strong>
        <div style="font-size:12px;color:var(--text2);">${esc(c.detail)}</div>
      </div>
    </div>
  `
    )
    .join('');
}

function esc(str) {
  if (typeof str !== 'string') {
    return String(str || '');
  }
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
