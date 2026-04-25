/**
 * Free Audit â€” pure render layer (server-side HTML templates).
 *
 * Extracted from src/workers/free-audit.mjs during P3c refactor.
 * Contains: renderAuditFormPage, renderAuditResultsPage + private auditCSS + esc helpers.
 * Pure: accepts brand + audit data, returns HTML strings. No env/fetch/KV/ctx coupling.
 *
 * @module render/marketing/free-audit-entry
 */

import {
  resolveBrand,
  brandCSSOverrides,
  getBrandFaviconHref,
  getBrandOgImageUrl,
} from '@internal/cloudflare-wl-platform/brand';
import {
  GRADE_COLORS,
  SERP_TITLE_MAX,
  SERP_DESC_MAX,
  FAVICON_PROXY,
} from '../../config/audit-constants.mjs';

// â”€â”€ HTML Templates â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export function renderAuditFormPage(errorMessage = '', brand = resolveBrand()) {
  const brandCss = brandCSSOverrides(brand);
  const faviconHref = getBrandFaviconHref(brand);
  const ogImageUrl = getBrandOgImageUrl(brand, '/og-image.png');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Free Search Visibility Diagnostic â€” ${esc(brand.productName)}</title>
  <meta name="description" content="Get an instant search visibility diagnostic for any URL. Free, no login required. Discover your topics, see your SERP preview, and find hidden visibility gaps.">
  <link rel="icon" href="${esc(faviconHref)}">
  <meta property="og:title" content="Free Search Visibility Diagnostic â€” ${esc(brand.productName)}">
  <meta property="og:description" content="Instant visibility diagnostic: on-page audit + topic analysis + SERP preview + keyword gap detection. Free, no signup.">
  <meta property="og:type" content="website">
  <meta property="og:image" content="${esc(ogImageUrl)}">
  <meta name="twitter:card" content="summary_large_image">
  ${auditCSS()}
  <style>${brandCss}</style>
</head>
<body>
  <div class="container" style="max-width:640px;text-align:center;margin:0 auto;">
    <div class="logo">${esc(brand.productName.toUpperCase())}</div>
    <h1>Free <span class="accent">Visibility Diagnostic</span></h1>
    <p class="subtitle">Not just another SEO checker. Get topic analysis, SERP preview, and visibility potential â€” plus see what real search data would unlock.</p>
    ${errorMessage ? `<div class="error-box">${esc(errorMessage)}</div>` : ''}
    <form method="POST" action="/audit" id="auditForm">
      <input type="text" name="url" placeholder="https://your-website.com" required autofocus autocomplete="url" inputmode="url" autocapitalize="off" spellcheck="false">
      <button type="submit" id="auditBtn">Audit now</button>
    </form>

    <div class="info-ladder-preview">
      <h2 style="font-size:1.1rem;margin-bottom:1rem;color:#94a3b8;">What you'll get â€” free, instantly:</h2>
      <div class="features">
        <div class="feature"><h3>\uD83D\uDD0D On-Page Audit</h3><p>15 technical SEO checks with fix suggestions</p></div>
        <div class="feature"><h3>\uD83D\uDCCA Topic Analysis</h3><p>What your page covers vs. what competitors don't</p></div>
        <div class="feature"><h3>\uD83D\uDD0E SERP Preview</h3><p>Exactly how Google shows your page in results</p></div>
        <div class="feature"><h3>\uD83D\uDCC8 Visibility Estimate</h3><p>How competitive your topic is + impression range</p></div>
        <div class="feature tier-2"><h3>\uD83D\uDD12 Keyword Rankings</h3><p>Your actual positions &amp; impressions â€” connect GSC</p></div>
        <div class="feature tier-2"><h3>\uD83D\uDD12 AI Recommendations</h3><p>Personalized optimization plan â€” connect GSC</p></div>
      </div>
    </div>

    <div style="text-align:center;margin-top:2rem;padding:1.5rem;background:#1e293b;border:1px solid #334155;border-radius:12px;">
      <p style="color:#94a3b8;font-size:0.9rem;margin-bottom:0.75rem;">Already know you want deeper insights?</p>
      <a href="/" style="color:#3b82f6;font-weight:600;text-decoration:none;font-size:0.95rem;">Connect Google Account for full dashboard \u2192</a>
    </div>

    <footer>
      <p>Powered by <a href="/">${esc(brand.productName)}</a> â€” ${esc(brand.tagline)}</p>
    </footer>
  </div>
  <script>
    function normalizeAuditUrlInput(raw) {
      var value = (raw || '').trim();
      if (!value) return '';
      if (value.indexOf('//') === 0) {
        value = 'https:' + value;
      }
      if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) {
        value = 'https://' + value;
      }
      return value;
    }

    document.getElementById('auditForm').addEventListener('submit', function() {
      var input = this.querySelector('input[name="url"]');
      if (input) {
        input.value = normalizeAuditUrlInput(input.value);
      }
      var btn = document.getElementById('auditBtn');
      btn.disabled = true;
      btn.textContent = 'Analyzingâ€¦';
    });
  </script>
