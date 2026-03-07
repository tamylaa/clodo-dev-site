/**
 * Pattern Detection — clusters recurring SEO issues across a store's products/pages.
 *
 * Analyses the Shopify product/page data to find common patterns:
 *   - "85% of products are missing alt text on images"
 *   - "62% of products have titles shorter than 30 characters"
 *   - "90% of pages are missing meta descriptions"
 *   - "78% of products lack structured body content"
 *
 * Each pattern includes:
 *   - id:          stable identifier (e.g. 'missing-alt-text')
 *   - title:       human-readable pattern name
 *   - description: detail about the issue and its SEO impact
 *   - severity:    'critical' | 'warning' | 'info'
 *   - percentage:  how many items are affected (0–100)
 *   - affected:    count of affected items
 *   - total:       total items checked
 *   - category:    'content' | 'technical' | 'meta' | 'media'
 *   - examples:    up to 5 example product/page titles
 *   - recommendation: actionable fix suggestion
 */

/**
 * Minimum percentage of items that must match for a pattern to fire.
 * Patterns below this threshold are noise.
 */
const MIN_PATTERN_THRESHOLD = 20;

/**
 * Maximum number of examples to include per pattern.
 */
const MAX_EXAMPLES = 5;

/**
 * Run pattern detection across products and pages.
 *
 * @param {object} shopifyData - Parsed shopify-data KV object
 *   { products: [], pages: [], collections: [] }
 * @returns {Array<object>} Detected patterns sorted by severity then percentage
 */
export function detectPatterns(shopifyData) {
  if (!shopifyData) return [];

  const products = shopifyData.products || [];
  const pages = shopifyData.pages || [];
  const allItems = [
    ...products.map(p => ({ ...p, _type: 'product' })),
    ...pages.map(p => ({ ...p, _type: 'page' })),
  ];

  if (allItems.length === 0) return [];

  const patterns = [];

  // ── Meta-level patterns ──
  patterns.push(...detectMetaPatterns(products, pages));

  // ── Content patterns ──
  patterns.push(...detectContentPatterns(products, pages));

  // ── Media patterns ──
  patterns.push(...detectMediaPatterns(products));

  // ── Technical patterns ──
  patterns.push(...detectTechnicalPatterns(products, pages));

  // Filter out patterns below threshold and sort by severity + percentage
  const severityOrder = { critical: 0, warning: 1, info: 2 };
  return patterns
    .filter(p => p.percentage >= MIN_PATTERN_THRESHOLD)
    .sort((a, b) => {
      const sev = (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9);
      if (sev !== 0) return sev;
      return b.percentage - a.percentage;
    });
}

/* ─── Meta Patterns ──────────────────────────────────────── */

function detectMetaPatterns(products, pages) {
  const patterns = [];

  // 1. Products missing meta description
  if (products.length > 0) {
    const missing = products.filter(p => !p.metafields_global_description_tag && !p.meta_description);
    const examples = missing.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((missing.length / products.length) * 100);
    patterns.push({
      id: 'products-missing-meta-description',
      title: 'Products missing meta description',
      description: 'These products have no custom meta description. Google will auto-generate a snippet from your page content, which is often less compelling and may hurt click-through rates.',
      severity: pct >= 70 ? 'critical' : 'warning',
      percentage: pct,
      affected: missing.length,
      total: products.length,
      category: 'meta',
      examples,
      recommendation: 'Write unique, keyword-rich meta descriptions (120–155 characters) for each product. Focus on your highest-traffic products first.',
    });
  }

  // 2. Pages missing meta description
  if (pages.length > 0) {
    const missing = pages.filter(p => !p.metafields_global_description_tag && !p.meta_description);
    const examples = missing.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((missing.length / pages.length) * 100);
    patterns.push({
      id: 'pages-missing-meta-description',
      title: 'Pages missing meta description',
      description: 'These informational pages have no custom meta description set.',
      severity: pct >= 70 ? 'critical' : 'warning',
      percentage: pct,
      affected: missing.length,
      total: pages.length,
      category: 'meta',
      examples,
      recommendation: 'Add a meta description to each page to improve search result click-through rates.',
    });
  }

  // 3. Products with short titles (< 30 chars)
  if (products.length > 0) {
    const short = products.filter(p => (p.title || '').length < 30);
    const examples = short.slice(0, MAX_EXAMPLES).map(p => `"${p.title}" (${(p.title || '').length} chars)`);
    const pct = Math.round((short.length / products.length) * 100);
    patterns.push({
      id: 'products-short-titles',
      title: 'Products with short titles',
      description: 'Short product titles miss opportunities to include keywords. Google uses the title tag as the primary ranking signal.',
      severity: pct >= 50 ? 'warning' : 'info',
      percentage: pct,
      affected: short.length,
      total: products.length,
      category: 'meta',
      examples,
      recommendation: 'Expand product titles to 50–70 characters. Include the primary keyword, product type, and a differentiator (e.g., material, color, use case).',
    });
  }

  // 4. Products with overly long titles (> 70 chars)
  if (products.length > 0) {
    const long = products.filter(p => (p.title || '').length > 70);
    const examples = long.slice(0, MAX_EXAMPLES).map(p => `"${p.title}" (${(p.title || '').length} chars)`);
    const pct = Math.round((long.length / products.length) * 100);
    patterns.push({
      id: 'products-long-titles',
      title: 'Products with titles exceeding 70 characters',
      description: 'Google truncates title tags longer than ~60-70 characters in search results. Important keywords at the end may be cut off.',
      severity: pct >= 50 ? 'warning' : 'info',
      percentage: pct,
      affected: long.length,
      total: products.length,
      category: 'meta',
      examples,
      recommendation: 'Trim titles to 60–70 characters. Put the most important keywords first.',
    });
  }

  return patterns;
}

