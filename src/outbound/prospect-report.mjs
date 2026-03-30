/**
 * Prospect Report — Pre-generated, persistent audit report pages for outbound emails.
 *
 * Instead of linking prospects to `/audit?url=...` (which runs a live re-audit
 * on every click, adding latency and risk of failure), this module:
 *
 *   1. Generates a unique report token (or_xxx prefix)
 *   2. Stores the L1 audit data + rendered HTML in KV
 *   3. Serves the cached report at `/report/{token}` — instant load
 *   4. Tracks views for analytics
 *
 * White-labelling: All brand strings resolve from env vars with safe defaults:
 *   env.BRAND_PRODUCT  — Product name (default: "Visibility")
 *   env.BRAND_NAME     — Company name (default: "AXEO")
 *   env.BRAND_TAGLINE  — Footer tagline
 *   env.BRAND_SUPPORT  — Support email
 *   env.BRAND_COLOR    — Primary CTA colour (hex, default: "#3b82f6")
 *
 * Called by:
 *   - prospect-enrichment.mjs (after successful enrichment)
 *   - admin outbound endpoints (manual re-generation)
 *
 * Served by:
 *   - index-notification.mjs (GET /report/:token)
 *
 * @module outbound/prospect-report
 */

import { TTL } from '../config/ttl.mjs';
import { PLATFORM_EVENTS, emitPlatformEvent } from '../platform/event-bus.mjs';
import { getRelevantPlatforms } from '../config/outbound-constants.mjs';

// ── Constants ────────────────────────────────────────────────────────────

/** Token prefix — identifies outbound report tokens vs other URL tokens. */
const REPORT_PREFIX = 'or_';

/** KV key prefix for report storage. */
const REPORT_KV_PREFIX = 'outbound-report:';

/** Report data TTL — 90 days (matches marketing compliance window). */
const REPORT_TTL = 90 * 86400;

/** View tracking dedup window — 7 days. */
const REPORT_VIEW_TTL = 7 * 86400;

// ── Brand helpers (white-label safe) ─────────────────────────────────────

/** @returns {string} Resolved brand value with env override. */
function _brand(env, key, fallback) {
  const envKey = `BRAND_${key}`;
  return env?.[envKey] ?? fallback;
}

/** Resolve all brand values in one call for template rendering. */
function _resolveBranding(env) {
  return {
    product: _brand(env, 'PRODUCT', 'Visibility'),
    company: _brand(env, 'NAME', 'AXEO'),
    tagline: _brand(env, 'TAGLINE', 'Free SEO intelligence for modern teams'),
    support: _brand(env, 'SUPPORT', ''),
    color: _brand(env, 'COLOR', '#3b82f6'),
    colorHover: _brand(env, 'COLOR_HOVER', '#2563eb'),
  };
}

/**
 * Generate a unique report token.
 * Format: or_{12 hex chars} — e.g. or_a3f1b9c82d4e
 */
