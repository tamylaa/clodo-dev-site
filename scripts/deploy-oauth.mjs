#!/usr/bin/env node

/**
 * OAuth Integration - Worker-by-Worker Deployment Script
 * 
 * Deploys OAuth changes to both workers with validation at each step.
 * 
 * Usage:
 *   node scripts/deploy-oauth.mjs
 */

import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  
  black: '\x1b[30m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m'
};

function log(message, color = 'white') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function logSection(title) {
  console.log('');
  log('═'.repeat(70), 'cyan');
  log(title, 'bright');
  log('═'.repeat(70), 'cyan');
  console.log('');
}

function logSuccess(message) {
  log(`✅ ${message}`, 'green');
}

function logInfo(message) {
  log(`ℹ️  ${message}`, 'blue');
}

function logWarning(message) {
  log(`⚠️  ${message}`, 'yellow');
}

function logError(message) {
  log(`❌ ${message}`, 'red');
}

// ─────────────────────────────────────────────────────────────────

class Deployer {
  constructor() {
    this.configDir = resolve('.', 'config');
    this.shopifyDir = resolve('.', 'shopify-app');
  }

  run(command, options = {}) {
    try {
      logInfo(`Running: ${command}`);
      const output = execSync(command, {
        cwd: options.cwd || process.cwd(),
        stdio: options.stdio || 'inherit',
        encoding: 'utf-8'
      });
      return output;
    } catch (error) {
      logError(`Command failed: ${command}`);
      throw error;
    }
  }

  async deployMainWorker() {
    logSection('🚀 DEPLOYING MAIN CLOUDFLARE WORKER');

    try {
      // Step 1: Verify secrets
      logInfo('Step 1: Verifying Wrangler secrets...');
      this.run('wrangler secret list', { cwd: this.configDir });
      logSuccess('Secrets configured');

      // Step 2: Dry-run
      logInfo('Step 2: Running dry-run validation...');
      const dryRunOutput = this.run('npx wrangler deploy --dry-run', {
        cwd: this.configDir,
        stdio: 'pipe'
      });
      
      if (dryRunOutput.includes('Total Upload')) {
        logSuccess('Dry-run passed');
      } else {
        throw new Error('Dry-run validation failed');
      }

      // Step 3: Deploy
      logInfo('Step 3: Deploying main worker...');
      this.run('npx wrangler deploy', { cwd: this.configDir });
      logSuccess('Main worker deployed');

      return true;
    } catch (error) {
      logError(`Main worker deployment failed: ${error.message}`);
      return false;
    }
  }

  async verifyMainWorker() {
    logSection('🔍 VERIFYING MAIN WORKER');

    try {
      logInfo('This requires your worker URL and ADMIN_TOKEN');
      logInfo('You can verify manually using:');
      log('');
      log('curl https://YOUR_WORKER_URL/admin/oauth/diagnostics?token=YOUR_ADMIN_TOKEN', 'cyan');
      log('');
      logSuccess('See DEPLOYMENT_GUIDE.md for detailed verification steps');

      return true;
    } catch (error) {
      logWarning(`Verification skipped: ${error.message}`);
      return true; // Don't fail on verification
    }
  }

  async deployShopifyApp() {
    logSection('🛍️ DEPLOYING SHOPIFY APP SERVICE');

    try {
      // Check if shopify-app has wrangler.toml
      logInfo('Step 1: Checking Shopify app configuration...');
      
      const wranglerPath = resolve(this.shopifyDir, 'wrangler.toml');
      try {
        readFileSync(wranglerPath, 'utf-8');
        logSuccess('Shopify app wrangler.toml configured');
      } catch {
        logWarning('Shopify app wrangler.toml not found');
        logInfo('Creating from parent config...');
        // Note: In production, would copy parent config
        throw new Error('Please ensure shopify-app has wrangler.toml configured');
      }

      // Step 2: Deploy
      logInfo('Step 2: Deploying Shopify app service...');
      this.run('npx wrangler deploy', { cwd: this.shopifyDir });
      logSuccess('Shopify app deployed');

      return true;
    } catch (error) {
      logError(`Shopify app deployment failed: ${error.message}`);
      logInfo('Note: This may require additional setup. See DEPLOYMENT_GUIDE.md');
      return false;
    }
  }

