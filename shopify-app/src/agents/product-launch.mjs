/**
 * New Product Launch Agent — Automated SEO optimization for new products.
 *
 * When a new product is created in Shopify (via webhook), this agent:
 *   1. Analyzes the product's existing SEO data
 *   2. Generates optimized SEO title and description if missing
 *   3. Suggests image alt text improvements
 *   4. Optionally auto-writes metafields (if enabled in settings)
 *   5. Fires a Flow trigger for automation pipelines
 *   6. Records the launch in the improvement pipeline
 *
 * @module agents/product-launch
 */

import { shopKey } from '../auth/oauth.mjs';
import { getSession } from '../auth/session.mjs';
import { KV_TTL, DEFAULT_API_VERSION } from '../config/constants.mjs';

/**
 * Handle a new product creation event.
 * Called from the webhook handler when products/create fires.
 *
 * @param {object} product - Shopify product payload
 * @param {string} shop
 * @param {object} env
 * @returns {Promise<object>} Launch report
 */
export async function handleNewProductLaunch(product, shop, env) {
  console.log(`[launch-agent] New product "${product.title}" (${product.id}) on ${shop}`);

  const report = {
    productId: product.id,
    title: product.title,
    handle: product.handle,
    launchedAt: new Date().toISOString(),
    analysis: {},
    actions: [],
    autoApplied: false,
  };

  // Analyze current SEO state
  report.analysis = analyzeProductSeo(product);

  // Check shop settings for auto-optimization
  const settingsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'settings'));
  const settings = settingsRaw ? JSON.parse(settingsRaw) : {};
  const autoOptimize = settings.autoOptimizeNewProducts !== false;

  // Generate SEO suggestions
  if (!report.analysis.hasSeoTitle) {
    const suggestedTitle = generateLaunchSeoTitle(product);
    report.actions.push({
      type: 'seo_title',
      status: autoOptimize ? 'auto-applied' : 'suggested',
      suggested: suggestedTitle,
      current: product.metafields_global_title_tag || product.title,
    });
  }

  if (!report.analysis.hasSeoDescription) {
    const suggestedDesc = generateLaunchSeoDescription(product);
    report.actions.push({
      type: 'seo_description',
      status: autoOptimize ? 'auto-applied' : 'suggested',
      suggested: suggestedDesc,
      current: product.metafields_global_description_tag || '',
    });
  }

  // Check image alt text
  const images = product.images || [];
  const missingAlts = images.filter(img => !(img.alt || '').length);
  if (missingAlts.length > 0) {
    for (const img of missingAlts) {
      report.actions.push({
        type: 'image_alt',
        status: 'suggested',
        imageId: img.id,
        suggested: generateImageAlt(product, img),
      });
    }
  }

  // Auto-apply if enabled and we have session
  if (autoOptimize && report.actions.some(a => a.status === 'auto-applied')) {
    try {
      const session = await getSession(shop, env);
      if (session?.accessToken) {
        const metafields = [];

        const titleAction = report.actions.find(a => a.type === 'seo_title' && a.status === 'auto-applied');
        if (titleAction) {
          metafields.push({
            namespace: 'global',
            key: 'title_tag',
            value: titleAction.suggested,
            type: 'single_line_text_field',
          });
        }

        const descAction = report.actions.find(a => a.type === 'seo_description' && a.status === 'auto-applied');
        if (descAction) {
          metafields.push({
            namespace: 'global',
            key: 'description_tag',
            value: descAction.suggested,
            type: 'single_line_text_field',
          });
        }

        if (metafields.length > 0) {
          const apiVersion = env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION;
          const response = await fetch(
            `https://${shop}/admin/api/${apiVersion}/products/${product.id}.json`,
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'X-Shopify-Access-Token': session.accessToken,
              },
              body: JSON.stringify({ product: { id: product.id, metafields } }),
            }
          );

          report.autoApplied = response.ok;
          if (!response.ok) {
            console.warn(`[launch-agent] Auto-apply failed: ${response.status}`);
          }
        }
      }
    } catch (err) {
      console.error(`[launch-agent] Auto-apply error:`, err.message);
    }
  }

  // Store the launch report
  await storeLaunchReport(shop, report, env);

  // Fire Flow trigger if product needs SEO attention
  if (report.actions.length > 0) {
    try {
      const { triggerNewProductNeedsSeo } = await import('../flow/connector.mjs');
      await triggerNewProductNeedsSeo(shop, product, env);
    } catch (err) {
      console.warn(`[launch-agent] Flow trigger failed:`, err.message);
    }
  }

  console.log(
    `[launch-agent] Product "${product.title}" on ${shop}: ` +
    `${report.actions.length} actions, auto-applied: ${report.autoApplied}`
  );

  return report;
}

