/**
 * T1-03 Credit reconciliation script test
 *
 * Verifies audit mode report shape against a known seeded drift.
 * Uses real Miniflare D1 (no mocked D1 client).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runReconciliationWithDb } from '../../scripts/reconcile-credits.mjs';
import {
    createD1Harness,
    clearCreditTables,
    seedCreditBalance,
    insertLedgerRow,
} from '../helpers/credit-test-utils.mjs';

describe('T1-03 reconciliation audit mode', () => {
    let harness;
    let db;

    beforeAll(async () => {
        harness = await createD1Harness('DB');
        db = harness.db;
    });

    afterAll(async () => {
        await harness?.mf?.dispose?.();
    });

    beforeEach(async () => {
        await clearCreditTables(db);
    });

    it('returns expected JSON shape when seeded drift exists', async () => {
        await seedCreditBalance(db, 'test-user-1', 100, 1000);
        await insertLedgerRow(db, 'tx-seed-1', 'test-user-1', 90, 'adjustment', 'seed-balance', 90, 900);

        const report = await runReconciliationWithDb(db, {
            mode: 'audit',
            threshold: 0,
            user: null,
            enforceFlag: false,
        });

        expect(report).toEqual(
            expect.objectContaining({
                run_at: expect.any(String),
                mode: 'audit',
                mismatches: expect.any(Array),
                summary: expect.objectContaining({
                    total_users_checked: expect.any(Number),
                    mismatches_found: expect.any(Number),
                    total_drift_credits: expect.any(Number),
                    corrections_applied: expect.any(Number),
                }),
            })
        );

        expect(report.summary.mismatches_found).toBe(1);
        expect(report.mismatches).toHaveLength(1);

        expect(report.mismatches[0]).toEqual(
            expect.objectContaining({
                user_id: 'test-user-1',
                recorded_balance: 100,
                ledger_balance: 90,
                drift: 10,
                direction: 'over',
                correction_sql: 'UPDATE credit_balance SET balance = ? WHERE user_id = ?',
                correction_applied: false,
            })
        );
    });
});
