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

import { isServiceBindingOrAdmin } from '../../workers/middleware.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../../config/app-brand.mjs';
import { TTL } from '../../config/ttl.mjs';
import { GSC_API, PAGESPEED_API } from '../../config/api-constants.mjs';
import { createLogger } from '../../platform/logger.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';
import { stampConsolidatedPayload } from '../../config/consolidated-cache.mjs';
import { OAuthIntegration } from '../../oauth/oauth-integration.mjs';
import { repairUserScopedTokenFromLegacy } from '../../oauth/user-token-repair.mjs';
import { userSiteId } from '../../workers/session.mjs';
import { fetchGSCData } from '../../extractors/gsc-fetcher.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'admin-enrichment' });

/** Extract recommendation bullet points from AI response text — same logic as user-cockpit. */
function _extractRecommendations(text) {
  if (!text) {
    return [];
  }
  const recs = [];
  const lines = text.split('\n');
  const pushRecommendation = (raw) => {
    const cleaned = String(raw || '')
      .replace(/^[\d]+[.)]\s*|^[-*•]\s*/, '')
      .trim();
    if (cleaned.length <= 10 || cleaned.length >= 500) {
      return;
    }
    const title = cleaned
      .replace(/^\*\*(.+?)\*\*\s*[-–—:]?\s*/, '$1 — ')
      .replace(/\s*[-–—]\s*$/, '')
      .trim();
    recs.push({
      id: `ai-rec-${recs.length + 1}`,
      title: title.length > 120 ? title.slice(0, 117) + '…' : title,
      explanation: cleaned,
      priority: recs.length < 1 ? 'critical' : recs.length < 3 ? 'high' : 'medium',
      complexity: 'medium',
      timeToImplement: '30-60 min',
    });
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^[\d]+[.)]\s|^[-*•]\s/.test(trimmed)) {
      pushRecommendation(trimmed);
    }
  }

  if (recs.length === 0) {
    const compact = text.replace(/\s+/g, ' ').trim();
    const inlineMatches = compact.match(/\d+[.)]\s*[^]+?(?=(?:\s+\d+[.)]\s*)|$)/g) || [];
    for (const chunk of inlineMatches) {
      pushRecommendation(chunk);
      if (recs.length >= 10) {
        break;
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

  // 1. AI Welcome Enrichment
  try {
    const { logPlatformApiUsage } = await import('../../database/platform-api-tracker.mjs');
    const { createAiEngineClient } = await import('../../ai/ai-engine-client.mjs');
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

  // 2. PageSpeed Insights
  try {
    if (!env.PAGESPEED_API_KEY) {
      results.pagespeed = { skipped: true, reason: 'PAGESPEED_API_KEY not set' };
    } else {
      const { logPlatformApiUsage } = await import('../../database/platform-api-tracker.mjs');

      // Derive domain from KV prospect record (user's actual site), fall back to SITE_URL
      const prospect = await env.KV_ANALYTICS?.get(`prospect:${email}`, 'json').catch(() => null);
      const prospectDomain = prospect?.siteUrl || prospect?.domain || prospect?.gscProperty || null;
      const fallbackUrl = env.SITE_URL || PLATFORM_DEFAULTS.siteUrl.replace(/^https?:\/\//, '');
      const rawDomain = prospectDomain || fallbackUrl;
      const normalizedDomain = rawDomain
        .replace(/^(sc-domain:|https?:\/\/)/, '')
        .replace(/\/$/, '');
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

function _isObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function _arr(v) {
  return Array.isArray(v) ? v : [];
}

function _count(v) {
  return _arr(v).length;
}

function _normalizeGscSites(entries) {
  return _arr(entries)
    .filter((site) => site?.siteUrl && site.permissionLevel !== 'siteUnverifiedUser')
    .map((site) => ({
      siteUrl: site.siteUrl,
      permissionLevel: site.permissionLevel || null,
      domain: String(site.siteUrl)
        .replace(/^(sc-domain:|https?:\/\/)/, '')
        .replace(/\/$/, ''),
    }));
}

function _summarizeConsolidated(raw) {
  const data = _isObject(raw?.data) ? raw.data : _isObject(raw) ? raw : null;
  const summary = data?.summary || data?.gscSummary || null;
  const gsc = data?.gsc || null;
  const gscMeta = _isObject(gsc?._meta) ? gsc._meta : null;
  const queryDiagnostics = _arr(gscMeta?.queryDiagnostics).map((entry) => ({
    dimension: entry?.dimension || null,
    status: entry?.status || null,
    rows: Number.isFinite(entry?.rows) ? entry.rows : 0,
    httpStatus: Number.isFinite(entry?.httpStatus) ? entry.httpStatus : null,
    failureClass: entry?.failureClass || null,
    reason: typeof entry?.reason === 'string' ? entry.reason : null,
  }));

  return {
    present: Boolean(raw),
    dataPresent: Boolean(data),
    summaryPresent: Boolean(summary),
    queriesCount: _count(gsc?.queries || data?.queries || data?.topQueries),
    pagesCount: _count(gsc?.pages || data?.pages || data?.topPages),
    dailyTotalsCount: _count(gsc?.dailyTotals || data?.dailyTotals),
    queryPagePairs: _count(gsc?.queryPageMap || data?.queryPageMap),
    gscMeta: gscMeta
      ? {
        complete: gscMeta.complete !== false,
        missingDimensions: _arr(gscMeta.missingDimensions),
        fetchedAt: gscMeta.fetchedAt || null,
        queryCount: Number.isFinite(gscMeta.queryCount) ? gscMeta.queryCount : queryDiagnostics.length,
        failureCount: Number.isFinite(gscMeta.failureCount)
          ? gscMeta.failureCount
          : _arr(gscMeta.missingDimensions).length,
        allDimensionsFailed: gscMeta.allDimensionsFailed === true,
        queryDiagnostics,
      }
      : null,
  };
}

function _buildVariantCoverage(availableSites, hintDomain = '') {
  const normalizedHint = String(hintDomain || '')
    .replace(/^www\./, '')
    .toLowerCase();
  const siteUrls = new Set(_arr(availableSites).map((s) => String(s.siteUrl || '').toLowerCase()));
  const hasDomainProperty = siteUrls.has(`sc-domain:${normalizedHint}`);
  const hasHttpsRoot =
    siteUrls.has(`https://${normalizedHint}/`) || siteUrls.has(`https://${normalizedHint}`);
  const hasHttpsWww =
    siteUrls.has(`https://www.${normalizedHint}/`) || siteUrls.has(`https://www.${normalizedHint}`);
  const hasHttpRoot =
    siteUrls.has(`http://${normalizedHint}/`) || siteUrls.has(`http://${normalizedHint}`);
  const hasHttpWww =
    siteUrls.has(`http://www.${normalizedHint}/`) || siteUrls.has(`http://www.${normalizedHint}`);
  return {
    domain: normalizedHint || null,
    hasDomainProperty,
    hasHttpsRoot,
    hasHttpsWww,
    hasHttpRoot,
    hasHttpWww,
  };
}

export async function handleAdminMyDiagnostic(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const env = c.env;
  const tenant = c.get('tenant');
  let body = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }

  const email = String(body?.email || '').trim();
  if (!email || !email.includes('@')) {
    return c.json({ error: 'email is required' }, 400);
  }

  const requestedSiteUrl = String(body?.siteUrl || '').trim() || null;
  const forceRefresh = body?.forceRefresh === true || body?.forceRefresh === 'true';
  const switchSite = body?.switchSite === true || body?.switchSite === 'true';
  const daysRaw = parseInt(String(body?.days || '90'), 10);
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 7), 365) : 90;

  const userKvPrefix = `user:${email}`;
  const consolidatedKey = `${userKvPrefix}:latest-consolidated`;
  const selectedSiteKey = `${userKvPrefix}:selected-site`;
  const availableSitesKey = `${userKvPrefix}:available-sites`;
  const userTokenKey = `${userKvPrefix}:oauth:gsc:tokens`;
  const legacyTokenKey = `${tenant?.siteId}:oauth:gsc:tokens`;

  const selectedBefore = await env.KV_ANALYTICS.get(selectedSiteKey).catch(() => null);
  const cachedAvailableSites = await env.KV_ANALYTICS.get(availableSitesKey, 'json').catch(
    () => null
  );
  const userTokenRaw = await env.KV_ANALYTICS.get(userTokenKey).catch(() => null);
  const legacyTokenRaw = await env.KV_ANALYTICS.get(legacyTokenKey).catch(() => null);
  let userTokenShape = null;
  if (userTokenRaw) {
    try {
      const parsed = JSON.parse(userTokenRaw);
      const nestedTokens = parsed?.tokens;
      userTokenShape = {
        topLevelKeys: Object.keys(parsed || {}),
        encryptedTokensType: typeof parsed?.encryptedTokens,
        tokensType: typeof nestedTokens,
        nestedTokenKeys:
          nestedTokens && typeof nestedTokens === 'object' ? Object.keys(nestedTokens) : [],
      };
    } catch {
      userTokenShape = {
        parseError: true,
        rawPrefix: String(userTokenRaw).slice(0, 32),
      };
    }
  }

  const userTenant = tenant?.withSiteId ? tenant.withSiteId(userSiteId(email)) : tenant;
  const oauth = new OAuthIntegration(env, userTenant);
  let accessToken = null;
  let accessTokenError = null;
  let repairAttempted = false;
  let repairResult = { repaired: false, reason: 'not_attempted' };
  try {
    accessToken = await oauth.getAccessToken('gsc');
  } catch (err) {
    accessTokenError = err?.message || 'unknown_error';
  }

  if (!accessToken) {
    repairAttempted = true;
    repairResult = await repairUserScopedTokenFromLegacy(env, {
      tenantSiteId: tenant?.siteId,
      email,
      provider: 'gsc',
    }).catch(() => ({ repaired: false, reason: 'repair_failed' }));

    if (repairResult.repaired) {
      try {
        accessToken = await oauth.getAccessToken('gsc');
      } catch (retryErr) {
        accessTokenError = retryErr?.message || accessTokenError || 'retry_failed';
      }
    }
  }

  const tokenStatus = await oauth.getStatus('gsc').catch(() => ({ connected: false }));

  let availableSites = [];
  let availableSitesSource = 'none';
  if (accessToken) {
    try {
      const resp = await fetch(GSC_API.BASE_URL, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        availableSites = _normalizeGscSites(data?.siteEntry || []);
        availableSitesSource = 'live-gsc';
      }
    } catch {
      availableSites = [];
    }
  }

  if (availableSites.length === 0 && Array.isArray(cachedAvailableSites)) {
    availableSites = _normalizeGscSites(cachedAvailableSites);
    if (availableSites.length > 0) {
      availableSitesSource = 'cached-kv';
    }
  }

  if (availableSites.length > 0) {
    await env.KV_ANALYTICS.put(availableSitesKey, JSON.stringify(availableSites), {
      expirationTtl: TTL.OAUTH_TOKEN,
    }).catch(() => { });
  }

  let selectedResolved = requestedSiteUrl || selectedBefore || null;
  if (!selectedResolved && availableSites.length === 1) {
    selectedResolved = availableSites[0].siteUrl;
  }

  if (switchSite && selectedResolved) {
    await env.KV_ANALYTICS.put(selectedSiteKey, selectedResolved, {
      expirationTtl: TTL.OAUTH_TOKEN,
    }).catch(() => { });
  }

  const beforeRaw = await env.KV_ANALYTICS.get(consolidatedKey, 'json').catch(() => null);
  const beforeSummary = _summarizeConsolidated(beforeRaw);

  let refreshTriggered = false;
  let refreshError = null;
  let refreshOutcome = forceRefresh ? 'not-run' : 'not-requested';
  let refreshProbe = null;

  if (forceRefresh) {
    if (!accessToken) {
      refreshOutcome = 'auth-fail';
      refreshError = 'access_token_unavailable';
    } else if (!selectedResolved) {
      refreshOutcome = 'site-fail';
      refreshError = 'site_not_resolved';
    } else {
      try {
        const consolidatedData = await fetchGSCData(selectedResolved, accessToken, days, env);
        refreshProbe = _summarizeConsolidated({ data: consolidatedData });
        const allDimensionsFailed = refreshProbe?.gscMeta?.allDimensionsFailed === true;

        if (allDimensionsFailed) {
          refreshOutcome = 'hard-fail';
          refreshError = 'all_gsc_dimensions_failed';
        } else {
          // Phase C2/C3: stamp schema version on the user-scoped consolidated
          // payload so the cockpit reader can evict legacy payloads.
          await env.KV_ANALYTICS.put(
            consolidatedKey,
            JSON.stringify(
              stampConsolidatedPayload(
                {
                  data: consolidatedData,
                  cachedAt: Date.now(),
                  siteUrl: selectedResolved,
                  days,
                },
                { source: 'admin-enrichment:forceRefresh' }
              )
            ),
            { expirationTtl: TTL.CONSOLIDATED_DATA }
          );
          refreshTriggered = true;
          refreshOutcome = refreshProbe?.gscMeta?.complete === false ? 'partial' : 'success';
        }
      } catch (err) {
        refreshOutcome = 'hard-fail';
        refreshError = err?.message || 'refresh failed';
      }
    }
  }

  const afterRaw = await env.KV_ANALYTICS.get(consolidatedKey, 'json').catch(() => null);
  const afterSummary = _summarizeConsolidated(afterRaw);

  const domainHint = (selectedResolved || selectedBefore || env.SITE_URL || '')
    .replace(/^(sc-domain:|https?:\/\/)/, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '');

  return c.json({
    email,
    checkedAt: new Date().toISOString(),
    auth: {
      hasAccessToken: Boolean(accessToken),
      accessTokenError,
      tokenDiagnostics: {
        userTokenKey,
        userTokenPresent: Boolean(userTokenRaw),
        userTokenShape,
        legacyTokenKey,
        legacyTokenPresent: Boolean(legacyTokenRaw),
        repairAttempted,
        repairResult,
        tokenStatus,
      },
      authBypassSupported: false,
    },
    siteSelection: {
      selectedBefore,
      selectedResolved,
      switched: Boolean(switchSite && selectedResolved),
      availableSitesCount: availableSites.length,
      availableSitesSource,
      availableSites,
      variantCoverage: _buildVariantCoverage(availableSites, domainHint),
    },
    refresh: {
      requested: forceRefresh,
      triggered: refreshTriggered,
      outcome: refreshOutcome,
      days,
      error: refreshError,
      probe: refreshProbe,
    },
    counters: {
      before: beforeSummary,
      after: afterSummary,
      delta: {
        queries: afterSummary.queriesCount - beforeSummary.queriesCount,
        pages: afterSummary.pagesCount - beforeSummary.pagesCount,
        dailyTotals: afterSummary.dailyTotalsCount - beforeSummary.dailyTotalsCount,
      },
    },
  });
}
