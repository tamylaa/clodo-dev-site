/**
 * Data Extraction Handler
 * Orchestrates extraction from all analytics sources
 */

import { extractGoogleSearchConsole } from '../extractors/gsc.mjs';
import { extractBingWebmaster } from '../extractors/bing.mjs';
import { extractCloudflareAnalytics } from '../extractors/cloudflare.mjs';

export async function handleExtractRequest(request, env) {
  try {
    const body = await request.json().catch(() => ({}));
    const source = body.source || 'all';
    const forceRefresh = body.forceRefresh || false;

    console.log(`[Extract] Starting extraction - source: ${source}, force: ${forceRefresh}`);

    // Check if recent extraction exists (unless forcing refresh)
    if (!forceRefresh) {
      const cached = await env.KV_CACHE.get('last-extraction-time');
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

    // Extract from requested sources
    if (source === 'all' || source === 'gsc') {
      try {
        console.log('[Extract] Extracting Google Search Console data...');
        results.gsc = await extractGoogleSearchConsole(env);
        console.log('[Extract] ✓ GSC extraction complete');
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

    // Store extraction results
    const extractionData = {
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - startTime,
      source,
      results
    };

    await env.KV_CACHE.put(
      'last-extraction',
      JSON.stringify(extractionData),
      { expirationTtl: 86400 * 7 } // 7 days
    );

    await env.KV_CACHE.put('last-extraction-time', new Date().toISOString());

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
