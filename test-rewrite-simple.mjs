#!/usr/bin/env node

/**
 * Simple test script to trigger content rewrites and check logs
 */

const API_URL = 'https://visibility-analytics.wetechfounders.workers.dev';

async function testContentRewrites() {
  console.log('🧪 Testing Content Rewrites API...\n');
  
  try {
    // First, fetch cached rewrites to see current state
    console.log('1️⃣ Fetching cached rewrites...');
    const getResp = await fetch(`${API_URL}/api/ai/content-rewrites`);
    const getData = await getResp.json();
    
    console.log(`   Status: ${getResp.status}`);
    console.log(`   Has data: ${getData.hasData}`);
    if (getData.rewrites && getData.rewrites.length > 0) {
      const first = getData.rewrites[0];
      console.log(`   First rewrite:`);
      console.log(`   - URL: ${first.url}`);
      console.log(`   - Current Title: "${first.currentTitle}"`);
      console.log(`   - Suggested Title: "${first.title}"`);
      console.log(`   - Original Title: "${first.originalTitle}"`);
      console.log(`   - Current Desc: "${(first.currentDescription || '').substring(0, 50)}..."`);
      console.log(`   - Suggested Desc: "${(first.description || '').substring(0, 50)}..."`);
    } else {
      console.log('   No cached rewrites yet');
    }
    
    console.log('\n2️⃣ Triggering fresh rewrite generation...');
    const postResp = await fetch(`${API_URL}/api/ai/generate-rewrites`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: true })
    });
    const postData = await postResp.json();
    
    console.log(`   Status: ${postResp.status}`);
    if (postResp.ok) {
      console.log(`   ✅ Generation response:`);
      console.log(`   - Rewrites: ${postData.rewrites?.length || 0}`);
      if (postData.rewrites && postData.rewrites.length > 0) {
        const first = postData.rewrites[0];
        console.log(`\n   First rewrite detail:`);
        console.log(`   - URL: ${first.url}`);
        console.log(`   - Current Title: "${first.currentTitle}"`);
        console.log(`   - Original Title: "${first.originalTitle}"`);
        console.log(`   - Suggested Title: "${first.title}"`);
        console.log(`   - Current Desc: "${(first.currentDescription || '').substring(0, 50)}..."`);
        console.log(`   - Original Desc: "${(first.originalDescription || '').substring(0, 50)}..."`);
        console.log(`   - Suggested Desc: "${(first.description || '').substring(0, 50)}..."`);
      }
    } else {
      console.log(`   ❌ Error: ${postData.error}`);
    }
    
    console.log('\n📋 Test complete. Check wrangler tail for [Orchestrator] logs.');
    
  } catch (err) {
    console.error('❌ Test failed:', err.message);
    process.exit(1);
  }
}

testContentRewrites();