</body>
</html>`;
}

export function renderAuditResultsPage(audit, fromCache, brand = resolveBrand()) {
  const brandCss = brandCSSOverrides(brand);
  const faviconHref = getBrandFaviconHref(brand);
  const ogImageUrl = getBrandOgImageUrl(brand, '/og-image.png');
  const gradeColor = GRADE_COLORS[audit.grade] || '#94a3b8';
  const criticalCount = audit.issues.filter((i) => i.severity === 'critical').length;
  const warningCount = audit.issues.filter((i) => i.severity === 'warning').length;
  const infoCount = audit.issues.filter((i) => i.severity === 'info').length;
  const contacts = audit.contacts || { emails: [], best: null };
  const topics = audit.topics || {
    topics: [],
    missingTopics: [],
    primaryTopic: '',
    competitiveness: 'medium',
    potential: { min: 500, max: 5000, label: 'Moderate' },
  };
  const domain = new URL(audit.url).hostname;

  // SERP preview data
  const serpTitle = audit.title
    ? audit.title.length > SERP_TITLE_MAX
      ? audit.title.slice(0, SERP_TITLE_MAX - 1) + 'â€¦'
      : audit.title
    : 'No title found';
  const serpDesc = audit.description
    ? audit.description.length > SERP_DESC_MAX
      ? audit.description.slice(0, SERP_DESC_MAX - 1) + 'â€¦'
      : audit.description
    : 'No meta description â€” Google will generate a snippet from page content.';
  const serpUrl = audit.url.replace(/^https?:\/\//, '').replace(/\/$/, '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Visibility Diagnostic: ${esc(audit.title || audit.url)} â€” Score: ${audit.score}/100</title>
  <meta name="description" content="Diagnostic for ${esc(audit.url)}: Score ${audit.score}/100 (${audit.grade}). ${audit.issues.length} issues, ${topics.topics.length} topics detected.">
  <link rel="icon" href="${esc(faviconHref)}">
  <meta property="og:title" content="Visibility Diagnostic: ${audit.score}/100 (${audit.grade})">
  <meta property="og:description" content="${audit.issues.length} issues found. ${topics.missingTopics.length} topic gaps. ${contacts.emails.length} contacts discovered.">
  <meta property="og:type" content="article">
  <meta property="og:image" content="${esc(ogImageUrl)}">
  <meta name="twitter:card" content="summary_large_image">
  ${auditCSS()}
  <style>${brandCss}</style>
</head>
<body>
  <div class="container">
    <!-- â”€â”€ Score Header â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ -->
    <div class="header">
      <div class="logo"><a href="/">${esc(brand.productName.toUpperCase())}</a></div>
      <div class="score-ring" style="border-color:${gradeColor}">
        <div><div class="score" style="color:${gradeColor}">${audit.score}</div><div class="grade">${audit.grade}</div></div>
      </div>
      <div class="url">${esc(audit.url)}</div>
      <div class="score-meta">${fromCache ? 'Cached' : 'Fresh'} Â· ${audit.fetchDuration}ms Â· ${audit.htmlSizeKB}KB</div>
    </div>

    <div class="summary-bar">
      ${criticalCount > 0 ? `<span class="pill pill-critical">${criticalCount} Critical</span>` : ''}
      ${warningCount > 0 ? `<span class="pill pill-warning">${warningCount} Warnings</span>` : ''}
      ${infoCount > 0 ? `<span class="pill pill-info">${infoCount} Info</span>` : ''}
      <span class="pill pill-pass">${audit.passes.length} Passed</span>
    </div>

    <div class="snapshot">
      <div class="snap-stat"><div class="val">${audit.wordCount}</div><div class="label">Words</div></div>
      <div class="snap-stat"><div class="val">${audit.headings.h1}/${audit.headings.h2}/${audit.headings.h3}</div><div class="label">H1/H2/H3</div></div>
      <div class="snap-stat"><div class="val">${audit.schema.length || '0'}</div><div class="label">Schema</div></div>
      <div class="snap-stat"><div class="val">${audit.links.internal}</div><div class="label">Internal Links</div></div>
      <div class="snap-stat"><div class="val">${audit.images.total}</div><div class="label">Images</div></div>
    </div>

    <!-- â•â•â•â•â•â•â• LEVEL 1: Public â€” fully visible â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• -->

    <!-- â”€â”€ SERP Preview â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ -->
    <div class="section">
      <h2>ðŸ”Ž How Google Shows Your Page</h2>
      <div class="serp-card">
        <div class="serp-url">
          <img src="${FAVICON_PROXY}${esc(domain)}" width="16" height="16" alt="" style="vertical-align:middle;margin-right:6px;border-radius:50%;">
          ${esc(serpUrl)}
        </div>
        <div class="serp-title">${esc(serpTitle)}</div>
        <div class="serp-desc">${esc(serpDesc)}</div>
      </div>
      ${audit.title && audit.title.length > SERP_TITLE_MAX ? '<p class="serp-warn">âš  Title will be truncated â€” shorten to under 60 characters</p>' : ''}
    </div>

    <!-- â”€â”€ Topic Coverage â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ -->
    ${
      topics.topics.length > 0
        ? `
    <div class="section">
      <h2>ðŸ“Š Topic Coverage</h2>
      <div class="topic-grid">
        ${topics.topics
          .slice(0, 8)
          .map(
            (t) => `
          <span class="topic-chip ${t.inTitle ? 'in-title' : ''} ${t.inHeadings ? 'in-heading' : ''}">
            ${esc(t.term)}${t.inTitle ? ' <small>ðŸ“Œ title</small>' : ''}${t.inHeadings ? ' <small>ðŸ“Œ heading</small>' : ''}
          </span>
        `
          )
          .join('')}
      </div>
      ${
        topics.missingTopics.length > 0
          ? `
        <h3 style="margin-top:1.25rem;font-size:1rem;color:#f97316;">Related topics your competitors likely cover:</h3>
        <div class="topic-grid">
          ${topics.missingTopics
            .slice(0, 6)
            .map(
              (t) => `
            <span class="topic-chip topic-missing">${esc(t.term)}</span>
          `
            )
            .join('')}
        </div>
        <p class="topic-hint">Pages that cover these related terms tend to rank higher for your primary topic.</p>
      `
          : ''
      }
    </div>`
        : ''
    }

    <!-- â”€â”€ Visibility Potential â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ -->
    <div class="section">
      <h2>ðŸ“ˆ Visibility Potential</h2>
      <div class="potential-card">
        <div class="potential-level">${esc(topics.potential?.label || 'Moderate')} competition</div>
        <div class="potential-range">Sites in this topic space typically see <strong>${topics.potential?.min || 500}â€“${topics.potential?.max || 5000}</strong> impressions/month</div>
        <div class="potential-teaser">Your actual impressions are <span class="blur-text">â–“â–“â–“â–“â–“â–“</span>. Connect GSC to reveal them.</div>
      </div>
    </div>

    <!-- â”€â”€ Issues â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ -->
    ${
      audit.issues.length > 0
        ? `
    <div class="section">
      <h2>ðŸ” Issues Found</h2>
      ${audit.issues
        .map(
          (i) => `
        <div class="issue-card ${i.severity}">
          <div class="issue-category">${esc(i.category)} Â· ${i.severity.toUpperCase()}</div>
          <div class="issue-title">${esc(i.issue)}</div>
          <div class="issue-fix">${esc(i.fix)}</div>
        </div>
      `
        )
        .join('')}
    </div>`
        : ''
    }

    ${
      audit.passes.length > 0
        ? `
    <div class="section">
      <h2>âœ… Passed Checks</h2>
      ${audit.passes
        .map(
          (p) => `
        <div class="pass-card">
          <span class="pass-icon">âœ“</span>
          <span class="pass-text">${esc(p.check)}</span>
          <span class="pass-category">${esc(p.category)}</span>
        </div>
      `
        )
        .join('')}
    </div>`
        : ''
    }

    <!-- â•â•â•â•â•â•â• LEVEL 2: GSC connected â€” blurred teasers â•â•â•â•â•â•â•â•â•â• -->

    <div class="section blurred-section">
      <h2>ðŸ”’ Your Keyword Rankings</h2>
      <div class="blurred-panel">
        <div class="blurred-row"><span class="blur-text">â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“</span><span class="blur-metric">pos 3.2</span><span class="blur-metric">â–“â–“â–“ impr</span></div>
        <div class="blurred-row"><span class="blur-text">â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“</span><span class="blur-metric">pos 7.1</span><span class="blur-metric">â–“â–“â–“ impr</span></div>
        <div class="blurred-row"><span class="blur-text">â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“</span><span class="blur-metric">pos 12.4</span><span class="blur-metric">â–“â–“â–“ impr</span></div>
        <div class="blurred-row"><span class="blur-text">â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“</span><span class="blur-metric">pos 18.7</span><span class="blur-metric">â–“â–“â–“ impr</span></div>
        <div class="blurred-row"><span class="blur-text">â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“â–“</span><span class="blur-metric">pos 24.1</span><span class="blur-metric">â–“â–“â–“ impr</span></div>
        <div class="blurred-unlock">
          <p>Connect Google Search Console to reveal your actual keywords, positions &amp; impressions</p>
          <a href="/my" class="cta-btn">Unlock My Data â†’</a>
        </div>
      </div>
    </div>

    <div class="section blurred-section">
      <h2>ðŸ”’ Traffic Trends &amp; Content Decay</h2>
      <div class="blurred-panel">
        <div class="blurred-chart">
          <div class="chart-bar" style="height:35%"></div><div class="chart-bar" style="height:42%"></div>
          <div class="chart-bar" style="height:55%"></div><div class="chart-bar" style="height:48%"></div>
          <div class="chart-bar" style="height:62%"></div><div class="chart-bar" style="height:58%"></div>
          <div class="chart-bar" style="height:70%"></div><div class="chart-bar" style="height:45%"></div>
        </div>
        <div class="blurred-unlock">
          <p>See your real traffic trends, detect declining pages early, and get AI-powered recovery recommendations</p>
          <a href="/my" class="cta-btn">Connect GSC â€” Free â†’</a>
        </div>
      </div>
    </div>

    <!-- â•â•â•â•â•â•â• LEVEL 3: Paid â€” blurred teasers â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• -->

    <div class="section blurred-section tier-3">
      <h2>ðŸ”’ AI Content Rewrites &amp; Backlink Monitor</h2>
      <div class="blurred-panel">
        <div class="blurred-row"><span class="blur-text">â–“â–“ AI-generated title suggestion for better CTR â–“â–“</span></div>
        <div class="blurred-row"><span class="blur-text">â–“â–“ 12 new backlinks detected this week â–“â–“</span></div>
        <div class="blurred-row"><span class="blur-text">â–“â–“ Weekly mission: Optimise 3 striking-distance keywords â–“â–“</span></div>
        <div class="blurred-unlock">
          <p>Available on Growth plan â€” historical analysis, AI rewrites, backlink alerts</p>
          <a href="/my" class="cta-btn cta-secondary">Learn More â†’</a>
        </div>
      </div>
    </div>

    <!-- â•â•â•â•â•â•â• CONVERSION CTA â€” Connect Google â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• -->

    <div class="connect-cta">
      <div class="connect-cta-icon">â—‰</div>
      <h2>Want the full picture?</h2>
      <p>Connect Google Search Console to unlock real keyword rankings, traffic trends, and AI-powered recommendations.</p>
      <div class="connect-cta-details">
        <span class="connect-detail">âœ“ Free 14-day trial</span>
        <span class="connect-detail">âœ“ 30-second setup</span>
        <span class="connect-detail">âœ“ Read-only access</span>
      </div>
      <button class="cta-btn" onclick="startOAuth()" id="connectGoogleBtn">
        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" style="vertical-align:middle;margin-right:8px;"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
        Connect Google Account â€” Free
      </button>
    </div>

    <!-- â•â•â•â•â•â•â• Contact Confirmation / Lead Capture â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• -->

    <div class="cta-box" id="leadCapture">
      <h2>Track your visibility score over time</h2>
      ${
        contacts.emails.length > 0
          ? `
        <p>We found ${contacts.emails.length === 1 ? 'this contact' : 'these contacts'} on your site:</p>
        <div class="contact-options" id="contactOptions">
          ${contacts.emails
            .slice(0, 4)
            .map(
              (em, i) => `
            <label class="contact-radio">
              <input type="radio" name="contact-email" value="${esc(em.email)}" ${i === 0 ? 'checked' : ''}>
              <span class="contact-label">${esc(em.email)}</span>
              <span class="contact-source">${esc(em.source)}</span>
            </label>
          `
            )
            .join('')}
          <label class="contact-radio">
            <input type="radio" name="contact-email" value="__custom__" id="customRadio">
            <span class="contact-label">Use a different email</span>
          </label>
          <input type="email" id="customEmailInput" placeholder="your@email.com" style="display:none;margin-top:0.5rem;">
        </div>
      `
          : `
        <p>Enter your email to save your report and get weekly score tracking:</p>
        <input type="email" id="customEmailInput" placeholder="your@email.com" class="email-input-standalone" required>
      `
      }
      <p class="privacy-note">One report + weekly score updates. Unsubscribe anytime.</p>
      <button class="cta-btn" id="confirmBtn" onclick="confirmLead()">Send my report &amp; track weekly â†’</button>
      <div id="confirmResult" style="display:none;margin-top:1rem;"></div>
    </div>

    <div class="try-another">
      <a href="/audit">â† Audit another URL</a>
    </div>

    <footer>
      <p>Powered by <a href="/">${esc(brand.productName)}</a> â€” ${esc(brand.tagline)}</p>
    </footer>
  </div>

  <script>
    // Toggle custom email input when "different email" radio selected
    document.querySelectorAll('input[name="contact-email"]').forEach(function(radio) {
      radio.addEventListener('change', function() {
        var customInput = document.getElementById('customEmailInput');
        if (customInput) customInput.style.display = this.value === '__custom__' ? 'block' : 'none';
      });
    });

    async function startOAuth() {
      var btn = document.getElementById('connectGoogleBtn');
      if (btn) { btn.disabled = true; btn.textContent = 'Opening Google Sign-in\u2026'; }
      try {
        var resp = await fetch('/api/oauth/google/initiate?provider=gsc&returnUrl=' + encodeURIComponent(window.location.origin + '/my'));
        if (!resp.ok) throw new Error('Failed to start OAuth');
        var d = await resp.json();
        var popup = window.open(d.authUrl, 'oauth', 'width=600,height=700');
        if (!popup) { window.location.href = d.authUrl; return; }
        var navigated = false;
        function oauthMsg(e) {
          if (e.origin !== window.location.origin) return;
          if (e.data && e.data.type === 'oauth-success') {
            navigated = true; clearInterval(iv); window.removeEventListener('message', oauthMsg);
            window.location.href = '/my';
          }
        }
        window.addEventListener('message', oauthMsg);
        var iv = setInterval(function() {
          if (popup.closed && !navigated) { navigated = true; clearInterval(iv); window.removeEventListener('message', oauthMsg); window.location.href = '/my?_just_oauth=1'; }
        }, 1000);
        setTimeout(function() { clearInterval(iv); window.removeEventListener('message', oauthMsg); if (!popup.closed) popup.close(); }, 300000);
      } catch (e) {
        alert(e.message);
        if (btn) { btn.disabled = false; btn.textContent = 'Connect Google Account \u2014 Free'; }
      }
    }

    function confirmLead() {
      var btn = document.getElementById('confirmBtn');
      var result = document.getElementById('confirmResult');
      btn.disabled = true;
      btn.textContent = 'Savingâ€¦';

      var email;
      var radios = document.querySelectorAll('input[name="contact-email"]');
      if (radios.length > 0) {
        var checked = document.querySelector('input[name="contact-email"]:checked');
        email = checked ? checked.value : null;
        if (email === '__custom__') email = document.getElementById('customEmailInput').value;
      } else {
        email = document.getElementById('customEmailInput').value;
      }

      if (!email || email.indexOf('@') === -1) {
        result.style.display = 'block';
        result.innerHTML = '<span style="color:#fca5a5;">Please enter a valid email address.</span>';
        btn.disabled = false;
        btn.textContent = 'Send my report & track weekly â†’';
        return;
      }

      var source = (radios.length > 0 && document.querySelector('input[name="contact-email"]:checked') && document.querySelector('input[name="contact-email"]:checked').value !== '__custom__')
        ? 'site-crawl' : 'user-input';

      fetch('/api/audit/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email,
          url: ${JSON.stringify(audit.url)},
          score: ${audit.score},
          grade: ${JSON.stringify(audit.grade)},
          source: source,
          topics: ${JSON.stringify((topics.topics || []).slice(0, 5).map((t) => t.term))}
        })
      })
      .then(function(r) {
        var status = r.status;
        if (status === 429) {
          var retryAfter = parseInt(r.headers.get('Retry-After') || '60', 10);
          result.style.display = 'block';
          result.innerHTML = '<span style="color:#fdba74;">Too many requests â€” retrying in <span id="retryCountdown">' + retryAfter + '</span>s\u2026</span>';
          try { navigator.sendBeacon('/api/client-error', JSON.stringify({ type: 'confirm_failed', status: 429, retryAfter: retryAfter, ts: Date.now() })); } catch(e) {}
          var countdown = retryAfter;
          var timer = setInterval(function() {
            try {
              countdown--;
              var el = document.getElementById('retryCountdown');
              if (el) el.textContent = countdown;
              if (countdown <= 0) { clearInterval(timer); confirmLead(); }
            } catch(e) { clearInterval(timer); }
          }, 1000);
          return null;
        }
        if (!r.ok) {
          try { navigator.sendBeacon('/api/client-error', JSON.stringify({ type: 'confirm_failed', status: status, ts: Date.now() })); } catch(e) {}
          return r.text().then(function(text) {
            var msg = 'Server error (' + status + ') â€” please try again';
            try { var j = JSON.parse(text); if (j && j.error) msg = j.error; } catch(e) {}
            throw new Error(msg);
          });
        }
        return r.json();
      })
      .then(function(data) {
        if (data === null) return;
        if (data.ok) {
          result.style.display = 'block';
          result.innerHTML = '<span style="color:#86efac;">\u2713 ' + (data.message || 'Saved!') + '</span>' +
            '<div style="margin-top:1rem;"><button class="cta-btn" onclick="startOAuth()" style="font-size:0.9rem;padding:0.75rem 1.5rem;">Connect Google for deeper insights \u2192</button></div>';
          btn.style.display = 'none';
        } else {
          throw new Error(data.error || 'Failed');
        }
      })
      .catch(function(err) {
        result.style.display = 'block';
        result.innerHTML = '<span style="color:#fca5a5;">' + err.message + '</span>';
        btn.disabled = false;
        btn.textContent = 'Send my report & track weekly \u2192';
      });
    }
  </script>
</body>
</html>`;
}