function generateReportToken() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${REPORT_PREFIX}${hex}`;
}

/**
 * Store a pre-generated audit report in KV.
 *
 * @param {object} env  - Worker env with KV_ANALYTICS
 * @param {object} auditData - L1 audit results from analyzeHTML()
 * @param {object} prospectInfo - Domain, company name, etc.
 * @returns {{ token: string; reportUrl: string }} Token and full URL
 */
export async function storeProspectReport(env, auditData, prospectInfo) {
  const token = generateReportToken();
  const key = `${REPORT_KV_PREFIX}${token}`;

  const reportPayload = {
    token,
    domain: prospectInfo.domain,
    companyName: prospectInfo.companyName || prospectInfo.domain,
    contactEmail: prospectInfo.contactEmail || null,
    auditScore: auditData.score ?? 0,
    auditGrade: auditData.grade || _scoreToGrade(auditData.score ?? 0),
    issues: auditData.issues || [],
    passes: auditData.passes || [],
    issueCount: auditData.issues?.length || 0,
    passCount: auditData.passes?.length || 0,
    wordCount: auditData.wordCount || null,
    seoData: {
      title: auditData.title || null,
      description: auditData.description || null,
      canonical: auditData.canonical || null,
      ogTitle: auditData.ogTitle || null,
      ogDescription: auditData.ogDescription || null,
      ogImage: auditData.ogImage || null,
    },
    primaryTopic: prospectInfo.primaryTopic || null,
    techStack: Array.isArray(prospectInfo.techStack)
      ? prospectInfo.techStack
      : (prospectInfo.techStack || '')
          .split?.(',')
          .map((s) => s.trim())
          .filter(Boolean) || [],
    angles: prospectInfo.angles || [],
    source: prospectInfo.source || 'enrichment',
    createdAt: new Date().toISOString(),
    views: 0,
  };

  try {
    await env.KV_ANALYTICS.put(key, JSON.stringify(reportPayload), {
      expirationTtl: REPORT_TTL,
    });
  } catch (err) {
    console.error(`[ProspectReport] KV write failed for ${token}:`, err);
    throw err; // Let caller handle — report generation is critical
  }

  // Build the public URL
  const baseUrl = env.APP_URL || 'https://visibility.clodo.dev';
  const reportUrl = `${baseUrl}/report/${token}`;

  return { token, reportUrl };
}

/**
 * Get a stored prospect report by token.
 *
 * @param {object} env
 * @param {string} token
 * @returns {object|null} Report data or null if not found/expired
 */
export async function getProspectReport(env, token) {
  if (!token || !token.startsWith(REPORT_PREFIX)) {
    return null;
  }

  const key = `${REPORT_KV_PREFIX}${token}`;
  const raw = await env.KV_ANALYTICS.get(key, 'json');
  return raw || null;
}

/**
 * Track a report view and optionally update view count.
 */
export async function trackReportView(env, token, request) {
  try {
    const key = `${REPORT_KV_PREFIX}${token}`;
    const report = await env.KV_ANALYTICS.get(key, 'json');
    if (!report) {
      return;
    }

    // Increment view count
    report.views = (report.views || 0) + 1;
    report.lastViewedAt = new Date().toISOString();
    await env.KV_ANALYTICS.put(key, JSON.stringify(report), {
      expirationTtl: REPORT_TTL,
    });

    // Track for UTM attribution
    const url = new URL(request.url);
    const utmSource = url.searchParams.get('utm_source');
    const utmContent = url.searchParams.get('utm_content'); // step1, step2, step3

    // Emit analytics event (best-effort)
    try {
      await emitPlatformEvent(
        env,
        PLATFORM_EVENTS.AUDIT_COMPLETED || 'audit.completed',
        {
          domain: report.domain,
          score: report.auditScore,
          grade: report.auditGrade,
          source: 'outbound-report',
          token,
          utmSource,
          utmContent,
          contactEmail: report.contactEmail,
          viewNumber: report.views,
        },
        {
          email: report.contactEmail,
          node: 'visibility-analytics',
        }
      );
    } catch {
      /* non-critical — event bus may be unavailable */
    }
  } catch (err) {
    console.error(`[ProspectReport] trackReportView failed for ${token}:`, err);
    // Non-critical — don't throw, just log
  }
}

/**
 * Render a prospect report as an HTML page.
 * Uses the same visual style as the free audit page but with cached data.
 */
export function renderReportPage(report, env) {
  const {
    domain,
    companyName,
    auditScore,
    auditGrade,
    issues,
    passes,
    issueCount,
    passCount,
    seoData,
    primaryTopic,
    techStack,
    angles,
    createdAt,
    token,
  } = report;

  const baseUrl = env?.APP_URL || 'https://visibility.clodo.dev';
  const brand = _resolveBranding(env);
  const gradeColor = _gradeColor(auditGrade);
  const auditDate = new Date(createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  // Build issues HTML
  const issuesHtml = (issues || [])
    .map(
      (issue) => `
    <div style="padding:12px 16px;border-left:3px solid #ef4444;background:#fef2f2;border-radius:6px;margin-bottom:8px">
      <div style="font-weight:600;color:#991b1b">${_escapeHtml(issue.title || issue.check || 'Issue')}</div>
      ${issue.detail ? `<div style="color:#7f1d1d;font-size:14px;margin-top:4px">${_escapeHtml(issue.detail)}</div>` : ''}
    </div>
  `
    )
    .join('');

  // Build passes HTML
  const passesHtml = (passes || [])
    .map(
      (pass) => `
    <div style="padding:8px 16px;border-left:3px solid #22c55e;background:#f0fdf4;border-radius:6px;margin-bottom:6px">
      <span style="color:#166534;font-weight:500">\u2713 ${_escapeHtml(pass.title || pass.check || 'Passed')}</span>
    </div>
  `
    )
    .join('');

  // Quick win section (if angles exist)
  const quickWinHtml =
    angles.length > 0
      ? `
    <div style="background:#f0fdf4;border-radius:8px;padding:20px;margin:24px 0;border-left:4px solid #22c55e">
      <h3 style="margin:0 0 12px;color:#166534;font-size:18px">Top Recommendations</h3>
      ${angles
        .slice(0, 3)
        .map(
          (a) => `
        <div style="margin-bottom:12px">
          <div style="font-weight:600;color:#166534">${_escapeHtml(a.hook || a.type)}</div>
          <div style="color:#334155;font-size:14px">${_escapeHtml(a.detail || '')}</div>
        </div>
      `
        )
        .join('')}
    </div>
  `
      : '';

  // SERP preview
  const serpTitle = seoData.title || domain;
  const serpDesc = seoData.description || `Visit ${domain} to learn more.`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${_escapeHtml(brand.product)} Report: ${_escapeHtml(domain)} — ${auditScore}/100</title>
  <meta name="description" content="Free visibility audit for ${_escapeHtml(domain)}. Score: ${auditScore}/100 (Grade ${auditGrade}).">
  <meta property="og:title" content="${_escapeHtml(companyName || domain)} ${_escapeHtml(brand.product)} Report">
  <meta property="og:description" content="Scored ${auditScore}/100 (Grade ${auditGrade}) — ${issueCount} issues found, ${passCount} checks passed.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${baseUrl}/report/${token}">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #1e293b; line-height: 1.6; }
    .container { max-width: 680px; margin: 0 auto; padding: 32px 20px; }
    .header { text-align: center; margin-bottom: 32px; }
    .score-badge { display: inline-flex; align-items: center; gap: 12px; background: white; padding: 20px 32px; border-radius: 16px; box-shadow: 0 4px 12px rgba(0,0,0,.08); }
    .score-number { font-size: 48px; font-weight: 800; color: ${gradeColor}; }
    .score-meta { text-align: left; }
    .grade { font-size: 20px; font-weight: 700; color: ${gradeColor}; }
    .date { font-size: 13px; color: #94a3b8; }
    .card { background: white; border-radius: 12px; padding: 24px; margin-bottom: 20px; box-shadow: 0 1px 3px rgba(0,0,0,.06); }
    .card h2 { font-size: 18px; margin-bottom: 16px; color: #0f172a; }
    .stats { display: flex; gap: 20px; margin-bottom: 24px; }
    .stat { flex: 1; text-align: center; padding: 16px; background: #f8fafc; border-radius: 8px; }
    .stat-value { font-size: 24px; font-weight: 700; }
    .stat-label { font-size: 12px; color: #64748b; text-transform: uppercase; letter-spacing: .5px; }
    .cta { display: block; text-align: center; background: ${brand.color}; color: white; padding: 16px 32px; border-radius: 10px; font-size: 16px; font-weight: 600; text-decoration: none; margin: 32px 0; transition: transform .15s; }
    .cta:hover { transform: translateY(-1px); background: ${brand.colorHover}; }
    .serp-preview { background: #f8fafc; border-radius: 8px; padding: 16px; margin: 16px 0; }
    .serp-url { font-size: 13px; color: #1a73e8; }
    .serp-title { font-size: 18px; color: #1a0dab; font-weight: 500; margin: 4px 0; }
    .serp-desc { font-size: 14px; color: #4d5156; }
    .l2-teaser { background: linear-gradient(135deg, #eef2ff, #e0e7ff); border-radius: 12px; padding: 24px; margin: 24px 0; position: relative; overflow: hidden; }
    .l2-teaser::after { content: ''; position: absolute; inset: 0; background: rgba(255,255,255,.4); backdrop-filter: blur(4px); pointer-events: none; }
    .l2-teaser h3 { position: relative; z-index: 1; }
    .l2-cta { position: relative; z-index: 2; display: inline-block; background: #4f46e5; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px; }
    .footer { text-align: center; padding: 32px 20px; color: #94a3b8; font-size: 13px; }
    .footer a { color: #64748b; }
    @media (max-width: 480px) { .stats { flex-direction: column; } .score-number { font-size: 36px; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div style="font-size:13px;color:#64748b;margin-bottom:12px;text-transform:uppercase;letter-spacing:1px">${_escapeHtml(brand.product)} Audit Report</div>
      <h1 style="font-size:24px;margin-bottom:8px;color:#0f172a">${_escapeHtml(companyName || domain)}</h1>
      <div style="color:#64748b;margin-bottom:20px">${_escapeHtml(domain)} &middot; Generated ${auditDate}</div>
      
      <div class="score-badge">
        <div class="score-number">${auditScore}</div>
        <div class="score-meta">
          <div class="grade">Grade ${auditGrade}</div>
          <div class="date">out of 100</div>
        </div>
      </div>
    </div>

    <div class="stats">
      <div class="stat">
        <div class="stat-value" style="color:#22c55e">${passCount}</div>
        <div class="stat-label">Checks Passed</div>
      </div>
      <div class="stat">
        <div class="stat-value" style="color:#ef4444">${issueCount}</div>
        <div class="stat-label">Issues Found</div>
      </div>
      ${primaryTopic ? `<div class="stat"><div class="stat-value" style="font-size:16px;color:#3b82f6">${_escapeHtml(primaryTopic)}</div><div class="stat-label">Primary Topic</div></div>` : ''}
    </div>

    <!-- SERP Preview -->
    <div class="card">
      <h2>How Your Site Appears in Search</h2>
      <div class="serp-preview">
        <div class="serp-url">${_escapeHtml(domain)}</div>
        <div class="serp-title">${_escapeHtml(serpTitle).slice(0, 60)}</div>
        <div class="serp-desc">${_escapeHtml(serpDesc).slice(0, 160)}</div>
      </div>
    </div>

    ${quickWinHtml}

    <!-- Issues -->
    ${
      issueCount > 0
        ? `
    <div class="card">
      <h2 style="color:#ef4444">\u2717 ${issueCount} Issues to Fix</h2>
      ${issuesHtml}
    </div>
    `
        : ''
    }

    <!-- Passes -->
    ${
      passCount > 0
        ? `
    <div class="card">
      <h2 style="color:#22c55e">\u2713 ${passCount} Checks Passed</h2>
      ${passesHtml}
    </div>
    `
        : ''
    }

    ${
      techStack.length > 0
        ? `
    <div class="card">
      <h2>Technology Detected</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${techStack.map((t) => `<span style="background:#e0e7ff;color:#3730a3;padding:4px 12px;border-radius:20px;font-size:13px;font-weight:500">${_escapeHtml(t)}</span>`).join('')}
      </div>
    </div>
    `
        : ''
    }

    ${_renderStarterPackSection({ techStack, primaryTopic }, brand)}

    <!-- L2 Teaser (blurred) — drives GSC connection -->
    <div class="l2-teaser">
      <h3 style="font-size:18px;margin-bottom:8px;color:#3730a3">Unlock Real Search Performance Data</h3>
      <p style="color:#4338ca;font-size:14px;margin-bottom:16px;position:relative;z-index:1">Connect Google Search Console to see your actual keyword rankings, impressions, CTR, and traffic trends — free.</p>
      <a href="${baseUrl}/audit?url=${encodeURIComponent(domain)}&connect=gsc&ref=${token}" class="l2-cta">Connect Search Console \u2192</a>
    </div>

    <a href="${baseUrl}/audit?url=${encodeURIComponent(domain)}&ref=${token}" class="cta">
      Run a Fresh Audit \u2192
    </a>

    <div class="footer">
      <p>Powered by <a href="${baseUrl}">${_escapeHtml(brand.product)}</a> — ${_escapeHtml(brand.tagline)}.</p>
      <p style="margin-top:8px"><a href="${baseUrl}/audit">Run your own audit</a></p>
    </div>
  </div>

  <script>
    // Track engagement time for PQL scoring
    let startTime = Date.now();
    window.addEventListener('beforeunload', () => {
      const dwellMs = Date.now() - startTime;
      if (dwellMs > 3000 && navigator.sendBeacon) {
        navigator.sendBeacon('${baseUrl}/api/report-engagement', JSON.stringify({
          token: '${token}', dwell: Math.round(dwellMs / 1000), domain: '${_escapeHtml(domain)}'
        }));
      }
    });
  </script>
</body>
</html>`;
}

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * Render the "Backlink Starter Pack" section containing matched foundation platforms.
 * Returns empty string if no platforms match (graceful degradation).
 */
