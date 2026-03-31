/**
 * Contact Extractor — Agentic email discovery from audited websites.
 *
 * During a free audit, crawls the target page plus common contact paths
 * (/about, /contact, /team, /privacy, etc.) to find email addresses.
 * Results are ranked: personal > generic role addresses.  This replaces
 * the need to ask the user for their email upfront — the UI shows
 * extracted emails for one-click confirmation instead.
 *
 * Extraction techniques (ordered by signal strength):
 *   1. mailto: links          (+40)
 *   2. Schema.org JSON-LD     (+35)
 *   3. Meta tags              (+25)
 *   4. Footer-specific scan   (+20)
 *   5. vCard / hCard          (+18)
 *   6. Visible body text      (+10)
 *   7. Common pattern guess   (+5, only if 0 emails found)
 *
 * Zero external API calls — pure HTML regex extraction + DNS-over-HTTPS
 * for MX validation of guessed patterns.
 *
 * @module enrichment/contact-extractor
 */

import {
  CONTACT_CRAWL_PATHS,
  CONTACT_CRAWL_LIMIT,
  CONTACT_FETCH_TIMEOUT,
  GENERIC_EMAIL_PREFIXES,
  PRIORITY_EMAIL_PREFIXES,
} from '../config/audit-constants.mjs';

import { isPrivateOrReserved } from '../shared/ssrf-guard.mjs';

// ── Common email pattern prefixes to try when no emails found ───────────
const COMMON_EMAIL_PREFIXES = ['info', 'hello', 'contact', 'team', 'hi', 'hey'];

// ── Extended crawl paths (privacy/legal pages often have DPO emails) ────
const EXTENDED_CRAWL_PATHS = ['/privacy', '/privacy-policy', '/legal', '/terms'];

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Extract contact emails from a website by crawling key pages.
 *
 * @param {string} targetUrl    — The URL being audited (homepage).
 * @param {string} [pageHtml]   — Already-fetched HTML of the target page
 *                                 (avoids re-fetching the homepage).
 * @returns {Promise<ContactResult>}
 *
 * @typedef {Object} ContactResult
 * @property {ExtractedEmail[]} emails  — Unique emails, ranked by priority.
 * @property {string|null}      best    — Top-ranked email, or null.
 * @property {string[]}         sources — Pages that yielded emails.
 * @property {number}           pagesScanned — Total pages crawled.
 * @property {boolean}          mxVerified — Whether domain has MX records.
 */
