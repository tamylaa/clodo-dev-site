#!/usr/bin/env node

function readArg(name, fallback = '') {
    const prefixed = `--${name}=`;
    const direct = process.argv.find((arg) => arg.startsWith(prefixed));
    if (direct) {
        return direct.slice(prefixed.length);
    }
    const index = process.argv.indexOf(`--${name}`);
    if (index >= 0 && process.argv[index + 1]) {
        return process.argv[index + 1];
    }
    return fallback;
}

const baseUrl = readArg('base-url', process.env.VISIBILITY_ANALYTICS_URL || '').replace(/\/$/, '');
const adminToken = readArg('admin-token', process.env.ADMIN_TOKEN || process.env.VISIBILITY_ADMIN_TOKEN || '');
const limit = Number(readArg('limit', '50')) || 50;
const dryRun = process.argv.includes('--dry-run');

if (!baseUrl || !adminToken) {
    console.error(
        'Usage: node scripts/replay-telemetry-dlq.mjs --base-url https://worker.example --admin-token <token> [--limit 50] [--dry-run]'
    );
    process.exit(1);
}

const response = await fetch(`${baseUrl}/platform/dlq/replay`, {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ limit, dryRun }),
});

const text = await response.text();
let payload;
try {
    payload = JSON.parse(text);
} catch {
    payload = { raw: text };
}

console.log(JSON.stringify({ status: response.status, ok: response.ok, ...payload }, null, 2));
if (!response.ok || payload.ok === false) {
    process.exit(1);
}