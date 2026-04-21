/**
 * Content Analyzer — Crawls actual website pages to extract SEO elements
 *
 * Instead of generic "fix your titles" advice, this module fetches the real HTML
 * of each page and extracts: <title>, <meta description>, <h1>, <h2>s, schema markup,
 * word count, OG tags, canonical URL, internal/external link counts, image alt coverage.
 *
 * The extracted content enables the dashboard to give specific before/after recommendations
 * like: "Your title is 'SaaS Product Startups' → Change to 'How Top SaaS Startups Scale: 10 Case Studies [2025]'"
 */

import { TIMEOUTS } from '../config/ttl.mjs';

/**
 * Analyze a set of pages by fetching their HTML and extracting SEO elements.
 *
 * @param {string[]} urls - List of page URLs to analyze
 * @param {object} [options] - Configuration options
 * @param {number} [options.concurrency=3] - Max concurrent fetches
 * @param {number} [options.timeout] - Per-page fetch timeout (ms). Defaults to env.CONTENT_FETCH_TIMEOUT_MS or TIMEOUTS.CONTENT_FETCH (12s)
 * @param {string} [options.userAgent] - Custom user agent
 * @param {object} [options.env] - Worker environment for config lookup
 * @returns {Promise<ContentAudit>} Full audit result
 */
export async function analyzePages(urls, options = {}) {
  const {
    concurrency = 3,
    timeout = Number(options.env?.CONTENT_FETCH_TIMEOUT_MS) || TIMEOUTS.CONTENT_FETCH,
    userAgent = 'Mozilla/5.0 (compatible; VisibilityAnalytics/1.0)',
  } = options;

  const results = [];
  const errors = [];

  // Process in batches to respect concurrency limit
  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(
      batch.map((url) => analyzeSinglePage(url, { timeout, userAgent }))
    );

    for (let j = 0; j < batchResults.length; j++) {
      const result = batchResults[j];
      if (result.status === 'fulfilled') {
        results.push(result.value);
      } else {
        errors.push({
          url: batch[j],
          error: result.reason?.message || 'Unknown error',
        });
      }
    }
  }

  return {
    pages: results,
    errors,
    summary: buildAuditSummary(results),
    analyzedAt: new Date().toISOString(),
    totalPages: urls.length,
    successfulPages: results.length,
    failedPages: errors.length,
  };
}

/**
 * Analyze a single page — fetch HTML and extract all SEO-relevant elements.
 *
 * @param {string} url - The page URL to analyze
 * @param {object} options - Fetch options
 * @returns {Promise<PageAnalysis>}
 */
async function analyzeSinglePage(url, { timeout, userAgent }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
      redirect: 'follow',
    });

    clearTimeout(timer);

    if (!response.ok) {
      return {
        url,
        status: response.status,
        error: `HTTP ${response.status}`,
        elements: null,
        issues: [{ type: 'http_error', message: `Page returned HTTP ${response.status}` }],
      };
    }

    const html = await response.text();
    const finalUrl = response.url; // After redirects
    const xRobotsTag = response.headers.get('x-robots-tag') || null;
    const lastModifiedHeader = response.headers.get('last-modified') || null;

    const elements = extractSEOElements(html, url, xRobotsTag, lastModifiedHeader);
    const issues = detectSEOIssues(elements, url, finalUrl !== url ? finalUrl : undefined);
    const suggestions = generateSpecificSuggestions(elements, issues, url);

    return {
      url,
      finalUrl: finalUrl !== url ? finalUrl : undefined,
      status: response.status,
      elements,
      issues,
      suggestions,
      contentLength: html.length,
    };
  } catch (error) {
    clearTimeout(timer);
    throw error;
  }
}

/**
 * Compute Flesch-Kincaid readability score from plain text.
 * Score range: 0-100 (higher = easier to read).
 *   90-100 = very easy (5th grade)
 *   60-70  = standard (8th-9th grade)
 *   30-60  = difficult (college level)
 *   0-30   = very difficult (graduate level)
 *
 * @param {string} text - Plain text (HTML already stripped)
 * @returns {{ score: number, grade: string }}
 */
function computeReadabilityScore(text) {
  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0);
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const sentenceCount = Math.max(sentences.length, 1);
  const wordCount = Math.max(words.length, 1);

  // Count syllables using a simple heuristic
  let totalSyllables = 0;
  for (const word of words) {
    totalSyllables += countSyllables(word);
  }

  // Flesch Reading Ease formula
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        206.835 - 1.015 * (wordCount / sentenceCount) - 84.6 * (totalSyllables / wordCount)
      )
    )
  );

  let grade;
  if (score >= 90) {
    grade = 'very easy';
  } else if (score >= 80) {
    grade = 'easy';
  } else if (score >= 70) {
    grade = 'fairly easy';
  } else if (score >= 60) {
    grade = 'standard';
  } else if (score >= 50) {
    grade = 'fairly difficult';
  } else if (score >= 30) {
    grade = 'difficult';
  } else {
    grade = 'very difficult';
  }

  return { score, grade };
}

/**
 * Estimate syllable count for a single word.
 * Uses vowel-group counting with common English corrections.
 *
 * @param {string} word
 * @returns {number}
 */
function countSyllables(word) {
  word = word.toLowerCase().replace(/[^a-z]/g, '');
  if (word.length <= 2) {
    return 1;
  }

  // Remove trailing silent 'e'
  word = word.replace(/e$/, '');

  // Count vowel groups
  const vowelGroups = word.match(/[aeiouy]+/g);
  const count = vowelGroups ? vowelGroups.length : 1;

  return Math.max(count, 1);
}

/**
 * Extract SEO-relevant elements from raw HTML.
 * Uses string parsing (no DOM parser needed in Workers).
 *
 * @param {string} html - Raw HTML content
 * @param {string} url - Page URL (for resolving relative links)
 * @returns {SEOElements}
 */
