import https from 'https';

console.log('=== RAW GSC PAGE DATA INSPECTION ===');

https.get('https://visibility.clodo.dev/api/analytics-consolidated', (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => {
    try {
      const json = JSON.parse(data);

      if (json.consolidatedData?.gsc?.pages) {
        const pages = json.consolidatedData.gsc.pages;

        console.log('First page raw data:');
        console.log(JSON.stringify(pages[0], null, 2));

        console.log('\nAll pages click/impression summary:');
        pages.forEach((page, i) => {
          console.log(`${i+1}. clicks: ${page.clicks}, impressions: ${page.impressions}, ctr: ${page.ctr}, position: ${page.position}`);
        });

        // Check if clicks might be stored differently
        console.log('\nChecking for alternative click fields:');
        const samplePage = pages[0];
        Object.keys(samplePage).forEach(key => {
          if (key.toLowerCase().includes('click') || key.toLowerCase().includes('visit')) {
            console.log(`Found field: ${key} = ${samplePage[key]}`);
          }
        });
      }

    } catch (e) {
      console.error('Parse error:', e.message);
    }
  });
}).on('error', (err) => console.error('Error:', err));