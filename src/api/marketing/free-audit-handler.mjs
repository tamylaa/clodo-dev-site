/**
 * Free SEO Audit â€” Public, no-login URL analysis with information ladder.
 *
 * Top-of-funnel acquisition lever.  User enters any URL, gets an instant
 * search visibility diagnostic with progressive disclosure:
 *
 *   Level 1 (public, this page):
 *     â€¢ 15 on-page HTML checks (meta, headings, schema, perf, security)
 *     â€¢ Topic extraction & coverage gap analysis
 *     â€¢ SERP preview card
 *     â€¢ Visibility-potential estimate
 *     â€¢ Agentic contact extraction (mailto, /about, /contact, schema.org)
 *
 *   Level 2 (GSC connected â€” blurred teasers shown here):
 *     â€¢ Real keyword rankings, impressions, CTR
 *     â€¢ Traffic trends, content-decay detection
 *     â€¢ AI-powered optimization recommendations
 *
 *   Level 3 (Paid plan â€” blurred teasers):
 *     â€¢ 90-day historical trend analysis
 *     â€¢ AI content rewrites, weekly missions
 *     â€¢ Backlink monitoring & alerts
 *
 * After audit, contact emails crawled from the site are presented for
 * one-click confirmation ("We'll send your report here & track weekly").
 * If no emails found, a text input is shown as fallback.
 *
 * Rate-limited via KV (10 audits per IP per hour).
 * SSRF-protected: rejects private IPs, localhost, metadata endpoints.
 *
 * Routes:
 *   GET  /audit              â†’ Renders the audit form page
 *   POST /audit              â†’ Performs audit, returns results page
 *   GET  /api/audit          â†’ JSON API for programmatic access
 *   POST /api/audit/confirm  â†’ Confirms contact email â†’ lead persistence
 *
 * @module api/marketing/free-audit-handler
 */

import {
  resolveBrand,
  brandCSSOverrides,
  getBrandFaviconHref,
  getBrandOgImageUrl,
} from '@internal/cloudflare-wl-platform/brand';
import { extractContacts } from '../../enrichment/contact-extractor.mjs';
import { extractTopics } from '../../enrichment/topic-extractor.mjs';
import { TTL } from '../../config/ttl.mjs';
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
} from '../../config/audit-constants.mjs';
import { readAttribution } from '../../shared/attribution.mjs';
import { PLATFORM_EVENTS, emitPlatformEvent } from '../../platform/event-bus.mjs';
import { hashKVKey, encryptObjectPII } from '../../shared/pii-safe.mjs';
import { insertJourneyEvent, JOURNEY_EVENTS } from '../../feedback/journey-tracker.mjs';
import {
  isPrivateOrReserved,
  isRedirectToPrivateHost,
  normalizeHostname,
} from '../../shared/ssrf-guard.mjs';
import { checkRateLimit } from '../../workers/middleware.mjs';
import { renderAuditFormPage, renderAuditResultsPage } from '../../render/marketing/free-audit-entry.mjs';

// â”€â”€ SSRF Protection â€” see src/shared/ssrf-guard.mjs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

// â”€â”€ Hash helper (IP anonymisation for D1) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

// â”€â”€ Audit Form Page (GET /audit) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

// â”€â”€ Audit Execution (POST /audit or GET /api/audit?url=) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

  // â”€â”€ Pre-normalization protocol check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ SSRF Protection â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
    return errorResponse('Only HTTP and HTTPS URLs are supported.', 400, null, req);
  }
  if (blockedHost) {
    return errorResponse('Cannot audit internal or private network addresses.', 400, null, req);
  }

  // â”€â”€ Rate Limiting â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
      /* no cache â€” proceed */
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

  // â”€â”€ Run analysis + contact extraction + topic extraction in parallel â”€â”€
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

  // â”€â”€ Emit audit.completed event (fire-and-forget) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
        // Attribution signals â€” close the gap between outbound email click and audit run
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

// â”€â”€ Contact Confirmation (POST /api/audit/confirm) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Confirm an extracted/entered email â†’ create audit lead record.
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

  // â”€â”€ 1. Persist to D1 â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
      /* D1 error â€” non-critical, continue */
    }
  }

  // â”€â”€ 2. Write prospect:{hash} to KV for lifecycle emails â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 2.5. Cross-device bridge: link email â†’ visitorId in KV â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 2.6. Funnel D1 event â€” lead_captured â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  insertJourneyEvent(env, {
    event: JOURNEY_EVENTS.LEAD_CAPTURED,
    visitorId: attribution.visitorId || null,
    email,
    domain,
  }).catch(() => {});

  // â”€â”€ 3. Emit lead.captured event â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
        // Attribution signals â€” present when user arrived via cold email CTA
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

  // â”€â”€ 4. Set attribution cookies â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // __audit_ref: stores domain string (used by cockpit to show last audited site)
  const auditRefCookie =
    `${AUDIT_ATTRIBUTION_COOKIE}=${encodeURIComponent(domain)};` +
    ` Path=/; Max-Age=${AUDIT_ATTRIBUTION_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;

  const headers = { 'Set-Cookie': auditRefCookie };

  // _outbound_ref: store the or_xxx token (if from cold email) for OAuth attribution downstream
  const { readOutboundRef, buildOutboundRefCookie } = await import('../../shared/attribution.mjs');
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

// â”€â”€ HTML Analysis Engine â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/** @public Exported for use by the prospect enrichment pipeline. */
export function analyzeHTML(html, url, headers, statusCode, fetchDuration) {
  const issues = [];
  const passes = [];
  let score = 100;

  const parsedUrl = new URL(url);

  // â”€â”€ 1. Meta Title â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 2. Meta Description â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 3. Canonical Tag â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 4. Heading Structure â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 5. Schema.org Markup â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 6. Open Graph Tags â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 7. Mobile Viewport â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 8. HTTPS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 9. Security Headers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 10. Robots â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 11. Content Quality Signals â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 11a. Author Markup (E-E-A-T) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Only meaningful on content-heavy pages â€” skip landing pages with < 400 words.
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

  // â”€â”€ 11b. Content Freshness (E-E-A-T) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 12. Internal Links â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 13. Image Alt Text â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 14. Response Time â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ 15. HTML Size â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

// â”€â”€ Response Builders â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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
