#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function argValue(name, fallback = null) {
    const index = process.argv.indexOf(`--${name}`);
    if (index < 0) {
        return fallback;
    }
    return process.argv[index + 1] || fallback;
}

function parseDotEnv(content) {
    const result = {};
    const lines = String(content || '').split(/\r?\n/);

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }

        const eq = trimmed.indexOf('=');
        if (eq <= 0) {
            continue;
        }

        const key = trimmed.slice(0, eq).trim();
        const value = trimmed.slice(eq + 1).trim();
        result[key] = value;
    }

    return result;
}

async function probeStatus(baseUrl, endpoint, token) {
    if (!token) {
        return 'MISSING';
    }

    try {
        const res = await fetch(`${baseUrl}${endpoint}`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
        return String(res.status);
    } catch {
        return 'ERROR';
    }
}

async function main() {
    const baseUrl = argValue('base-url', 'https://visibility.clodo.dev');
    const endpoint = argValue('endpoint', '/admin/insights');
    const devVarsPath = resolve(process.cwd(), argValue('dev-vars', 'config/.dev.vars'));

    const fileVars = existsSync(devVarsPath)
        ? parseDotEnv(readFileSync(devVarsPath, 'utf8'))
        : {};

    const adminToken = fileVars.ADMIN_TOKEN || process.env.ADMIN_TOKEN || '';
    const rolloverToken = fileVars.ADMIN_TOKEN_ROLLOVER || process.env.ADMIN_TOKEN_ROLLOVER || '';

    const adminStatus = await probeStatus(baseUrl, endpoint, adminToken);
    const rolloverStatus = await probeStatus(baseUrl, endpoint, rolloverToken);

    console.log(`CHECK_BASE_URL=${baseUrl}`);
    console.log(`CHECK_ENDPOINT=${endpoint}`);
    console.log(`CHECK_DEV_VARS_PATH=${devVarsPath}`);
    console.log(`ADMIN_TOKEN_STATUS=${adminStatus}`);
    console.log(`ADMIN_TOKEN_ROLLOVER_STATUS=${rolloverStatus}`);

    if (adminStatus === '200' && rolloverStatus === '200') {
        console.log('ACTIVE_TOKEN_SOURCE=BOTH');
        console.log('NEXT_ACTION=Complete rotation by clearing ADMIN_TOKEN_ROLLOVER when safe.');
        process.exit(0);
    }

    if (adminStatus === '200') {
        console.log('ACTIVE_TOKEN_SOURCE=ADMIN_TOKEN');
        console.log('NEXT_ACTION=Use ADMIN_TOKEN for admin checks.');
        process.exit(0);
    }

    if (rolloverStatus === '200') {
        console.log('ACTIVE_TOKEN_SOURCE=ADMIN_TOKEN_ROLLOVER');
        console.log('NEXT_ACTION=Use ADMIN_TOKEN_ROLLOVER for checks and map to ADMIN_API_TOKEN in local scripts if needed.');
        process.exit(0);
    }

    console.log('ACTIVE_TOKEN_SOURCE=NONE');
    console.log('NEXT_ACTION=Refresh local token sources and verify production secrets/deploy state.');
    process.exit(1);
}

main();
