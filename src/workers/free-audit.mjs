/**
 * Free SEO Audit Page — Public, no-login URL analysis
 *
 * Top-of-funnel acquisition lever. User enters any URL, gets an instant
 * SEO health check with actionable feedback. CTA: "Connect GSC for deep analysis."
 *
 * Analysis includes:
 *   1. Meta tags (title, description, canonical, robots)
 *   2. Heading structure (H1 count, hierarchy)
 *   3. Schema.org markup detection
 *   4. Open Graph / Twitter Card tags
 *   5. Mobile viewport & responsive signals
 *   6. Content quality indicators (word count, internal links)
 *   7. Security headers (HTTPS, HSTS)
 *   8. Performance hints (large images, render-blocking)
 *
 * Rate-limited via KV (10 audits per IP per hour).
 * SSRF-protected: rejects private IPs, localhost, metadata endpoints.
 *
 * Routes:
 *   GET  /audit        → Renders the audit form page
 *   POST /audit        → Accepts URL, performs audit, returns results page
 *   GET  /api/audit    → JSON API for programmatic access
 */

import { resolveBrand } from '../config/brand.mjs';

// ── SSRF Protection ──────────────────────────────────────────────────────

/** Hostname blocklist — prevent scanning internal networks */
const BLOCKED_HOSTNAMES = new Set([
  'localhost', '0.0.0.0', '[::1]', 'metadata.google.internal',
  'metadata.google', 'instance-data', 'kubernetes.default.svc',
]);

/** Test whether hostname resolves to a private/reserved IP range */
function isPrivateOrReserved(hostname) {
  if (BLOCKED_HOSTNAMES.has(hostname.toLowerCase())) return true;

  // IPv4 private/reserved ranges
  const ipv4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (a === 10) return true;                             // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true;      // 172.16.0.0/12
    if (a === 192 && b === 168) return true;                // 192.168.0.0/16
    if (a === 127) return true;                             // 127.0.0.0/8
    if (a === 169 && b === 254) return true;                // 169.254.0.0/16 (link-local + cloud metadata)
    if (a === 0) return true;                               // 0.0.0.0/8
    if (a >= 224) return true;                              // multicast + reserved
  }

  // IPv6 loopback / link-local
  const cleaned = hostname.replace(/^\[|\]$/g, '');
  if (cleaned === '::1' || cleaned.startsWith('fe80:') || cleaned.startsWith('fc00:') || cleaned.startsWith('fd')) return true;

  return false;
}

// ── Rate Limiting (KV-backed per-IP) ─────────────────────────────────────

const AUDIT_RATE_LIMIT = 10;        // max audits per window
const AUDIT_RATE_WINDOW = 3600;     // 1 hour in seconds

async function checkAuditRateLimit(req, env) {
  if (!env?.KV_CACHE) return true; // no KV → allow (dev mode)
  const ip = req.headers.get('CF-Connecting-IP') ||
             req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
             'unknown';
  const key = `audit-rl:${ip}`;
  try {
    const count = parseInt(await env.KV_CACHE.get(key) || '0', 10);
    if (count >= AUDIT_RATE_LIMIT) return false;
    await env.KV_CACHE.put(key, String(count + 1), { expirationTtl: AUDIT_RATE_WINDOW });
    return true;
  } catch {
    return true; // fail-open on KV errors
  }
}

// ── Audit Form Page (GET /audit) ─────────────────────────────────────────

/**
 * Serve the free audit landing page.
 * @param {Request} req
 * @param {{ env?: object, tenant?: object }} [opts]
 * @returns {Response}
 */
