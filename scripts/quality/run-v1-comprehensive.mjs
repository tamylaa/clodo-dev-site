#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '../..');

const passthroughArgs = process.argv.slice(2);

const suites = [
    {
        name: 'v1-unit',
        cmd: 'npx',
        args: [
            'vitest',
            'run',
            'tests/unit/v1-parity-routes.test.mjs',
            'tests/unit/index-notification-coverage.test.mjs',
            'tests/unit/user-settings.test.mjs',
            'tests/unit/user-cockpit-coverage.test.mjs',
            'tests/unit/navigation-module-regression.test.mjs',
            'tests/unit/loading-page.test.mjs',
            'tests/unit/oauth-token-health-hardening.test.mjs',
        ],
    },
    {
        name: 'v1-integration',
        cmd: 'npx',
        args: [
            'vitest',
            'run',
            'tests/integration/agent-api-v1.test.mjs',
            'tests/integration/auth-lifecycle.test.mjs',
            'tests/integration/api-endpoints.test.mjs',
            'tests/integration/policy-engine.test.mjs',
        ],
    },
    {
        name: 'v1-e2e-cockpit',
        cmd: 'npx',
        args: [
            'playwright',
            'test',
            '--config',
            'tests/e2e/playwright.config.mjs',
            'tests/e2e/cockpit-visual-360.spec.mjs',
            '--reporter=list',
        ],
    },
    {
        name: 'v1-e2e-settings-outbound',
        cmd: 'npm',
        args: ['run', 'test:visual:settings:outbound', '--', '--reporter=list'],
    },
];

if (passthroughArgs.length > 0) {
    for (const suite of suites) {
        suite.args.push(...passthroughArgs);
    }
}

const summary = [];

for (const suite of suites) {
    const title = `\n=== ${suite.name} ===`;
    process.stdout.write(`${title}\n`);

    const result = spawnSync(suite.cmd, suite.args, {
        stdio: 'inherit',
        cwd: repoRoot,
        shell: process.platform === 'win32',
    });

    const status = typeof result.status === 'number' ? result.status : 1;
    summary.push({ suite: suite.name, status });

    if (status !== 0) {
        process.stderr.write(`\nSuite failed: ${suite.name} (exit ${status})\n`);
        break;
    }
}

process.stdout.write('\n=== v1 comprehensive summary ===\n');
for (const item of summary) {
    process.stdout.write(`${item.suite}: ${item.status === 0 ? 'PASS' : 'FAIL'}\n`);
}

const hasFailures = summary.some((item) => item.status !== 0);
process.exit(hasFailures ? 1 : 0);
