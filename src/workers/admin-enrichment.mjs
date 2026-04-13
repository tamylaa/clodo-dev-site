/**
 * Admin Enrichment Trigger — POST /admin/enrich
 *
 * Re-runs the platform-paid first-connect enrichment pipeline for a given
 * user email:
 *   1. AI Engine welcome analysis  (uses company AI key)
 *   2. PageSpeed Insights test      (uses company PSI key)
 *
 * Both results are written to KV and the costs logged to D1.
 *
 * Usage:
 *   curl -X POST https://visibility.clodo.dev/admin/enrich \
 *     -H "Authorization: Bearer $ADMIN_TOKEN" \
 *     -H "Content-Type: application/json" \
 *     -d '{"email":"clodoprod@gmail.com"}'
 *
 * Protected by ADMIN_TOKEN.
 */

import { isServiceBindingOrAdmin } from './middleware.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { TTL } from '../config/ttl.mjs';
import { PAGESPEED_API } from '../config/api-constants.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'admin-enrichment' });

/** Extract recommendation bullet points from AI response text — same logic as user-cockpit. */
function _extractRecommendations(text) {
  if (!text) {
    return [];
  }
  const recs = [];
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^[\d]+[.)]\s|^[-*•]\s/.test(trimmed)) {
      const cleaned = trimmed.replace(/^[\d]+[.)]\s*|^[-*•]\s*/, '').trim();
      const title = cleaned
        .replace(/^\*\*(.+?)\*\*\s*[-–—:]?\s*/, '$1 — ')
        .replace(/\s*[-–—]\s*$/, '')
        .trim();
      if (cleaned.length > 10 && cleaned.length < 500) {
        recs.push({
          id: `ai-rec-${recs.length + 1}`,
          title: title.length > 120 ? title.slice(0, 117) + '…' : title,
          explanation: cleaned,
          priority: recs.length < 1 ? 'critical' : recs.length < 3 ? 'high' : 'medium',
          complexity: 'medium',
          timeToImplement: '30-60 min',
        });
      }
    }
  }
  return recs.slice(0, 10);
}

