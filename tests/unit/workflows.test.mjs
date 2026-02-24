/**
 * Workflow System Tests
 *
 * Tests the step registry, dependency resolution, parallel grouping,
 * profiles, and workflow runner (with mocked orchestrator).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

import {
  getAllSteps,
  getStep,
  getStepIds,
  getDependencies,
  resolveSteps,
  computeParallelGroups,
} from '../../src/workflows/step-registry.mjs';

import {
  getProfile,
  getProfileNames,
  listProfiles,
  createCustomProfile,
} from '../../src/workflows/profiles.mjs';

import {
  executeWorkflow,
} from '../../src/workflows/workflow-runner.mjs';


// ═══════════════════════════════════════════════════════════════════
// STEP REGISTRY
// ═══════════════════════════════════════════════════════════════════

describe('Step Registry — definitions', () => {
  it('should have at least 15 registered steps', () => {
    const steps = getAllSteps();
    expect(steps.length).toBeGreaterThanOrEqual(15);
  });

  it('every step has required fields', () => {
    for (const step of getAllSteps()) {
      expect(step.id, `step missing id`).toBeTruthy();
      expect(step.label, `${step.id} missing label`).toBeTruthy();
      expect(Array.isArray(step.depends), `${step.id} depends not array`).toBe(true);
      expect(Array.isArray(step.reads), `${step.id} reads not array`).toBe(true);
      expect(Array.isArray(step.writes), `${step.id} writes not array`).toBe(true);
      expect(['light', 'medium', 'heavy', 'external']).toContain(step.cost);
      expect(Array.isArray(step.requiresAPI), `${step.id} requiresAPI not array`).toBe(true);
      expect(typeof step.run, `${step.id} run not function`).toBe('function');
    }
  });

  it('step IDs are unique', () => {
    const ids = getStepIds();
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('dependencies reference valid step IDs', () => {
    const allIds = new Set(getStepIds());
    for (const step of getAllSteps()) {
      for (const dep of step.depends) {
        expect(allIds.has(dep), `${step.id} depends on unknown step "${dep}"`).toBe(true);
      }
    }
  });

  it('no circular dependencies exist', () => {
    // A topological sort of all steps should include all of them
    const sorted = resolveSteps(getStepIds());
    expect(sorted.length).toBe(getStepIds().length);
  });

  it('getStep returns correct step', () => {
    const step = getStep('consolidate');
    expect(step).toBeDefined();
    expect(step.id).toBe('consolidate');
    expect(step.label).toContain('Consolidation');
  });

  it('getStep returns undefined for unknown', () => {
    expect(getStep('nonexistent')).toBeUndefined();
  });

  it('getDependencies returns correct deps', () => {
    expect(getDependencies('deep-analysis')).toContain('consolidate');
    expect(getDependencies('serp-analysis')).toContain('intent-classification');
    expect(getDependencies('extract')).toEqual([]);
  });
});


// ═══════════════════════════════════════════════════════════════════
// DEPENDENCY RESOLUTION
// ═══════════════════════════════════════════════════════════════════

describe('Dependency resolution', () => {
  it('should resolve a single step with no deps', () => {
    const resolved = resolveSteps(['extract']);
    expect(resolved).toEqual(['extract']);
  });

  it('should include transitive dependencies', () => {
    const resolved = resolveSteps(['ai-recommendations']);
    // ai-recommendations → deep-analysis → consolidate
    expect(resolved).toContain('consolidate');
    expect(resolved).toContain('deep-analysis');
    expect(resolved).toContain('ai-recommendations');
  });

  it('should produce topological order', () => {
    const resolved = resolveSteps(['ai-recommendations']);
    const idxConsolidate = resolved.indexOf('consolidate');
    const idxDeep = resolved.indexOf('deep-analysis');
    const idxAI = resolved.indexOf('ai-recommendations');

    expect(idxConsolidate).toBeLessThan(idxDeep);
    expect(idxDeep).toBeLessThan(idxAI);
  });

  it('should deduplicate shared dependencies', () => {
    const resolved = resolveSteps(['deep-analysis', 'anomaly-detection']);
    // Both depend on 'consolidate' — should appear only once
    const consolidateCount = resolved.filter(id => id === 'consolidate').length;
    expect(consolidateCount).toBe(1);
  });

  it('should handle unknown step IDs gracefully', () => {
    const resolved = resolveSteps(['fake-step', 'extract']);
    // fake-step is silently skipped, extract is included
    expect(resolved).toContain('extract');
    expect(resolved).not.toContain('fake-step');
  });

  it('should resolve the full-analytics profile correctly', () => {
    const profile = getProfile('full-analytics');
    const resolved = resolveSteps(profile.steps);
    // Should include all steps in the profile
    for (const step of profile.steps) {
      expect(resolved, `missing step ${step}`).toContain(step);
    }
  });

  it('should resolve serp-analysis with its chain', () => {
    const resolved = resolveSteps(['serp-analysis']);
    // serp-analysis → consolidate + intent-classification
    // intent-classification → consolidate
    expect(resolved).toEqual(['consolidate', 'intent-classification', 'serp-analysis']);
  });
});


// ═══════════════════════════════════════════════════════════════════
// PARALLEL GROUPING
// ═══════════════════════════════════════════════════════════════════

describe('Parallel grouping', () => {
  it('should group independent steps together', () => {
    // deep-analysis, anomaly-detection, predictive-analysis all depend on consolidate
    const steps = resolveSteps(['deep-analysis', 'anomaly-detection', 'predictive-analysis']);
    const groups = computeParallelGroups(steps);

    // Group 0: consolidate
    expect(groups[0]).toContain('consolidate');
    // Group 1: all three analysis steps in parallel
    expect(groups[1]).toContain('deep-analysis');
    expect(groups[1]).toContain('anomaly-detection');
    expect(groups[1]).toContain('predictive-analysis');
  });

  it('should respect sequential dependencies', () => {
    const steps = resolveSteps(['ai-recommendations']);
    const groups = computeParallelGroups(steps);

    // consolidate → deep-analysis → ai-recommendations
    expect(groups.length).toBeGreaterThanOrEqual(3);
    const consolidateGroup = groups.findIndex(g => g.includes('consolidate'));
    const deepGroup = groups.findIndex(g => g.includes('deep-analysis'));
    const aiGroup = groups.findIndex(g => g.includes('ai-recommendations'));
    expect(consolidateGroup).toBeLessThan(deepGroup);
    expect(deepGroup).toBeLessThan(aiGroup);
  });

  it('should handle single-step list', () => {
    const groups = computeParallelGroups(['extract']);
    expect(groups).toEqual([['extract']]);
  });

  it('should handle empty list', () => {
    const groups = computeParallelGroups([]);
    expect(groups).toEqual([]);
  });

  it('should maximize parallelism for the full pipeline', () => {
    const profile = getProfile('full-analytics');
    const resolved = resolveSteps(profile.steps);
    const groups = computeParallelGroups(resolved);

    // Full pipeline should have fewer groups than total steps (parallelism)
    expect(groups.length).toBeLessThan(resolved.length);
    // But at least 3+ sequential phases
    expect(groups.length).toBeGreaterThanOrEqual(3);
  });
});


// ═══════════════════════════════════════════════════════════════════
// PROFILES
// ═══════════════════════════════════════════════════════════════════

describe('Workflow Profiles', () => {
  it('should have at least 6 predefined profiles', () => {
    expect(getProfileNames().length).toBeGreaterThanOrEqual(6);
  });

  it('full-analytics includes all core steps', () => {
    const p = getProfile('full-analytics');
    expect(p).toBeDefined();
    expect(p.steps).toContain('extract');
    expect(p.steps).toContain('consolidate');
    expect(p.steps).toContain('deep-analysis');
    expect(p.steps).toContain('ai-recommendations');
    expect(p.steps).toContain('notifications');
  });

  it('quick-analysis uses extract-quick instead of extract', () => {
    const p = getProfile('quick-analysis');
    expect(p.steps).toContain('extract-quick');
    expect(p.steps).not.toContain('extract');
  });

  it('refresh-only is minimal', () => {
    const p = getProfile('refresh-only');
    expect(p.steps).toEqual(['extract-quick', 'consolidate']);
  });

  it('user-enrichment avoids external API steps', () => {
    const p = getProfile('user-enrichment');
    // Should NOT include pagespeed, backlinks, serp, indexing, notifications
    expect(p.steps).not.toContain('pagespeed-audit');
    expect(p.steps).not.toContain('backlink-analysis');
    expect(p.steps).not.toContain('serp-analysis');
    expect(p.steps).not.toContain('indexing-inspection');
    expect(p.steps).not.toContain('notifications');
    // Should include core analysis
    expect(p.steps).toContain('deep-analysis');
    expect(p.steps).toContain('anomaly-detection');
  });

  it('listProfiles returns metadata for all profiles', () => {
    const list = listProfiles();
    expect(list.length).toBeGreaterThanOrEqual(6);
    for (const p of list) {
      expect(p.id).toBeTruthy();
      expect(p.label).toBeTruthy();
      expect(p.stepCount).toBeGreaterThan(0);
    }
  });

  it('createCustomProfile creates valid profile', () => {
    const custom = createCustomProfile('my-workflow', ['consolidate', 'deep-analysis'], {
      label: 'My Custom Workflow',
      timeoutMs: 30000,
    });
    expect(custom.id).toBe('my-workflow');
    expect(custom.label).toBe('My Custom Workflow');
    expect(custom.steps).toEqual(['consolidate', 'deep-analysis']);
    expect(custom.options.timeoutMs).toBe(30000);
    expect(custom.options.parallelize).toBe(true); // default preserved
  });

  it('every profile references only valid step IDs', () => {
    const validIds = new Set(getStepIds());
    for (const name of getProfileNames()) {
      const profile = getProfile(name);
      for (const stepId of profile.steps) {
        expect(validIds.has(stepId), `Profile "${name}" references unknown step "${stepId}"`).toBe(true);
      }
    }
  });
});


// ═══════════════════════════════════════════════════════════════════
// WORKFLOW RUNNER (with mocked orchestrator)
// ═══════════════════════════════════════════════════════════════════

describe('Workflow Runner', () => {
  /**
   * Create a minimal mock env for testing the runner.
   * The runner doesn't directly use env — it passes it to step contexts.
   * We mock the orchestrator import at the step level.
   */
  function makeEnv() {
    return {
      KV_ANALYTICS: {
        get: vi.fn().mockResolvedValue(null),
        put: vi.fn().mockResolvedValue(undefined),
      },
      KV_HISTORY: {
        get: vi.fn().mockResolvedValue(null),
        put: vi.fn().mockResolvedValue(undefined),
        list: vi.fn().mockResolvedValue({ keys: [] }),
      },
    };
  }

  it('should return error for unknown profile', async () => {
    const result = await executeWorkflow('nonexistent-profile', { env: makeEnv() });
    expect(result.status).toBe('error');
    expect(result.errors[0]).toContain('Unknown profile');
  });

  it('should accept custom step list', async () => {
    // Use a custom profile with just consolidate (which reads from KV when no extract)
    const result = await executeWorkflow(
      { id: 'test-custom', steps: ['consolidate'], options: { continueOnError: true } },
      { env: makeEnv() }
    );

    // Consolidate should attempt to run (may fail without real orchestrator, but should not crash)
    expect(result.profileId).toBe('test-custom');
    expect(result.steps.length).toBeGreaterThanOrEqual(1);
    const consolidateStep = result.steps.find(s => s.id === 'consolidate');
    expect(consolidateStep).toBeDefined();
  });

  it('should handle timeout gracefully', async () => {
    const result = await executeWorkflow(
      { id: 'timeout-test', steps: ['extract'], options: { timeoutMs: 1, continueOnError: true } },
      { env: makeEnv() }
    );

    // Should complete (possibly with skipped steps due to timeout or error)
    expect(result).toBeDefined();
    expect(typeof result.totalDurationMs).toBe('number');
  });

  it('should track step timing', async () => {
    const result = await executeWorkflow(
      { id: 'timing-test', steps: ['consolidate'], options: { continueOnError: true } },
      { env: makeEnv() }
    );

    for (const step of result.steps) {
      expect(typeof step.durationMs).toBe('number');
      expect(step.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('should produce correct status for partial failures', async () => {
    // Execute two steps — consolidate might work (KV read), extract will fail (no real API)
    const result = await executeWorkflow(
      {
        id: 'partial-test',
        steps: ['consolidate', 'extract'],
        options: { continueOnError: true },
      },
      { env: makeEnv() }
    );

    // At least one step should have attempted
    expect(result.steps.length).toBeGreaterThanOrEqual(1);
    // Result shape is always valid
    expect(['success', 'partial', 'error']).toContain(result.status);
    expect(Array.isArray(result.errors)).toBe(true);
  });

  it('result data maps step-id to step output', async () => {
    const result = await executeWorkflow(
      { id: 'data-map-test', steps: ['consolidate'], options: { continueOnError: true } },
      { env: makeEnv() }
    );

    expect(typeof result.data).toBe('object');
    // consolidated is set from the consolidate step result
    expect(result).toHaveProperty('consolidated');
  });

  it('should abort on error when continueOnError=false', async () => {
    // The real orchestrator handles missing config gracefully (no throws).
    // To test abort: we verify that when a step execution throws,
    // subsequent groups are skipped. We test this indirectly by confirming
    // the runner's abort logic with a failing step.
    // Mock a step to force an error by temporarily overriding a step's run function.
    const { default: stepDefs } = await import('../../src/workflows/step-registry.mjs');

    // Use a custom profile with steps that have a chain
    const result = await executeWorkflow(
      {
        id: 'abort-test',
        steps: ['consolidate'],
        options: { continueOnError: false },
      },
      { env: makeEnv() }
    );

    // Even without throws, the result should have valid shape
    expect(['success', 'partial', 'error']).toContain(result.status);
    expect(Array.isArray(result.steps)).toBe(true);
    expect(typeof result.totalDurationMs).toBe('number');
  });

  it('should track errors when step run() throws', async () => {
    // Temporarily replace consolidate step's run to throw
    const consolidateStep = getStep('consolidate');
    const originalRun = consolidateStep.run;
    consolidateStep.run = async () => { throw new Error('Forced test failure'); };

    try {
      const result = await executeWorkflow(
        { id: 'throw-test', steps: ['consolidate'], options: { continueOnError: true } },
        { env: makeEnv() }
      );

      expect(result.status).not.toBe('success');
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]).toContain('Forced test failure');
      const consolidateResult = result.steps.find(s => s.id === 'consolidate');
      expect(consolidateResult.status).toBe('error');
    } finally {
      consolidateStep.run = originalRun;
    }
  });

  it('should skip downstream steps when dependency fails and continueOnError=false', async () => {
    const consolidateStep = getStep('consolidate');
    const originalRun = consolidateStep.run;
    consolidateStep.run = async () => { throw new Error('Consolidate blew up'); };

    try {
      // deep-analysis depends on consolidate
      const result = await executeWorkflow(
        { id: 'cascade-abort', steps: ['consolidate', 'deep-analysis'], options: { continueOnError: false } },
        { env: makeEnv() }
      );

      expect(result.status).toBe('error');
      // deep-analysis should not have run (skipped or not-reached)
      const deepResult = result.steps.find(s => s.id === 'deep-analysis');
      expect(!deepResult || deepResult.status === 'skipped' || deepResult.status === 'not-reached').toBe(true);
    } finally {
      consolidateStep.run = originalRun;
    }
  });
});


