/**
 * Auto-Generated Case Studies — Build social proof from improvement data.
 *
 * Automatically creates case study content from a shop's SEO improvement
 * journey. Uses improvement records, score history, and milestone data
 * to build compelling narratives.
 *
 * Output formats:
 *   - HTML (for blog/embed)
 *   - Markdown (for docs/sharing)
 *   - JSON (structured data for API consumers)
 *
 * @module marketing/case-studies
 */

import { shopKey } from '../auth/oauth.mjs';
import { KV_TTL } from '../config/constants.mjs';

/**
 * Generate a case study from a shop's improvement history.
 * @param {string} shop
 * @param {object} env
 * @returns {Promise<object>} Case study data
 */
export async function generateCaseStudy(shop, env) {
  // Load improvement records
  const recordsRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'improvement-records'));
  const records = recordsRaw ? JSON.parse(recordsRaw) : [];

  // Load extraction data for current state
  const extractionRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-data'));
  const data = extractionRaw ? JSON.parse(extractionRaw) : {};

  // Load score history
  const scoreHistoryRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'score-history'));
  const scoreHistory = scoreHistoryRaw ? JSON.parse(scoreHistoryRaw) : [];

  const shopName = shop.replace('.myshopify.com', '');
  const currentScore = data.healthScore || 0;
  const productCount = (data.products || []).length;

  // Calculate journey metrics
  const totalImprovements = records.reduce((s, r) => s + (r.summary?.totalImprovements || 0), 0);
  const firstRecordDate = records.length > 0 ? records[records.length - 1].recordedAt : null;
  const daysSinceStart = firstRecordDate
    ? Math.ceil((Date.now() - new Date(firstRecordDate).getTime()) / (86400 * 1000))
    : 0;

  const initialScore = scoreHistory.length > 0 ? scoreHistory[scoreHistory.length - 1]?.score : currentScore;
  const scoreImprovement = currentScore - initialScore;

  const caseStudy = {
    generatedAt: new Date().toISOString(),
    shop: shopName,
    title: `How ${shopName} Improved Their SEO Score by ${scoreImprovement} Points`,
    summary: `${shopName} used SHOPIFI SEO to analyze ${productCount} products and make ${totalImprovements} SEO improvements over ${daysSinceStart} days.`,
    metrics: {
      initialScore,
      currentScore,
      scoreImprovement,
      totalImprovements,
      productCount,
      daysSinceStart,
      recordCount: records.length,
    },
    highlights: extractHighlights(records),
    timeline: buildTimeline(records, scoreHistory),
  };

  // Store case study
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'case-study'),
    JSON.stringify(caseStudy),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  return caseStudy;
}

function extractHighlights(records) {
  const highlights = [];

  for (const record of records.slice(0, 20)) {
    for (const diff of record.diffs || []) {
      for (const change of diff.changes || []) {
        if (change.improved) {
          highlights.push({
            product: diff.title,
            field: change.field,
            before: change.before,
            after: change.after,
            date: record.recordedAt,
          });
        }
      }
    }
  }

  // Return best 5 highlights
  return highlights.slice(0, 5);
}

function buildTimeline(records, scoreHistory) {
  const timeline = [];

  // Add score milestones
  for (const entry of scoreHistory) {
    if (entry.score >= 80 || entry.score >= 60 || entry.score >= 40) {
      timeline.push({
        type: 'milestone',
        date: entry.date,
        description: `Reached SEO score of ${entry.score}`,
      });
    }
  }

  // Add significant improvement records
  for (const record of records.slice(0, 10)) {
    if ((record.summary?.totalImprovements || 0) >= 3) {
      timeline.push({
        type: 'improvement',
        date: record.recordedAt,
        description: `Made ${record.summary.totalImprovements} SEO improvements`,
      });
    }
  }

  timeline.sort((a, b) => new Date(a.date) - new Date(b.date));
  return timeline.slice(0, 10);
}

/**
 * Render case study as HTML.
 */
export function renderCaseStudyHtml(caseStudy) {
  const { title, summary, metrics, highlights } = caseStudy;

  const highlightsList = highlights.map(h => `
    <li><strong>${escHtml(h.product)}</strong>: ${escHtml(h.field)} improved from 
    "${escHtml(String(h.before))}" to "${escHtml(String(h.after))}"</li>
  `).join('');

  return `
    <article class="case-study">
      <h1>${escHtml(title)}</h1>
      <p class="summary">${escHtml(summary)}</p>
      <div class="metrics">
        <div class="metric"><span class="value">${metrics.scoreImprovement}</span><span class="label">Score Improvement</span></div>
        <div class="metric"><span class="value">${metrics.totalImprovements}</span><span class="label">SEO Fixes Made</span></div>
        <div class="metric"><span class="value">${metrics.daysSinceStart}</span><span class="label">Days</span></div>
        <div class="metric"><span class="value">${metrics.productCount}</span><span class="label">Products Analyzed</span></div>
      </div>
      <h2>Key Improvements</h2>
      <ul>${highlightsList}</ul>
    </article>
  `;
}

/**
 * Handle case study API request.
 */
export async function handleCaseStudy(shop, env) {
  const study = await generateCaseStudy(shop, env);
  return new Response(JSON.stringify(study), {
    headers: { 'Content-Type': 'application/json' },
  });
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
