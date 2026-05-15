/**
 * Contracts — Public API
 *
 * Import everything from here:
 *   import { buildContracts, createAnalyticsData, createAppState } from '../contracts/index.mjs';
 *
 * @module contracts
 */

export {
  defaultAnalyticsData,
  defaultConsolidatedData,
  defaultSummary,
  defaultMetadata,
  defaultAIEngineStatus,
  defaultBranding,
  defaultTenantInfo,
  defaultInjections,
  defaultLoopProofSummary,
  defaultAmplificationInsights,
} from './analytics-data.mjs';

export {
  defaultAppState,
  defaultDataSources,
  defaultEnrichment,
  defaultSections,
} from './app-state.mjs';

export { createAnalyticsData, createAppState, buildContracts } from './factory.mjs';

export {
  ATTRIBUTION_MODELS,
  ATTRIBUTION_EVENTS,
  ATTRIBUTION_REQUIRED_FIELDS,
  validateAttributionEventShape,
} from './attribution-data.mjs';