export async function extractContacts(targetUrl, pageHtml, kv) {
  const parsed = new URL(targetUrl);
  const origin = parsed.origin;
  const domain = parsed.hostname.replace(/^www\./, '');

  /** @type {Map<string, ExtractedEmail>} email → metadata */
  const found = new Map();
  const sources = [];
  let pagesScanned = 0;

  // ── 1. Extract from the already-fetched homepage HTML ─────────────
  if (pageHtml) {
    const emails = extractEmailsFromHTML(pageHtml, domain);
    for (const em of emails) {
      found.set(em.email, em);
    }
    if (emails.length > 0) {
      sources.push(targetUrl);
    }
    pagesScanned++;
  }

  // ── 2. Crawl standard contact pages ───────────────────────────────
  // Early-exit: if homepage yielded a non-generic same-domain email, skip crawl
  const hasHighQualityEmail = [...found.values()].some(
    (em) => em.score >= 20 && em.email.endsWith(`@${domain}`)
  );

  if (!hasHighQualityEmail) {
    const pathsToCrawl = CONTACT_CRAWL_PATHS.filter((p) => p !== '/').slice(0, CONTACT_CRAWL_LIMIT);

    const crawlResults = await Promise.allSettled(
      pathsToCrawl.map((path) => fetchAndExtract(origin + path, domain))
    );

    for (let i = 0; i < crawlResults.length; i++) {
      pagesScanned++;
      const result = crawlResults[i];
      if (result.status !== 'fulfilled' || !result.value) {
        continue;
      }
      const { emails, url } = result.value;
      for (const em of emails) {
        if (!found.has(em.email)) {
          found.set(em.email, em);
        }
      }
      if (emails.length > 0) {
        sources.push(url);
      }
    }
  }

  // ── 3. Crawl privacy/legal pages if still no emails ───────────────
  if (found.size === 0) {
    const extResults = await Promise.allSettled(
      EXTENDED_CRAWL_PATHS.map((path) => fetchAndExtract(origin + path, domain))
    );
    for (let i = 0; i < extResults.length; i++) {
      pagesScanned++;
      const result = extResults[i];
      if (result.status !== 'fulfilled' || !result.value) {
        continue;
      }
      const { emails, url } = result.value;
      for (const em of emails) {
        if (!found.has(em.email)) {
          found.set(em.email, em);
        }
      }
      if (emails.length > 0) {
        sources.push(url);
      }
    }
  }

  // ── 4. Common pattern guessing + MX validation (last resort) ──────
  let mxVerified = false;
  if (found.size === 0) {
    const hasMx = await checkDomainMX(domain, kv);
    mxVerified = hasMx;
    if (hasMx) {
      for (const prefix of COMMON_EMAIL_PREFIXES) {
        const guessed = `${prefix}@${domain}`;
        if (!found.has(guessed) && isValidEmail(guessed)) {
          addEmail(found, guessed, 'guess', domain);
        }
      }
      if (found.size > 0) {
        sources.push(`MX-verified guess (${domain})`);
      }
    }
  }

  // ── 5. Rank: personal > priority-prefix > standard > generic ──────
  const ranked = [...found.values()].sort((a, b) => b.score - a.score);

  return {
    emails: ranked,
    best: ranked.length > 0 ? ranked[0].email : null,
    sources,
    pagesScanned,
    mxVerified,
  };
}

// ── Internal Helpers ────────────────────────────────────────────────────

/**
 * @typedef {Object} ExtractedEmail
 * @property {string} email      — The email address (lowercased).
 * @property {string} local      — Local part (before @).
 * @property {string} source     — Where found: 'mailto', 'text', 'meta', 'schema'.
 * @property {number} score      — Priority rank (higher = better lead).
 */

/**
 * Fetch a page and extract emails from its HTML.
 * Guards against SSRF via redirects.
 * @param {string} url
 * @param {string} domain
 * @returns {Promise<{emails: ExtractedEmail[], url: string}|null>}
 */
async function fetchAndExtract(url, domain, maxRedirects = 3) {
  try {
    let currentUrl = url;
    let resp = null;
    let redirects = 0;

    // manual redirect loop to guard against SSRF
    while (redirects <= maxRedirects) {
      resp = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'VisibilityAudit/1.0 (+https://visibility.clodo.dev/audit)',
          Accept: 'text/html',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(CONTACT_FETCH_TIMEOUT),
      });

      if ([301, 302, 303, 307, 308].includes(resp.status)) {
        redirects++;
        const loc = resp.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, currentUrl);
        // SSRF guard
        if (isPrivateOrReserved(nextUrl.hostname)) {
          return null;
        }
        currentUrl = nextUrl.toString();
        continue;
      }
      break;
    }

    if (!resp || !resp.ok) {
      return null;
    }
    const ct = resp.headers.get('content-type') || '';
    if (!ct.includes('text/html') && !ct.includes('application/xhtml')) {
      return null;
    }
    const html = await resp.text();
    return { emails: extractEmailsFromHTML(html, domain), url: currentUrl };
  } catch (error) {
    return null; // timeout, DNS fail, TLS error — non-critical
  }
}

/**
 * Extract email addresses from raw HTML.
 * Searches `mailto:` links, schema.org, meta tags, footer,
 * vCard/hCard microformats, and visible text.
 *
 * @param {string} html
 * @param {string} domain  — The site's domain (for same-domain preference).
 * @returns {ExtractedEmail[]}
 */
