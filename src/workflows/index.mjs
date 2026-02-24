/**
 * Workflows — Public API
 *
 * Re-exports the three modules:
 *   - step-registry: Step definitions, dependency resolution
 *   - profiles: Predefined workflow compositions
 *   - workflow-runner: Execution engine
 *
 * @module workflows
 */

export {
  getAllSteps,
  getStep,
  getStepIds,
  getDependencies,
  resolveSteps,
  computeParallelGroups,
} from './step-registry.mjs';

export {
  getProfile,
  getProfileNames,
  listProfiles,
  createCustomProfile,
} from './profiles.mjs';

export {
  executeWorkflow,
  executeSingleStep,
} from './workflow-runner.mjs';