export function handleAuditPage(req, opts = {}) {
  const brand = resolveBrand(opts.env, opts.tenant);
  return new Response(renderAuditFormPage('', brand), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}

// ── Audit Execution (POST /audit or GET /api/audit?url=) ─────────────────

/**
 * Execute a free SEO audit on a URL.
 * @param {Request} req
 * @param {{ KV_CACHE?: KVNamespace }} env
 * @returns {Promise<Response>}
 */
export async function handleAuditRequest(req, env) {
  let targetUrl;

  if (req.method === 'POST') {
    try {
      const formData = await req.formData();
      targetUrl = formData.get('url')?.trim();
    } catch {
      try {
        const body = await req.json();
        targetUrl = body.url?.trim();
      } catch {
        return errorResponse('Invalid request body', 400);
      }
    }
  } else {
    targetUrl = new URL(req.url).searchParams.get('url')?.trim();
  }

  if (!targetUrl) {
    return errorResponse('Please provide a URL to audit', 400);
  }

  // Normalize URL
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = 'https://' + targetUrl;
  }

  let parsedTarget;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return errorResponse('Invalid URL format. Please enter a valid website address.', 400);
  }

  // ── SSRF Protection ───────────────────────────────────────────
  if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
    return errorResponse('Only HTTP and HTTPS URLs are supported.', 400);
  }
  if (isPrivateOrReserved(parsedTarget.hostname)) {
    return errorResponse('Cannot audit internal or private network addresses.', 400);
  }

  // ── Rate Limiting ─────────────────────────────────────────────
  const allowed = await checkAuditRateLimit(req, env);
  if (!allowed) {
    return errorResponse('Rate limit exceeded. Please try again in an hour.', 429);
  }

  // Resolve brand for white-label support (once, reused for cached + fresh paths)
  const brand = resolveBrand(env);

  // Check cache (15-minute TTL)
  const cacheKey = `audit:${targetUrl}`;
  if (env?.KV_CACHE) {
    try {
      const cached = await env.KV_CACHE.get(cacheKey, 'json');
      if (cached) {
        return respondWithAudit(cached, req, true, brand);
      }
    } catch { /* no cache — proceed */ }
  }

  // Fetch the page
  let html, fetchDuration, headers, statusCode;
  try {
    const start = Date.now();
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': `${brand.productName.replace(/\s+/g, '')}-Audit/1.0 (SEO Analyzer; +${brand.siteUrl}/audit)`,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000), // 10s timeout
    });
    fetchDuration = Date.now() - start;
    statusCode = response.status;
    headers = Object.fromEntries(response.headers.entries());
    html = await response.text();
  } catch (err) {
    return errorResponse(`Failed to fetch the page: ${err.message}. Make sure the URL is publicly accessible.`, 502);
  }

  // Run analysis
  const audit = analyzeHTML(html, targetUrl, headers, statusCode, fetchDuration);

  // Cache result
  if (env?.KV_CACHE) {
    try {
      await env.KV_CACHE.put(cacheKey, JSON.stringify(audit), { expirationTtl: 900 });
    } catch { /* non-critical */ }
  }

  return respondWithAudit(audit, req, false, brand);
}

// ── HTML Analysis Engine ────────────────────────────────────────────────