function extractEmailsFromHTML(html, domain) {
  /** @type {Map<string, ExtractedEmail>} */
  const map = new Map();

  // ── mailto: links (highest signal — intentionally published) ──────
  const mailtoRe = /mailto:([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})/gi;
  for (const m of html.matchAll(mailtoRe)) {
    addEmail(map, m[1], 'mailto', domain);
  }

  // ── Schema.org JSON-LD email ──────────────────────────────────────
  const ldRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(ldRe)) {
    try {
      const json = JSON.parse(m[1]);
      findEmailsInObj(json, map, domain);
    } catch {
      /* malformed JSON-LD */
    }
  }

  // ── meta author / contact ─────────────────────────────────────────
  const metaEmailRe = /<meta[^>]+content=["']([^"']*@[^"']+)["'][^>]*>/gi;
  for (const m of html.matchAll(metaEmailRe)) {
    if (isValidEmail(m[1])) {
      addEmail(map, m[1], 'meta', domain);
    }
  }

  // ── Footer-specific extraction (higher signal than random body) ───
  const footerRe = /<footer[\s\S]*?<\/footer>/gi;
  for (const fm of html.matchAll(footerRe)) {
    const footerText = fm[0]
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ');
    const emailRe = /\b([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})\b/g;
    for (const m of footerText.matchAll(emailRe)) {
      if (!map.has(m[1].toLowerCase())) {
        addEmail(map, m[1], 'footer', domain);
      }
    }
  }

  // ── vCard / hCard microformat extraction ──────────────────────────
  const vcardRe = /class=["'][^"']*(?:vcard|h-card)[^"']*["']/gi;
  if (vcardRe.test(html)) {
    // Find email within vcard/h-card containers
    const containerRe =
      /<[^>]+class=["'][^"']*(?:vcard|h-card)[^"']*["'][^>]*>[\s\S]*?(?:<\/div>|<\/section>|<\/article>)/gi;
    for (const cm of html.matchAll(containerRe)) {
      const containerText = cm[0].replace(/<[^>]+>/g, ' ');
      const emailRe2 = /\b([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})\b/g;
      for (const m of containerText.matchAll(emailRe2)) {
        if (!map.has(m[1].toLowerCase())) {
          addEmail(map, m[1], 'vcard', domain);
        }
      }
    }
  }

  // ── Visible text (lowest signal — may be incidental) ──────────────
  // Strip scripts/styles first to avoid false positives
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ');
  const textRe = /\b([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})\b/g;
  for (const m of cleaned.matchAll(textRe)) {
    if (!map.has(m[1].toLowerCase())) {
      addEmail(map, m[1], 'text', domain);
    }
  }

  return [...map.values()];
}

/**
 * Recursively scan a JSON-LD object for `email` / `contactPoint` fields.
 */
function findEmailsInObj(obj, map, domain) {
  if (!obj || typeof obj !== 'object') {
    return;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item) => findEmailsInObj(item, map, domain));
    return;
  }
  for (const [key, val] of Object.entries(obj)) {
    if (
      (key === 'email' || key === 'contactPoint') &&
      typeof val === 'string' &&
      val.includes('@')
    ) {
      const email = val.replace(/^mailto:/i, '');
      if (isValidEmail(email)) {
        addEmail(map, email, 'schema', domain);
      }
    }
    if (typeof val === 'object') {
      findEmailsInObj(val, map, domain);
    }
  }
}

/**
 * Add an email to the map with a priority score.
 */
function addEmail(map, raw, source, domain) {
  const email = raw.toLowerCase().trim();
  if (!isValidEmail(email)) {
    return;
  }
  if (map.has(email)) {
    return;
  } // first source wins (higher signal)

  const local = email.split('@')[0];
  const emailDomain = email.split('@')[1]?.replace(/^www\./, '');
  const isSameDomain = emailDomain === domain;

  let score = 0;

  // Source weight
  if (source === 'mailto') {
    score += 40;
  }
  if (source === 'schema') {
    score += 35;
  }
  if (source === 'meta') {
    score += 25;
  }
  if (source === 'footer') {
    score += 20;
  }
  if (source === 'vcard') {
    score += 18;
  }
  if (source === 'text') {
    score += 10;
  }
  if (source === 'guess') {
    score += 5;
  }

  // Same-domain boost (their own email, not a third-party)
  if (isSameDomain) {
    score += 20;
  }

  // Personal prefix boost (founders, decision-makers)
  if (PRIORITY_EMAIL_PREFIXES.some((p) => local === p || local.startsWith(p + '.'))) {
    score += 15;
  }

  // Generic prefix penalty (likely goes to a shared inbox)
  if (GENERIC_EMAIL_PREFIXES.some((p) => local === p || local.startsWith(p + '.'))) {
    score -= 10;
  }

  map.set(email, { email, local, source, score });
}

