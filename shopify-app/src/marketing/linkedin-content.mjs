/**
 * AI-Generated LinkedIn Content Engine
 *
 * Generates SEO-focused LinkedIn post content for merchants
 * based on their store's improvement data and milestones.
 *
 * Post types:
 *   - achievement: Score milestone reached
 *   - insight: Interesting SEO pattern discovered
 *   - tip: Actionable SEO tip based on store data
 *   - comparison: Before/after improvement showcase
 *   - weekly: Weekly progress highlight
 *
 * @module marketing/linkedin-content
 */

import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL } from '../config/constants.mjs';

/**
 * Generate LinkedIn post content based on store data.
 * @param {string} shop
 * @param {string} postType
 * @param {object} env
 * @returns {Promise<object>} Generated content
 */
export async function generateLinkedInContent(shop, postType, env) {
  const extractionRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-data'));
  const data = extractionRaw ? JSON.parse(extractionRaw) : {};
  const shopName = shop.replace('.myshopify.com', '');

  const recordsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'improvement-records'));
  const records = recordsRaw ? JSON.parse(recordsRaw) : [];

  const generator = GENERATORS[postType] || GENERATORS.tip;
  const content = generator(shopName, data, records);

  // Store generated content
  const historyKey = shopKey(shop, 'linkedin-content');
  const historyRaw = await env.KV_SHOP_DATA.get(historyKey);
  const history = historyRaw ? JSON.parse(historyRaw) : [];
  history.unshift({
    postType,
    content,
    generatedAt: new Date().toISOString(),
  });
  if (history.length > 50) history.length = 50;
  await env.KV_SHOP_DATA.put(historyKey, JSON.stringify(history), {
    expirationTtl: KV_TTL.PERSISTENT,
  });

  return content;
}

/* ─── Content generators ──────────────────────────────────── */

const GENERATORS = {
  achievement: generateAchievementPost,
  insight: generateInsightPost,
  tip: generateTipPost,
  comparison: generateComparisonPost,
  weekly: generateWeeklyPost,
};

function generateAchievementPost(shopName, data, records) {
  const score = data.healthScore || 0;
  const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
  const totalImprovements = records.reduce((s, r) => s + (r.summary?.totalImprovements || 0), 0);
  const productCount = (data.products || []).length;

  return {
    type: 'achievement',
    text: `🏆 Just hit an SEO health score of ${score}/100 (Grade ${grade}) for my Shopify store!\n\nHere's what got us here:\n✅ ${totalImprovements} SEO improvements across ${productCount} products\n✅ Optimized meta titles and descriptions\n✅ Added alt text to product images\n✅ Implemented structured data markup\n\nSEO isn't a one-time task — it's a continuous process. Every small improvement compounds over time.\n\nWhat's your store's SEO score? 🤔\n\n#ecommerce #seo #shopify #digitalmarketing`,
    characterCount: 0,
    hashtags: ['ecommerce', 'seo', 'shopify', 'digitalmarketing'],
  };
}

function generateInsightPost(shopName, data, records) {
  const products = data.products || [];
  const withAlt = products.reduce((s, p) => s + (p.images || []).filter(i => (i.alt || '').length > 0).length, 0);
  const totalImages = products.reduce((s, p) => s + (p.images || []).length, 0);
  const altRate = totalImages > 0 ? Math.round((withAlt / totalImages) * 100) : 0;

  return {
    type: 'insight',
    text: `📊 Interesting SEO insight from analyzing our Shopify store:\n\nOnly ${altRate}% of our product images had alt text.\n\nWhy this matters:\n→ Search engines can't "see" images without alt text\n→ Alt text is critical for image search rankings\n→ It's also essential for accessibility (screen readers)\n→ Google Images drives 22% of all web searches\n\nFixing this alone can improve your SEO score significantly.\n\nQuick win: Start with your top-selling products first.\n\n#seo #ecommerce #accessibility #shopify`,
    characterCount: 0,
    hashtags: ['seo', 'ecommerce', 'accessibility', 'shopify'],
  };
}

function generateTipPost(shopName, data, _records) {
  const products = data.products || [];
  const thinContent = products.filter(p => (p.body_html || '').length < 100).length;
  const totalProducts = products.length;

  return {
    type: 'tip',
    text: `💡 Quick e-commerce SEO tip:\n\nDon't neglect your product descriptions.\n\nI just audited ${totalProducts} products in my store and found ${thinContent} with thin or missing descriptions.\n\nGoogle needs content to understand and rank your pages. Here's a framework:\n\n1️⃣ Start with the customer problem\n2️⃣ Explain how the product solves it\n3️⃣ Include specific details (materials, dimensions, usage)\n4️⃣ Add social proof or unique selling points\n5️⃣ End with a clear call to action\n\nAim for 200+ words per product page.\n\n#ecommerce #seo #contentmarketing #shopifytips`,
    characterCount: 0,
    hashtags: ['ecommerce', 'seo', 'contentmarketing', 'shopifytips'],
  };
}

function generateComparisonPost(shopName, data, records) {
  const latest = records[0];
  if (!latest?.summary) {
    return generateTipPost(shopName, data, records);
  }

  const { totalImprovements, totalRegressions, productsChanged } = latest.summary;

  return {
    type: 'comparison',
    text: `📈 This week's SEO progress report:\n\nBefore → After:\n✅ ${totalImprovements} improvements made\n📊 ${productsChanged} products updated\n${totalRegressions > 0 ? `⚠️ ${totalRegressions} areas to address\n` : ''}\nThe compound effect of consistent SEO work is real.\n\nSmall changes + consistency = big results over time.\n\nDon't let perfect be the enemy of good. Fix one thing today.\n\n#seo #ecommerce #shopify #growthmindset`,
    characterCount: 0,
    hashtags: ['seo', 'ecommerce', 'shopify', 'growthmindset'],
  };
}

function generateWeeklyPost(shopName, data, records) {
  const score = data.healthScore || 0;
  const productCount = (data.products || []).length;
  const recentRecords = records.slice(0, 7);
  const weeklyImprovements = recentRecords.reduce((s, r) => s + (r.summary?.totalImprovements || 0), 0);

  return {
    type: 'weekly',
    text: `📅 Weekly SEO update for our Shopify store:\n\nScore: ${score}/100\nProducts tracked: ${productCount}\nImprovements this week: ${weeklyImprovements}\n\nKeeping the streak alive! 🔥\n\nWhat's your SEO routine look like?\n\n#seo #weeklyupdate #ecommerce #shopify`,
    characterCount: 0,
    hashtags: ['seo', 'weeklyupdate', 'ecommerce', 'shopify'],
  };
}

/**
 * Handle LinkedIn content generation API request.
 * GET /shopify/api/linkedin?type=achievement
 */
export async function handleLinkedInContent(shop, url, env) {
  const postType = url.searchParams.get('type') || 'tip';
  const content = await generateLinkedInContent(shop, postType, env);
  return new Response(JSON.stringify(content), {
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Get content generation history.
 * GET /shopify/api/linkedin/history
 */
export async function handleLinkedInHistory(shop, env) {
  const historyKey = shopKey(shop, 'linkedin-content');
  const raw = await env.KV_SHOP_DATA.get(historyKey);
  const history = raw ? JSON.parse(raw) : [];
  return new Response(JSON.stringify({ history }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
