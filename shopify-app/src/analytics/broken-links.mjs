/**
 * Broken Link Detection — finds broken internal links in product/page body_html.
 *
 * Parses `body_html` fields for `<a href="...">` links that point to internal
 * store paths, then cross-references against the known set of product handles,
 * page handles, and collection handles. Links to unknown handles are flagged.
 *
 * This is the "lightweight" detection that runs inside `refreshShopData`
 * without making any HTTP requests — purely cross-referencing known handles.
 *
 * Returns an array of broken link objects:
 *   - sourceType:    'product' | 'page'
 *   - sourceTitle:   title of the page/product containing the broken link
 *   - sourceHandle:  handle of the source item
 *   - brokenUrl:     the broken href value
 *   - linkText:      the anchor text of the broken link
 *   - reason:        why it's broken ('unknown-handle' | 'empty-href' | 'hash-only' | 'malformed')
 */

/**
 * Detect broken internal links by cross-referencing body_html href values
 * against known product, page, and collection handles.
 *
 * @param {object} shopifyData - Parsed shopify-data KV object
 *   { products: [], pages: [], collections: [] }
 * @returns {Array<object>} Broken link records
 */
export function detectBrokenLinks(shopifyData) {
  if (!shopifyData) return [];

  const products = shopifyData.products || [];
  const pages = shopifyData.pages || [];
  const collections = shopifyData.collections || [];

  // Build known handle sets
  const knownHandles = new Set();
  for (const p of products) {
    if (p.handle) knownHandles.add(`/products/${p.handle}`);
  }
  for (const p of pages) {
    if (p.handle) knownHandles.add(`/pages/${p.handle}`);
  }
  for (const c of collections) {
    if (c.handle) knownHandles.add(`/collections/${c.handle}`);
  }

  // Add common Shopify paths that always exist
  const alwaysValid = new Set([
    '/', '/cart', '/account', '/account/login', '/account/register',
    '/search', '/blogs', '/policies', '/policies/privacy-policy',
    '/policies/terms-of-service', '/policies/refund-policy',
    '/policies/shipping-policy', '/contact',
  ]);

  const brokenLinks = [];

  // Check products
  for (const product of products) {
    if (!product.body_html) continue;
    const links = extractLinks(product.body_html);
    for (const link of links) {
      const issue = checkLink(link.href, knownHandles, alwaysValid);
      if (issue) {
        brokenLinks.push({
          sourceType: 'product',
          sourceTitle: product.title || product.handle,
          sourceHandle: product.handle,
          brokenUrl: link.href,
          linkText: link.text,
          reason: issue,
        });
      }
    }
  }

  // Check pages
  for (const page of pages) {
    if (!page.body_html) continue;
    const links = extractLinks(page.body_html);
    for (const link of links) {
      const issue = checkLink(link.href, knownHandles, alwaysValid);
      if (issue) {
        brokenLinks.push({
          sourceType: 'page',
          sourceTitle: page.title || page.handle,
          sourceHandle: page.handle,
          brokenUrl: link.href,
          linkText: link.text,
          reason: issue,
        });
      }
    }
  }

  return brokenLinks;
}

/**
 * Extract all <a href="..."> links from HTML content.
 * @param {string} html
 * @returns {Array<{ href: string, text: string }>}
 */
function extractLinks(html) {
  const links = [];
  // Match <a> tags and capture href + inner text
  const re = /<a\s[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    links.push({
      href: match[1].trim(),
      text: match[2].replace(/<[^>]*>/g, '').trim(),
    });
  }
  return links;
}

/**
 * Check if an internal link is broken.
 * Returns the reason string if broken, or null if the link is valid.
 *
 * @param {string} href
 * @param {Set<string>} knownHandles
 * @param {Set<string>} alwaysValid
 * @returns {string|null}
 */
function checkLink(href, knownHandles, alwaysValid) {
  // Skip external links (they need HTTP checking which we do in content audit)
  if (!href || href.length === 0) return 'empty-href';
  if (href === '#') return null; // skip anchor-only links
  if (href.startsWith('#')) return null; // skip same-page anchors
  if (href.startsWith('mailto:')) return null;
  if (href.startsWith('tel:')) return null;
  if (href.startsWith('javascript:')) return null;
  if (href.startsWith('http://') || href.startsWith('https://')) return null; // external
  if (href.startsWith('//')) return null; // protocol-relative external

  // Normalize: strip query string and hash
  const cleanPath = href.split('?')[0].split('#')[0].toLowerCase();
  if (!cleanPath || cleanPath === '/') return null;

  // Check against always-valid paths
  if (alwaysValid.has(cleanPath)) return null;

  // Check against known handles (products, pages, collections)
  if (knownHandles.has(cleanPath)) return null;

  // Check if it matches a top-level pattern that always exists
  // e.g. /blogs/news, /collections/all
  if (/^\/blogs\/[a-z0-9-]+$/i.test(cleanPath)) return null;
  if (cleanPath === '/collections/all') return null;

  // If it's an internal path we don't recognize, flag it
  if (cleanPath.startsWith('/products/') ||
      cleanPath.startsWith('/pages/') ||
      cleanPath.startsWith('/collections/')) {
    return 'unknown-handle';
  }

  // Other internal relative paths — could be valid (e.g. /about), skip
  return null;
}
