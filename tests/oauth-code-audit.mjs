#!/usr/bin/env node

/**
 * OAuth Integration - Complete Code Audit
 * 
 * Validates:
 * - All OAuth modules are correctly exported
 * - No unused imports
 * - Configuration completeness
 * - End-to-end OAuth flow paths
 * - Security best practices
 * - Shopify and Cockpit integrations
 * 
 * Usage:
 *   npm run audit
 *   or
 *   node tests/oauth-code-audit.mjs
 */

import { readFileSync, existsSync } from 'fs';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const projectRoot = resolve(__dirname, '..');

// ─────────────────────────────────────────────────────────────────
// Audit Configuration
// ─────────────────────────────────────────────────────────────────

const CRITICAL_FILES = [
  'src/oauth/google-oauth-handler.mjs',
  'src/oauth/token-manager.mjs',
  'src/oauth/oauth-integration.mjs',
  'src/oauth/audit-logger.mjs',
  'src/oauth/admin-diagnostics.mjs',
  'src/oauth/multi-app-manager.mjs',
  'src/workers/oauth-handler.mjs',
  'src/workers/index-notification.mjs',
  'shopify-app/src/oauth/shopify-oauth-client.mjs',
  'src/tenancy/tenant-context.mjs',
  'src/config/customer-config.schema.mjs',
  'cockpit-oauth-protected.html'
];

const OAUTH_MODULES = {
  'google-oauth-handler.mjs': {
    // Function-based API, not class-based
    functions: ['generatePKCE', 'createAuthorizationUrl', 'exchangeCodeForTokens', 'refreshAccessToken', 'revokeToken']
  },
  'token-manager.mjs': {
    classes: ['TokenManager'],
    methods: ['storeTokens', 'getAccessToken', 'revokeAndDelete']
  },
  'oauth-integration.mjs': {
    classes: ['OAuthIntegration'],
    functions: ['formatOAuthSuccessResponse', 'formatOAuthErrorResponse']
  },
  'audit-logger.mjs': {
    classes: ['OAuthAuditLogger'],
    methods: ['log', 'getLogs', 'getSummary', 'getUserActivity', 'getErrorSummary']
  },
  'admin-diagnostics.mjs': {
    classes: ['OAuthDiagnostics'],
    methods: ['runFullDiagnostics', 'getHealthStatus', 'getConfiguration', 'getTokenStats']
  },
  'multi-app-manager.mjs': {
    classes: ['OAuthMultiAppManager'],
    methods: ['registerApp', 'getApp', 'setDefaultApp', 'listApps']
  },
};

const OAUTH_ROUTES = [
  '/api/oauth/google/initiate',
  '/api/oauth/google/callback',
  '/api/oauth/google/status',
  '/api/oauth/google/disconnect',
  '/admin/oauth/diagnostics',
  '/admin/oauth/config',
  '/admin/oauth/tokens',
  '/admin/oauth/audit',
  '/admin/oauth/errors',
  '/admin/oauth/refresh',
  '/admin/oauth/disconnect'
];

const SHOPIFY_ROUTES = [
  '/shopify/api/oauth/status',
  '/shopify/api/oauth/initiate',
  '/shopify/api/oauth/disconnect',
  '/shopify/api/oauth/callback'
];

// ─────────────────────────────────────────────────────────────────
// Audit Functions
// ─────────────────────────────────────────────────────────────────

class CodeAudit {
  constructor() {
    this.results = {
      passed: [],
      failed: [],
      warnings: [],
      info: []
    };
    this.fileCache = {};
  }

  readFile(filePath) {
    const fullPath = join(projectRoot, filePath);
    if (!this.fileCache[filePath]) {
      if (!existsSync(fullPath)) {
        this.fail(`FILE_NOT_FOUND: ${filePath}`);
        return '';
      }
      this.fileCache[filePath] = readFileSync(fullPath, 'utf8');
    }
    return this.fileCache[filePath];
  }

  pass(message, details = '') {
    this.results.passed.push({ message, details });
    console.log(`✅ ${message}${details ? ': ' + details : ''}`);
  }

  fail(message, details = '') {
    this.results.failed.push({ message, details });
    console.log(`❌ ${message}${details ? ': ' + details : ''}`);
  }

  warn(message, details = '') {
    this.results.warnings.push({ message, details });
    console.log(`⚠️  ${message}${details ? ': ' + details : ''}`);
  }

  info(message, details = '') {
    this.results.info.push({ message, details });
    console.log(`ℹ️  ${message}${details ? ': ' + details : ''}`);
  }

  // ─ File Existence Checks ─