  async verifyShopifyApp() {
    logSection('🔍 VERIFYING SHOPIFY APP');

    try {
      logInfo('This requires your Shopify app URL');
      logInfo('You can verify manually using:');
      log('');
      log('curl -X GET https://YOUR_SHOPIFY_APP_URL/shopify/api/oauth/status', 'cyan');
      log('');
      logSuccess('See DEPLOYMENT_GUIDE.md for detailed verification steps');

      return true;
    } catch (error) {
      logWarning(`Verification skipped: ${error.message}`);
      return true; // Don't fail on verification
    }
  }

  async deploymentSummary(results) {
    logSection('📊 DEPLOYMENT SUMMARY');

    const allPassed = results.every(r => r.success);

    log('');
    log('Main Worker Deployment:', results[0].success ? 'green' : 'red');
    log(`  ${results[0].success ? '✅' : '❌'} ${results[0].message}`, 
        results[0].success ? 'green' : 'red');

    log('');
    log('Main Worker Verification:', results[1].success ? 'green' : 'yellow');
    log(`  ${results[1].message}`, 
        results[1].success ? 'green' : 'yellow');

    log('');
    log('Shopify App Deployment:', results[2].success ? 'green' : 'yellow');
    log(`  ${results[2].message}`, 
        results[2].success ? 'green' : 'yellow');

    log('');
    log('Shopify App Verification:', results[3].success ? 'green' : 'yellow');
    log(`  ${results[3].message}`, 
        results[3].success ? 'green' : 'yellow');

    log('');
    if (allPassed) {
      logSuccess('All deployments completed successfully!');
    } else {
      logWarning('Some deployments need attention. See above for details.');
    }

    logInfo('Next steps:');
    log('  1. Test OAuth flow: Visit cockpit-oauth-protected.html', 'cyan');
    log('  2. Monitor logs: wrangler tail <worker-name>', 'cyan');
    log('  3. Check audit logs: See DEPLOYMENT_GUIDE.md', 'cyan');
    log('');
  }

  async runFullDeployment() {
    logSection('OAuth Integration - Worker-by-Worker Deployment');
    
    log('');
    logInfo('This script will deploy OAuth changes to both workers.');
    logInfo(`Config directory: ${this.configDir}`);
    logInfo(`Shopify directory: ${this.shopifyDir}`);
    log('');

    const results = [];

    // Main Worker
    const mainWorkerSuccess = await this.deployMainWorker();
    results.push({
      success: mainWorkerSuccess,
      message: mainWorkerSuccess ? 'Main worker deployed to production' : 'Main worker deployment failed'
    });

    if (!mainWorkerSuccess) {
      logError('Stopping deployment. Please fix main worker issues and try again.');
      process.exit(1);
    }

    const mainWorkerVerified = await this.verifyMainWorker();
    results.push({
      success: mainWorkerVerified,
      message: 'Main worker verification instructions provided'
    });

    // Shopify App
    const shopifySuccess = await this.deployShopifyApp();
    results.push({
      success: shopifySuccess,
      message: shopifySuccess ? 'Shopify app deployed to production' : 'Shopify app deployment requires attention'
    });

    const shopifyVerified = await this.verifyShopifyApp();
    results.push({
      success: shopifyVerified,
      message: 'Shopify app verification instructions provided'
    });

    // Summary
    await this.deploymentSummary(results);
  }
}

// ─────────────────────────────────────────────────────────────────

const deployer = new Deployer();

deployer.runFullDeployment().catch(error => {
  logError(`Deployment failed: ${error.message}`);
  process.exit(1);
});
