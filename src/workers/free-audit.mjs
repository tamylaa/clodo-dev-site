/**
 * Free SEO Audit — Public, no-login URL analysis with information ladder.
 *
 * Top-of-funnel acquisition lever.  User enters any URL, gets an instant
 * search visibility diagnostic with progressive disclosure:
 *
 *   Level 1 (public, this page):
 *     • 15 on-page HTML checks (meta, headings, schema, perf, security)
 *     • Topic extraction & coverage gap analysis
 *     • SERP preview card
 *     • Visibility-potential estimate
 *     • Agentic contact extraction (mailto, /about, /contact, schema.org)
 *
 *   Level 2 (GSC connected — blurred teasers shown here):
 *     • Real keyword rankings, impressions, CTR
 *     • Traffic trends, content-decay detection
 *     • AI-powered optimization recommendations
 *
 *   Level 3 (Paid plan — blurred teasers):
 *     • 90-day historical trend analysis
 *     • AI content rewrites, weekly missions
 *     • Backlink monitoring & alerts
 *
 * After audit, contact emails crawled from the site are presented for
 * one-click confirmation ("We'll send your report here & track weekly").
 * If no emails found, a text input is shown as fallback.
 *
 * Rate-limited via KV (10 audits per IP per hour).
 * SSRF-protected: rejects private IPs, localhost, metadata endpoints.
 *
 * Routes:
 *   GET  /audit              → Renders the audit form page
 *   POST /audit              → Performs audit, returns results page
 *   GET  /api/audit          → JSON API for programmatic access
 *   POST /api/audit/confirm  → Confirms contact email → lead persistence
 *
 * @module workers/free-audit
 */

import {
  resolveBrand,
  brandCSSOverrides,
  getBrandFaviconHref,
  getBrandOgImageUrl,
} from '@internal/cloudflare-wl-platform/brand';
import { extractContacts } from '../enrichment/contact-extractor.mjs';
import { extractTopics } from '../enrichment/topic-extractor.mjs';
import { TTL } from '../config/ttl.mjs';
import {
  AUDIT_RATE_LIMIT,
  AUDIT_RATE_WINDOW,
  GRADE_COLORS,
  GRADE_THRESHOLDS,
  SERP_TITLE_MAX,
  SERP_DESC_MAX,
  FAVICON_PROXY,
  AUDIT_ATTRIBUTION_COOKIE,
  AUDIT_ATTRIBUTION_MAX_AGE,
  VISITOR_ID_MAX_AGE,
} from '../config/audit-constants.mjs';
import { readAttribution } from '../shared/attribution.mjs';
import { PLATFORM_EVENTS, emitPlatformEvent } from '../platform/event-bus.mjs';
import { hashKVKey, encryptObjectPII } from '../shared/pii-safe.mjs';
import { insertJourneyEvent, JOURNEY_EVENTS } from './journey-tracker.mjs';
import {
  isPrivateOrReserved,
  isRedirectToPrivateHost,
  normalizeHostname,
} from '../shared/ssrf-guard.mjs';
import { checkRateLimit } from './middleware.mjs';

// ── SSRF Protection — see src/shared/ssrf-guard.mjs ─────────────────────

async function checkAuditRateLimit(req, env) {
  const ip =
    req.headers.get('CF-Connecting-IP') ||
    req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';

  try {
    const result = await checkRateLimit(
      env,
      `free-audit:${ip}`,
      AUDIT_RATE_LIMIT,
      AUDIT_RATE_WINDOW
    );
    if (!result.allowed) {
      return {
        allowed: false,
        retryAfter: result.retryAfter || AUDIT_RATE_WINDOW,
      };
    }
    return { allowed: true, retryAfter: null };
  } catch {
    return { allowed: true, retryAfter: null }; // fail-open for public funnel resilience
  }
}

// ── Hash helper (IP anonymisation for D1) ────────────────────────────────

