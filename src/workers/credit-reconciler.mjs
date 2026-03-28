/**
 * Credit Reconciler
 *
 * Detects and optionally corrects drift between credit_balance and credits ledger.
 * Designed for both operator-triggered reconciliation and scheduled daily audits.
 */

import { recordPipelineRun } from '../observability/execution-tracker.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'credit-reconciler' });

export const RECONCILIATION_RUNS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS reconciliation_runs (
    id TEXT PRIMARY KEY,
    run_at INTEGER NOT NULL,
    mode TEXT NOT NULL,
    mismatches_found INTEGER NOT NULL,
    total_drift INTEGER NOT NULL,
    corrections_applied INTEGER NOT NULL,
    flagged_for_review INTEGER NOT NULL,
    raw_report TEXT NOT NULL
  )
`;

export const SAFE_CORRECTION_SQL = 'UPDATE credit_balance SET balance = ?, updated_at = ?, last_transaction_id = ? WHERE user_id = ? AND balance = ?';

const ALERT_AUTOCORRECT_LIMIT = 500;

function isEnabled(value) {
    return value === true || value === 'true' || value === '1';
}

function toNumber(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function normalizeThreshold(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) {
        return 0;
    }
    return n;
}

function buildDirection(drift) {
    return drift > 0 ? 'over' : 'under';
}

function buildLedgerBalanceExpression() {
    // NOTE: Reconciliation rows are persisted as `adjustment` with a reconciliation reason.
    // They are excluded from balance rollups so this process remains idempotent across reruns.
    return `
    COALESCE(SUM(
      CASE
        WHEN c.status = 'completed'
         AND c.type = 'consumption'
         AND (c.reason IS NULL OR c.reason NOT LIKE 'reconciliation:%')
          THEN -c.amount
        WHEN c.status = 'completed'
         AND c.type IN ('purchase', 'refund', 'adjustment', 'trial_bonus')
         AND (c.reason IS NULL OR c.reason NOT LIKE 'reconciliation:%')
          THEN c.amount
        ELSE 0
      END
    ), 0)
  `;
}

export function buildMismatchDetectionQuery({ userId = null, threshold = 0 } = {}) {
    const ledgerExpr = buildLedgerBalanceExpression();
    const whereClauses = [];
    const params = [];

    if (userId) {
        whereClauses.push('cb.user_id = ?');
        params.push(userId);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const sql = `
    SELECT
      cb.user_id,
      cb.balance AS recorded_balance,
      ${ledgerExpr} AS ledger_balance,
      (cb.balance - ${ledgerExpr}) AS drift,
      cb.updated_at AS last_balance_update,
      MAX(c.created_at) AS last_ledger_entry
    FROM credit_balance cb
    LEFT JOIN credits c ON cb.user_id = c.user_id
    ${whereSql}
    GROUP BY cb.user_id
    HAVING ABS((cb.balance - ${ledgerExpr})) > ?
    ORDER BY ABS((cb.balance - ${ledgerExpr})) DESC
  `;

    params.push(normalizeThreshold(threshold));
    return { sql, params };
}

async function countUsersChecked(db, userId = null) {
    let sql = 'SELECT COUNT(*) AS count FROM credit_balance';
    let row;
    if (userId) {
        sql += ' WHERE user_id = ?';
        row = await db.prepare(sql).bind(userId).first();
    } else {
        row = await db.prepare(sql).first();
    }
    return toNumber(row?.count, 0);
}

export async function detectCreditMismatches(db, { userId = null, threshold = 0 } = {}) {
    const { sql, params } = buildMismatchDetectionQuery({ userId, threshold });
    const result = await db.prepare(sql).bind(...params).all();
    const rows = result?.results || [];

    return rows.map((row) => ({
        user_id: row.user_id,
        recorded_balance: toNumber(row.recorded_balance),
        ledger_balance: toNumber(row.ledger_balance),
        drift: toNumber(row.drift),
        last_balance_update: toNumber(row.last_balance_update),
        last_ledger_entry: row.last_ledger_entry == null ? null : toNumber(row.last_ledger_entry),
    }));
}

export function canAutoCorrectMismatch(mismatch, maxAutoCorrectDrift = ALERT_AUTOCORRECT_LIMIT) {
    const absDrift = Math.abs(toNumber(mismatch?.drift, 0));
    const ledgerBalance = toNumber(mismatch?.ledger_balance, -1);
    return ledgerBalance >= 0 && absDrift < maxAutoCorrectDrift;
}

export async function ensureReconciliationRunsTable(db) {
    await db.prepare(RECONCILIATION_RUNS_TABLE_SQL).run();
}

export async function persistReconciliationRun(db, report, extra = {}) {
    await ensureReconciliationRunsTable(db);

    const runId = extra.runId || `reconcile_run_${Date.now()}`;
    const runAtSec = extra.runAtSec || Math.floor(Date.now() / 1000);

    await db
        .prepare(`
      INSERT INTO reconciliation_runs (
        id,
        run_at,
        mode,
        mismatches_found,
        total_drift,
        corrections_applied,
        flagged_for_review,
        raw_report
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
        .bind(
            runId,
            runAtSec,
            report.mode,
            report.summary.mismatches_found,
            report.summary.total_drift_credits,
            report.summary.corrections_applied,
            report.summary.flagged_for_review,
            JSON.stringify(report)
        )
        .run();
}

