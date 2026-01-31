/**
 * Google Search Console Data Extractor
 * Fetches data from GSC API
 */

export async function extractGoogleSearchConsole(env) {
  const config = {
    clientId: env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID,
    clientSecret: env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET,
    refreshToken: env.GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN,
    siteUrl: env.SITE_URL || 'https://clodo.dev'
  };

  if (!config.clientId || !config.clientSecret) {
    console.warn('[GSC] Missing credentials, skipping extraction');
    return null;
  }

  try {
    // Get fresh access token
    const accessToken = await getGoogleAccessToken(config);

    // Fetch search analytics
    const queries = await fetchGSCSearchAnalytics(accessToken, config);
    const pages = await fetchGSCPageStats(accessToken, config);

    return {
      timestamp: new Date().toISOString(),
      date: new Date().toISOString().split('T')[0],
      queries,
      pages
    };

  } catch (error) {
    console.error('[GSC] Extraction error:', error);
    throw error;
  }
}

async function getGoogleAccessToken(config) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: 'refresh_token'
    })
  });

  if (!response.ok) {
    throw new Error('Failed to get Google access token');
  }

  const data = await response.json();
  return data.access_token;
}

async function fetchGSCSearchAnalytics(accessToken, config) {
  // 28 days of data
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - 28 * 24 * 60 * 60 * 1000);

  const response = await fetch('https://www.googleapis.com/webmasters/v3/sites/' + 
    encodeURIComponent(config.siteUrl) + '/searchAnalytics/query', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      startDate: startDate.toISOString().split('T')[0],
      endDate: endDate.toISOString().split('T')[0],
      dimensions: ['query'],
      rowLimit: 25000
    })
  });

  if (!response.ok) {
    throw new Error('Failed to fetch GSC search analytics');
  }

  const data = await response.json();
  
  return (data.rows || []).map(row => ({
    query: row.keys[0],
    clicks: row.clicks,
    impressions: row.impressions,
    ctr: row.ctr,
    position: row.position
  }));
}

async function fetchGSCPageStats(accessToken, config) {
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - 28 * 24 * 60 * 60 * 1000);

  const response = await fetch('https://www.googleapis.com/webmasters/v3/sites/' + 
    encodeURIComponent(config.siteUrl) + '/searchAnalytics/query', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      startDate: startDate.toISOString().split('T')[0],
      endDate: endDate.toISOString().split('T')[0],
      dimensions: ['page'],
      rowLimit: 1000
    })
  });

  if (!response.ok) {
    throw new Error('Failed to fetch GSC page stats');
  }

  const data = await response.json();
  
  return (data.rows || []).map(row => ({
    page: row.keys[0],
    clicks: row.clicks,
    impressions: row.impressions,
    ctr: row.ctr,
    position: row.position
  }));
}