async function hashIP(ip) {
  if (!ip || ip === 'unknown') {
    return null;
  }
  try {
    const data = new TextEncoder().encode(ip);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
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
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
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
        return errorResponse('Invalid request body', 400, null, req);
      }
    }
  } else {
    targetUrl = new URL(req.url).searchParams.get('url')?.trim();
  }

  if (!targetUrl) {
    return errorResponse('Please provide a URL to audit', 400, null, req);
  }

  // ── Pre-normalization protocol check ──────────────────────────
  // Reject non-HTTP protocols BEFORE normalization adds 'https://' prefix,
  // otherwise 'ftp://evil.com' would become 'https://ftp://evil.com' and bypass.
  if (/^(ftp|file|gopher|data|javascript|blob|ws|wss):\/\//i.test(targetUrl)) {
    return errorResponse('Only HTTP and HTTPS URLs are supported.', 400, null, req);
  }

  // Normalize URL
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = 'https://' + targetUrl;
  }

  let parsedTarget;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return errorResponse(
      'Invalid URL format. Please enter a valid website address.',
      400,
      null,
      req
    );
  }

  // Catch malformed hostnames before attempting network fetch.
  const cleanedHost = normalizeHostname(parsedTarget.hostname);
  const isIPv6 = cleanedHost.includes(':');
  const isIPv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(cleanedHost);
  const isHostname =
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i.test(
      cleanedHost
    );
  const blockedHost = isPrivateOrReserved(cleanedHost);
  const hasPublicHostnameShape = isHostname && cleanedHost.includes('.');
  if (!cleanedHost || (!isIPv6 && !isIPv4 && !hasPublicHostnameShape && !blockedHost)) {
    return errorResponse(
      'Invalid URL format. Please enter a valid website address.',
      400,
      null,
      req
    );
  }

  // ── SSRF Protection ───────────────────────────────────────────
  if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
    return errorResponse('Only HTTP and HTTPS URLs are supported.', 400, null, req);
  }
  if (blockedHost) {
    return errorResponse('Cannot audit internal or private network addresses.', 400, null, req);
  }

  // ── Rate Limiting ─────────────────────────────────────────────
  const rateLimit = await checkAuditRateLimit(req, env);
  if (!rateLimit.allowed) {
    return errorResponse('Rate limit exceeded. Please try again in an hour.', 429, null, req, {
      retryAfter: rateLimit.retryAfter,
    });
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
    } catch {
      /* no cache — proceed */
    }
  }

  // Fetch the page
  let html, fetchDuration, headers, statusCode;
  try {
    const start = Date.now();
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': `${brand.productName.replace(/\s+/g, '')}-Audit/1.0 (SEO Analyzer; +${brand.siteUrl}/audit)`,
        Accept: 'text/html,application/xhtml+xml',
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
    return errorResponse(
      `Failed to fetch the page: ${err.message}. Make sure the URL is publicly accessible.`,
      502,
      null,
      req
    );
  }

  // ── Run analysis + contact extraction + topic extraction in parallel ──
  const [audit, contactResult, topicResult] = await Promise.all([
    Promise.resolve(analyzeHTML(html, targetUrl, headers, statusCode, fetchDuration)),
    extractContacts(targetUrl, html).catch(() => ({
      emails: [],
      best: null,
      sources: [],
      pagesScanned: 0,
    })),
    Promise.resolve(extractTopics(html, targetUrl)),
  ]);

  // Merge enrichments into audit result
  audit.contacts = contactResult;
  audit.topics = topicResult;
  audit.visibilityPotential = topicResult.potential;

  // Cache result
  if (env?.KV_CACHE) {
    try {
      await env.KV_CACHE.put(cacheKey, JSON.stringify(audit), { expirationTtl: TTL.AUDIT_CACHE });
    } catch {
      /* non-critical */
    }
  }

  // ── Emit audit.completed event (fire-and-forget) ──────────────
  try {
    const ip =
      req.headers.get('CF-Connecting-IP') ||
      req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
    const attribution = readAttribution(req);
    emitPlatformEvent(
      env,
      PLATFORM_EVENTS.AUDIT_COMPLETED,
      {
        url: targetUrl,
        domain: parsedTarget.hostname,
        score: audit.score,
        grade: audit.grade,
        issueCount: audit.issues.length,
        topicCount: topicResult.topics.length,
        contactsFound: contactResult.emails.length,
        competitiveness: topicResult.competitiveness,
        // Attribution signals — close the gap between outbound email click and audit run
        visitorId: attribution.visitorId,
        outboundRef: attribution.outboundRef,
        utmSource: attribution.utmSource,
        utmMedium: attribution.utmMedium,
        utmCampaign: attribution.utmCampaign,
        utmContent: attribution.utmContent,
        country: attribution.country,
      },
      { ip }
    ).catch(() => {});
  } catch {
    /* non-critical */
  }

  return respondWithAudit(audit, req, false, brand);
}

// ── Contact Confirmation (POST /api/audit/confirm) ───────────────────────

/**
 * Confirm an extracted/entered email → create audit lead record.
 * Called via fetch() from the results page after user clicks confirm.
 *
 * @param {Request} req
 * @param {{ KV_ANALYTICS?: KVNamespace, DB?: D1Database }} env
 * @returns {Promise<Response>}
 */
