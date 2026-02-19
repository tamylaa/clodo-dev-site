/**
 * Data Extraction Handler
 * Orchestrates extraction from all analytics sources
 */

import { extractGoogleSearchConsole } from '../extractors/gsc.mjs';
import { extractBingWebmaster } from '../extractors/bing.mjs';
import { extractCloudflareAnalytics } from '../extractors/cloudflare.mjs';
import { extractShopifyData } from '../extractors/shopify.mjs';

export async function extractData(env, options = {}) {
  const results = {};

  // GSC: Always extract with full platform window (no 'since' parameter).
  // The GSC API efficiently returns data aggregated over any date range (~16 months max)
  // in the same 9 API calls. This ensures query/page aggregates and dailyTotals are
  // always complete and accurate — no destructive delta merge needed.
  try {
    console.log('[Extract] Extracting Google Search Console data (full window)...');
    results.gsc = await extractGoogleSearchConsole(env);
    console.log(`[Extract] ✓ GSC: ${results.gsc.queries?.length || 0} queries, ${results.gsc.dailyTotals?.length || 0} days (${results.gsc.period?.startDate} → ${results.gsc.period?.endDate})`);
  } catch (error) {
    console.error('[Extract] GSC extraction failed:', error);
    results.gsc = { error: error.message };
  }

  try {
    console.log('[Extract] Extracting Bing Webmaster data...');
    results.bing = await extractBingWebmaster(env);
    console.log('[Extract] ✓ Bing extraction complete');
  } catch (error) {
    console.error('[Extract] Bing extraction failed:', error);
    results.bing = { error: error.message };
  }

  try {
    console.log('[Extract] Extracting Cloudflare Analytics...');
    results.cloudflare = await extractCloudflareAnalytics(env);
    console.log('[Extract] ✓ Cloudflare extraction complete');
  } catch (error) {
    console.error('[Extract] Cloudflare extraction failed:', error);
    results.cloudflare = { error: error.message };
  }

  // Shopify: Extract if configured
  try {
    console.log('[Extract] Extracting Shopify data...');
    results.shopify = await extractShopifyData(env);
    if (results.shopify) {
      console.log(`[Extract] ✓ Shopify: ${results.shopify.products?.length || 0} products, ${results.shopify.collections?.length || 0} collections`);
    } else {
      console.log('[Extract] ⊘ Shopify not configured, skipped');
    }
  } catch (error) {
    console.error('[Extract] Shopify extraction failed:', error);
    results.shopify = { error: error.message };
  }

  // Store raw data to R2 for historical time-series analysis
  if (env.R2_ANALYTICS) {
    const timestamp = new Date().toISOString();
    await storeRawDataToR2(env.R2_ANALYTICS, results, timestamp);
  }

  return results;
}

