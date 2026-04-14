#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const allowBypass = String(process.env.ALLOW_SECURITY_AUDIT_BYPASS || '').toLowerCase();
if (allowBypass === '1' || allowBypass === 'true' || allowBypass === 'yes') {
    console.warn('Security audit bypass enabled via ALLOW_SECURITY_AUDIT_BYPASS.');
    process.exit(0);
}

const exceptionsPath = resolve(process.cwd(), 'config', 'security-audit-exceptions.json');

function loadExceptions() {
    if (!existsSync(exceptionsPath)) {
        return [];
    }

    const parsed = JSON.parse(readFileSync(exceptionsPath, 'utf8'));
    const rows = Array.isArray(parsed?.exceptions) ? parsed.exceptions : [];
    const today = new Date().toISOString().slice(0, 10);

    const active = [];
    for (const row of rows) {
        if (!row?.package || !row?.advisory || !row?.expiresOn) {
            continue;
        }
        if (String(row.expiresOn) < today) {
            console.error(
                `ERROR: Expired security exception: ${row.package} ${row.advisory} expired ${row.expiresOn}`
            );
            process.exit(1);
        }
        active.push({
            package: String(row.package),
            advisory: String(row.advisory),
        });
    }

    return active;
}

function normalizeToken(value) {
    return String(value || '').trim().toLowerCase();
}

function extractGhsa(value) {
    const match = String(value || '').match(/ghsa-[a-z0-9-]+/i);
    return match ? match[0].toLowerCase() : '';
}

function matchesException(vuln, exception) {
    if (vuln.package !== exception.package) {
        return false;
    }

    const expected = normalizeToken(exception.advisory);
    const vulnTokens = new Set(
        [
            normalizeToken(vuln.advisory),
            normalizeToken(vuln.source),
            normalizeToken(vuln.url),
            extractGhsa(vuln.advisory),
            extractGhsa(vuln.url),
        ].filter(Boolean)
    );

    if (vulnTokens.has(expected)) {
        return true;
    }

    const expectedGhsa = extractGhsa(expected);
    return expectedGhsa ? vulnTokens.has(expectedGhsa) : false;
}

const result = spawnSync('npm', ['audit', '--omit=dev', '--audit-level=high', '--json'], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
});

let payload = {};
try {
    payload = JSON.parse(result.stdout || '{}');
} catch {
    console.error('ERROR: Unable to parse npm audit JSON output.');
    process.exit(1);
}

const vulnerabilities = [];
for (const [pkg, details] of Object.entries(payload.vulnerabilities || {})) {
    const severity = String(details?.severity || '').toLowerCase();
    if (severity !== 'high' && severity !== 'critical') {
        continue;
    }

    for (const via of details?.via || []) {
        if (!via || typeof via === 'string') {
            continue;
        }
        const source = String(via.source || '');
        const advisory = String(via.url || via.name || via.source || 'unknown');
        vulnerabilities.push({
            package: pkg,
            source,
            advisory,
            url: String(via.url || ''),
            severity,
        });
    }
}

const exceptions = loadExceptions();
const unwaived = vulnerabilities.filter(
    (v) => !exceptions.some((e) => matchesException(v, e))
);

if (unwaived.length > 0) {
    console.error('ERROR: Unwaived high/critical vulnerabilities found:');
    for (const v of unwaived) {
        console.error(`- ${v.package} ${v.advisory} (${v.severity})`);
    }
    process.exit(1);
}

if (vulnerabilities.length > 0) {
    console.warn('Security audit passed with temporary exceptions:');
    for (const v of vulnerabilities) {
        console.warn(`- ${v.package} ${v.advisory}`);
    }
    process.exit(0);
}

if (result.status !== 0) {
    console.error('ERROR: npm audit failed for unknown reason.');
    process.exit(result.status || 1);
}

console.log('Security audit gate passed.');