export async function handleAuditConfirm(req, env) {
  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON' }, 400);
  }

  const { email, url, score, grade, source, topics } = body;
  if (!email || !url) {
    return jsonResponse({ error: 'email and url are required' }, 400);
  }

  // Basic email validation
  if (!/^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(email)) {
    return jsonResponse({ error: 'Invalid email format' }, 400);
  }

  let domain;
  try {
    domain = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return jsonResponse({ error: 'Invalid URL' }, 400);
  }
  const ip =
    req.headers.get('CF-Connecting-IP') ||
    req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  const ipHash = await hashIP(ip);
  const userAgent = (req.headers.get('User-Agent') || '').slice(0, 200);
  const referrer = req.headers.get('Referer') || null;

  // ── 1. Persist to D1 ─────────────────────────────────────────
  if (env?.DB) {
    try {
      // Upsert: if same domain+email exists, update score rather than insert duplicate
      const existing = await env.DB.prepare(
        'SELECT id, audit_count FROM audit_leads WHERE domain = ? AND email = ? LIMIT 1'
      )
        .bind(domain, email)
        .first();

      if (existing) {
        await env.DB.prepare(
          `UPDATE audit_leads SET last_score = ?, score_delta = ? - score, audit_count = audit_count + 1,
           updated_at = datetime('now') WHERE id = ?`
        )
          .bind(score || 0, score || 0, existing.id)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO audit_leads (url, domain, email, email_source, score, grade, ip_hash, user_agent, referrer, topics_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            url,
            domain,
            email,
            source || 'user-input',
            score || 0,
            grade || '?',
            ipHash,
            userAgent,
            referrer,
            topics ? JSON.stringify(topics) : null
          )
          .run();
      }
    } catch {
      /* D1 error — non-critical, continue */
    }
  }

  // ── 2. Write prospect:{hash} to KV for lifecycle emails ──────
  if (env?.KV_ANALYTICS) {
    try {
      const prospect = {
        email,
        domain,
        source: 'free-audit',
        score: score || 0,
        grade: grade || '?',
        joinedAt: new Date().toISOString(),
        url,
      };
      const kvKey = await hashKVKey('prospect', email);
      const safeProspect = await encryptObjectPII(prospect, env.ENCRYPTION_KEY);
      await env.KV_ANALYTICS.put(kvKey, JSON.stringify(safeProspect), {
        expirationTtl: TTL.AUDIT_LEAD,
      });
    } catch {
      /* non-critical */
    }
  }

  // ── 2.5. Cross-device bridge: link email → visitorId in KV ───────────
  // Associates this email with the browser's visitor ID so that oauth-callback-router
  // can stitch cross-device attribution (e.g. mobile email click + desktop OAuth).
  const attribution = readAttribution(req);
  if (env?.KV_ANALYTICS && attribution.visitorId) {
    try {
      const emailVidKey = await hashKVKey('email-vid', email);
      await env.KV_ANALYTICS.put(emailVidKey, attribution.visitorId, {
        expirationTtl: VISITOR_ID_MAX_AGE,
      });
    } catch {
      /* non-critical */
    }
  }

  // ── 2.6. Funnel D1 event — lead_captured ─────────────────────────
  insertJourneyEvent(env, {
    event: JOURNEY_EVENTS.LEAD_CAPTURED,
    visitorId: attribution.visitorId || null,
    email,
    domain,
  }).catch(() => {});

  // ── 3. Emit lead.captured event ───────────────────────────────
  try {
    emitPlatformEvent(
      env,
      PLATFORM_EVENTS.LEAD_CAPTURED,
      {
        email,
        domain,
        source: 'free-audit',
        score: score || 0,
        grade: grade || '?',
        url,
        // Attribution signals — present when user arrived via cold email CTA
        visitorId: attribution.visitorId,
        outboundRef: attribution.outboundRef,
        utmSource: attribution.utmSource,
        utmMedium: attribution.utmMedium,
        utmCampaign: attribution.utmCampaign,
        country: attribution.country,
      },
      { email }
    ).catch(() => {});
  } catch {
    /* non-critical */
  }

  // ── 4. Set attribution cookies ────────────────────────────────
  // __audit_ref: stores domain string (used by cockpit to show last audited site)
  const auditRefCookie =
    `${AUDIT_ATTRIBUTION_COOKIE}=${encodeURIComponent(domain)};` +
    ` Path=/; Max-Age=${AUDIT_ATTRIBUTION_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;

  const headers = { 'Set-Cookie': auditRefCookie };

  // _outbound_ref: store the or_xxx token (if from cold email) for OAuth attribution downstream
  const { readOutboundRef, buildOutboundRefCookie } = await import('../shared/attribution.mjs');
  const outboundRef = readOutboundRef(req);
  if (outboundRef) {
    // Express as array so both cookies are set (Cloudflare Workers supports multiple Set-Cookie)
    headers['Set-Cookie'] = [auditRefCookie, buildOutboundRefCookie(outboundRef)];
  }

  return jsonResponse(
    { ok: true, message: "Report saved. We'll track your score weekly." },
    200,
    headers
  );
}

// ── HTML Analysis Engine ────────────────────────────────────────────────

/** @public Exported for use by the prospect enrichment pipeline. */
export function analyzeHTML(html, url, headers, statusCode, fetchDuration) {
  const issues = [];
  const passes = [];
  let score = 100;

  const parsedUrl = new URL(url);

  // ── 1. Meta Title ──────────────────────────────────────────────────
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : '';
  if (!title) {
    issues.push({
      category: 'Meta',
      severity: 'critical',
      issue: 'Missing page title',
      fix: 'Add a <title> tag with your primary keyword. Keep it under 60 characters.',
    });
    score -= 15;
  } else if (title.length > 60) {
    issues.push({
      category: 'Meta',
      severity: 'warning',
      issue: `Title too long (${title.length} chars)`,
      fix: 'Shorten to under 60 characters to avoid truncation in search results.',
    });
    score -= 5;
  } else if (title.length < 20) {
    issues.push({
      category: 'Meta',
      severity: 'warning',
      issue: `Title too short (${title.length} chars)`,
      fix: 'Expand to 30-60 characters to fully utilize SERP real estate.',
    });
    score -= 3;
  } else {
    passes.push({ category: 'Meta', check: `Title tag present (${title.length} chars)` });
  }

  // ── 2. Meta Description ────────────────────────────────────────────
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i);
  const description = descMatch ? descMatch[1].trim() : '';
  if (!description) {
    issues.push({
      category: 'Meta',
      severity: 'critical',
      issue: 'Missing meta description',
      fix: 'Add a compelling meta description (120-160 chars) with your target keyword and a call to action.',
    });
    score -= 10;
  } else if (description.length > 160) {
    issues.push({
      category: 'Meta',
      severity: 'warning',
      issue: `Meta description too long (${description.length} chars)`,
      fix: 'Shorten to 120-160 characters for optimal display.',
    });
    score -= 3;
  } else if (description.length < 70) {
    issues.push({
      category: 'Meta',
      severity: 'warning',
      issue: `Meta description too short (${description.length} chars)`,
      fix: 'Expand to 120-160 characters to improve click-through rate.',
    });
    score -= 3;
  } else {
    passes.push({
      category: 'Meta',
      check: `Meta description present (${description.length} chars)`,
    });
  }

  // ── 3. Canonical Tag ───────────────────────────────────────────────
  const canonicalMatch = html.match(
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([\s\S]*?)["'][^>]*>/i
  );
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : '';
  if (!canonical) {
    issues.push({
      category: 'Technical',
      severity: 'warning',
      issue: 'Missing canonical tag',
      fix: 'Add <link rel="canonical" href="..."> to prevent duplicate content issues.',
    });
    score -= 5;
  } else {
    passes.push({ category: 'Technical', check: 'Canonical tag present' });
  }

  // ── 4. Heading Structure ───────────────────────────────────────────
  const h1Matches = html.match(/<h1[^>]*>[\s\S]*?<\/h1>/gi) || [];
  const h2Matches = html.match(/<h2[^>]*>[\s\S]*?<\/h2>/gi) || [];
  const h3Matches = html.match(/<h3[^>]*>[\s\S]*?<\/h3>/gi) || [];

  if (h1Matches.length === 0) {
    issues.push({
      category: 'Content',
      severity: 'critical',
      issue: 'Missing H1 heading',
      fix: 'Add exactly one H1 tag with your primary keyword.',
    });
    score -= 10;
  } else if (h1Matches.length > 1) {
    issues.push({
      category: 'Content',
      severity: 'warning',
      issue: `Multiple H1 tags (${h1Matches.length})`,
      fix: 'Use only one H1 per page for clear topical focus.',
    });
    score -= 5;
  } else {
    passes.push({ category: 'Content', check: 'Single H1 tag present' });
  }

  if (h2Matches.length === 0 && html.length > 2000) {
    issues.push({
      category: 'Content',
      severity: 'info',
      issue: 'No H2 headings found',
      fix: 'Add H2 subheadings to structure your content and target secondary keywords.',
    });
    score -= 3;
  }

  // ── 5. Schema.org Markup ───────────────────────────────────────────
  const jsonLdMatches =
    html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  const microdataMatch = html.match(/itemscope|itemtype/i);
  const rdfa = html.match(/typeof=["']schema:/i);

  const schemaTypes = [];
  for (const block of jsonLdMatches) {
    try {
      const content = block.replace(/<script[^>]*>/i, '').replace(/<\/script>/i, '');
      const parsed = JSON.parse(content);
      const type =
        parsed['@type'] ||
        (Array.isArray(parsed['@graph'])
          ? parsed['@graph'].map((g) => g['@type']).join(', ')
          : 'Unknown');
      schemaTypes.push(type);
    } catch {
      /* malformed JSON-LD */
    }
  }

  if (jsonLdMatches.length === 0 && !microdataMatch && !rdfa) {
    issues.push({
      category: 'Schema',
      severity: 'warning',
      issue: 'No structured data found',
      fix: 'Add JSON-LD schema markup (Article, Product, FAQPage, Organization, etc.) to qualify for rich results.',
    });
    score -= 8;
  } else {
    passes.push({
      category: 'Schema',
      check: `Schema markup detected: ${schemaTypes.join(', ') || 'Microdata/RDFa'}`,
    });
  }

  // ── 6. Open Graph Tags ─────────────────────────────────────────────
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["']/i);
  const ogDesc = html.match(/<meta[^>]+property=["']og:description["']/i);
  const ogImage = html.match(/<meta[^>]+property=["']og:image["']/i);
  const ogMissing = [];
  if (!ogTitle) {
    ogMissing.push('og:title');
  }
  if (!ogDesc) {
    ogMissing.push('og:description');
  }
  if (!ogImage) {
    ogMissing.push('og:image');
  }

  if (ogMissing.length > 0) {
    issues.push({
      category: 'Social',
      severity: 'info',
      issue: `Missing Open Graph tags: ${ogMissing.join(', ')}`,
      fix: 'Add OG tags to control how your page appears when shared on social media.',
    });
    score -= ogMissing.length * 2;
  } else {
    passes.push({ category: 'Social', check: 'Open Graph tags present' });
  }

  // ── 7. Mobile Viewport ─────────────────────────────────────────────
  const viewportMatch = html.match(/<meta[^>]+name=["']viewport["']/i);
  if (!viewportMatch) {
    issues.push({
      category: 'Mobile',
      severity: 'critical',
      issue: 'Missing viewport meta tag',
      fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> for mobile-friendliness.',
    });
    score -= 10;
  } else {
    passes.push({ category: 'Mobile', check: 'Viewport meta tag present' });
  }

  // ── 8. HTTPS ───────────────────────────────────────────────────────
  if (parsedUrl.protocol === 'https:') {
    passes.push({ category: 'Security', check: 'HTTPS enabled' });
  } else {
    issues.push({
      category: 'Security',
      severity: 'critical',
      issue: 'Not using HTTPS',
      fix: 'Migrate to HTTPS. Google penalizes non-HTTPS sites in rankings.',
    });
    score -= 15;
  }

  // ── 9. Security Headers ────────────────────────────────────────────
  if (headers?.['strict-transport-security']) {
    passes.push({ category: 'Security', check: 'HSTS header present' });
  } else if (parsedUrl.protocol === 'https:') {
    issues.push({
      category: 'Security',
      severity: 'info',
      issue: 'Missing HSTS header',
      fix: 'Add Strict-Transport-Security header to enforce HTTPS.',
    });
    score -= 2;
  }

  // ── 10. Robots ─────────────────────────────────────────────────────
  const robotsMatch = html.match(
    /<meta[^>]+name=["']robots["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i
  );
  const robotsContent = robotsMatch ? robotsMatch[1].toLowerCase() : '';
  if (robotsContent.includes('noindex')) {
    issues.push({
      category: 'Technical',
      severity: 'critical',
      issue: 'Page is set to NOINDEX',
      fix: 'Remove noindex directive if you want this page to appear in search results.',
    });
    score -= 20;
  }
  if (robotsContent.includes('nofollow')) {
    issues.push({
      category: 'Technical',
      severity: 'warning',
      issue: 'Page is set to NOFOLLOW',
      fix: 'Remove nofollow unless you intentionally want to prevent link equity flow.',
    });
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
  const wordCount = textContent.split(/\s+/).filter((w) => w.length > 0).length;

  if (wordCount < 300) {
    issues.push({
      category: 'Content',
      severity: 'warning',
      issue: `Thin content (${wordCount} words)`,
      fix: 'Aim for at least 500+ words of valuable content for informational pages.',
    });
    score -= 5;
  } else if (wordCount >= 1000) {
    passes.push({ category: 'Content', check: `Comprehensive content (${wordCount} words)` });
  } else {
    passes.push({ category: 'Content', check: `Content length: ${wordCount} words` });
  }

  // ── 11a. Author Markup (E-E-A-T) ───────────────────────────────────
  // Only meaningful on content-heavy pages — skip landing pages with < 400 words.
  const hasAuthorMeta =
    /<meta[^>]+name=["']author["']/i.test(html) || /itemprop=["']author["']/i.test(html);
  const hasAuthorJsonLd = /"author"\s*:\s*\{/.test(html) || /"author"\s*:\s*"/.test(html);
  const hasAuthor = hasAuthorMeta || hasAuthorJsonLd;

  if (wordCount > 400) {
    if (!hasAuthor) {
      issues.push({
        category: 'Trust',
        severity: 'warning',
        issue: 'No author attribution found',
        fix: 'Add <meta name="author" content="Author Name"> or Article JSON-LD with "author": {"@type": "Person", "name": "..."} to strengthen E-E-A-T signals.',
      });
      score -= 4;
    } else {
      passes.push({ category: 'Trust', check: 'Author markup present (E-E-A-T)' });
    }
  }

  // ── 11b. Content Freshness (E-E-A-T) ───────────────────────────────
  const hasDateModified =
    /<meta[^>]+property=["']article:modified_time["']/i.test(html) ||
    /"dateModified"\s*:/.test(html);
  const hasDatePublished =
    /<meta[^>]+property=["']article:published_time["']/i.test(html) ||
    /"datePublished"\s*:/.test(html);

  if (wordCount > 400) {
    if (!hasDateModified && !hasDatePublished) {
      issues.push({
        category: 'Trust',
        severity: 'info',
        issue: 'No publish/modified date markup found',
        fix: 'Add datePublished and dateModified in Article JSON-LD schema. Google uses date signals for freshness ranking on time-sensitive topics.',
      });
      score -= 2;
    } else {
      passes.push({ category: 'Trust', check: 'Content date markup present (freshness signal)' });
    }
  }

  // ── 12. Internal Links ─────────────────────────────────────────────
  const allLinks = html.match(/<a[^>]+href=["']([\s\S]*?)["']/gi) || [];
  const internalLinks = allLinks.filter((l) => {
    const href = l.match(/href=["']([\s\S]*?)["']/i)?.[1] || '';
    if (href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) {
      return false;
    }
    if (href.startsWith('/') || href.startsWith(url)) {
      return true;
    }
    try {
      return new URL(href).hostname === parsedUrl.hostname;
    } catch {
      return false;
    }
  });

  if (internalLinks.length < 3 && wordCount > 300) {
    issues.push({
      category: 'Content',
      severity: 'info',
      issue: `Few internal links (${internalLinks.length})`,
      fix: 'Add relevant internal links to help search engines discover and understand your site structure.',
    });
    score -= 3;
  }

  // ── 13. Image Alt Text ─────────────────────────────────────────────
  const images = html.match(/<img[^>]*>/gi) || [];
  const imagesWithoutAlt = images.filter((img) => !img.match(/alt=["'][^"']+["']/i));
  if (imagesWithoutAlt.length > 0 && images.length > 0) {
    const pct = Math.round((imagesWithoutAlt.length / images.length) * 100);
    issues.push({
      category: 'Content',
      severity: pct > 50 ? 'warning' : 'info',
      issue: `${imagesWithoutAlt.length}/${images.length} images missing alt text (${pct}%)`,
      fix: 'Add descriptive alt text to images for accessibility and image search ranking.',
    });
    score -= Math.min(5, imagesWithoutAlt.length);
  } else if (images.length > 0) {
    passes.push({ category: 'Content', check: `All ${images.length} images have alt text` });
  }

  // ── 14. Response Time ──────────────────────────────────────────────
  if (fetchDuration > 3000) {
    issues.push({
      category: 'Performance',
      severity: 'warning',
      issue: `Slow server response (${fetchDuration}ms)`,
      fix: 'Optimize server response time. Aim for under 200ms TTFB.',
    });
    score -= 5;
  } else if (fetchDuration > 1000) {
    issues.push({
      category: 'Performance',
      severity: 'info',
      issue: `Moderate server response (${fetchDuration}ms)`,
      fix: 'Server response time could be improved. Consider caching or CDN.',
    });
    score -= 2;
  } else {
    passes.push({ category: 'Performance', check: `Fast server response (${fetchDuration}ms)` });
  }

  // ── 15. HTML Size ──────────────────────────────────────────────────
  const htmlSizeKB = Math.round(new Blob([html]).size / 1024);
  if (htmlSizeKB > 500) {
    issues.push({
      category: 'Performance',
      severity: 'warning',
      issue: `Large HTML size (${htmlSizeKB}KB)`,
      fix: 'Reduce HTML payload. Consider lazy-loading, code-splitting, or removing inline assets.',
    });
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
    // contacts & topics are merged after analyzeHTML returns
  };
}

function scoreToGrade(score) {
  for (const t of GRADE_THRESHOLDS) {
    if (score >= t.min) {
      return t.grade;
    }
  }
  return 'F';
}

function severityWeight(s) {
  return { critical: 4, warning: 3, info: 2 }[s] || 1;
}

// ── Response Builders ───────────────────────────────────────────────────

function respondWithAudit(audit, req, fromCache, brand) {
  // JSON API response
  if (wantsJSONResponse(req)) {
    return new Response(JSON.stringify({ ...audit, fromCache }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' },
    });
  }

  // HTML results page
  return new Response(renderAuditResultsPage(audit, fromCache, brand), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=900' },
  });
}

function errorResponse(message, status, brand, req = null, options = {}) {
  const retryAfter = Number.isFinite(options.retryAfter) ? options.retryAfter : null;
  if (req && wantsJSONResponse(req)) {
    return jsonResponse(
      retryAfter ? { error: message, retryAfter } : { error: message },
      status,
      retryAfter ? { 'Retry-After': String(retryAfter) } : {}
    );
  }

  return new Response(renderAuditFormPage(message, brand || resolveBrand()), {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}),
    },
  });
}

function wantsJSONResponse(req) {
  const accept = req.headers.get('Accept') || '';
  const url = new URL(req.url);
  return accept.includes('application/json') || url.pathname.startsWith('/api/');
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

// ── HTML Templates ──────────────────────────────────────────────────────

function renderAuditFormPage(errorMessage = '', brand = resolveBrand()) {
  const brandCss = brandCSSOverrides(brand);
  const faviconHref = getBrandFaviconHref(brand);
  const ogImageUrl = getBrandOgImageUrl(brand, '/og-image.png');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Free Search Visibility Diagnostic — ${esc(brand.productName)}</title>
  <meta name="description" content="Get an instant search visibility diagnostic for any URL. Free, no login required. Discover your topics, see your SERP preview, and find hidden visibility gaps.">
  <link rel="icon" href="${esc(faviconHref)}">
  <meta property="og:title" content="Free Search Visibility Diagnostic — ${esc(brand.productName)}">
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
    <p class="subtitle">Not just another SEO checker. Get topic analysis, SERP preview, and visibility potential — plus see what real search data would unlock.</p>
    ${errorMessage ? `<div class="error-box">${esc(errorMessage)}</div>` : ''}
    <form method="POST" action="/audit" id="auditForm">
      <input type="text" name="url" placeholder="https://your-website.com" required autofocus autocomplete="url" inputmode="url" autocapitalize="off" spellcheck="false">
      <button type="submit" id="auditBtn">Audit now</button>
    </form>

    <div class="info-ladder-preview">
      <h2 style="font-size:1.1rem;margin-bottom:1rem;color:#94a3b8;">What you'll get — free, instantly:</h2>
      <div class="features">
        <div class="feature"><h3>\uD83D\uDD0D On-Page Audit</h3><p>15 technical SEO checks with fix suggestions</p></div>
        <div class="feature"><h3>\uD83D\uDCCA Topic Analysis</h3><p>What your page covers vs. what competitors don't</p></div>
        <div class="feature"><h3>\uD83D\uDD0E SERP Preview</h3><p>Exactly how Google shows your page in results</p></div>
        <div class="feature"><h3>\uD83D\uDCC8 Visibility Estimate</h3><p>How competitive your topic is + impression range</p></div>
        <div class="feature tier-2"><h3>\uD83D\uDD12 Keyword Rankings</h3><p>Your actual positions &amp; impressions — connect GSC</p></div>
        <div class="feature tier-2"><h3>\uD83D\uDD12 AI Recommendations</h3><p>Personalized optimization plan — connect GSC</p></div>
      </div>
    </div>

    <div style="text-align:center;margin-top:2rem;padding:1.5rem;background:#1e293b;border:1px solid #334155;border-radius:12px;">
      <p style="color:#94a3b8;font-size:0.9rem;margin-bottom:0.75rem;">Already know you want deeper insights?</p>
      <a href="/" style="color:#3b82f6;font-weight:600;text-decoration:none;font-size:0.95rem;">Connect Google Account for full dashboard \u2192</a>
    </div>

    <footer>
      <p>Powered by <a href="/">${esc(brand.productName)}</a> — ${esc(brand.tagline)}</p>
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
      btn.textContent = 'Analyzing…';
    });
  </script>
</body>
</html>`;
}

