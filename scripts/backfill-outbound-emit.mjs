#!/usr/bin/env node
/**
 * Outbound CRM Backfill — drains `lead_sources WHERE status='qualified' AND contact_email IS NOT NULL`
 * through the existing `/admin/outbound/emit` endpoint so every qualified prospect becomes a
 * marketing contact and (when score >= 40) gets enrolled in the cold-outreach sequence.
 *
 * Why: between the Mar-21 event-name bugfix and the discovery-source saturation, ~2,400
 * already-qualified prospects never emitted an OUTBOUND_PROSPECT_ENRICHED event. This
 * script fixes that without touching schemas. Uses the admin browser proxy for auth.
 *
 * Safety:
 *   - Server-side KV flag `emit:outbound:<id>` dedups. Re-running is idempotent.
 *   - Dry-run mode prints what would happen without emitting.
 *   - Hard cap on max batches to avoid runaway loops.
 *   - Small delay between batches to avoid KV/D1 hot-spotting.
 *
 * Usage:
 *   node scripts/backfill-outbound-emit.mjs                        # dry-run via http://localhost:9090
 *   node scripts/backfill-outbound-emit.mjs --confirm              # actually emit
 *   node scripts/backfill-outbound-emit.mjs --confirm --batch 100  # larger batches
 *   node scripts/backfill-outbound-emit.mjs --confirm --max 5      # cap at 5 batches (500 prospects)
 *   node scripts/backfill-outbound-emit.mjs --base https://visibility-analytics.wetechfounders.workers.dev --token ***  # direct (no proxy)
 *
 * Exit codes: 0 success, 1 error, 2 partial (some batches had errors).
 */

const args = process.argv.slice(2);
function flag(name, def = null) {
    const i = args.indexOf(name);
    if (i === -1) return def;
    const v = args[i + 1];
    if (!v || v.startsWith('--')) return true;
    return v;
}
function boolFlag(name) { return args.includes(name); }

const BASE = flag('--base', 'http://localhost:9090');
const TOKEN = flag('--token', process.env.ADMIN_TOKEN || null);
const BATCH = parseInt(flag('--batch', '50'), 10);
const MAX_BATCHES = parseInt(flag('--max', '500'), 10); // 500 × 50 = 25,000 cap
const DRY_RUN = !boolFlag('--confirm');
const DELAY_MS = parseInt(flag('--delay', '750'), 10);

if (!Number.isFinite(BATCH) || BATCH <= 0 || BATCH > 100) {
    console.error('[backfill] --batch must be between 1 and 100 (server cap).');
    process.exit(1);
}

const usingProxy = BASE.startsWith('http://localhost') || BASE.startsWith('http://127.');
if (!usingProxy && !TOKEN) {
    console.error('[backfill] --base is non-proxy but no --token / ADMIN_TOKEN provided.');
    process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function banner() {
    const mode = DRY_RUN ? '\x1b[33mDRY RUN\x1b[0m' : '\x1b[31mLIVE EMIT\x1b[0m';
    console.log('─────────────────────────────────────────────────────────────');
    console.log(` Outbound CRM Backfill — ${mode}`);
    console.log(` Base:   ${BASE}`);
    console.log(` Batch:  ${BATCH} prospect(s) per call`);
    console.log(` Max:    ${MAX_BATCHES} batch(es)  (hard cap: ${MAX_BATCHES * BATCH} prospects)`);
    console.log(` Delay:  ${DELAY_MS}ms between batches`);
    console.log(` Auth:   ${usingProxy ? 'via admin proxy' : 'Bearer ***' + (TOKEN || '').slice(-4)}`);
    console.log('─────────────────────────────────────────────────────────────');
}

async function callEmit(batchIndex) {
    const url = BASE.replace(/\/$/, '') + '/admin/outbound/emit';
    const headers = { 'Content-Type': 'application/json' };
    if (!usingProxy && TOKEN) headers['Authorization'] = 'Bearer ' + TOKEN;

    const body = JSON.stringify({ batchSize: BATCH, dryRun: DRY_RUN });

    const res = await fetch(url, { method: 'POST', headers, body });
    const text = await res.text();
    if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText} — ${text.slice(0, 240)}`);
    }
    let json;
    try { json = JSON.parse(text); }
    catch { throw new Error(`Non-JSON response (first 240 chars): ${text.slice(0, 240)}`); }
    if (json.ok === false) throw new Error(`Server returned ok:false — ${JSON.stringify(json).slice(0, 240)}`);
    return json;
}

async function main() {
    banner();

    const totals = {
        batches: 0,
        total: 0,
        emitted: 0,
        forwarded: 0,
        skipped: 0,
        errors: 0,
        emptyBatches: 0,
    };

    for (let i = 1; i <= MAX_BATCHES; i++) {
        let res;
        try {
            res = await callEmit(i);
        } catch (err) {
            console.error(`[batch ${i}] ✖ ${err.message}`);
            totals.errors++;
            if (totals.errors >= 3) {
                console.error('[backfill] aborting after 3 consecutive/cumulative errors.');
                break;
            }
            await sleep(DELAY_MS * 3);
            continue;
        }

        totals.batches++;
        totals.total += res.total || 0;
        totals.emitted += res.emitted || 0;
        totals.forwarded += res.forwarded || 0;
        totals.skipped += res.skipped || 0;
        totals.errors += res.errors || 0;

        const line =
            `[batch ${String(i).padStart(3, ' ')}] total=${res.total} ` +
            `emitted=${res.emitted} forwarded=${res.forwarded} skipped=${res.skipped} errors=${res.errors}` +
            (DRY_RUN ? ' (dry)' : '');
        console.log(line);

        // Stop when the server says there's nothing left to process. In dry-run mode
        // the same 20 rows come back every call (no KV flag written), so we cap
        // dry-run at 1 batch to avoid a pointless loop.
        if (DRY_RUN) {
            console.log('[backfill] dry-run: stopping after 1 batch (live mode dedups via KV flag).');
            break;
        }

        if ((res.total || 0) === 0) {
            totals.emptyBatches++;
            console.log('[backfill] server returned total=0 — queue drained.');
            break;
        }

        // If every row in the batch was skipped (already-emitted KV flags), keep going
        // a short while in case the flag index straggles, but eventually bail.
        if ((res.emitted || 0) === 0 && (res.forwarded || 0) === 0) {
            totals.emptyBatches++;
            if (totals.emptyBatches >= 3) {
                console.log('[backfill] 3 consecutive no-progress batches — assuming drained.');
                break;
            }
        } else {
            totals.emptyBatches = 0;
        }

        await sleep(DELAY_MS);
    }

    console.log('─────────────────────────────────────────────────────────────');
    console.log(` Summary`);
    console.log(`   batches:   ${totals.batches}`);
    console.log(`   total:     ${totals.total}`);
    console.log(`   emitted:   ${totals.emitted}`);
    console.log(`   forwarded: ${totals.forwarded}  (marketing service-binding ok)`);
    console.log(`   skipped:   ${totals.skipped}   (already emitted earlier)`);
    console.log(`   errors:    ${totals.errors}`);
    console.log('─────────────────────────────────────────────────────────────');

    if (DRY_RUN) {
        console.log('\nDry-run complete. Re-run with --confirm to actually emit.');
        process.exit(0);
    }

    if (totals.errors > 0) process.exit(2);
    process.exit(0);
}

main().catch((err) => {
    console.error('[backfill] fatal:', err.stack || err.message);
    process.exit(1);
});