/* ─── Content Patterns ───────────────────────────────────── */

function detectContentPatterns(products, pages) {
  const patterns = [];

  // 1. Products with thin body content (< 100 chars of text)
  if (products.length > 0) {
    const thin = products.filter(p => stripHtml(p.body_html || '').length < 100);
    const examples = thin.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((thin.length / products.length) * 100);
    patterns.push({
      id: 'products-thin-content',
      title: 'Products with thin descriptions',
      description: 'Products with fewer than 100 characters of text content are unlikely to rank well. Google needs sufficient content to understand what the page is about.',
      severity: pct >= 50 ? 'critical' : 'warning',
      percentage: pct,
      affected: thin.length,
      total: products.length,
      category: 'content',
      examples,
      recommendation: 'Write at least 200–300 words of unique product description. Include materials, dimensions, use cases, and benefits.',
    });
  }

  // 2. Products with no body content at all
  if (products.length > 0) {
    const empty = products.filter(p => !p.body_html || p.body_html.trim().length === 0);
    const examples = empty.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((empty.length / products.length) * 100);
    patterns.push({
      id: 'products-empty-description',
      title: 'Products with no description',
      description: 'These products have completely empty descriptions — they are nearly impossible to rank for any keyword.',
      severity: pct >= 20 ? 'critical' : 'warning',
      percentage: pct,
      affected: empty.length,
      total: products.length,
      category: 'content',
      examples,
      recommendation: 'Add a unique description to every product. Even 2–3 sentences is better than nothing.',
    });
  }

  // 3. Products with duplicate titles
  if (products.length > 1) {
    const titleCounts = {};
    for (const p of products) {
      const t = (p.title || '').toLowerCase().trim();
      if (!t) continue;
      titleCounts[t] = (titleCounts[t] || 0) + 1;
    }
    const duplicateTitles = Object.entries(titleCounts).filter(([, c]) => c > 1);
    const duplicateCount = duplicateTitles.reduce((sum, [, c]) => sum + c, 0);
    const examples = duplicateTitles.slice(0, MAX_EXAMPLES).map(([t, c]) => `"${t}" (×${c})`);
    const pct = Math.round((duplicateCount / products.length) * 100);
    patterns.push({
      id: 'products-duplicate-titles',
      title: 'Products with duplicate titles',
      description: 'Multiple products share the same title. Google may treat these as duplicate content, suppressing some from search results.',
      severity: pct >= 30 ? 'critical' : pct >= 10 ? 'warning' : 'info',
      percentage: pct,
      affected: duplicateCount,
      total: products.length,
      category: 'content',
      examples,
      recommendation: 'Make each product title unique. Add variant details (color, size, material) to differentiate similar products.',
    });
  }

  // 4. Pages with thin content
  if (pages.length > 0) {
    const thin = pages.filter(p => stripHtml(p.body_html || '').length < 200);
    const examples = thin.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((thin.length / pages.length) * 100);
    patterns.push({
      id: 'pages-thin-content',
      title: 'Pages with thin content',
      description: 'Informational pages with fewer than 200 characters of text are unlikely to rank. Google expects content pages to have substance.',
      severity: pct >= 50 ? 'warning' : 'info',
      percentage: pct,
      affected: thin.length,
      total: pages.length,
      category: 'content',
      examples,
      recommendation: 'Expand page content to at least 500 words. Include relevant keywords, internal links, and structured headings.',
    });
  }

  return patterns;
}

/* ─── Media Patterns ─────────────────────────────────────── */