/**
 * Basic email validation (no DNS check — just format).
 */
function isValidEmail(email) {
  if (!email || email.length > 254) {
    return false;
  }
  // Reject obvious non-emails
  if (email.includes('..') || email.startsWith('.') || email.endsWith('.')) {
    return false;
  }
  // Reject file-like patterns (image@2x.png, icon@3x.svg, etc.)
  if (/\.(png|jpg|jpeg|gif|svg|webp|ico|bmp|css|js|woff|woff2|ttf|eot|pdf)$/i.test(email)) {
    return false;
  }
  // Quick structural check
  return /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(email);
}

// ── Exports for testing ─────────────────────────────────────────────────

export {
  extractEmailsFromHTML,
  isValidEmail,
  checkDomainMX,
  addEmail,
  extractContactForms,
  extractSocialHandles,
};

// ── Contact Form Detection ──────────────────────────────────────────────

/**
 * Detect contact forms from HTML pages.
 * Looks for <form> elements with text/email/textarea fields,
 * prioritising forms on /contact and /about pages.
 *
 * @param {string} html — HTML of the page
 * @param {string} pageUrl — Full URL of the page being analysed
 * @returns {Array<ContactForm>}
 *
 * @typedef {Object} ContactForm
 * @property {string} action    — Form action URL (absolute)
 * @property {string} method    — HTTP method (POST/GET)
 * @property {string[]} fields  — Named input/textarea fields found
 * @property {string} pageUrl   — Page where the form was found
 * @property {string} type      — 'contact'|'newsletter'|'search'|'login'|'unknown'
 */
function extractContactForms(html, pageUrl) {
  const forms = [];
  // Match <form ...> ... </form> blocks
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;

  for (const fm of html.matchAll(formRe)) {
    const attrs = fm[1];
    const body = fm[2];

    // Parse action and method
    const actionMatch = /action=["']([^"']+)["']/i.exec(attrs);
    const methodMatch = /method=["']([^"']+)["']/i.exec(attrs);
    const action = actionMatch ? actionMatch[1] : '';
    const method = (methodMatch ? methodMatch[1] : 'POST').toUpperCase();

    // Extract named fields (inputs + textareas + selects)
    const fields = [];
    const inputRe = /<(?:input|textarea|select)\b[^>]*name=["']([^"']+)["'][^>]*/gi;
    for (const inp of body.matchAll(inputRe)) {
      fields.push(inp[1]);
    }

    // Also extract type attributes for classification
    const typeRe = /<input\b[^>]*type=["']([^"']+)["'][^>]*/gi;
    const inputTypes = [];
    for (const t of body.matchAll(typeRe)) {
      inputTypes.push(t[1].toLowerCase());
    }

    // Classify the form
    const hasEmail = fields.some((f) => /email|e-mail/i.test(f)) || inputTypes.includes('email');
    const hasMessage = fields.some((f) =>
      /message|body|comment|text|inquiry|question|feedback/i.test(f)
    );
    const hasName = fields.some((f) =>
      /^name$|first.?name|last.?name|full.?name|your.?name/i.test(f)
    );
    const hasPassword = inputTypes.includes('password');
    const hasSearch =
      fields.some((f) => /search|query|q$/i.test(f)) || inputTypes.includes('search');
    const isNewsletter = fields.length <= 2 && hasEmail && !hasMessage && !hasName;

    let type = 'unknown';
    if (hasPassword) {
      type = 'login';
    } else if (hasSearch) {
      type = 'search';
    } else if (isNewsletter) {
      type = 'newsletter';
    } else if (hasEmail && (hasMessage || hasName)) {
      type = 'contact';
    } else if (hasMessage) {
      type = 'contact';
    }

    // Only keep contact forms — skip login, search, newsletter
    if (type !== 'contact') {
      continue;
    }
    if (fields.length < 2) {
      continue;
    } // Too simple to be a real contact form

    // Resolve relative action URLs
    let absoluteAction = action;
    try {
      absoluteAction = new URL(action, pageUrl).href;
    } catch {
      /* keep raw if unparseable */
    }

    forms.push({
      action: absoluteAction,
      method,
      fields,
      pageUrl,
      type,
    });
  }

  return forms;
}