// â”€â”€ Shared CSS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function auditCSS() {
  return `<style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0c0f17; color: #e8ecf4; min-height: 100vh; padding: 2rem; }
    .container { max-width: 800px; margin: 0 auto; }
    .header { text-align: center; margin-bottom: 2rem; }
    .logo { font-size: 1rem; font-weight: 700; color: #3b82f6; letter-spacing: 0.05em; margin-bottom: 1rem; }
    .logo a { color: inherit; text-decoration: none; }
    .accent { color: #3b82f6; }
    .subtitle { color: #94a3b8; font-size: 1.05rem; margin-bottom: 2rem; max-width: 520px; margin-left: auto; margin-right: auto; line-height: 1.5; }
    .url { font-size: 0.95rem; color: #94a3b8; word-break: break-all; margin-bottom: 1.5rem; }
    h1 { font-size: 2.5rem; font-weight: 700; margin-bottom: 1rem; line-height: 1.2; }
    form { display: flex; gap: 0.75rem; margin-bottom: 1.5rem; }
    input[type="url"], input[type="text"], input[type="email"] { flex: 1; padding: 0.875rem 1rem; border-radius: 12px; border: 1px solid #334155; background: #1e293b; color: #e8ecf4; font-size: 1rem; outline: none; transition: border-color 0.2s; }
    input:focus { border-color: #3b82f6; }
    button { padding: 0.875rem 1.5rem; border-radius: 12px; background: #3b82f6; color: #fff; font-size: 1rem; font-weight: 600; border: none; cursor: pointer; transition: background 0.2s; white-space: nowrap; }
    button:hover { background: #2563eb; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .error-box { background: #dc262620; border: 1px solid #dc2626; color: #fca5a5; padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; }
    .score-ring { display: inline-flex; align-items: center; justify-content: center; width: 120px; height: 120px; border-radius: 50%; border: 6px solid; margin-bottom: 1rem; }
    .score-ring .score { font-size: 2.5rem; font-weight: 700; }
    .score-ring .grade { font-size: 1rem; color: #94a3b8; }
    .score-meta { color: #94a3b8; font-size: 0.9rem; }
    .summary-bar { display: flex; gap: 1rem; justify-content: center; margin: 1.5rem 0; flex-wrap: wrap; }
    .pill { padding: 0.5rem 1rem; border-radius: 20px; font-size: 0.85rem; font-weight: 600; }
    .pill-critical { background: #dc262620; color: #fca5a5; border: 1px solid #dc2626; }
    .pill-warning { background: #f9731620; color: #fdba74; border: 1px solid #f97316; }
    .pill-info { background: #3b82f620; color: #93c5fd; border: 1px solid #3b82f6; }
    .pill-pass { background: #22c55e20; color: #86efac; border: 1px solid #22c55e; }
    .snapshot { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 0.75rem; margin: 1.5rem 0; }
    .snap-stat { background: #1e293b; padding: 0.75rem 1rem; border-radius: 8px; text-align: center; }
    .snap-stat .val { font-size: 1.5rem; font-weight: 700; color: #3b82f6; }
    .snap-stat .label { font-size: 0.75rem; color: #94a3b8; }
    .section { margin-bottom: 2rem; }
    .section h2 { font-size: 1.25rem; margin-bottom: 1rem; display: flex; align-items: center; gap: 0.5rem; }
    .serp-card { background: #fff; color: #202124; padding: 1.25rem; border-radius: 10px; font-family: Arial, sans-serif; }
    .serp-url { font-size: 0.8rem; color: #4d5156; margin-bottom: 4px; }
    .serp-title { font-size: 1.2rem; color: #1a0dab; font-weight: normal; margin-bottom: 4px; cursor: pointer; }
    .serp-title:hover { text-decoration: underline; }
    .serp-desc { font-size: 0.875rem; color: #4d5156; line-height: 1.4; }
    .serp-warn { color: #f97316; font-size: 0.85rem; margin-top: 0.5rem; }
    .topic-grid { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .topic-chip { padding: 0.4rem 0.75rem; border-radius: 20px; font-size: 0.85rem; background: #1e293b; border: 1px solid #334155; }
    .topic-chip.in-title { border-color: #3b82f6; background: #3b82f620; }
    .topic-chip.in-heading { border-color: #22c55e; background: #22c55e15; }
    .topic-chip.topic-missing { border-color: #f97316; background: #f9731615; color: #fdba74; }
    .topic-chip small { font-size: 0.7rem; color: #94a3b8; margin-left: 4px; }
    .topic-hint { color: #94a3b8; font-size: 0.85rem; margin-top: 0.75rem; font-style: italic; }
    .potential-card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 1.25rem; }
    .potential-level { font-size: 1.1rem; font-weight: 600; margin-bottom: 0.5rem; color: #e8ecf4; }
    .potential-range { color: #94a3b8; margin-bottom: 0.75rem; }
    .potential-teaser { color: #3b82f6; font-weight: 500; }
    .blur-text { filter: blur(4px); user-select: none; color: #64748b; }
    .issue-card { background: #1e293b; border-radius: 10px; padding: 1rem 1.25rem; margin-bottom: 0.75rem; border-left: 4px solid; }
    .issue-card.critical { border-left-color: #dc2626; }
    .issue-card.warning { border-left-color: #f97316; }
    .issue-card.info { border-left-color: #3b82f6; }
    .issue-category { font-size: 0.75rem; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.25rem; }
    .issue-title { font-weight: 600; margin-bottom: 0.25rem; }
    .issue-fix { color: #94a3b8; font-size: 0.9rem; }
    .pass-card { background: #1e293b; border-radius: 10px; padding: 0.75rem 1rem; margin-bottom: 0.5rem; display: flex; align-items: center; gap: 0.5rem; border-left: 4px solid #22c55e; }
    .pass-icon { color: #22c55e; }
    .pass-text { font-size: 0.9rem; }
    .pass-category { font-size: 0.75rem; color: #64748b; margin-left: auto; }
    .blurred-section { opacity: 0.9; }
    .blurred-panel { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 1.25rem; position: relative; }
    .blurred-row { display: flex; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid #1e293b30; filter: blur(3px); user-select: none; color: #64748b; }
    .blur-metric { font-size: 0.85rem; }
    .blurred-chart { display: flex; align-items: flex-end; gap: 6px; height: 80px; padding: 0.5rem 0; filter: blur(3px); }
    .chart-bar { flex: 1; background: #3b82f640; border-radius: 3px 3px 0 0; min-width: 20px; }
    .blurred-unlock { text-align: center; padding: 1.5rem 1rem 0.5rem; }
    .blurred-unlock p { color: #94a3b8; margin-bottom: 1rem; font-size: 0.95rem; }
    .tier-3 { opacity: 0.7; }
    .cta-btn { display: inline-block; padding: 0.875rem 2rem; background: #3b82f6; color: #fff; border-radius: 12px; text-decoration: none; font-weight: 600; font-size: 1rem; transition: background 0.2s; border: none; cursor: pointer; }
    .cta-btn:hover { background: #2563eb; }
    .cta-secondary { background: transparent; border: 1px solid #3b82f6; color: #3b82f6; }
    .cta-secondary:hover { background: #3b82f615; }
    .cta-box { background: linear-gradient(135deg, #1e293b, #0f172a); border: 1px solid #3b82f6; border-radius: 14px; padding: 2rem; text-align: center; margin: 2.5rem 0; }
    .cta-box h2 { font-size: 1.3rem; margin-bottom: 0.75rem; }
    .cta-box p { color: #94a3b8; margin-bottom: 1rem; }
    .contact-options { text-align: left; margin: 1rem auto; max-width: 400px; }
    .contact-radio { display: flex; align-items: center; gap: 0.5rem; padding: 0.6rem 0.75rem; margin-bottom: 0.4rem; border-radius: 8px; cursor: pointer; transition: background 0.15s; }
    .contact-radio:hover { background: #334155; }
    .contact-radio input[type="radio"] { accent-color: #3b82f6; }
    .contact-label { font-weight: 500; }
    .contact-source { font-size: 0.75rem; color: #64748b; margin-left: auto; }
    .email-input-standalone { max-width: 400px; margin: 0 auto 1rem; display: block; width: 100%; }
    .privacy-note { font-size: 0.8rem; color: #64748b; margin-bottom: 1rem; }
    .features { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; text-align: left; }
    .feature { background: #1e293b; padding: 1rem; border-radius: 10px; border: 1px solid #334155; }
    .feature h3 { font-size: 0.9rem; margin-bottom: 0.25rem; }
    .feature p { font-size: 0.8rem; color: #94a3b8; }
    .feature.tier-2 { opacity: 0.6; border-style: dashed; }
    .info-ladder-preview { margin-top: 2.5rem; }
    .connect-cta { background: linear-gradient(135deg, #0f172a, #1e293b); border: 2px solid #3b82f6; border-radius: 16px; padding: 2.5rem 2rem; text-align: center; margin: 2.5rem 0; position: relative; overflow: hidden; }
    .connect-cta::before { content: ''; position: absolute; top: -50%; left: -50%; width: 200%; height: 200%; background: radial-gradient(circle at center, rgba(59,130,246,0.06) 0%, transparent 50%); pointer-events: none; }
    .connect-cta-icon { font-size: 2rem; color: #3b82f6; margin-bottom: 0.75rem; }
    .connect-cta h2 { font-size: 1.4rem; margin-bottom: 0.5rem; }
    .connect-cta p { color: #94a3b8; margin-bottom: 1.25rem; max-width: 480px; margin-left: auto; margin-right: auto; line-height: 1.5; }
    .connect-cta-details { display: flex; justify-content: center; gap: 1.5rem; margin-bottom: 1.5rem; flex-wrap: wrap; }
    .connect-detail { font-size: 0.85rem; color: #10b981; font-weight: 500; }
    .try-another { text-align: center; margin: 2rem 0; }
    .try-another a { color: #3b82f6; text-decoration: none; font-weight: 600; }
    footer { text-align: center; color: #64748b; font-size: 0.85rem; margin-top: 3rem; }
    footer a { color: #3b82f6; text-decoration: none; }
    @media (max-width: 640px) { h1 { font-size: 1.75rem; } form { flex-direction: column; } .snapshot { grid-template-columns: 1fr 1fr; } .connect-cta-details { flex-direction: column; gap: 0.5rem; } }
  </style>`;
}

/** Escape HTML entities */
function esc(str) {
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
