/**
 * DO migration readiness checker (T5-06)
 *
 * Checks:
 *   --check=shadow-ready
 *   --check=canary-healthy
 *   --check=credit-prereqs
 *   --check=phase-c-ready
 *   --check=kv-deprecation-safe
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);

const RATE_LIMIT_MISMATCH_MAX = 0.001; // 0.1%
const CREDIT_LEDGER_MISMATCH_MAX = 0.0001; // 0.01%
const SHADOW_LOOKBACK_SECONDS = 60 * 60;
const PHASE_C_MIN_SECONDS = 7 * 24 * 60 * 60;

function parseArgs(argv) {
    const args = {};
    for (const part of argv) {
        if (!part.startsWith('--')) {
            continue;
        }
        const [key, value] = part.slice(2).split('=');
        args[key] = value === undefined ? true : value;
    }
    return args;
}

function isEnabled(value) {
    return value === true || value === 'true' || value === '1';
}

function toNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function toRate(total, part) {
    const t = Number(total || 0);
    const p = Number(part || 0);
    if (t <= 0) {
        return 0;
    }
    return p / t;
}

function parseCsv(value) {
    return String(value || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
}

function parseEpochSeconds(value) {
    if (value == null || value === '') {
        return null;
    }

    const asNumber = Number(value);
    if (Number.isFinite(asNumber) && asNumber > 0) {
        return Math.floor(asNumber > 10_000_000_000 ? asNumber / 1000 : asNumber);
    }

    const parsed = Date.parse(String(value));
    if (Number.isFinite(parsed) && parsed > 0) {
        return Math.floor(parsed / 1000);
    }

    return null;
}

function sqlLiteral(value) {
    if (value === null || value === undefined) {
        return 'NULL';
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new Error('Invalid numeric SQL parameter');
        }
        return String(value);
    }
    if (typeof value === 'boolean') {
        return value ? '1' : '0';
    }
    return `'${String(value).replace(/'/g, "''")}'`;
}

function renderSql(sql, params) {
    if (!params || params.length === 0) {
        return sql;
    }

    const parts = sql.split('?');
    if ((parts.length - 1) !== params.length) {
        throw new Error(`SQL placeholder mismatch: expected ${parts.length - 1}, got ${params.length}`);
    }

    let rendered = '';
    for (let i = 0; i < params.length; i += 1) {
        rendered += parts[i] + sqlLiteral(params[i]);
    }
    rendered += parts[parts.length - 1];
    return rendered;
}

function parseWranglerJson(stdout) {
    const parsed = JSON.parse(stdout);
    if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error('Unexpected wrangler JSON response');
    }
    return parsed[0];
}

export function createWranglerD1Adapter({
    database = 'DB',
    configPath = 'config/wrangler.toml',
    remote = true,
    local = false,
    persistTo = null,
} = {}) {
    async function execute(sql, params = []) {
        const renderedSql = renderSql(sql, params);
        const args = [
            'wrangler',
            'd1',
            'execute',
            database,
            '--config',
            configPath,
            '--command',
            renderedSql,
            '--json',
        ];

        if (remote) {
            args.push('--remote');
        }
        if (local) {
            args.push('--local');
        }
        if (persistTo) {
            args.push('--persist-to', persistTo);
        }

        const { stdout } = await execFileAsync('npx', args, { maxBuffer: 10 * 1024 * 1024 });
        const result = parseWranglerJson(stdout);
        if (!result.success) {
            throw new Error('Wrangler D1 command failed');
        }
        return result;
    }

    return {
        prepare(sql) {
            return {
                bind(...params) {
                    return {
                        async first() {
                            const result = await execute(sql, params);
                            return Array.isArray(result.results) && result.results.length > 0
                                ? result.results[0]
                                : null;
                        },
                        async all() {
                            const result = await execute(sql, params);
                            return { results: Array.isArray(result.results) ? result.results : [] };
                        },
                        async run() {
                            const result = await execute(sql, params);
                            return { success: true, meta: result.meta || {} };
                        },
                    };
                },
                async first() {
                    const result = await execute(sql, []);
                    return Array.isArray(result.results) && result.results.length > 0
                        ? result.results[0]
                        : null;
                },
                async all() {
                    const result = await execute(sql, []);
                    return { results: Array.isArray(result.results) ? result.results : [] };
                },
                async run() {
                    const result = await execute(sql, []);
                    return { success: true, meta: result.meta || {} };
                },
            };
        },
    };
}

async function runGateTestsForPhaseC() {
    const alreadyPassed = isEnabled(process.env.T5_07_G67_PASSED);
    if (alreadyPassed) {
        return { passed: true, source: 'env' };
    }

    try {
        await execFileAsync(
            'npx',
            ['vitest', 'run', 'tests/integration/do-migration-gate.test.mjs', '-t', 'G6|G7'],
            { maxBuffer: 10 * 1024 * 1024 }
        );
        return { passed: true, source: 'vitest' };
    } catch (err) {
        return {
            passed: false,
            source: 'vitest',
            reason: err?.message || 'G6/G7 test execution failed',
        };
    }
}

function evaluateCreditPrereqs(env = process.env) {
    const atomicEnabled = isEnabled(env.FF_CREDIT_ATOMIC_SQL);
    const checks = [
        {
            name: 'FF_CREDIT_ATOMIC_SQL',
            ok: atomicEnabled,
            details: {
                value: String(env.FF_CREDIT_ATOMIC_SQL || 'false'),
            },
        },
    ];

    const blockers = [];
    if (!atomicEnabled) {
        blockers.push('FF_CREDIT_ATOMIC_SQL must be true before enabling CreditLedgerDO enforce mode.');
    }

    return {
        ready: blockers.length === 0,
        checks,
        blockers,
    };
}

async function loadShadowStats(db, nowSec) {
    const sinceSec = nowSec - SHADOW_LOOKBACK_SECONDS;
    const result = await db
        .prepare(`
      SELECT
        type,
        COUNT(*) AS total,
        SUM(CASE WHEN match = 0 THEN 1 ELSE 0 END) AS mismatches,
        SUM(CASE WHEN do_result IS NULL THEN 1 ELSE 0 END) AS do_errors
      FROM shadow_comparisons
      WHERE created_at >= ?
      GROUP BY type
    `)
        .bind(sinceSec)
        .all();

    const byType = new Map();
    for (const row of (result?.results || [])) {
        byType.set(String(row.type), {
            total: Number(row.total || 0),
            mismatches: Number(row.mismatches || 0),
            doErrors: Number(row.do_errors || 0),
        });
    }

    return { byType, sinceSec };
}

async function checkShadowReady(db, nowSec) {
    const { byType, sinceSec } = await loadShadowStats(db, nowSec);

    const rate = byType.get('rate_limiter_shadow') || { total: 0, mismatches: 0, doErrors: 0 };
    const credit = byType.get('credit_ledger_shadow') || { total: 0, mismatches: 0, doErrors: 0 };

    const rateMismatchRate = toRate(rate.total, rate.mismatches);
    const creditMismatchRate = toRate(credit.total, credit.mismatches);

    const checks = [
        {
            name: 'rate_limiter_shadow_data_present',
            ok: rate.total > 0,
            details: { total: rate.total, sinceSec },
        },
        {
            name: 'credit_ledger_shadow_data_present',
            ok: credit.total > 0,
            details: { total: credit.total, sinceSec },
        },
        {
            name: 'rate_limiter_mismatch_rate',
            ok: rateMismatchRate < RATE_LIMIT_MISMATCH_MAX,
            details: { mismatchRate: rateMismatchRate, threshold: RATE_LIMIT_MISMATCH_MAX },
        },
        {
            name: 'credit_ledger_mismatch_rate',
            ok: creditMismatchRate < CREDIT_LEDGER_MISMATCH_MAX,
            details: { mismatchRate: creditMismatchRate, threshold: CREDIT_LEDGER_MISMATCH_MAX },
        },
        {
            name: 'zero_do_errors',
            ok: (rate.doErrors + credit.doErrors) === 0,
            details: { rateDoErrors: rate.doErrors, creditDoErrors: credit.doErrors },
        },
    ];

    const blockers = checks.filter((check) => !check.ok).map((check) => `${check.name} failed`);
    return {
        ready: blockers.length === 0,
        checks,
        blockers,
    };
}

async function checkCanaryHealthy(db, nowSec, canaryShopsRaw) {
    const sinceSec = nowSec - SHADOW_LOOKBACK_SECONDS;
    const canaryShops = new Set(parseCsv(canaryShopsRaw).map((shop) => shop.toLowerCase()));

    const rows = await db
        .prepare(`
      SELECT shop_id, match, do_result
      FROM shadow_comparisons
      WHERE type = 'rate_limiter_shadow'
        AND created_at >= ?
    `)
        .bind(sinceSec)
        .all();

    const base = {
        canary: { total: 0, incidents: 0 },
        nonCanary: { total: 0, incidents: 0 },
    };

    for (const row of (rows?.results || [])) {
        const shopId = String(row.shop_id || '').toLowerCase();
        const group = canaryShops.has(shopId) ? 'canary' : 'nonCanary';
        base[group].total += 1;

        const mismatch = Number(row.match || 0) === 0;
        const doError = row.do_result == null;
        if (mismatch || doError) {
            base[group].incidents += 1;
        }
    }

    const canaryRate = toRate(base.canary.total, base.canary.incidents);
    const nonCanaryRate = toRate(base.nonCanary.total, base.nonCanary.incidents);

    const checks = [
        {
            name: 'canary_set_configured',
            ok: canaryShops.size > 0,
            details: { canaryShopCount: canaryShops.size },
        },
        {
            name: 'canary_data_present',
            ok: base.canary.total > 0,
            details: { total: base.canary.total, sinceSec },
        },
        {
            name: 'canary_incident_rate_vs_noncanary',
            ok: canaryRate <= (nonCanaryRate + 0.001),
            details: { canaryRate, nonCanaryRate },
        },
    ];

    const blockers = checks.filter((check) => !check.ok).map((check) => `${check.name} failed`);

    return {
        ready: blockers.length === 0,
        checks,
        blockers,
    };
}

function evaluatePhaseWindow(env, nowSec) {
    const enforceSince = parseEpochSeconds(env.FF_DO_ENFORCE_SINCE || env.DO_ENFORCE_SINCE);
    if (!enforceSince) {
        return {
            ok: false,
            details: { enforceSince: null, minSeconds: PHASE_C_MIN_SECONDS },
            blocker: 'FF_DO_ENFORCE_SINCE (or DO_ENFORCE_SINCE) is required to verify 7-day Phase C minimum.',
        };
    }

    const elapsedSeconds = nowSec - enforceSince;
    const ok = elapsedSeconds >= PHASE_C_MIN_SECONDS;
    return {
        ok,
        details: { enforceSince, elapsedSeconds, minSeconds: PHASE_C_MIN_SECONDS },
        blocker: ok ? null : 'Phase C minimum window (7 days) has not elapsed yet.',
    };
}

async function readLatestReconciliation(db) {
    return db
        .prepare(`
      SELECT run_at, mismatches_found, total_drift, corrections_applied, flagged_for_review
      FROM reconciliation_runs
      ORDER BY run_at DESC
      LIMIT 1
    `)
        .first();
}

async function checkPhaseCReady(db, nowSec, env, runGateTests = runGateTestsForPhaseC) {
    const blockers = [];
    const checks = [];

    const phaseWindow = evaluatePhaseWindow(env, nowSec);
    checks.push({ name: 'phase_c_minimum_7_days', ok: phaseWindow.ok, details: phaseWindow.details });
    if (phaseWindow.blocker) {
        blockers.push(phaseWindow.blocker);
    }

    const latestRecon = await readLatestReconciliation(db);
    const reconOk = Boolean(latestRecon)
        && Number(latestRecon.mismatches_found || 0) === 0
        && Number(latestRecon.total_drift || 0) === 0
        && Number(latestRecon.flagged_for_review || 0) === 0;

    checks.push({
        name: 'reconciliation_zero_drift',
        ok: reconOk,
        details: latestRecon || { found: false },
    });
    if (!reconOk) {
        blockers.push('Latest reconciliation run is missing or reports drift/mismatches.');
    }

    const g67 = await runGateTests();
    checks.push({ name: 't5_07_g6_g7_passing', ok: Boolean(g67?.passed), details: g67 });
    if (!g67?.passed) {
        blockers.push('T5-07 G6/G7 gate tests are not passing.');
    }

    const warmthOk = isEnabled(env.DO_WARMTH_OK || env.FF_DO_WARMTH_OK);
    checks.push({
        name: 'do_instances_warm',
        ok: warmthOk,
        details: { DO_WARMTH_OK: String(env.DO_WARMTH_OK || env.FF_DO_WARMTH_OK || 'false') },
    });
    if (!warmthOk) {
        blockers.push('DO_WARMTH_OK must be true to confirm no cold-start spikes before Phase D.');
    }

    return {
        ready: blockers.length === 0,
        checks,
        blockers,
    };
}

async function checkKvDeprecationSafe(db, nowSec, env) {
    const blockers = [];
    const checks = [];

    const phaseWindow = evaluatePhaseWindow(env, nowSec);
    checks.push({ name: 'phase_c_minimum_7_days', ok: phaseWindow.ok, details: phaseWindow.details });
    if (phaseWindow.blocker) {
        blockers.push(phaseWindow.blocker);
    }

    const enforceSince = phaseWindow.details?.enforceSince;
    let incidents = null;
    if (enforceSince) {
        incidents = await db
            .prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN match = 0 THEN 1 ELSE 0 END) AS mismatches,
          SUM(CASE WHEN do_result IS NULL THEN 1 ELSE 0 END) AS do_errors
        FROM shadow_comparisons
        WHERE created_at >= ?
      `)
            .bind(enforceSince)
            .first();
    }

    const incidentTotal = Number(incidents?.mismatches || 0) + Number(incidents?.do_errors || 0);
    const incidentOk = Boolean(incidents) && incidentTotal === 0;
    checks.push({ name: 'zero_incidents_since_enforce', ok: incidentOk, details: incidents || { found: false } });
    if (!incidentOk) {
        blockers.push('Incidents found during enforce window; KV deprecation is not safe.');
    }

    const latestRecon = await readLatestReconciliation(db);
    const reconOk = Boolean(latestRecon)
        && Number(latestRecon.mismatches_found || 0) === 0
        && Number(latestRecon.total_drift || 0) === 0
        && Number(latestRecon.flagged_for_review || 0) === 0;

    checks.push({ name: 'latest_reconciliation_clean', ok: reconOk, details: latestRecon || { found: false } });
    if (!reconOk) {
        blockers.push('Latest reconciliation run is missing or not clean.');
    }

    return {
        ready: blockers.length === 0,
        checks,
        blockers,
    };
}

export async function runDoMigrationCheckWithDb(db, options = {}) {
    const check = String(options.check || '').trim();
    const env = options.env || process.env;
    const nowSec = Math.floor(Number(options.nowMs || Date.now()) / 1000);

    if (!check) {
        throw new Error('--check is required');
    }

    if (check === 'credit-prereqs') {
        return evaluateCreditPrereqs(env);
    }

    if (!db) {
        throw new Error('Database adapter is required for this check');
    }

    if (check === 'shadow-ready') {
        return checkShadowReady(db, nowSec);
    }

    if (check === 'canary-healthy') {
        return checkCanaryHealthy(db, nowSec, options.canaryShops || env.FF_DO_RATE_LIMITER_CANARY_SHOPS);
    }

    if (check === 'phase-c-ready') {
        return checkPhaseCReady(db, nowSec, env, options.runGateTests || runGateTestsForPhaseC);
    }

    if (check === 'kv-deprecation-safe') {
        return checkKvDeprecationSafe(db, nowSec, env);
    }

    throw new Error(`Unsupported --check value '${check}'`);
}

function shouldUseLocal(args) {
    if (args.remote) {
        return false;
    }
    return Boolean(args.local);
}

function isMainModule() {
    const argvFile = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
    return import.meta.url === argvFile;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const check = String(args.check || '').trim();

    const needsDb = check !== 'credit-prereqs';
    const db = needsDb
        ? createWranglerD1Adapter({
            database: args.database || 'DB',
            configPath: args.config || 'config/wrangler.toml',
            remote: !shouldUseLocal(args),
            local: shouldUseLocal(args),
            persistTo: args['persist-to'] || null,
        })
        : null;

    const result = await runDoMigrationCheckWithDb(db, {
        check,
        canaryShops: args['canary-shops'],
    });

    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ready ? 0 : 2);
}

if (isMainModule()) {
    main().catch((err) => {
        console.error(JSON.stringify({
            ready: false,
            checks: [],
            blockers: [err.message],
        }, null, 2));
        process.exit(1);
    });
}
