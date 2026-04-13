/**
 * PLG Share Links — shareable SEO reports with CTA.
 *
 * Generates public share links that merchants can send to anyone.
 * Each link shows a read-only view of an SEO report with a branded
 * call-to-action to install the app.
 *
 * Share types:
 *   - healthScore  — Overall SEO health snapshot
 *   - improvement  — Before/after improvement proof
 *   - aiVisibility — AI readiness report
 *
 * Links are stored in KV with a random token for security.
 * Links expire after 30 days.
 *
 * @module sharing/share-links
 */

import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL } from '../config/constants.mjs';

const SHARE_TTL = 86400 * 30; // 30 days

/**
 * Create a shareable link for a report.
 * @param {string} shop
 * @param {string} type - Report type (healthScore, improvement, aiVisibility)
 * @param {object} data - Report data to include
 * @param {object} env
 * @returns {Promise<object>} { shareId, shareUrl }
 */
export async function createShareLink(shop, type, data, env) {
  const shareId = generateShareId();

  const shareData = {
    id: shareId,
    shop,
    type,
    data,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + SHARE_TTL * 1000).toISOString(),
  };

  // Store share data by ID (public access, no auth required)
  await env.KV_SHOP_DATA.put(
    `share:${shareId}`,
    JSON.stringify(shareData),
    { expirationTtl: SHARE_TTL }
  );

  // Track shares per shop
  const sharesKey = shopKey(shop, 'shares');
  const sharesRaw = await env.KV_SHOP_DATA.get(sharesKey);
  const shares = sharesRaw ? JSON.parse(sharesRaw) : [];
  shares.unshift({ id: shareId, type, createdAt: shareData.createdAt });
  if (shares.length > 50) shares.length = 50;
  await env.KV_SHOP_DATA.put(sharesKey, JSON.stringify(shares), {
    expirationTtl: KV_TTL.PERSISTENT,
  });

  const appUrl = env.APP_URL || 'https://shopify-seo.clodo.dev';
  return {
    shareId,
    shareUrl: `${appUrl}/share/${shareId}`,
  };
}

/**
 * Get a shared report by ID.
 * @param {string} shareId
 * @param {object} env
 * @returns {Promise<object|null>}
 */
export async function getShareData(shareId, env) {
  const raw = await env.KV_SHOP_DATA.get(`share:${shareId}`);
  return raw ? JSON.parse(raw) : null;
}

/**
 * Render a public share page.
 * @param {object} shareData
 * @returns {string} HTML page
 */