// ── Social Handle Extraction ────────────────────────────────────────────

/**
 * Extract social media handles/URLs from HTML.
 * Looks for links to Twitter/X, LinkedIn, Facebook, GitHub, Instagram.
 *
 * @param {string} html
 * @returns {SocialHandles}
 *
 * @typedef {Object} SocialHandles
 * @property {string|null} twitter   — Twitter/X profile URL or handle
 * @property {string|null} linkedin  — LinkedIn company/person URL
 * @property {string|null} facebook  — Facebook page URL
 * @property {string|null} github    — GitHub org/user URL
 * @property {string|null} instagram — Instagram profile URL
 */
function extractSocialHandles(html) {
  const handles = {
    twitter: null,
    linkedin: null,
    facebook: null,
    github: null,
    instagram: null,
  };

  // Extract all href values from <a> tags
  const linkRe = /href=["'](https?:\/\/[^"'\s]+)["']/gi;
  for (const m of html.matchAll(linkRe)) {
    const url = m[1].toLowerCase().split('?')[0].split('#')[0]; // strip query/hash

    // Twitter / X
    if (!handles.twitter && /(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]{1,15})\/?$/.test(url)) {
      // Exclude generic pages
      if (!/\/(share|intent|home|search|login|signup)/.test(url)) {
        handles.twitter = m[1].split('?')[0]; // keep original case
      }
    }

    // LinkedIn (company or person)
    if (!handles.linkedin && /linkedin\.com\/(company|in)\/[a-zA-Z0-9\-]+\/?$/.test(url)) {
      handles.linkedin = m[1].split('?')[0];
    }

    // Facebook (page, not share/sharer)
    if (
      !handles.facebook &&
      /facebook\.com\/(?!sharer|share|dialog)[a-zA-Z0-9.\-]+\/?$/.test(url)
    ) {
      handles.facebook = m[1].split('?')[0];
    }

    // GitHub (org or user)
    if (!handles.github && /github\.com\/[a-zA-Z0-9\-]+\/?$/.test(url)) {
      if (
        !/github\.com\/(features|pricing|enterprise|about|explore|topics|trending|login|signup)/i.test(
          url
        )
      ) {
        handles.github = m[1].split('?')[0];
      }
    }

    // Instagram
    if (!handles.instagram && /instagram\.com\/[a-zA-Z0-9_.]+\/?$/.test(url)) {
      handles.instagram = m[1].split('?')[0];
    }
  }

  // Also check og:site meta tags for Twitter
  if (!handles.twitter) {
    const twitterMeta =
      /<meta[^>]+(?:name|property)=["']twitter:(?:site|creator)["'][^>]+content=["']@?([a-zA-Z0-9_]{1,15})["']/i.exec(
        html
      );
    if (twitterMeta) {
      handles.twitter = `https://x.com/${twitterMeta[1]}`;
    }
  }

  return handles;
}

// ── Combined Channel Extraction (piggybacks on contact crawl) ───────────

/**
 * Extract all outreach channels from a website by analysing pages
 * we already crawl for email extraction. Zero extra HTTP requests.
 *
 * @param {string} targetUrl  — Homepage URL
 * @param {string} [pageHtml] — Already-fetched homepage HTML
 * @returns {Promise<OutreachChannels>}
 *
 * @typedef {Object} OutreachChannels
 * @property {ContactForm[]} contactForms — Detected contact forms
 * @property {SocialHandles} socialHandles — Social media profiles
 */
