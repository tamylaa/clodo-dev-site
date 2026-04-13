/**
 * Shareable Insight Cards — SVG-based branded card generation.
 *
 * Generates beautiful SVG cards that merchants can share on social media,
 * embed in emails, or use as proof-of-progress screenshots.
 *
 * Card types:
 *   - healthScore: Overall SEO health with grade ring
 *   - improvement: Before/after improvement proof
 *   - milestone: Achievement unlocked card
 *   - weeklyProgress: Weekly progress summary
 *
 * @module sharing/insight-cards
 */

import { shopKey } from '../auth/oauth.mjs';

/* ─── Constants ───────────────────────────────────────────── */

const CARD_WIDTH = 600;
const CARD_HEIGHT = 315; // 1.91:1 ratio for social previews
const BRAND_COLOR = '#2563EB';
const BRAND_GREEN = '#16A34A';
const BRAND_ORANGE = '#EA580C';
const BG_COLOR = '#0F172A';
const TEXT_COLOR = '#F8FAFC';
const SUBTLE_TEXT = '#94A3B8';

/* ─── Card generators ─────────────────────────────────────── */

/**
 * Generate a health score card SVG.
 * @param {object} data - { score, grade, shopName, productCount, date }
 * @returns {string} SVG markup
 */
export function generateHealthScoreCard(data) {
  const { score = 0, grade = 'F', shopName = 'My Store', productCount = 0, date } = data;
  const displayDate = date || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const circumference = 2 * Math.PI * 80;
  const offset = circumference - (score / 100) * circumference;
  const gradeColor = score >= 80 ? BRAND_GREEN : score >= 60 ? '#EAB308' : score >= 40 ? BRAND_ORANGE : '#EF4444';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:${BG_COLOR}"/>
      <stop offset="100%" style="stop-color:#1E293B"/>
    </linearGradient>
  </defs>
  <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="16" fill="url(#bg)"/>
  
  <!-- Score ring -->
  <circle cx="150" cy="157" r="80" fill="none" stroke="#334155" stroke-width="12"/>
  <circle cx="150" cy="157" r="80" fill="none" stroke="${gradeColor}" stroke-width="12"
    stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"
    stroke-linecap="round" transform="rotate(-90 150 157)"/>
  
  <!-- Score text -->
  <text x="150" y="150" text-anchor="middle" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="48" font-weight="700">${score}</text>
  <text x="150" y="175" text-anchor="middle" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="14">out of 100</text>
  
  <!-- Grade badge -->
  <rect x="130" y="195" width="40" height="28" rx="6" fill="${gradeColor}"/>
  <text x="150" y="215" text-anchor="middle" fill="white" font-family="system-ui, sans-serif" font-size="16" font-weight="700">${grade}</text>
  
  <!-- Right side info -->
  <text x="300" y="60" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="20" font-weight="600">SEO Health Score</text>
  <text x="300" y="85" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="14">${escSvg(shopName)}</text>
  
  <text x="300" y="130" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="12">PRODUCTS ANALYZED</text>
  <text x="300" y="152" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="24" font-weight="600">${productCount.toLocaleString()}</text>
  
  <text x="300" y="195" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="12">REPORT DATE</text>
  <text x="300" y="217" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="16">${displayDate}</text>
  
  <!-- Branding -->
  <text x="300" y="275" fill="${BRAND_COLOR}" font-family="system-ui, sans-serif" font-size="12" font-weight="600">SEO Visibility</text>
  <text x="300" y="292" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="11">Share-ready progress snapshot</text>
</svg>`;
}

/**
 * Generate an improvement proof card.
 * @param {object} data - { shopName, improvements, regressions, period, topChanges }
 * @returns {string} SVG markup
 */
export function generateImprovementCard(data) {
  const {
    shopName = 'My Store',
    improvements = 0,
    regressions = 0,
    period = 'This Week',
    topChanges = [],
  } = data;

  const net = improvements - regressions;
  const netColor = net > 0 ? BRAND_GREEN : net < 0 ? '#EF4444' : SUBTLE_TEXT;
  const netPrefix = net > 0 ? '+' : '';

  const changeLines = topChanges.slice(0, 3).map((c, i) => {
    const y = 170 + i * 30;
    const icon = c.improved ? '↑' : '↓';
    const color = c.improved ? BRAND_GREEN : BRAND_ORANGE;
    return `<text x="40" y="${y}" fill="${color}" font-family="system-ui, sans-serif" font-size="14">${icon} ${escSvg(c.field)}: ${escSvg(truncate(c.before, 20))} → ${escSvg(truncate(c.after, 20))}</text>`;
  }).join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:${BG_COLOR}"/>
      <stop offset="100%" style="stop-color:#1E293B"/>
    </linearGradient>
  </defs>
  <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="16" fill="url(#bg)"/>
  
  <!-- Header -->
  <text x="40" y="45" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="20" font-weight="600">SEO Improvement Report</text>
  <text x="40" y="68" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="13">${escSvg(shopName)} · ${escSvg(period)}</text>
  
  <!-- Stats row -->
  <rect x="40" y="88" width="150" height="56" rx="8" fill="#1E293B"/>
  <text x="115" y="108" text-anchor="middle" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="11">IMPROVEMENTS</text>
  <text x="115" y="132" text-anchor="middle" fill="${BRAND_GREEN}" font-family="system-ui, sans-serif" font-size="22" font-weight="700">${improvements}</text>
  
  <rect x="210" y="88" width="150" height="56" rx="8" fill="#1E293B"/>
  <text x="285" y="108" text-anchor="middle" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="11">REGRESSIONS</text>
  <text x="285" y="132" text-anchor="middle" fill="${BRAND_ORANGE}" font-family="system-ui, sans-serif" font-size="22" font-weight="700">${regressions}</text>
  
  <rect x="380" y="88" width="150" height="56" rx="8" fill="#1E293B"/>
  <text x="455" y="108" text-anchor="middle" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="11">NET SCORE</text>
  <text x="455" y="132" text-anchor="middle" fill="${netColor}" font-family="system-ui, sans-serif" font-size="22" font-weight="700">${netPrefix}${net}</text>
  
  <!-- Top changes -->
  ${changeLines}
  
  <!-- Branding -->
  <text x="40" y="290" fill="${BRAND_COLOR}" font-family="system-ui, sans-serif" font-size="12" font-weight="600">SEO Visibility</text>
  <text x="560" y="290" text-anchor="end" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="11">Share-ready proof card</text>
</svg>`;
}

