#!/usr/bin/env node

/**
 * Test OAuth Endpoints
 * 
 * Usage:
 *   node test-oauth-endpoints.mjs
 */

const token = 'ziO66aFtTqnizF3C_zl6pcYO6t73UFyb8nh0nBCxz1U';
const baseUrl = 'https://visibility-analytics.wetechfounders.workers.dev';

async function testEndpoint(name, url, options = {}) {
  try {
    console.log(`\n📍 Testing: ${name}`);
    console.log(`   URL: ${url}`);
    
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    console.log(`   Status: ${response.status} ${response.statusText}`);
    
    const data = await response.json();
    console.log(`   Response: ${JSON.stringify(data).substring(0, 200)}...`);
    
    return { success: response.ok, data };
  } catch (error) {
    console.log(`   ❌ Error: ${error.message}`);
    return { success: false, error: error.message };
  }
}

async function runTests() {
  console.log('🔐 OAuth Endpoint Tests');
  console.log('='.repeat(70));
  console.log(`Token: ${token.substring(0, 20)}...`);
  console.log(`Base URL: ${baseUrl}`);

  const tests = [
    // OAuth Admin Endpoints
    {
      name: 'OAuth Diagnostics',
      url: `${baseUrl}/admin/oauth/diagnostics`
    },
    {
      name: 'OAuth Config',
      url: `${baseUrl}/admin/oauth/config`
    },
    {
      name: 'OAuth Tokens',
      url: `${baseUrl}/admin/oauth/tokens`
    },
    {
      name: 'OAuth Audit Logs',
      url: `${baseUrl}/admin/oauth/audit`
    },
    {
      name: 'OAuth Errors',
      url: `${baseUrl}/admin/oauth/errors`
    },
    // OAuth User Endpoints (don't require auth)
    {
      name: 'OAuth Status (no auth needed)',
      url: `${baseUrl}/api/oauth/google/status`
    }
  ];

  for (const test of tests) {
    await testEndpoint(test.name, test.url, test.options);
  }

  console.log('\n' + '='.repeat(70));
  console.log('✅ OAuth Endpoint Tests Complete');
}

runTests().catch(console.error);
