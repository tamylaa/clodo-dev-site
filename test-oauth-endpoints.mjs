#!/usr/bin/env node

/**
 * Test OAuth Endpoints
 *
 * Usage:
 *   # Token is read from ADMIN_TOKEN env var, --token <value>, or config/.dev.vars
 *   node test-oauth-endpoints.mjs
 *   node test-oauth-endpoints.mjs --token <admin-token>
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadDevVar(key) {
  try {
    const devVarsPath = resolve(__dirname, 'config', '.dev.vars');
    for (const raw of readFileSync(devVarsPath, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx < 1) continue;
      if (line.slice(0, idx).trim() === key) return line.slice(idx + 1);
    }
  } catch {
    /* optional */
  }
  return null;
}

const argv = process.argv.slice(2);
const flagIdx = argv.indexOf('--token');
const token =
  (flagIdx >= 0 ? argv[flagIdx + 1] : null) ||
  process.env.ADMIN_TOKEN ||
  loadDevVar('ADMIN_TOKEN');

if (!token) {
  console.error('✗ No admin token available. Set ADMIN_TOKEN env var, pass --token <value>, or add ADMIN_TOKEN to config/.dev.vars.');
  process.exit(1);
}

const baseUrl = process.env.BASE_URL || 'https://visibility-analytics.wetechfounders.workers.dev';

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
