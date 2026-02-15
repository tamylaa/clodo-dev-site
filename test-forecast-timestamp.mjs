#!/usr/bin/env node
// Quick test for forecast timestamp
const https = require('https');

function httpsGet(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch(e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

(async () => {
  try {
    const data = await httpsGet('https://visibility-analytics.wetechfounders.workers.dev/api/ai/forecasts');
    console.log('✅ Forecast API response:');
    console.log('  Has data:', data.hasData);
    console.log('  Has generatedAt:', !!data.generatedAt);
    console.log('  Has forecasts:', !!data.forecasts);
    console.log('  Timestamp:', data.generatedAt || 'N/A');
  } catch(err) {
    console.error('Error:', err.message);
  }
})();
