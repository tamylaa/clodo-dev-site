#!/usr/bin/env node

/**
 * Detailed test to verify original data is populated correctly
 */

const API_URL = 'https://visibility-analytics.wetechfounders.workers.dev';

async function detailedTest() {
  console.log('📊 Detailed Content Rewrite Analysis\n');
  
  try {
    const resp = await fetch(`${API_URL}/api/ai/content-rewrites`);
    const data = await resp.json();
    
    if (!data.rewrites || data.rewrites.length === 0) {
      console.log('❌ No rewrites found');
      return;
    }
    
    console.log(`✅ Found ${data.rewrites.length} rewrites\n`);
    
    // Check first 5 rewrites for original data population
    const samplesToCheck = Math.min(5, data.rewrites.length);
    let populatedCount = 0;
    let unpopulatedCount = 0;
    
    for (let i = 0; i < samplesToCheck; i++) {
      const rw = data.rewrites[i];
      const hasCurrent = !!rw.currentTitle?.trim();
      const hasOriginal = !!rw.originalTitle?.trim();
      const hasSuggested = !!rw.title?.trim();
      
      const status = (hasCurrent && hasOriginal && hasSuggested) ? '✅' : '❌';
      
      console.log(`${status} Rewrite #${i + 1}:`);
      console.log(`   Original: "${(rw.originalTitle || 'EMPTY').substring(0, 50)}"`);
      console.log(`   Current:  "${(rw.currentTitle || 'EMPTY').substring(0, 50)}"`);
      console.log(`   Suggest:  "${(rw.title || 'EMPTY').substring(0, 50)}"`);
      console.log(`   URL:      ${rw.url}`);
      console.log();
      
      if (hasOriginal) populatedCount++;
      else unpopulatedCount++;
    }
    
    console.log(`📈 Summary:`);
    console.log(`   Rewrites with original data: ${populatedCount}/${samplesToCheck}`);
    console.log(`   Rewrites missing original:   ${unpopulatedCount}/${samplesToCheck}`);
    
    if (populatedCount === samplesToCheck) {
      console.log('\n🎉 SUCCESS: All original data is properly populated!');
    } else if (populatedCount > 0) {
      console.log('\n⚠️ PARTIAL: Some rewrites have original data populated.');
    } else {
      console.log('\n❌ FAILURE: Original data is not populated.');
    }
    
  } catch (err) {
    console.error('Error:', err.message);
  }
}

detailedTest();