export function renderSharePage(shareData, env = {}) {
  if (!shareData) return renderNotFound();

  const { type, data, shop, createdAt } = shareData;
  const shopName = shop.replace('.myshopify.com', '');
  const date = new Date(createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  let content = '';

  switch (type) {
    case 'healthScore':
      content = renderHealthScoreShare(data, shopName, date);
      break;
    case 'improvement':
      content = renderImprovementShare(data, shopName, date);
      break;
    case 'aiVisibility':
      content = renderAIVisibilityShare(data, shopName, date);
      break;
    default:
      content = `<p>Unknown report type.</p>`;
  }

  return wrapSharePage(content, shopName, env);
}

/* ─── Render functions ────────────────────────────────────── */

function renderHealthScoreShare(data, shopName, date) {
  const { score = 0, grade = 'F', productCount = 0 } = data;
  const safeScore = Number(score) || 0;
  const safeGrade = escHtml(String(grade).slice(0, 2));
  const safeProductCount = Number(productCount) || 0;
  const gradeColor = safeScore >= 80 ? '#16A34A' : safeScore >= 60 ? '#EAB308' : safeScore >= 40 ? '#EA580C' : '#EF4444';

  return `
    <div style="text-align:center;margin-bottom:2rem">
      <div style="display:inline-block;width:160px;height:160px;border-radius:50%;border:8px solid ${gradeColor};
        display:flex;align-items:center;justify-content:center;flex-direction:column;margin:0 auto">
        <div style="font-size:56px;font-weight:800;color:#0F172A">${safeScore}</div>
        <div style="font-size:14px;color:#64748B">out of 100</div>
      </div>
      <div style="margin-top:12px;display:inline-block;padding:4px 16px;background:${gradeColor};color:white;
        border-radius:8px;font-weight:700;font-size:20px">Grade ${safeGrade}</div>
    </div>
    <h2 style="text-align:center;color:#0F172A;margin:1rem 0">${escHtml(shopName)}'s SEO Health Score</h2>
    <p style="text-align:center;color:#64748B">${safeProductCount} products analyzed · ${escHtml(date)}</p>
  `;
}

function renderImprovementShare(data, shopName, date) {
  const improvements = Number(data.improvements) || 0;
  const regressions = Number(data.regressions) || 0;
  const net = improvements - regressions;
  return `
    <h2 style="text-align:center;color:#0F172A">SEO Improvements by ${escHtml(shopName)}</h2>
    <p style="text-align:center;color:#64748B">Report generated ${escHtml(date)}</p>
    <div style="display:flex;gap:1rem;justify-content:center;margin:2rem 0">
      <div style="background:#F0FDF4;padding:1.5rem 2rem;border-radius:12px;text-align:center">
        <div style="font-size:32px;font-weight:700;color:#16A34A">${improvements}</div>
        <div style="color:#64748B;font-size:14px">Improvements</div>
      </div>
      <div style="background:#FEF2F2;padding:1.5rem 2rem;border-radius:12px;text-align:center">
        <div style="font-size:32px;font-weight:700;color:#EF4444">${regressions}</div>
        <div style="color:#64748B;font-size:14px">Regressions</div>
      </div>
      <div style="background:#EFF6FF;padding:1.5rem 2rem;border-radius:12px;text-align:center">
        <div style="font-size:32px;font-weight:700;color:#2563EB">${net > 0 ? '+' : ''}${net}</div>
        <div style="color:#64748B;font-size:14px">Net Score</div>
      </div>
    </div>
  `;
}

function renderAIVisibilityShare(data, shopName, date) {
  const overallScore = Number(data.overallScore) || 0;
  const dimensions = (data.dimensions && typeof data.dimensions === 'object') ? data.dimensions : {};
  const dimList = Object.entries(dimensions).slice(0, 20).map(([key, val]) => {
    const dimScore = Number(val?.score) || 0;
    return `
    <div style="display:flex;justify-content:space-between;padding:0.75rem 0;border-bottom:1px solid #E2E8F0">
      <span style="color:#334155">${escHtml(formatDimensionName(key))}</span>
      <span style="font-weight:600;color:${dimScore >= 70 ? '#16A34A' : dimScore >= 40 ? '#EAB308' : '#EF4444'}">${dimScore}/100</span>
    </div>`;
  }).join('');

  return `
    <h2 style="text-align:center;color:#0F172A">${escHtml(shopName)}'s AI Visibility Score</h2>
    <p style="text-align:center;color:#64748B">How this store appears to AI systems</p>
    <div style="text-align:center;margin:2rem 0">
      <div style="font-size:72px;font-weight:800;color:#2563EB">${escHtml(String(overallScore))}</div>
      <div style="color:#64748B">out of 100</div>
    </div>
    <div style="max-width:400px;margin:0 auto">${dimList}</div>
  `;
}

function renderNotFound() {
  return `
    <div style="text-align:center;padding:4rem 1rem">
      <h2 style="color:#0F172A">Link Expired or Not Found</h2>
      <p style="color:#64748B">This share link may have expired. Share links are valid for 30 days.</p>
    </div>
  `;
}

function wrapSharePage(content, shopName, env = {}) {
  const appName = env.BRAND_NAME || env.APP_NAME || 'SEO Visibility';
  const appUrl = env.APP_URL || 'https://shopify-seo.clodo.dev';
  const appHost = (() => {
    try {
      return new URL(appUrl).host;
    } catch {
      return appUrl.replace(/^https?:\/\//, '');
    }
  })();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${escHtml(shopName)} SEO Report — ${escHtml(appName)}</title>
  <meta name="description" content="SEO report for ${escHtml(shopName)} powered by ${escHtml(appName)}"/>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #F8FAFC; color: #0F172A; }
    .container { max-width: 640px; margin: 0 auto; padding: 2rem 1rem; }
    .card { background: white; border-radius: 16px; padding: 2rem; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 2rem; }
    .cta { text-align: center; padding: 2rem; background: linear-gradient(135deg, #2563EB, #7C3AED); border-radius: 16px; }
    .cta h3 { color: white; font-size: 20px; margin-bottom: 8px; }
    .cta p { color: rgba(255,255,255,0.8); margin-bottom: 1rem; }
    .cta a { display: inline-block; background: white; color: #2563EB; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: 600; }
    .cta a:hover { background: #F1F5F9; }
    .brand { text-align: center; color: #94A3B8; font-size: 13px; margin-top: 2rem; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">${content}</div>
    <div class="cta">
      <h3>Want this for your store?</h3>
      <p>Get AI-powered SEO analysis, automated improvements, and weekly progress reports.</p>
      <a href="https://apps.shopify.com/axeo">Install ${escHtml(appName)} Free</a>
    </div>
    <div class="brand">Powered by ${escHtml(appName)}${appHost ? ` · ${escHtml(appHost)}` : ''}</div>
  </div>
</body>
</html>`;
}

/* ─── API handlers ────────────────────────────────────────── */

/**
 * Create a share link.
 * POST /shopify/api/share { type, data }
 */
const VALID_SHARE_TYPES = ['healthScore', 'improvement', 'aiVisibility'];
const MAX_SHARE_DATA_SIZE = 50_000; // 50 KB limit on share data

export async function handleCreateShare(shop, body, env) {
  const { type, data } = body || {};
  if (!type) {
    return new Response(JSON.stringify({ error: 'type is required' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  if (!VALID_SHARE_TYPES.includes(type)) {
    return new Response(JSON.stringify({ error: `Invalid type. Must be one of: ${VALID_SHARE_TYPES.join(', ')}` }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  const serialized = JSON.stringify(data || {});
  if (serialized.length > MAX_SHARE_DATA_SIZE) {
    return new Response(JSON.stringify({ error: 'Share data too large' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  const result = await createShareLink(shop, type, data || {}, env);
  return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
}

/**
 * List shares for a shop.
 * GET /shopify/api/shares
 */
export async function handleListShares(shop, env) {
  const sharesRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shares'));
  const shares = sharesRaw ? JSON.parse(sharesRaw) : [];
  return new Response(JSON.stringify({ shares }), { headers: { 'Content-Type': 'application/json' } });
}

/**
 * Public share page handler (no auth).
 * GET /share/:id
 */
export async function handleViewShare(shareId, env) {
  const data = await getShareData(shareId, env);
  const html = renderSharePage(data, env);
  return new Response(html, {
    headers: { 'Content-Type': 'text/html;charset=utf-8' },
    status: data ? 200 : 404,
  });
}

/* ─── Helpers ─────────────────────────────────────────────── */

function generateShareId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(36).padStart(2, '0')).join('').slice(0, 24);
}

function formatDimensionName(key) {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
