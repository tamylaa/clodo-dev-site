/**
 * OAuth Integration Test Script
 * 
 * Tests all OAuth endpoints integrated into the main worker
 * 
 * Usage:
 *   node test-oauth-endpoints.mjs
 * 
 * Prerequisites:
 *   - Worker deployed and accessible at WORKER_URL
 *   - Valid tenant context (siteId, credentials)
 *   - OAuth credentials configured in Wrangler Secrets
 */

const WORKER_URL = process.env.WORKER_URL || 'http://localhost:8788';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'your-admin-token';
const SITE_ID = process.env.SITE_ID || 'test-site-001';

// ─── Test Utilities ───────────────────────────────────────────────────────

async function testEndpoint(method, path, options = {}) {
  const url = `${WORKER_URL}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (options.requiresAuth) {
    headers.Authorization = `Bearer ${ADMIN_TOKEN}`;
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    const contentType = response.headers.get('content-type');
    let data;
    if (contentType?.includes('application/json')) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    return {
      status: response.status,
      ok: response.ok,
      headers: Object.fromEntries(response.headers),
      data
    };
  } catch (error) {
    return {
      error: error.message
    };
  }
}

// ─── Test Cases ───────────────────────────────────────────────────────────

async function runTests() {
  console.log('🧪 OAuth Integration Tests\n');
  console.log(`Worker URL: ${WORKER_URL}`);
  console.log(`Site ID: ${SITE_ID}\n`);

  const tests = [
    {
      name: '✓ Health Check',
      test: () => testEndpoint('GET', '/health')
    },
    {
      name: '✓ OAuth Initiate - GSC Provider',
      test: () => testEndpoint('GET', '/api/oauth/google/initiate?provider=gsc&returnUrl=%2Fdashboard')
    },
    {
      name: '✓ OAuth Status - Check Connection',
      test: () => testEndpoint('GET', '/api/oauth/google/status?provider=gsc')
    },
    {
      name: '✓ OAuth Disconnect - Revoke Token',
      test: () => testEndpoint('POST', '/api/oauth/google/disconnect', {
        body: { provider: 'gsc' }
      })
    },
    {
      name: '✓ Admin Diagnostics - Health Check (Protected)',
      test: () => testEndpoint('GET', '/admin/oauth/diagnostics', {
        requiresAuth: true
      })
    },
    {
      name: '✓ Admin Config - View Configuration (Protected)',
      test: () => testEndpoint('GET', '/admin/oauth/config', {
        requiresAuth: true
      })
    },
    {
      name: '✓ Admin Token Stats - View Tokens (Protected)',
      test: () => testEndpoint('GET', '/admin/oauth/tokens', {
        requiresAuth: true
      })
    },
    {
      name: '✓ Admin Audit - View Audit Log (Protected)',
      test: () => testEndpoint('GET', '/admin/oauth/audit', {
        requiresAuth: true
      })
    },
    {
      name: '✓ Admin Errors - View Recent Errors (Protected)',
      test: () => testEndpoint('GET', '/admin/oauth/errors', {
        requiresAuth: true
      })
    },
    {
      name: '✓ Admin Force Refresh - Refresh Token (Protected)',
      test: () => testEndpoint('POST', '/admin/oauth/refresh', {
        requiresAuth: true,
        body: { provider: 'gsc' }
      })
    },
    {
      name: '✓ Admin Disconnect - Revoke via Admin (Protected)',
      test: () => testEndpoint('POST', '/admin/oauth/disconnect', {
        requiresAuth: true,
        body: { provider: 'gsc', reason: 'admin-disconnect' }
      })
    }
  ];

  let passed = 0;
  let failed = 0;
  let errors = [];

  for (const test of tests) {
    try {
      console.log(`Testing: ${test.name}`);
      const result = await test.test();

      if (result.error) {
        console.log(`  ✗ FAILED: ${result.error}\n`);
        failed++;
        errors.push({ test: test.name, error: result.error });
      } else if (result.ok || result.status < 400) {
        console.log(`  ✓ PASSED (${result.status})`);
        if (result.data?.error) {
          console.log(`    Note: ${result.data.error}`);
        }
        passed++;
      } else {
        console.log(`  ✗ FAILED (${result.status})`);
        if (result.data?.message) {
          console.log(`    Message: ${result.data.message}`);
        }
        failed++;
        errors.push({ test: test.name, status: result.status, data: result.data });
      }
      console.log();

      // Brief delay between tests
      await new Promise(r => setTimeout(r, 100));
    } catch (error) {
      console.log(`  ✗ EXCEPTION: ${error.message}\n`);
      failed++;
      errors.push({ test: test.name, exception: error.message });
    }
  }

  // Summary
  console.log('─'.repeat(60));
  console.log(`Results: ${passed} passed, ${failed} failed out of ${tests.length} tests`);

  if (errors.length > 0) {
    console.log('\nFailed Tests:');
    errors.forEach((e, i) => {
      console.log(`  ${i + 1}. ${e.test}`);
      if (e.error) console.log(`     Error: ${e.error}`);
      if (e.status) console.log(`     Status: ${e.status}`);
      if (e.exception) console.log(`     Exception: ${e.exception}`);
    });
  }

  process.exit(failed > 0 ? 1 : 0);
}

// ─── Run Tests ─────────────────────────────────────────────────────────────

runTests().catch(error => {
  console.error('Test suite error:', error);
  process.exit(1);
});