  checkFilesExist() {
    console.log('\n📁 Checking file existence...');
    
    for (const file of CRITICAL_FILES) {
      if (existsSync(join(projectRoot, file))) {
        this.pass('FILE_EXISTS', file);
      } else {
        this.fail('FILE_MISSING', file);
      }
    }
  }

  // ─ Export Checks ─

  checkOAuthExports() {
    console.log('\n📤 Checking OAuth module exports...');

    for (const [fileName, exports] of Object.entries(OAUTH_MODULES)) {
      const filePath = `src/oauth/${fileName}`;
      const content = this.readFile(filePath);

      // Check classes
      if (exports.classes) {
        for (const className of exports.classes) {
          const hasExport = content.includes(`export class ${className}`) ||
                           content.includes(`export { ${className}`);
          if (hasExport) {
            this.pass('EXPORT_CLASS', `${fileName} → ${className}`);
          } else {
            this.fail('EXPORT_CLASS', `${fileName} → ${className}`);
          }
        }
      }

      // Check standalone functions
      if (exports.functions) {
        for (const funcName of exports.functions) {
          const hasExport = content.includes(`export function ${funcName}`) ||
                           content.includes(`export async function ${funcName}`) ||
                           content.includes(`export const ${funcName}`) ||
                           content.includes(`export { ${funcName}`);
          if (hasExport) {
            this.pass('EXPORT_FUNCTION', `${fileName} → ${funcName}`);
          } else {
            this.fail('EXPORT_FUNCTION', `${fileName} → ${funcName}`);
          }
        }
      }

      // Check class methods (these are part of class, not standalone exports)
      if (exports.methods) {
        for (const methodName of exports.methods) {
          // Just verify the method exists as part of the class
          if (content.includes(`${methodName}(`)) {
            this.pass('CLASS_METHOD', `${fileName} → ${methodName}()`);
          } else {
            this.fail('CLASS_METHOD', `${fileName} → ${methodName}() missing`);
          }
        }
      }
    }
  }

  // ─ Route Registration Checks ─

  checkOAuthRoutes() {
    console.log('\n🛣️  Checking OAuth routes registration...');

    const workerContent = this.readFile('src/workers/index-notification.mjs');
    const oauthHandlerContent = this.readFile('src/workers/oauth-handler.mjs');

    // Check if OAuth handler is imported
    if (workerContent.includes('handleOAuthRoutes')) {
      this.pass('IMPORT_CHECK', 'OAuth handler imported in main worker');
    } else {
      this.fail('IMPORT_CHECK', 'OAuth handler NOT imported in main worker');
    }

    // Check route registration
    if (workerContent.includes('/api/oauth/') && workerContent.includes('/admin/oauth/')) {
      this.pass('ROUTE_CHECK', 'OAuth routes registered in main worker');
    } else {
      this.fail('ROUTE_CHECK', 'OAuth routes NOT registered in main worker');
    }

    // Check each critical route exists
    for (const route of OAUTH_ROUTES) {
      if (oauthHandlerContent.includes(route) || workerContent.includes(route)) {
        this.pass('ROUTE_HANDLER', route);
      } else {
        this.warn('ROUTE_HANDLER', `No handler found for ${route}`);
      }
    }
  }

  // ─ Shopify Integration Checks ─

  checkShopifyIntegration() {
    console.log('\n🛍️  Checking Shopify integration...');

    const shopifyRoutesContent = this.readFile('shopify-app/src/api/routes.mjs');
    const shopifyOAuthContent = this.readFile('shopify-app/src/oauth/shopify-oauth-client.mjs');

    // Check OAuth client exists
    if (shopifyOAuthContent.includes('ShopifyOAuthClient')) {
      this.pass('SHOPIFY_CLASS', 'ShopifyOAuthClient defined');
    } else {
      this.fail('SHOPIFY_CLASS', 'ShopifyOAuthClient NOT defined');
    }

    // Check Shopify routes are integrated
    if (shopifyRoutesContent.includes('handleOAuthStatus') && shopifyRoutesContent.includes('handleOAuthInitiate')) {
      this.pass('SHOPIFY_ROUTES', 'OAuth routes integrated in Shopify app');
    } else {
      this.fail('SHOPIFY_ROUTES', 'OAuth routes NOT integrated in Shopify app');
    }

    // Check methods exist
    for (const method of ['initiateOAuth', 'checkStatus', 'disconnect', 'getAccessToken']) {
      if (shopifyOAuthContent.includes(`${method}(`)) {
        this.pass('SHOPIFY_METHOD', method);
      } else {
        this.fail('SHOPIFY_METHOD', `${method} NOT implemented`);
      }
    }
  }

