/**
 * T1-02 Credit concurrency harness (Suites 1 and 2)
 * What this tests:
 * - Deterministic concurrent debit behavior with FF_CREDIT_ATOMIC_SQL on and off.
 * - Idempotency semantics for duplicate transaction identifiers.
 * What this proves:
 * - Atomic conditional debit closes overspend races under concurrent load.
 * - Legacy mode remains callable and demonstrates known race/idempotency gaps.
 * Ticket coverage: T1-02.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { consumeCredits, getCredits } from '../../src/database/credit-manager.mjs';
import {
    assertLedgerIntegrity,
    clearCreditTables,
    countLedgerRows,
    countRowsByTxId,
    createD1Harness,
    createDeterministicTxId,
    createReadBarrierProxy,
    getConsumedAmountTotal,
    insertLedgerRow,
    seedCreditBalance,
} from '../helpers/credit-test-utils.mjs';

const USER_ID = 'test-user-1';

const MODES = [
    { label: 'FF_CREDIT_ATOMIC_SQL=ON', flagOn: true },
    { label: 'FF_CREDIT_ATOMIC_SQL=OFF', flagOn: false },
];

function isSuccess(result) {
    return result?.allowed === true || result?.success === true;
}

function buildMetadata(flagOn, txId) {
    return {
        idempotencyKey: txId,
        requestId: txId,
    };
}

function buildEnv(flagOn) {
    return {
        FF_CREDIT_ATOMIC_SQL: flagOn ? 'true' : 'false',
    };
}

describe('T1-02 Suite 1 and Suite 2', () => {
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

    describe.each(MODES)('Concurrent debit race ($label)', (mode) => {
        it('Test A - only one winner under exact balance', async () => {
            await seedCreditBalance(db, USER_ID, 10, 1000);

            const runDb = mode.flagOn ? db : createReadBarrierProxy(db, 50);

            const results = await Promise.all(
                Array.from({ length: 50 }, (_, index) => {
                    const txId = createDeterministicTxId('exact-balance', index + 1);
                    return consumeCredits(runDb, USER_ID, 10, 'race-test-a', buildMetadata(mode.flagOn, txId), buildEnv(mode.flagOn));
                })
            );

            const successCount = results.filter(isSuccess).length;
            const failed = results.filter((row) => !isSuccess(row));
            const finalBalance = await getCredits(db, USER_ID);
            const ledgerCount = await countLedgerRows(db, USER_ID);

            if (mode.flagOn) {
                expect(successCount).toBe(1);
                expect(failed).toHaveLength(49);
                expect(failed.every((row) => row.reason === 'INSUFFICIENT_CREDITS')).toBe(true);
                expect(finalBalance).toBe(0);
                expect(ledgerCount).toBe(1);
                await assertLedgerIntegrity(db, USER_ID, { initialBalance: 10 });
            } else {
                // Legacy characterization: these are the assertions that would fail in atomic mode expectations.
                expect(successCount).toBeGreaterThan(1);
                expect(ledgerCount).toBeGreaterThan(1);
                const report = await assertLedgerIntegrity(db, USER_ID, { initialBalance: 10, enforce: false });
                expect(report.consistent).toBe(false);
            }
        }, 90000);

        it('Test B - partial concurrency with multiple winners expected in atomic mode', async () => {
            await seedCreditBalance(db, USER_ID, 100, 1000);

            const runDb = mode.flagOn ? db : createReadBarrierProxy(db, 100);

            const results = await Promise.all(
                Array.from({ length: 100 }, (_, index) => {
                    const txId = createDeterministicTxId('partial-race', index + 1);
                    return consumeCredits(runDb, USER_ID, 3, 'race-test-b', buildMetadata(mode.flagOn, txId), buildEnv(mode.flagOn));
                })
            );

            const successCount = results.filter(isSuccess).length;
            const finalBalance = await getCredits(db, USER_ID);
            const ledgerCount = await countLedgerRows(db, USER_ID);
            const consumedTotal = await getConsumedAmountTotal(db, USER_ID);

            if (mode.flagOn) {
                expect(successCount).toBe(33);
                expect(finalBalance).toBe(1);
                expect(ledgerCount).toBe(33);
                expect(consumedTotal).toBe(99);
                await assertLedgerIntegrity(db, USER_ID, { initialBalance: 100 });
            } else {
                // Legacy characterization: atomic assertions above do not hold when read-then-write races are forced.
                expect(successCount).toBeGreaterThan(33);
                expect(finalBalance).not.toBe(1);
                expect(ledgerCount).toBeGreaterThan(33);
                expect(consumedTotal).toBeGreaterThan(99);
                const report = await assertLedgerIntegrity(db, USER_ID, { initialBalance: 100, enforce: false });
                expect(report.consistent).toBe(false);
            }
        }, 90000);

        it('Test C - zero balance hard stop', async () => {
            await seedCreditBalance(db, USER_ID, 0, 1000);

            const runDb = mode.flagOn ? db : createReadBarrierProxy(db, 10);

            const results = await Promise.all(
                Array.from({ length: 10 }, (_, index) => {
                    const txId = createDeterministicTxId('zero-stop', index + 1);
                    return consumeCredits(runDb, USER_ID, 1, 'race-test-c', buildMetadata(mode.flagOn, txId), buildEnv(mode.flagOn));
                })
            );

            const successCount = results.filter(isSuccess).length;
            const finalBalance = await getCredits(db, USER_ID);
            const ledgerCount = await countLedgerRows(db, USER_ID);

            expect(successCount).toBe(0);
            expect(ledgerCount).toBe(0);
            expect(finalBalance).toBe(0);
            await assertLedgerIntegrity(db, USER_ID, { initialBalance: 0 });
        }, 90000);
    });

    describe.each(MODES)('Idempotency with duplicate transaction IDs ($label)', (mode) => {
        it('Test D - same tx_id fired twice', async () => {
            await seedCreditBalance(db, USER_ID, 10, 1000);

            const txId = createDeterministicTxId('idem', 1);
            const first = await consumeCredits(db, USER_ID, 5, 'idem-test-d', buildMetadata(mode.flagOn, txId), buildEnv(mode.flagOn));
            let second;
            try {
                second = await consumeCredits(db, USER_ID, 5, 'idem-test-d', buildMetadata(mode.flagOn, txId), buildEnv(mode.flagOn));
            } catch (err) {
                second = { thrown: true, reason: err.message };
            }

            const txRows = await countRowsByTxId(db, `tx_${USER_ID}_${txId}`);
            const finalBalance = await getCredits(db, USER_ID);

            if (mode.flagOn) {
                expect(isSuccess(first)).toBe(true);
                expect(isSuccess(second)).toBe(true);
                expect(second.idempotentReplay).toBe(true);
                expect(first.balance ?? first.newBalance).toBe(second.balance ?? second.newBalance);
            } else {
                // Legacy characterization: second call is not idempotent-success and may throw unique constraint.
                expect(first.success).toBe(true);
                expect(second.thrown || second.success === false).toBe(true);
                expect(String(second.reason || '')).toContain('UNIQUE');
            }

            expect(txRows).toBe(1);
            expect(finalBalance).toBe(5);
            await assertLedgerIntegrity(db, USER_ID, { initialBalance: 10 });
        });

        it('Test E - unique tx_ids both succeed', async () => {
            await seedCreditBalance(db, USER_ID, 10, 1000);

            const txId1 = createDeterministicTxId('seq', 1);
            const txId2 = createDeterministicTxId('seq', 2);

            const first = await consumeCredits(db, USER_ID, 5, 'idem-test-e', buildMetadata(mode.flagOn, txId1), buildEnv(mode.flagOn));
            const second = await consumeCredits(db, USER_ID, 5, 'idem-test-e', buildMetadata(mode.flagOn, txId2), buildEnv(mode.flagOn));

            const ledgerCount = await countLedgerRows(db, USER_ID);
            const finalBalance = await getCredits(db, USER_ID);

            expect(isSuccess(first)).toBe(true);
            expect(isSuccess(second)).toBe(true);
            expect(ledgerCount).toBe(2);
            expect(finalBalance).toBe(0);
            await assertLedgerIntegrity(db, USER_ID, { initialBalance: 10 });
        });

        it('Test F - tx_id collision returns idempotent replay in atomic mode', async () => {
            const collisionTx = createDeterministicTxId('collision-test', 1);
            const normalizedTxId = `tx_${USER_ID}_${collisionTx}`;

            await seedCreditBalance(db, USER_ID, 10, 1000);
            await insertLedgerRow(db, normalizedTxId, USER_ID, 0, 'adjustment', 'seed-collision', 10, 1000);

            let result;
            try {
                result = await consumeCredits(db, USER_ID, 5, 'idem-test-f', buildMetadata(mode.flagOn, collisionTx), buildEnv(mode.flagOn));
            } catch (err) {
                result = { thrown: true, reason: err.message };
            }

            const txRows = await countRowsByTxId(db, normalizedTxId);
            const finalBalance = await getCredits(db, USER_ID);

            if (mode.flagOn) {
                expect(isSuccess(result)).toBe(true);
                expect(result.idempotentReplay).toBe(true);
            } else {
                // Legacy characterization: duplicate tx_id surfaces as unique constraint failure.
                expect(result.thrown || result.success === false).toBe(true);
                expect(String(result.reason || '')).toContain('UNIQUE');
            }

            expect(txRows).toBe(1);
            expect(finalBalance).toBe(10);
            await assertLedgerIntegrity(db, USER_ID, { initialBalance: 10 });
        });
    });
});
