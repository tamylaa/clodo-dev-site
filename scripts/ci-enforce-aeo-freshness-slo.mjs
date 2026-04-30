#!/usr/bin/env node

import { evaluateFreshnessSlo } from '../src/analysis/freshness-slo.mjs';
import { AEO_FRESHNESS_SLO_FIXTURE } from './config/aeo-ci-fixtures.mjs';

function fail(message) {
  console.error(`[ci:aeo:freshness-slo] ${message}`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

const now = Date.now();
const dayMs = AEO_FRESHNESS_SLO_FIXTURE.dayMs;
const ages = AEO_FRESHNESS_SLO_FIXTURE.agesDays;

const fixture = {
  pages: ages.map((age, index) => ({
    url: `https://example.com/page-${index + 1}`,
    elements: {
      lastModifiedBest: new Date(now - age * dayMs).toISOString(),
    },
  })),
};

const result = evaluateFreshnessSlo(fixture, {
  p90MaxAgeDays: AEO_FRESHNESS_SLO_FIXTURE.p90MaxAgeDays,
});

assert(result && typeof result === 'object', 'result object is required.');
assert(result.available === true, 'result must be available for dated fixture.');
assert(Number.isFinite(result.p90AgeDays), 'p90AgeDays must be numeric.');
assert(result.p90AgeDays >= 0, 'p90AgeDays must be >= 0.');
assert(result.hardGateEligible === true, 'hard gate should be eligible for enough pages.');
assert(result.hardGatePass === true, 'hard gate should pass for fresh fixture.');

console.log('[ci:aeo:freshness-slo] Freshness SLO checks passed.');