function renderAuditResultsPage(audit, fromCache, brand = resolveBrand()) {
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
      ? audit.title.slice(0, SERP_TITLE_MAX - 1) + '…'
      : audit.title
    : 'No title found';
  const serpDesc = audit.description
    ? audit.description.length > SERP_DESC_MAX
      ? audit.description.slice(0, SERP_DESC_MAX - 1) + '…'
      : audit.description
    : 'No meta description — Google will generate a snippet from page content.';
  const serpUrl = audit.url.replace(/^https?:\/\//, '').replace(/\/$/, '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Visibility Diagnostic: ${esc(audit.title || audit.url)} — Score: ${audit.score}/100</title>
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
    <!-- ── Score Header ──────────────────────────────────────────── -->
    <div class="header">
      <div class="logo"><a href="/">${esc(brand.productName.toUpperCase())}</a></div>
      <div class="score-ring" style="border-color:${gradeColor}">
        <div><div class="score" style="color:${gradeColor}">${audit.score}</div><div class="grade">${audit.grade}</div></div>
      </div>
      <div class="url">${esc(audit.url)}</div>
      <div class="score-meta">${fromCache ? 'Cached' : 'Fresh'} · ${audit.fetchDuration}ms · ${audit.htmlSizeKB}KB</div>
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

    <!-- ═══════ LEVEL 1: Public — fully visible ════════════════════ -->

    <!-- ── SERP Preview ──────────────────────────────────────────── -->
    <div class="section">
      <h2>🔎 How Google Shows Your Page</h2>
      <div class="serp-card">
        <div class="serp-url">
          <img src="${FAVICON_PROXY}${esc(domain)}" width="16" height="16" alt="" style="vertical-align:middle;margin-right:6px;border-radius:50%;">
          ${esc(serpUrl)}
        </div>
        <div class="serp-title">${esc(serpTitle)}</div>
        <div class="serp-desc">${esc(serpDesc)}</div>
      </div>
      ${audit.title && audit.title.length > SERP_TITLE_MAX ? '<p class="serp-warn">⚠ Title will be truncated — shorten to under 60 characters</p>' : ''}
    </div>

    <!-- ── Topic Coverage ────────────────────────────────────────── -->
    ${
      topics.topics.length > 0
        ? `
    <div class="section">
      <h2>📊 Topic Coverage</h2>
      <div class="topic-grid">
        ${topics.topics
          .slice(0, 8)
          .map(
            (t) => `
          <span class="topic-chip ${t.inTitle ? 'in-title' : ''} ${t.inHeadings ? 'in-heading' : ''}">
            ${esc(t.term)}${t.inTitle ? ' <small>📌 title</small>' : ''}${t.inHeadings ? ' <small>📌 heading</small>' : ''}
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

    <!-- ── Visibility Potential ───────────────────────────────────── -->
    <div class="section">
      <h2>📈 Visibility Potential</h2>
      <div class="potential-card">
        <div class="potential-level">${esc(topics.potential?.label || 'Moderate')} competition</div>
        <div class="potential-range">Sites in this topic space typically see <strong>${topics.potential?.min || 500}–${topics.potential?.max || 5000}</strong> impressions/month</div>
        <div class="potential-teaser">Your actual impressions are <span class="blur-text">▓▓▓▓▓▓</span>. Connect GSC to reveal them.</div>
      </div>
    </div>

    <!-- ── Issues ────────────────────────────────────────────────── -->
    ${
      audit.issues.length > 0
        ? `
    <div class="section">
      <h2>🔍 Issues Found</h2>
      ${audit.issues
        .map(
          (i) => `
        <div class="issue-card ${i.severity}">
          <div class="issue-category">${esc(i.category)} · ${i.severity.toUpperCase()}</div>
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
      <h2>✅ Passed Checks</h2>
      ${audit.passes
        .map(
          (p) => `
        <div class="pass-card">
          <span class="pass-icon">✓</span>
          <span class="pass-text">${esc(p.check)}</span>
          <span class="pass-category">${esc(p.category)}</span>
        </div>
      `
        )
        .join('')}
    </div>`
        : ''
    }

    <!-- ═══════ LEVEL 2: GSC connected — blurred teasers ══════════ -->

    <div class="section blurred-section">
      <h2>🔒 Your Keyword Rankings</h2>
      <div class="blurred-panel">
        <div class="blurred-row"><span class="blur-text">▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓</span><span class="blur-metric">pos 3.2</span><span class="blur-metric">▓▓▓ impr</span></div>
        <div class="blurred-row"><span class="blur-text">▓▓▓▓▓▓▓▓▓▓▓▓</span><span class="blur-metric">pos 7.1</span><span class="blur-metric">▓▓▓ impr</span></div>
        <div class="blurred-row"><span class="blur-text">▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓</span><span class="blur-metric">pos 12.4</span><span class="blur-metric">▓▓▓ impr</span></div>
        <div class="blurred-row"><span class="blur-text">▓▓▓▓▓▓▓▓▓▓</span><span class="blur-metric">pos 18.7</span><span class="blur-metric">▓▓▓ impr</span></div>
        <div class="blurred-row"><span class="blur-text">▓▓▓▓▓▓▓▓▓▓▓▓▓</span><span class="blur-metric">pos 24.1</span><span class="blur-metric">▓▓▓ impr</span></div>
        <div class="blurred-unlock">
          <p>Connect Google Search Console to reveal your actual keywords, positions &amp; impressions</p>
          <a href="/my" class="cta-btn">Unlock My Data →</a>
        </div>
      </div>
    </div>

    <div class="section blurred-section">
      <h2>🔒 Traffic Trends &amp; Content Decay</h2>
      <div class="blurred-panel">
        <div class="blurred-chart">
          <div class="chart-bar" style="height:35%"></div><div class="chart-bar" style="height:42%"></div>
          <div class="chart-bar" style="height:55%"></div><div class="chart-bar" style="height:48%"></div>
          <div class="chart-bar" style="height:62%"></div><div class="chart-bar" style="height:58%"></div>
          <div class="chart-bar" style="height:70%"></div><div class="chart-bar" style="height:45%"></div>
        </div>
        <div class="blurred-unlock">
          <p>See your real traffic trends, detect declining pages early, and get AI-powered recovery recommendations</p>
          <a href="/my" class="cta-btn">Connect GSC — Free →</a>
        </div>
      </div>
    </div>

    <!-- ═══════ LEVEL 3: Paid — blurred teasers ═══════════════════ -->

    <div class="section blurred-section tier-3">
      <h2>🔒 AI Content Rewrites &amp; Backlink Monitor</h2>
      <div class="blurred-panel">
        <div class="blurred-row"><span class="blur-text">▓▓ AI-generated title suggestion for better CTR ▓▓</span></div>
        <div class="blurred-row"><span class="blur-text">▓▓ 12 new backlinks detected this week ▓▓</span></div>
        <div class="blurred-row"><span class="blur-text">▓▓ Weekly mission: Optimise 3 striking-distance keywords ▓▓</span></div>
        <div class="blurred-unlock">
          <p>Available on Growth plan — historical analysis, AI rewrites, backlink alerts</p>
          <a href="/my" class="cta-btn cta-secondary">Learn More →</a>
        </div>
      </div>
    </div>

    <!-- ═══════ CONVERSION CTA — Connect Google ══════════════════ -->

    <div class="connect-cta">
      <div class="connect-cta-icon">◉</div>
      <h2>Want the full picture?</h2>
      <p>Connect Google Search Console to unlock real keyword rankings, traffic trends, and AI-powered recommendations.</p>
      <div class="connect-cta-details">
        <span class="connect-detail">✓ Free 14-day trial</span>
        <span class="connect-detail">✓ 30-second setup</span>
        <span class="connect-detail">✓ Read-only access</span>
      </div>
      <button class="cta-btn" onclick="startOAuth()" id="connectGoogleBtn">
        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" style="vertical-align:middle;margin-right:8px;"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
        Connect Google Account — Free
      </button>
    </div>

    <!-- ═══════ Contact Confirmation / Lead Capture ═══════════════ -->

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
      <button class="cta-btn" id="confirmBtn" onclick="confirmLead()">Send my report &amp; track weekly →</button>
      <div id="confirmResult" style="display:none;margin-top:1rem;"></div>
    </div>

    <div class="try-another">
      <a href="/audit">← Audit another URL</a>
    </div>

    <footer>
      <p>Powered by <a href="/">${esc(brand.productName)}</a> — ${esc(brand.tagline)}</p>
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
      btn.textContent = 'Saving…';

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
        btn.textContent = 'Send my report & track weekly →';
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
          result.innerHTML = '<span style="color:#fdba74;">Too many requests — retrying in <span id="retryCountdown">' + retryAfter + '</span>s\u2026</span>';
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
            var msg = 'Server error (' + status + ') — please try again';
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

// ── Shared CSS ──────────────────────────────────────────────────────────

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
