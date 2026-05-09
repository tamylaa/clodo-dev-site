#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '../..');

const candidateSpecs = [
    'tests/e2e/outbound-settings-visual.spec.mjs',
    'tests/e2e/outbound-approval-pending-visual.spec.mjs',
    'tests/e2e/settings-visual-regression.spec.mjs',
];

const selectedSpecs = candidateSpecs.filter((relativePath) =>
    fs.existsSync(path.join(repoRoot, relativePath)),
);

if (selectedSpecs.length === 0) {
    console.error('No outbound settings visual specs found.');
    process.exit(1);
}

const passthroughArgs = process.argv.slice(2);
const args = [
    'playwright',
    'test',
    '--config',
    'tests/e2e/playwright.config.mjs',
    ...selectedSpecs,
    '--grep',
    'Outbound',
    ...passthroughArgs,
];

const result = spawnSync('npx', args, {
    stdio: 'inherit',
    cwd: repoRoot,
    shell: process.platform === 'win32',
});

if (typeof result.status === 'number') {
    process.exit(result.status);
}

if (result.error) {
    console.error(result.error.message);
}

process.exit(1);