/* ─── SEO Analysis ────────────────────────────────────────── */

function analyzeProductSeo(product) {
  const title = product.metafields_global_title_tag || product.title || '';
  const description = product.metafields_global_description_tag || '';
  const body = (product.body_html || '').replace(/<[^>]*>/g, '').trim();
  const images = product.images || [];
  const handle = product.handle || '';

  return {
    hasSeoTitle: title.length >= 20,
    titleLength: title.length,
    hasSeoDescription: description.length >= 50,
    descriptionLength: description.length,
    hasBody: body.length >= 100,
    bodyLength: body.length,
    imageCount: images.length,
    imagesWithAlt: images.filter(i => (i.alt || '').length > 0).length,
    handleLength: handle.length,
    hasTags: (product.tags || '').length > 0,
    hasType: (product.product_type || '').length > 0,
    hasVendor: (product.vendor || '').length > 0,
    seoScore: calculateProductSeoScore(product),
  };
}

function calculateProductSeoScore(product) {
  let score = 100;
  if ((product.metafields_global_title_tag || '').length < 20) score -= 25;
  if ((product.metafields_global_description_tag || '').length < 50) score -= 25;
  if ((product.body_html || '').length < 100) score -= 15;
  const images = product.images || [];
  const missingAlts = images.filter(i => !(i.alt || '').length).length;
  score -= Math.min(25, missingAlts * 5);
  if ((product.handle || '').length < 3) score -= 10;
  return Math.max(0, score);
}

/* ─── SEO Content Generators ──────────────────────────────── */

function generateLaunchSeoTitle(product) {
  const title = product.title || '';
  const type = product.product_type || '';
  const vendor = product.vendor || '';

  let seoTitle = title;

  // Add product type if not in title already
  if (type && !title.toLowerCase().includes(type.toLowerCase())) {
    seoTitle += ` - ${type}`;
  }

  // Add brand if short enough
  if (vendor && seoTitle.length < 45) {
    seoTitle += ` | ${vendor}`;
  }

  // Ensure within ideal length (50-60 chars)
  if (seoTitle.length > 60) {
    seoTitle = seoTitle.substring(0, 57) + '...';
  }

  return seoTitle;
}

function generateLaunchSeoDescription(product) {
  const body = (product.body_html || '').replace(/<[^>]*>/g, '').trim();
  const title = product.title || '';
  const type = product.product_type || '';
  const vendor = product.vendor || '';
  const price = product.variants?.[0]?.price;

  // Use body if long enough
  if (body.length >= 100) {
    return body.substring(0, 152).replace(/\s+$/, '') + '...';
  }

  // Build from components
  const parts = [`Discover ${title}`];
  if (type) parts.push(`premium ${type.toLowerCase()}`);
  if (vendor) parts.push(`by ${vendor}`);
  if (price) parts.push(`starting at $${price}`);
  parts.push('Free shipping available. Shop now.');

  let desc = parts.join('. ');
  if (desc.length > 155) desc = desc.substring(0, 152) + '...';

  return desc;
}

function generateImageAlt(product, image) {
  const title = product.title || 'Product';
  const vendor = product.vendor || '';
  const position = image.position || 1;

  if (position === 1) {
    return `${title}${vendor ? ` by ${vendor}` : ''} - Main Product Image`;
  }

  return `${title} - Image ${position}`;
}

/* ─── Storage ─────────────────────────────────────────────── */

const MAX_LAUNCH_REPORTS = 100;

async function storeLaunchReport(shop, report, env) {
  const key = shopKey(shop, 'launch-reports');
  const raw = await env.KV_SHOP_DATA.get(key);
  const reports = raw ? JSON.parse(raw) : [];

  reports.unshift(report);
  if (reports.length > MAX_LAUNCH_REPORTS) reports.length = MAX_LAUNCH_REPORTS;

  await env.KV_SHOP_DATA.put(key, JSON.stringify(reports), {
    expirationTtl: KV_TTL.PERSISTENT,
  });
}

/**
 * Get launch reports for a shop.
 * GET /shopify/api/launch-reports
 */
export async function handleGetLaunchReports(shop, env) {
  const key = shopKey(shop, 'launch-reports');
  const raw = await env.KV_SHOP_DATA.get(key);
  const reports = raw ? JSON.parse(raw) : [];
  return new Response(JSON.stringify({ reports }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
