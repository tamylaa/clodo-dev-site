#!/usr/bin/env node

/**
 * CLI Tool for Data Extraction
 * Runs data extraction from all configured sources
 */

import { config } from 'dotenv';
import { extractData } from '../workers/extract.mjs';

// Load environment variables from .env file
config();

async function main() {
  console.log('🚀 Starting data extraction...\n');

  try {
    // Convert environment variables to the format expected by workers
    const env = {
      // Google Search Console
      GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY: process.env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY,
      GOOGLE_SEARCH_CONSOLE_AUTH_METHOD: process.env.GOOGLE_SEARCH_CONSOLE_AUTH_METHOD || 'service_account',
      GOOGLE_SEARCH_CONSOLE_ENABLED: process.env.GOOGLE_SEARCH_CONSOLE_ENABLED !== 'false',

      // Bing Webmaster
      BING_WEBMASTER_API_KEY: process.env.BING_WEBMASTER_API_KEY,
      BING_WEBMASTER_ENABLED: process.env.BING_WEBMASTER_ENABLED !== 'false',

      // Cloudflare
      CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      CLOUDFLARE_ZONE_ID: process.env.CLOUDFLARE_ZONE_ID,
      CLOUDFLARE_ANALYTICS_ENABLED: process.env.CLOUDFLARE_ANALYTICS_ENABLED !== 'false',

      // Site Configuration
      SITE_URL: process.env.SITE_URL,
      SITE_NAME: process.env.SITE_NAME,
      SITE_DESCRIPTION: process.env.SITE_DESCRIPTION,

      // AI Configuration
      AI_PROVIDER: process.env.AI_PROVIDER || 'anthropic',
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      OPENAI_MODEL: process.env.OPENAI_MODEL,
      AZURE_OPENAI_API_KEY: process.env.AZURE_OPENAI_API_KEY,
      AZURE_OPENAI_ENDPOINT: process.env.AZURE_OPENAI_ENDPOINT,
      AZURE_OPENAI_DEPLOYMENT: process.env.AZURE_OPENAI_DEPLOYMENT,
      AZURE_OPENAI_API_VERSION: process.env.AZURE_OPENAI_API_VERSION,
      AI_ANALYSIS_ENABLED: process.env.AI_ANALYSIS_ENABLED !== 'false',

      // Other settings
      ANALYTICS_RETENTION_DAYS: parseInt(process.env.ANALYTICS_RETENTION_DAYS) || 90,
      CACHE_TTL_SECONDS: parseInt(process.env.CACHE_TTL_SECONDS) || 3600,
      EXTRACTION_TIMEOUT: parseInt(process.env.EXTRACTION_TIMEOUT) || 30000
    };

    // Run extraction
    const results = await extractData(env);

    console.log('\n📊 Extraction Results:');
    console.log('==================');

    if (results.gsc && !results.gsc.error) {
      console.log('✅ Google Search Console: Success');
      if (results.gsc.queries) {
        console.log(`   📈 Found ${results.gsc.queries.length} search queries`);
      }
      if (results.gsc.pages) {
        console.log(`   📄 Found ${results.gsc.pages.length} pages`);
      }
    } else {
      console.log('❌ Google Search Console:', results.gsc?.error || 'Failed');
    }

    if (results.bing && !results.bing.error) {
      console.log('✅ Bing Webmaster: Success');
    } else {
      console.log('❌ Bing Webmaster:', results.bing?.error || 'No API key configured');
    }

    if (results.cloudflare && !results.cloudflare.error) {
      console.log('✅ Cloudflare Analytics: Success');
    } else {
      console.log('❌ Cloudflare Analytics:', results.cloudflare?.error || 'No credentials configured');
    }

    console.log('\n🎉 Extraction complete!');

    // Exit with success
    process.exit(0);

  } catch (error) {
    console.error('\n❌ Extraction failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// Handle command line arguments
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`
Data Extraction CLI Tool

Usage: npm run extract

This tool extracts data from all configured analytics sources:
- Google Search Console (if service account configured)
- Bing Webmaster Tools (if API key configured)
- Cloudflare Analytics (if credentials configured)

Environment variables are loaded from .env file.
  `);
  process.exit(0);
}

main();