function _renderStarterPackSection(prospectSignals, brand) {
  const platforms = getRelevantPlatforms(prospectSignals, 8);
  if (platforms.length === 0) {
    return '';
  }

  const effortBadge = (effort) => {
    const colors = { low: '#22c55e', medium: '#eab308', high: '#f97316' };
    const labels = { low: 'Quick', medium: 'Medium', high: 'Detailed' };
    return `<span style="background:${colors[effort] || '#94a3b8'};color:white;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:600">${labels[effort] || effort}</span>`;
  };

  const linkBadge = (linkType) => {
    const colors = { dofollow: '#22c55e', nofollow: '#64748b', profile: '#3b82f6' };
    return `<span style="color:${colors[linkType] || '#94a3b8'};font-size:11px;font-weight:500">${_escapeHtml(linkType)}</span>`;
  };

  return `
    <div class="card" style="border-top:3px solid ${brand.color}">
      <h2 style="display:flex;align-items:center;gap:8px">🔗 Backlink Starter Pack <span style="font-size:13px;color:#64748b;font-weight:400">Matched to your tech stack</span></h2>
      <p style="color:#64748b;font-size:14px;margin-bottom:16px">These high-authority platforms accept free listings or profiles. Claiming them builds your domain's backlink foundation — essential for ranking.</p>
      <div style="display:flex;flex-direction:column;gap:10px">
        ${platforms
          .map(
            (p) => `
          <div style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0">
            <div style="min-width:36px;text-align:center">
              <span style="font-size:20px;font-weight:800;color:${brand.color}">${p.da}</span>
              <div style="font-size:10px;color:#94a3b8">DA</div>
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-weight:600;color:#0f172a">${_escapeHtml(p.name)}</div>
              <div style="font-size:12px;color:#64748b">${_escapeHtml(p.category)} · ${linkBadge(p.linkType)} · ${effortBadge(p.effort)}</div>
            </div>
            <a href="${_escapeHtml(p.url)}" target="_blank" rel="noopener" style="color:${brand.color};font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap">Claim →</a>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

function _scoreToGrade(score) {
  if (score >= 90) {
    return 'A';
  }
  if (score >= 80) {
    return 'B';
  }
  if (score >= 65) {
    return 'C';
  }
  if (score >= 50) {
    return 'D';
  }
  return 'F';
}

function _gradeColor(grade) {
  const colors = { A: '#22c55e', B: '#84cc16', C: '#eab308', D: '#f97316', F: '#ef4444' };
  return colors[grade] || '#64748b';
}

function _escapeHtml(str) {
  if (!str) {
    return '';
  }
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