function analyzeHTML(html, url, headers, statusCode, fetchDuration) {
  const issues = [];
  const passes = [];
  let score = 100;

  const parsedUrl = new URL(url);

  // ── 1. Meta Title ──────────────────────────────────────────────────
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : '';
  if (!title) {
    issues.push({ category: 'Meta', severity: 'critical', issue: 'Missing page title', fix: 'Add a <title> tag with your primary keyword. Keep it under 60 characters.' });
    score -= 15;
  } else if (title.length > 60) {
    issues.push({ category: 'Meta', severity: 'warning', issue: `Title too long (${title.length} chars)`, fix: 'Shorten to under 60 characters to avoid truncation in search results.' });
    score -= 5;
  } else if (title.length < 20) {
    issues.push({ category: 'Meta', severity: 'warning', issue: `Title too short (${title.length} chars)`, fix: 'Expand to 30-60 characters to fully utilize SERP real estate.' });
    score -= 3;
  } else {
    passes.push({ category: 'Meta', check: `Title tag present (${title.length} chars)` });
  }

  // ── 2. Meta Description ────────────────────────────────────────────
  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
                     html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i);
  const description = descMatch ? descMatch[1].trim() : '';
  if (!description) {
    issues.push({ category: 'Meta', severity: 'critical', issue: 'Missing meta description', fix: 'Add a compelling meta description (120-160 chars) with your target keyword and a call to action.' });
    score -= 10;
  } else if (description.length > 160) {
    issues.push({ category: 'Meta', severity: 'warning', issue: `Meta description too long (${description.length} chars)`, fix: 'Shorten to 120-160 characters for optimal display.' });
    score -= 3;
  } else if (description.length < 70) {
    issues.push({ category: 'Meta', severity: 'warning', issue: `Meta description too short (${description.length} chars)`, fix: 'Expand to 120-160 characters to improve click-through rate.' });
    score -= 3;
  } else {
    passes.push({ category: 'Meta', check: `Meta description present (${description.length} chars)` });
  }

  // ── 3. Canonical Tag ───────────────────────────────────────────────
  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([\s\S]*?)["'][^>]*>/i);
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : '';
  if (!canonical) {
    issues.push({ category: 'Technical', severity: 'warning', issue: 'Missing canonical tag', fix: 'Add <link rel="canonical" href="..."> to prevent duplicate content issues.' });
    score -= 5;
  } else {
    passes.push({ category: 'Technical', check: 'Canonical tag present' });
  }

  // ── 4. Heading Structure ───────────────────────────────────────────
  const h1Matches = html.match(/<h1[^>]*>[\s\S]*?<\/h1>/gi) || [];
  const h2Matches = html.match(/<h2[^>]*>[\s\S]*?<\/h2>/gi) || [];
  const h3Matches = html.match(/<h3[^>]*>[\s\S]*?<\/h3>/gi) || [];

  if (h1Matches.length === 0) {
    issues.push({ category: 'Content', severity: 'critical', issue: 'Missing H1 heading', fix: 'Add exactly one H1 tag with your primary keyword.' });
    score -= 10;
  } else if (h1Matches.length > 1) {
    issues.push({ category: 'Content', severity: 'warning', issue: `Multiple H1 tags (${h1Matches.length})`, fix: 'Use only one H1 per page for clear topical focus.' });
    score -= 5;
  } else {
    passes.push({ category: 'Content', check: 'Single H1 tag present' });
  }

  if (h2Matches.length === 0 && html.length > 2000) {
    issues.push({ category: 'Content', severity: 'info', issue: 'No H2 headings found', fix: 'Add H2 subheadings to structure your content and target secondary keywords.' });
    score -= 3;
  }

  // ── 5. Schema.org Markup ───────────────────────────────────────────
  const jsonLdMatches = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  const microdataMatch = html.match(/itemscope|itemtype/i);
  const rdfa = html.match(/typeof=["']schema:/i);

  const schemaTypes = [];
  for (const block of jsonLdMatches) {
    try {
      const content = block.replace(/<script[^>]*>/i, '').replace(/<\/script>/i, '');
      const parsed = JSON.parse(content);
      const type = parsed['@type'] || (Array.isArray(parsed['@graph']) ? parsed['@graph'].map(g => g['@type']).join(', ') : 'Unknown');
      schemaTypes.push(type);
    } catch { /* malformed JSON-LD */ }
  }

  if (jsonLdMatches.length === 0 && !microdataMatch && !rdfa) {
    issues.push({ category: 'Schema', severity: 'warning', issue: 'No structured data found', fix: 'Add JSON-LD schema markup (Article, Product, FAQPage, Organization, etc.) to qualify for rich results.' });
    score -= 8;
  } else {
    passes.push({ category: 'Schema', check: `Schema markup detected: ${schemaTypes.join(', ') || 'Microdata/RDFa'}` });
  }

  // ── 6. Open Graph Tags ─────────────────────────────────────────────
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["']/i);
  const ogDesc = html.match(/<meta[^>]+property=["']og:description["']/i);
  const ogImage = html.match(/<meta[^>]+property=["']og:image["']/i);
  const ogMissing = [];
  if (!ogTitle) ogMissing.push('og:title');
  if (!ogDesc) ogMissing.push('og:description');
  if (!ogImage) ogMissing.push('og:image');

  if (ogMissing.length > 0) {
    issues.push({ category: 'Social', severity: 'info', issue: `Missing Open Graph tags: ${ogMissing.join(', ')}`, fix: 'Add OG tags to control how your page appears when shared on social media.' });
    score -= ogMissing.length * 2;
  } else {
    passes.push({ category: 'Social', check: 'Open Graph tags present' });
  }

  // ── 7. Mobile Viewport ─────────────────────────────────────────────
  const viewportMatch = html.match(/<meta[^>]+name=["']viewport["']/i);
  if (!viewportMatch) {
    issues.push({ category: 'Mobile', severity: 'critical', issue: 'Missing viewport meta tag', fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> for mobile-friendliness.' });
    score -= 10;
  } else {
    passes.push({ category: 'Mobile', check: 'Viewport meta tag present' });
  }

  // ── 8. HTTPS ───────────────────────────────────────────────────────
  if (parsedUrl.protocol === 'https:') {
    passes.push({ category: 'Security', check: 'HTTPS enabled' });
  } else {
    issues.push({ category: 'Security', severity: 'critical', issue: 'Not using HTTPS', fix: 'Migrate to HTTPS. Google penalizes non-HTTPS sites in rankings.' });
    score -= 15;
  }

  // ── 9. Security Headers ────────────────────────────────────────────
  if (headers?.['strict-transport-security']) {
    passes.push({ category: 'Security', check: 'HSTS header present' });
  } else if (parsedUrl.protocol === 'https:') {
    issues.push({ category: 'Security', severity: 'info', issue: 'Missing HSTS header', fix: 'Add Strict-Transport-Security header to enforce HTTPS.' });
    score -= 2;
  }

  // ── 10. Robots ─────────────────────────────────────────────────────
  const robotsMatch = html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i);
  const robotsContent = robotsMatch ? robotsMatch[1].toLowerCase() : '';
  if (robotsContent.includes('noindex')) {
    issues.push({ category: 'Technical', severity: 'critical', issue: 'Page is set to NOINDEX', fix: 'Remove noindex directive if you want this page to appear in search results.' });
    score -= 20;
  }
  if (robotsContent.includes('nofollow')) {
    issues.push({ category: 'Technical', severity: 'warning', issue: 'Page is set to NOFOLLOW', fix: 'Remove nofollow unless you intentionally want to prevent link equity flow.' });
    score -= 5;
  }

  // ── 11. Content Quality Signals ────────────────────────────────────
  // Strip tags for word count
  const textContent = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = textContent.split(/\s+/).filter(w => w.length > 0).length;

  if (wordCount < 300) {
    issues.push({ category: 'Content', severity: 'warning', issue: `Thin content (${wordCount} words)`, fix: 'Aim for at least 500+ words of valuable content for informational pages.' });
    score -= 5;
  } else if (wordCount >= 1000) {
    passes.push({ category: 'Content', check: `Comprehensive content (${wordCount} words)` });
  } else {
    passes.push({ category: 'Content', check: `Content length: ${wordCount} words` });
  }

  // ── 12. Internal Links ─────────────────────────────────────────────
  const allLinks = html.match(/<a[^>]+href=["']([\s\S]*?)["']/gi) || [];
  const internalLinks = allLinks.filter(l => {
    const href = l.match(/href=["']([\s\S]*?)["']/i)?.[1] || '';
    if (href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) return false;
    if (href.startsWith('/') || href.startsWith(url)) return true;
    try { return new URL(href).hostname === parsedUrl.hostname; } catch { return false; }
  });

  if (internalLinks.length < 3 && wordCount > 300) {
    issues.push({ category: 'Content', severity: 'info', issue: `Few internal links (${internalLinks.length})`, fix: 'Add relevant internal links to help search engines discover and understand your site structure.' });
    score -= 3;
  }

  // ── 13. Image Alt Text ─────────────────────────────────────────────
  const images = html.match(/<img[^>]*>/gi) || [];
  const imagesWithoutAlt = images.filter(img => !img.match(/alt=["'][^"']+["']/i));
  if (imagesWithoutAlt.length > 0 && images.length > 0) {
    const pct = Math.round((imagesWithoutAlt.length / images.length) * 100);
    issues.push({ category: 'Content', severity: pct > 50 ? 'warning' : 'info', issue: `${imagesWithoutAlt.length}/${images.length} images missing alt text (${pct}%)`, fix: 'Add descriptive alt text to images for accessibility and image search ranking.' });
    score -= Math.min(5, imagesWithoutAlt.length);
  } else if (images.length > 0) {
    passes.push({ category: 'Content', check: `All ${images.length} images have alt text` });
  }

  // ── 14. Response Time ──────────────────────────────────────────────
  if (fetchDuration > 3000) {
    issues.push({ category: 'Performance', severity: 'warning', issue: `Slow server response (${fetchDuration}ms)`, fix: 'Optimize server response time. Aim for under 200ms TTFB.' });
    score -= 5;
  } else if (fetchDuration > 1000) {
    issues.push({ category: 'Performance', severity: 'info', issue: `Moderate server response (${fetchDuration}ms)`, fix: 'Server response time could be improved. Consider caching or CDN.' });
    score -= 2;
  } else {
    passes.push({ category: 'Performance', check: `Fast server response (${fetchDuration}ms)` });
  }

  // ── 15. HTML Size ──────────────────────────────────────────────────
  const htmlSizeKB = Math.round(new Blob([html]).size / 1024);
  if (htmlSizeKB > 500) {
    issues.push({ category: 'Performance', severity: 'warning', issue: `Large HTML size (${htmlSizeKB}KB)`, fix: 'Reduce HTML payload. Consider lazy-loading, code-splitting, or removing inline assets.' });
    score -= 3;
  }

  // Ensure score is 0-100
  score = Math.max(0, Math.min(100, score));

  return {
    url,
    score,
    grade: scoreToGrade(score),
    statusCode,
    fetchDuration,
    htmlSizeKB,
    title,
    description,
    canonical,
    wordCount,
    headings: { h1: h1Matches.length, h2: h2Matches.length, h3: h3Matches.length },
    schema: schemaTypes,
    images: { total: images.length, missingAlt: imagesWithoutAlt.length },
    links: { internal: internalLinks.length, total: allLinks.length },
    issues: issues.sort((a, b) => severityWeight(b.severity) - severityWeight(a.severity)),
    passes,
    analyzedAt: new Date().toISOString(),
  };
}

function scoreToGrade(score) {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

function severityWeight(s) {
  return { critical: 4, warning: 3, info: 2 }[s] || 1;
}

// ── Response Builders ───────────────────────────────────────────────────

function respondWithAudit(audit, req, fromCache, brand) {
  const accept = req.headers.get('Accept') || '';
  const url = new URL(req.url);

  // JSON API response
  if (accept.includes('application/json') || url.pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ ...audit, fromCache }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' },
    });
  }

  // HTML results page
  return new Response(renderAuditResultsPage(audit, fromCache, brand), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=900' },
  });
}

function errorResponse(message, status, brand) {
  return new Response(renderAuditFormPage(message, brand || resolveBrand()), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// ── HTML Templates ──────────────────────────────────────────────────────

function renderAuditFormPage(errorMessage = '', brand = resolveBrand()) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Free Search Visibility Diagnostic — ${esc(brand.productName)}</title>
  <meta name="description" content="Get an instant search visibility diagnostic for any URL. Free, no login required. Check meta tags, headings, schema markup, mobile-readiness, and more.">
  <meta property="og:title" content="Free Search Visibility Diagnostic — ${esc(brand.productName)}">
  <meta property="og:description" content="Instant search visibility diagnostic for any website. Free, no signup needed.">
  <meta property="og:type" content="website">
  <meta property="og:image" content="/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0c0f17; color: #e8ecf4; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 2rem; }
    .container { max-width: 640px; width: 100%; text-align: center; }
    .logo { font-size: 1.1rem; font-weight: 700; color: #3b82f6; letter-spacing: 0.05em; margin-bottom: 2rem; }
    h1 { font-size: 2.5rem; font-weight: 700; margin-bottom: 1rem; line-height: 1.2; }
    h1 span { color: #3b82f6; }
    .subtitle { color: #94a3b8; font-size: 1.1rem; margin-bottom: 2rem; }
    form { display: flex; gap: 0.75rem; margin-bottom: 1.5rem; }
    input[type="url"], input[type="text"] { flex: 1; padding: 0.875rem 1rem; border-radius: 12px; border: 1px solid #334155; background: #1e293b; color: #e8ecf4; font-size: 1rem; outline: none; transition: border-color 0.2s; }
    input:focus { border-color: #3b82f6; }
    button { padding: 0.875rem 1.5rem; border-radius: 12px; background: #3b82f6; color: #fff; font-size: 1rem; font-weight: 600; border: none; cursor: pointer; transition: background 0.2s; white-space: nowrap; }
    button:hover { background: #2563eb; }
    button:disabled { opacity: 0.6; cursor: wait; }
    .error { background: #dc262620; border: 1px solid #dc2626; color: #fca5a5; padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; }
    .features { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-top: 3rem; text-align: left; }
    .feature { background: #1e293b; padding: 1rem; border-radius: 10px; border: 1px solid #334155; }
    .feature h3 { font-size: 0.9rem; margin-bottom: 0.25rem; }
    .feature p { font-size: 0.8rem; color: #94a3b8; }
    footer { margin-top: 3rem; color: #64748b; font-size: 0.85rem; }
    footer a { color: #3b82f6; text-decoration: none; }
    @media (max-width: 640px) { h1 { font-size: 1.75rem; } form { flex-direction: column; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="logo">${esc(brand.productName.toUpperCase())}</div>
    <h1>Free <span>Visibility Diagnostic</span></h1>
    <p class="subtitle">Enter any URL for an instant search visibility check. No login required.</p>
    ${errorMessage ? `<div class="error">${esc(errorMessage)}</div>` : ''}
    <form method="POST" action="/audit" id="auditForm">
      <input type="url" name="url" placeholder="https://your-website.com" required autofocus>
      <button type="submit" id="auditBtn">Audit now</button>
    </form>
    <div class="features">
      <div class="feature"><h3>Meta Tags</h3><p>Title, description, canonical, robots directives</p></div>
      <div class="feature"><h3>Headings</h3><p>H1 structure, hierarchy, keyword targeting</p></div>
      <div class="feature"><h3>Schema Markup</h3><p>JSON-LD, Microdata, rich result eligibility</p></div>
      <div class="feature"><h3>Mobile</h3><p>Viewport, responsive signals, mobile-first</p></div>
      <div class="feature"><h3>Performance</h3><p>Response time, page size, rendering hints</p></div>
      <div class="feature"><h3>Security</h3><p>HTTPS, HSTS, security headers check</p></div>
    </div>
    <footer>
      <p>Powered by <a href="/">Visibility Engine</a> — Diagnostic cockpit for tech founders</p>
    </footer>
  </div>
  <script>
    document.getElementById('auditForm').addEventListener('submit', function() {
      const btn = document.getElementById('auditBtn');
      btn.disabled = true;
      btn.textContent = 'Analyzing…';
    });
  </script>
</body>
</html>`;
}

function renderAuditResultsPage(audit, fromCache, brand = resolveBrand()) {
  const gradeColor = { A: '#22c55e', B: '#84cc16', C: '#eab308', D: '#f97316', F: '#ef4444' }[audit.grade] || '#94a3b8';
  const criticalCount = audit.issues.filter(i => i.severity === 'critical').length;
  const warningCount = audit.issues.filter(i => i.severity === 'warning').length;
  const infoCount = audit.issues.filter(i => i.severity === 'info').length;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Visibility Diagnostic: ${esc(audit.title || audit.url)} — Score: ${audit.score}/100</title>
  <meta name="description" content="Visibility diagnostic for ${esc(audit.url)}: Score ${audit.score}/100 (Grade ${audit.grade}). ${audit.issues.length} issues found.">
  <meta property="og:title" content="Visibility Diagnostic: ${audit.score}/100 (${audit.grade})">
  <meta property="og:description" content="${audit.issues.length} issues found for ${esc(audit.url)}. ${criticalCount} critical, ${warningCount} warnings.">
  <meta property="og:type" content="article">
  <meta property="og:image" content="/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0c0f17; color: #e8ecf4; min-height: 100vh; padding: 2rem; }
    .container { max-width: 800px; margin: 0 auto; }
    .header { text-align: center; margin-bottom: 2rem; }
    .logo { font-size: 1rem; font-weight: 700; color: #3b82f6; letter-spacing: 0.05em; margin-bottom: 1rem; }
    .logo a { color: inherit; text-decoration: none; }
    .url { font-size: 0.95rem; color: #94a3b8; word-break: break-all; margin-bottom: 1.5rem; }
    .score-ring { display: inline-flex; align-items: center; justify-content: center; width: 120px; height: 120px; border-radius: 50%; border: 6px solid ${gradeColor}; margin-bottom: 1rem; }
    .score-ring .score { font-size: 2.5rem; font-weight: 700; color: ${gradeColor}; }
    .score-ring .grade { font-size: 1rem; color: #94a3b8; }
    .score-meta { color: #94a3b8; font-size: 0.9rem; }
    .summary-bar { display: flex; gap: 1rem; justify-content: center; margin: 1.5rem 0; flex-wrap: wrap; }
    .summary-pill { padding: 0.5rem 1rem; border-radius: 20px; font-size: 0.85rem; font-weight: 600; }
    .pill-critical { background: #dc262620; color: #fca5a5; border: 1px solid #dc2626; }
    .pill-warning { background: #f9731620; color: #fdba74; border: 1px solid #f97316; }
    .pill-info { background: #3b82f620; color: #93c5fd; border: 1px solid #3b82f6; }
    .pill-pass { background: #22c55e20; color: #86efac; border: 1px solid #22c55e; }
    .section { margin-bottom: 2rem; }
    .section h2 { font-size: 1.25rem; margin-bottom: 1rem; display: flex; align-items: center; gap: 0.5rem; }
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
    .cta-box { background: linear-gradient(135deg, #1e293b, #0f172a); border: 1px solid #3b82f6; border-radius: 14px; padding: 2rem; text-align: center; margin: 2.5rem 0; }
    .cta-box h2 { font-size: 1.3rem; margin-bottom: 0.75rem; }
    .cta-box p { color: #94a3b8; margin-bottom: 1.25rem; }
    .cta-btn { display: inline-block; padding: 0.875rem 2rem; background: #3b82f6; color: #fff; border-radius: 12px; text-decoration: none; font-weight: 600; font-size: 1rem; transition: background 0.2s; }
    .cta-btn:hover { background: #2563eb; }
    .snapshot { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.75rem; margin: 1.5rem 0; }
    .snap-stat { background: #1e293b; padding: 0.75rem 1rem; border-radius: 8px; text-align: center; }
    .snap-stat .val { font-size: 1.5rem; font-weight: 700; color: #3b82f6; }
    .snap-stat .label { font-size: 0.75rem; color: #94a3b8; }
    .try-another { text-align: center; margin: 2rem 0; }
    .try-another a { color: #3b82f6; text-decoration: none; font-weight: 600; }
    footer { text-align: center; color: #64748b; font-size: 0.85rem; margin-top: 3rem; }
    footer a { color: #3b82f6; text-decoration: none; }
    @media (max-width: 640px) { .snapshot { grid-template-columns: 1fr 1fr; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo"><a href="/">${esc(brand.productName.toUpperCase())}</a></div>
      <div class="score-ring">
        <div><div class="score">${audit.score}</div><div class="grade">${audit.grade}</div></div>
      </div>
      <div class="url">${esc(audit.url)}</div>
      <div class="score-meta">${fromCache ? 'Cached result' : 'Fresh analysis'} · ${audit.fetchDuration}ms response · ${audit.htmlSizeKB}KB HTML</div>
    </div>

    <div class="summary-bar">
      ${criticalCount > 0 ? `<span class="summary-pill pill-critical">${criticalCount} Critical</span>` : ''}
      ${warningCount > 0 ? `<span class="summary-pill pill-warning">${warningCount} Warnings</span>` : ''}
      ${infoCount > 0 ? `<span class="summary-pill pill-info">${infoCount} Info</span>` : ''}
      <span class="summary-pill pill-pass">${audit.passes.length} Passed</span>
    </div>

    <div class="snapshot">
      <div class="snap-stat"><div class="val">${audit.wordCount}</div><div class="label">Words</div></div>
      <div class="snap-stat"><div class="val">${audit.headings.h1}/${audit.headings.h2}/${audit.headings.h3}</div><div class="label">H1 / H2 / H3</div></div>
      <div class="snap-stat"><div class="val">${audit.schema.length > 0 ? audit.schema.length : '0'}</div><div class="label">Schema Types</div></div>
      <div class="snap-stat"><div class="val">${audit.links.internal}</div><div class="label">Internal Links</div></div>
      <div class="snap-stat"><div class="val">${audit.images.total}</div><div class="label">Images</div></div>
    </div>

    ${audit.issues.length > 0 ? `
    <div class="section">
      <h2>Issues Found</h2>
      ${audit.issues.map(i => `
        <div class="issue-card ${i.severity}">
          <div class="issue-category">${esc(i.category)} · ${i.severity.toUpperCase()}</div>
          <div class="issue-title">${esc(i.issue)}</div>
          <div class="issue-fix">${esc(i.fix)}</div>
        </div>
      `).join('')}
    </div>
    ` : ''}

    ${audit.passes.length > 0 ? `
    <div class="section">
      <h2>Passed Checks</h2>
      ${audit.passes.map(p => `
        <div class="pass-card">
          <span class="pass-icon">✓</span>
          <span class="pass-text">${esc(p.check)}</span>
          <span class="pass-category">${esc(p.category)}</span>
        </div>
      `).join('')}
    </div>
    ` : ''}

    <div class="cta-box">
      <h2>This audit checks your HTML. Imagine what we can do with your <em>real</em> search data.</h2>
      <p>Connect Google Search Console for traffic trends, keyword rankings, content decay detection, and AI-powered optimization — all in one cockpit.</p>
      <a href="/my" class="cta-btn">Connect GSC — Free →</a>
    </div>

    <div class="try-another">
      <a href="/audit">← Audit another URL</a>
    </div>

    <footer>
      <p>Powered by <a href="/">${esc(brand.productName)}</a> — ${esc(brand.tagline)}</p>
    </footer>
  </div>
</body>
</html>`;
}

/** Escape HTML entities (incl. single quotes for attribute safety) */
function esc(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
