#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const COVERAGE_PATH = resolve(process.cwd(), 'coverage', 'coverage-final.json');
const COVERAGE_SUMMARY_PATH = resolve(process.cwd(), 'coverage', 'coverage-summary.json');

const thresholds = {
    statements: Number(process.env.COVERAGE_MIN_STATEMENTS || 72),
    functions: Number(process.env.COVERAGE_MIN_FUNCTIONS || 72),
    branches: Number(process.env.COVERAGE_MIN_BRANCHES || 62),
    lines: Number(process.env.COVERAGE_MIN_LINES || 72),
};

function fail(message) {
    console.error(`ERROR: ${message}`);
    process.exit(1);
}

function pct(covered, total) {
    if (!total) {
        return 100;
    }
    return (covered / total) * 100;
}

if (!existsSync(COVERAGE_PATH) && !existsSync(COVERAGE_SUMMARY_PATH)) {
    fail(
        `Coverage report not found at ${COVERAGE_PATH} or ${COVERAGE_SUMMARY_PATH}. Run tests with coverage reporters enabled before this check.`
    );
}

if (existsSync(COVERAGE_SUMMARY_PATH)) {
    const rawSummary = readFileSync(COVERAGE_SUMMARY_PATH, 'utf8');
    const parsed = JSON.parse(rawSummary);
    const summary = parsed.total;
    const actual = {
        statements: Number(summary.statements?.pct || 0),
        functions: Number(summary.functions?.pct || 0),
        branches: Number(summary.branches?.pct || 0),
        lines: Number(summary.lines?.pct || 0),
    };

    console.log('Coverage summary:');
    for (const key of Object.keys(actual)) {
        console.log(`- ${key}: ${actual[key].toFixed(2)}% (min ${thresholds[key]}%)`);
    }

    const failed = Object.keys(actual).filter((key) => actual[key] < thresholds[key]);
    if (failed.length > 0) {
        fail(`Coverage thresholds not met for: ${failed.join(', ')}`);
    }

    console.log('Coverage gate passed.');
    process.exit(0);
}

const raw = readFileSync(COVERAGE_PATH, 'utf8');
const coverage = JSON.parse(raw);

const totals = {
    statements: { covered: 0, total: 0 },
    functions: { covered: 0, total: 0 },
    branches: { covered: 0, total: 0 },
    lines: { covered: 0, total: 0 },
};

for (const file of Object.values(coverage)) {
    for (const id of Object.keys(file.s || {})) {
        totals.statements.total += 1;
        totals.lines.total += 1;
        if (file.s[id] > 0) {
            totals.statements.covered += 1;
            totals.lines.covered += 1;
        }
    }

    for (const id of Object.keys(file.f || {})) {
        totals.functions.total += 1;
        if (file.f[id] > 0) {
            totals.functions.covered += 1;
        }
    }

    for (const id of Object.keys(file.b || {})) {
        const branches = file.b[id] || [];
        for (const hit of branches) {
            totals.branches.total += 1;
            if (hit > 0) {
                totals.branches.covered += 1;
            }
        }
    }
}

const actual = {
    statements: pct(totals.statements.covered, totals.statements.total),
    functions: pct(totals.functions.covered, totals.functions.total),
    branches: pct(totals.branches.covered, totals.branches.total),
    lines: pct(totals.lines.covered, totals.lines.total),
};

console.log('Coverage summary:');
for (const key of Object.keys(actual)) {
    console.log(`- ${key}: ${actual[key].toFixed(2)}% (min ${thresholds[key]}%)`);
}

const failed = Object.keys(actual).filter((key) => actual[key] < thresholds[key]);
if (failed.length > 0) {
    fail(`Coverage thresholds not met for: ${failed.join(', ')}`);
}

console.log('Coverage gate passed.');