async function storeRawDataToR2(r2Bucket, results, timestamp) {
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
              r2Bucket.put(
                `gsc/daily/${day.date}.json`,
                JSON.stringify({
                  date: day.date,
                  clicks: day.clicks || 0,
                  impressions: day.impressions || 0,
                  ctr: day.ctr || 0,
                  position: day.position || 0,
                  extractedAt: timestamp
                }),
                { httpMetadata: { contentType: 'application/json', cacheControl: 'max-age=86400' } }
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
          ctr: results.gsc.queries?.length ?
            results.gsc.queries.reduce((sum, q) => sum + q.ctr, 0) / results.gsc.queries.length : 0,
          position: results.gsc.queries?.length ?
            results.gsc.queries.reduce((sum, q) => sum + q.position, 0) / results.gsc.queries.length : 0,
          queryCount: results.gsc.queries?.length || 0,
          pageCount: results.gsc.pages?.length || 0,
          extractedAt: timestamp
        };

        await r2Bucket.put(
          `gsc/daily/${dateKey}.json`,
          JSON.stringify(gscMetrics),
          { httpMetadata: { contentType: 'application/json', cacheControl: 'max-age=86400' } }
        );
      }

      // Store detailed query data (compressed for storage efficiency)
      if (results.gsc.queries && results.gsc.queries.length > 0) {
        const queryData = {
          date: results.gsc.date,
          queries: results.gsc.queries.slice(0, 1000), // Limit to top 1000 queries
          extractedAt: timestamp
        };

        await r2Bucket.put(
          `gsc/queries/${dateKey}.json`,
          JSON.stringify(queryData),
          {
            httpMetadata: {
              contentType: 'application/json',
              cacheControl: 'max-age=86400' // 24 hours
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

        await r2Bucket.put(
          `gsc/pages/${dateKey}.json`,
          JSON.stringify(pageData),
          {
            httpMetadata: {
              contentType: 'application/json',
              cacheControl: 'max-age=86400'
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
          await r2Bucket.put(
            `gsc/${key}/${dateKey}.json`,
            JSON.stringify({ date: results.gsc.date, data, extractedAt: timestamp }),
            { httpMetadata: { contentType: 'application/json', cacheControl: 'max-age=86400' } }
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

      await r2Bucket.put(
        `cloudflare/daily/${dateKey}.json`,
        JSON.stringify(cfData),
        {
          httpMetadata: {
            contentType: 'application/json',
            cacheControl: 'max-age=86400'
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

      await r2Bucket.put(
        `bing/daily/${dateKey}.json`,
        JSON.stringify(bingData),
        {
          httpMetadata: {
            contentType: 'application/json',
            cacheControl: 'max-age=86400'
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

      await r2Bucket.put(
        `shopify/daily/${dateKey}.json`,
        JSON.stringify(shopifyData),
        {
          httpMetadata: {
            contentType: 'application/json',
            cacheControl: 'max-age=86400'
          }
        }
      );
    }

    console.log('[Extract] Raw data stored in R2 object storage');
  } catch (error) {
    console.error('[Extract] Failed to store raw data to R2:', error);
    // Don't throw - storage failure shouldn't break extraction
  }
}

export async function handleExtractRequest(request, env) {
  try {
    const body = await request.json().catch(() => ({}));
    const source = body.source || 'all';
    const forceRefresh = body.forceRefresh || false;

    console.log(`[Extract] Starting extraction - source: ${source}, force: ${forceRefresh}`);

    // Check if recent extraction exists (unless forcing refresh)
    if (!forceRefresh) {
      const cached = await env.KV_ANALYTICS.get('last-extraction-time');
      if (cached) {
        const lastTime = new Date(cached);
        const hoursSince = (new Date() - lastTime) / (1000 * 60 * 60);
        
        if (hoursSince < 2) {
          console.log(`[Extract] Using cached data from ${hoursSince.toFixed(1)} hours ago`);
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

    // Extract from requested sources (GSC always uses full platform window)
    if (source === 'all' || source === 'gsc') {
      try {
        console.log('[Extract] Extracting Google Search Console data (full window)...');
        results.gsc = await extractGoogleSearchConsole(env);
        console.log(`[Extract] ✓ GSC: ${results.gsc.queries?.length || 0} queries, ${results.gsc.dailyTotals?.length || 0} days`);
      } catch (error) {
        console.error('[Extract] GSC extraction failed:', error);
        results.gsc = { error: error.message };
      }
    }

    if (source === 'all' || source === 'bing') {
      try {
        console.log('[Extract] Extracting Bing Webmaster data...');
        results.bing = await extractBingWebmaster(env);
        console.log('[Extract] ✓ Bing extraction complete');
      } catch (error) {
        console.error('[Extract] Bing extraction failed:', error);
        results.bing = { error: error.message };
      }
    }

    if (source === 'all' || source === 'cloudflare') {
      try {
        console.log('[Extract] Extracting Cloudflare Analytics...');
        results.cloudflare = await extractCloudflareAnalytics(env);
        console.log('[Extract] ✓ Cloudflare extraction complete');
      } catch (error) {
        console.error('[Extract] Cloudflare extraction failed:', error);
        results.cloudflare = { error: error.message };
      }
    }

    if (source === 'all' || source === 'shopify') {
      try {
        console.log('[Extract] Extracting Shopify data...');
        results.shopify = await extractShopifyData(env);
        if (results.shopify) {
          console.log(`[Extract] ✓ Shopify: ${results.shopify.products?.length || 0} products`);
        } else {
          console.log('[Extract] ⊘ Shopify not configured, skipped');
        }
      } catch (error) {
        console.error('[Extract] Shopify extraction failed:', error);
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
      await storeRawDataToR2(env.R2_ANALYTICS, results, extractionData.timestamp);
    }

    await env.KV_ANALYTICS.put(
      'last-extraction',
      JSON.stringify(extractionData),
      { expirationTtl: 86400 * 7 } // 7 days
    );

    await env.KV_ANALYTICS.put('last-extraction-time', new Date().toISOString());

    // Store last full extraction timestamp for incremental updates
    if (source === 'all') {
      await env.KV_ANALYTICS.put('last-full-extraction', JSON.stringify({
        timestamp: extractionData.timestamp,
        source: 'all'
      }));
    }

    console.log(`[Extract] Extraction completed in ${extractionData.durationMs}ms`);

    return new Response(JSON.stringify({
      success: true,
      extraction: extractionData
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('[Extract] Request handler error:', error);
    return new Response(JSON.stringify({
      success: false,
      error: error.message
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