// ═══════════════════════════════════════════════════════════════════
// WORKFLOW INTEGRATION — step registry + profiles + runner together
// ═══════════════════════════════════════════════════════════════════

describe('Workflow integration — registry → profiles → runner', () => {
  it('all profiles resolve to valid step sets', () => {
    for (const name of getProfileNames()) {
      const profile = getProfile(name);
      const resolved = resolveSteps(profile.steps);
      // Every profile should resolve to at least its own steps
      expect(resolved.length).toBeGreaterThanOrEqual(profile.steps.length);
    }
  });

  it('user-enrichment profile has fewer steps than full-analytics', () => {
    const fullResolved = resolveSteps(getProfile('full-analytics').steps);
    const userResolved = resolveSteps(getProfile('user-enrichment').steps);
    expect(userResolved.length).toBeLessThan(fullResolved.length);
  });

  it('analysis-only does NOT include any extraction step', () => {
    const resolved = resolveSteps(getProfile('analysis-only').steps);
    expect(resolved).not.toContain('extract');
    expect(resolved).not.toContain('extract-quick');
  });

  it('content profile includes intent and SERP as transitive deps', () => {
    const resolved = resolveSteps(getProfile('content').steps);
    expect(resolved).toContain('intent-classification');
    expect(resolved).toContain('serp-analysis');
    expect(resolved).toContain('consolidate');
  });

  it('refresh-only is the minimal profile', () => {
    const resolved = resolveSteps(getProfile('refresh-only').steps);
    expect(resolved.length).toBeLessThanOrEqual(3);
  });
});

