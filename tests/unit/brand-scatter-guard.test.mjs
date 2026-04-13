/**
 * Brand Scatter Guard
 *
 * Regression test that proves no source file in src/workers/ or src/tenancy/
 * reads config.branding.* or constructs effectiveBrand.* directly, bypassing
 * the canonical resolveBrand(env, tenant) / tenant.getBrand() path.
 *
 * Failure message tells the developer exactly which file + which match to fix.
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const SRC_ROOT = join(__dirname, '../../src');

/** Walk a directory recursively and collect .mjs / .js file paths. */
function collectSourceFiles(dir) {
    const results = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) {
            results.push(...collectSourceFiles(full));
        } else if (/\.(mjs|js)$/.test(entry)) {
            results.push(full);
        }
    }
    return results;
}

/**
 * Bypass pattern 1 — direct config.branding.* read (with or without optional chaining).
 * Matches: config.branding.X  config?.branding.X  config.branding?.X  config?.branding?.X
 */
const CONFIG_BRANDING_RE = /config\??\.(branding)\??\.(\w+)/;

/**
 * Bypass pattern 2 — effectiveBrand.primaryX / effectiveBrand.productX / effectiveBrand.logoX
 * These indicate a locally-constructed brand object rather than a properly resolved one.
 */
const EFFECTIVE_BRAND_RE = /effectiveBrand\.(primary|product|logo)\w*/;

const SCANNED_DIRS = [
    join(SRC_ROOT, 'workers'),
    join(SRC_ROOT, 'tenancy'),
];

describe('brand-scatter-guard', () => {
    const files = SCANNED_DIRS.flatMap(collectSourceFiles);

    it('no src/workers or src/tenancy file reads config.branding.* directly', () => {
        const violations = [];

        for (const filePath of files) {
            const src = readFileSync(filePath, 'utf8');
            const lines = src.split('\n');
            const rel = relative(SRC_ROOT, filePath).replace(/\\/g, '/');

            lines.forEach((line, idx) => {
                const m = CONFIG_BRANDING_RE.exec(line);
                if (m) {
                    violations.push(
                        `Brand bypass detected in src/${rel} at line ${idx + 1}: "${m[0]}". ` +
                        `Use resolveBrand(env, tenant) or tenant.getBrand() instead.`
                    );
                }
            });
        }

        expect(violations, violations.join('\n')).toHaveLength(0);
    });

    it('no src/workers or src/tenancy file uses effectiveBrand.primary*/product*/logo*', () => {
        const violations = [];

        for (const filePath of files) {
            const src = readFileSync(filePath, 'utf8');
            const lines = src.split('\n');
            const rel = relative(SRC_ROOT, filePath).replace(/\\/g, '/');

            lines.forEach((line, idx) => {
                const m = EFFECTIVE_BRAND_RE.exec(line);
                if (m) {
                    violations.push(
                        `Brand bypass detected in src/${rel} at line ${idx + 1}: "${m[0]}". ` +
                        `Use resolveBrand(env, tenant) or tenant.getBrand() instead of constructing effectiveBrand locally.`
                    );
                }
            });
        }

        expect(violations, violations.join('\n')).toHaveLength(0);
    });
});