/**
 * Generate a milestone achievement card.
 * @param {object} data - { shopName, milestone, description, date }
 * @returns {string} SVG
 */
export function generateMilestoneCard(data) {
  const { shopName = 'My Store', milestone = 'Achievement', description = '', date } = data;
  const displayDate = date || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#1E1B4B"/>
      <stop offset="100%" style="stop-color:#312E81"/>
    </linearGradient>
  </defs>
  <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="16" fill="url(#bg)"/>
  
  <!-- Trophy icon (circle) -->
  <circle cx="300" cy="100" r="40" fill="#EAB308" opacity="0.2"/>
  <text x="300" y="115" text-anchor="middle" font-size="36">🏆</text>
  
  <!-- Milestone text -->
  <text x="300" y="175" text-anchor="middle" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="24" font-weight="700">${escSvg(milestone)}</text>
  <text x="300" y="205" text-anchor="middle" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="14">${escSvg(description)}</text>
  
  <!-- Shop name and date -->
  <text x="300" y="245" text-anchor="middle" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="13">${escSvg(shopName)} · ${displayDate}</text>
  
  <!-- Branding -->
  <text x="300" y="290" text-anchor="middle" fill="${BRAND_COLOR}" font-family="system-ui, sans-serif" font-size="12" font-weight="600">SEO Visibility · Share-ready report</text>
</svg>`;
}

/**
 * Generate a weekly progress card.
 * @param {object} data - { shopName, scoreBefore, scoreAfter, improvements, period }
 * @returns {string} SVG
 */
export function generateWeeklyProgressCard(data) {
  const { shopName = 'My Store', scoreBefore = 0, scoreAfter = 0, improvements = 0, period = 'This Week' } = data;
  const delta = scoreAfter - scoreBefore;
  const deltaColor = delta > 0 ? BRAND_GREEN : delta < 0 ? '#EF4444' : SUBTLE_TEXT;
  const deltaPrefix = delta > 0 ? '+' : '';

  // Mini bar chart (6 bars representing 6 days)
  const bars = Array.from({ length: 6 }, (_, i) => {
    const h = 20 + Math.random() * 60;
    const x = 320 + i * 40;
    const y = 200 - h;
    return `<rect x="${x}" y="${y}" width="24" height="${h}" rx="4" fill="${BRAND_COLOR}" opacity="${0.4 + (i * 0.1)}"/>`;
  }).join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:${BG_COLOR}"/>
      <stop offset="100%" style="stop-color:#1E293B"/>
    </linearGradient>
  </defs>
  <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="16" fill="url(#bg)"/>
  
  <!-- Header -->
  <text x="40" y="45" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="20" font-weight="600">Weekly SEO Progress</text>
  <text x="40" y="68" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="13">${escSvg(shopName)} · ${escSvg(period)}</text>
  
  <!-- Score change -->
  <text x="40" y="115" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="12">SCORE CHANGE</text>
  <text x="40" y="150" fill="${deltaColor}" font-family="system-ui, sans-serif" font-size="36" font-weight="700">${deltaPrefix}${delta}</text>
  <text x="40" y="175" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="13">${scoreBefore} → ${scoreAfter}</text>
  
  <!-- Improvements count -->
  <text x="40" y="215" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="12">IMPROVEMENTS MADE</text>
  <text x="40" y="245" fill="${TEXT_COLOR}" font-family="system-ui, sans-serif" font-size="28" font-weight="600">${improvements}</text>
  
  <!-- Mini chart -->
  ${bars}
  
  <!-- Branding -->
  <text x="40" y="290" fill="${BRAND_COLOR}" font-family="system-ui, sans-serif" font-size="12" font-weight="600">SEO Visibility</text>
  <text x="560" y="290" text-anchor="end" fill="${SUBTLE_TEXT}" font-family="system-ui, sans-serif" font-size="11">Share-ready progress snapshot</text>
</svg>`;
}

