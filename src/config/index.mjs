/**
 * Config Module — Public API
 * 
 * Single import point for all config functionality.
 * 
 * Usage:
 *   import { loadConfig, loadConfigFromEnv, saveConfig } from '../config/index.mjs';
 *   import { validateConfig } from '../config/index.mjs';
 *   import { customerConfigDefaults, mergeWithDefaults } from '../config/index.mjs';
 *   import { extractDomain, siteUrlToHttps } from '../config/index.mjs';
 */

// Schema + defaults + merge
export {
  customerConfigDefaults,
  REQUIRED_FIELDS,
  deepMerge,
  mergeWithDefaults,
} from './customer-config.schema.mjs';

// Validation
export {
  validateConfig,
  assertValidConfig,
} from './config-validator.mjs';

// Loader
export {
  loadConfig,
  loadConfigFromEnv,
  saveConfig,
  configKey,
  clearConfigCache,
} from './config-loader.mjs';

// Env adapter
export {
  buildConfigFromEnv,
  extractDomain,
  siteUrlToHttps,
} from './env-adapter.mjs';