function _extractHeadline(text) {
  if (!text) {
    return null;
  }
  const first = text.split('\n').filter((l) => l.trim())[0];
  return (
    first
      ?.replace(/^[#*\-\s]+/, '')
      .replace(/\*+$/, '')
      .trim()
      .slice(0, 200) || null
  );
}

export async function handleAdminEnrich(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const env = c.env;
  let email;
  try {
    const body = await c.req.json();
    email = body.email;
  } catch {
    return c.json({ error: 'Missing JSON body with email' }, 400);
  }
  if (!email) {
    return c.json({ error: 'email is required' }, 400);
  }

  const results = {
    email,
    timestamp: new Date().toISOString(),
    ai: null,
    pagespeed: null,
    errors: [],
  };
  const userKvPrefix = `user:${email}`;

  // ── 1. AI Welcome Enrichment ────────────────────────────────────────────
  try {
    const { logPlatformApiUsage } = await import('../database/platform-api-tracker.mjs');
    const { createAiEngineClient } = await import('../ai/ai-engine-client.mjs');
    const aiEngine = createAiEngineClient(env);

    if (!aiEngine?.enabled) {
      results.ai = { skipped: true, reason: 'AI Engine not enabled or not configured' };
    } else {
      // Try to find cached consolidated data for this user
      const cached = await env.KV_ANALYTICS.get(`${userKvPrefix}:latest-consolidated`, 'json');

      let prompt;
      if (cached?.data) {
        const summary = cached.data.summary || cached.data.gscSummary || {};
        const topQueries = (cached.data.queries || cached.data.topQueries || []).slice(0, 15);
        prompt =
          `Welcome analysis for a new user. Their site has ${summary.totalClicks || 0} clicks, ` +
          `${summary.totalImpressions || 0} impressions, avg position ${(summary.avgPosition || 0).toFixed(1)} ` +
          `over 90 days. Top keywords: ${topQueries.map((q) => q.query).join(', ')}. ` +
          `Provide: 1) A warm, encouraging one-sentence headline. 2) Top 3 quick wins. 3) One thing they're doing well.`;
      } else {
        prompt =
          `Welcome analysis for a new user who just connected their Google Search Console. ` +
          `We don't have their data yet. Provide: 1) A warm, encouraging one-sentence headline about getting started. ` +
          `2) Top 3 things to check first in Search Console. 3) One encouraging note about taking the first step.`;
      }

      const aiResponse = await aiEngine.converse(prompt, { role: 'seo-analyst' });

      if (aiResponse?.response) {
        await env.KV_ANALYTICS.put(
          `${userKvPrefix}:latest-ai-result`,
          JSON.stringify({
            timestamp: new Date().toISOString(),
            response: aiResponse.response,
            source: 'platform-welcome',
            model: aiResponse.model || 'platform-ai',
            summary: _extractHeadline(aiResponse.response),
            recommendations: _extractRecommendations(aiResponse.response),
          }),
          { expirationTtl: TTL.AI_WELCOME_RESULT }
        );
        await logPlatformApiUsage(env.DB, email, 'ai_welcome', aiResponse.model || 'unknown', {
          tokensUsed: aiResponse.tokensUsed || 500,
          costEstimateUsd: 0.005,
          context: 'admin_enrich_trigger',
        });
        results.ai = {
          success: true,
          model: aiResponse.model || 'unknown',
          responsePreview: aiResponse.response.slice(0, 300),
          tokensUsed: aiResponse.tokensUsed || 'unknown',
          hadCachedData: Boolean(cached?.data),
        };
      } else {
        results.ai = { success: false, reason: 'AI returned empty response', raw: aiResponse };
      }
    }
  } catch (aiErr) {
    logger.error('[AdminEnrich] AI error:', aiErr.message);
    results.ai = { success: false, error: 'AI enrichment failed' };
    results.errors.push('AI: enrichment failed');
  }

  // ── 2. PageSpeed Insights ──────────────────────────────────────────────
  try {
    if (!env.PAGESPEED_API_KEY) {
      results.pagespeed = { skipped: true, reason: 'PAGESPEED_API_KEY not set' };
    } else {
      const { logPlatformApiUsage } = await import('../database/platform-api-tracker.mjs');

      // Derive domain from KV prospect record (user's actual site), fall back to SITE_URL
      const prospect = await env.KV_ANALYTICS?.get(`prospect:${email}`, 'json').catch(() => null);
      const prospectDomain = prospect?.siteUrl || prospect?.domain || prospect?.gscProperty || null;
      const fallbackUrl = env.SITE_URL || PLATFORM_DEFAULTS.siteUrl.replace(/^https?:\/\//, '');
      const rawDomain = prospectDomain || fallbackUrl;
      const normalizedDomain = rawDomain.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
      const testUrl = `https://${normalizedDomain}`;

      const psiUrl = `${PAGESPEED_API.BASE_URL}?url=${encodeURIComponent(testUrl)}&strategy=mobile&key=${env.PAGESPEED_API_KEY}`;
      const psiResp = await fetch(psiUrl);

      if (psiResp.ok) {
        const psiData = await psiResp.json();
        const lhr = psiData.lighthouseResult || {};
        const cats = lhr.categories || {};
        const pageSpeedResult = {
          timestamp: new Date().toISOString(),
          url: testUrl,
          strategy: 'mobile',
          scores: {
            performance: Math.round((cats.performance?.score || 0) * 100),
            accessibility: Math.round((cats.accessibility?.score || 0) * 100),
            bestPractices: Math.round((cats['best-practices']?.score || 0) * 100),
            seo: Math.round((cats.seo?.score || 0) * 100),
          },
          cwv: {
            lcp: lhr.audits?.['largest-contentful-paint']?.numericValue,
            fid: lhr.audits?.['max-potential-fid']?.numericValue,
            cls: lhr.audits?.['cumulative-layout-shift']?.numericValue,
            ttfb: lhr.audits?.['server-response-time']?.numericValue,
          },
          source: 'admin-enrich-trigger',
        };

        await env.KV_ANALYTICS.put(
          `user:${email}:latest-pagespeed`,
          JSON.stringify(pageSpeedResult),
          { expirationTtl: TTL.PAGESPEED_RESULT }
        );
        await logPlatformApiUsage(env.DB, email, 'pagespeed', 'pagespeed', {
          tokensUsed: 0,
          costEstimateUsd: 0,
          context: 'admin_enrich_trigger',
        });

        results.pagespeed = {
          success: true,
          scores: pageSpeedResult.scores,
          cwv: pageSpeedResult.cwv,
        };
      } else {
        const errorText = await psiResp.text();
        results.pagespeed = {
          success: false,
          status: psiResp.status,
          error: errorText.slice(0, 300),
        };
      }
    }
  } catch (psiErr) {
    results.pagespeed = { success: false, error: psiErr.message };
    results.errors.push(`PageSpeed: ${psiErr.message}`);
  }

  const allOk = results.ai?.success && results.pagespeed?.success;
  return c.json(results, allOk ? 200 : 207);
}