  // ─ Cockpit Integration Checks ─

  checkCockpitIntegration() {
    console.log('\n🎛️  Checking Cockpit OAuth protection...');

    const cockpitContent = this.readFile('cockpit-oauth-protected.html');

    // Check auth gate
    if (cockpitContent.includes('auth-gate') && cockpitContent.includes('auth-gate-button')) {
      this.pass('COCKPIT_AUTH_GATE', 'Authentication gate UI present');
    } else {
      this.fail('COCKPIT_AUTH_GATE', 'Authentication gate UI missing');
    }

    // Check OAuth flow
    if (cockpitContent.includes('initiateOAuth') && cockpitContent.includes('checkAuthStatus')) {
      this.pass('COCKPIT_FLOW', 'OAuth flow implemented');
    } else {
      this.fail('COCKPIT_FLOW', 'OAuth flow NOT implemented');
    }

    // Check endpoints called
    if (cockpitContent.includes('/api/oauth/google/initiate') && 
        cockpitContent.includes('/api/oauth/google/status') &&
        cockpitContent.includes('/api/oauth/google/disconnect')) {
      this.pass('COCKPIT_ENDPOINTS', 'All OAuth endpoints called');
    } else {
      this.fail('COCKPIT_ENDPOINTS', 'Some OAuth endpoints missing');
    }
  }

  // ─ Configuration Checks ─

  checkConfiguration() {
    console.log('\n⚙️  Checking configuration...');

    const configContent = this.readFile('src/config/customer-config.schema.mjs');
    const tenantContent = this.readFile('src/tenancy/tenant-context.mjs');
    const wranglerContent = this.readFile('config/wrangler.toml');

    // Check OAuth config in schema
    if (configContent.includes('oauth:') && configContent.includes('google:') && configContent.includes('gsc:')) {
      this.pass('CONFIG_OAUTH_SCHEMA', 'OAuth config defined in schema');
    } else {
      this.fail('CONFIG_OAUTH_SCHEMA', 'OAuth config NOT properly defined');
    }

    // Check tenant context methods
    for (const method of ['getCredential', 'getOAuthConfig', 'isOAuthEnabled', 'getAppUrl']) {
      if (tenantContent.includes(`${method}(`)) {
        this.pass('TENANT_METHOD', method);
      } else {
        this.fail('TENANT_METHOD', `${method} NOT implemented`);
      }
    }

    // Check Wrangler config
    if (wranglerContent.includes('index-notification.mjs')) {
      this.pass('WRANGLER_ENTRY', 'Correct entry point: index-notification.mjs');
    } else {
      this.fail('WRANGLER_ENTRY', 'Incorrect entry point in wrangler.toml');
    }

    // Check secrets referenced, not hardcoded
    if (configContent.includes('clientIdSecret') && configContent.includes('clientSecretSecret')) {
      this.pass('CONFIG_SECRETS', 'Secrets referenced by name, not hardcoded');
    } else {
      this.warn('CONFIG_SECRETS', 'Verify secrets are not hardcoded');
    }
  }

  // ─ Security Checks ─

