#!/usr/bin/env node

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function getFlagValue(name, fallback = '') {
    const args = process.argv.slice(2);
    const exact = `--${name}`;
    const prefix = `${exact}=`;
    for (let i = 0; i < args.length; i++) {
        if (args[i] === exact) {
            return args[i + 1] || fallback;
        }
        if (args[i].startsWith(prefix)) {
            return args[i].slice(prefix.length);
        }
    }
    return fallback;
}

function hasFlag(name) {
    return process.argv.includes(`--${name}`);
}

function usage() {
    console.log('Usage: node scripts/align-outbound-tenant-siteid.mjs --from default --to visibility-clodo-dev [--apply]');
    console.log('');
    console.log('Options:');
    console.log('  --from <siteId>   Source outbound site_id to align from');
    console.log('  --to <siteId>     Target tenant site_id to align to');
    console.log('  --apply           Execute against remote D1 (default is dry-run)');
    console.log('  --db <name>       D1 database name (default: visibility-analytics-db)');
    console.log('  --config <path>   Wrangler config path (default: config/wrangler.toml)');
}

const sourceSiteId = String(getFlagValue('from')).trim();
const targetSiteId = String(getFlagValue('to')).trim();
const apply = hasFlag('apply');
const dbName = String(getFlagValue('db', 'visibility-analytics-db')).trim();
const wranglerConfig = String(getFlagValue('config', 'config/wrangler.toml')).trim();

if (!sourceSiteId || !targetSiteId || sourceSiteId === targetSiteId) {
    usage();
    process.exit(2);
}

function runWrangler(sql) {
    const tmp = path.join(os.tmpdir(), `outbound-align-${Date.now()}-${Math.random().toString(36).slice(2)}.sql`);
    fs.writeFileSync(tmp, sql, 'utf8');
    try {
        const command = `npx wrangler d1 execute ${dbName} --remote --config "${wranglerConfig}" --file "${tmp}" --json`;
        return execSync(command, { encoding: 'utf8', stdio: ['inherit', 'pipe', 'pipe'] });
    } finally {
        try { fs.unlinkSync(tmp); } catch { }
    }
}

const preflightSql = `
SELECT 'source_config' AS metric, COUNT(*) AS total
FROM outbound_tenant_config
WHERE site_id = '${sourceSiteId.replace(/'/g, "''")}';

SELECT 'target_config' AS metric, COUNT(*) AS total
FROM outbound_tenant_config
WHERE site_id = '${targetSiteId.replace(/'/g, "''")}';

SELECT 'lead_sources_from' AS metric, COUNT(*) AS total
FROM lead_sources
WHERE site_id = '${sourceSiteId.replace(/'/g, "''")}';

SELECT 'approval_queue_from' AS metric, COUNT(*) AS total
FROM outbound_approval_queue
WHERE site_id = '${sourceSiteId.replace(/'/g, "''")}';
`;

console.log(`Outbound tenant alignment preflight: ${sourceSiteId} -> ${targetSiteId}`);
const preflight = runWrangler(preflightSql);
process.stdout.write(preflight + '\n');

if (!apply) {
    console.log('Dry run only. Re-run with --apply to execute.');
    process.exit(0);
}

const applySql = `
INSERT INTO outbound_tenant_config (site_id, status, discovery_mode, activated_at, updated_at, require_approval)
SELECT '${targetSiteId.replace(/'/g, "''")}', status, discovery_mode, activated_at, updated_at, require_approval
FROM outbound_tenant_config
WHERE site_id = '${sourceSiteId.replace(/'/g, "''")}'
  AND NOT EXISTS (
    SELECT 1 FROM outbound_tenant_config WHERE site_id = '${targetSiteId.replace(/'/g, "''")}'
  );

UPDATE lead_sources
SET site_id = '${targetSiteId.replace(/'/g, "''")}'
WHERE site_id = '${sourceSiteId.replace(/'/g, "''")}';

UPDATE outbound_approval_queue
SET site_id = '${targetSiteId.replace(/'/g, "''")}'
WHERE site_id = '${sourceSiteId.replace(/'/g, "''")}';

SELECT 'target_config_after' AS metric, COUNT(*) AS total
FROM outbound_tenant_config
WHERE site_id = '${targetSiteId.replace(/'/g, "''")}';

SELECT 'lead_sources_to_after' AS metric, COUNT(*) AS total
FROM lead_sources
WHERE site_id = '${targetSiteId.replace(/'/g, "''")}';

SELECT 'lead_sources_from_after' AS metric, COUNT(*) AS total
FROM lead_sources
WHERE site_id = '${sourceSiteId.replace(/'/g, "''")}';

SELECT 'approval_queue_to_after' AS metric, COUNT(*) AS total
FROM outbound_approval_queue
WHERE site_id = '${targetSiteId.replace(/'/g, "''")}';
`;

console.log('Applying outbound tenant alignment...');
const result = runWrangler(applySql);
process.stdout.write(result + '\n');