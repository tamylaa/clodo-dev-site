#!/usr/bin/env node

import { spawn } from 'child_process';

const extraArgs = process.argv.slice(2);

const child = spawn(
    'npx',
    [
        'playwright',
        'test',
        '--config',
        'tests/e2e/playwright.config.mjs',
        'tests/e2e/cockpit-full.spec.mjs',
        '-g',
        'export menu opens and closes',
        '--reporter=line',
        '--output=test-results/playwright-local-smoke',
        ...extraArgs,
    ],
    {
        stdio: 'inherit',
        env: {
            ...process.env,
            LOCAL_DEV: '1',
        },
        shell: process.platform === 'win32',
    }
);

child.on('exit', (code) => {
    process.exit(code ?? 0);
});