/* ─── API handler ─────────────────────────────────────────── */

/**
 * Handle insight card API request.
 * GET /shopify/api/insight-card?type=healthScore&shop=...
 *
 * @param {string} shop
 * @param {URL} url
 * @param {object} env
 * @returns {Promise<Response>}
 */
export async function handleInsightCard(shop, url, env) {
  const type = url.searchParams.get('type') || 'healthScore';

  // Load shop data for the card
  const extractionRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
  const extractionData = extractionRaw ? JSON.parse(extractionRaw) : {};
  const products = extractionData.products || [];

  const shopName = shop.replace('.myshopify.com', '');

  let svg;

  switch (type) {
    case 'healthScore': {
      const score = extractionData.healthScore || 0;
      const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : score >= 20 ? 'D' : 'F';
      svg = generateHealthScoreCard({ score, grade, shopName, productCount: products.length });
      break;
    }
    case 'improvement': {
      const recordsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'improvement-records'));
      const records = recordsRaw ? JSON.parse(recordsRaw) : [];
      const latest = records[0] || {};
      svg = generateImprovementCard({
        shopName,
        improvements: latest.summary?.totalImprovements || 0,
        regressions: latest.summary?.totalRegressions || 0,
        topChanges: (latest.diffs || []).flatMap(d => d.changes || []).slice(0, 3),
      });
      break;
    }
    case 'milestone': {
      const milestone = url.searchParams.get('milestone') || 'SEO Score A';
      const description = url.searchParams.get('description') || 'Achieved excellence in SEO optimization';
      svg = generateMilestoneCard({ shopName, milestone, description });
      break;
    }
    case 'weeklyProgress': {
      const digestRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'last-weekly-digest'));
      const digest = digestRaw ? JSON.parse(digestRaw) : {};
      svg = generateWeeklyProgressCard({
        shopName,
        scoreBefore: digest.previousScore || 0,
        scoreAfter: digest.currentScore || 0,
        improvements: digest.improvements || 0,
      });
      break;
    }
    default:
      svg = generateHealthScoreCard({ score: 0, grade: 'F', shopName, productCount: 0 });
  }

  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

/* ─── Utilities ───────────────────────────────────────────── */

function escSvg(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(str, max) {
  const s = String(str || '');
  return s.length > max ? s.substring(0, max - 1) + '…' : s;
}
