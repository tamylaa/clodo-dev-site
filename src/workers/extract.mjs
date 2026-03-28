/**
 * Data Extraction Handler
 * Orchestrates extraction from all analytics sources
 */

import { extractGoogleSearchConsole } from '../extractors/gsc.mjs';
import { extractBingWebmaster } from '../extractors/bing.mjs';
import { extractCloudflareAnalytics } from '../extractors/cloudflare.mjs';
import { extractShopifyData } from '../extractors/shopify.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { GSC_API } from '../config/api-constants.mjs';
import { getCircuitBreaker } from '../utils/circuit-breaker.mjs';
import { persistKeywordPositions } from '../database/rank-tracker.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'extract', logInTest: true });


export async function extractData(env, options = {}, tenant = null) {
  const results = {};
  const tag = tenant ? `[Extract:${tenant.siteId}]` : '[Extract]';
  const incremental = options.incremental !== false; // default to incremental

  // GSC: Extract with circuit breaker protection.
  // If GSC has failed 3 consecutive runs, the circuit opens and extraction is
  // skipped for 5 minutes to avoid hammering Google and wasting quota.
  const gscBreaker = getCircuitBreaker('gsc-api', {
    threshold: 3,
    resetTimeoutMs: 5 * 60 * 1000, // 5-minute cooldown between probes
    isFailure: (result) => {
      if (result instanceof Error) {
        // Don't trip on credential/auth errors � those need immediate attention, not backoff
        const msg = result.message || '';
        if (/40[13]|unauthorized|forbidden|invalid.?grant/i.test(msg)) { return false; }
        return true;
      }
      if (result && typeof result.status === 'number') {
        // Only trip on server errors and rate limits, not client auth errors
        return result.status >= 500 || result.status === 429;
      }
      return false;
    },
  });

  // GSC: Extract with full window for aggregate queries, delta for date-series.
  // When incremental=true (default for daily cron), date-series queries use a 7-day
  // window which gives better granularity within row limits. The merge-with-history
  // step fills in the complete time-series from R2 storage.
  try {
    const mode = incremental ? 'incremental date-series' : 'full window';
    logger.info(`${tag} Extracting Google Search Console data (${mode})...`);
    results.gsc = await gscBreaker.execute(
      () => extractGoogleSearchConsole(env, { incremental }),
      // Fallback when circuit is OPEN: return degraded result so pipeline continues
      () => {
        logger.warn(`${tag} GSC circuit OPEN � skipping extraction, using cached data`);
        return {
          error: 'circuit-open',
          timestamp: new Date().toISOString(),
          date: new Date().toISOString().split('T')[0],
          period: {},
          dateSeriesPeriod: {},
          incremental: false,
          queries: [],
          pages: [],
          dailyTotals: [],
          queryPageMap: [],
          queryCountryMap: [],
          queryDeviceMap: [],
          queryDateSeries: [],
          pageCountryMap: [],
          pageDeviceMap: [],
          pageDateSeries: [],
          searchAppearance: [],
          errors: [{ source: 'circuit-breaker', error: 'GSC circuit OPEN � extraction skipped' }],
        };
      }
    );
    logger.info(`${tag} ✓ GSC: ${results.gsc.queries?.length || 0} queries, ${results.gsc.dailyTotals?.length || 0} days (${results.gsc.period?.startDate} → ${results.gsc.period?.endDate})`);
  } catch (error) {
    logger.error(`${tag} GSC extraction failed:`, error);
    results.gsc = { error: error.message };
  }

  try {
    logger.info(`${tag} Extracting Bing Webmaster data...`);
    results.bing = await extractBingWebmaster(env);
    logger.info(`${tag} ✓ Bing extraction complete`);
  } catch (error) {
    logger.error(`${tag} Bing extraction failed:`, error);
    results.bing = { error: error.message };
  }

  try {
    logger.info(`${tag} Extracting Cloudflare Analytics...`);
    results.cloudflare = await extractCloudflareAnalytics(env);
    logger.info(`${tag} ✓ Cloudflare extraction complete`);
  } catch (error) {
    logger.error(`${tag} Cloudflare extraction failed:`, error);
    results.cloudflare = { error: error.message };
  }

  // Shopify: Extract if configured
  try {
    logger.info(`${tag} Extracting Shopify data...`);
    results.shopify = await extractShopifyData(env);
    if (results.shopify) {
      logger.info(`${tag} ✓ Shopify: ${results.shopify.products?.length || 0} products, ${results.shopify.collections?.length || 0} collections`);
    } else {
      logger.info(`${tag} ⊘ Shopify not configured, skipped`);
    }
  } catch (error) {
    logger.error(`${tag} Shopify extraction failed:`, error);
    results.shopify = { error: error.message };
  }

  // -- Platform Adapter extraction (Firebase/GA4, Vercel, Netlify) -----
  // These use the platform registry for lazy-loading and credential resolution.
  try {
    const { createPlatformRegistry } = await import('../platforms/registry.mjs');
    const registry = createPlatformRegistry();

    // Resolve user settings for credential mapping
    const siteId = tenant?.siteId || env.SITE_ID;
    let userSettings = {};
    if (siteId && env.KV_ANALYTICS) {
      try {
        const raw = await env.KV_ANALYTICS.get(`user-settings:${siteId}:admin`, 'json');
        if (raw) { userSettings = raw; }
      } catch { /* settings not available � adapters will be skipped */ }
    }

    // Extract from all user-configured platform adapters
    const adapterResults = await registry.extractConnected(env, userSettings, {
      platforms: ['firebase', 'vercel', 'netlify'],
      days: 30,
    });

    for (const [platformId, result] of adapterResults) {
      if (result.success) {
        results[platformId] = result.data;
        logger.info(`${tag} ? ${platformId} adapter extraction complete`);
      } else {
        logger.warn(`${tag} ${platformId} adapter failed:`, result.errors?.[0]?.message);
        results[platformId] = { error: result.errors?.[0]?.message || 'Extraction failed' };
      }
    }
  } catch (error) {
    logger.warn(`${tag} Platform adapter extraction failed (non-fatal):`, error.message);
  }

  // Store raw data to R2 for historical time-series analysis
  if (env.R2_ANALYTICS) {
    const timestamp = new Date().toISOString();
    await storeRawDataToR2(env.R2_ANALYTICS, results, timestamp, tenant);
  }

  // Persist keyword positions to D1 for long-term rank tracking
  if (env.DB && results.gsc?.queries?.length) {
    const siteId = tenant?.siteId || env.SITE_ID || 'default';
    const dateKey = new Date().toISOString().split('T')[0];
    persistKeywordPositions(env.DB, siteId, dateKey, results.gsc.queries).catch((err) => {
      logger.warn('[Extract] D1 rank persist failed (non-fatal):', err.message);
    });
  }

  return results;
}

