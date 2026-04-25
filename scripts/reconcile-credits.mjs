/**
 * Credit Reconciliation CLI
 *
 * Modes:
 *   --mode=audit    Detect mismatches, print report, exit 1 if mismatches exist
 *   --mode=dry-run  Detect mismatches and print planned corrections (no writes)
 *   --mode=correct  Apply safe corrections (requires FF_CREDIT_RECONCILE_ENFORCE=ON)
 *
 * Optional:
 *   --user=<id>
 *   --threshold=<n>
 *   --database=<binding-or-name>      default: DB
 *   --config=<wrangler.toml path>     default: config/wrangler.toml
 *   --remote                          default mode
 *   --local
 *   --persist-to=<dir>                used when --local
 */

import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
    runCreditReconciliation,
    canAutoCorrectMismatch,
} from '../src/billing/credit-reconciler.mjs';

const execAsync = promisify(exec);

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

function parseNumber(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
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

    const pieces = sql.split('?');
    if (pieces.length - 1 !== params.length) {
        throw new Error(`SQL placeholder mismatch: expected ${pieces.length - 1}, got ${params.length}`);
    }

    let out = '';
    for (let i = 0; i < params.length; i += 1) {
        out += pieces[i] + sqlLiteral(params[i]);
    }
    out += pieces[pieces.length - 1];
    return out;
}

function parseWranglerJson(stdout, stderr = '') {
    const combined = `${stdout || ''}\n${stderr || ''}`;
    const starts = [];
    const ends = [];

    for (let i = 0; i < combined.length; i += 1) {
        if (combined[i] === '[') {
            starts.push(i);
        }
        if (combined[i] === ']') {
            ends.push(i);
        }
    }

    for (const start of starts) {
        for (let endIdx = ends.length - 1; endIdx >= 0; endIdx -= 1) {
            const end = ends[endIdx];
            if (end <= start) {
                continue;
            }

            const candidate = combined.slice(start, end + 1).trim();
            try {
                const parsed = JSON.parse(candidate);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    return parsed[0];
                }
            } catch {
                // Continue scanning candidates.
            }
        }
    }

    throw new Error(`Unexpected wrangler JSON response. stderr: ${(stderr || '').trim() || 'none'}`);
}

function quoteForCmd(value) {
    const arg = String(value);
    if (arg.length === 0) {
        return '""';
    }
    if (/[^A-Za-z0-9_./:=-]/.test(arg)) {
        return `"${arg.replace(/"/g, '""')}"`;
    }
    return arg;
}

function createWranglerD1Adapter({
    database = 'DB',
    configPath = 'config/wrangler.toml',
    remote = true,
    local = false,
    persistTo = null,
}) {
    async function execute(sql, params = []) {
        const renderedSql = renderSql(sql, params);
        const cliSql = renderedSql.replace(/\s+/g, ' ').trim();

        const commandArgs = [
            'wrangler',
            'd1',
            'execute',
            database,
            '--config',
            configPath,
            '--command',
            cliSql,
            '--json',
        ];

        if (remote) {
            commandArgs.push('--remote');
        }
        if (local) {
            commandArgs.push('--local');
        }
        if (persistTo) {
            commandArgs.push('--persist-to', persistTo);
        }

        try {
            const commandString = ['npx', ...commandArgs.map((arg) => quoteForCmd(arg))].join(' ');
            const { stdout, stderr } = await execAsync(commandString, {
                maxBuffer: 10 * 1024 * 1024,
            });
            const result = parseWranglerJson(stdout, stderr);
            if (!result.success) {
                throw new Error('Wrangler D1 command failed');
            }
            return result;
        } catch (error) {
            const details = [
                error?.stderr ? String(error.stderr).trim() : '',
                error?.stdout ? String(error.stdout).trim() : '',
            ].filter(Boolean).join('\n');

            throw new Error(details || error.message);
        }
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

export async function runReconciliationWithDb(db, options) {
    const mode = options.mode;
    const threshold = options.threshold;
    const userId = options.user || null;
    const enforceFlag = options.enforceFlag;

    const baseReport = await runCreditReconciliation(db, {
        mode: mode === 'dry-run' ? 'audit' : mode,
        threshold,
        userId,
        enforce: mode === 'correct' ? enforceFlag : false,
    });

    if (mode === 'dry-run') {
        const dryRunMismatches = baseReport.mismatches.map((entry) => {
            const safe = canAutoCorrectMismatch(entry, 500);
            return {
                ...entry,
                correction_applied: false,
                correction_would_apply: enforceFlag && safe,
            };
        });

        return {
            ...baseReport,
            mode: 'dry-run',
            mismatches: dryRunMismatches,
            summary: {
                ...baseReport.summary,
                corrections_applied: 0,
            },
        };
    }

    return baseReport;
}

function validateMode(mode) {
    const allowed = new Set(['audit', 'dry-run', 'correct']);
    if (!allowed.has(mode)) {
        throw new Error(`Invalid mode '${mode}'. Use audit, dry-run, or correct.`);
    }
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

    const mode = String(args.mode || 'audit');
    validateMode(mode);

    const threshold = parseNumber(args.threshold, 0);
    const enforceFlag = String(process.env.FF_CREDIT_RECONCILE_ENFORCE || 'false') === 'true';

    const adapter = createWranglerD1Adapter({
        database: args.database || 'DB',
        configPath: args.config || 'config/wrangler.toml',
        remote: !shouldUseLocal(args),
        local: shouldUseLocal(args),
        persistTo: args['persist-to'] || null,
    });

    if (mode === 'correct' && !enforceFlag) {
        const report = {
            run_at: new Date().toISOString(),
            mode,
            mismatches: [],
            summary: {
                total_users_checked: 0,
                mismatches_found: 0,
                total_drift_credits: 0,
                corrections_applied: 0,
                blocked_reason: 'FF_CREDIT_RECONCILE_ENFORCE is OFF',
            },
        };
        console.log(JSON.stringify(report, null, 2));
        process.exit(2);
    }

    const report = await runReconciliationWithDb(adapter, {
        mode,
        threshold,
        user: args.user || null,
        enforceFlag,
    });

    console.log(JSON.stringify(report, null, 2));

    if (mode === 'audit' && report.summary.mismatches_found > 0) {
        process.exit(1);
    }
}

if (isMainModule()) {
    main().catch((err) => {
        console.error(JSON.stringify({
            run_at: new Date().toISOString(),
            mode: 'error',
            error: err.message,
        }, null, 2));
        process.exit(1);
    });
}
