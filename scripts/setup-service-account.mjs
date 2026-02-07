#!/usr/bin/env node

/**
 * Google Search Console Service Account Setup Helper
 * Helps you configure service account authentication
 */

import fs from 'fs';

console.log('🔧 Google Search Console Service Account Setup\n');

// Check if service account key file exists
const keyPath = process.argv[2] || './service-account-key.json';

if (!fs.existsSync(keyPath)) {
  console.log('❌ Service account key file not found!');
  console.log(`Expected at: ${keyPath}`);
  console.log('\n📋 To create a service account key:');
  console.log('1. Go to Google Cloud Console → IAM & Admin → Service Accounts');
  console.log('2. Create a new service account');
  console.log('3. Go to Keys → Add Key → Create new key (JSON)');
  console.log('4. Download the JSON file');
  console.log('5. Run: node setup-service-account.mjs /path/to/your-key.json');
  process.exit(1);
}

try {
  // Read and validate the key file
  const keyData = JSON.parse(fs.readFileSync(keyPath, 'utf8'));

  console.log('✅ Service account key loaded successfully!');
  console.log(`📧 Service Account: ${keyData.client_email}`);
  console.log(`🏢 Project ID: ${keyData.project_id}`);

  // Generate the environment variable content
  const keyJson = JSON.stringify(keyData);

  console.log('\n📝 Add this to your .env file:');
  console.log('='.repeat(60));
  console.log(`GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY=${keyJson}`);
  console.log(`GOOGLE_SEARCH_CONSOLE_AUTH_METHOD=service_account`);
  console.log('='.repeat(60));

  console.log('\n⚠️  Important: Grant access in Google Search Console!');
  console.log('1. Go to https://search.google.com/search-console');
  console.log(`2. Add "${keyData.client_email}" as a user with "Full" access`);
  console.log('3. Add your website property if not already added');

  console.log('\n🚀 Next steps:');
  console.log('1. Update your .env file with the above variables');
  console.log('2. Grant Search Console access to the service account');
  console.log('3. Deploy: wrangler secret put GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY');
  console.log('4. Deploy: wrangler secret put GOOGLE_SEARCH_CONSOLE_AUTH_METHOD');

  console.log('\n✨ No OAuth verification needed - service accounts work immediately!');

} catch (error) {
  console.error('❌ Error reading service account key:', error.message);
  process.exit(1);
}