function detectMediaPatterns(products) {
  const patterns = [];

  if (products.length === 0) return patterns;

  // 1. Products missing images entirely
  const noImages = products.filter(p => !p.images || p.images.length === 0);
  if (noImages.length > 0) {
    const examples = noImages.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((noImages.length / products.length) * 100);
    patterns.push({
      id: 'products-no-images',
      title: 'Products with no images',
      description: 'Products without images cannot appear in Google Image search and convert poorly.',
      severity: pct >= 20 ? 'critical' : 'warning',
      percentage: pct,
      affected: noImages.length,
      total: products.length,
      category: 'media',
      examples,
      recommendation: 'Add at least one high-quality image to each product. Multiple angles improve conversion rates.',
    });
  }

  // 2. Products with images missing alt text
  const withImages = products.filter(p => p.images && p.images.length > 0);
  if (withImages.length > 0) {
    const missingAlt = withImages.filter(p =>
      p.images.some(img => !img.alt || img.alt.trim().length === 0)
    );
    const examples = missingAlt.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((missingAlt.length / withImages.length) * 100);
    patterns.push({
      id: 'products-missing-alt-text',
      title: 'Products with images missing alt text',
      description: 'Alt text helps Google understand images and is required for accessibility (ADA compliance). Products with missing alt text miss Google Image search traffic.',
      severity: pct >= 60 ? 'critical' : pct >= 30 ? 'warning' : 'info',
      percentage: pct,
      affected: missingAlt.length,
      total: withImages.length,
      category: 'media',
      examples,
      recommendation: 'Add descriptive alt text to every product image. Describe what the image shows and include the product name.',
    });
  }

  // 3. Products with only one image
  if (withImages.length > 0) {
    const singleImage = withImages.filter(p => p.images.length === 1);
    const examples = singleImage.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((singleImage.length / withImages.length) * 100);
    patterns.push({
      id: 'products-single-image',
      title: 'Products with only one image',
      description: 'Products with a single image provide fewer engagement signals. Multiple images improve dwell time and conversion rate, both indirect ranking factors.',
      severity: 'info',
      percentage: pct,
      affected: singleImage.length,
      total: withImages.length,
      category: 'media',
      examples,
      recommendation: 'Add at least 3–5 images per product showing different angles, context, and scale.',
    });
  }

  return patterns;
}

/* ─── Technical Patterns ─────────────────────────────────── */

function detectTechnicalPatterns(products, pages) {
  const patterns = [];

  // 1. Products with non-SEO-friendly URLs (handles with numbers/hashes)
  if (products.length > 0) {
    const badHandles = products.filter(p => {
      const h = p.handle || '';
      return /\d{6,}/.test(h) || h.includes('copy') || h.includes('--');
    });
    const examples = badHandles.slice(0, MAX_EXAMPLES).map(p => `/products/${p.handle}`);
    const pct = Math.round((badHandles.length / products.length) * 100);
    patterns.push({
      id: 'products-bad-url-handles',
      title: 'Products with non-SEO-friendly URLs',
      description: 'URL handles containing long numbers, "copy" suffixes, or double-dashes suggest auto-generated or duplicated products. Clean URLs rank better.',
      severity: pct >= 30 ? 'warning' : 'info',
      percentage: pct,
      affected: badHandles.length,
      total: products.length,
      category: 'technical',
      examples,
      recommendation: 'Edit product URLs to be short, descriptive, and keyword-rich. Avoid numbers and "copy" suffixes.',
    });
  }

  // 2. Products not published / draft status
  if (products.length > 0) {
    const drafts = products.filter(p => p.status === 'draft');
    const examples = drafts.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((drafts.length / products.length) * 100);
    patterns.push({
      id: 'products-draft-status',
      title: 'Products in draft status',
      description: 'Draft products are not indexed by Google and don not appear in your online store. They contribute nothing to your SEO presence.',
      severity: 'info',
      percentage: pct,
      affected: drafts.length,
      total: products.length,
      category: 'technical',
      examples,
      recommendation: 'Publish products that are ready for sale, or archive products you no longer sell.',
    });
  }

  // 3. Products/pages with missing SEO-critical HTML in body (no headings)
  const allWithBody = [
    ...products.filter(p => p.body_html),
    ...pages.filter(p => p.body_html),
  ];
  if (allWithBody.length > 0) {
    const noHeadings = allWithBody.filter(item => {
      return !/<h[1-6][^>]*>/i.test(item.body_html);
    });
    const examples = noHeadings.slice(0, MAX_EXAMPLES).map(p => p.title);
    const pct = Math.round((noHeadings.length / allWithBody.length) * 100);
    patterns.push({
      id: 'content-missing-headings',
      title: 'Content without heading structure',
      description: 'Pages and products without HTML headings (H1–H6) in their body content lack structure that Google uses to understand content hierarchy.',
      severity: pct >= 60 ? 'warning' : 'info',
      percentage: pct,
      affected: noHeadings.length,
      total: allWithBody.length,
      category: 'technical',
      examples,
      recommendation: 'Add H2 and H3 headings to break up product descriptions and page content. Use keywords in headings.',
    });
  }

  return patterns;
}

/* ─── Helpers ─────────────────────────────────────────────── */

/**
 * Strip HTML tags from a string to get plain text length.
 * @param {string} html
 * @returns {string}
 */
function stripHtml(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim();
}