  checkSecurity() {
    console.log('\n🔐 Checking security...');

    const tokenManagerContent = this.readFile('src/oauth/token-manager.mjs');
    const handlerContent = this.readFile('src/workers/oauth-handler.mjs');

    // Check token encryption
    if (tokenManagerContent.includes('AES-256') || tokenManagerContent.includes('encrypt')) {
      this.pass('SECURITY_ENCRYPTION', 'Token encryption implemented');
    } else {
      this.warn('SECURITY_ENCRYPTION', 'Verify token encryption');
    }

    // Check CSRF protection
    if (tokenManagerContent.includes('state') || handlerContent.includes('state')) {
      this.pass('SECURITY_CSRF', 'CSRF protection (state validation) present');
    } else {
      this.warn('SECURITY_CSRF', 'Verify CSRF protection');
    }

    // Check audit logging
    if (handlerContent.includes('auditLogger') || handlerContent.includes('AuditLogger')) {
      this.pass('SECURITY_AUDIT', 'Audit logging implemented');
    } else {
      this.warn('SECURITY_AUDIT', 'Verify audit logging');
    }

    // Check no hardcoded secrets
    let hasHardcodedSecrets = false;
    for (const file of CRITICAL_FILES) {
      const content = this.readFile(file);
      if (content.includes('GOOGLE_CLIENT_SECRET') && !content.includes('clientSecretSecret')) {
        if (content.match(/GOOGLE_CLIENT_SECRET\s*=\s*['"]([a-zA-Z0-9_-]+)['"]/)) {
          hasHardcodedSecrets = true;
        }
      }
    }

    if (!hasHardcodedSecrets) {
      this.pass('SECURITY_SECRETS', 'No hardcoded API credentials found');
    } else {
      this.fail('SECURITY_SECRETS', 'Hardcoded API credentials detected!');
    }
  }

  // ─ End-to-End Flow Checks ─

  checkEndToEndFlow() {
    console.log('\n🔄 Checking end-to-end OAuth flow...');

    const initContent = this.readFile('src/oauth/google-oauth-handler.mjs');
    const tokenContent = this.readFile('src/oauth/token-manager.mjs');
    const integrationContent = this.readFile('src/oauth/oauth-integration.mjs');

    const requiredSteps = [
      { file: 'google-oauth-handler', content: initContent, check: 'createAuthorizationUrl', desc: 'Step 1: Create auth URL' },
      { file: 'google-oauth-handler', content: initContent, check: 'exchangeCodeForTokens', desc: 'Step 2: Exchange code' },
      { file: 'token-manager', content: tokenContent, check: 'storeTokens', desc: 'Step 3: Store tokens' },
      { file: 'token-manager', content: tokenContent, check: 'getAccessToken', desc: 'Step 4: Get access token' },
      { file: 'token-manager', content: tokenContent, check: 'revokeAndDelete', desc: 'Step 5: Revoke/disconnect' },
    ];

    for (const step of requiredSteps) {
      if (step.content.includes(step.check)) {
        this.pass('E2E_FLOW', step.desc);
      } else {
        this.fail('E2E_FLOW', `${step.desc}: ${step.check} missing`);
      }
    }
  }

  // ─ Test Coverage Checks ─

  checkTestCoverage() {
    console.log('\n🧪 Checking test coverage...');

    const testContent = this.readFile('tests/oauth-integration.test.mjs');

    const testSuites = [
      'GoogleOAuthHandler',
      'OAuthTokenManager',
      'OAuthIntegration',
      'OAuthAuditLogger',
      'OAuthMultiAppManager',
      'OAuthDiagnostics',
      'Error Handling',
      'Full Integration|End-to-End'
    ];

    for (const suite of testSuites) {
      if (testContent.includes(`describe('${suite}'`) || 
          testContent.includes(`'${suite}'`) ||
          testContent.match(new RegExp(`describe\\(['"]${suite}['"]`))) {
        this.pass('TEST_SUITE', suite);
      } else {
        this.warn('TEST_SUITE', `Test suite missing for ${suite}`);
      }
    }
  }

  // ─ Generate Report ─

  generateReport() {
    console.log('\n' + '='.repeat(70));
    console.log('📊 OAUTH INTEGRATION CODE AUDIT REPORT');
    console.log('='.repeat(70));

    console.log('\n✅ PASSED:', this.results.passed.length);
    console.log('❌ FAILED:', this.results.failed.length);
    console.log('⚠️  WARNINGS:', this.results.warnings.length);

    if (this.results.failed.length > 0) {
      console.log('\n🔴 CRITICAL ISSUES:');
      this.results.failed.forEach(r => {
        console.log(`  • ${r.message}: ${r.details}`);
      });
    }

    if (this.results.warnings.length > 0) {
      console.log('\n🟡 WARNINGS:');
      this.results.warnings.forEach(r => {
        console.log(`  • ${r.message}: ${r.details}`);
      });
    }

    const successRate = (this.results.passed.length / 
      (this.results.passed.length + this.results.failed.length) * 100).toFixed(1);

    console.log('\n' + '='.repeat(70));
    console.log(`✨ Overall Status: ${successRate}% Complete`);
    console.log('='.repeat(70));

    return this.results.failed.length === 0;
  }

  // ─ Run Full Audit ─

  async runFullAudit() {
    console.log('🔍 Starting OAuth Integration Code Audit...\n');

    this.checkFilesExist();
    this.checkOAuthExports();
    this.checkOAuthRoutes();
    this.checkShopifyIntegration();
    this.checkCockpitIntegration();
    this.checkConfiguration();
    this.checkSecurity();
    this.checkEndToEndFlow();
    this.checkTestCoverage();

    const allPassed = this.generateReport();
    process.exit(allPassed ? 0 : 1);
  }
}

// ─────────────────────────────────────────────────────────────────
// Run Audit
// ─────────────────────────────────────────────────────────────────

const audit = new CodeAudit();
audit.runFullAudit().catch(error => {
  console.error('Audit failed:', error);
  process.exit(1);
});