async function storeRawDataToR2(r2Bucket, results, timestamp, tenant = null) {
  // Helper: prefix R2 key with tenant siteId when in multi-tenant mode
  const r2Put = tenant
    ? (key, value, opts) => tenant.r2Put(key, value, opts)
    : (key, value, opts) => r2Bucket.put(key, value, opts);

  try {
    const dateKey = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

    // Store GSC data as optimized JSON objects
    if (results.gsc && !results.gsc.error) {
      // Store ACTUAL per-day data from dailyTotals (from GSC date dimension).
      // Each file uses { date, clicks, impressions, ctr, position } matching
      // what delta-merger's mergeGSCData() expects.
      if (results.gsc.dailyTotals && results.gsc.dailyTotals.length > 0) {
        // Write per-day files in parallel batches of 10
        const days = results.gsc.dailyTotals;
        const batchSize = 10;
        for (let i = 0; i < days.length; i += batchSize) {
          await Promise.allSettled(
            days.slice(i, i + batchSize).map(day =>
              r2Put(
                `gsc/daily/${day.date}.json`,
                JSON.stringify({
                  date: day.date,
                  clicks: day.clicks || 0,
                  impressions: day.impressions || 0,
                  ctr: day.ctr || 0,
                  position: day.position || 0,
                  extractedAt: timestamp
                }),
                { httpMetadata: { contentType: 'application/json', cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}` } }
              )
            )
          );
        }
      } else {
        // Fallback: store today's aggregate as a single daily file
        const gscMetrics = {
          date: dateKey,
          clicks: results.gsc.queries?.reduce((sum, q) => sum + q.clicks, 0) || 0,
          impressions: results.gsc.queries?.reduce((sum, q) => sum + q.impressions, 0) || 0,
          ctr: (() => {
            const totalImp = results.gsc.queries?.reduce((sum, q) => sum + q.impressions, 0) || 0;
            const totalClk = results.gsc.queries?.reduce((sum, q) => sum + q.clicks, 0) || 0;
            return totalImp > 0 ? totalClk / totalImp : 0;
          })(),
          position: (() => {
            const totalImp = results.gsc.queries?.reduce((sum, q) => sum + q.impressions, 0) || 0;
            return totalImp > 0
              ? results.gsc.queries.reduce((sum, q) => sum + q.position * (q.impressions || 0), 0) / totalImp
              : 0;
          })(),
          queryCount: results.gsc.queries?.length || 0,
          pageCount: results.gsc.pages?.length || 0,
          extractedAt: timestamp
        };

        await r2Put(
          `gsc/daily/${dateKey}.json`,
          JSON.stringify(gscMetrics),
          { httpMetadata: { contentType: 'application/json', cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}` } }
        );
      }

      // Store detailed query data (compressed for storage efficiency)
      if (results.gsc.queries && results.gsc.queries.length > 0) {
        const queryData = {
          date: results.gsc.date,
          queries: results.gsc.queries.slice(0, GSC_API.ROW_LIMITS.SEARCH_APPEARANCE), // Limit to top 1000 queries
          extractedAt: timestamp
        };

        await r2Put(
          `gsc/queries/${dateKey}.json`,
          JSON.stringify(queryData),
          {
            httpMetadata: {
              contentType: 'application/json',
              cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}` // 24 hours
            }
          }
        );
      }

      // Store page performance data
      if (results.gsc.pages && results.gsc.pages.length > 0) {
        const pageData = {
          date: results.gsc.date,
          pages: results.gsc.pages.slice(0, 500), // Limit to top 500 pages
          extractedAt: timestamp
        };

        await r2Put(
          `gsc/pages/${dateKey}.json`,
          JSON.stringify(pageData),
          {
            httpMetadata: {
              contentType: 'application/json',
              cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}`
            }
          }
        );
      }

      // Store multi-dimensional datasets for historical analysis
      const multiDimSets = [
        { key: 'query-page', data: results.gsc.queryPageMap },
        { key: 'query-country', data: results.gsc.queryCountryMap },
        { key: 'query-device', data: results.gsc.queryDeviceMap },
        { key: 'page-country', data: results.gsc.pageCountryMap },
        { key: 'page-device', data: results.gsc.pageDeviceMap },
        { key: 'search-appearance', data: results.gsc.searchAppearance }
      ];

      for (const { key, data } of multiDimSets) {
        if (data && data.length > 0) {
          await r2Put(
            `gsc/${key}/${dateKey}.json`,
            JSON.stringify({ date: results.gsc.date, data, extractedAt: timestamp }),
            { httpMetadata: { contentType: 'application/json', cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}` } }
          );
        }
      }
    }

    // Store Cloudflare data
    if (results.cloudflare && !results.cloudflare.error) {
      const cfData = {
        date: dateKey,
        traffic: results.cloudflare.traffic || {},
        dailyTraffic: results.cloudflare.dailyTraffic || [],
        topPages: results.cloudflare.topPages || [],
        topCountries: results.cloudflare.topCountries || [],
        cacheStats: results.cloudflare.cacheStats || {},
        extractedAt: timestamp
      };

      await r2Put(
        `cloudflare/daily/${dateKey}.json`,
        JSON.stringify(cfData),
        {
          httpMetadata: {
            contentType: 'application/json',
            cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}`
          }
        }
      );
    }

    // Store Bing data
    if (results.bing && !results.bing.error) {
      const bingData = {
        date: dateKey,
        queries: results.bing.queries || [],
        pages: results.bing.pages || [],
        traffic: results.bing.traffic || {},
        extractedAt: timestamp
      };

      await r2Put(
        `bing/daily/${dateKey}.json`,
        JSON.stringify(bingData),
        {
          httpMetadata: {
            contentType: 'application/json',
            cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}`
          }
        }
      );
    }

    // Store Shopify data
    if (results.shopify && !results.shopify.error) {
      const shopifyData = {
        date: dateKey,
        shopDomain: results.shopify.shopDomain || '',
        products: results.shopify.products || [],
        collections: results.shopify.collections || [],
        pages: results.shopify.pages || [],
        blogPosts: results.shopify.blogPosts || [],
        stats: results.shopify.stats || {},
        extractedAt: timestamp
      };

      await r2Put(
        `shopify/daily/${dateKey}.json`,
        JSON.stringify(shopifyData),
        {
          httpMetadata: {
            contentType: 'application/json',
            cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}`
          }
        }
      );
    }

    // Store platform adapter data (Firebase/GA4, Vercel, Netlify)
    for (const platformId of ['firebase', 'vercel', 'netlify']) {
      if (results[platformId] && !results[platformId].error) {
        await r2Put(
          `${platformId}/daily/${dateKey}.json`,
          JSON.stringify({ date: dateKey, ...results[platformId], extractedAt: timestamp }),
          { httpMetadata: { contentType: 'application/json', cacheControl: `max-age=${TTL.R2_CACHE_MAX_AGE}` } }
        );
      }
    }

    logger.info('[Extract] Raw data stored in R2 object storage');
  } catch (error) {
    logger.error('[Extract] Failed to store raw data to R2:', error);
    // Don't throw - storage failure shouldn't break extraction
  }
}

export async function handleExtractRequest(request, env, tenant = null) {
  // Scoped KV helpers
  const _kvGet = tenant ? (k, t) => tenant.kvGet(k, t) : (k, t) => env.KV_ANALYTICS.get(k, t);
  const _kvPut = tenant ? (k, v, o) => tenant.kvPut(k, v, o) : (k, v, o) => env.KV_ANALYTICS.put(k, v, o);

  try {
    const body = await request.json().catch(() => ({}));
    const source = body.source || 'all';
    const forceRefresh = body.forceRefresh || false;

    logger.info(`[Extract] Starting extraction - source: ${source}, force: ${forceRefresh}`);

    // Check if recent extraction exists (unless forcing refresh)
    if (!forceRefresh) {
      const cached = await _kvGet('last-extraction-time');
      if (cached) {
        const lastTime = new Date(cached);
        const hoursSince = (new Date() - lastTime) / TTL_MS.ONE_HOUR;

        if (hoursSince < 2) {
          logger.info(`[Extract] Using cached data from ${hoursSince.toFixed(1)} hours ago`);
          return new Response(JSON.stringify({
            success: true,
            fromCache: true,
            lastExtractionTime: cached,
            message: 'Using recent cached data'
          }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
      }
    }

    const results = {};
    const startTime = Date.now();

    // Extract from requested sources � uses circuit breaker + incremental mode
    // to match the cron pipeline protections
    const gscBreaker = getCircuitBreaker('gsc-api', {
      threshold: 3,
      resetTimeoutMs: 5 * 60 * 1000,
      isFailure: (result) => {
        if (result instanceof Error) {
          if (/40[13]|unauthorized|forbidden|invalid.?grant/i.test(result.message || '')) { return false; }
          return true;
        }
        if (result && typeof result.status === 'number') {
          return result.status >= 500 || result.status === 429;
        }
        return false;
      },
    });

    if (source === 'all' || source === 'gsc') {
      try {
        logger.info('[Extract] Extracting Google Search Console data...');
        results.gsc = await gscBreaker.execute(
          () => extractGoogleSearchConsole(env, { incremental: !forceRefresh }),
          () => {
            logger.warn('[Extract] GSC circuit OPEN � skipping API extraction');
            return {
              error: 'circuit-open', queries: [], pages: [], dailyTotals: [],
              period: {}, dateSeriesPeriod: {}, incremental: false,
              queryPageMap: [], queryCountryMap: [], queryDeviceMap: [],
              queryDateSeries: [], pageCountryMap: [], pageDeviceMap: [],
              pageDateSeries: [], searchAppearance: [],
              errors: [{ source: 'circuit-breaker', error: 'GSC circuit OPEN' }],
              timestamp: new Date().toISOString(), date: new Date().toISOString().split('T')[0],
            };
          }
        );
        logger.info(`[Extract] ✓ GSC: ${results.gsc.queries?.length || 0} queries, ${results.gsc.dailyTotals?.length || 0} days`);
      } catch (error) {
        logger.error('[Extract] GSC extraction failed:', error);
        results.gsc = { error: error.message };
      }
    }

    if (source === 'all' || source === 'bing') {
      try {
        logger.info('[Extract] Extracting Bing Webmaster data...');
        results.bing = await extractBingWebmaster(env);
        logger.info('[Extract] ✓ Bing extraction complete');
      } catch (error) {
        logger.error('[Extract] Bing extraction failed:', error);
        results.bing = { error: error.message };
      }
    }

    if (source === 'all' || source === 'cloudflare') {
      try {
        logger.info('[Extract] Extracting Cloudflare Analytics...');
        results.cloudflare = await extractCloudflareAnalytics(env);
        logger.info('[Extract] ✓ Cloudflare extraction complete');
      } catch (error) {
        logger.error('[Extract] Cloudflare extraction failed:', error);
        results.cloudflare = { error: error.message };
      }
    }

    if (source === 'all' || source === 'shopify') {
      try {
        logger.info('[Extract] Extracting Shopify data...');
        results.shopify = await extractShopifyData(env);
        if (results.shopify) {
          logger.info(`[Extract] ✓ Shopify: ${results.shopify.products?.length || 0} products`);
        } else {
          logger.info('[Extract] ⊘ Shopify not configured, skipped');
        }
      } catch (error) {
        logger.error('[Extract] Shopify extraction failed:', error);
        results.shopify = { error: error.message };
      }
    }

    // Store extraction results
    const extractionData = {
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - startTime,
      source,
      results
    };

    // Store raw data for historical analysis
    if (env.R2_ANALYTICS) {
      await storeRawDataToR2(env.R2_ANALYTICS, results, extractionData.timestamp, tenant);
    }

    // Persist keyword positions to D1 for long-term rank tracking
    if (env.DB && results.gsc?.queries?.length) {
      const extractSiteId = tenant?.siteId || env.SITE_ID || 'default';
      const extractDateKey = new Date().toISOString().split('T')[0];
      persistKeywordPositions(env.DB, extractSiteId, extractDateKey, results.gsc.queries).catch((err) => {
        logger.warn('[Extract] D1 rank persist failed (non-fatal):', err.message);
      });
    }

    await _kvPut(
      'last-extraction',
      JSON.stringify(extractionData),
      { expirationTtl: TTL.CONSOLIDATED_DATA } // 7 days
    );

    await _kvPut('last-extraction-time', new Date().toISOString());

    // Store last full extraction timestamp for incremental updates
    if (source === 'all') {
      await _kvPut('last-full-extraction', JSON.stringify({
        timestamp: extractionData.timestamp,
        source: 'all'
      }));
    }

    logger.info(`[Extract] Extraction completed in ${extractionData.durationMs}ms`);

    return new Response(JSON.stringify({
      success: true,
      extraction: extractionData
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    logger.error('[Extract] Request handler error:', error);
    return new Response(JSON.stringify({
      success: false,
      error: error.message
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

