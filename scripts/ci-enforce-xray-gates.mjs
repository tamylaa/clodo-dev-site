#!/usr/bin/env node

import { spawnSync } from 'node:child_process';

const gates = [
    {
        name: 'xray-critical-tests',
        command: 'npx',
        args: [
            'vitest',
            'run',
            'tests/unit/cockpit-payload-contracts.test.mjs',
            'tests/unit/cockpit-data-helpers.test.mjs',
            'tests/unit/rendering-data-flow.test.mjs',
            'tests/unit/period-toggle-summary-sync.test.mjs',
            'tests/unit/ai-view-provenance.test.mjs',
            'tests/unit/user-cockpit-ai-fallback-shape.test.mjs',
        ],
    },
    {
        name: 'xray-lint-boundaries',
        command: 'npx',
        args: [
            'eslint',
            'src/visualization/cockpit/utils/payload-contracts.mjs',
            'src/visualization/cockpit/utils/render-telemetry.mjs',
            'src/visualization/cockpit/utils/data-helpers.mjs',
            'src/visualization/cockpit/cockpit-renderer.mjs',
            'src/visualization/cockpit/components/ai-view.mjs',
            'src/api/user-cockpit-handler.mjs',
        ],
    },
];

for (const gate of gates) {
    console.log(`\n[XRAY-GATE] Running ${gate.name}`);
    const result = spawnSync(gate.command, gate.args, {
        stdio: 'inherit',
        shell: process.platform === 'win32',
    });
    if (result.status !== 0) {
        console.error(`[XRAY-GATE] FAILED: ${gate.name}`);
        process.exit(result.status || 1);
    }
    console.log(`[XRAY-GATE] Passed: ${gate.name}`);
}

console.log('\n[XRAY-GATE] All x-ray quality gates passed.');