export async function extractOutreachChannels(targetUrl, pageHtml) {
  const parsed = new URL(targetUrl);
  const origin = parsed.origin;

  /** @type {ContactForm[]} */
  const allForms = [];
  const socialAccumulator = {
    twitter: null,
    linkedin: null,
    facebook: null,
    github: null,
    instagram: null,
  };

  // ── 1. Extract from homepage ──────────────────────────────────────
  if (pageHtml) {
    for (const f of extractContactForms(pageHtml, targetUrl)) {
      allForms.push(f);
    }
    _mergeSocial(socialAccumulator, extractSocialHandles(pageHtml));
  }

  // ── 2. Also scan /contact and /about pages specifically ───────────
  // These are the highest-signal pages for contact forms + social links.
  const formPaths = ['/contact', '/contact-us', '/about', '/about-us'];
  const results = await Promise.allSettled(
    formPaths.map(async (path) => {
      try {
        const resp = await fetch(origin + path, {
          headers: {
            'User-Agent': 'VisibilityAudit/1.0 (+https://visibility.clodo.dev/audit)',
            Accept: 'text/html',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(CONTACT_FETCH_TIMEOUT),
        });
        if (!resp.ok) {
          return null;
        }
        const ct = resp.headers.get('content-type') || '';
        if (!ct.includes('text/html')) {
          return null;
        }
        const html = await resp.text();
        return { html, url: origin + path };
      } catch {
        return null;
      }
    })
  );

  for (const r of results) {
    if (r.status !== 'fulfilled' || !r.value) {
      continue;
    }
    for (const f of extractContactForms(r.value.html, r.value.url)) {
      allForms.push(f);
    }
    _mergeSocial(socialAccumulator, extractSocialHandles(r.value.html));
  }

  // ── 3. Deduplicate forms by action URL ────────────────────────────
  const seen = new Set();
  const uniqueForms = allForms.filter((f) => {
    if (seen.has(f.action)) {
      return false;
    }
    seen.add(f.action);
    return true;
  });

  return {
    contactForms: uniqueForms,
    socialHandles: socialAccumulator,
  };
}

/** Merge social handles — first non-null wins. */
function _mergeSocial(target, source) {
  for (const key of Object.keys(target)) {
    if (!target[key] && source[key]) {
      target[key] = source[key];
    }
  }
}

// ── DNS MX Record Check ────────────────────────────────────────────────

/**
 * Check if a domain has MX records via DNS-over-HTTPS (Cloudflare).
 * Used to validate that guessed email patterns can actually receive mail.
 *
 * @param {string} domain
 * @returns {Promise<boolean>}
 */
/**
 * Check domain MX records with KV cache (avoids repeated DNS lookups).
 * Cache: 7 days for found, 1 day for not-found.
 * @param {string} domain
 * @param {{ get(key: string): Promise<string|null>; put(key: string, value: string, options?: object): Promise<void> }} [kv] - Optional KV binding for caching
 * @returns {Promise<boolean>}
 */
async function checkDomainMX(domain, kv) {
  // Check cache first
  if (kv) {
    try {
      const cached = await kv.get(`mx:${domain}`);
      if (cached !== null) return cached === '1';
    } catch {
      /* cache miss — proceed to DNS */
    }
  }

  let hasMx = false;
  try {
    const resp = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`,
      {
        headers: { Accept: 'application/dns-json' },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (resp.ok) {
      const data = await resp.json();
      hasMx = Array.isArray(data.Answer) && data.Answer.length > 0;
    }
  } catch {
    // DNS timeout or error — don't guess, don't cache
    return false;
  }

  // Cache result
  if (kv) {
    const ttl = hasMx ? 604800 : 86400; // 7d valid, 1d invalid
    kv.put(`mx:${domain}`, hasMx ? '1' : '0', { expirationTtl: ttl }).catch(() => {});
  }

  return hasMx;
}