export async function applySafeCorrection(db, mismatch, { runId, nowSec }) {
    const txId = `reconcile-${runId}-${mismatch.user_id}`;
    const updated = await db
        .prepare(`${SAFE_CORRECTION_SQL} RETURNING balance`)
        .bind(mismatch.ledger_balance, nowSec, txId, mismatch.user_id, mismatch.recorded_balance)
        .first();

    if (!updated) {
        return { applied: false, reason: 'STALE_BALANCE' };
    }

    await db
        .prepare(`
      INSERT INTO credits (id, user_id, amount, type, reason, metadata, balance_after, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
    `)
        .bind(
            txId,
            mismatch.user_id,
            Math.abs(mismatch.drift),
            'adjustment',
            'reconciliation:auto-correct',
            JSON.stringify({
                logicalType: 'reconciliation',
                drift: mismatch.drift,
                recordedBalance: mismatch.recorded_balance,
                ledgerBalance: mismatch.ledger_balance,
            }),
            mismatch.ledger_balance,
            nowSec,
            nowSec
        )
        .run();

    return { applied: true, txId };
}

export async function runCreditReconciliation(db, options = {}) {
    const runAt = options.runAt || new Date();
    const runAtIso = runAt.toISOString();
    const runAtSec = Math.floor(runAt.getTime() / 1000);
    const runId = options.runId || String(runAt.getTime());
    const mode = options.mode || 'audit';
    const threshold = normalizeThreshold(options.threshold ?? 0);
    const userId = options.userId || null;
    const enforce = Boolean(options.enforce);
    const persistRun = options.persistRun !== false;
    const maxAutoCorrectDrift = toNumber(options.maxAutoCorrectDrift, ALERT_AUTOCORRECT_LIMIT);

    const usersChecked = await countUsersChecked(db, userId);
    const mismatches = await detectCreditMismatches(db, { userId, threshold });

    const processedUsers = new Set();
    const mismatchEntries = [];
    let correctionsApplied = 0;
    let flaggedForReview = 0;

    for (const mismatch of mismatches) {
        const entry = {
            user_id: mismatch.user_id,
            recorded_balance: mismatch.recorded_balance,
            ledger_balance: mismatch.ledger_balance,
            drift: mismatch.drift,
            direction: buildDirection(mismatch.drift),
            correction_sql: 'UPDATE credit_balance SET balance = ? WHERE user_id = ?',
            correction_applied: false,
        };

        const safeToCorrect = canAutoCorrectMismatch(mismatch, maxAutoCorrectDrift);
        const alreadyHandled = processedUsers.has(mismatch.user_id);

        if (mode === 'correct' && enforce && safeToCorrect && !alreadyHandled) {
            const correction = await applySafeCorrection(db, mismatch, { runId, nowSec: runAtSec });
            entry.correction_applied = correction.applied;
            if (correction.applied) {
                correctionsApplied += 1;
                processedUsers.add(mismatch.user_id);
            } else {
                flaggedForReview += 1;
            }
        } else {
            if (mode === 'correct') {
                flaggedForReview += 1;
            }
        }

        mismatchEntries.push(entry);
    }

    const totalDriftCredits = mismatchEntries.reduce((sum, row) => sum + Math.abs(toNumber(row.drift)), 0);

    const report = {
        run_at: runAtIso,
        mode,
        mismatches: mismatchEntries,
        summary: {
            total_users_checked: usersChecked,
            mismatches_found: mismatchEntries.length,
            total_drift_credits: totalDriftCredits,
            corrections_applied: correctionsApplied,
            flagged_for_review: flaggedForReview,
            enforce_enabled: enforce,
            threshold,
        },
    };

    if (persistRun) {
        await persistReconciliationRun(db, report, { runId: `reconcile_run_${runId}`, runAtSec });
    }

    return report;
}

async function emitReconciliationAlert(env, report, event) {
    const payload = {
        source: 'credit-reconciler',
        cron: event?.cron || 'manual',
        mismatches_found: report.summary.mismatches_found,
        total_drift_credits: report.summary.total_drift_credits,
        corrections_applied: report.summary.corrections_applied,
        flagged_for_review: report.summary.flagged_for_review,
        mode: report.mode,
    };

    logger.warn('credit_reconciler_alert', payload);

    if (env?.KV_ANALYTICS) {
        try {
            await recordPipelineRun(env.KV_ANALYTICS, {
                source: 'cron',
                workflow: 'credit-reconciliation-alert',
                cron: event?.cron || 'manual',
                tenantId: 'all',
                durationMs: 0,
                success: false,
                error: `Credit reconciliation flagged ${report.summary.flagged_for_review} users for review`,
                details: payload,
            });
        } catch {
            // Non-critical observability write.
        }
    }
}

export async function runScheduledCreditReconciler(event, env) {
    if (!env?.DB) {
        logger.warn('credit_reconciler_db_missing_skip_scheduled');
        return null;
    }

    const enforce = isEnabled(env.FF_CREDIT_RECONCILE_ENFORCE);
    const threshold = normalizeThreshold(env.CREDIT_RECONCILE_THRESHOLD || 0);
    const mode = enforce ? 'correct' : 'audit';

    const report = await runCreditReconciliation(env.DB, {
        mode,
        threshold,
        enforce,
        maxAutoCorrectDrift: ALERT_AUTOCORRECT_LIMIT,
        persistRun: true,
    });

    if (report.summary.mismatches_found > 0) {
        logger.info('credit_reconciler_mismatch_report', report);
    }

    if (!enforce || report.summary.flagged_for_review > 0) {
        await emitReconciliationAlert(env, report, event);
    }

    return report;
}
