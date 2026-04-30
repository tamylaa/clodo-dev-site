#!/usr/bin/env node

import { evaluateSchemaPageParity } from '../src/analysis/schema-page-parity.mjs';
import { AEO_SCHEMA_PARITY_FIXTURE } from './config/aeo-ci-fixtures.mjs';

function fail(message) {
  console.error(`[ci:aeo:schema-parity] ${message}`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

const fixture = AEO_SCHEMA_PARITY_FIXTURE;

const result = evaluateSchemaPageParity(fixture);

assert(result && typeof result === 'object', 'result object is required.');
assert(result.available === true, 'result must be available for non-empty fixture.');
assert(Number.isFinite(result.score), 'score must be numeric.');
assert(result.score >= 0 && result.score <= 5, `score out of bounds: ${result.score}`);
assert(result.hardGatePass === true, 'hard gate must pass for valid fixture.');
assert(result.invalidSchemaCount === 0, 'invalid schema count must be zero.');
assert(result.placeholderSchemaCount === 0, 'placeholder schema count must be zero.');

console.log('[ci:aeo:schema-parity] Schema-page parity checks passed.');
