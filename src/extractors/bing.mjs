/**
 * Bing Webmaster Tools Data Extractor
 * Fetches data from Bing API
 */

export async function extractBingWebmaster(env) {
  const apiKey = env.BING_WEBMASTER_API_KEY;
  const siteUrl = env.SITE_URL || 'https://clodo.dev';

  if (!apiKey) {
    console.warn('[Bing] Missing API key, skipping extraction');
    return null;
  }

  try {
    const queries = await fetchBingQueries(apiKey, siteUrl);
    const pages = await fetchBingPages(apiKey, siteUrl);
    const traffic = await fetchBingTraffic(apiKey, siteUrl);

    return {
      timestamp: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0],
      queries,
      pages,
      traffic
    };

  } catch (error) {
    console.error('[Bing] Extraction error:', error);
    throw error;
  }
}

async function fetchBingQueries(apiKey, siteUrl) {
  try {
    const response = await fetch('https://www.bingwebmastertools.com/api/v1/sites/' +
      encodeURIComponent(siteUrl) + '/search-analytics/queries', {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey
      }
    });

    if (!response.ok) {
      throw new Error(`Bing API error: ${response.status}`);
    }

    const data = await response.json();
    
    return (data.value || []).map(row => ({
      query: row.query,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr || 0
    })).slice(0, 1000);

  } catch (error) {
    console.error('[Bing] Error fetching queries:', error);
    return [];
  }
}

async function fetchBingPages(apiKey, siteUrl) {
  try {
    const response = await fetch('https://www.bingwebmastertools.com/api/v1/sites/' +
      encodeURIComponent(siteUrl) + '/search-analytics/pages', {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey
      }
    });

    if (!response.ok) {
      throw new Error(`Bing API error: ${response.status}`);
    }

    const data = await response.json();
    
    return (data.value || []).map(row => ({
      page: row.page,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr || 0
    })).slice(0, 500);

  } catch (error) {
    console.error('[Bing] Error fetching pages:', error);
    return [];
  }
}

async function fetchBingTraffic(apiKey, siteUrl) {
  try {
    const response = await fetch('https://www.bingwebmastertools.com/api/v1/sites/' +
      encodeURIComponent(siteUrl) + '/traffic', {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey
      }
    });

    if (!response.ok) {
      throw new Error(`Bing API error: ${response.status}`);
    }

    const data = await response.json();
    
    return {
      organic: data.organic || 0,
      referral: data.referral || 0,
      direct: data.direct || 0
    };

  } catch (error) {
    console.error('[Bing] Error fetching traffic:', error);
    return { organic: 0, referral: 0, direct: 0 };
  }
}
