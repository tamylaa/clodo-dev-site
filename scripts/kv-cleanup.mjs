/**
 * KV cleanup utility for DO migration (T5-06)
 *
 * Default mode is dry-run; deletions require --live.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);

const RECENT_SKIP_DAYS = 7;
const DELETE_AFTER_DAYS = 30;

const KEYSPACE_CONFIG = {
    ratelimit: {
        bindings: ['KV_CACHE', 'KV_ANALYTICS'],
        prefixes: ['ratelimit:'],
    },
    credits: {
        bindings: ['KV_ANALYTICS'],
        prefixes: ['credits:', 'credit:', 'credit_balance:'],
    },
};

const PRESERVE_PATTERNS = [
    /^session:/i,
    /^shop-session:/i,
    /^feature-flag:/i,
    /^ff:/i,
    /^latest-/i,
    /^analytics:/i,
    /^pipeline:/i,
    /^event-journal:/i,
    /^journal:/i,
];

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

function parseTimestampMs(value) {
    if (value == null || value === '') {
        return null;
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
        return value > 10_000_000_000 ? value : value * 1000;
    }

    const asNumber = Number(value);
    if (Number.isFinite(asNumber) && asNumber > 0) {
        return asNumber > 10_000_000_000 ? asNumber : asNumber * 1000;
    }

    const parsed = Date.parse(String(value));
    if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
    }

    return null;
}

function isPreservedKey(key) {
    return PRESERVE_PATTERNS.some((pattern) => pattern.test(key));
}

function keyHasDoEquivalent(keyspace, key) {
    if (keyspace === 'ratelimit') {
        return key.startsWith('ratelimit:');
    }
    if (keyspace === 'credits') {
        return key.startsWith('credits:') || key.startsWith('credit:') || key.startsWith('credit_balance:');
    }
    return false;
}

export function createWranglerKvClient({
    configPath = 'config/wrangler.toml',
    envName = 'production',
} = {}) {
    async function list({ binding, prefix }) {
        const args = [
            'wrangler',
            'kv',
            'key',
            'list',
            '--binding',
            binding,
            '--prefix',
            prefix,
            '--config',
            configPath,
            '--json',
        ];

        if (envName) {
            args.push('--env', envName);
        }

        const { stdout } = await execFileAsync('npx', args, { maxBuffer: 10 * 1024 * 1024 });
        const parsed = JSON.parse(stdout || '[]');

        if (Array.isArray(parsed)) {
            return { keys: parsed };
        }
        if (parsed && Array.isArray(parsed.keys)) {
            return { keys: parsed.keys };
        }

        return { keys: [] };
    }

    async function get({ binding, key }) {
        const args = [
            'wrangler',
            'kv',
            'key',
            'get',
            key,
            '--binding',
            binding,
            '--config',
            configPath,
        ];

        if (envName) {
            args.push('--env', envName);
        }

        try {
            const { stdout } = await execFileAsync('npx', args, { maxBuffer: 10 * 1024 * 1024 });
            return stdout;
        } catch {
            return null;
        }
    }

    async function del({ binding, key }) {
        const args = [
            'wrangler',
            'kv',
            'key',
            'delete',
            key,
            '--binding',
            binding,
            '--config',
            configPath,
        ];

        if (envName) {
            args.push('--env', envName);
        }

        await execFileAsync('npx', args, { maxBuffer: 10 * 1024 * 1024 });
    }

    return { list, get, del };
}

export async function runKvCleanupWithClient(kvClient, options = {}) {
    const keyspace = String(options.keyspace || '').trim();
    const live = Boolean(options.live);
    const nowMs = Number(options.nowMs || Date.now());

    if (!KEYSPACE_CONFIG[keyspace]) {
        throw new Error(`Unsupported keyspace '${keyspace}'. Use one of: ${Object.keys(KEYSPACE_CONFIG).join(', ')}`);
    }

    const config = KEYSPACE_CONFIG[keyspace];
    const seen = new Set();
    const actions = [];

    let scanned = 0;
    let wouldDelete = 0;
    let deleted = 0;
    let errors = 0;

    for (const binding of config.bindings) {
        for (const prefix of config.prefixes) {
            const listed = await kvClient.list({ binding, prefix });
            for (const entry of (listed.keys || [])) {
                const key = String(entry?.name || '');
                if (!key || seen.has(`${binding}:${key}`)) {
                    continue;
                }
                seen.add(`${binding}:${key}`);
                scanned += 1;

                const metadata = entry?.metadata || {};
                const lastModifiedMs = parseTimestampMs(metadata.lastModified || metadata.last_modified || metadata.updatedAt || null);
                const ageDays = lastModifiedMs == null
                    ? null
                    : (nowMs - lastModifiedMs) / (24 * 60 * 60 * 1000);

                const preserve = isPreservedKey(key);
                const recent = ageDays != null && ageDays < RECENT_SKIP_DAYS;
                const oldEnough = ageDays != null && ageDays >= DELETE_AFTER_DAYS;
                const doEquivalent = keyHasDoEquivalent(keyspace, key);

                const value = await kvClient.get({ binding, key });
                const valueSize = Buffer.byteLength(String(value || ''), 'utf8');

                const eligible = !preserve && !recent && oldEnough && doEquivalent;
                if (eligible) {
                    wouldDelete += 1;
                }

                let status = 'preserved';
                let reason = 'safety-guard';

                if (eligible && live) {
                    try {
                        await kvClient.del({ binding, key });
                        deleted += 1;
                        status = 'deleted';
                        reason = 'eligible-live-delete';
                    } catch (err) {
                        errors += 1;
                        status = 'error';
                        reason = err?.message || 'delete-failed';
                    }
                } else if (eligible && !live) {
                    status = 'would-delete';
                    reason = 'dry-run';
                } else if (!doEquivalent) {
                    reason = 'missing-do-equivalent';
                } else if (preserve) {
                    reason = 'preserve-list';
                } else if (ageDays == null) {
                    reason = 'unknown-last-modified';
                } else if (!oldEnough) {
                    reason = 'younger-than-30-days';
                } else if (recent) {
                    reason = 'modified-within-7-days';
                }

                actions.push({
                    key,
                    binding,
                    valueSize,
                    lastModified: lastModifiedMs,
                    status,
                    reason,
                });
            }
        }
    }

    const preserved = live ? Math.max(0, scanned - deleted) : Math.max(0, scanned - wouldDelete);
    const summaryLine = live
        ? `LIVE: Deleted ${deleted} keys, preserved ${preserved} keys, errors: ${errors}`
        : `DRY RUN: Would delete ${wouldDelete} keys, preserve ${preserved} keys`;

    return {
        mode: live ? 'live' : 'dry-run',
        keyspace,
        scanned,
        wouldDelete,
        deleted,
        preserved,
        errors,
        actions,
        summaryLine,
    };
}

function isMainModule() {
    const argvFile = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
    return import.meta.url === argvFile;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const live = Boolean(args.live);

    const keyspace = args.keyspace || (live ? '' : 'all');
    if (!keyspace) {
        throw new Error('--keyspace is required in --live mode (ratelimit or credits)');
    }

    const kvClient = createWranglerKvClient({
        configPath: args.config || 'config/wrangler.toml',
        envName: args.env || 'production',
    });

    if (keyspace === 'all') {
        const summaries = [];
        let totalErrors = 0;
        for (const singleKeyspace of Object.keys(KEYSPACE_CONFIG)) {
            const result = await runKvCleanupWithClient(kvClient, {
                keyspace: singleKeyspace,
                live,
            });
            summaries.push(result);
            totalErrors += result.errors;
            console.log(result.summaryLine);
        }

        console.log(JSON.stringify({
            mode: live ? 'live' : 'dry-run',
            keyspace: 'all',
            summaries: summaries.map((row) => ({
                keyspace: row.keyspace,
                scanned: row.scanned,
                wouldDelete: row.wouldDelete,
                deleted: row.deleted,
                preserved: row.preserved,
                errors: row.errors,
            })),
        }, null, 2));

        process.exit(totalErrors > 0 ? 1 : 0);
    }

    const result = await runKvCleanupWithClient(kvClient, { keyspace, live });
    console.log(result.summaryLine);
    console.log(JSON.stringify({
        mode: result.mode,
        keyspace: result.keyspace,
        scanned: result.scanned,
        wouldDelete: result.wouldDelete,
        deleted: result.deleted,
        preserved: result.preserved,
        errors: result.errors,
    }, null, 2));

    process.exit(result.errors > 0 ? 1 : 0);
}

if (isMainModule()) {
    main().catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}
