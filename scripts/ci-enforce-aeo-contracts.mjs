#!/usr/bin/env node

import { evaluateAeoReadiness } from '../src/analysis/aeo-readiness.mjs';
import { AEO_CONTRACTS_FIXTURE } from './config/aeo-ci-fixtures.mjs';

function fail(message) {
  console.error(`[ci:aeo:contracts] ${message}`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

const fixture = AEO_CONTRACTS_FIXTURE;

const report = evaluateAeoReadiness(fixture);

assert(typeof report === 'object' && report !== null, 'report object is required.');
assert(Array.isArray(report.dimensions), 'dimensions must be an array.');
assert(report.dimensions.length === 10, `expected 10 dimensions, received ${report.dimensions.length}.`);

const weightSum = report.dimensions.reduce((sum, d) => sum + Number(d.weight || 0), 0);
assert(weightSum === 100, `dimension weights must sum to 100, received ${weightSum}.`);

for (const d of report.dimensions) {
  assert(Number.isFinite(d.score), `dimension ${d.name} has non-numeric score.`);
  assert(d.score >= 0 && d.score <= 5, `dimension ${d.name} score out of bounds: ${d.score}.`);
  assert(Number.isFinite(d.weightedScore), `dimension ${d.name} has invalid weightedScore.`);
  assert(Array.isArray(d.evidence), `dimension ${d.name} must include evidence array.`);
  assert(['Low', 'Medium', 'High'].includes(d.confidence), `dimension ${d.name} has invalid confidence.`);
  assert(
    ['measured', 'estimated', 'not_verifiable'].includes(d.measurementState),
    `dimension ${d.name} has invalid measurementState.`
  );
  assert(Array.isArray(d.missingSourceIds), `dimension ${d.name} missingSourceIds must be an array.`);
}

assert(Number.isFinite(report.overallScoreRaw), 'overallScoreRaw must be numeric.');
assert(Number.isFinite(report.overallScore), 'overallScore must be numeric.');
assert(report.overallScore >= 0 && report.overallScore <= 100, `overallScore out of bounds: ${report.overallScore}.`);
assert(
  ['Not Ready', 'Partially Ready', 'Ready'].includes(report.readiness),
  `invalid readiness label: ${report.readiness}.`
);

assert(Array.isArray(report.topStrengths) && report.topStrengths.length > 0, 'topStrengths must be populated.');
assert(Array.isArray(report.topRisks) && report.topRisks.length > 0, 'topRisks must be populated.');
assert(Array.isArray(report.findings), 'findings must be an array.');
assert(Array.isArray(report.plan30Day) && report.plan30Day.length === 4, 'plan30Day must include four weekly plans.');
assert(Array.isArray(report.validationChecks) && report.validationChecks.length > 0, 'validationChecks required.');
assert(report.availability && typeof report.availability === 'object', 'availability object is required.');
assert(
  ['measured', 'estimated', 'not_verifiable'].includes(report.availability.measurementState),
  'availability.measurementState is invalid.'
);
assert(['Low', 'Medium', 'High'].includes(report.availability.confidenceCap), 'availability.confidenceCap is invalid.');
assert(Number.isFinite(report.availability.overallScoreCap), 'availability.overallScoreCap must be numeric.');
assert(report.hardGates && typeof report.hardGates === 'object', 'hardGates object is required.');
assert(
  report.hardGates.schemaParity && typeof report.hardGates.schemaParity.pass === 'boolean',
  'hardGates.schemaParity.pass must be boolean.'
);
assert(
  report.hardGates.freshnessP90 && typeof report.hardGates.freshnessP90.pass === 'boolean',
  'hardGates.freshnessP90.pass must be boolean.'
);
assert(
  ['measured', 'estimated', 'not_verifiable'].includes(report.hardGates.schemaParity.measurementState),
  'hardGates.schemaParity.measurementState must be valid.'
);
assert(
  ['measured', 'estimated', 'not_verifiable'].includes(report.hardGates.freshnessP90.measurementState),
  'hardGates.freshnessP90.measurementState must be valid.'
);
assert(Array.isArray(report.hardGates.schemaParity.missingSourceIds), 'schemaParity missingSourceIds required.');
assert(Array.isArray(report.hardGates.freshnessP90.missingSourceIds), 'freshnessP90 missingSourceIds required.');
assert(report.sourceReadiness && typeof report.sourceReadiness === 'object', 'sourceReadiness object is required.');
assert(Array.isArray(report.sourceReadiness.pillars), 'sourceReadiness.pillars must be an array.');
assert(Array.isArray(report.sourceReadiness.prioritizedActions), 'sourceReadiness.prioritizedActions must be an array.');

const findingIds = new Set();
for (const finding of report.findings) {
  assert(/^AEO-\d{3}$/.test(finding.id), `invalid finding id format: ${finding.id}.`);
  assert(!findingIds.has(finding.id), `duplicate finding id: ${finding.id}.`);
  findingIds.add(finding.id);
  assert(['Critical', 'High', 'Medium', 'Low'].includes(finding.severity), `invalid severity: ${finding.severity}.`);
}

console.log('[ci:aeo:contracts] AEO report contract checks passed.');