function extractSEOElements(html, url, xRobotsTag = null, lastModifiedHeader = null) {
  const elements = {};

  // ── Title ─────────────────────────────────────────────────────────
  elements.title = extractTag(html, 'title');
  elements.titleLength = elements.title?.length || 0;

  // ── Meta Description ──────────────────────────────────────────────
  elements.metaDescription = extractMetaContent(html, 'description');
  elements.metaDescriptionLength = elements.metaDescription?.length || 0;

  // ── H1 Tags ───────────────────────────────────────────────────────
  elements.h1s = extractAllTags(html, 'h1');
  elements.h1Count = elements.h1s.length;

  // ── H2 Tags ───────────────────────────────────────────────────────
  elements.h2s = extractAllTags(html, 'h2');
  elements.h2Count = elements.h2s.length;

  // ── H3 Tags ───────────────────────────────────────────────────────
  elements.h3s = extractAllTags(html, 'h3');
  elements.h3Count = elements.h3s.length;

  // ── Canonical URL ─────────────────────────────────────────────────
  const canonicalMatch =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);
  elements.canonical = canonicalMatch ? canonicalMatch[1] : null;

  // ── Open Graph Tags ───────────────────────────────────────────────
  elements.ogTitle = extractMetaProperty(html, 'og:title');
  elements.ogDescription = extractMetaProperty(html, 'og:description');
  elements.ogImage = extractMetaProperty(html, 'og:image');
  elements.ogType = extractMetaProperty(html, 'og:type');

  // ── CMS / Generator Detection ────────────────────────────────────
  elements.metaGenerator = extractMetaContent(html, 'generator') || '';
  // Lightweight HTML signals for platform detection (wp-content, shopify, etc.)
  const rawSignals = [];
  if (/wp-content|wp-includes/i.test(html)) {
    rawSignals.push('wp-content');
  }
  if (/cdn\.shopify\.com|shopify-section/i.test(html)) {
    rawSignals.push('shopify');
  }
  if (/webflow|wf-page/i.test(html)) {
    rawSignals.push('webflow');
  }
  if (/wixstatic|wix\.com/i.test(html)) {
    rawSignals.push('wix');
  }
  if (/squarespace/i.test(html)) {
    rawSignals.push('squarespace');
  }
  if (/astro-/i.test(html)) {
    rawSignals.push('astro');
  }
  if (/__next|_next\/static/i.test(html)) {
    rawSignals.push('next');
  }
  if (/___gatsby/i.test(html)) {
    rawSignals.push('gatsby');
  }
  elements._rawHtmlSignals = rawSignals.join(' ');

  // ── Twitter Card ──────────────────────────────────────────────────
  elements.twitterCard =
    extractMetaContent(html, 'twitter:card') || extractMetaProperty(html, 'twitter:card');
  elements.twitterTitle =
    extractMetaContent(html, 'twitter:title') || extractMetaProperty(html, 'twitter:title');

  // ── Schema / JSON-LD ──────────────────────────────────────────────
  const schemaMatches = html.match(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  elements.schemas = [];
  if (schemaMatches) {
    for (const match of schemaMatches) {
      try {
        const jsonContent = match
          .replace(/<script[^>]*>/i, '')
          .replace(/<\/script>/i, '')
          .trim();
        const parsed = JSON.parse(jsonContent);
        const schemaEntry = {
          type: parsed['@type'] || (Array.isArray(parsed['@graph']) ? 'Graph' : 'Unknown'),
          summary: summarizeSchema(parsed),
        };
        if (parsed.name) schemaEntry.name = parsed.name;
        if (parsed.sameAs) {
          schemaEntry.sameAs = Array.isArray(parsed.sameAs) ? parsed.sameAs : [parsed.sameAs];
        }
        // Flatten @graph entries for entity signals
        if (Array.isArray(parsed['@graph'])) {
          const graphEntities = parsed['@graph']
            .filter((n) => n && typeof n === 'object' && n['@type'] && (n.name || n.sameAs))
            .map((n) => ({
              type: n['@type'],
              name: n.name || null,
              sameAs: n.sameAs
                ? Array.isArray(n.sameAs)
                  ? n.sameAs
                  : [n.sameAs]
                : null,
            }));
          if (graphEntities.length) schemaEntry.graphEntities = graphEntities;
        }
        elements.schemas.push(schemaEntry);
      } catch {
        elements.schemas.push({ type: 'Invalid JSON-LD', summary: 'Parse error' });
      }
    }
  }
  elements.hasSchema = elements.schemas.length > 0;

  // ── Word Count & Readability (main content only) ────────────────────────────
  let mainContentText = '';

  // Priority order: main, article, [role="main"], or largest content div
  const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const roleMainMatch = html.match(/<[^>]+role=["']main["'][^>]*>([\s\S]*?)<\/[^>]+>/i);

  if (mainMatch) {
    mainContentText = mainMatch[1];
  } else if (articleMatch) {
    mainContentText = articleMatch[1];
  } else if (roleMainMatch) {
    mainContentText = roleMainMatch[1];
  } else {
    // Fallback: find the largest text-containing div that's not navigation/header/footer
    const divMatches = html.match(/<div[^>]*>([\s\S]*?)<\/div>/gi) || [];
    let maxTextLength = 0;
    let bestContent = '';

    for (const divMatch of divMatches) {
      const divContent = divMatch.replace(/<div[^>]*>/i, '').replace(/<\/div>/i, '');
      // Skip if it contains navigation/header/footer indicators
      if (
        /<nav/i.test(divMatch) ||
        /<header/i.test(divMatch) ||
        /<footer/i.test(divMatch) ||
        /class=["'][^"']*nav[^"']*["']/i.test(divMatch) ||
        /class=["'][^"']*header[^"']*["']/i.test(divMatch) ||
        /class=["'][^"']*footer[^"']*["']/i.test(divMatch) ||
        /id=["'][^"']*nav[^"']*["']/i.test(divMatch)
      ) {
        continue;
      }

      // Extract text content (remove tags)
      const textContent = divContent
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (textContent.length > maxTextLength && textContent.split(/\s+/).length > 50) {
        maxTextLength = textContent.length;
        bestContent = textContent;
      }
    }

    mainContentText = bestContent || html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || '';
  }

  // Extract clean text from main content
  if (mainContentText) {
    const cleanText = mainContentText
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const wordCount = cleanText.split(/\s+/).filter((w) => w.length > 0).length;

    // Cap at 50,000 words - anything higher indicates selector is too broad
    elements.wordCount = Math.min(wordCount, 50000);
    elements.wordCountCapped = wordCount > 50000;

    elements.bodyTextPreview = cleanText.substring(0, 800);

    // Flesch-Kincaid readability (needs ≥30 words for meaningful score)
    if (elements.wordCount >= 30) {
      const readability = computeReadabilityScore(cleanText);
      elements.readabilityScore = readability.score;
      elements.readabilityGrade = readability.grade;
    } else {
      elements.readabilityScore = null;
      elements.readabilityGrade = null;
    }
  } else {
    elements.wordCount = 0;
    elements.wordCountCapped = false;
    elements.bodyTextPreview = '';
    elements.readabilityScore = null;
    elements.readabilityGrade = null;
  }

  // ── Images & Alt Text ─────────────────────────────────────────────
  const imgMatches = html.match(/<img[^>]+>/gi) || [];
  elements.totalImages = imgMatches.length;
  elements.imagesWithAlt = 0;
  elements.imagesWithoutAlt = 0;
  for (const img of imgMatches) {
    const altMatch = img.match(/alt=["']([^"']*)["']/i);
    if (altMatch && altMatch[1].trim().length > 0) {
      elements.imagesWithAlt++;
    } else {
      elements.imagesWithoutAlt++;
    }
  }

  // ── Image Detail Extraction (per-image alt + src for image SEO) ───
  elements.imageDetails = [];
  for (const img of imgMatches) {
    const altMatch2 = img.match(/alt=["']([^"']*)["']/i);
    const srcMatch = img.match(/src=["']([^"']+)["']/i);
    const alt = altMatch2?.[1]?.trim() || '';
    elements.imageDetails.push({
      src: srcMatch?.[1] || null,
      alt: alt || null,
      hasAlt: alt.length > 0,
    });
  }
  elements.altCoveragePct =
    elements.totalImages > 0 ? elements.imagesWithAlt / elements.totalImages : 1;

  // ── Internal / External Links ─────────────────────────────────────
  const linkMatches = html.match(/<a[^>]+href=["']([^"'#]+)["'][^>]*>/gi) || [];
  const urlObj = safeURL(url);
  const hostname = urlObj?.hostname || '';
  elements.internalLinks = 0;
  elements.externalLinks = 0;
  elements.internalLinkUrls = [];
  for (const link of linkMatches) {
    const hrefMatch = link.match(/href=["']([^"'#]+)["']/i);
    if (hrefMatch) {
      const href = hrefMatch[1];
      if (href.startsWith('/') || href.startsWith(url) || safeURL(href)?.hostname === hostname) {
        elements.internalLinks++;
        // Normalise to absolute URL for link graph construction
        const absUrl = href.startsWith('/') && hostname ? `https://${hostname}${href}` : href;
        elements.internalLinkUrls.push(absUrl);
      } else if (href.startsWith('http')) {
        elements.externalLinks++;
      }
    }
  }

  // ── Meta Robots ───────────────────────────────────────────────────
  elements.metaRobots = extractMetaContent(html, 'robots');

  // ── X-Robots-Tag (HTTP response header) ───────────────────────────
  // Covers noindex directives set at server level — invisible to meta-tag-only scanners.
  elements.xRobotsTag = xRobotsTag;

  // ── Author Signals (E-E-A-T) ──────────────────────────────────────
  // Check meta[name="author"]
  const metaAuthorMatch =
    html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']author["']/i);
  // Check itemprop="author"
  const itempropAuthorMatch =
    html.match(/itemprop=["']author["'][^>]*>\s*([^<]{1,80})</i) ||
    html.match(/<(?:span|a|div)[^>]+itemprop=["']author["'][^>]*>\s*([^<]{1,80})</i);
  // Check JSON-LD author field
  const jsonLdAuthorMatch =
    html.match(/"author"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]{1,100})"/i) ||
    html.match(/"author"\s*:\s*"([^"]{1,100})"/i);
  elements.authorName =
    (metaAuthorMatch?.[1] || itempropAuthorMatch?.[1] || jsonLdAuthorMatch?.[1] || null)
      ?.trim() || null;
  elements.hasAuthorMarkup = Boolean(elements.authorName);

  // ── Content Freshness Signals (E-E-A-T) ───────────────────────────
  const articleModifiedMatch =
    html.match(/<meta[^>]+property=["']article:modified_time["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:modified_time["']/i);
  const articlePublishedMatch =
    html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i);
  const jsonLdModifiedMatch = html.match(/"dateModified"\s*:\s*"([^"]{6,30})"/i);
  const jsonLdPublishedMatch = html.match(/"datePublished"\s*:\s*"([^"]{6,30})"/i);
  elements.dateModified = articleModifiedMatch?.[1] || jsonLdModifiedMatch?.[1] || null;
  elements.datePublished = articlePublishedMatch?.[1] || jsonLdPublishedMatch?.[1] || null;
  elements.hasDateMarkup = Boolean(elements.dateModified || elements.datePublished);

  // ── Last-Modified HTTP Header ─────────────────────────────────────
  elements.lastModifiedHeader = lastModifiedHeader;
  elements.lastModifiedBest =
    elements.dateModified || lastModifiedHeader || elements.datePublished || null;

  // ── Viewport Meta ─────────────────────────────────────────────────
  elements.hasViewport = Boolean(extractMetaContent(html, 'viewport'));

  // ── Language ──────────────────────────────────────────────────────
  const langMatch = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
  elements.language = langMatch ? langMatch[1] : null;

  // ── Hreflang Tags ─────────────────────────────────────────────────
  // Extract all <link rel="alternate" hreflang="..."> for locale validation.
  const hreflangMatches = html.matchAll(
    /<link[^>]+rel=["']alternate["'][^>]+hreflang=["']([^"']+)["'][^>]+href=["']([^"']+)["'][^>]*>/gi
  );
  const hreflangMatchesAlt = html.matchAll(
    /<link[^>]+hreflang=["']([^"']+)["'][^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["'][^>]*>/gi
  );
  // Also capture href-first ordering
  const hreflangHrefFirst = html.matchAll(
    /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']alternate["'][^>]+hreflang=["']([^"']+)["'][^>]*>/gi
  );
  const hreflangSet = new Map();
  for (const m of hreflangMatches) {
    hreflangSet.set(m[1], m[2]);
  }
  for (const m of hreflangMatchesAlt) {
    hreflangSet.set(m[1], m[2]);
  }
  for (const m of hreflangHrefFirst) {
    hreflangSet.set(m[2], m[1]);
  }
  elements.hreflang = Array.from(hreflangSet.entries()).map(([lang, href]) => ({ lang, href }));
  elements.hasHreflang = elements.hreflang.length > 0;
  elements.hasXDefault = elements.hreflang.some((h) => h.lang === 'x-default');

  // ── Google Site Verification ──────────────────────────────────────
  // Detect whether the Google Search Console ownership-verification meta tag is present.
  const gsvMatch =
    html.match(/<meta[^>]+name=["']google-site-verification["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']google-site-verification["']/i);
  elements.googleSiteVerification = gsvMatch ? gsvMatch[1] : null;
  elements.hasGoogleSiteVerification = Boolean(elements.googleSiteVerification);

  // ── Extraction Confidence (SSR/JS blind-spot guard) ──────────────
  const extractionQuality = assessExtractionConfidence(html, elements);
  elements.renderMode = 'raw-html';
  elements.extractionConfidence = extractionQuality.confidence;
  elements.extractionConfidenceScore = extractionQuality.score;
  elements.extractionSignals = extractionQuality.signals;

  return elements;
}

/**
 * Estimate how trustworthy extracted page signals are when parsing raw HTML.
 * This helps downstream detectors avoid false positives on JS-heavy pages.
 *
 * @param {string} html
 * @param {SEOElements} el
 * @returns {{ confidence: 'high'|'medium'|'low', score: number, signals: string[] }}
 */
function assessExtractionConfidence(html, el) {
  const signals = [];
  let score = 1;

  const wordCount = el.wordCount || 0;
  const previewLen = (el.bodyTextPreview || '').length;
  const internalLinks = typeof el.internalLinks === 'number' ? el.internalLinks : 0;
  const hasTitle = Boolean(el.title);
  const hasMetaDescription = Boolean(el.metaDescription);
  const headingCount = (el.h1Count || 0) + (el.h2Count || 0) + (el.h3Count || 0);

  const scriptCount = (html.match(/<script\b/gi) || []).length;
  const jsShellMarkers =
    /id=["']__next["']|id=["']app["']|data-reactroot|ng-app|enable javascript/i.test(html);

  if (wordCount === 0) {
    score -= 0.45;
    signals.push('no_extracted_words');
  } else if (wordCount < 80) {
    score -= 0.25;
    signals.push('very_low_word_count');
  }

  if (previewLen < 120) {
    score -= 0.2;
    signals.push('short_body_preview');
  }

  if (headingCount === 0 && internalLinks <= 1) {
    score -= 0.2;
    signals.push('missing_headings_and_links');
  }

  if (scriptCount >= 8 && jsShellMarkers && wordCount < 120) {
    score -= 0.25;
    signals.push('possible_js_shell_page');
  }

  if (hasTitle && hasMetaDescription && wordCount > 300 && internalLinks >= 3) {
    score += 0.1;
    signals.push('healthy_content_signals');
  }

  score = Math.max(0, Math.min(1, Number(score.toFixed(2))));

  const confidence = score < 0.45 ? 'low' : score < 0.75 ? 'medium' : 'high';

  return { confidence, score, signals };
}

/**
 * Detect specific SEO issues based on extracted elements.
 * Each issue includes a type, severity, and actionable message.
 *
 * @param {SEOElements} el - Extracted SEO elements
 * @param {string} url - Page URL (the URL that was requested / crawled)
 * @param {string} [finalUrl] - Final URL after any redirects (undefined when no redirect occurred)
 * @returns {SEOIssue[]}
 */
function detectSEOIssues(el, url, finalUrl) {
  const issues = [];

  // Data trust warning: this page may be JS shell / non-rendered HTML.
  if (el.extractionConfidence === 'low') {
    issues.push({
      type: 'low_extraction_confidence',
      severity: 'info',
      message:
        'Low extraction confidence. Page may rely on client-side rendering; content-depth and heading issues may be unreliable.',
    });
  }

  // Title issues
  if (!el.title) {
    issues.push({
      type: 'missing_title',
      severity: 'critical',
      message: 'Page has no <title> tag',
    });
  } else {
    if (el.titleLength < 30) {
      issues.push({
        type: 'short_title',
        severity: 'warning',
        message: `Title is too short (${el.titleLength} chars). Aim for 50-60 characters.`,
        current: el.title,
      });
    } else if (el.titleLength > 60) {
      issues.push({
        type: 'long_title',
        severity: 'warning',
        message: `Title is too long (${el.titleLength} chars). Google truncates after ~60 characters.`,
        current: el.title,
      });
    }
  }

  // Meta description issues
  if (!el.metaDescription) {
    issues.push({
      type: 'missing_meta_description',
      severity: 'critical',
      message: 'No meta description — Google will auto-generate one, often poorly',
    });
  } else {
    if (el.metaDescriptionLength < 120) {
      issues.push({
        type: 'short_meta_description',
        severity: 'warning',
        message: `Meta description is short (${el.metaDescriptionLength} chars). Use 150-160 chars.`,
        current: el.metaDescription,
      });
    } else if (el.metaDescriptionLength > 160) {
      issues.push({
        type: 'long_meta_description',
        severity: 'info',
        message: `Meta description is ${el.metaDescriptionLength} chars. May be truncated (ideal: 150-160).`,
        current: el.metaDescription,
      });
    }
  }

  // H1 issues
  if (el.h1Count === 0) {
    issues.push({
      type: 'missing_h1',
      severity: 'critical',
      message: 'No H1 heading — every page should have exactly one H1',
    });
  } else if (el.h1Count > 1) {
    issues.push({
      type: 'multiple_h1',
      severity: 'warning',
      message: `Found ${el.h1Count} H1 tags (${el.h1s.join(' | ')}). Use exactly one.`,
    });
  }

  // Content depth
  if (el.wordCount < 300) {
    issues.push({
      type: 'thin_content',
      severity: 'warning',
      message: `Only ${el.wordCount} words. Consider expanding to 800+ for informational content.`,
    });
  }

  // Schema / structured data
  if (!el.hasSchema) {
    issues.push({
      type: 'no_schema',
      severity: 'warning',
      message: 'No JSON-LD schema markup. Add Article, FAQ, or HowTo schema to earn rich snippets.',
    });
  }

  // Open Graph
  if (!el.ogTitle || !el.ogDescription || !el.ogImage) {
    const missing = [];
    if (!el.ogTitle) {
      missing.push('og:title');
    }
    if (!el.ogDescription) {
      missing.push('og:description');
    }
    if (!el.ogImage) {
      missing.push('og:image');
    }
    issues.push({
      type: 'incomplete_og',
      severity: 'info',
      message: `Missing Open Graph tags: ${missing.join(', ')}. Needed for social sharing.`,
    });
  }

  // Image alt text
  if (el.totalImages > 0 && el.imagesWithoutAlt > 0) {
    const pct = Math.round((el.imagesWithoutAlt / el.totalImages) * 100);
    issues.push({
      type: 'missing_alt_text',
      severity: 'warning',
      message: `${el.imagesWithoutAlt} of ${el.totalImages} images (${pct}%) missing alt text`,
    });
  }

  // Canonical
  if (!el.canonical) {
    issues.push({
      type: 'no_canonical',
      severity: 'info',
      message: 'No canonical tag. Add one to prevent duplicate content issues.',
    });
  }

  // Internal linking
  if (el.internalLinks < 3) {
    issues.push({
      type: 'low_internal_links',
      severity: 'warning',
      message: `Only ${el.internalLinks} internal links. Add more to improve crawlability and link equity flow.`,
    });
  }

  // Readability
  if (el.readabilityScore !== null && el.readabilityScore !== undefined) {
    if (el.readabilityScore < 30) {
      issues.push({
        type: 'poor_readability',
        severity: 'warning',
        message: `Readability score is ${el.readabilityScore}/100 (${el.readabilityGrade}). Aim for 60+ by using shorter sentences and simpler words.`,
      });
    } else if (el.readabilityScore < 50) {
      issues.push({
        type: 'low_readability',
        severity: 'info',
        message: `Readability score is ${el.readabilityScore}/100 (${el.readabilityGrade}). Consider simplifying for a broader audience.`,
      });
    }
  }

  // Canonical pointing to its own redirect source
  // Detected when: this page was reached via a redirect (finalUrl !== url)
  // AND the canonical in the HTML still points back to the pre-redirect URL.
  // This is an indexing killer — Google sees canonical → redirecting URL and
  // may refuse to index either version.
  if (finalUrl && el.canonical) {
    const normFinal = _normIssueUrl(finalUrl);
    const normOriginal = _normIssueUrl(url);
    const normCanonical = _normIssueUrl(el.canonical);
    if (normCanonical === normOriginal && normCanonical !== normFinal) {
      issues.push({
        type: 'canonical_points_to_redirect',
        severity: 'critical',
        message:
          `Canonical tag points to the redirect source (${url}) instead of the final URL (${finalUrl}). ` +
          `Google reads the canonical from the served page and sees a URL that permanently redirects, ` +
          `causing it to doubt which version to index and often suppressing both.`,
        current: el.canonical,
        suggested: finalUrl,
      });
    }
  }

  // Google Search Console verification tag
  // Only flag on root-like pages to avoid noise on every article.
  if (!el.hasGoogleSiteVerification) {
    const urlPath = (() => { try { return new URL(url).pathname; } catch { return url; } })();
    const isRootLike = urlPath === '/' || urlPath === '' || /^\/[a-z]{2}\/?$/.test(urlPath);
    if (isRootLike) {
      issues.push({
        type: 'missing_gsc_verification',
        severity: 'warning',
        message:
          'No Google Search Console verification meta tag found. Without GSC ownership verification, ' +
          'you cannot submit a sitemap, inspect URLs, or request indexing — all critical for new sites.',
      });
    }
  }

  // X-Robots-Tag HTTP header noindex/nofollow (server-level indexing directive)
  if (el.xRobotsTag) {
    const xrt = el.xRobotsTag.toLowerCase();
    if (xrt.includes('noindex')) {
      issues.push({
        type: 'x_robots_noindex',
        severity: 'critical',
        message:
          `HTTP header X-Robots-Tag: "${el.xRobotsTag}" is blocking this page from being indexed. ` +
          'This directive overrides any meta robots tag and is invisible to most SEO tools. ' +
          'Remove or change to "index" in your server/CDN configuration.',
        current: el.xRobotsTag,
      });
    } else if (xrt.includes('nofollow')) {
      issues.push({
        type: 'x_robots_nofollow',
        severity: 'warning',
        message:
          `HTTP header X-Robots-Tag: "${el.xRobotsTag}" is set to nofollow. ` +
          'This prevents Googlebot from following links on this page and stops link equity from flowing to linked pages.',
        current: el.xRobotsTag,
      });
    }
  }

  // Hreflang present but x-default is missing
  if (el.hasHreflang && !el.hasXDefault) {
    issues.push({
      type: 'hreflang_missing_x_default',
      severity: 'warning',
      message:
        'hreflang tags are present but x-default is missing. ' +
        'Add <link rel="alternate" hreflang="x-default" href="..."> to tell Google which version to show users whose locale has no match.',
    });
  }

  return issues;
}

/**
 * Normalise a URL to its pathname+search for canonical comparison.
 * Strips trailing slash inconsistency for comparison purposes.
 * @param {string} url
 * @returns {string}
 */
function _normIssueUrl(url) {
  try {
    const u = new URL(url);
    return (u.pathname.replace(/\/$/, '') || '/') + u.search;
  } catch {
    return url.replace(/\/$/, '');
  }
}

/**
 * Generate specific, actionable suggestions based on the page's actual content.
 * This is the key differentiator — instead of "write better titles", we say
 * "Your title is 'X', change it to 'Y' because Z".
 *
 * @param {SEOElements} el - Extracted elements
 * @param {SEOIssue[]} issues - Detected issues
 * @param {string} url - Page URL
 * @returns {Suggestion[]}
 */
function generateSpecificSuggestions(el, issues, url) {
  const suggestions = [];
  const path = safeURL(url)?.pathname || url;
  const slug = path.replace(/^\//, '').replace(/\/$/, '');

  // ── Title Suggestions ─────────────────────────────────────────────
  if (el.title) {
    const titleIssues = issues.filter((i) => i.type.includes('title'));

    // Generate an improved title suggestion based on the actual title
    const improvedTitle = suggestBetterTitle(el.title, el.h1s[0], slug, el.wordCount);
    if (improvedTitle && improvedTitle !== el.title) {
      suggestions.push({
        type: 'title_rewrite',
        priority: 'high',
        current: el.title,
        suggested: improvedTitle,
        reason: buildTitleReason(el.title, improvedTitle),
        element: '<title>',
      });
    }
  }

  // ── Meta Description Suggestions ──────────────────────────────────
  if (!el.metaDescription) {
    const suggestedDesc = generateMetaDescription(el.title, el.h1s[0], el.bodyTextPreview, slug);
    if (suggestedDesc) {
      suggestions.push({
        type: 'add_meta_description',
        priority: 'critical',
        current: null,
        suggested: suggestedDesc,
        reason:
          'No meta description exists. Google is auto-generating your snippet, which is likely not compelling.',
        element: '<meta name="description">',
      });
    }
  } else if (el.metaDescriptionLength < 120 || el.metaDescriptionLength > 160) {
    const suggestedDesc = improvMetaDescription(el.metaDescription, el.title, el.bodyTextPreview);
    if (suggestedDesc) {
      suggestions.push({
        type: 'improve_meta_description',
        priority: 'medium',
        current: el.metaDescription,
        suggested: suggestedDesc,
        reason:
          el.metaDescriptionLength < 120
            ? `Your description is ${el.metaDescriptionLength} chars — you're leaving space unused. Aim for 150-160 chars.`
            : `Your description is ${el.metaDescriptionLength} chars — may be truncated in search results. Aim for 150-160 chars.`,
        element: '<meta name="description">',
      });
    }
  }

  // ── H1 Suggestions ────────────────────────────────────────────────
  if (el.h1Count === 0 && el.title) {
    suggestions.push({
      type: 'add_h1',
      priority: 'high',
      current: null,
      suggested: el.title, // Default: use the title as H1 starting point
      reason: 'Every page needs an H1. It tells both users and Google what the page is about.',
      element: '<h1>',
    });
  }

  // ── Schema Suggestions ────────────────────────────────────────────
  if (!el.hasSchema) {
    const schemaType = inferSchemaType(el, slug);
    suggestions.push({
      type: 'add_schema',
      priority: 'medium',
      current: null,
      suggested: `Add ${schemaType} schema markup`,
      reason: `Schema markup helps you earn rich snippets (FAQ dropdowns, star ratings, etc.) which dramatically increase CTR.`,
      schemaType,
      element: '<script type="application/ld+json">',
    });
  }

  // ── Content Depth ─────────────────────────────────────────────────
  if (el.wordCount < 300) {
    suggestions.push({
      type: 'expand_content',
      priority: 'medium',
      current: `${el.wordCount} words`,
      suggested: 'Expand to 800-1500 words',
      reason: `Thin content (${el.wordCount} words) rarely ranks well. Add sections answering related questions, examples, or case studies.`,
      element: 'Content body',
    });
  }

  // ── Heading Structure ─────────────────────────────────────────────
  if (el.h2Count === 0 && el.wordCount > 200) {
    suggestions.push({
      type: 'add_h2_structure',
      priority: 'low',
      current: 'No H2 subheadings',
      suggested: 'Add 3-5 H2 subheadings to break up content',
      reason:
        'Subheadings improve readability and help Google understand your content structure. They also help win featured snippets.',
      element: '<h2>',
    });
  }

  return suggestions;
}

// ── Title Improvement Logic ─────────────────────────────────────────────

/**
 * Suggest a better title based on the current one.
 * Applies specific patterns known to improve CTR.
 */
function suggestBetterTitle(currentTitle, h1, slug, wordCount) {
  if (!currentTitle) {
    return null;
  }

  let improved = currentTitle;
  const original = currentTitle;

  // If title is just the brand name or too generic
  if (currentTitle.length < 25) {
    // Try to build from H1 or slug
    if (h1 && h1.length > currentTitle.length) {
      improved = h1;
    } else if (slug) {
      const fromSlug = slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      if (fromSlug.length > currentTitle.length) {
        improved = fromSlug;
      }
    }
  }

  // Add year if not present and content seems informational
  const currentYear = new Date().getFullYear();
  if (!improved.match(/20\d{2}/) && wordCount > 300) {
    improved = improved.replace(/\s*[|–-]\s*[^|–-]*$/, '').trim();
    improved = `${improved} [${currentYear}]`;
  }

  // Add numbers/power words if title is plain
  if (!improved.match(/\d/) && !improved.match(/\[/) && improved.length < 50) {
    // Try to make it more specific
    const lowerTitle = improved.toLowerCase();
    if (
      lowerTitle.includes('guide') &&
      !lowerTitle.includes('complete') &&
      !lowerTitle.includes('ultimate')
    ) {
      improved = improved.replace(/guide/i, 'Complete Guide');
    }
    if (lowerTitle.includes('how to') && !lowerTitle.includes('step')) {
      improved = improved + ' (Step-by-Step)';
    }
  }

  // Ensure reasonable length
  if (improved.length > 60) {
    improved = improved.substring(0, 57) + '...';
  }

  // Only return if we actually changed something meaningful
  if (improved === original || improved.length < 20) {
    return null;
  }
  return improved;
}

function buildTitleReason(current, suggested) {
  const reasons = [];
  if (current.length < 30) {
    reasons.push('too short to be compelling');
  }
  if (!current.match(/\d/)) {
    reasons.push('no numbers (numbers increase CTR by 36%)');
  }
  if (!current.match(/20\d{2}/)) {
    reasons.push('no year (freshness signals matter)');
  }
  if (current.length > 60) {
    reasons.push('too long — Google will truncate it');
  }
  return `Your current title: "${current}" — ${reasons.join(', ')}.`;
}

// ── Meta Description Logic ──────────────────────────────────────────────

/**
 * Generate a meta description from available page content.
 */
function generateMetaDescription(title, h1, bodyPreview, slug) {
  if (!bodyPreview && !title) {
    return null;
  }

  // Use body preview as starting material
  let base = bodyPreview || title || '';
  base = base.substring(0, 140).trim();

  // Clean up and add CTA
  if (base.length > 0) {
    // Trim to last complete sentence
    const lastPeriod = base.lastIndexOf('.');
    if (lastPeriod > 60) {
      base = base.substring(0, lastPeriod + 1);
    }

    // Add CTA if short enough
    if (base.length < 130) {
      base += ' Learn more →';
    }

    return base;
  }

  return null;
}

/**
 * Improve an existing meta description.
 */
function improvMetaDescription(current, title, bodyPreview) {
  if (!current) {
    return null;
  }

  let improved = current;

  // If too short, try to expand
  if (improved.length < 120) {
    // Add relevant context from body
    if (bodyPreview) {
      const extra = bodyPreview.substring(0, 160 - improved.length - 2).trim();
      const lastSpace = extra.lastIndexOf(' ');
      if (lastSpace > 10) {
        improved = improved.replace(/\.?\s*$/, '. ') + extra.substring(0, lastSpace) + '.';
      }
    }
  }

  // If too long, trim smartly
  if (improved.length > 160) {
    const trimmed = improved.substring(0, 157);
    const lastSpace = trimmed.lastIndexOf(' ');
    improved = trimmed.substring(0, lastSpace) + '...';
  }

  return improved !== current ? improved : null;
}

// ── Schema Type Inference ───────────────────────────────────────────────

function inferSchemaType(el, slug) {
  const lowerSlug = slug.toLowerCase();
  const lowerTitle = (el.title || '').toLowerCase();
  const combined = lowerSlug + ' ' + lowerTitle;

  if (
    combined.includes('how-to') ||
    combined.includes('how to') ||
    combined.includes('tutorial') ||
    combined.includes('step')
  ) {
    return 'HowTo';
  }
  if (combined.includes('faq') || combined.includes('question')) {
    return 'FAQ';
  }
  if (combined.includes('review') || combined.includes('comparison') || combined.includes('vs')) {
    return 'Review';
  }
  if (combined.includes('product') || combined.includes('pricing')) {
    return 'Product';
  }
  return 'Article';
}

// ── Audit Summary ───────────────────────────────────────────────────────

/**
 * Build a high-level summary of the content audit.
 */
function buildAuditSummary(pages) {
  const summary = {
    totalIssues: 0,
    criticalIssues: 0,
    warningIssues: 0,
    infoIssues: 0,
    pagesWithMissingTitle: 0,
    pagesWithMissingDescription: 0,
    pagesWithMissingH1: 0,
    pagesWithNoSchema: 0,
    pagesWithThinContent: 0,
    lowConfidencePages: 0,
    avgWordCount: 0,
    avgExtractionConfidenceScore: 0,
    avgTitleLength: 0,
    totalSuggestions: 0,
    topPriorityFixes: [],
  };

  let totalWords = 0;
  let totalConfidence = 0;
  let confidenceCount = 0;
  let totalTitleLen = 0;
  let titleCount = 0;

  for (const page of pages) {
    if (!page.elements) {
      continue;
    }

    const el = page.elements;
    const issues = page.issues || [];

    summary.totalIssues += issues.length;
    summary.criticalIssues += issues.filter((i) => i.severity === 'critical').length;
    summary.warningIssues += issues.filter((i) => i.severity === 'warning').length;
    summary.infoIssues += issues.filter((i) => i.severity === 'info').length;

    if (!el.title) {
      summary.pagesWithMissingTitle++;
    }
    if (!el.metaDescription) {
      summary.pagesWithMissingDescription++;
    }
    if (el.h1Count === 0) {
      summary.pagesWithMissingH1++;
    }
    if (!el.hasSchema) {
      summary.pagesWithNoSchema++;
    }
    if (el.wordCount < 300) {
      summary.pagesWithThinContent++;
    }
    if (el.extractionConfidence === 'low') {
      summary.lowConfidencePages++;
    }

    if (typeof el.extractionConfidenceScore === 'number') {
      totalConfidence += el.extractionConfidenceScore;
      confidenceCount++;
    }

    totalWords += el.wordCount || 0;
    if (el.title) {
      totalTitleLen += el.titleLength;
      titleCount++;
    }

    summary.totalSuggestions += (page.suggestions || []).length;
  }

  summary.avgWordCount = pages.length > 0 ? Math.round(totalWords / pages.length) : 0;
  summary.avgExtractionConfidenceScore =
    confidenceCount > 0 ? Number((totalConfidence / confidenceCount).toFixed(2)) : 0;
  summary.avgTitleLength = titleCount > 0 ? Math.round(totalTitleLen / titleCount) : 0;

  // Collect top priority suggestions across all pages
  const allSuggestions = pages
    .flatMap((p) => (p.suggestions || []).map((s) => ({ ...s, pageUrl: p.url })))
    .sort((a, b) => {
      const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
      return (priorityOrder[a.priority] ?? 3) - (priorityOrder[b.priority] ?? 3);
    });

  summary.topPriorityFixes = allSuggestions.slice(0, 10);

  return summary;
}

// ── HTML Parsing Helpers (string-based, no DOM) ─────────────────────────

function extractTag(html, tagName) {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = html.match(regex);
  return match ? cleanText(match[1]) : null;
}

function extractAllTags(html, tagName) {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const matches = [];
  let m;
  while ((m = regex.exec(html)) !== null) {
    const text = cleanText(m[1]);
    if (text) {
      matches.push(text);
    }
  }
  return matches;
}

function extractMetaContent(html, name) {
  const regex = new RegExp(
    `<meta[^>]+name=["']${escapeRegex(name)}["'][^>]+content=["']([^"']*)["']`,
    'i'
  );
  const match = html.match(regex);
  if (match) {
    return match[1];
  }

  // Try reverse attribute order
  const regex2 = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+name=["']${escapeRegex(name)}["']`,
    'i'
  );
  const match2 = html.match(regex2);
  return match2 ? match2[1] : null;
}

function extractMetaProperty(html, property) {
  const regex = new RegExp(
    `<meta[^>]+property=["']${escapeRegex(property)}["'][^>]+content=["']([^"']*)["']`,
    'i'
  );
  const match = html.match(regex);
  if (match) {
    return match[1];
  }

  const regex2 = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${escapeRegex(property)}["']`,
    'i'
  );
  const match2 = html.match(regex2);
  return match2 ? match2[1] : null;
}

function cleanText(str) {
  return str
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeURL(str) {
  try {
    return new URL(str);
  } catch {
    return null;
  }
}

function summarizeSchema(parsed) {
  if (Array.isArray(parsed['@graph'])) {
    return parsed['@graph'].map((item) => item['@type'] || 'Unknown').join(', ');
  }
  const type = parsed['@type'] || 'Unknown';
  const name = parsed.name || parsed.headline || '';
  return name ? `${type}: ${name.substring(0, 60)}` : type;
}

// ── Integration: Merge content audit with GSC performance data ──────────

/**
 * Merge content audit with GSC performance data to produce
 * the highest-impact, most specific recommendations.
 *
 * @param {ContentAudit} contentAudit - From analyzePages()
 * @param {object} gscData - Keyword/page performance data from consolidatedData
 * @returns {MergedInsight[]} Sorted by potential impact
 */
export function mergeContentWithPerformance(contentAudit, gscData) {
  if (!contentAudit?.pages?.length) {
    return [];
  }

  const pagePerformance = {};

  // Build performance map from GSC data
  // Check all possible paths: gsc.queries (consolidatedData), gscData.queries, or direct
  const queries = gscData?.gsc?.queries || gscData?.gscData?.queries || gscData?.queries || [];
  const pages = gscData?.gsc?.pages || gscData?.gscData?.pages || gscData?.pages || [];

  for (const page of pages) {
    const url = page.page || page.url;
    if (url) {
      pagePerformance[url] = {
        clicks: page.clicks || 0,
        impressions: page.impressions || 0,
        ctr: page.ctr || 0,
        position: page.position || 0,
      };
    }
  }

  // Build keyword map per page URL
  const pageKeywords = {};
  for (const q of queries) {
    const queryPages = q.pages || [q.page].filter(Boolean);
    for (const pageUrl of queryPages) {
      if (!pageKeywords[pageUrl]) {
        pageKeywords[pageUrl] = [];
      }
      pageKeywords[pageUrl].push({
        query: q.query || q.keyword,
        impressions: q.impressions || 0,
        clicks: q.clicks || 0,
        position: q.position || 0,
        ctr: q.ctr || 0,
      });
    }
  }

  const mergedInsights = [];

  for (const page of contentAudit.pages) {
    if (!page.elements) {
      continue;
    }

    const perf = findMatchingPerformance(page.url, pagePerformance);
    const keywords = findMatchingKeywords(page.url, pageKeywords);

    if (!perf && keywords.length === 0) {
      continue;
    } // No GSC data for this page

    const insight = {
      url: page.url,
      path: safeURL(page.url)?.pathname || page.url,
      performance: perf || { clicks: 0, impressions: 0, ctr: 0, position: 0 },
      keywords: keywords.sort((a, b) => b.impressions - a.impressions).slice(0, 10),
      elements: page.elements,
      issues: page.issues || [],
      suggestions: page.suggestions || [],
      impactScore: 0,
      specificActions: [],
    };

    // Calculate impact score (higher = more impactful to fix)
    const impressions = insight.performance.impressions || 0;
    const clicks = insight.performance.clicks || 0;
    const position = insight.performance.position || 0;
    const criticalIssues = insight.issues.filter((i) => i.severity === 'critical').length;

    // Impact formula: pages with lots of impressions but no clicks + critical issues = highest impact
    insight.impactScore =
      impressions * 2 +
      criticalIssues * 50 +
      (position <= 10 ? 100 : 0) +
      (clicks === 0 && impressions > 5 ? 200 : 0);

    // Generate hyper-specific actions
    insight.specificActions = generateHyperSpecificActions(insight);

    mergedInsights.push(insight);
  }

  return mergedInsights.sort((a, b) => b.impactScore - a.impactScore);
}

/**
 * Generate actions that reference exact current content and suggest exact replacements.
 */
function generateHyperSpecificActions(insight) {
  const actions = [];
  const el = insight.elements;
  const perf = insight.performance;
  const topKeyword = insight.keywords[0];

  // Action: Title rewrite incorporating top keyword
  if (el.title && topKeyword) {
    const titleLower = el.title.toLowerCase();
    const keywordLower = topKeyword.query.toLowerCase();

    if (!titleLower.includes(keywordLower)) {
      const suggestedTitle = incorporateKeyword(el.title, topKeyword.query);
      actions.push({
        type: 'rewrite_title',
        priority: perf.impressions > 0 && perf.clicks === 0 ? 'critical' : 'high',
        before: el.title,
        after: suggestedTitle,
        why: `Your top keyword "${topKeyword.query}" (${topKeyword.impressions} impressions) is NOT in your title. Adding it can immediately improve relevance and CTR.`,
        estimatedImpact: `+${Math.max(1, Math.round(topKeyword.impressions * 0.03))} clicks/month`,
      });
    }
  }

  // Action: Missing meta description with keyword
  if (!el.metaDescription && topKeyword) {
    const suggestedDesc =
      `Learn about ${topKeyword.query}. ${el.bodyTextPreview?.substring(0, 100) || ''} Get actionable insights →`.substring(
        0,
        155
      );
    actions.push({
      type: 'add_meta_description',
      priority: 'critical',
      before: '(no meta description)',
      after: suggestedDesc,
      why: 'Google is auto-generating your search snippet. A custom meta description with your target keyword will be far more compelling.',
      estimatedImpact: `+${Math.max(1, Math.round(perf.impressions * 0.02))} clicks/month`,
    });
  }

  // Action: Meta description doesn't include top keyword
  if (el.metaDescription && topKeyword) {
    const descLower = el.metaDescription.toLowerCase();
    const keywordLower = topKeyword.query.toLowerCase();

    if (!descLower.includes(keywordLower)) {
      const improved = incorporateKeywordInDescription(el.metaDescription, topKeyword.query);
      actions.push({
        type: 'improve_meta_description',
        priority: 'high',
        before: el.metaDescription,
        after: improved,
        why: `Your meta description doesn't mention "${topKeyword.query}" — the keyword driving ${topKeyword.impressions} impressions.`,
        estimatedImpact: 'Higher CTR through keyword bolding in search results',
      });
    }
  }

  // Action: No schema markup
  if (!el.hasSchema && perf.impressions > 5) {
    const schemaType = inferSchemaType(el, insight.path);
    actions.push({
      type: 'add_schema',
      priority: 'medium',
      before: '(no structured data)',
      after: `Add ${schemaType} schema`,
      why: `Pages with rich snippets get 20-30% higher CTR. With ${perf.impressions} impressions, schema could generate ${Math.max(1, Math.round(perf.impressions * 0.05))} additional clicks.`,
      estimatedImpact: `+${Math.max(1, Math.round(perf.impressions * 0.05))} clicks/month`,
      expectedSchemaTypes: [schemaType, 'BreadcrumbList'],
    });
  }

  // Action: H1 optimization
  if (el.h1s[0] && topKeyword) {
    const h1Lower = el.h1s[0].toLowerCase();
    const keywordLower = topKeyword.query.toLowerCase();

    if (!h1Lower.includes(keywordLower) && el.h1s[0] !== el.title) {
      actions.push({
        type: 'optimize_h1',
        priority: 'medium',
        before: el.h1s[0],
        after: incorporateKeyword(el.h1s[0], topKeyword.query),
        why: `Your H1 "${el.h1s[0]}" doesn't include your main keyword "${topKeyword.query}".`,
        estimatedImpact: 'Improved topical relevance',
      });
    }
  }

  // Action: Missing H1
  if (el.h1Count === 0) {
    actions.push({
      type: 'add_h1',
      priority: 'high',
      before: '(no H1 heading)',
      after: topKeyword
        ? incorporateKeyword(el.title || 'Page Heading', topKeyword.query)
        : el.title || 'Add a descriptive H1',
      why: 'Every page must have exactly one H1 heading. It signals the primary topic to both users and search engines.',
      estimatedImpact: 'Improved crawlability and topical clarity',
    });
  }

  // Action: Heading structure (no H2s on long content)
  if (el.h2Count === 0 && el.wordCount > 200) {
    actions.push({
      type: 'add_heading_structure',
      priority: 'medium',
      before: `${el.wordCount} words with no H2 subheadings`,
      after: 'Add 3-5 H2 subheadings to break up content into scannable sections',
      why: 'Content without subheadings is harder to scan, less likely to rank for long-tail queries, and less likely to win featured snippets.',
      estimatedImpact: 'Better featured snippet eligibility + user engagement',
    });
  }

  // Action: Image alt text
  if (el.totalImages > 0 && el.imagesWithoutAlt > 0) {
    const pct = Math.round((el.imagesWithoutAlt / el.totalImages) * 100);
    actions.push({
      type: 'fix_image_alt_text',
      priority: el.imagesWithoutAlt >= 3 ? 'high' : 'medium',
      before: `${el.imagesWithoutAlt} of ${el.totalImages} images (${pct}%) missing alt text`,
      after: `Add descriptive alt text to all ${el.imagesWithoutAlt} images${topKeyword ? ` — include "${topKeyword.query}" in the most relevant image` : ''}`,
      why: 'Missing alt text hurts accessibility, image search visibility, and overall SEO. Google Images is a significant traffic source.',
      estimatedImpact: `Image search visibility for ${el.imagesWithoutAlt} images`,
    });
  }

  // Action: No images at all
  if (el.totalImages === 0 && el.wordCount > 200) {
    actions.push({
      type: 'add_images',
      priority: 'medium',
      before: 'No images on page',
      after:
        'Add 2-4 relevant images with descriptive alt text, captions, and compressed file sizes',
      why: 'Pages with images get more engagement, longer dwell time, and can rank in Google Image Search. Visual content also improves social sharing.',
      estimatedImpact: 'Increased engagement + image search traffic',
    });
  }

  // Action: Thin content
  if (el.wordCount < 300 && el.wordCount > 0) {
    actions.push({
      type: 'expand_thin_content',
      priority: 'high',
      before: `Only ${el.wordCount} words`,
      after:
        'Expand to 800-1500 words with FAQs, examples, case studies, or step-by-step instructions',
      why: `Pages with ${el.wordCount} words rarely rank competitively. Thin content signals low value to Google. Add depth with FAQ sections, examples, data, or expert quotes.`,
      estimatedImpact: 'Significantly improved ranking potential',
    });
  }

  // Action: Low internal links
  if (el.internalLinks < 3) {
    actions.push({
      type: 'improve_internal_linking',
      priority: 'medium',
      before: `Only ${el.internalLinks} internal link${el.internalLinks !== 1 ? 's' : ''}`,
      after: 'Add 5-10 contextual internal links to related pages/articles',
      why: 'Internal links help Google discover and understand your site structure, pass link equity between pages, and keep users engaged longer.',
      estimatedImpact: 'Better crawlability + improved link equity distribution',
    });
  }

  // Action: Missing Open Graph tags
  if (!el.ogTitle || !el.ogDescription || !el.ogImage) {
    const missing = [];
    if (!el.ogTitle) {
      missing.push('og:title');
    }
    if (!el.ogDescription) {
      missing.push('og:description');
    }
    if (!el.ogImage) {
      missing.push('og:image');
    }
    actions.push({
      type: 'add_open_graph',
      priority: 'medium',
      before: `Missing: ${missing.join(', ')}`,
      after: `Add ${missing.join(', ')} meta tags for rich social sharing previews`,
      why: 'Without Open Graph tags, social platforms (Facebook, LinkedIn, Twitter) show ugly or missing previews when your page is shared, reducing click-throughs from social traffic.',
      estimatedImpact: 'Better social sharing appearance → more referral traffic',
    });
  }

  // Action: Missing canonical tag
  if (!el.canonical) {
    actions.push({
      type: 'add_canonical',
      priority: 'low',
      before: 'No canonical tag',
      after: `<link rel="canonical" href="${insight.url}" />`,
      why: 'Without a canonical tag, Google may see duplicate versions of your page (www vs non-www, trailing slash variants) and split your ranking signals.',
      estimatedImpact: 'Consolidated ranking signals + prevented duplicate content',
    });
  }

  // Action: No external links (low authority signal)
  if (el.externalLinks === 0 && el.wordCount > 300) {
    actions.push({
      type: 'add_external_links',
      priority: 'low',
      before: 'No outbound links to external resources',
      after: 'Add 2-3 links to authoritative external sources (studies, statistics, official docs)',
      why: "Pages that link to authoritative sources signal topical expertise. Google's algorithms reward pages that cite credible references.",
      estimatedImpact: 'Improved topical authority signals',
    });
  }

  // Action: Missing viewport (not mobile-friendly)
  if (!el.hasViewport) {
    actions.push({
      type: 'add_viewport',
      priority: 'critical',
      before: 'No viewport meta tag',
      after: '<meta name="viewport" content="width=device-width, initial-scale=1">',
      why: 'Without a viewport tag, your page is not mobile-friendly. Google uses mobile-first indexing — this directly hurts your rankings on all devices.',
      estimatedImpact: 'Critical for mobile-first indexing compliance',
    });
  }

  // Action: Schema — suggest specific rich snippet opportunities
  if (!el.hasSchema && perf.impressions > 0) {
    const schemaType = inferSchemaType(el, insight.path);
    const schemaOpps = [];
    if (el.h2Count >= 3) {
      schemaOpps.push('FAQ schema (your H2s could become FAQ items → dropdown rich snippets)');
    }
    if (el.wordCount > 500) {
      schemaOpps.push('Article/BlogPosting schema (enables author + date in search results)');
    }
    if (schemaType === 'HowTo') {
      schemaOpps.push('HowTo schema (step-by-step display in search results)');
    }
    if (schemaType === 'Review') {
      schemaOpps.push('Review schema (star ratings in search results)');
    }
    if (schemaType === 'Product') {
      schemaOpps.push('Product schema (price, availability, ratings in search)');
    }

    if (schemaOpps.length > 0) {
      actions.push({
        type: 'add_rich_snippet_schema',
        priority: 'high',
        before: 'No structured data markup',
        after: schemaOpps.join('; '),
        why: `Rich snippets occupy 2-3x more visual space in search results, increasing CTR by 20-30%. With ${perf.impressions} impressions, this could mean ${Math.max(1, Math.round(perf.impressions * 0.05))}+ additional clicks/month.`,
        estimatedImpact: `+${Math.max(1, Math.round(perf.impressions * 0.05))} clicks/month from rich snippets`,
        expectedSchemaTypes: [schemaType, 'BreadcrumbList'],
      });
    }
  }

  // Action: No CTA (call-to-action) detected
  if (el.wordCount > 200) {
    const bodyLower = (el.bodyTextPreview || '').toLowerCase();
    const hasCTA =
      /sign up|subscribe|get started|learn more|contact us|try free|download|buy now|book a|schedule|request a/i.test(
        bodyLower
      );
    if (!hasCTA) {
      actions.push({
        type: 'add_call_to_action',
        priority: 'medium',
        before: 'No clear call-to-action detected',
        after:
          'Add a compelling CTA above the fold and at the end of content (e.g., "Get Started Free", "Download the Guide", "Book a Demo")',
        why: 'Pages without a clear CTA have higher bounce rates and lower conversion rates. Even informational pages should guide the user to a next step.',
        estimatedImpact: 'Improved conversion rate + reduced bounce rate',
      });
    }
  }

  return actions;
}

// ── Keyword Integration Helpers ─────────────────────────────────────────

function incorporateKeyword(text, keyword) {
  // Strategy: if keyword is already partially present, enhance; otherwise prepend
  const words = keyword.toLowerCase().split(/\s+/);
  const textLower = text.toLowerCase();

  // Check if most words are present
  const presentWords = words.filter((w) => textLower.includes(w));
  if (presentWords.length >= words.length * 0.5) {
    // Keyword is partially present — just add year
    const year = new Date().getFullYear();
    const cleaned = text.replace(/\s*[|–-]\s*[^|–-]*$/, '').trim();
    return `${cleaned} [${year}]`;
  }

  // Keyword is not present — restructure title
  const keywordTitle = keyword.replace(/\b\w/g, (c) => c.toUpperCase());
  const year = new Date().getFullYear();
  const result = `${keywordTitle}: ${text.replace(/\s*[|–-]\s*[^|–-]*$/, '').trim()} [${year}]`;

  return result.length > 60 ? result.substring(0, 57) + '...' : result;
}

function incorporateKeywordInDescription(description, keyword) {
  // Try to naturally incorporate the keyword at the beginning
  const keywordCapitalized = keyword.replace(/\b\w/g, (c) => c.toUpperCase());
  let improved = `${keywordCapitalized} — ${description}`;

  if (improved.length > 160) {
    improved = improved.substring(0, 157) + '...';
  }

  return improved;
}

function findMatchingPerformance(crawledUrl, performanceMap) {
  // Direct match
  if (performanceMap[crawledUrl]) {
    return performanceMap[crawledUrl];
  }

  // Try with/without trailing slash
  const withSlash = crawledUrl.endsWith('/') ? crawledUrl : crawledUrl + '/';
  const withoutSlash = crawledUrl.endsWith('/') ? crawledUrl.slice(0, -1) : crawledUrl;

  if (performanceMap[withSlash]) {
    return performanceMap[withSlash];
  }
  if (performanceMap[withoutSlash]) {
    return performanceMap[withoutSlash];
  }

  // Try matching by path
  const crawledPath = safeURL(crawledUrl)?.pathname;
  if (crawledPath) {
    for (const [url, perf] of Object.entries(performanceMap)) {
      const urlPath = safeURL(url)?.pathname;
      if (urlPath === crawledPath) {
        return perf;
      }
    }
  }

  return null;
}

function findMatchingKeywords(crawledUrl, pageKeywords) {
  const crawledPath = safeURL(crawledUrl)?.pathname;

  for (const [url, keywords] of Object.entries(pageKeywords)) {
    if (url === crawledUrl) {
      return keywords;
    }
    const urlPath = safeURL(url)?.pathname;
    if (crawledPath && urlPath === crawledPath) {
      return keywords;
    }
  }

  return [];
}
